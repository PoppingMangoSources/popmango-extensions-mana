/* SPDX-License-Identifier: GPL-3.0-or-later */

import {
  Body,
  SearchExcludableMultiPicker,
  SearchExcludableMultiPickerSheet,
  SearchMenuPicker,
  SearchToggle,
  type ChapterData,
  type Form,
  type Option,
  type SearchForm,
  type SearchRequest,
  type SourceConfig,
  type SourceInfo,
} from "@mana-app/types";
import { load, type CheerioAPI } from "cheerio";

import {
  FilterReader,
  Mark,
  PreferenceStore,
  TimedCache,
  buildPreferenceMenu,
  buildSearchForm,
  challengeAtRoot,
  clean,
  compactCount,
  imageSrc,
  parseDate,
  relativeTime,
  resolveSortId,
  summaryOf,
  text,
  textsOf,
  withQuery,
} from "../../common/index.ts";
import { SeriesSource } from "../../common/series-source.ts";
import {
  otherNames,
  proseOf,
  toTags,
  type Card,
  type ChapterRow,
  type Details,
  type Listing,
} from "../../common/series.ts";
import {
  FilterID,
  NOVEL,
  ROWS,
  SORTS,
  type ChapterContent,
  type ChapterList,
  type Choices,
  type Feed,
  type MangaTaroSection,
  type MangaTaroSite,
  type SiteTitle,
} from "./model.ts";

/** How long the site's own choices are kept. A new tag is rare. */
const CHOICES_LIFETIME_MS = 24 * 60 * 60_000;

/** How many titles a page of search has, and the most its chapter list gives at once. */
const PAGE_SIZE = 24;
const CHAPTERS_PER_PAGE = 500;

/** The most titles the site answers for in one question about their tags. */
const TITLES_PER_QUESTION = 100;

const HIDDEN_TYPES = "hidden-types";
const HIDDEN_TAGS = "hidden-tags";

/** A type some titles are, which the site's own choices leave out. */
const WEBTOON: Option = { id: "Webtoon", title: "Webtoon" };

/** The year the site gives a title it has none for. */
const NO_YEAR = "1970";

/** What a reader never wants to see, by the ids the site's search takes. */
type Unwanted = { types: string[]; tags: string[] };

const isScored = (score: string | undefined): score is string => Number.parseFloat(score ?? "") > 0;

