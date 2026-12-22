/* SPDX-License-Identifier: GPL-3.0-or-later */

import { SectionStyle, type Option, type SortOption } from "@mana-app/types";

import type { PageSectionSpec, PreferenceValue, QueryParams } from "../common/index.ts";

export const BASE_URL = "https://webnex.cc";

/** How long a title's page is kept: its details and its chapters are asked for moments apart. */
export const PAGE_CACHE_MS = 30_000;

export const titleUrl = (id: string): string => `${BASE_URL}/manga/${id}`;
export const chapterUrl = (id: string): string => `${BASE_URL}/read/${id}`;

const named = (titles: readonly string[]): Option[] =>
  titles.map((title) => ({ id: title, title }));

/** Lowest first: the site takes the highest one chosen as a ceiling. */
export const RATING_OPTIONS: Option[] = [
  { id: "safe", title: "Safe" },
  { id: "suggestive", title: "Suggestive" },
  { id: "erotica", title: "Erotica" },
  { id: "pornographic", title: "Pornographic" },
];

export const TYPE_OPTIONS: Option[] = [
  { id: "manhwa", title: "Manhwa" },
  { id: "manga", title: "Manga" },
  { id: "manhua", title: "Manhua" },
];

export const STATUS_OPTIONS: Option[] = [
  { id: "ongoing", title: "Ongoing" },
  { id: "completed", title: "Completed" },
  { id: "hiatus", title: "On Hiatus" },
  { id: "cancelled", title: "Cancelled" },
];

export const DEMOGRAPHIC_OPTIONS: Option[] = [
  { id: "shounen", title: "Shounen" },
  { id: "shoujo", title: "Shoujo" },
  { id: "seinen", title: "Seinen" },
  { id: "josei", title: "Josei" },
];

export const LANGUAGE_OPTIONS: Option[] = [
  { id: "ja", title: "Japanese" },
  { id: "ko", title: "Korean" },
  { id: "zh", title: "Chinese" },
  { id: "zh-hk", title: "Chinese (Hong Kong)" },
];

export const GENRE_OPTIONS = named([
  "Action",
  "Adventure",
  "Boys' Love",
  "Comedy",
  "Crime",
  "Drama",
  "Ecchi",
  "Fantasy",
  "Gender Bender",
  "Girls' Love",
  "Gore",
  "Historical",
  "Horror",
  "Isekai",
  "Josei",
  "Magical Girls",
  "Mature",
  "Mecha",
  "Medical",
  "Mystery",
  "Philosophical",
  "Psychological",
  "Romance",
  "Sci-Fi",
  "Seinen",
  "Sexual Violence",
  "Shoujo",
  "Shoujo Ai",
  "Shounen",
  "Shounen Ai",
  "Slice of Life",
  "Sports",
  "Superhero",
  "Thriller",
  "Tragedy",
  "Wuxia",
  "Yaoi",
  "Yuri",
]);

export const FORMAT_OPTIONS = named([
  "4-Koma",
  "Adaptation",
  "Anthology",
  "Award Winning",
  "Doujinshi",
  "Fan Colored",
  "Full Color",
  "Long Strip",
  "Official Colored",
  "Oneshot",
  "Self-Published",
  "Web Comic",
]);

export const THEME_OPTIONS = named([
  "Aliens",
  "Animals",
  "Cooking",
  "Crossdressing",
  "Delinquents",
  "Demons",
  "Genderswap",
  "Ghosts",
  "Gyaru",
  "Harem",
  "Incest",
  "Loli",
  "Mafia",
  "Magic",
  "Martial Arts",
  "Military",
  "Monster Girls",
  "Monsters",
  "Music",
  "Ninja",
  "Office Workers",
  "Police",
  "Post-Apocalyptic",
  "Reincarnation",
  "Reverse Harem",
  "Samurai",
  "School Life",
  "Shota",
  "Supernatural",
  "Survival",
  "Time Travel",
  "Traditional Games",
  "Vampires",
  "Video Games",
  "Villainess",
  "Virtual Reality",
  "Zombies",
]);

export const MATCH_OPTIONS: Option[] = [
  { id: "all", title: "All" },
  { id: "any", title: "Any" },
];

