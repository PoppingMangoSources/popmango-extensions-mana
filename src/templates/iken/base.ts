/* SPDX-License-Identifier: GPL-3.0-or-later */

import { load } from "cheerio";
import {
  HttpStatusError,
  SearchDatePicker,
  SearchExcludableMultiPickerSheet,
  SearchMultiPicker,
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
  parseDate,
  relativeTime,
  resolveSortId,
  sectionById,
  summaryFromHtml,
  text,
  withQuery,
} from "../../common/index.ts";
import { SeriesSource } from "../../common/series-source.ts";
import {
  genreName,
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
  FilterID,
  SORTS,
  STATUSES,
  TYPES,
  type ChapterUpdate,
  type Collection,
  type FullPost,
  type Genre,
  type IkenSection,
  type ListQuery,
  type Post,
  type PostChapter,
  type ReaderChapter,
  type TopSeries,
} from "./model.ts";
import { Payload } from "./payload.ts";

/** How long a site's genre list is kept. New genres are rare. */
const GENRES_LIFETIME_MS = 24 * 60 * 60_000;

const PAGE_SIZE = 24;

const RELATED = 12;

/** An address as an image needs it: the site leaves the spaces of a file's name in. */
export function imageUrl(url: string | null | undefined): string {
  return (url ?? "").trim().replace(/ /g, "%20");
}

function isNovel({ isNovel: stated, seriesType, postTitle }: Post): boolean {
  return Boolean(stated) || seriesType === "NOVEL" || /[([]novel[)\]]\s*$/i.test(postTitle);
}

function isLocked({ isLocked: locked, isAccessible }: PostChapter): boolean {
  return Boolean(locked) || isAccessible === false;
}

/** A front-page row can give a genre without its name. */
const genreNames = (genres: readonly Genre[] | null | undefined): string[] =>
  (genres ?? []).flatMap(({ name }) => (name ? genreName(name) : []));

/** A chapter as the site names it. Some have a stray mark where a title would be. */
function chapterLabel({ number, title }: { number: number; title?: string | null }): string {
  return clean(`Chapter ${number} ${/^\s*(\.\s*\d*)?\s*$/.test(title ?? "") ? "" : title}`);
}

function toCard(post: Post): Card {
  const { slug, postTitle, featuredImage, seriesType, seriesStatus, averageRating } = post;
  const chapters = (post.chapters ?? []).map((chapter) => ({
    label: `Chapter ${chapter.number}`,
    age: relativeTime(parseDate(chapter.becameFreeAt ?? chapter.createdAt)),
    locked: isLocked(chapter),
  }));
  return {
    id: slug,
    title: clean(postTitle),
    cover: imageUrl(featuredImage),
    type: isNovel(post) ? "Novel" : (seriesType ?? ""),
    status: seriesStatus ?? "",
    genres: genreNames(post.genres),
    ...(averageRating ? { score: String(averageRating) } : {}),
    ...(chapters.length > 0 ? { chapters } : {}),
  };
}

function toRanked({ slug, title, coverImage, tags }: TopSeries): Card {
  return {
    id: slug,
    title: clean(title),
    cover: imageUrl(coverImage),
    genres: genreNames(tags),
  };
}

function toCollection({ slug, title, coverImage, worksCount }: Collection): Card {
  const id = COLLECTION + slug;
  return {
    id,
    title: clean(title),
    cover: imageUrl(coverImage),
    opens: id,
    ...(worksCount ? { note: `${worksCount} Series` } : {}),
  };
}

/** The newest chapters, brought together by the title they belong to. */
function toUpdated(updates: readonly ChapterUpdate[]): Card[] {
  const cards = new Map<string, Card & { chapters: NonNullable<Card["chapters"]> }>();
  for (const update of updates) {
    const id = update.seriesSlug;
    let card = cards.get(id);
    if (!card) {
      const [title, cover] = [clean(update.seriesTitle), imageUrl(update.seriesImage)];
      cards.set(id, (card = { id, title, cover, chapters: [] }));
    }
    card.chapters.push({
      label: `Chapter ${update.chapterNumber}`,
      age: relativeTime(parseDate(update.updatedAt)),
      locked: Boolean(update.isPaid),
    });
  }
  return [...cards.values()];
}

