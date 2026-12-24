/* SPDX-License-Identifier: GPL-3.0-or-later */

import {
  RequestOrigin,
  SearchExcludableMultiPickerSheet,
  SearchMenuPicker,
  SearchTextField,
  type ChapterData,
  type HttpClient,
  type HttpResponse,
  type Option,
  type SearchForm,
  type SearchRequest,
  type SourceConfig,
  type SourceInfo,
} from "@mana-app/types";
import { load, type Cheerio } from "cheerio";
import type { AnyNode } from "domhandler";

import {
  FilterReader,
  IMAGE_ACCEPT,
  Mark,
  TimedCache,
  buildClient,
  buildSearchForm,
  challengeAtRoot,
  clean,
  compactCount,
  imageClient,
  parseDate,
  relativeTime,
  resolveSortId,
  resolveUrl,
  sectionById,
  summaryFromHtml,
  text,
  withQuery,
} from "../../common/index.ts";
import { isNode, parseFlight } from "../../common/flight.ts";
import { SeriesSource } from "../../common/series-source.ts";
import {
  names,
  otherNames,
  toTags,
  type Card,
  type ChapterRow,
  type Details,
  type Listing,
} from "../../common/series.ts";
import {
  FilterID,
  SORTS,
  STATUSES,
  TYPES,
  type ChapterContent,
  type FullTitle,
  type ObsidianSection,
  type ObsidianSite,
  type SiteChapter,
  type SiteTitle,
} from "./model.ts";

/** How long a site's genre list is kept. New genres are rare. */
const GENRES_LIFETIME_MS = 24 * 60 * 60_000;

/** How long a chapter's addresses are handed out again after they were asked for anew. */
const RENEWED_MS = 60_000;

const PAGE_SIZE = 24;

const TILE_WIDTH = 340;
const TITLE_WIDTH = 640;

/** The class of a tile's plain label, which says the type. The others have a second class. */
const TYPE_LABEL = "[class=chip], [class$=_badge]";
const STATUS_LABEL = ".chip.st, .chip.done, [class$=_status]";

/**
 * A cover at the size it is drawn. The API gives the originals, some of them over 3 MB, and the
 * site's own pages ask the image proxy for a smaller one this way.
 */
const sized = (cover: string | null | undefined, width: number): string =>
  cover?.startsWith("https://images.weserv.nl/") && !/[?&]w=\d/.test(cover)
    ? `${cover}&w=${width}&output=webp&q=70`
    : (cover ?? "");

const countOf = (chapters: number): string =>
  chapters > 0 ? `${chapters} Chapter${chapters === 1 ? "" : "s"}` : "";

const scoreOf = (rating: number | null | undefined): string =>
  rating ? String(Math.round(rating * 10) / 10) : "";

/** The number, then the name. A title can be a name, the number again, both, or nothing. */
function labelOf({ chapter_number: number, title }: SiteChapter): string {
  const name = clean(title ?? "")
    .replace(new RegExp(`^(?:chapter|ch)?\\W*${number}(?![\\d.]*\\d)\\W*`, "i"), "")
    .trim();
  return `Chapter ${number}${name ? ` - ${name}` : ""}`;
}

/** Links name a chapter's number and the API its id, so it is kept under both. */
const chapterIdOf = ({ chapter_number: number, id }: SiteChapter): string => `${number}/${id}`;

function toCard(title: SiteTitle): Card {
  const score = scoreOf(title.rate);
  const count = countOf(title.chapters ?? 0);
  const chapters = (title.recent_chapters ?? []).map((chapter) => ({
    label: labelOf(chapter),
    age: relativeTime(parseDate(chapter.created_at)),
    locked: Boolean(chapter.is_locked),
  }));
  return {
    id: title.slug,
    title: clean(title.title),
    cover: sized(title.cover, TILE_WIDTH),
    type: title.type ?? "",
    status: title.status ?? "",
    genres: Array.isArray(title.genres) ? title.genres : [],
    ...(score ? { score } : {}),
    ...(count ? { count } : {}),
    ...(title.sale_percent ? { discount: `${title.sale_percent}% Off` } : {}),
    ...(chapters.length > 0 ? { chapters } : {}),
  };
}

const toCards = (titles: readonly SiteTitle[]): Card[] =>
  titles.map(toCard).filter(({ id, title, cover }) => id && title && cover);

