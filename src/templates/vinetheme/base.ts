/* SPDX-License-Identifier: GPL-3.0-or-later */

import {
  SearchExcludableMultiPickerSheet,
  SearchMultiPicker,
  SearchTextField,
  SearchToggle,
  type ChapterData,
  type HttpResponse,
  type Option,
  type SearchForm,
  type SearchRequest,
  type SourceConfig,
  type SourceInfo,
} from "@mana-app/types";
import { load } from "cheerio";

import {
  FilterReader,
  Mark,
  TimedCache,
  buildSearchForm,
  challengeAtRoot,
  clean,
  compactCount,
  parseDate,
  relativeTime,
  resolveSortId,
  resolveUrl,
  sectionById,
  summaryFromHtml,
  textToHtml,
  withQuery,
} from "../../common/index.ts";
import { isNode, parseFlight, type FlightNode } from "../../common/flight.ts";
import { SeriesSource } from "../../common/series-source.ts";
import {
  names,
  proseOf,
  toTags,
  type Card,
  type ChapterRow,
  type Details,
  type Listing,
} from "../../common/series.ts";
import {
  COLLECTION,
  COLLECTIONS,
  COMIC_TYPES,
  FilterID,
  NOVEL_TYPES,
  ORIGINS,
  SORTS,
  STATUSES,
  type Collection,
  type FullChapter,
  type FullTitle,
  type HomeList,
  type Pagination,
  type ReaderChapter,
  type ReaderPage,
  type SiteTitle,
  type Titles,
  type VineSection,
  type VineSite,
} from "./model.ts";

/** How long a site's genres and tags are kept. New ones are rare. */
const FACETS_LIFETIME_MS = 24 * 60 * 60_000;

const PAGE_SIZE = 24;

/** The genre the site files everything under that it marks as adult. */
const ADULT = "adult";

const NOVELS = new Set(NOVEL_TYPES.map(({ title }) => title.toUpperCase().replace(/ /g, "_")));

const isNovel = ({ type }: { type: string }): boolean => NOVELS.has(type.toUpperCase());

/** The id a title is kept under: which half of the site it is in, then its slug there. */
const idOf = (title: SiteTitle): string => `${isNovel(title) ? "novel" : "comic"}/${title.slug}`;

/** The site gives its marks out of ten and shows them out of five. */
const scoreOf = (rating: number | null | undefined): string =>
  rating ? (rating / 2).toFixed(1) : "";

/**
 * The address a page's data is asked for at. Without the bare parameter the site answers with
 * a redirect to the same address with it, which doubles the wait.
 */
const dataUrl = (url: string): string => `${url}${url.includes("?") ? "&" : "?"}_rsc`;

/** Every object in a page's data, once each. */
function nodesOf(body: string): FlightNode[] {
  const found: FlightNode[] = [];
  const seen = new Set<unknown>();
  const open: unknown[] = [parseFlight(body)];
  while (open.length > 0) {
    const value = open.pop();
    if (typeof value !== "object" || value === null || seen.has(value)) continue;
    seen.add(value);
    if (isNode(value)) found.push(value);
    open.push(...Object.values(value));
  }
  return found;
}

/** Which of the front page's lists this is. Most are called `series` and nothing else. */
function listName(key: string, owner: FlightNode, first: object): HomeList | undefined {
  if (key === "initialSlides") return "slides";
  if (key === "novels") return "popular";
  if (key === "rows") return "top";
  if (key === COLLECTIONS) return COLLECTIONS;
  if (key !== "series") return undefined;
  if ("windowHours" in owner) return "new";
  if ("sizeSnapshot" in owner) return "picks";
  if ("lastChapterAt" in first) return "latest";
  return "salePercent" in first ? "sale" : undefined;
}

function homeLists(html: string): Map<HomeList, unknown[]> {
  const lists = new Map<HomeList, unknown[]>();
  for (const node of nodesOf(html)) {
    for (const [key, value] of Object.entries(node)) {
      if (!Array.isArray(value) || !isNode(value[0])) continue;
      const name = listName(key, node, value[0]);
      if (name && !lists.has(name)) lists.set(name, value);
    }
  }
  return lists;
}

