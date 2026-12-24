/* SPDX-License-Identifier: GPL-3.0-or-later */

import {
  SearchMenuPicker,
  SearchPickerSheet,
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
  parseDate,
  relativeTime,
  resolveSortId,
  sectionById,
  summaryFromHtml,
  withQuery,
} from "../../common/index.ts";
import { SeriesSource } from "../../common/series-source.ts";
import {
  names,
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
  SORTS,
  STATUSES,
  TYPES,
  type ChapterContent,
  type EzManhwaSection,
  type EzManhwaSite,
  type FullTitle,
  type Home,
  type Named,
  type Paged,
  type SiteChapter,
  type SiteTitle,
} from "./model.ts";

/** How long a site's genre list is kept. New genres are rare. */
const GENRES_LIFETIME_MS = 24 * 60 * 60_000;

const PAGE_SIZE = 24;

/** The most chapters the site gives at once. */
const CHAPTERS_PER_PAGE = 100;

/** An average to one decimal. A title nobody has rated has none. */
const scoreOf = (rating: number | null | undefined): string =>
  rating ? String(Math.round(rating * 10) / 10) : "";

const isLocked = ({ requiresPurchase, price = 0 }: SiteChapter): boolean =>
  requiresPurchase ?? price > 0;

function labelOf({ number, title }: SiteChapter): string {
  const name = clean(title ?? "");
  return `Chapter ${number}${name ? ` - ${name}` : ""}`;
}

const genresOf = (genres: readonly Named[]): Option[] =>
  toTags(genres.map(({ slug, name }) => ({ id: slug, name })));

function toCard(title: SiteTitle): Card {
  const score = scoreOf(title.avgRating);
  const chapters = (title.chapters ?? []).map((chapter) => ({
    label: labelOf(chapter),
    age: relativeTime(parseDate(chapter.createdAt)),
    locked: isLocked(chapter),
  }));
  return {
    id: title.slug,
    title: clean(title.title),
    cover: title.cover ?? "",
    type: title.type ?? "",
    status: title.status ?? "",
    genres: (title.genres ?? []).map(({ name }) => name),
    ...(score ? { score } : {}),
    ...(title.discountActive && title.discountPercentage
      ? { discount: `${title.discountPercentage}% Off` }
      : {}),
    ...(chapters.length > 0 ? { chapters } : {}),
  };
}

const toCards = (titles: readonly SiteTitle[]): Card[] =>
  titles.map(toCard).filter(({ id, title, cover }) => id && title && cover);

/** Every site on this software. Its pages ask an API of the site's own, which is read here. */
export abstract class EzManhwaSource extends SeriesSource<EzManhwaSection> {
  protected readonly sorts = SORTS;

  private readonly genres: TimedCache<Option[]>;

  constructor(
    info: SourceInfo & { website: string },
    config: SourceConfig,
    private readonly site: EzManhwaSite,
  ) {
    super(info, config, site.sections);
    this.genres = new TimedCache(`${info.id}.genres`, GENRES_LIFETIME_MS);
  }

  protected override get homeUrl(): string {
    return `${this.site.apiUrl}/home`;
  }

  protected titleUrl(id: string): string {
    return `${this.siteUrl}/series/${id}`;
  }

  protected chapterUrl(titleId: string, chapterId: string): string {
    return `${this.titleUrl(titleId)}/${chapterId}`;
  }

  protected onFrontPage({ from }: EzManhwaSection): boolean {
    return "home" in from;
  }

  protected parseHome(body: string, sections: readonly EzManhwaSection[]): Map<string, Card[]> {
    const home = JSON.parse(body) as Home;
    const rows = new Map<string, Card[]>();
    for (const { id, from } of sections) {
      const cards = toCards(("home" in from && home[from.home]) || []);
      if (cards.length > 0) rows.set(id, cards);
    }
    return rows;
  }

  protected async readRow({ from }: EzManhwaSection): Promise<Card[]> {
    return "sort" in from ? (await this.listing("series", { sort: from.sort }, 1)).cards : [];
  }

  private async listing(
    path: string,
    asked: Record<string, string>,
    page: number,
  ): Promise<Listing> {
    const { data, next } = await this.data<Paged<SiteTitle>>(
      withQuery(`${this.site.apiUrl}/${path}`, { ...asked, page, perPage: PAGE_SIZE }),
    );
    return { cards: toCards(data), isLastPage: next === null };
  }

