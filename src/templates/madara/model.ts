/* SPDX-License-Identifier: GPL-3.0-or-later */

import { SectionStyle, type SortOption } from "@mana-app/types";

import type { SeriesSection } from "../../common/series-source.ts";

/** What sets one site apart from the others on the same theme. */
export type MadaraSite = {
  /** The folder of the site's addresses its titles are in. */
  directory: string;
  /** For a site whose series are all adult, whatever their genres say. */
  adult?: boolean;
  /** What everything on the site is, where its own pages do not say. */
  type?: string;
  /** What the site has renamed in the theme's markup. */
  selectors?: Partial<Selectors>;
  /** The home rows, in the order they are shown. */
  sections: readonly MadaraSection[];
};

/** A list of the site's: all of it, or one genre's, in one of its orders. */
export type Browse = { path?: string; sort?: string };

/** Where a row is: under a heading, in the slider or the latest list, or a list of its own. */
type From =
  | { heading: string; lane?: number }
  | { slider: true }
  | { tiles: string }
  | { latest: true }
  | { list: Browse };

export type MadaraSection = SeriesSection<From> & {
  /** The list that has more of the same, where the site has one. */
  browse?: Browse;
};

export const SELECTORS = {
  /** What a list page lists, next to what its sidebar does. */
  main: ".page-content-listing, .c-tabs-item",
  tile: ".page-item-detail, .c-tabs-item__content, .slider__item, .popular-item-wrap",
  name: ".post-title a, .widget-title a",
  score: ".total_votes, #averagerate",
  views: ".item:has(> .ion-md-eye), .rank-stats > :last-child",
  type: ".mg_type .summary-content",
  chapter: ".chapter a",
  chapterRow: ".chapter-item",
  chapterAge: ".post-on, i",
  title: ".post-title h1, .post-title h3, #manga-title h1",
  cover: ".summary_image img",
  summary: ".description-summary .summary__content, .manga-excerpt",
  genres: ".genres-content a",
  related: ".related-reading-wrap",
  /** A chapter's own pages. The text around them can have pictures too. */
  pages: "img.wp-manga-chapter-img, .reading-content .page-break img",
};

export type Selectors = typeof SELECTORS;

export const FilterID = {
  Genres: "genres",
  Condition: "op",
  Status: "status",
  Adult: "adult",
  Author: "author",
  Artist: "artist",
  Released: "release",
} as const;

export const RELEVANCE = "relevance";

export const SORTS: SortOption[] = [
  { id: RELEVANCE, title: "Relevance", isDefault: true },
  { id: "latest", title: "Latest" },
  { id: "alphabet", title: "A-Z" },
  { id: "rating", title: "Rating" },
  { id: "trending", title: "Trending" },
  { id: "views", title: "Most Views" },
  { id: "new-manga", title: "New" },
];

const { DetailedVerticalListGrouped, SimpleHeroPaged, SimpleSingleRow } = SectionStyle;

export const row = (
  id: string,
  title: string,
  from: From = { heading: title },
  style = SimpleSingleRow,
  browse?: Browse,
): MadaraSection => ({
  id,
  title,
  style,
  from,
  viewMore: browse !== undefined,
  ...(browse === undefined ? {} : { browse }),
});

/** A row under one of the site's headings, which it is matched by whatever its case. */
export const slider = (title: string) =>
  row("featured", title, { heading: title }, SimpleHeroPaged);

/** Its tiles name a title and a chapter at most, too little for the detailed tiles of a chart. */
export const chart = (title: string): MadaraSection => ({
  ...row("chart", title, { heading: title }, SectionStyle.SimpleDoubleRow),
  ranked: true,
});

/** The list down the middle of the front page, by the name the site gives it. */
export const latest = (title: string) =>
  row("latest", title, { latest: true }, DetailedVerticalListGrouped, { sort: "latest" });

const order = (id: string, title: string, sort: string) =>
  row(id, title, { list: { sort } }, SimpleSingleRow, { sort });

/** The orders every site lists its catalogue in, by the names of the theme's own tabs. */
export const ROWS = {
  featured: row("featured", "Featured", { slider: true }, SimpleHeroPaged),
  trending: order("trending", "Trending", "trending"),
  views: order("views", "Most Views", "views"),
  new: order("new", "New", "new-manga"),
} as const;
