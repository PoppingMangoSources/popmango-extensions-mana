/* SPDX-License-Identifier: GPL-3.0-or-later */

import {
  HttpStatusError,
  SearchExcludableMultiPickerSheet,
  SearchMenuPicker,
  SearchMultiPicker,
  SearchTextField,
  SearchToggle,
  type ChapterData,
  type HttpClient,
  type HttpResponse,
  type Option,
  type SearchForm,
  type SearchRequest,
  type SourceConfig,
  type SourceInfo,
} from "@mana-app/types";

import {
  FilterReader,
  IMAGE_ACCEPT,
  Mark,
  TimedCache,
  buildSearchForm,
  challengeAtRoot,
  clean,
  compactCount,
  imageClient,
  parseDate,
  relativeTime,
  resolveSortId,
  sectionById,
  withQuery,
} from "../../common/index.ts";
import { SeriesSource } from "../../common/series-source.ts";
import {
  toTags,
  type Card,
  type ChapterRow,
  type Details,
  type Listing,
} from "../../common/series.ts";
import {
  BEST_MATCH,
  COLLECTION,
  DEMOGRAPHICS,
  FORMATS,
  FilterID,
  RATINGS,
  SORTS,
  STATUSES,
  TYPES,
  type Collection,
  type FullTitle,
  type Home,
  type MangaKSection,
  type MangaKSite,
  type SiteChapter,
  type SiteTitle,
  type Titles,
} from "./model.ts";

/** How long a site's genre list is kept. New genres are rare. */
const GENRES_LIFETIME_MS = 24 * 60 * 60_000;

const COLLECTIONS = 12;

/** What a title's rating comes to among genres, which is where the rest of its rating is read. */
const RATED: Record<string, string> = {
  suggestive: "Mature",
  erotica: "Adult",
  pornographic: "Adult",
};

const labelOf = ({ name }: SiteChapter): string => clean(name ?? "");

/** An average to one decimal. A title nobody has rated has a zero. */
const scoreOf = (rating: number | null | undefined): string =>
  rating ? String(Math.round(rating * 10) / 10) : "";

function toCard(title: SiteTitle): Card {
  const { id, name, cover, status, genres, genre_slugs: slugs } = title;
  const newest = title.latest_chapter ? [title.latest_chapter] : (title.latest_chapters ?? []);
  const chapters = newest.map((chapter) => ({
    label: labelOf(chapter),
    age: relativeTime(parseDate(chapter.updated_at)),
    locked: false,
  }));
  const score = scoreOf(title.rating);
  return {
    id,
    title: clean(name),
    cover: cover ?? "",
    status: status ?? "",
    genres: genres?.map((genre) => genre.name) ?? (slugs ?? "").replace(/-/g, " ").split(","),
    ...(score ? { score } : {}),
    ...(chapters.length > 0 ? { chapters } : {}),
  };
}

const toCards = (titles: readonly SiteTitle[]): Card[] => {
  const cards = titles.map(toCard).filter(({ id, title, cover }) => id && title && cover);
  return [...new Map(cards.map((card) => [card.id, card])).values()];
};

function toCollection({ id, name, titles_count: count, preview_covers: covers }: Collection): Card {
  return {
    id: COLLECTION + id,
    opens: COLLECTION + id,
    title: clean(name),
    cover: covers?.[0] ?? "",
    ...(count ? { note: `${count} Titles` } : {}),
  };
}

/** Every site on this software. Its pages ask an API of the site's own, which is read here. */
export abstract class MangaKSource extends SeriesSource<MangaKSection> {
  protected readonly sorts = SORTS;

  private readonly genres: TimedCache<Option[]>;
  /** Covers and pages alike are refused without the site's referer. */
  private readonly images = imageClient({ referer: `${this.siteUrl}/`, accept: IMAGE_ACCEPT });

  constructor(
    info: SourceInfo & { website: string },
    config: SourceConfig,
    private readonly site: MangaKSite,
  ) {
    super(info, config, site.sections);
    this.genres = new TimedCache(`${info.id}.genres`, GENRES_LIFETIME_MS);
  }

  protected override get homeUrl(): string {
    return `${this.site.apiUrl}/titles/home`;
  }

  /** The site adds the names of the title and the chapter to their ids by itself. */
  protected titleUrl(id: string): string {
    return `${this.siteUrl}/titles/${id}`;
  }

  protected chapterUrl(titleId: string, chapterId: string): string {
    return `${this.titleUrl(titleId)}/${chapterId}`;
  }