const TOP = "transformedTopSeries";

/** The lists that between them have the titles in Most Popular, with their type and rating. */
const FULLER = ["monthlyPosts", "weeklyPosts", "todayPosts", "latestMangaPosts"];

/** The lists whose entries are not titles as every other list has them. */
const READERS: Record<string, (entries: never[]) => Card[]> = {
  [TOP]: (entries: TopSeries[]) => entries.map(toRanked),
  publishedCollections: (entries: Collection[]) => entries.map(toCollection),
  chapterUpdates: toUpdated,
};

/** What the front page's data has under a name, whichever way it wraps the list. */
function listed(payload: Payload, name: string): unknown[] {
  const value = payload.read(name);
  if (Array.isArray(value)) {
    // The rows a site makes for itself are pairs, each with the row's id first.
    return value.every(Array.isArray) ? value.flatMap(([, posts]) => posts as unknown[]) : value;
  }
  return (value as { data?: { posts?: unknown[] } } | undefined)?.data?.posts ?? [];
}

/** Every site on Iken. A site's `main.ts` says which rows its front page has. */
export abstract class IkenSource extends SeriesSource<IkenSection> {
  protected readonly sorts = SORTS;

  private readonly apiUrl: string;
  private readonly genres: TimedCache<Option[]>;
  /** The numbers the site asks for titles by, for those a list has already given. */
  private readonly numbers = new Map<string, number>();
  /** Set once the site has refused to hand out a chapter anywhere but on its page. */
  private onPagesOnly = false;

  constructor(
    info: SourceInfo & { website: string },
    config: SourceConfig,
    private readonly rows: readonly IkenSection[],
  ) {
    super(info, config, rows);
    this.apiUrl = `${info.website.replace("://", "://api.")}/api`;
    this.genres = new TimedCache(`${info.id}.genres`, GENRES_LIFETIME_MS);
  }

  protected titleUrl(id: string): string {
    return `${this.siteUrl}/series/${encodeURIComponent(id)}`;
  }

  /** A chapter's id is its number to the API and its name on the site. */
  protected chapterUrl(titleId: string, chapterId: string): string {
    return `${this.titleUrl(titleId)}/${chapterId.replace(/^\d+\//, "")}`;
  }

  protected onFrontPage({ from }: IkenSection): boolean {
    return "data" in from;
  }

  protected parseHome(html: string, sections: readonly IkenSection[]): Map<string, Card[]> {
    const payload = new Payload(html);
    const rows = new Map<string, Card[]>();
    for (const { id, from } of sections) {
      if (!("data" in from)) continue;
      const entries = listed(payload, from.data);
      const read = READERS[from.data];
      let cards = read ? read(entries as never[]) : this.cards(entries as Post[]);
      if (from.data === TOP) {
        const known = new Map(
          FULLER.flatMap((name) => this.cards(listed(payload, name) as Post[]))
            .reverse()
            .map((card) => [card.id, card]),
        );
        cards = cards.map((card) => ({ ...known.get(card.id), ...card }));
      }
      const drawn = cards.filter((card) => card.id && card.title && card.cover);
      if (drawn.length > 0) rows.set(id, drawn);
    }
    return rows;
  }

  private cards(posts: readonly Post[]): Card[] {
    const cards = new Map<string, Card>();
    for (const post of posts) {
      if (post.id) this.numbers.set(post.slug, post.id);
      const card = toCard(post);
      if (card.cover) cards.set(card.id, card);
    }
    return [...cards.values()];
  }

  protected async readRow({ from }: IkenSection): Promise<Card[]> {
    return "list" in from ? (await this.list(from.list, 1)).cards : [];
  }

