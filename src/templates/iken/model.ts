/* SPDX-License-Identifier: GPL-3.0-or-later */

import { SectionStyle, type Option, type SortOption } from "@mana-app/types";

import { asChart, type SeriesSection } from "../../common/series-source.ts";

/** A title as the site's answers have it. A row on the front page leaves out what it doesn't show. */
export type Post = {
  id?: number;
  slug: string;
  postTitle: string;
  featuredImage?: string | null;
  isNovel?: boolean;
  seriesType?: string | null;
  seriesStatus?: string | null;
  averageRating?: number | null;
  genres?: Genre[] | null;
  chapters?: PostChapter[] | null;
};

export type Genre = { id?: number; name?: string };

export type PostChapter = {
  id: number;
  slug: string;
  number: number;
  title?: string | null;
  createdAt?: string | null;
  becameFreeAt?: string | null;
  isLocked?: boolean;
  isAccessible?: boolean;
};

export type FullPost = Post & {
  id: number;
  postContent?: string | null;
  alternativeTitles?: string | null;
  author?: string | null;
  artist?: string | null;
  studio?: string | null;
  releaseYear?: number | string | null;
  totalViews?: number | null;
  _count?: { bookmarks?: number; chapters?: number };
};

/** An entry of Most Popular, which says less of a title than the other lists do. */
export type TopSeries = {
  slug: string;
  title: string;
  coverImage?: string | null;
  tags?: Genre[] | null;
};

/** An entry of Latest Updates, which has one for each chapter. */
export type ChapterUpdate = {
  seriesSlug: string;
  seriesTitle: string;
  seriesImage?: string | null;
  chapterNumber: number;
  isPaid?: boolean;
  updatedAt?: string | null;
};

export type Collection = {
  slug: string;
  title: string;
  coverImage?: string | null;
  worksCount?: number;
};

export type ReaderChapter = {
  title?: string | null;
  number: number;
  content?: string | null;
  images?: { url: string; order: number }[] | null;
  mangaPost?: { postTitle?: string; isNovel?: boolean };
};

/** A list the API answers with a page at a time, by its path and what it takes. */
export type ListQuery = { path: "/posts" | "/query" } & Record<string, string | boolean>;

/** Where a row is: a list in the front page's data, or a request of its own. */
type From = { data: string } | { list: ListQuery };

export type IkenSection = SeriesSection<From> & {
  /** The list that has more of the same, where the site has one. */
  more?: ListQuery;
};

export const FilterID = {
  Type: "type",
  Status: "status",
  Genres: "genres",
  MinChapters: "min-chapters",
  MaxChapters: "max-chapters",
  AddedAfter: "added-after",
  AddedBefore: "added-before",
} as const;

/** What the id of a collection starts with, where a home row's id would be. */
export const COLLECTION = "collection/";

const row = (
  id: string,
  title: string,
  from: From,
  style = SectionStyle.SimpleSingleRow,
  more = "list" in from ? from.list : undefined,
): IkenSection => ({
  id,
  title,
  style,
  from,
  viewMore: more !== undefined,
  ...(more === undefined ? {} : { more }),
});

const COMICS: ListQuery = { path: "/posts", tag: "latestUpdate", isNovel: false };
const NEWEST: ListQuery = {
  path: "/query",
  view: "archive",
  orderBy: "createdAt",
  orderDirection: "desc",
};
/** Asked of search, since the list the front page is made from has comics whatever it is asked. */
const NOVELS: ListQuery = { ...NEWEST, orderBy: "lastChapterAddedAt", seriesType: "NOVEL" };

/** Every row the software has, by the name the site gives it. */
export const ROWS = {
  featured: row(
    "featured",
    "Featured",
    { data: "combinedSliderPosts" },
    SectionStyle.SimpleHeroPaged,
  ),
  today: row("today", "Popular Today", { data: "todayPosts" }, SectionStyle.SimpleDoubleRow),
  novels: row("novels", "Novels", { list: NOVELS }, SectionStyle.DetailedVerticalListGrouped),
  pinned: row("pinned", "Pinned Series", { data: "pinnedPosts" }),
  latest: row(
    "latest",
    "Latest Releases",
    { data: "latestMangaPosts" },
    SectionStyle.DetailedVerticalListGrouped,
    COMICS,
  ),
  new: row("new", "New Releases", { list: NEWEST }),
  collections: row("collections", "Collections", { data: "publishedCollections" }),
  popular: asChart(row("popular", "Most Popular", { data: "transformedTopSeries" })),
  weekly: { ...row("weekly", "Popular • Weekly", { data: "weeklyPosts" }), ranked: true },
  updates: row("updates", "Latest Updates", { data: "chapterUpdates" }),
} as const;

export const SORTS: SortOption[] = [
  { id: "lastChapterAddedAt", title: "Latest Chapters", isDefault: true, isOrderable: true },
  { id: "updatedAt", title: "Recently Updated", isOrderable: true },
  { id: "totalViews", title: "Most Popular", isOrderable: true },
  { id: "createdAt", title: "Newest Added", isOrderable: true },
  { id: "chaptersCount", title: "Most Chapters", isOrderable: true },
  { id: "postTitle", title: "A-Z", isOrderable: true, defaultAscending: true },
].map((sort) => ({ defaultAscending: false, ...sort }));

export const TYPES: Option[] = [
  { id: "MANGA", title: "Manga" },
  { id: "MANHWA", title: "Manhwa" },
  { id: "MANHUA", title: "Manhua" },
  { id: "NOVEL", title: "Novel" },
  { id: "RUSSIAN", title: "Russian" },
  { id: "SPANISH", title: "Spanish" },
];

export const STATUSES: Option[] = [
  { id: "ONGOING", title: "Ongoing" },
  { id: "COMPLETED", title: "Completed" },
  { id: "HIATUS", title: "Hiatus" },
  { id: "CANCELLED", title: "Cancelled" },
  { id: "DROPPED", title: "Dropped" },
  { id: "COMING_SOON", title: "Coming Soon" },
  { id: "MASS_RELEASED", title: "Mass Released" },
  { id: "ONE_SHOT", title: "One Shot" },
];
