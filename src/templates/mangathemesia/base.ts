/* SPDX-License-Identifier: GPL-3.0-or-later */

import { load, type Cheerio, type CheerioAPI } from "cheerio";
import type { Element } from "domhandler";
import {
  DefinedLanguages,
  SearchMultiPickerSheet,
  SearchPicker,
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
  UrlBuilder,
  base64ToBytes,
  buildSearchForm,
  bytesToUtf8,
  clean,
  compactCount,
  fallbackUnlessCloudflare,
  hasNextPage,
  imageSrc,
  parseDate,
  relativeTime,
  resolveSortId,
  resolveUrl,
  sectionById,
  slugify,
  summaryOf,
  text,
  textToHtml,
  withQuery,
} from "../../common/index.ts";
import { textsOf } from "../../common/html.ts";
import { SeriesSource } from "../../common/series-source.ts";
import {
  genreName,
  names,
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
  SORTS,
  type Browse,
  type SearchOptions,
  type ThemesiaSection,
  type ThemesiaSite,
} from "./model.ts";

/** How long a site's genre list is kept. New genres are rare. */
const OPTIONS_LIFETIME_MS = 24 * 60 * 60_000;

/** The width covers are asked for in, where the site has them resized on the way. */
const COVER_WIDTH = 450;

const TILES =
  ".bsx, .utao, .serieslist li, .violet-ep-panel, .madara-collection-card, .madara-collection-work, .violet-genre-tile";

/** What a list page lists, next to what its sidebar does. */
const MAIN = ".postbody, .madara-collection-works";

const SLIDES =
  ".big-slider .swiper-slide, .slidtop .slide-item, .slidernew .swiper-slide, .swiper-slide:has(.tv3-slider__img)";

/** Slides drawn from a wide banner, which would be cut to a sliver as a cover. */
const BANNER = ".slider-content, .tv3-slider__img";

/** A lock is a coin beside the chapter, or a link that opens the site's shop instead of it. */
const LOCK = "[data-coin], [data-bs-target], .fa-coins, .fa-lock, .locked-badge";

/** What the title page calls each fact, in the languages the sites are in. */
const FACTS = {
  author: /^(?:author|auteur)/i,
  artist: /^(?:artist|dessinateur)/i,
  type: /^type/i,
  status: /^statut?s?/i,
  released: /^(?:released|ann\u00e9e)/i,
  serialization: /^(?:serialization|pr\u00e9publication)/i,
  names: /^(?:alternative|nom alternatif)/i,
  views: /^views/i,
};

const LOCKED = "locked-";