  private async listing(
    path: string,
    page: number,
    parameters: Parameters<typeof withQuery>[1],
  ): Promise<Listing> {
    const { posts, totalCount } = await this.data<{ posts: Post[]; totalCount: number }>(
      withQuery(this.apiUrl + path, { page, perPage: PAGE_SIZE, ...parameters }),
    );
    return { cards: this.cards(posts), isLastPage: page * PAGE_SIZE >= totalCount };
  }

  private list({ path, ...parameters }: ListQuery, page: number): Promise<Listing> {
    return this.listing(path, page, parameters);
  }

  private async collection(slug: string): Promise<Listing> {
    const { collection } = await this.data<{ collection: { works: { post: Post }[] } }>(
      `${this.apiUrl}/collections/${encodeURIComponent(slug)}`,
    );
    return { cards: this.cards(collection.works.map(({ post }) => post)), isLastPage: true };
  }

  protected more(listId: string, page: number): Promise<Listing> | undefined {
    if (listId.startsWith(COLLECTION)) return this.collection(listId.slice(COLLECTION.length));
    const list = sectionById(this.rows, listId)?.more;
    return list && this.list(list, page);
  }

  protected find(request: SearchRequest, page: number): Promise<Listing> {
    const filters = new FilterReader(request);
    const genres = filters.excludable(FilterID.Genres);
    const orderBy = resolveSortId(SORTS, request);
    const ascending =
      request.sort?.ascending ?? SORTS.find(({ id }) => id === orderBy)?.defaultAscending;
    const day = (id: string) => filters.text(id).slice(0, 10);
    return this.listing("/query", page, {
      view: "archive",
      searchTerm: request.query,
      orderBy,
      orderDirection: ascending ? "asc" : "desc",
      seriesType: filters.options(FilterID.Type).join(","),
      seriesStatus: filters.options(FilterID.Status).join(","),
      genreIds: genres.included.join(","),
      excludedGenreIds: genres.excluded.join(","),
      minChapters: filters.number(FilterID.MinChapters, 0) || undefined,
      maxChapters: filters.number(FilterID.MaxChapters, 0) || undefined,
      createdAfter: day(FilterID.AddedAfter),
      createdBefore: day(FilterID.AddedBefore),
    });
  }

  private async readGenres(): Promise<Option[]> {
    const genres = await this.data<Genre[]>(`${this.apiUrl}/genres`);
    return toTags(genres.map(({ id = "", name = "" }) => ({ id: String(id), name })))
      .map(({ id, title }) => ({ id, title }))
      .sort((left, right) => (left.title < right.title ? -1 : 1));
  }

  /** Without the site's genres search still takes everything else. */
  async getSearchForm(): Promise<SearchForm> {
    const genres = await this.genres.get(() => this.readGenres()).catch((): Option[] => []);
    return buildSearchForm({
      fields: [
        SearchMultiPicker({ id: FilterID.Type, title: "Type", options: TYPES }),
        SearchMultiPicker({ id: FilterID.Status, title: "Status", options: STATUSES }),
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
        SearchDatePicker({ id: FilterID.AddedAfter, title: "Added After" }),
        SearchDatePicker({ id: FilterID.AddedBefore, title: "Added Before" }),
      ],
    });
  }

  /** A title's page and its chapter list both start here, a moment apart. */
  private async post(slug: string): Promise<FullPost> {
    try {
      const body = await this.recentPage(withQuery(`${this.apiUrl}/post`, { postSlug: slug }));
      const { post } = JSON.parse(body) as { post: FullPost };
      this.numbers.set(slug, post.id);
      return post;
    } catch (error) {
      throw challengeAtRoot(error, this.siteUrl);
    }
  }

  private async numberOf(slug: string): Promise<number> {
    return this.numbers.get(slug) ?? (await this.post(slug)).id;
  }

  private async related(slug: string): Promise<Card[]> {
    const { recommendations } = await this.data<{ recommendations: Post[] }>(
      withQuery(`${this.apiUrl}/recommendations`, {
        postId: await this.numberOf(slug),
        limit: RELATED,
      }),
    );
    return this.cards(recommendations);
  }