export const RELEASED_OPTIONS: Option[] = [
  { id: "", title: "Any Time" },
  { id: "this-year", title: "This Year" },
  { id: "last-5-years", title: "Last 5 Years" },
  { id: "2010s", title: "2010s" },
  { id: "2000s", title: "2000s" },
  { id: "before-2000", title: "Before 2000" },
];

export const CHAPTER_COUNT_OPTIONS: Option[] = [
  { id: "", title: "Any" },
  { id: "1", title: "Readable Now" },
  { id: "10", title: "10 or More" },
  { id: "50", title: "50 or More" },
  { id: "100", title: "100 or More" },
  { id: "200", title: "200 or More" },
];

export const FilterID = {
  Genres: "genre",
  Formats: "format",
  Themes: "theme",
  Match: "match",
  Types: "kind",
  Statuses: "status",
  Ratings: "rating",
  Demographics: "demographic",
  Languages: "language",
  Released: "released",
  YearFrom: "from",
  YearTo: "to",
  ChapterCount: "chapters",
  MinChapters: "min-chapters",
  Author: "author",
  Artist: "artist",
  Studio: "studio",
} as const;

export const SortID = {
  Popular: "popular",
  Relevance: "relevance",
  Updated: "updated",
  Newest: "year_newest",
  Oldest: "year_oldest",
  Title: "title",
} as const;

export const SORT_OPTIONS: SortOption[] = [
  { id: SortID.Popular, title: "Popular", isDefault: true },
  { id: SortID.Relevance, title: "Best Match" },
  { id: SortID.Updated, title: "Recently Updated" },
  { id: SortID.Newest, title: "Newest Releases" },
  { id: SortID.Oldest, title: "Oldest Releases" },
  { id: SortID.Title, title: "Title A to Z" },
];

export function currentYear(): number {
  return new Date().getFullYear();
}

export type TileStyle = "hero" | "ranked" | "simple" | "detailed" | "finished";

/** The site's Popular row over a day, a week (its own choice) or a month. */
export type PopularPeriod = "day" | "week" | "month";

export type HomeSection = PageSectionSpec & {
  /** Where the row is on the home page. */
  selector: string;
  /** Two rows can carry one heading id, so those are told apart by how the heading starts. */
  heading?: RegExp;
  tile: TileStyle;
  /** Set on the Popular rows, which the site keeps behind tabs under one heading. */
  period?: PopularPeriod;
  /** The browse the site's own "View all" opens, or that stands in for the row. */
  browse?: () => QueryParams;
};

export const SectionID = {
  Popular: "popular",
  Shelves: "shelves",
} as const;

const POPULAR_SELECTOR = "section[aria-labelledby=popular-heading]";

const updatedType = (id: string, title: string): HomeSection => ({
  id,
  title,
  subtitle: `The latest ${id} chapters`,
  style: SectionStyle.SimpleSingleRow,
  selector: `section[aria-labelledby=${id}-heading]`,
  tile: "simple",
  browse: () => ({ kind: id, sort: SortID.Updated }),
});

/**
 * The home rows, under the site's names. A row takes its heading off the page when it is
 * drawn; the title here names it in the settings and when browse fills it.
 */
