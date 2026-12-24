/* SPDX-License-Identifier: GPL-3.0-or-later */

import { SectionStyle, type Option, type SortOption } from "@mana-app/types";

import { asChart, asHero, type SeriesSection } from "../../common/series-source.ts";

export type SiteChapter = {
  id: number;
  chapter_number: number;
  title?: string | null;
  is_locked?: boolean;
  created_at?: string | null;
  released_at?: string | null;
};

/** A title as the API and the front page's own data have it. */
export type SiteTitle = {
  slug: string;
  title: string;
  cover?: string | null;
  type?: string | null;
  status?: string | null;
  rate?: number | null;
  /** On the front page, sometimes a note of where else in its data the list is. */
  genres?: string[] | string | null;
  sale_percent?: number | null;
  /** The two newest. */
  recent_chapters?: SiteChapter[] | null;
  /** How many there are, for a title among the editors' picks. */
  chapters?: number;
};

export type FullTitle = Omit<SiteTitle, "chapters"> & {
  alt_titles?: string | null;
  description?: string | null;
  author?: string | null;
  artist?: string | null;
  studio?: string | null;
  release_year?: number | null;
  chapter_count?: number;
  bookmark_count?: number;
  /** Oldest first. */
  chapters: SiteChapter[];
};

export type ChapterContent = SiteChapter & {
  /** Addresses, or paths among the site's uploads. Empty for a locked chapter. */
  content?: string[] | null;
};

/** A row's place: its tiles, a list in the front page's data, or a search of the site. */
type From = { tiles: string } | { data: string } | { query: Record<string, string> };

export type ObsidianSection = SeriesSection<From> & {
  /** The search that has more of the same, where the site links to one. */
  list?: Record<string, string>;
};

export type ObsidianSite = {
  /** The home rows, in the order they are shown. */
  sections: readonly ObsidianSection[];
  /** The site's search takes the dates a title was added between. */
  addedDates?: boolean;
};

export const FilterID = {
  Type: "type",
  Status: "status",
  Genres: "genres",
  MinChapters: "min_chapters",
  MaxChapters: "max_chapters",
  AddedAfter: "created_after",
  AddedBefore: "created_before",
} as const;

const { DetailedVerticalListGrouped, SimpleDoubleRow, SimpleSingleRow } = SectionStyle;

const row = (
  id: string,
  title: string,
  from: From,
  style = SimpleSingleRow,
  list = "query" in from ? from.query : undefined,
): ObsidianSection => ({
  id,
  title,
  style,
  from,
  viewMore: list !== undefined,
  ...(list === undefined ? {} : { list }),
});

export const ROWS = {
  /** The carousel of the newer front page. */
  heroSlides: asHero(row("featured", "Featured", { tiles: "section.hero3 a.h3slide" })),
  /** The carousel of the older one, whose class names carry a build's own prefix. */
  slides: asHero(row("featured", "Featured", { tiles: "a[class*=_slide][href]" })),
  pinned: row("pinned", "Pinned Series", { tiles: "#s-pin article" }),
  discounted: row("discounted", "Bulk Discounted Series", { tiles: "#s-disc article" }),
  popularToday: row(
    "popular-today",
    "Popular Today",
    { tiles: "#s-trend article" },
    SimpleDoubleRow,
  ),
  /** The page's data has a list called popular as well, which is not what is drawn here. */
  trending: asChart(row("trending", "Trending", { tiles: "a[class*=_trendItem]" })),
  latest: row(
    "latest",
    "Latest Releases",
    { query: { sort: "newest" } },
    DetailedVerticalListGrouped,
  ),
  mostPopular: row("most-popular", "Most Popular", { data: "mostPopular" }, SimpleDoubleRow),
  topRated: asChart(row("top-rated", "Top Rated", { tiles: "#s-top article" })),
  recentlyAdded: row(
    "recently-added",
    "Recently Added",
    { tiles: "#s-new article" },
    SimpleDoubleRow,
  ),
  picks: row("editors-choice", "Editor's Choice", { data: "picks" }),
  completed: row("completed", "Completed Series", { tiles: "#s-done article" }, SimpleSingleRow, {
    status: "completed",
  }),
} satisfies Record<string, ObsidianSection>;

export const SORTS: SortOption[] = [
  { id: "newest", title: "Latest Update", isDefault: true },
  { id: "rating", title: "Top Rated" },
  { id: "title", title: "A to Z" },
  { id: "chapters", title: "Most Chapters" },
];

const options = (...titles: string[]): Option[] =>
  titles.map((title) => ({ id: title.toLowerCase(), title }));

export const TYPES = options("Manga", "Manhwa", "Manhua", "Novel");
export const STATUSES = options("Ongoing", "Completed");