  protected async readDetails(id: string, bare: boolean): Promise<Details> {
    const [post, related] = await Promise.all([
      this.post(id),
      bare ? [] : this.related(id).catch((): Card[] => []),
    ]);
    const { averageRating, totalViews, _count: counts } = post;
    return {
      title: clean(post.postTitle),
      cover: imageUrl(post.featuredImage),
      summary: summaryFromHtml(post.postContent ?? ""),
      authors: names(post.author ?? ""),
      artists: names(post.artist ?? ""),
      type: isNovel(post) ? "Novel" : (post.seriesType ?? ""),
      status: post.seriesStatus ?? "",
      tags: toTags(
        (post.genres ?? []).map(({ id: genre = "", name = "" }) => ({ id: String(genre), name })),
      ),
      otherTitles: (post.alternativeTitles ?? "")
        .split(/[\n•;|]|\s\/(?=\s|$)/)
        .flatMap((name) => clean(name) || []),
      facts: [
        { key: "Rating", value: averageRating ? `${Mark.Rating} ${averageRating}` : "" },
        { key: "Views", value: totalViews ? `${Mark.Views} ${compactCount(totalViews)}` : "" },
        {
          key: "Favorites",
          value: counts?.bookmarks ? `${Mark.Likes} ${compactCount(counts.bookmarks)}` : "",
        },
        { key: "Chapters", value: String(counts?.chapters || "") },
        { key: "Released", value: String(post.releaseYear ?? "") },
        { key: "Studio", value: post.studio ?? "" },
      ],
      related: { title: "Similar Series", cards: related },
    };
  }

  protected async readChapters(id: string): Promise<ChapterRow[]> {
    const answer = await this.data<{ post: { chapters: PostChapter[] } }>(
      withQuery(`${this.apiUrl}/chapters`, { postId: await this.numberOf(id) }),
    );
    return answer.post.chapters
      .sort((left, right) => right.number - left.number)
      .map((chapter) => ({
        id: `${chapter.id}/${chapter.slug}`,
        label: chapterLabel(chapter),
        date: parseDate(chapter.createdAt),
        locked: isLocked(chapter),
      }));
  }

  async getChapterData(contentId: string, chapterId: string): Promise<ChapterData> {
    if (!this.onPagesOnly) {
      try {
        return await this.askedChapter(chapterId);
      } catch (error) {
        // "Sign in or open the chapter on the website", on some sites for every chapter.
        if (!(error instanceof HttpStatusError && error.response.status === 401)) {
          throw challengeAtRoot(error, this.siteUrl);
        }
        this.onPagesOnly = true;
      }
    }

    const response = await this.http.get(this.chapterUrl(contentId, chapterId));
    const $ = load(await response.text());
    return this.chapterData(response, {
      title: text($("title").first()),
      pages: $(".comic-images-wrapper img")
        .toArray()
        .flatMap((image) => imageUrl($(image).attr("src")) || []),
      prose: proseOf($(".novel-reader-content").first(), this.siteUrl),
    });
  }

  private async askedChapter(chapterId: string): Promise<ChapterData> {
    const response = await this.http.get(
      withQuery(`${this.apiUrl}/chapter`, { chapterId: chapterId.replace(/\/.*$/, "") }),
    );
    const { chapter } = await response.json<{ chapter: ReaderChapter }>();
    const $ = load(chapter.content ?? "", null, false);
    return this.chapterData(
      response,
      {
        title: chapterLabel(chapter),
        pages: (chapter.images ?? [])
          .sort((left, right) => left.order - right.order)
          .map(({ url }) => imageUrl(url)),
        prose: proseOf($.root().contents(), this.siteUrl),
      },
      chapter.mangaPost?.isNovel,
    );
  }

  protected async linkedTitle(url: string): Promise<string> {
    return decodeURIComponent(/\/series\/([^/?#]+)/.exec(url)?.[1] ?? "");
  }
}