  /** Every answer of the API's is wrapped the same way. */
  private async ask<T>(path: string): Promise<T> {
    return (await this.data<{ data: T }>(`${this.site.apiUrl}/${path}`)).data;
  }

  protected onFrontPage({ from }: MangaKSection): boolean {
    return "home" in from;
  }

  protected parseHome(body: string, sections: readonly MangaKSection[]): Map<string, Card[]> {
    const { data } = JSON.parse(body) as { data: Home };
    const rows = new Map<string, Card[]>();
    for (const { id, from, ranked } of sections) {
      const found = "home" in from ? data[from.home] : undefined;
      const cards = toCards(Array.isArray(found) ? found : (found?.items ?? []));
      if (cards.length === 0) continue;
      rows.set(
        id,
        ranked ? cards.map((card, index) => ({ ...card, rank: `#${index + 1}` })) : cards,
      );
    }
    return rows;
  }

  protected async readRow({ from }: MangaKSection): Promise<Card[]> {
    if ("list" in from) return (await this.listing(from.list, 1)).cards;
    if (!("collections" in from)) return [];
    const { items } = await this.ask<{ items: Collection[] }>(`lists?limit=${COLLECTIONS}`);
    return items.map(toCollection).filter(({ cover }) => cover);
  }

  private async listing(path: string, page: number): Promise<Listing> {
    const { items, pagination } = await this.ask<Titles>(withQuery(path, { page }));
    return { cards: toCards(items), isLastPage: !pagination?.has_next };
  }

  private async collection(id: string, page: number): Promise<Listing> {
    const { titles } = await this.ask<{ titles: Titles }>(`lists/${id}?page=${page}`);
    return { cards: toCards(titles.items), isLastPage: !titles.pagination?.has_next };
  }

  protected more(listId: string, page: number): Promise<Listing> | undefined {
    if (listId.startsWith(COLLECTION))
      return this.collection(listId.slice(COLLECTION.length), page);
    const list = sectionById(this.site.sections, listId)?.list;
    return list === undefined ? undefined : this.listing(list, page);
  }

  protected find(request: SearchRequest, page: number): Promise<Listing> {
    const filters = new FilterReader(request);
    const genres = filters.excludable(FilterID.Genres);
    const sort = resolveSortId(SORTS, request);
    const several = (id: string) => filters.options(id).join(",");
    const ticked = (id: string) => (filters.toggle(id) ? "true" : "");
    const count = (id: string) => Math.trunc(filters.number(id, 0)) || undefined;
    return this.listing(
      withQuery("titles/search", {
        q: request.query,
        sort: sort === BEST_MATCH ? "" : sort,
        [FilterID.Type]: several(FilterID.Type),
        [FilterID.Status]: filters.text(FilterID.Status),
        [FilterID.Rating]: several(FilterID.Rating),
        [FilterID.Genres]: genres.included.join(","),
        [FilterID.GenreMatch]:
          genres.included.length > 1 && filters.toggle(FilterID.GenreMatch) ? "or" : "",
        exclude: genres.excluded.join(","),
        [FilterID.Demographic]: several(FilterID.Demographic),
        [FilterID.Formats]: several(FilterID.Formats),
        [FilterID.Uncensored]: ticked(FilterID.Uncensored),
        [FilterID.Raw]: ticked(FilterID.Raw),
        [FilterID.MinChapters]: count(FilterID.MinChapters),
        [FilterID.MaxChapters]: count(FilterID.MaxChapters),
        [FilterID.Author]: filters.text(FilterID.Author),
      }),
      page,
    );
  }

  private async readGenres(): Promise<Option[]> {
    const { items } = await this.ask<{ items: { name: string; slug: string }[] }>("genres");
    return toTags(items.map(({ name, slug }) => ({ id: slug, name })));
  }