/** The id in the address of a title or of one of its chapters. */
const idIn = (address: string | undefined): string =>
  /\/(?:manga|read)\/([^/?#]+)/.exec(address ?? "")?.[1] ?? "";

/** The site leaves out the word where it counts, as "Ch. 83" or as a number alone. */
const chapterLabel = (said: string): string => `Chapter ${clean(said).replace(/^Ch\.\s*/, "")}`;

const lineOf = (chapter: string, when = "") => ({
  label: chapterLabel(chapter),
  age: relativeTime(parseDate(when)),
  locked: false,
});

/** Cards that can be drawn, once each. */
function drawable(cards: readonly Card[]): Card[] {
  const drawn = cards.filter(({ id, title, cover }) => id && title && cover);
  return [...new Map(drawn.map((card) => [card.id, card])).values()];
}

function toCard(title: SiteTitle): Card {
  const { score, bookmark_count: followers, read_count: reads } = title;
  const chapters = title.chapter_number
    ? [lineOf(title.chapter_number)]
    : (title.last_3_chapters ?? []).map(({ chapter, time }) => lineOf(chapter, time));
  const note = followers
    ? `${Mark.Likes} ${compactCount(followers)}`
    : reads
      ? `${Mark.Views} ${compactCount(reads)}`
      : "";
  return {
    id: idIn(title.manga_permalink ?? title.manga_url ?? title.url ?? title.permalink),
    title: clean(title.title ?? title.manga_title ?? ""),
    cover: title.cover ?? "",
    type: title.type ?? title.manga_type ?? "",
    status: title.status ?? title.manga_status ?? "",
    ...(isScored(score) ? { score: String(Number.parseFloat(score)) } : {}),
    ...(note ? { note } : {}),
    ...(chapters.length > 0 ? { chapters } : {}),
  };
}

const toCards = (feed: Feed): Card[] =>
  drawable(
    (Array.isArray(feed) ? feed : (feed.manga ?? feed.chapters ?? feed.data ?? [])).map(toCard),
  );

/** The titles at the top of the front page. */
const slides = ($: CheerioAPI): Card[] =>
  drawable(
    $(".carousel-slide")
      .toArray()
      .map((node) => {
        const slide = $(node);
        const link = slide.find("h2 a").first();
        const [type = "", score] = textsOf($, slide.find(".flex-1 > div").first().children("span"));
        return {
          id: idIn(link.attr("href")),
          title: text(link),
          cover: imageSrc(slide.find("a img").first()),
          type,
          genres: textsOf($, slide.find("div.hidden span")),
          ...(isScored(score) ? { score } : {}),
        };
      }),
  );

const novels = ($: CheerioAPI): Card[] =>
  drawable(
    $("#novels-slider-container .group")
      .toArray()
      .map((node) => {
        const tile = $(node);
        const image = tile.find("img").first();
        const chapter = tile.find("a[href*='/read/']").first();
        return {
          id: idIn(chapter.attr("href")),
          title: clean(image.attr("alt") ?? ""),
          cover: imageSrc(image),
          type: NOVEL,
          chapters: [lineOf(text(chapter), text(tile.find("span").first()))],
        };
      }),
  );

function choicesIn($: CheerioAPI): Choices {
  const under = (kind: string): Option[] =>
    $(`.${kind}-btn[data-value]`)
      .toArray()
      .map((node) => ({
        id: $(node).attr("data-value") ?? "",
        // How many titles it has comes after the name, except after a year.
        title: kind === "year" ? text($(node)) : text($(node)).replace(/\s+\d+$/, ""),
      }))
      // The first of each is "All", which is the same as none.
      .filter(({ id }) => id);
  return {
    types: under("type"),
    statuses: under("status"),
    years: under("year"),
    tags: under("genre"),
  };
}

/**
 * Every site on this software. Its front page is empty rows that scripts fill in from feeds,
 * which are read here, and only its slides and its novels are in the page itself.
 */
export abstract class MangaTaroSource extends SeriesSource<MangaTaroSection> {
  protected readonly sorts = SORTS;
  /** A home page asks for all its rows at once, as the site's own does. */
  protected override readonly pace = { requests: 6, interval: 1, burst: 18 };

  private readonly choices: TimedCache<Choices>;
  private readonly unwanted: PreferenceStore<Record<string, string[]>>;

  constructor(info: SourceInfo & { website: string }, config: SourceConfig, site: MangaTaroSite) {
    super(info, config, site.sections);
    this.choices = new TimedCache(`${info.id}.choices`, CHOICES_LIFETIME_MS);
    this.unwanted = new PreferenceStore(info.id, { [HIDDEN_TYPES]: [], [HIDDEN_TAGS]: [] });
  }

  protected override get homeUrl(): string {
    return `${this.siteUrl}/home`;
  }

  protected titleUrl(id: string): string {
    return `${this.siteUrl}/manga/${id}`;
  }

  protected chapterUrl(titleId: string, chapterId: string): string {
    return `${this.siteUrl}/read/${titleId}/${chapterId}`;
  }

  /** Each row is asked for on its own, since what a reader hides takes a question to find. */
  protected onFrontPage(): boolean {
    return false;
  }

  protected parseHome(): Map<string, Card[]> {
    return new Map();
  }

  private async post<T>(path: string, body: Record<string, string | number>): Promise<T> {
    try {
      return await (await this.http.post(`${this.siteUrl}/${path}`, Body.json(body))).json<T>();
    } catch (error) {
      throw challengeAtRoot(error, this.siteUrl);
    }
  }

  private async hiddenByReader(): Promise<Unwanted> {
    const [types, tags] = await Promise.all([
      this.unwanted.strings(HIDDEN_TYPES),
      this.unwanted.strings(HIDDEN_TAGS),
    ]);
    return { types, tags };
  }

  /** The titles without the unwanted ones. The site says which have a tag, never what tags one has. */
  private async wanted(cards: Card[], { types, tags }: Unwanted): Promise<Card[]> {
    const left = cards.filter(({ type = "" }) => !types.includes(type));
    if (tags.length === 0 || left.length === 0) return left;
    const tagged = await this.data<{ slug: string }[]>(
      withQuery(`${this.siteUrl}/wp-json/wp/v2/manga`, {
        slug: left.map(({ id }) => id).join(","),
        tags: tags.join(","),
        per_page: TITLES_PER_QUESTION,
        _fields: "slug",
      }),
    );
    const slugs = new Set(tagged.map(({ slug }) => slug));
    return left.filter(({ id }) => !slugs.has(id));
  }

  protected async readRow({ from }: MangaTaroSection): Promise<Card[]> {
    const [cards, unwanted] = await Promise.all([this.rowCards(from), this.hiddenByReader()]);
    return this.wanted(cards, unwanted);
  }

  private async rowCards(from: MangaTaroSection["from"]): Promise<Card[]> {
    if ("newest" in from) return (await this.newest(1)).cards;
    if ("feed" in from) return toCards(await this.data<Feed>(`${this.siteUrl}/${from.feed}`));
    const $ = load(await this.recentPage(this.homeUrl));
    return from.page === "slides" ? slides($) : novels($);
  }

  private async newest(page: number): Promise<Listing> {
    const feed = await this.post<Feed>(`wp-json/manga/v1/latest-chapters?page=${page}`, {});
    return { cards: toCards(feed), isLastPage: Array.isArray(feed) || !feed.has_more };
  }

  protected more(listId: string, page: number): Promise<Listing> | undefined {
    if (listId === ROWS.latest.id) return this.moreNewest(page);
    if (listId === ROWS.novels.id) return this.listing({ types: [NOVEL] }, page);
    return undefined;
  }

  private async moreNewest(page: number): Promise<Listing> {
    const [{ cards, isLastPage }, unwanted] = await Promise.all([
      this.newest(page),
      this.hiddenByReader(),
    ]);
    return { cards: await this.wanted(cards, unwanted), isLastPage };
  }

  private async listing(
    asked: {
      search?: string;
      sort?: string;
      types?: string[];
      status?: string;
      year?: string;
      tags?: string[];
      matchAll?: boolean;
      without?: Unwanted;
    },
    page: number,
  ): Promise<Listing> {
    const { types = [], tags = [], status = "", year = "", without } = asked;
    const hidden = await this.hiddenByReader();
    // What a search asks for by name is wanted, whatever is hidden the rest of the time.
    const unwanted = {
      types: [...hidden.types, ...(without?.types ?? [])].filter((type) => !types.includes(type)),
      tags: [...hidden.tags, ...(without?.tags ?? [])].filter((tag) => !tags.includes(tag)),
    };
    // Tags and years are numbers to the site, and every list of them is sent as text.
    const numbers = (ids: string[]) => JSON.stringify(ids.map(Number).filter(Number.isFinite));
    const titles = await this.post<SiteTitle[]>("wp-json/manga/v1/load", {
      page,
      search: asked.search ?? "",
      years: numbers(year ? [year] : []),
      genres: numbers(tags),
      types: JSON.stringify(types.length > 0 ? types : await this.typesBut(unwanted.types)),
      statuses: JSON.stringify(status ? [status] : []),
      sort: asked.sort ?? "post_desc",
      genreMatchMode: asked.matchAll ? "all" : "any",
    });
    return {
      cards: await this.wanted(toCards(titles), unwanted),
      isLastPage: titles.length < PAGE_SIZE,
    };
  }

  /** The site is asked for all the other types, since it can't be asked to leave one out. */
  private async typesBut(unwanted: string[]): Promise<string[]> {
    if (unwanted.length === 0) return [];
    const { types } = await this.choicesOrNone();
    if (types.length === 0) return [];
    return [...types, WEBTOON].map(({ id }) => id).filter((id) => !unwanted.includes(id));
  }

  protected find(request: SearchRequest, page: number): Promise<Listing> {
    const filters = new FilterReader(request);
    const types = filters.excludable(FilterID.Type);
    const tags = filters.excludable(FilterID.Tags);
    const sort = resolveSortId(SORTS, request);
    const ascending =
      request.sort?.ascending ?? SORTS.find(({ id }) => id === sort)?.defaultAscending;
    return this.listing(
      {
        search: request.query ?? "",
        sort: `${sort}_${ascending ? "asc" : "desc"}`,
        types: types.included,
        status: filters.text(FilterID.Status),
        year: filters.text(FilterID.Year),
        tags: tags.included,
        matchAll: filters.toggle(FilterID.MatchAll),
        without: { types: types.excluded, tags: tags.excluded },
      },
      page,
    );
  }

  private readChoices(): Promise<Choices> {
    return this.choices.get(async () => choicesIn(load(await this.page(`${this.siteUrl}/browse`))));
  }

  /** Without the site's choices a name can still be searched for. */
  private choicesOrNone(): Promise<Choices> {
    return this.readChoices().catch(() => ({ types: [], statuses: [], years: [], tags: [] }));
  }

  async getSearchForm(): Promise<SearchForm> {
    const { types, statuses, years, tags } = await this.choicesOrNone();
    if (tags.length === 0) return buildSearchForm({});
    return buildSearchForm({
      fields: [
        SearchExcludableMultiPicker({ id: FilterID.Type, title: "Type", options: types }),
        SearchMenuPicker({ id: FilterID.Status, title: "Status", options: statuses }),
        SearchMenuPicker({ id: FilterID.Year, title: "Year", options: years }),
        SearchExcludableMultiPickerSheet({ id: FilterID.Tags, title: "Tags", options: tags }),
        SearchToggle({ id: FilterID.MatchAll, title: "Match All Tags" }),
      ],
    });
  }

  override async getPreferenceMenu(): Promise<Form> {
    const typeOptions = async () => {
      const { types } = await this.choicesOrNone();
      return types.length > 0 ? [...types, WEBTOON] : [];
    };
    const [shared, hidden] = await Promise.all([
      super.getPreferenceMenu(),
      buildPreferenceMenu(this.unwanted, [
        {
          header: "Hidden Titles",
          footer:
            "Left out of the home page and of search, except where a search asks for them by " +
            "type or tag.",
          fields: [
            {
              type: "multiselect",
              key: HIDDEN_TYPES,
              title: "Hidden Types",
              options: typeOptions,
            },
            {
              type: "multiselect",
              key: HIDDEN_TAGS,
              title: "Hidden Tags",
              options: async () => (await this.choicesOrNone()).tags,
              sheet: true,
            },
          ],
        },
      ]),
    ]);
    return { ...shared, sections: [...hidden.sections, ...shared.sections] };
  }

  protected async readDetails(id: string, bare: boolean): Promise<Details> {
    const [page, { tags }] = await Promise.all([
      this.recentPage(this.titleUrl(id)),
      bare ? { tags: [] } : this.choicesOrNone(),
    ]);
    const $ = load(page);
    // The page has its heading twice, for a phone and for a wide window. The second says more.
    const about = $("h1").last().parent();
    const title = text(about.children("h1"));
    if (!title) throw new Error("The site has no such title");

    const work = $("script[type='application/ld+json']")
      .toArray()
      .map((node) => JSON.parse($(node).text()) as Record<string, unknown>)
      .find((data) => data["@type"] === "ComicSeries" || data["@type"] === "Book");
    const said = (value: unknown): string => (typeof value === "string" ? clean(value) : "");
    const author = said((work?.["author"] as { name?: unknown } | undefined)?.name);
    const named = textsOf($, about.find("a[href*='/tag/']"));
    const ids = new Map(tags.map((tag) => [tag.title.toLowerCase(), tag.id]));
    const badges = textsOf($, about.find("span"));
    const score = text(about.find("button span").first());
    const views = Number(text(about.find(".view-info")));
    return {
      title,
      cover: $("[data-manga-cover]").attr("data-manga-cover") ?? said(work?.["image"]),
      summary: summaryOf($("#description-content-tab")).replace(/\s*Show More$/, ""),
      // Names are written surname first with a comma after it, so a credit is kept whole.
      authors: author ? [author] : [],
      artists: [],
      type: said(work?.["genre"]),
      status: said(work?.["status"]),
      tags: toTags(named.map((name) => ({ id: ids.get(name.toLowerCase()) ?? name, name }))),
      ...(named.includes("Erotica") ? { hiddenGenres: ["Adult"] } : {}),
      otherTitles: otherNames(text(about.children("h1 + p"))),
      facts: [
        { key: "Rating", value: isScored(score) ? `${Mark.Rating} ${score}` : "" },
        { key: "Views", value: views ? `${Mark.Views} ${compactCount(views)}` : "" },
        {
          key: "Released",
          value: badges.find((badge) => /^(?:19|20)\d\d$/.test(badge) && badge !== NO_YEAR) ?? "",
        },
      ],
    };
  }

  protected async readChapters(id: string): Promise<ChapterRow[]> {
    const $ = load(await this.recentPage(this.titleUrl(id)));
    const seriesId = $("body").attr("data-manga-id");
    if (!seriesId) throw new Error("The site has no such title");
    const pageAt = (offset: number) =>
      this.data<ChapterList>(
        withQuery(`${this.siteUrl}/auth/manga-chapters`, {
          manga_id: seriesId,
          offset,
          limit: CHAPTERS_PER_PAGE,
          order: "DESC",
        }),
      );
    const first = await pageAt(0);
    const others = Math.max(0, Math.ceil(first.total / CHAPTERS_PER_PAGE) - 1);
    const rest = await Promise.all(
      Array.from({ length: others }, (_, index) => pageAt((index + 1) * CHAPTERS_PER_PAGE)),
    );
    return [first, ...rest]
      .flatMap(({ chapters }) => chapters)
      .filter(({ language }) => language.toLowerCase() === "en")
      .map(({ chapter, title, date, group_name: group, url }) => {
        const name = clean(title ?? "");
        const label = chapterLabel(chapter);
        return {
          id: /\/read\/[^/]+\/([^/?#]+)/.exec(url)?.[1] ?? "",
          label: name && name !== "N/A" && name !== label ? `${label} - ${name}` : label,
          date: parseDate(date),
          locked: false,
          ...(group ? { group } : {}),
        };
      });
  }

  async getChapterData(_contentId: string, chapterId: string): Promise<ChapterData> {
    const number = /\d+$/.exec(chapterId)?.[0] ?? "";
    let response;
    try {
      response = await this.http.get(
        withQuery(`${this.siteUrl}/auth/chapter-content`, { chapter_id: number }),
      );
    } catch (error) {
      throw challengeAtRoot(error, this.siteUrl);
    }
    const { success, message, images, content } = await response.json<ChapterContent>();
    if (!success) throw new Error(message || "The site would not give this chapter.");
    const prose = content
      ? proseOf(load(content, null, false).root().contents(), this.siteUrl)
      : "";
    return this.chapterData(response, {
      title: chapterLabel(/^ch([\d.]+)/.exec(chapterId)?.[1] ?? ""),
      pages: (images ?? []).filter(Boolean),
      prose,
    });
  }

  protected async linkedTitle(url: string): Promise<string> {
    return idIn(url);
  }
}