/** A chapter's label. Its title can be a name, its number again, both, or nothing. */
function chapterLabel({ number, title }: FullChapter): string {
  const said = clean(title);
  const numbered = new RegExp(
    `(?:^|\\W)(?:chapter|ch|episode|ep)\\.?\\s*0*${number}(?![\\d.]*\\d)`,
    "i",
  );
  const match = numbered.exec(said);
  if (match?.index === 0) return said;
  const name = match ? said.slice(0, match.index).replace(/\W+$/, "") : said;
  return `Chapter ${number} ${name === String(number) ? "" : name}`.trim();
}

/** Every site on this theme. A site's `main.ts` says which rows its front page has. */
export abstract class VineSource extends SeriesSource<VineSection> {
  protected readonly sorts = SORTS;

  /** What the site's own scripts send, for a page's data without the page around it. */
  protected override readonly headers: Record<string, string> = { rsc: "1" };

  private readonly facets: TimedCache<{ genres: Option[]; tags: Option[] }>;
  /** Where the titles met so far have their pages, by id. */
  private readonly addresses = new Map<string, string>();

  constructor(
    info: SourceInfo & { website: string },
    config: SourceConfig,
    private readonly site: VineSite,
  ) {
    super(info, config, site.sections);
    this.facets = new TimedCache(`${info.id}.facets`, FACETS_LIFETIME_MS);
  }

  protected override get homeUrl(): string {
    return dataUrl(super.homeUrl);
  }

  /** A title met under its own slug alone is sent on by the site to where its page is. */
  protected titleUrl(id: string): string {
    return `${this.siteUrl}/series/${this.addresses.get(id) ?? id}`;
  }

  protected chapterUrl(titleId: string, chapterId: string): string {
    return `${this.titleUrl(titleId)}/chapter/${chapterId}`;
  }

