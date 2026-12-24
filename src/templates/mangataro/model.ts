/* SPDX-License-Identifier: GPL-3.0-or-later */

import { SectionStyle, type Option, type SortOption } from "@mana-app/types";

import type { SeriesSection } from "../../common/series-source.ts";

/** A title as a feed has it. Each of them has its own names for the same things. */
export type SiteTitle = {
  title?: string;
  manga_title?: string;
  cover?: string | null;
  url?: string;
  manga_url?: string;
  manga_permalink?: string;
  /** The title's address, except among the newest chapters, where it is the chapter's. */
  permalink?: string;
  type?: string;
  manga_type?: string;
  status?: string;
  manga_status?: string;
  /** "0.00" where nobody has given one. */
  score?: string;
  bookmark_count?: number;
  read_count?: number;
  chapter_number?: string;
  last_3_chapters?: { chapter: string; time: string }[];
};

/** A feed's titles, which some put under a name of their own. */
export type Feed =
  | SiteTitle[]
  | { manga?: SiteTitle[]; chapters?: SiteTitle[]; data?: SiteTitle[]; has_more?: boolean };

export type SiteChapter = {
  chapter: string;
  /** "N/A" where it has none. */
  title: string | null;
  date: string;
  group_name: string | null;
  language: string;
  url: string;
};

export type ChapterList = { chapters: SiteChapter[]; total: number };

export type ChapterContent = {
  success: boolean;
  message?: string;
  images?: string[];
  content?: string;
};

/** What the site's own search can be asked for, read from its browse page. */
export type Choices = Record<"types" | "statuses" | "years" | "tags", Option[]>;

type From =
  | { page: "slides" | "novels" }
  | { feed: string }
  /** The newest chapters, which are asked for in another way than the other feeds. */
  | { newest: true };

export type MangaTaroSection = SeriesSection<From>;

export type MangaTaroSite = {
  /** The home rows, in the order they are shown. */
  sections: readonly MangaTaroSection[];
};

export const FilterID = {
  Type: "type",
  Status: "status",
  Year: "year",
  Tags: "genre",
  MatchAll: "genreMatchMode",
} as const;

export const NOVEL = "Novel";

const { DetailedVerticalListGrouped, SimpleDoubleRow, SimpleHeroPaged, SimpleSingleRow } =
  SectionStyle;

const row = (
  id: string,
  title: string,
  from: From,
  style = SimpleSingleRow,
  viewMore = false,
): MangaTaroSection => ({ id, title, style, from, viewMore });

const COUNT = 15;

/** A row under one of the chips beside a heading, which name the time it is counted over. */
const newlyFollowed = (chip: string, period: string, style?: SectionStyle) =>
  row(
    `followed-new-${period}`,
    `Most Followed New Manga \u2022 ${chip}`,
    { feed: `auth/most-followed-new-manga?period=${period}&limit=${COUNT}` },
    style,
  );

const chapters = (chip: string, period: string, style?: SectionStyle) =>
  row(
    `chapters-${period}`,
    `Popular Chapters \u2022 ${chip}`,
    { feed: `auth/popular-chapters?period=${period}&limit=${COUNT}` },
    style,
  );

const followed = (chip: string, period: string, style?: SectionStyle) =>
  row(
    `followed-${period}`,
    `Most Followed Manga \u2022 ${chip}`,
    { feed: `auth/most-followed-manga?period=${period}&limit=${COUNT}` },
    style,
  );

const popular = (chip: string, period: string, style?: SectionStyle) =>
  row(
    `popular-${period}`,
    `Popular Manga \u2022 ${chip}`,
    { feed: `wp-json/manga/v1/popular?period=${period}&number=${COUNT}` },
    style,
  );

export const ROWS = {
  featured: row("featured", "Featured", { page: "slides" }, SimpleHeroPaged),
  newWeek: newlyFollowed("7 Days", "7d"),
  /** Its places are what the row is about, and all it says of a title besides is its type. */
  newMonth: { ...newlyFollowed("1 Month", "1m", SimpleDoubleRow), ranked: true },
  newQuarter: newlyFollowed("3 Months", "3m"),
  chaptersToday: chapters("Today", "today"),
  chaptersWeek: chapters("This Week", "week"),
  chaptersMonth: chapters("This Month", "month"),
  latest: row("latest", "Latest Updates", { newest: true }, DetailedVerticalListGrouped, true),
  followedToday: followed("Today", "today"),
  followedWeek: followed("This Week", "week"),
  followedMonth: followed("This Month", "month"),
  followedAll: followed("All", "all"),
  popularToday: popular("Today", "day"),
  popularWeek: popular("This Week", "week", SimpleDoubleRow),
  popularMonth: popular("This Month", "month"),
  novels: row("novels", "Recently Added Novels", { page: "novels" }, SimpleSingleRow, true),
  highScore: row("high-score", "High Score Manga", {
    feed: `wp-json/manga/v1/highscore?type=all&number=${COUNT}`,
  }),
} satisfies Record<string, MangaTaroSection>;

export const SORTS: SortOption[] = [
  { id: "post", title: "Latest Updates", isDefault: true, isOrderable: true },
  { id: "release", title: "Release Date", isOrderable: true },
  { id: "title", title: "Title A-Z", isOrderable: true },
  { id: "popular", title: "Popular", isOrderable: true },
].map((sort) => ({ ...sort, defaultAscending: sort.id === "title" }));
