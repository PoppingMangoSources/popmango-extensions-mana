/* SPDX-License-Identifier: GPL-3.0-or-later */

import { SectionStyle, type Option, type SortOption } from "@mana-app/types";

import type { SeriesSection } from "../../common/series-source.ts";

export type SiteChapter = {
  slug: string;
  number: number;
  title?: string | null;
  /** In the site's coins. Zero for a chapter anyone can read. */
  price?: number;
  requiresPurchase?: boolean;
  createdAt?: string | null;
};

/** A title as a list has it. Those of the front page have its newest chapters as well. */
export type SiteTitle = {
  slug: string;
  title: string;
  cover?: string | null;
  type?: string | null;
  status?: string | null;
  avgRating?: number | null;
  discountActive?: boolean;
  discountPercentage?: number | null;
  genres?: Named[];
  chapters?: SiteChapter[];
};

export type Named = { name: string; slug: string };

export type FullTitle = SiteTitle & {
  alternativeTitles?: string | null;
  description?: string | null;
  author?: string | null;
  artist?: string | null;
  releaseDate?: string | null;
  stats?: { averageRating?: number | null; reviewCount?: number; chapterCount?: number } | null;
};

export type Paged<T> = { data: T[]; totalPages: number; next: number | null };

export type ChapterContent = SiteChapter & {
  /** A novel's text, as markup. */
  content?: string | null;
  images?: { url: string; order: number }[];
  series: { type?: string | null };
};

type HomeRow = "banners" | "popular" | "newSeries" | "pinned" | "editorsPick";

/** What the front page asks for, every row in one answer. */
export type Home = Partial<Record<HomeRow, SiteTitle[]>>;

/** Where a row is: in the front page's answer, or a list asked for by its sort. */
type From = { home: HomeRow } | { sort: string };

export type EzManhwaSection = SeriesSection<From> & {
  /** The sort that has more of the same, where there is one. */
  sort?: string;
};

export type EzManhwaSite = {
  /** The address the site's own pages ask. */
  apiUrl: string;
  /** The home rows, in the order they are shown. */
  sections: readonly EzManhwaSection[];
};

export const FilterID = { Status: "status", Type: "type", Genre: "genre" } as const;

const { DetailedVerticalListGrouped, SimpleDoubleRow, SimpleHeroPaged, SimpleSingleRow } =
  SectionStyle;

const row = (
  id: string,
  title: string,
  from: From,
  style = SimpleSingleRow,
  sort = "sort" in from ? from.sort : undefined,
): EzManhwaSection => ({
  id,
  title,
  style,
  from,
  viewMore: sort !== undefined,
  ...(sort === undefined ? {} : { sort }),
});

export const ROWS = {
  featured: row("featured", "Featured", { home: "banners" }, SimpleHeroPaged),
  popular: row("popular", "Popular Today", { home: "popular" }, SimpleDoubleRow, "popular"),
  pinned: row("pinned", "Pinned Series", { home: "pinned" }),
  /** The front page's answer has no list of these, and the one there is says no chapters. */
  latest: row("latest", "Latest Updates", { sort: "latest" }, SimpleDoubleRow),
  newSeries: row(
    "new-series",
    "New Series",
    { home: "newSeries" },
    DetailedVerticalListGrouped,
    "newest",
  ),
  editorsPick: row("editors-pick", "Editor's Pick", { home: "editorsPick" }),
} satisfies Record<string, EzManhwaSection>;

export const SORTS: SortOption[] = [
  { id: "latest", title: "Latest", isDefault: true },
  { id: "popular", title: "Popular" },
  { id: "newest", title: "Newest" },
  { id: "alphabetical", title: "Alphabetical" },
];

const options = (...titles: string[]): Option[] =>
  titles.map((title) => ({ id: title.toUpperCase(), title }));

export const STATUSES = options("Ongoing", "Completed", "Hiatus", "Dropped");
export const TYPES = options("Manhwa", "Manga", "Manhua", "Novel");