  /** A page's data. The site answers a move with the new address instead of a redirect. */
  private async pageData(url: string): Promise<{ response: HttpResponse; nodes: FlightNode[] }> {
    try {
      let response = await this.http.get(dataUrl(url));
      let body = await response.text();
      const moved = /NEXT_REDIRECT;\w+;(\/[^;"]+)/.exec(body)?.[1];
      if (moved) {
        response = await this.http.get(dataUrl(this.siteUrl + moved));
        body = await response.text();
      }
      return { response, nodes: nodesOf(body) };
    } catch (error) {
      throw challengeAtRoot(error, this.siteUrl);
    }
  }

  protected onFrontPage({ from }: VineSection): boolean {
    return "home" in from;
  }

  protected parseHome(html: string, sections: readonly VineSection[]): Map<string, Card[]> {
    const lists = homeLists(html);
    const rows = new Map<string, Card[]>();
    for (const { id, from } of sections) {
      if (!("home" in from)) continue;
      const entries = lists.get(from.home) ?? [];
      const cards =
        from.home === COLLECTIONS
          ? this.collections(entries as Collection[])
          : this.row(entries as SiteTitle[], from.home, from.novels);
      if (cards.length > 0) rows.set(id, cards);
    }
    return rows;
  }

  private row(entries: readonly SiteTitle[], list: HomeList, novels = false): Card[] {
    const cards = this.cards(
      list === "latest" ? entries.filter((entry) => isNovel(entry) === novels) : entries,
    );
    // The pill goes to what the row is about, which a rating would be shown before.
    return list === "sale" ? cards.map((card) => ({ ...card, score: "" })) : cards;
  }

  private toCard(entry: SiteTitle): Card {
    const { title, coverImage, type, status, rating, salePercent, genres, genreSlugs } = entry;
    const id = idOf(entry);
    this.addresses.set(id, id.replace(/[^/]*$/, entry.urlSlug || entry.slug));
    const chapters = (entry.chapters ?? []).map((chapter) => ({
      label: `Chapter ${chapter.number}`,
      age: relativeTime(parseDate(chapter.publishedAt)),
      locked: Boolean(chapter.isLocked) && !chapter.isFree,
    }));
    const score = scoreOf(rating);
    const named = (genres ?? []).map(({ genre }) => genre?.name || genre?.slug || "");
    return {
      id,
      title: clean(title),
      cover: this.image(coverImage),
      type,
      status: status ?? "",
      genres: (named.length > 0 ? named : (genreSlugs ?? [])).map((name) =>
        name.replace(/-/g, " "),
      ),
      ...(score ? { score } : {}),
      ...(entry.nsfw || entry.isMature ? { adult: true } : {}),
      ...(salePercent ? { discount: `${salePercent}% Off` } : {}),
      ...(chapters.length > 0 ? { chapters } : {}),
    };
  }

  private cards(entries: readonly SiteTitle[]): Card[] {
    const cards = new Map<string, Card>();
    for (const entry of entries) {
      if (this.site.comicsOnly && isNovel(entry)) continue;
      const card = this.toCard(entry);
      if (card.cover) cards.set(card.id, card);
    }
    return [...cards.values()];
  }

  private collections(entries: readonly Collection[]): Card[] {
    return entries.map(({ slug, name, seriesCount, covers }) => ({
      id: COLLECTION + slug,
      title: clean(name),
      cover: this.image(covers?.[0]?.coverImage),
      opens: COLLECTION + slug,
      ...(seriesCount ? { note: `${seriesCount} Series` } : {}),
    }));
  }

  private image(address: string | null | undefined): string {
    return address ? resolveUrl(address, this.siteUrl) : "";
  }

  private async titles(
    page: number,
    { exgenre, ...parameters }: Record<string, string | number | undefined>,
    query = "",
  ): Promise<Listing> {
    // Asked of the site too, so that a page of results is a full one.
    const unwanted = (await this.hidesAdult()) ? ADULT : "";
    const { data, meta } = await this.data<Titles>(
      withQuery(`${this.siteUrl}/api/series${query && `?${query}`}`, {
        limit: PAGE_SIZE,
        page,
        ...(query.includes("contentMode=")
          ? {}
          : { contentMode: this.site.comicsOnly ? "comics" : "all" }),
        ...parameters,
        exgenre: [exgenre, unwanted].filter(Boolean).join(","),
      }),
    );
    return { cards: this.cards(data), isLastPage: !meta.hasMore };
  }

  protected async readRow({ from }: VineSection): Promise<Card[]> {
    return "query" in from ? (await this.titles(1, {}, from.query)).cards : [];
  }

  /** The collections, or the titles in one, a page of the site at a time. */
  private async shelf(path: string, page: number): Promise<Listing> {
    const { nodes } = await this.pageData(withQuery(`${this.siteUrl}/${path}`, { page }));
    const shelf = nodes.find((node) => isNode(node["pagination"])) ?? {};
    const { currentPage, totalPages } = (shelf["pagination"] ?? {}) as Partial<Pagination>;
    const members = shelf["members"] as { series: SiteTitle }[] | undefined;
    return {
      cards: members
        ? this.cards(members.map(({ series }) => series))
        : this.collections((shelf[COLLECTIONS] ?? []) as Collection[]),
      isLastPage: (currentPage ?? 1) >= (totalPages ?? 1),
    };
  }

  protected more(listId: string, page: number): Promise<Listing> | undefined {
    if (listId.startsWith(COLLECTION)) {
      return this.shelf(`${COLLECTIONS}/${listId.slice(COLLECTION.length)}`, page);
    }
    const list = sectionById(this.site.sections, listId)?.list;
    if (list === COLLECTIONS) return this.shelf(list, page);
    return list === undefined ? undefined : this.titles(page, {}, list);
  }

  protected find(request: SearchRequest, page: number): Promise<Listing> {
    const filters = new FilterReader(request);
    const genres = filters.excludable(FilterID.Genres);
    const tags = filters.excludable(FilterID.Tags);
    return this.titles(page, {
      q: request.query,
      sort: resolveSortId(SORTS, request),
      genre: genres.included.join(","),
      exgenre: genres.excluded.join(","),
      tag: tags.included.join(","),
      extag: tags.excluded.join(","),
      type: filters.options(FilterID.Type).join(","),
      status: filters.options(FilterID.Status).join(","),
      origin: filters.options(FilterID.Origin).join(","),
      sale: filters.toggle(FilterID.OnSale) ? "true" : "",
      images: filters.toggle(FilterID.Illustrated) ? "true" : "",
      pair: filters.toggle(FilterID.BothKinds) ? "1" : "",
      ch_min: filters.number(FilterID.MinChapters, 0) || undefined,
      ch_max: filters.number(FilterID.MaxChapters, 0) || undefined,
    });
  }

  private async readFacets(): Promise<{ genres: Option[]; tags: Option[] }> {
    type Facet = { name: string; slug: string };
    const { genres, tags } = await this.data<{ genres: Facet[]; tags?: Facet[] }>(
      `${this.siteUrl}/api/series/facets`,
    );
    const options = (facets: readonly Facet[]): Option[] =>
      toTags(facets.map(({ slug, name }) => ({ id: slug, name })))
        .map(({ id, title }) => ({ id, title }))
        .sort((left, right) => (left.title < right.title ? -1 : 1));
    return { genres: options(genres), tags: options(tags ?? []) };
  }

  /** Without the site's genres search still takes everything else. */
  async getSearchForm(): Promise<SearchForm> {
    const { genres, tags } = await this.facets
      .get(() => this.readFacets())
      .catch(() => ({ genres: [], tags: [] }));
    const sheet = (id: string, title: string, options: Option[]) =>
      options.length > 0 ? [SearchExcludableMultiPickerSheet({ id, title, options })] : [];
    const { comicsOnly } = this.site;
    return buildSearchForm({
      fields: [
        SearchMultiPicker({
          id: FilterID.Type,
          title: "Type",
          options: comicsOnly ? COMIC_TYPES : [...COMIC_TYPES, ...NOVEL_TYPES],
        }),
        SearchMultiPicker({ id: FilterID.Status, title: "Status", options: STATUSES }),
        SearchMultiPicker({ id: FilterID.Origin, title: "Origin", options: ORIGINS }),
        ...sheet(FilterID.Genres, "Genres", genres),
        ...sheet(FilterID.Tags, "Tags", tags),
        SearchTextField({ id: FilterID.MinChapters, title: "Min Chapters", placeholder: "10" }),
        SearchTextField({ id: FilterID.MaxChapters, title: "Max Chapters", placeholder: "200" }),
        SearchToggle({ id: FilterID.OnSale, title: "On Sale" }),
        ...(comicsOnly
          ? []
          : [
              SearchToggle({ id: FilterID.Illustrated, title: "Illustrated" }),
              SearchToggle({ id: FilterID.BothKinds, title: "Novel + Comic" }),
            ]),
      ],
    });
  }

  /** The slug a link names can be a comic's and a novel's both, so its page says which it is. */
  protected async linkedTitle(url: string): Promise<string> {
    const path = /\/series\/((?:comic|novel)\/[^/?#]+)/.exec(url)?.[1];
    if (!path) return "";
    const { nodes } = await this.pageData(`${this.siteUrl}/series/${path}`);
    const series = nodes.find((node) => "similarSeries" in node)?.["series"];
    return isNode(series) ? idOf(series as SiteTitle) : "";
  }

  private async title(id: string, chapters: "all" | "none"): Promise<FullTitle> {
    const slug = id.slice(id.indexOf("/") + 1);
    const title = await this.data<FullTitle>(
      `${this.siteUrl}/api/ai/series/${encodeURIComponent(slug)}?chapters=${chapters}`,
    );
    const address = /\/series\/(.+)$/.exec(title.url)?.[1];
    if (address) this.addresses.set(id, address);
    return title;
  }

  private async related(id: string): Promise<Card[]> {
    const { nodes } = await this.pageData(this.titleUrl(id));
    const similar = nodes.find((node) => "similarSeries" in node)?.["similarSeries"];
    return this.cards((similar ?? []) as SiteTitle[]);
  }

  protected async readDetails(id: string, bare: boolean): Promise<Details> {
    const [title, related] = await Promise.all([
      this.title(id, "none"),
      bare ? [] : this.related(id).catch((): Card[] => []),
    ]);
    const { genres, genre_slugs: slugs, rating, rating_count: ratings, views, bookmarks } = title;
    const name = clean(title.title);
    const score = scoreOf(rating);
    return {
      title: name,
      cover: this.image(title.cover_image),
      summary: summaryFromHtml(title.description ?? ""),
      authors: names(title.author ?? ""),
      artists: names(title.artist ?? ""),
      // Fanfiction and the like are novels here, which decides the reader, and only these say so.
      type: isNovel(title) && !/^(?:light_|web_)?novel$/i.test(title.type) ? "Novel" : title.type,
      status: title.status ?? "",
      tags: toTags(
        (genres ?? []).map((genre, index) => ({ id: slugs?.[index] ?? "", name: genre })),
      ),
      ...(title.is_nsfw ? { hiddenGenres: ["Adult"] } : {}),
      otherTitles: [title.original_title, ...(title.alternative_titles ?? [])].flatMap(
        (other) => clean(other) || [],
      ),
      facts: [
        {
          key: "Rating",
          value: score && `${Mark.Rating} ${score}${ratings ? ` (${compactCount(ratings)})` : ""}`,
        },
        { key: "Views", value: views ? `${Mark.Views} ${compactCount(views)}` : "" },
        { key: "Bookmarks", value: bookmarks ? `${Mark.Likes} ${compactCount(bookmarks)}` : "" },
        { key: "Chapters", value: String(title.chapter_count || "") },
        { key: "Team", value: clean(title.team?.name) },
      ],
      related: { title: `If You Liked ${name}, You Might Like`, cards: related },
    };
  }

  protected async readChapters(id: string): Promise<ChapterRow[]> {
    const { chapters } = await this.title(id, "all");
    return (chapters ?? [])
      .sort((left, right) => right.number - left.number)
      .map((chapter) => ({
        id: String(chapter.number),
        label: chapterLabel(chapter),
        date: parseDate(chapter.published_at),
        locked: chapter.is_free === false,
      }));
  }

  /** Where a chapter's pages are. One without them all has none, rather than opening with gaps. */
  protected async pagesOf(pages: readonly ReaderPage[], _chapterId: string): Promise<string[]> {
    const addresses = pages.map(({ imageUrl }) => this.image(imageUrl));
    return addresses.every(Boolean) ? addresses : [];
  }

  async getChapterData(contentId: string, chapterId: string): Promise<ChapterData> {
    const { response, nodes } = await this.pageData(this.chapterUrl(contentId, chapterId));
    const reader = nodes.find((node) => "isUnlocked" in node && isNode(node["chapter"]));
    const {
      id = "",
      title,
      content,
      pages,
    } = (reader?.["chapter"] ?? {}) as Partial<ReaderChapter>;
    const written = content ?? "";
    const $ = load(written, null, false);
    return this.chapterData(
      response,
      {
        title: chapterLabel({ number: Number(chapterId), title: title ?? "" }),
        pages: await this.pagesOf(
          (pages ?? []).sort((left, right) => left.pageNumber - right.pageNumber),
          id,
        ),
        prose: /<(?:p|div|br)\b/i.test(written)
          ? proseOf($.root().contents(), this.siteUrl)
          : textToHtml(written),
      },
      contentId.startsWith("novel/"),
    );
  }
}
