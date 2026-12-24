/* SPDX-License-Identifier: GPL-3.0-or-later */

import { SectionStyle, type Option, type SortOption } from "@mana-app/types";

import { asChart, asHero, type SeriesSection } from "../../common/series-source.ts";

export type SiteChapter = {
  number: number;
  isLocked?: boolean | null;
  isFree?: boolean | null;
  publishedAt?: string | null;
};

/** A title as a list has it. Each list leaves out something another has. */
export type SiteTitle = {
  /** What the API knows it by. */
  slug: string;
  /** What its page is under, which a comic and the novel of it can share. */
  urlSlug?: string | null;
  title: string;
  coverImage?: string | null;
  type: string;
  status?: string | null;
  /** Out of ten, though the site shows it out of five. */
  rating?: number | null;
  salePercent?: number | null;
  genres?: { genre?: { slug?: string; name?: string } | null }[] | null;
  genreSlugs?: string[] | null;
  /** One or both, depending on the list. */
  nsfw?: boolean;
  isMature?: boolean;
  chapters?: SiteChapter[] | null;
};

export type Titles = { data: SiteTitle[]; meta: { hasMore?: boolean } };

export type FullChapter = {
  number: number;
  title?: string | null;
  published_at?: string | null;
  is_free?: boolean;
};

export type FullTitle = {
  title: string;
  original_title?: string | null;
  alternative_titles?: string[] | null;
  type: string;
  status?: string | null;
  description?: string | null;
  cover_image?: string | null;
  author?: string | null;
  artist?: string | null;
  rating?: number | null;
  rating_count?: number | null;
  views?: number | null;
  bookmarks?: number | null;
  chapter_count?: number | null;
  genres?: string[] | null;
  genre_slugs?: string[] | null;
  is_nsfw?: boolean | null;
  /** The address of its page. */
  url: string;
  team?: { name?: string | null } | null;
  chapters?: FullChapter[] | null;
};

export type Collection = {
  slug: string;
  name: string;
  seriesCount?: number;
  covers?: { coverImage?: string | null }[] | null;
};

export type Pagination = { currentPage: number; totalPages: number };

export type ReaderPage = {
  id: string;
  pageNumber: number;
  /** Empty for a page kept back, as a locked chapter's are, and for one cut into pieces. */
  imageUrl?: string | null;
  /** Where the pieces go, encrypted. */
  fragmentMap?: string | null;
  fragmentMapIv?: string | null;
  fragments?: { fragmentIndex: number; imageUrl: string }[] | null;
};

export type ReaderChapter = {
  id: string;
  number: number;
  title?: string | null;
  content?: string | null;
  pages?: ReaderPage[] | null;
};

/** The front page's lists, which its data tells apart by what is kept beside them. */
export type HomeList =
  | "slides"
  | "popular"
  | "picks"
  | "top"
  | "latest"
  | "new"
  | "sale"
  | "collections";

/** Where a row is: on the front page, or in the catalogue under a query. */
type From = { home: HomeList; novels?: boolean } | { query: string };

export type VineSection = SeriesSection<From> & {
  /** The catalogue query, or the list of collections, that has more of the same. */
  list?: string;
};

export type VineSite = {
  /** For a site with no novels, or a source that leaves them to another. */
  comicsOnly?: boolean;
  /** The home rows, in the order they are shown. */
  sections: readonly VineSection[];
};

export const FilterID = {
  Genres: "genre",
  Tags: "tag",
  Type: "type",
  Status: "status",
  Origin: "origin",
  OnSale: "sale",
  Illustrated: "images",
  BothKinds: "pair",
  MinChapters: "ch_min",
  MaxChapters: "ch_max",
} as const;

export const COLLECTIONS = "collections";

/** What the id of a collection starts with, where a home row's id would be. */
export const COLLECTION = "collection/";

const { DetailedVerticalListGrouped, SimpleDoubleRow, SimpleSingleRow } = SectionStyle;

const row = (
  id: string,
  title: string,
  from: From,
  style: SectionStyle,
  list = "query" in from ? from.query : undefined,
): VineSection => ({
  id,
  title,
  style,
  from,
  viewMore: list !== undefined,
  ...(list === undefined ? {} : { list }),
});

const NEWEST = "sort=newest";

/** The list some sites head "in All" and those with nothing but comics "Comics". */
export const topTen = (title: string) =>
  asChart(row("top", title, { home: "top" }, SimpleDoubleRow));

/** The band some sites put over their front page in place of the software's slides. */
export const band = (title: string) =>
  asHero(row("featured", title, { home: "picks" }, SimpleSingleRow));

export const newest = (title: string) =>
  row("new", title, { home: "new" }, SimpleSingleRow, NEWEST);

/** For a front page that has only what came out in the last days, which can be nothing. */
export const newestOfAll = (title: string) => row("new", title, { query: NEWEST }, SimpleSingleRow);

export const ROWS = {
  featured: asHero(row("featured", "Featured", { home: "slides" }, SimpleSingleRow)),
  popular: row("popular", "Popular Today", { home: "popular" }, SimpleDoubleRow, "sort=popular"),
  picks: row("picks", "Editor's Pick", { home: "picks" }, SimpleSingleRow),
  sale: row("sale", "On Sale Now", { home: "sale" }, SimpleSingleRow, "sale=true"),
  latestComics: row(
    "latest-comics",
    "Latest Comic Updates",
    { home: "latest" },
    DetailedVerticalListGrouped,
    "sort=updated&contentMode=comics",
  ),
  latestNovels: row(
    "latest-novels",
    "Latest Novel Updates",
    { home: "latest", novels: true },
    DetailedVerticalListGrouped,
    "sort=updated&contentMode=novels",
  ),
  collections: row(
    COLLECTIONS,
    "Collections",
    { home: "collections" },
    SimpleSingleRow,
    COLLECTIONS,
  ),
} satisfies Record<string, VineSection>;

export const SORTS: SortOption[] = [
  { id: "updated", title: "Recently Updated", isDefault: true },
  { id: "popular", title: "Most Bookmarked" },
  { id: "views", title: "Most Viewed" },
  { id: "longest", title: "Longest" },
  { id: "trending", title: "Trending" },
  { id: "rating", title: "Top Rated" },
  { id: "newest", title: "Newest" },
];

const options = (...titles: string[]): Option[] => titles.map((title) => ({ id: title, title }));

export const COMIC_TYPES = options("Manhwa", "Manhua", "Manga", "Webtoon");
export const NOVEL_TYPES = options(
  "Novel",
  "Light Novel",
  "Web Novel",
  "Published Novel",
  "Fanfiction",
  "Original Fiction",
  "One Shot",
);
export const STATUSES = options(
  "Ongoing",
  "Completed",
  "Hiatus",
  "Dropped",
  "Discontinued",
  "Upcoming",
);
export const ORIGINS = ["Korean", "Japanese", "Chinese", "Other"].map((title): Option => ({
  id: title.toUpperCase(),
  title,
}));