/** A cover at the size a tile is drawn at, where the site only made a thumbnail of it. */
function coverUrl(raw: string): string {
  if (!/^https?:\/\/i\d\.wp\.com\//.test(raw)) return raw;
  return withQuery(raw.replace(/\?.*$/, "").replace(/-\d+x\d+(\.\w+)$/, "$1"), {
    w: COVER_WIDTH,
    ssl: /[?&]ssl=1/.test(raw) ? 1 : undefined,
  });
}

/** What the reader's own script is given: the pages, or none for a chapter that is prose. */
function readerImages(html: string): string[] {
  // A cache plugin moves the script into an address of its own.
  const moved = [...html.matchAll(/data:text\/javascript;base64,([\w+/=]+)/g)]
    .map(([, encoded = ""]) => bytesToUtf8(base64ToBytes(encoded)))
    .find((script) => script.includes("ts_reader.run"));
  const list = /ts_reader\.run\([\s\S]*?"images":(\[[^\]]*\])/.exec(moved ?? html)?.[1];
  return list ? (JSON.parse(list) as string[]) : [];
}

/** Every site on MangaThemesia. A site's `main.ts` says which rows its front page has. */
export abstract class ThemesiaSource extends SeriesSource<ThemesiaSection> {
  protected readonly sorts = SORTS;

  private readonly catalogueUrl: string;
  private readonly inCatalogue: RegExp;
  private readonly chapterWord: string;
  private readonly options: TimedCache<SearchOptions>;

  constructor(
    info: SourceInfo & { website: string },
    config: SourceConfig,
    private readonly site: ThemesiaSite,
  ) {
    super(info, config, site.sections, site.adult);
    this.catalogueUrl = `${info.website}/${site.directory}/`;
    this.inCatalogue = new RegExp(`/${site.directory}/([^/?#]+)`);
    this.chapterWord =
      info.supportedLanguages?.[0] === DefinedLanguages.FRENCH ? "Chapitre" : "Chapter";
    this.options = new TimedCache(`${info.id}.options`, OPTIONS_LIFETIME_MS);
  }

  protected titleUrl(id: string): string {
    return `${this.catalogueUrl}${id}/`;
  }

  protected chapterUrl(titleId: string, chapterId: string): string {
    return chapterId.startsWith(LOCKED) ? this.titleUrl(titleId) : `${this.siteUrl}/${chapterId}/`;
  }

  private titleIdFrom(href: string | undefined): string {
    return this.inCatalogue.exec(href ?? "")?.[1] ?? "";
  }

  /** "Ch. 96" and "Chapter: 96" as the title's own page has them. */
  private chapterLabel(raw: string): string {
    return clean(raw).replace(/^ch(?:apter|apitre|\.)?\s*:?\s*(?=\d)/i, `${this.chapterWord} `);
  }

  private chapterLines($: CheerioAPI, tile: Cheerio<Element>): ChapterLine[] {
    const rows = tile.find("ul li:has(a), .chapter-list > a:has(.epxs)").toArray();
    const lines = rows.length > 0 ? rows.map((row) => $(row)) : [tile];
    return lines.flatMap((line) => {
      const name = line.find(".fivchap, .epxs, .slidlc").first();
      const label = this.chapterLabel(
        text(name.length > 0 ? name : rows.length > 0 ? line.find("a").first() : name),
      );
      if (!/\d/.test(label)) return [];
      const age = text(line.find(".fivtime, .epxdate, a + span").first());
      return {
        label,
        age: age === "NEW" ? "New" : relativeTime(parseDate(age)) || age,
        locked: line.find(LOCK).length > 0,
      };
    });
  }

  private card($: CheerioAPI, element: Element): Card | undefined {
    const tile = $(element);
    const links = (tile.is("a") ? tile : tile.find("a[href]")).toArray().map((link) => $(link));
    const link = links.find((each) => this.titleIdFrom(each.attr("href")));
    // A collection or a genre has a tile too, which opens its list.
    const opens = link
      ? ""
      : (/\/((?:collections|genres)\/[^/?#]+)/.exec(links[0]?.attr("href") ?? "")?.[1] ?? "");
    const id = this.titleIdFrom(link?.attr("href")) || opens;
    // An editor's pick keeps its cover beside it, under the same number.
    const image = tile.is(".violet-ep-panel")
      ? $(`.violet-ep-cover[data-index="${tile.attr("data-index")}"] img`).first()
      : tile.find("img").first();
    const title =
      clean(link?.attr("title")) ||
      text(tile.find(".tt, .name, .title a, h2 a, h3 a, [class$=title], [class$=label]").first()) ||
      clean(image.attr("alt"));
    const cover = coverUrl(resolveUrl(imageSrc(image), this.siteUrl));
    if (!id || !title || !cover) return undefined;

    const chapters = this.chapterLines($, tile);
    const type = tile.find(".type, .typename, .violet-format, .violet-ep-badge--type").first();
    const state = tile.find(".status-dot, .statusind, .limit .status").first();
    const score = text(tile.find(".numscore").first());
    return {
      id,
      title,
      cover,
      type:
        tile.find(".novelabel").length > 0
          ? "Novel"
          : text(type) || clean(type.attr("class")).replace(/^type\s*/, ""),
      status:
        clean(state.attr("class")).replace(/^(?:status-dot|statusind|status)\s*/, "") ||
        text(tile.find(".violet-ep-badge--status")),
      genres: textsOf(
        $,
        tile.find(
          ".leftseries a[rel=tag], .metas-genres-values a, .extra-category a, .violet-ep-genres li",
        ),
      ),
      ...(Number.parseFloat(score) > 0 ? { score } : {}),
      ...(chapters.length > 0 ? { chapters } : {}),
      ...(opens ? { opens } : {}),
    };
  }

  private cards($: CheerioAPI, tiles: Cheerio<Element>): Card[] {
    const cards = new Map<string, Card>();
    for (const element of tiles.toArray()) {
      const card = this.card($, element);
      if (card && !cards.has(card.id)) cards.set(card.id, card);
    }
    return [...cards.values()];
  }

  protected onFrontPage({ from }: ThemesiaSection): boolean {
    return !("list" in from);
  }

  /** The slides, with a banner's place taken by the title's cover where the page has one. */
  private slides($: CheerioAPI): Card[] {
    const banners = $(BANNER).length > 0;
    const listed = banners ? this.cards($, $(TILES)) : [];
    return this.cards($, $(SLIDES)).map(
      (slide) => listed.find(({ id }) => id === slide.id) ?? slide,
    );
  }

  protected parseHome(html: string, sections: readonly ThemesiaSection[]): Map<string, Card[]> {
    const $ = load(html);
    const headings = $(".releases :is(h2, h3)");
    const rows = new Map<string, Card[]>();
    for (const { id, from } of sections) {
      let cards: Card[] = [];
      if ("slider" in from) cards = this.slides($);
      if ("chart" in from) cards = this.cards($, $(`.wpop-${from.chart} li`));
      if ("heading" in from) {
        const heading = headings.filter((_, each) => text($(each)) === from.heading).first();
        const rail = heading.closest(".hotslid");
        const box = rail.length > 0 ? rail : heading.closest(".bixbox, .section");
        cards = this.cards($, box.find(TILES));
      }
      if (cards.length > 0) rows.set(id, cards);
    }
    return rows;
  }

  protected async readRow({ from }: ThemesiaSection): Promise<Card[]> {
    return "list" in from ? (await this.browse(from.list, 1)).cards : [];
  }

  private async listing(url: string): Promise<Listing> {
    const $ = load(await this.page(url));
    // The sidebar has tiles too, and is all that has any when nothing was found.
    const tiles = $(MAIN).length > 0 ? $(MAIN).find(TILES) : $(TILES);
    return {
      cards: this.cards($, tiles),
      isLastPage: !hasNextPage($, ".hpage a.r", ".pagination a.next"),
    };
  }

  private browse(
    { status, type, order }: Browse,
    page: number,
    title = "",
    genres: string[] = [],
  ): Promise<Listing> {
    return this.listing(
      withQuery(this.catalogueUrl, { page, title, status, type, order, "genre[]": genres }),
    );
  }

  protected more(listId: string, page: number): Promise<Listing> | undefined {
    // The collections and genres that tiles open.
    if (listId.includes("/")) {
      const url = `${this.siteUrl}/${listId}/`;
      return this.listing(page > 1 ? `${url}page/${page}/` : url);
    }
    const browse = sectionById(this.site.sections, listId)?.browse;
    return browse && this.browse(browse, page);
  }

  protected async find(request: SearchRequest, page: number): Promise<Listing> {
    const filters = new FilterReader(request);
    const status = filters.option(FilterID.Status);
    const type = filters.option(FilterID.Type);
    const genres = filters.options(FilterID.Genres);
    const sort = resolveSortId(SORTS, request);
    const query = request.query ?? "";

    // The site's search finds what was typed and takes nothing else. The catalogue takes the
    // filters too, and matches the words anywhere it has them.
    if (query && !status && !type && genres.length === 0 && sort === "default") {
      return this.listing(
        withQuery(page > 1 ? `${this.siteUrl}/page/${page}/` : `${this.siteUrl}/`, { s: query }),
      );
    }
    return this.browse(
      // Left to itself the catalogue is A-Z, with entries nobody has filled in yet on top.
      { status, type, order: sort !== "default" ? sort : query ? "" : "update" },
      page,
      query,
      await this.genreIds(genres),
    );
  }

  /** A title's own genres arrive by name, and the site's search knows them by number. */
  private async genreIds(chosen: string[]): Promise<string[]> {
    if (chosen.length === 0) return [];
    const { genres } = await this.searchOptions();
    return chosen.map(
      (id) =>
        genres.find((genre) => genre.id === id)?.id ??
        genres.find((genre) => slugify(genre.title) === id)?.id ??
        id,
    );
  }

  private searchOptions(): Promise<SearchOptions> {
    return this.options.get(async () => {
      const $ = load(await this.page(this.catalogueUrl));
      const read = (name: string): Option[] =>
        $(`.filters input[name="${name}"]`)
          .toArray()
          .map((input) => ({
            id: $(input).attr("value") ?? "",
            title: genreName(text($(input).nextAll("label").first())),
          }))
          .filter(({ id, title }) => id && title);
      return { statuses: read("status"), types: read("type"), genres: read("genre[]") };
    });
  }

  async getSearchForm(): Promise<SearchForm> {
    const { statuses, types, genres } = await this.searchOptions();
    return buildSearchForm({
      fields: [
        SearchPicker({ id: FilterID.Status, title: "Status", options: statuses }),
        SearchPicker({ id: FilterID.Type, title: "Type", options: types }),
        SearchMultiPickerSheet({ id: FilterID.Genres, title: "Genres", options: genres }),
      ],
    });
  }

  /** What the title page says of the title, whichever of the theme's three tables it has. */
  private facts($: CheerioAPI): (field: keyof typeof FACTS) => string {
    const facts = $(".infotable tr, .tsinfo .imptdt, .fmed")
      .toArray()
      .map((row) => {
        const value = $(row).find("td:last-child, i, a, span").first();
        const label = clean(text($(row)).replace(text(value), ""));
        return { label, value: text(value) };
      });
    return (field) => {
      const value = facts.find(({ label }) => FACTS[field].test(label))?.value ?? "";
      return /^(?:-|\?|n\/a)$/i.test(value) ? "" : value;
    };
  }

  private otherNames($: CheerioAPI): string {
    // The child theme prints them again, shortened, for narrow screens.
    const wide = $(".alternative .desktop-titles");
    const names = wide.length > 0 ? wide : $(".alternative, .seriestualt");
    return (
      names
        .first()
        .text()
        .trim()
        .replace(/^alternative\s*/i, "") || $(".wd-full:contains(Alternative) span").first().text()
    );
  }

  protected async readDetails(id: string, bare: boolean): Promise<Details> {
    const $ = load(await this.recentPage(this.titleUrl(id)));
    const title = text($("h1.entry-title").first());
    if (!title) throw new Error("The site has no such title");
    const said = this.facts($);
    const [score, views] = [
      text($(".rating .num, .main-info .numscore").first()),
      said("views").replace(/,/g, ""),
    ];
    const related = $(".bixbox:has(.bsx)").first();
    const otherNames = said("names") || this.otherNames($);

    return {
      title,
      cover: coverUrl(
        resolveUrl(imageSrc($(".thumb img, [itemprop=image] img").first()), this.siteUrl),
      ),
      summary: summaryOf($("[itemprop=description], .entry-content-single").first()),
      authors: names(said("author")),
      artists: names(said("artist")),
      type: said("type") || (/[[(]novel[\])]\s*$/i.test(title) ? "Novel" : ""),
      status: said("status"),
      tags: toTags(
        textsOf($, $(".mgen a, .seriestugenre a, .gnr a")).map((name) => ({
          id: slugify(name),
          name,
        })),
      ),
      // Commas are also part of names, so they only part them where nothing else does.
      otherTitles: otherNames
        .split(/[\n\u2022|;]|\s\/\s/.test(otherNames) ? /[\n\u2022|;]|\s\/\s/ : /,\s/)
        .map(clean)
        .filter((name) => name && name !== "Unknown"),
      facts: [
        { key: "Rating", value: Number.parseFloat(score) > 0 ? `${Mark.Rating} ${score}` : "" },
        {
          key: "Views",
          value: views && `${Mark.Views} ${/^\d+$/.test(views) ? compactCount(+views) : views}`,
        },
        {
          key: "Followers",
          value: /\d[\d,]*/.exec(text($(".bmc").first()))?.[0].replace(/^/, `${Mark.Likes} `) ?? "",
        },
        { key: "Released", value: said("released") },
        { key: "Serialization", value: said("serialization") },
      ],
      ...(bare || related.length === 0
        ? {}
        : {
            related: {
              title: text(related.find("h2").first()),
              cards: this.cards($, related.find(".bsx")),
            },
          }),
    };
  }

  protected async readChapters(id: string): Promise<ChapterRow[]> {
    const $ = load(await this.recentPage(this.titleUrl(id)));
    return $("#chapterlist li")
      .toArray()
      .map((element) => {
        const row = $(element);
        const link = row.find("a").first();
        const path = /^https?:\/\/[^/]+\/([^?#]+?)\/?$/.exec(link.attr("href") ?? "")?.[1];
        const number = link.attr("data-id") ?? row.attr("data-ats-chapter-id") ?? "";
        const thumbnail = imageSrc(row.find("img").first());
        return {
          id: path ?? (number && LOCKED + number),
          label: this.chapterLabel(text(row.find(".chapternum").first())),
          date: parseDate(text(row.find(".chapterdate").first())),
          locked: row.find(LOCK).length > 0,
          ...(thumbnail ? { thumbnail: resolveUrl(thumbnail, this.siteUrl) } : {}),
        };
      });
  }

  async getChapterData(contentId: string, chapterId: string): Promise<ChapterData> {
    if (chapterId.startsWith(LOCKED)) {
      throw new Error("This chapter is locked. It has to be unlocked on the website first.");
    }
    const response = await this.http.get(this.chapterUrl(contentId, chapterId));
    const html = await response.text();
    const $ = load(html);
    const area = $("#readerarea").first();
    const given = readerImages(html);
    // A novel's own pictures are part of its text, so they are only pages where there is none.
    const drawn = area.find("p").text().trim()
      ? []
      : area
          .find("img")
          .toArray()
          .map((image) => imageSrc($(image)));
    const pages = given.length > 0 ? given : drawn;
    return this.chapterData(response, {
      title: text($("h1.entry-title").first()),
      pages: pages.map((url) => resolveUrl(url.trim(), this.siteUrl).replace(/^http:/, "https:")),
      prose: pages.length > 0 ? "" : this.prose(area),
    });
  }

  /** Some novels are pasted in as bare lines, which only their styling keeps apart. */
  private prose(area: Cheerio<Element>): string {
    return area.find("p, br").length > 0
      ? proseOf(area.contents(), this.siteUrl)
      : textToHtml(area.text());
  }

  protected async linkedTitle(url: string): Promise<string> {
    const id = this.titleIdFrom(url);
    if (id) return id;
    const $ = load(
      await this.page(new UrlBuilder(url).build()).catch((error: unknown) =>
        fallbackUnlessCloudflare(error, ""),
      ),
    );
    // A chapter's page links the title it belongs to, in its trail or over the reader.
    const trail = $(".ts-breadcrumb a, .allc a").toArray();
    return trail.map((link) => this.titleIdFrom($(link).attr("href"))).find(Boolean) ?? "";
  }
}