/** A tile of the front page, whichever of its rows it is in. */
function tileCard(tile: Cheerio<AnyNode>): Card | undefined {
  const link = tile.is("a") ? tile : tile.find("a[href*='/manga/']").first();
  const id = /\/manga\/([^/?#]+)/.exec(link.attr("href") ?? "")?.[1];
  const image = tile.find("img").first();
  // A ranked tile's heading starts with its place, for screen readers.
  const title = clean(image.attr("alt")).replace(/ cover$/, "") || text(tile.find("h2").first());
  const cover = image.attr("src");
  if (!id || !title || !cover) return undefined;

  const labels = tile
    .find(TYPE_LABEL)
    .toArray()
    .map((label) => text(tile.find(label)));
  // One line says the genres, or how a title is rated and how many chapters it has.
  const said = text(tile.find(".h3gen, .gn, .pin-ttl small, .meta small, [class$=_g]").first())
    .split(/[,\u00b7]/)
    .map((part) => part.trim())
    .filter(Boolean);
  const rating = said.find((part) => part.endsWith(" rating"));
  const length = said.find((part) => / chapters?$/.test(part));
  const score = scoreOf(
    Number.parseFloat(rating ?? labels.find((label) => /^\d/.test(label)) ?? ""),
  );
  const count = countOf(Number.parseInt(length ?? "", 10));
  const discount = /\d+/.exec(text(tile.find(".off")))?.[0];
  const chapters = tile
    .find("a.cr")
    .toArray()
    .map((line) => {
      const chapter = tile.find(line);
      return {
        label: text(chapter.find("b")),
        age: relativeTime(parseDate(chapter.find("time").attr("datetime"))),
        locked: chapter.children("svg").length > 0,
      };
    });
  return {
    id,
    title,
    cover,
    type: labels.find((label) => label && !/^\d/.test(label)) ?? "",
    status: text(tile.find(STATUS_LABEL).first()),
    genres: said.filter((part) => part !== rating && part !== length),
    ...(score ? { score } : {}),
    ...(count ? { count } : {}),
    ...(discount ? { discount: `${discount}% Off` } : {}),
    ...(chapters.length > 0 ? { chapters } : {}),
  };
}

/** The lists in the front page's own data, by the names the site gives them. */
function dataLists(html: string): Map<string, SiteTitle[]> {
  let flight = "";
  for (const [, pushed] of html.matchAll(/self\.__next_f\.push\(\[1,([\s\S]*?)\]\)<\/script>/g)) {
    flight += JSON.parse(pushed!) as string;
  }
  const lists = new Map<string, SiteTitle[]>();
  const seen = new Set<unknown>();
  const open: unknown[] = [parseFlight(flight)];
  while (open.length > 0) {
    const value = open.pop();
    if (typeof value !== "object" || value === null || seen.has(value)) continue;
    seen.add(value);
    for (const [name, held] of Object.entries(value)) {
      // Each block of the page is given every list, all but its own of them empty.
      if (Array.isArray(held) && isNode(held[0]) && "slug" in held[0]) {
        lists.set(name, held as SiteTitle[]);
      }
      open.push(held);
    }
  }
  return lists;
}

/** Every site on this theme. A site's `main.ts` says which rows its front page has. */
export abstract class ObsidianSource extends SeriesSource<ObsidianSection> {
  protected readonly sorts = SORTS;

  private readonly genres: TimedCache<Option[]>;
  /** Titles being asked for. */
  private readonly asking = new Map<string, Promise<FullTitle>>();

  /** Some of the API refuses a request that does not look like the site's own list asking. */
  private readonly api = buildClient({
    baseUrl: this.siteUrl,
    ...this.pace,
    accept: "*/*",
    sendOrigin: false,
    headers: {
      referer: `${this.siteUrl}/series`,
      "sec-fetch-dest": "empty",
      "sec-fetch-mode": "cors",
      "sec-fetch-site": "same-origin",
    },
  });

  private readonly images = imageClient({
    referer: `${this.siteUrl}/series`,
    accept: IMAGE_ACCEPT,
  }).addRequestInterceptor(async (request, context) => {
    const { chapter } = request.fragmentParams ?? {};
    if (context.origin === RequestOrigin.Page && chapter) {
      request.url = await this.current(request.url, chapter);
    }
    return request;
  });

  private renewed: { chapter: string; at: number; pages: Promise<string[]> } | undefined;

  constructor(
    info: SourceInfo & { website: string },
    config: SourceConfig,
    private readonly site: ObsidianSite,
  ) {
    super(info, config, site.sections);
    this.genres = new TimedCache(`${info.id}.genres`, GENRES_LIFETIME_MS);
  }

  protected titleUrl(id: string): string {
    return `${this.siteUrl}/manga/${id}`;
  }

  protected chapterUrl(titleId: string, chapterId: string): string {
    return `${this.titleUrl(titleId)}/chapter-${chapterId.split("/")[0]}`;
  }

  private async ask(path: string): Promise<HttpResponse> {
    try {
      return await this.api.get(`${this.siteUrl}/api/v1/${path}`);
    } catch (error) {
      throw challengeAtRoot(error, this.siteUrl);
    }
  }

  protected onFrontPage({ from }: ObsidianSection): boolean {
    return !("query" in from);
  }

  protected parseHome(html: string, sections: readonly ObsidianSection[]): Map<string, Card[]> {
    // The images of the older front page are only in what it shows without scripts.
    const $ = load(html.replace(/<\/?noscript>/g, ""));
    const lists = sections.some(({ from }) => "data" in from) ? dataLists(html) : new Map();
    const rows = new Map<string, Card[]>();
    for (const { id, from } of sections) {
      const cards =
        "tiles" in from
          ? $(from.tiles)
              .toArray()
              .flatMap((tile) => tileCard($(tile)) ?? [])
          : toCards("data" in from ? (lists.get(from.data) ?? []) : []);
      // A carousel repeats its slides to go round.
      const once = [...new Map(cards.map((card) => [card.id, card])).values()];
      if (once.length > 0) rows.set(id, once);
    }
    return rows;
  }

  private async titles(asked: Record<string, string>, page: number): Promise<Listing> {
    const offset = (page - 1) * PAGE_SIZE;
    const response = await this.ask(withQuery("manga", { limit: PAGE_SIZE, offset, ...asked }));
    const titles = await response.json<SiteTitle[]>();
    const total = Number.parseInt(response.headers.get("x-total-count") ?? "", 10);
    return {
      cards: toCards(titles),
      isLastPage:
        titles.length === 0 ||
        (Number.isNaN(total) ? titles.length < PAGE_SIZE : offset + titles.length >= total),
    };
  }

  protected async readRow({ from }: ObsidianSection): Promise<Card[]> {
    return "query" in from ? (await this.titles(from.query, 1)).cards : [];
  }

  protected more(listId: string, page: number): Promise<Listing> | undefined {
    const list = sectionById(this.site.sections, listId)?.list;
    return list && this.titles({ sort: "newest", ...list }, page);
  }

  protected find(request: SearchRequest, page: number): Promise<Listing> {
    const filters = new FilterReader(request);
    const genres = filters.excludable(FilterID.Genres);
    const typed = [
      FilterID.Type,
      FilterID.Status,
      FilterID.MinChapters,
      FilterID.MaxChapters,
      FilterID.AddedAfter,
      FilterID.AddedBefore,
    ].map((id) => [id, filters.text(id)] as const);
    return this.titles(
      {
        q: request.query ?? "",
        sort: resolveSortId(SORTS, request),
        genres: genres.included.join(","),
        exclude_genres: genres.excluded.join(","),
        ...Object.fromEntries(typed),
      },
      page,
    );
  }

  /** Without the site's genres search still takes everything else. */
  async getSearchForm(): Promise<SearchForm> {
    const genres = await this.genres
      .get(async () => {
        const named = await (await this.ask("genres")).json<{ title: string }[]>();
        return toTags(named.map(({ title }) => ({ id: title, name: title })));
      })
      .catch((): Option[] => []);
    const day = "YYYY-MM-DD";
    return buildSearchForm({
      fields: [
        SearchMenuPicker({ id: FilterID.Type, title: "Type", options: TYPES }),
        SearchMenuPicker({ id: FilterID.Status, title: "Status", options: STATUSES }),
        ...(genres.length > 0
          ? [
              SearchExcludableMultiPickerSheet({
                id: FilterID.Genres,
                title: "Genres",
                options: genres,
              }),
            ]
          : []),
        SearchTextField({ id: FilterID.MinChapters, title: "Min Chapters", placeholder: "10" }),
        SearchTextField({ id: FilterID.MaxChapters, title: "Max Chapters", placeholder: "200" }),
        ...(this.site.addedDates
          ? [
              SearchTextField({ id: FilterID.AddedAfter, title: "Added After", placeholder: day }),
              SearchTextField({
                id: FilterID.AddedBefore,
                title: "Added Before",
                placeholder: day,
              }),
            ]
          : []),
      ],
    });
  }

  /** The site gives a title and all its chapters in one answer, which the app asks for in two. */
  private title(id: string): Promise<FullTitle> {
    const asked = this.asking.get(id);
    if (asked) return asked;
    const title = this.ask(`manga/${id}`)
      .then((response) => response.json<FullTitle>())
      .finally(() => this.asking.delete(id));
    this.asking.set(id, title);
    return title;
  }

  protected async readDetails(id: string): Promise<Details> {
    const title = await this.title(id);
    const score = scoreOf(title.rate);
    const genres = Array.isArray(title.genres) ? title.genres : [];
    return {
      title: clean(title.title),
      cover: sized(title.cover, TITLE_WIDTH),
      summary: summaryFromHtml(title.description ?? ""),
      authors: names(clean(title.author ?? "")),
      artists: names(clean(title.artist ?? "")),
      type: title.type ?? "",
      status: title.status ?? "",
      tags: toTags(genres.map((name) => ({ id: name, name }))),
      otherTitles: otherNames(title.alt_titles ?? ""),
      facts: [
        { key: "Rating", value: score && `${Mark.Rating} ${score}` },
        {
          key: "Bookmarks",
          value: title.bookmark_count ? `${Mark.Likes} ${compactCount(title.bookmark_count)}` : "",
        },
        { key: "Chapters", value: String(title.chapter_count || "") },
        { key: "Released", value: String(title.release_year || "") },
        { key: "Studio", value: clean(title.studio ?? "") },
      ],
    };
  }

  protected async readChapters(id: string): Promise<ChapterRow[]> {
    const { chapters } = await this.title(id);
    return chapters
      .map((chapter) => {
        // A chapter with no release date says the year one.
        const released = parseDate(chapter.released_at);
        return {
          id: chapterIdOf(chapter),
          label: labelOf(chapter),
          date: released && released.getTime() > 0 ? released : parseDate(chapter.created_at),
          locked: Boolean(chapter.is_locked),
        };
      })
      .reverse();
  }

  private pagesOf({ content }: ChapterContent): string[] {
    return (content ?? []).map((path) =>
      resolveUrl(/^(?:https?:|\/)/.test(path) ? path : `/uploads/${path}`, this.siteUrl),
    );
  }

  /**
   * A page's address as it opens now. The site signs its addresses for a while, `exp` saying
   * until when, so a chapter left open or a long download outlives the ones it was given.
   */
  private async current(url: string, chapter: string): Promise<string> {
    const expiry = Number(/[?&]exp=(\d+)/.exec(url)?.[1] ?? Number.POSITIVE_INFINITY);
    if (expiry * 1000 > Date.now()) return url;
    if (this.renewed?.chapter !== chapter || Date.now() - this.renewed.at > RENEWED_MS) {
      const pages = this.ask(`chapters/${chapter}`).then(async (response) =>
        this.pagesOf(await response.json<ChapterContent>()),
      );
      this.renewed = { chapter, at: Date.now(), pages };
    }
    const path = url.replace(/[?#].*$/, "");
    return (await this.renewed.pages).find((page) => page.startsWith(`${path}?`)) ?? url;
  }

  async getChapterData(_contentId: string, chapterId: string): Promise<ChapterData> {
    const id = chapterId.split("/")[1] ?? "";
    const response = await this.ask(`chapters/${id}`);
    const chapter = await response.json<ChapterContent>();
    return this.chapterData(response, {
      title: labelOf(chapter),
      pages: this.pagesOf(chapter).map((page) => `${page}#chapter=${id}`),
      prose: "",
    });
  }

  getPageTransport(): HttpClient {
    return this.images;
  }

  protected async linkedTitle(url: string): Promise<string> {
    return /\/(?:manga|series)\/([^/?#]+)/.exec(url)?.[1] ?? "";
  }
}
