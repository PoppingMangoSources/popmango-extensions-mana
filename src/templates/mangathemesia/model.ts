/* SPDX-License-Identifier: GPL-3.0-or-later */

import { SectionStyle, type Option, type SortOption } from "@mana-app/types";

import { asChart, type SeriesSection } from "../../common/series-source.ts";

/** What sets one site apart from the others on the same theme. */
export type ThemesiaSite = {
  /** The folder of the site's addresses its titles are in. */
  directory: string;
  /** For a site whose series are all adult, whatever their genres say. */
  adult?: boolean;
  /** The home rows, in the order they are shown. */
  sections: readonly ThemesiaSection[];
};

/** A search with nothing typed, which is how the site lists its catalogue. */
export type Browse = { status?: string; type?: string; order?: string };

/** Where a row is: under a heading, in the slider or the chart, or a list of its own. */
type From = { heading: string } | { slider: true } | { chart: Range } | { list: Browse };

type Range = "weekly" | "monthly" | "alltime";

export type ThemesiaSection = SeriesSection<From> & {
  /** The list that has more of the same, where the site has one. */
  browse?: Browse;
};

/** The choices the site's own search offers, read off the site. */
export type SearchOptions = { statuses: Option[]; types: Option[]; genres: Option[] };

export const FilterID = { Status: "status", Type: "type", Genres: "genres" } as const;

export const SORTS: SortOption[] = [
  { id: "default", title: "Default", isDefault: true },
  { id: "update", title: "Latest Update" },
  { id: "latest", title: "Latest Added" },
  { id: "popular", title: "Popular" },
  { id: "title", title: "A-Z" },
  { id: "titlereverse", title: "Z-A" },
];

export const row = (
  id: string,
  title: string,
  from: From,
  style = SectionStyle.SimpleSingleRow,
  browse?: Browse,
): ThemesiaSection => ({
  id,
  title,
  style,
  from,
  viewMore: browse !== undefined,
  ...(browse === undefined ? {} : { browse }),
});

const { DetailedVerticalListGrouped, SimpleDoubleRow, SimpleHeroPaged } = SectionStyle;

const NEWEST: Browse = { order: "update" };

/** The chart the site keeps behind three tabs, each a row here. */
export const charts = (
  heading: string,
  tabs: Record<Range, string>,
): Record<Range, ThemesiaSection> => {
  const chart = (range: Range): ThemesiaSection => ({
    ...row(`chart-${range}`, `${heading} • ${tabs[range]}`, { chart: range }),
    ranked: true,
  });
  return {
    weekly: asChart(chart("weekly")),
    monthly: chart("monthly"),
    alltime: chart("alltime"),
  };
};

const TABS = { weekly: "Weekly", monthly: "Monthly", alltime: "All" };

/** The rows of the theme as it comes and of its child theme, by the names the sites give them. */
export const ROWS = {
  featured: row("featured", "Featured", { slider: true }, SimpleHeroPaged),
  today: row("today", "Popular Today", { heading: "Popular Today" }, SimpleDoubleRow),
  update: row(
    "latest",
    "Latest Update",
    { heading: "Latest Update" },
    DetailedVerticalListGrouped,
    NEWEST,
  ),
  /** For a site whose own row links the chapters and not the titles they belong to. */
  newest: row("latest", "Latest Update", { list: NEWEST }, DetailedVerticalListGrouped, NEWEST),
  recommendation: row("recommendation", "Recommendation", { heading: "Recommendation" }),
  popularSeries: asChart(row("chart", "Popular Series", { heading: "Popular Series" })),
  charts: charts("Popular Series", TABS),
  popular: charts("Popular", TABS),
  comics: row("popular-comics", "Popular Comics", { heading: "Popular Comics" }, SimpleDoubleRow, {
    order: "popular",
  }),
  novels: row(
    "popular-novels",
    "Popular Novels",
    { heading: "Popular Novels" },
    SectionStyle.SimpleSingleRow,
    { type: "novel", order: "popular" },
  ),
  latestComics: row(
    "latest-comics",
    "Latest Comics",
    { heading: "Latest Comics" },
    DetailedVerticalListGrouped,
    NEWEST,
  ),
  latestManga: row(
    "latest-manga",
    "Latest Manga",
    { heading: "Latest Manga" },
    SectionStyle.SimpleSingleRow,
    { type: "manga", ...NEWEST },
  ),
  latestNovels: row(
    "latest-novels",
    "Latest Novels",
    { heading: "Latest Novels" },
    DetailedVerticalListGrouped,
    { type: "novel", ...NEWEST },
  ),
  /** For a site that has novels and no row for them. */
  newestNovels: row(
    "latest-novels",
    "Latest Novels",
    { list: { type: "novel", ...NEWEST } },
    DetailedVerticalListGrouped,
    { type: "novel", ...NEWEST },
  ),
  new: row("new", "New Series", { heading: "New Series" }, SectionStyle.SimpleSingleRow, {
    order: "latest",
  }),
  picks: row("picks", "Editor Picks", { heading: "Editor Picks" }),
  completed: row(
    "completed",
    "Completed Series",
    { heading: "Completed Series" },
    SectionStyle.SimpleSingleRow,
    { status: "completed" },
  ),
  collections: row("collections", "Collections", { heading: "Collections" }),
  genres: row("genres", "Browse by Genre", { heading: "Browse by Genre" }),
} as const;

/** The front page of the theme as it comes, for a site that has changed nothing on it. */
export const STOCK: readonly ThemesiaSection[] = [
  ROWS.featured,
  ROWS.today,
  ROWS.charts.weekly,
  ROWS.update,
  ROWS.recommendation,
  ROWS.charts.monthly,
  ROWS.charts.alltime,
];