  /** Without the site's genres search still takes everything else. */
  async getSearchForm(): Promise<SearchForm> {
    const genres = await this.genres.get(() => this.readGenres()).catch((): Option[] => []);
    return buildSearchForm({
      fields: [
        SearchMultiPicker({ id: FilterID.Type, title: "Type", options: TYPES }),
        SearchMenuPicker({ id: FilterID.Status, title: "Status", options: STATUSES }),
        SearchMultiPicker({ id: FilterID.Rating, title: "Content Rating", options: RATINGS }),
        ...(genres.length > 0
          ? [
              SearchExcludableMultiPickerSheet({
                id: FilterID.Genres,
                title: "Genres",
                options: genres,
              }),
              SearchToggle({ id: FilterID.GenreMatch, title: "Match Any Genre" }),
            ]
          : []),
        // A site of webtoons has editions of them, and files nothing under the other two.
        ...(this.site.webtoons
          ? [
              SearchToggle({ id: FilterID.Uncensored, title: "Uncensored" }),
              SearchToggle({ id: FilterID.Raw, title: "Raw" }),
            ]
          : [
              SearchMultiPicker({
                id: FilterID.Demographic,
                title: "Demographics",
                options: DEMOGRAPHICS,
              }),
              SearchMultiPicker({ id: FilterID.Formats, title: "Formats", options: FORMATS }),
            ]),
        SearchTextField({ id: FilterID.MinChapters, title: "Min Chapters", placeholder: "10" }),
        SearchTextField({ id: FilterID.MaxChapters, title: "Max Chapters", placeholder: "200" }),
        SearchTextField({ id: FilterID.Author, title: "Author" }),
      ],
    });
  }

  protected async readDetails(id: string, bare: boolean): Promise<Details> {
    const [{ title }, related] = await Promise.all([
      this.ask<{ title: FullTitle }>(`titles/${id}`),
      bare ? [] : this.ask<SiteTitle[]>(`recommendations/${id}`).catch((): SiteTitle[] => []),
    ]);
    const { stats } = title;
    const score = scoreOf(title.rating_stats?.average || title.rating);
    const rated = RATED[title.content_rating ?? ""];
    const people = (named: FullTitle["authors"]) => [
      ...new Set((named ?? []).flatMap(({ name }) => clean(name) || [])),
    ];
    return {
      title: clean(title.name),
      cover: title.cover ?? "",
      summary: (title.summary ?? "").trim(),
      authors: people(title.authors),
      artists: people(title.artists),
      type: title.type?.name ?? (this.site.webtoons ? "Manhwa" : ""),
      status: title.status ?? "",
      tags: toTags((title.genres ?? []).map(({ name, slug }) => ({ id: slug, name }))),
      ...(rated ? { hiddenGenres: [rated] } : {}),
      otherTitles: (title.alt_names ?? []).flatMap(({ name }) => clean(name) || []),
      facts: [
        { key: "Rating", value: score && `${Mark.Rating} ${score}` },
        { key: "Views", value: stats?.views ? `${Mark.Views} ${compactCount(stats.views)}` : "" },
        {
          key: "Bookmarks",
          value: stats?.bookmarks_count
            ? `${Mark.Likes} ${compactCount(stats.bookmarks_count)}`
            : "",
        },
        { key: "Chapters", value: String(stats?.chapters_count || "") },
        { key: "Released", value: /^\d{4}/.exec(title.release_date ?? "")?.[0] ?? "" },
      ],
      related: { title: "You May Also Like", cards: toCards(related) },
    };
  }

  protected async readChapters(id: string): Promise<ChapterRow[]> {
    const { chapters } = await this.ask<{ chapters: SiteChapter[] }>(`titles/${id}/chapters`);
    return chapters.map((chapter) => ({
      id: chapter.id,
      label: labelOf(chapter),
      date: parseDate(chapter.updated_at),
      locked: false,
    }));
  }

  async getChapterData(contentId: string, chapterId: string): Promise<ChapterData> {
    let response: HttpResponse;
    try {
      response = await this.http.get(
        `${this.site.apiUrl}/titles/${contentId}/chapters/${chapterId}`,
      );
    } catch (error) {
      throw challengeAtRoot(error, this.siteUrl);
    }
    const { data } = await response.json<{
      data: { chapter: SiteChapter & { images?: string[] | null } };
    }>();
    const { chapter } = data;
    return this.chapterData(response, {
      title: labelOf(chapter),
      pages: (chapter.images ?? []).filter(Boolean),
      prose: "",
    });
  }

  /** A link has the title's id in it, except an old one, which has the name alone. */
  protected async linkedTitle(url: string): Promise<string> {
    const [first = "", second = ""] = url.replace(/^https:\/\/[^/]+\/|[?#].*$/g, "").split("/");
    if (first === "titles") return second.replace(/-.*$/, "");
    if (!/^[a-z0-9-]+$/.test(first)) return "";
    try {
      return (await this.ask<{ title_sqid: string }>(`titles/by-slug/${first}`)).title_sqid;
    } catch (error) {
      if (error instanceof HttpStatusError && error.response.status === 404) return "";
      throw error;
    }
  }

  getCoverTransport(): HttpClient {
    return this.images;
  }

  getPageTransport(): HttpClient {
    return this.images;
  }
}
