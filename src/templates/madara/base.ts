/* SPDX-License-Identifier: GPL-3.0-or-later */

import { load, type Cheerio, type CheerioAPI } from "cheerio";
import type { AnyNode, Element } from "domhandler";
import {
  Body,
  HttpStatusError,
  SearchMultiPicker,
  SearchMultiPickerSheet,
  SearchPicker,
  SearchTextField,
  type ChapterData,
  type Option,
  type SearchForm,
  type SearchRequest,
  type SourceConfig,
  type SourceInfo,
} from "@mana-app/types";

import {
  FilterReader,
  Mark,
  TimedCache,
  buildSearchForm,
  challengeAtRoot,
  clean,
  compactCount,
  hasNextPage,
  imageSrc,
  parseDate,
  relativeTime,
  resolveSortId,
  resolveUrl,
  sectionById,
  summaryOf,
  text,
  titleCase,
  withQuery,
} from "../../common/index.ts";
import { textsOf } from "../../common/html.ts";
import { SeriesSource } from "../../common/series-source.ts";
import {
  genreName,
  names,
  otherNames,
  proseOf,
  toTags,
  type Card,
  type ChapterLine,
  type ChapterRow,
  type Details,
  type Listing,
} from "../../common/series.ts";
import {
  FilterID,
  RELEVANCE,
  SELECTORS,
  SORTS,
  type Browse,
  type MadaraSection,
  type MadaraSite,
  type Selectors,
} from "./model.ts";

/** How long a site's genre list is kept. New genres are rare. */
const OPTIONS_LIFETIME_MS = 24 * 60 * 60_000;

const HEADINGS = "h2, .heading, .widget-heading, .c-blog__heading, .swimlane-heading";

const LOCK = ".premium, .premium-block, .required-login, .coin:not(.free), .fa-lock";

const NEXT = [".nav-previous a", "a.nextpostslink", "a.next.page-numbers", ".navigation-ajax"];

const LOCKED = "locked-";

/** What the title page calls each fact. */
const FACTS = {
  names: /^alt/i,
  author: /^(?:author|writer)/i,
  artist: /^artist/i,
  type: /^type/i,
  status: /^status/i,
  released: /^(?:release|year)/i,
  publisher: /^publisher/i,
  rank: /^rank/i,
  views: /^view/i,
  bookmarks: /^bookmark/i,
};

export type Fact = keyof typeof FACTS;

type SearchOptions = { genres: Option[]; statuses: Option[] };

type Params = Record<string, string | string[] | undefined>;

/** The picture the site made its thumbnail from, which is the size a cover is drawn at. */
const fullSize = (url: string) => url.replace(/-\d+x\d+(?=\.\w+$)/, "");

/** The theme writes it as "OnGoing", where every other site has one capital. */
const stateOf = (said: string) => said.replace(/^on-?going$/i, "Ongoing");

/** A credit without what it was for, as in "Name (Story & Art)", or that there is none yet. */
const credited = (said: string) =>
  names(said.replace(/\([^)]*\)/g, "")).filter((name) => !/^tba$/i.test(name));

/** The newest chapters are marked as such, with no date. */
const isNew = (said: string) => /^(?:new|up)$/i.test(said);

/** What a node says of when. A mark for a new chapter has it as a title, beside other text. */
const whenOf = (node: Cheerio<Element>) =>
  clean(node.find("[title]").first().attr("title")) || text(node);

/** A score to one decimal, or nothing where nobody has given one. */
const scoreOf = (said: string) => {
  const score = Number.parseFloat(/\d+(?:\.\d+)?/.exec(said)?.[0] ?? "");
  return score > 0 ? String(Math.round(score * 10) / 10) : "";
};

const count = (said: string) =>
  /^[\d,]+$/.test(said) ? compactCount(Number(said.replace(/,/g, ""))) : said;