  protected more(listId: string, page: number): Promise<Listing> | undefined {
    const sort = sectionById(this.site.sections, listId)?.sort;
    return sort === undefined ? undefined : this.listing("series", { sort }, page);
  }

  /** The site looks for a name by itself, and refuses to be asked for anything beside it. */
  protected find(request: SearchRequest, page: number): Promise<Listing> {
    const { query } = request;
    if (query) return this.listing("series/search", { q: query }, page);
    const filters = new FilterReader(request);
    const asked = Object.values(FilterID).map((id) => [id, filters.text(id)] as const);
    return this.listing(
      "series",
      { sort: resolveSortId(SORTS, request), ...Object.fromEntries(asked) },
      page,
    );
  }

  /** Without the site's genres search still takes everything else. */
  async getSearchForm(): Promise<SearchForm> {
    const genres = await this.genres
      .get(async () => genresOf(await this.data<Named[]>(`${this.site.apiUrl}/series/genres`)))
      .catch((): Option[] => []);
    return buildSearchForm({
      fields: [
        SearchMenuPicker({ id: FilterID.Status, title: "Status", options: STATUSES }),
        SearchMenuPicker({ id: FilterID.Type, title: "Type", options: TYPES }),
        ...(genres.length > 0
          ? [SearchPickerSheet({ id: FilterID.Genre, title: "Genre", options: genres })]
          : []),
      ],
    });
  }

  protected async readDetails(id: string): Promise<Details> {
    const title = await this.data<FullTitle>(`${this.site.apiUrl}/series/${id}`);
    const { stats } = title;
    const score = scoreOf(stats?.averageRating ?? title.avgRating);
    const reviews = stats?.reviewCount ? ` (${stats.reviewCount})` : "";
    return {
      title: clean(title.title),
      cover: title.cover ?? "",
      // Some breaks arrive spelled out, a backslash and a letter each.
      summary: summaryFromHtml((title.description ?? "").replace(/\\r\\n|\\n/g, "\n")),
      authors: names(clean(title.author ?? "")),
      artists: names(clean(title.artist ?? "")),
      type: title.type ?? "",
      status: title.status ?? "",
      tags: genresOf(title.genres ?? []),
      otherTitles: otherNames((title.alternativeTitles ?? "").replace(/\//g, " / ")),
      facts: [
        { key: "Rating", value: score && `${Mark.Rating} ${score}${reviews}` },
        { key: "Chapters", value: String(stats?.chapterCount || "") },
        { key: "Released", value: /^\d{4}/.exec(title.releaseDate ?? "")?.[0] ?? "" },
      ],
    };
  }

  protected async readChapters(id: string): Promise<ChapterRow[]> {
    const pageAt = (page: number) =>
      this.data<Paged<SiteChapter>>(
        withQuery(`${this.site.apiUrl}/series/${id}/chapters`, {
          page,
          perPage: CHAPTERS_PER_PAGE,
          sort: "desc",
        }),
      );
    const first = await pageAt(1);
    const rest = await Promise.all(
      Array.from({ length: Math.max(0, first.totalPages - 1) }, (_, index) => pageAt(index + 2)),
    );
    return [first, ...rest]
      .flatMap(({ data }) => data)
      .map((chapter) => ({
        id: chapter.slug,
        label: labelOf(chapter),
        date: parseDate(chapter.createdAt),
        locked: isLocked(chapter),
      }));
  }

  async getChapterData(contentId: string, chapterId: string): Promise<ChapterData> {
    let response: HttpResponse;
    try {
      response = await this.http.get(
        `${this.site.apiUrl}/series/${contentId}/chapters/${chapterId}`,
      );
    } catch (error) {
      throw challengeAtRoot(error, this.siteUrl);
    }
    const chapter = await response.json<ChapterContent>();
    const { content, images = [], series } = chapter;
    return this.chapterData(
      response,
      {
        title: labelOf(chapter),
        pages: images.sort((one, other) => one.order - other.order).map(({ url }) => url),
        prose: content ? proseOf(load(content, null, false).root().contents(), this.siteUrl) : "",
      },
      series.type === "NOVEL",
    );
  }

  protected async linkedTitle(url: string): Promise<string> {
    return /\/series\/([^/?#]+)/.exec(url)?.[1] ?? "";
  }
}
