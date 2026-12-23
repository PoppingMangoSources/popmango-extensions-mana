/* SPDX-License-Identifier: GPL-3.0-or-later */

import { SectionStyle, type Option, type SortOption } from "@mana-app/types";

import type { SeriesSection } from "../../common/series-source.ts";

type Named = { name: string; slug: string };

export type SiteChapter = {
  id: string;
  name?: string | null;
  updated_at?: string | null;
};

/** A title as a list has it. Each list leaves out something another has. */
export type SiteTitle = {
  id: string;
  name: string;
  cover?: string | null;
  status?: string | null;
  rating?: number | null;
  genres?: Named[] | null;
  /** The ids of the genres in one line, commas between, where a list has no names for them. */
  genre_slugs?: string | null;
  latest_chapters?: SiteChapter[] | null;
  /** What Weekly Rank has in place of the newest chapters. */
  latest_chapter?: SiteChapter | null;
};

export type FullTitle = SiteTitle & {
  alt_names?: { name: string }[] | null;
  summary?: string | null;
  content_rating?: string | null;
  release_date?: string | null;
  type?: Named | null;
  authors?: Named[] | null;
  artists?: Named[] | null;
  trackers?: { url?: string | null }[] | null;
  rating_stats?: { average?: number | null } | null;
  stats?: { views?: number; bookmarks_count?: number; chapters_count?: number } | null;
};

export type Titles = { items: SiteTitle[]; pagination?: { has_next?: boolean } | null };

/** A reader's list of titles, which the site shows by the covers in it. */
export type Collection = {
  id: string;
  name: string;
  titles_count?: number;
  preview_covers?: string[] | null;
};

/** What the front page asks for, every row in one answer. */
export type Home = Partial<Record<HomeRow, SiteTitle[] | Titles>>;

type HomeRow = "trending" | "popular" | "latest" | "new_manga" | "top_update";

/** Where a row is: in the front page's answer, or a list asked for on its own. */
type From = { home: HomeRow } | { list: string } | { collections: true };

export type MangaKSection = SeriesSection<From> & {
  /** The list that has more of the same, where the site has one. */
  list?: string;
  /** Its places are what the row is about. */
  ranked?: boolean;
};

export type MangaKSite = {
  /** The address the site's own pages ask. */
  apiUrl: string;
  /** For a site of webtoons, which takes a title it says nothing of to be one. */
  webtoons?: boolean;
  /** The home rows, in the order they are shown. */
  sections: readonly MangaKSection[];
};

export const FilterID = {
  Type: "type",
  Status: "status",
  Rating: "content_rating",
  Genres: "genres",
  GenreMatch: "genre_match",
  Demographic: "demographic",
  Formats: "format",
  Uncensored: "is_uncensored",
  Raw: "is_raw",
  MinChapters: "min_ch",
  MaxChapters: "max_ch",
  Author: "author",
} as const;

/** What the id of a collection starts with, where a home row's id would be. */
export const COLLECTION = "collection/";

const TRENDING = "trending/titles?window=";
const POPULAR = "titles/search?sort=bookmarks&window=";
const LATEST = "titles/search?sort=latest";
const NEW = "titles/search?sort=newest";
const TOP = "titles/search?source=ranking&limit=20&";

const { DetailedVerticalListGrouped, SimpleDoubleRow, SimpleHeroPaged, SimpleSingleRow } =
  SectionStyle;

const row = (
  id: string,
  title: string,
  from: From,
  style = SimpleSingleRow,
  list = "list" in from ? from.list : undefined,
): MangaKSection => ({
  id,
  title,
  style,
  from,
  viewMore: list !== undefined,
  ...(list === undefined ? {} : { list }),
});

/** The newest chapters, by the name the site gives them. */
export const latest = (title: string) =>
  row("latest", title, { home: "latest" }, DetailedVerticalListGrouped, LATEST);

export const newest = (title: string) =>
  row("new", title, { home: "new_manga" }, SimpleSingleRow, NEW);

/** A list of the site's under one of its tabs, by the word on the tab. */
export const trendingWeek = (tab: string) =>
  row("trending-week", `Trending \u2022 ${tab}`, { list: `${TRENDING}week` });

export const topToday = (title: string) =>
  row("top-day", title, { list: `${TOP}top_views=day` }, SimpleDoubleRow);

export const ROWS = {
  trendingToday: row(
    "trending-today",
    "Trending \u2022 Today",
    { home: "trending" },
    SimpleHeroPaged,
    `${TRENDING}today`,
  ),
  popularToday: row(
    "popular-today",
    "Popular Updates \u2022 Today",
    { home: "popular" },
    SimpleDoubleRow,
    `${POPULAR}today`,
  ),
  popularWeek: row("popular-week", "Popular Updates \u2022 This Week", { list: `${POPULAR}week` }),
  weekly: { ...row("weekly", "Weekly Rank", { home: "top_update" }), ranked: true },
  topWeek: row("top-week", "Top Week", { list: `${TOP}top_views=week` }),
  topMonth: row("top-month", "Top Month", { list: `${TOP}top_views=month` }),
  views: row("views", "Most Views", { list: `${TOP}sort=views` }),
  collections: row("collections", "Latest Collections", { collections: true }),
} satisfies Record<string, MangaKSection>;

/** Sent as no sort at all, which is how the site asks for its best match. */
export const BEST_MATCH = "best_match";

export const SORTS: SortOption[] = [
  { id: BEST_MATCH, title: "Best Match", isDefault: true },
  { id: "latest", title: "Latest Updated" },
  { id: "newest", title: "Recently Added" },
  { id: "popular", title: "Most Followed" },
  { id: "rating", title: "Highest Rating" },
  { id: "views_today", title: "Most Viewed: Today" },
  { id: "views_7days", title: "Most Viewed: 7 Days" },
  { id: "views_30days", title: "Most Viewed: 30 Days" },
  { id: "views", title: "Most Viewed: All Time" },
  { id: "chapters", title: "Most Chapters" },
];

const options = (...titles: string[]): Option[] =>
  titles.map((title) => ({ id: title.toLowerCase().replace(/ /g, "-"), title }));

export const TYPES = options("Manga", "Manhwa", "Manhua");
export const STATUSES = options("Ongoing", "Completed", "Hiatus", "Cancelled");
export const RATINGS = options("Safe", "Suggestive", "Erotica", "Pornographic");
export const DEMOGRAPHICS = options("Shounen", "Shoujo", "Seinen", "Josei");
export const FORMATS = options("4-Koma", "Adaptation", "Full Color", "Oneshot", "Web Comic");