/** Every site on the Madara theme. A site's `main.ts` says which rows its front page has. */
export abstract class MadaraSource extends SeriesSource<MadaraSection> {
  protected readonly sorts = SORTS;
  protected readonly at: Selectors;

  private readonly inDirectory: RegExp;
  private readonly options: TimedCache<SearchOptions>;

  constructor(
    info: SourceInfo & { website: string },
    config: SourceConfig,
    protected readonly site: MadaraSite,
  ) {
    super(info, config, site.sections, site.adult);
    this.at = { ...SELECTORS, ...site.selectors };
    this.inDirectory = new RegExp(`/${site.directory}/(?!page/)([^/?#]+)(?:/([^?#]*[^/?#]))?`);
    this.options = new TimedCache(`${info.id}.options`, OPTIONS_LIFETIME_MS);
  }

  protected titleUrl(id: string): string {
    return `${this.siteUrl}/${this.site.directory}/${id}/`;
  }

  protected chapterUrl(titleId: string, chapterId: string): string {
    const title = this.titleUrl(titleId);
    return chapterId.startsWith(LOCKED) ? title : `${title}${chapterId}/`;
  }

  protected titleIdFrom(href: string | undefined): string {
    return this.inDirectory.exec(href ?? "")?.[1] ?? "";
  }

  protected imageUrl(image: Cheerio<AnyNode>): string {
    return fullSize(resolveUrl(imageSrc(image), this.siteUrl));
  }

  protected chapterLabel(raw: string): string {
    return clean(raw);
  }

  protected ageOf(node: Cheerio<Element>): string {
    const said = whenOf(node);
    return isNew(said) ? "New" : relativeTime(parseDate(said)) || said;
  }

  private chapterLines($: CheerioAPI, tile: Cheerio<Element>): ChapterLine[] {
    return tile
      .find(this.at.chapter)
      .toArray()
      .flatMap((element, index) => {
        const label = this.chapterLabel(text($(element)));
        if (!label) return [];
        const line = $(element).closest(this.at.chapterRow);
        const own = line.find(this.at.chapterAge);
        // A slide and a search result date the title and not its chapters: that is the newest's.
        const age = own.length > 0 || index > 0 ? own : tile.find(".post-on");
        return {
          label,
          age: this.ageOf(age.first()),
          locked: line.is(LOCK) || line.find(LOCK).length > 0,
        };
      });
  }

  private card($: CheerioAPI, element: Element): Card | undefined {
    const tile = $(element);
    const link = (tile.is("a") ? tile : tile.find("a[href]"))
      .toArray()
      .map((each) => $(each))
      .find((each) => this.titleIdFrom(each.attr("href")));
    const id = this.titleIdFrom(link?.attr("href"));
    const image = tile.find("img").first();
    // A tile that is a link around a cover names its title nowhere else.
    const title =
      text(tile.find(this.at.name).first()) ||
      clean(link?.attr("title") ?? (tile.is("a") ? image.attr("alt") : ""));
    const cover = this.imageUrl(image);
    if (!id || !title || !cover) return undefined;

    const chapters = this.chapterLines($, tile);
    const score = scoreOf(text(tile.find(this.at.score).first()));
    const views = /[\d.,]+[KM]?/i.exec(text(tile.find(this.at.views).first()))?.[0];
    return {
      id,
      title,
      cover,
      type: text(tile.find(this.at.type).first()),
      status: stateOf(text(tile.find(".mg_status .summary-content").first())),
      genres: textsOf($, tile.find(".mg_genres a")),
      ...(score ? { score } : {}),
      ...(views ? { views: count(views) } : {}),
      ...(chapters.length > 0 ? { chapters } : {}),
    };
  }

  protected cards($: CheerioAPI, tiles: Cheerio<Element>): Card[] {
    const cards = new Map<string, Card>();
    for (const element of tiles.toArray()) {
      const card = this.card($, element);
      if (card && !cards.has(card.id)) cards.set(card.id, card);
    }
    return [...cards.values()];
  }