export const HOME_SECTIONS: HomeSection[] = [
  {
    id: SectionID.Popular,
    title: "Popular This Month",
    subtitle: "The most read titles of the month",
    style: SectionStyle.SimpleHeroPaged,
    viewMore: false,
    selector: POPULAR_SELECTOR,
    tile: "hero",
    period: "month",
    browse: () => ({ sort: SortID.Popular }),
  },
  {
    id: "popular-week",
    title: "Popular This Week",
    subtitle: "The most read titles of the week",
    style: SectionStyle.DetailedDoubleRowPaged,
    viewMore: false,
    selector: POPULAR_SELECTOR,
    tile: "ranked",
    period: "week",
  },
  {
    id: "yours",
    title: "Your Taste",
    style: SectionStyle.SimpleDoubleRow,
    viewMore: false,
    selector: "section[aria-labelledby$=-heading]",
    heading: /^your/i,
    tile: "simple",
  },
  {
    id: "taste",
    title: "Readers’ Favourites",
    subtitle: "Titles other readers love",
    style: SectionStyle.SimpleDoubleRow,
    viewMore: false,
    selector: "section[aria-labelledby$=-heading]",
    heading: /^readers/i,
    tile: "simple",
  },
  {
    id: "popular-today",
    title: "Popular Today",
    subtitle: "The most read titles today",
    style: SectionStyle.SimpleSingleRow,
    viewMore: false,
    selector: POPULAR_SELECTOR,
    tile: "hero",
    period: "day",
  },
  {
    id: "latest",
    title: "Latest Updates",
    subtitle: "The newest chapters",
    style: SectionStyle.DetailedVerticalListGrouped,
    selector: "section[aria-labelledby=latest-heading]",
    tile: "detailed",
    browse: () => ({ sort: SortID.Updated }),
  },
  {
    id: "trending",
    title: "Recently Popular",
    subtitle: "What readers have been opening lately",
    style: SectionStyle.SimpleDoubleRow,
    selector: "section[aria-labelledby=trending-heading]",
    tile: "simple",
    browse: () => ({ sort: SortID.Popular }),
  },
  {
    id: "added",
    title: "Just Added",
    subtitle: "Titles that are new to the site",
    style: SectionStyle.DetailedTripleRowPaged,
    viewMore: false,
    selector: "[role=tabpanel][id$=-added]",
    tile: "detailed",
  },
  {
    id: "new",
    title: `New In ${currentYear()}`,
    subtitle: "Released this year",
    style: SectionStyle.SimpleSingleRow,
    selector: "section[aria-labelledby=new-heading]",
    tile: "simple",
    browse: () => ({ from: currentYear(), sort: SortID.Updated }),
  },
  ...TYPE_OPTIONS.map(({ id, title }) => updatedType(id, title)),
  {
    id: "finished",
    title: "Finished",
    subtitle: "Series you can read to the end",
    style: SectionStyle.DetailedTripleRowPaged,
    viewMore: false,
    selector: "[role=tabpanel][id$=-finished]",
    tile: "finished",
  },
  {
    id: SectionID.Shelves,
    title: "Reader Shelves",
    subtitle: "Lists put together by readers",
    style: SectionStyle.SimpleSingleRow,
    selector: "section[aria-labelledby=reader-shelves-heading]",
    tile: "simple",
  },
];

/**
 * The rows browse can fill when the chosen ratings skip a lower one, which the home page
 * cannot do. Browse has no periods, so one Popular stands for all three, and Recently
 * Popular, whose browse is the same, is left out.
 */
export const EXACT_SECTIONS: HomeSection[] = HOME_SECTIONS.filter(
  (section) => section.browse && section.id !== "trending",
).map((section) =>
  section.id === SectionID.Popular
    ? { ...section, title: "Popular", subtitle: "The most read titles on the site" }
    : section,
);

/** A reader's shelf, opened as a list of its titles. */
export const SHELF_PREFIX = "shelf:";

export const CHAPTER_LIST_OPTIONS: Option[] = [
  { id: "group", title: "One per Group" },
  { id: "chapter", title: "One per Chapter" },
];

export const PreferenceID = {
  Ratings: "content-ratings",
  Types: "types",
  HiddenGenres: "hidden-genres",
  ChapterList: "chapter-list",
  HiddenGroups: "hidden-groups",
  PreferredGroups: "preferred-groups",
} as const;

export const sectionPreferenceKey = (id: string): string => `section.${id}`;

export const PREFERENCE_DEFAULTS: Record<string, PreferenceValue> = {
  [PreferenceID.Ratings]: ["safe", "suggestive"],
  [PreferenceID.Types]: TYPE_OPTIONS.map((option) => option.id),
  [PreferenceID.HiddenGenres]: [],
  [PreferenceID.ChapterList]: "group",
  [PreferenceID.HiddenGroups]: "",
  [PreferenceID.PreferredGroups]: "",
  ...Object.fromEntries(HOME_SECTIONS.map((section) => [sectionPreferenceKey(section.id), true])),
};

/** What the reader lets the catalogue show. */
export type Catalogue = {
  ratings: string[];
  types: string[];
  hiddenGenres: string[];
};

export type Card = {
  id: string;
  title: string;
  cover: string;
  kind: string;
  rank: string;
  readers: string;
  /** Newest first, each with the site's own wording for its age. */
  chapters: { label: string; age: string }[];
};

export type Shelf = {
  slug: string;
  title: string;
  cover: string;
  count: string;
  owner: string;
};