  protected onFrontPage({ from }: MadaraSection): boolean {
    return !("list" in from);
  }

  protected parseHome(html: string, sections: readonly MadaraSection[]): Map<string, Card[]> {
    const $ = load(html);
    const { tile, main } = this.at;
    const rows = new Map<string, Card[]>();
    for (const { id, from } of sections) {
      let cards: Card[] = [];
      if ("latest" in from) cards = this.cards($, $(main).find(tile));
      if ("tiles" in from) cards = this.cards($, $<Element, string>(from.tiles));
      if ("slider" in from) {
        const slides = $(".manga-slider, .widget-manga-popular-slider").first();
        cards = this.cards($, slides.find(tile));
      }
      if ("heading" in from) {
        const heading = $(HEADINGS)
          .filter((_, each) => text($(each)).toLowerCase() === from.heading.toLowerCase())
          .first();
        const box = heading.closest(".widget, section, .mobile-swimlane-section");
        const lane = from.lane === undefined ? box : box.find("[class*=lane-scroll]").eq(from.lane);
        cards = this.cards($, lane.find(tile));
      }
      if (cards.length > 0) rows.set(id, cards);
    }
    return rows;
  }

  protected async readRow({ from }: MadaraSection): Promise<Card[]> {
    return "list" in from ? (await this.browse(from.list, 1)).cards : [];
  }

  protected hasMore($: CheerioAPI): boolean {
    return hasNextPage($, ...NEXT);
  }

  protected async listing(url: string, page: number): Promise<Listing> {
    let html: string;
    try {
      html = await this.page(url);
    } catch (error) {
      // The site can offer a page past its last one, and has none there.
      if (page > 1 && error instanceof HttpStatusError && error.response.status === 404) {
        return { cards: [], isLastPage: true };
      }
      throw error;
    }
    const $ = load(html);
    return {
      cards: this.cards($, $(this.at.main).find(this.at.tile)),
      isLastPage: !this.hasMore($),
    };
  }

  protected browse({ path = this.site.directory, sort }: Browse, page: number): Promise<Listing> {
    const url = `${this.siteUrl}/${path}/${page > 1 ? `page/${page}/` : ""}`;
    return this.listing(withQuery(url, { m_orderby: sort }), page);
  }

  protected more(listId: string, page: number): Promise<Listing> | undefined {
    const browse = sectionById(this.site.sections, listId)?.browse;
    return browse && this.browse(browse, page);
  }

  protected searchUrl(query: string, page: number, params: Params): string {
    // Without its `s`, even an empty one, this is a list of everything and no filter counts.
    const url = `${this.siteUrl}/${page > 1 ? `page/${page}/` : ""}?s=${encodeURIComponent(query)}`;
    return withQuery(url, { post_type: "wp-manga", ...params });
  }

  protected find(request: SearchRequest, page: number): Promise<Listing> {
    const filters = new FilterReader(request);
    const sort = resolveSortId(SORTS, request);
    const genres = filters.options(FilterID.Genres);
    const params: Params = {
      "genre[]": genres,
      op: filters.option(FilterID.Condition),
      author: filters.text(FilterID.Author),
      artist: filters.text(FilterID.Artist),
      release: filters.text(FilterID.Released),
      adult: filters.option(FilterID.Adult),
      "status[]": filters.options(FilterID.Status),
    };
    const query = request.query ?? "";
    const narrows = Object.values(params).filter((value) => value?.length).length;

    // Relevance is to what was asked for, and a catalogue nobody asked anything of has none.
    const order = sort === RELEVANCE ? "latest" : sort;
    if (!query && narrows === 0) return this.browse({ sort: order }, page);
    // A tag the site keeps apart from its genres, which its search does not know.
    if (!query && narrows === 1 && genres.length === 1 && genres[0]!.includes("/")) {
      return this.browse({ path: genres[0]!, sort: order }, page);
    }
    return this.listing(
      this.searchUrl(query, page, { ...params, m_orderby: sort === RELEVANCE ? undefined : sort }),
      page,
    );
  }

  private searchOptions(): Promise<SearchOptions> {
    return this.options.get(async () => {
      const $ = load(await this.page(this.searchUrl("", 1, {})));
      const read = (name: string): Option[] =>
        $(`.search-advanced-form input[name="${name}"]`)
          .toArray()
          .map((input) => ({
            id: $(input).attr("value") ?? "",
            title: genreName(text($(input).parent())),
          }))
          .filter(({ id, title }) => id && title);
      // A site can file its chapter numbers as genres, hundreds of them.
      const genres = read("genre[]").filter(({ id }) => !/^ch(?:apter)?-\d/.test(id));
      return { genres, statuses: read("status[]") };
    });
  }

  async getSearchForm(): Promise<SearchForm> {
    const { genres, statuses } = await this.searchOptions();
    return buildSearchForm({
      fields: [
        SearchMultiPicker({ id: FilterID.Status, title: "Status", options: statuses }),
        SearchMultiPickerSheet({ id: FilterID.Genres, title: "Genres", options: genres }),
        SearchPicker({
          id: FilterID.Condition,
          title: "Genres Condition",
          options: [
            { id: "", title: "OR (having one of selected genres)" },
            { id: "1", title: "AND (having all selected genres)" },
          ],
        }),
        SearchPicker({
          id: FilterID.Adult,
          title: "Adult Content",
          options: [
            { id: "", title: "All" },
            { id: "0", title: "None adult content" },
            { id: "1", title: "Only adult content" },
          ],
        }),
        SearchTextField({ id: FilterID.Author, title: "Author" }),
        SearchTextField({ id: FilterID.Artist, title: "Artist" }),
        SearchTextField({ id: FilterID.Released, title: "Year of Released" }),
      ],
    });
  }

  /** What the title page says of the title. */
  protected facts($: CheerioAPI): (fact: Fact) => string {
    const facts = $(".post-content_item")
      .toArray()
      .map((item) => {
        const label = text($(item).find(".summary-heading").first());
        return { label, value: clean(text($(item)).slice(label.length)) };
      });
    return (fact) => {
      const value = facts.find(({ label }) => FACTS[fact].test(label))?.value ?? "";
      return /^(?:-|n\/a|updating)$/i.test(value) ? "" : value;
    };
  }

  protected summary($: CheerioAPI): string {
    const summary = summaryOf($(this.at.summary).first()).replace(/^summary\s*:?\s*\n+/i, "");
    return /^updating\b/i.test(summary) ? "" : summary;
  }

  private tagsOf($: CheerioAPI) {
    const genres = $(this.at.genres);
    // A few sites file their genres as tags, which others fill with whatever is searched for.
    const links = genres.length > 0 ? genres : $(".tags-content a");
    return toTags(
      links.toArray().map((link) => {
        const [kind = "", slug = ""] = ($(link).attr("href") ?? "")
          .replace(/[?#].*$/, "")
          .split("/")
          .filter(Boolean)
          .slice(-2);
        return {
          id: kind.includes("tag") ? `${kind}/${slug}` : slug,
          name: text($(link)).replace(/^#/, ""),
        };
      }),
    );
  }

  protected async readDetails(id: string, bare: boolean): Promise<Details> {
    const $ = load(await this.recentPage(this.titleUrl(id)));
    const heading = $(this.at.title).first();
    heading.find("span").remove();
    const title = text(heading);
    if (!title) throw new Error("The site has no such title");
    const said = this.facts($);
    const [, rank = "", monthly = ""] = /^(\d\S*), it has ([\d.,]+\w?)/.exec(said("rank")) ?? [];
    const score = scoreOf(text($("#averagerate").first()));
    const related = $.root().find(this.at.related);

    return {
      title,
      cover: this.imageUrl($(this.at.cover).first()),
      summary: this.summary($),
      authors: credited(said("author")),
      artists: credited(said("artist")),
      type: said("type") || (this.site.type ?? ""),
      status: stateOf(said("status")),
      tags: this.tagsOf($),
      otherTitles: otherNames(said("names")),
      facts: [
        { key: "Rating", value: score && `${Mark.Rating} ${score}` },
        { key: "Rank", value: rank },
        { key: "Monthly Views", value: monthly && `${Mark.Views} ${count(monthly)}` },
        { key: "Views", value: said("views") && `${Mark.Views} ${count(said("views"))}` },
        {
          key: "Bookmarks",
          value: said("bookmarks") && `${Mark.Likes} ${count(said("bookmarks"))}`,
        },
        { key: "Released", value: said("released") },
        { key: "Publisher", value: said("publisher") },
      ],
      ...(bare || related.length === 0
        ? {}
        : { related: { title: this.relatedTitle($), cards: this.cards($, related) } }),
    };
  }

  private relatedTitle($: CheerioAPI): string {
    const headings = textsOf($, $(HEADINGS));
    return titleCase(headings.find((each) => /also like|similar/i.test(each))) || "Related";
  }

  /** The chapters of a title whose page leaves them for its script to ask for. */
  protected async fetchChapters(id: string): Promise<ChapterRow[]> {
    const url = `${this.titleUrl(id)}ajax/chapters/`;
    const response = await this.http.post(url, Body.form({})).catch((error: unknown) => {
      throw challengeAtRoot(error, this.siteUrl);
    });
    return this.chapterRows(await response.text());
  }

  protected async readChapters(id: string): Promise<ChapterRow[]> {
    const rows = this.chapterRows(await this.recentPage(this.titleUrl(id)));
    return rows.length > 0 ? rows : this.fetchChapters(id);
  }

  private chapterRows(html: string): ChapterRow[] {
    const $ = load(html);
    return $(".wp-manga-chapter")
      .toArray()
      .map((element) => {
        const row = $(element);
        const released = row.find(".chapter-release-date").first();
        const link = row.find("a").not(released.find("a")).first();
        const when = text(released.find("i").first()) || whenOf(released);
        // A locked chapter links nothing, and is only told apart by a number in its class.
        const number = /data-chapter-(\d+)/.exec(row.attr("class") ?? "")?.[1];
        return {
          id:
            this.inDirectory.exec(link.attr("href") ?? "")?.[2] ?? (number ? LOCKED + number : ""),
          label: this.chapterLabel(text(link)),
          date: isNew(when) ? new Date() : parseDate(when),
          locked: row.is(LOCK) || row.find(LOCK).length > 0,
        };
      });
  }

  async getChapterData(contentId: string, chapterId: string): Promise<ChapterData> {
    if (chapterId.startsWith(LOCKED)) {
      throw new Error("This chapter is locked. It has to be unlocked on the website first.");
    }
    // The site's reader shows one page at a time where it is set to, and all of them in a list.
    const url = withQuery(this.chapterUrl(contentId, chapterId), { style: "list" });
    const response = await this.http.get(url);
    const $ = load(await response.text());
    const pages = $(this.at.pages)
      .toArray()
      .map((image) => clean($(image).attr("data-src") ?? $(image).attr("src")))
      .filter((source) => source && !source.startsWith("data:"));
    const prose = pages.length > 0 ? $([] as AnyNode[]) : $(".reading-content .text-left");
    return this.chapterData(response, {
      title: text($("#chapter-heading").first()),
      pages: pages.map((source) => resolveUrl(source, this.siteUrl).replace(/^http:/, "https:")),
      prose: proseOf(prose.contents(), this.siteUrl),
    });
  }

  protected async linkedTitle(url: string): Promise<string> {
    return this.titleIdFrom(url);
  }
}
