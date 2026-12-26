/* SPDX-License-Identifier: GPL-3.0-or-later */

import { LABEL_NOVELS } from "../common/novels.ts";
import { SectionStyle, type SortOption } from "@mana-app/types";

import type { PageSectionSpec } from "../common/index.ts";

export const BASE_URL = "https://flamecomics.xyz";
export const CDN_URL = "https://cdn.flamecomics.xyz";

// Only used if the build id cannot be read off the homepage; it goes stale on redeploy.
export const FALLBACK_BUILD_ID = "FSAQN1WFneGAAio7sG9-F";

// The site rotates its build id only on redeploy.
export const BUILD_ID_TTL_MS = 6 * 60 * 60 * 1000;
export const PAYLOAD_TTL_MS = 60_000;

export const PAGE_SIZE = 30;

export const FilterID = {
  Categories: "categories",
  MatchAllCategories: "match_all_categories",
  Types: "types",
  Status: "status",
  Publisher: "publisher",
  Author: "author",
  Artist: "artist",
  Year: "year",
  Language: "language",
  Country: "country",
} as const;

export const PreferenceID = {
  SectionPrefix: "section",
  HideLocked: "hide-locked-chapters",
  LabelNovels: LABEL_NOVELS,
} as const;

export const SortID = {
  Latest: "latest",
  TitleAscending: "title_asc",
  TitleDescending: "title_desc",
  Popularity: "popularity",
  Likes: "likes",
  Year: "year",
  Random: "random",
} as const;

export const SORT_OPTIONS: SortOption[] = [
  { id: SortID.Latest, title: "Latest Update", isDefault: true },
  { id: SortID.TitleAscending, title: "Title ↑" },
  { id: SortID.TitleDescending, title: "Title ↓" },
  { id: SortID.Popularity, title: "Popularity" },
  { id: SortID.Likes, title: "Most Liked" },
  { id: SortID.Year, title: "Year" },
  { id: SortID.Random, title: "Random" },
];

export const SectionID = {
  Popular: "popular",
  StaffPicks: "staff_picks",
  Novels: "novels",
  Latest: "latest",
  LatestNovels: "latest_novels",
  Featured: "featured",
} as const;

export const DISCOVER_SECTIONS: PageSectionSpec[] = [
  {
    id: SectionID.Popular,
    title: "Popular",
    subtitle: "What the site is putting forward",
    style: SectionStyle.SimpleHeroPaged,
  },
  {
    id: SectionID.StaffPicks,
    title: "Staff Picks",
    subtitle: "Chosen by the people who run the site",
    style: SectionStyle.SimpleSingleRow,
  },
  {
    id: SectionID.Novels,
    title: "Novels",
    subtitle: "Prose, for the book reader",
    style: SectionStyle.SimpleSingleRow,
  },
  {
    id: SectionID.Latest,
    title: "Latest Updates",
    subtitle: "Fresh chapters as they land",
    style: SectionStyle.DetailedVerticalListGrouped,
  },
  {
    id: SectionID.LatestNovels,
    title: "Latest Novels",
    subtitle: "Fresh prose as it lands",
    style: SectionStyle.DetailedVerticalListGrouped,
  },
  {
    id: SectionID.Featured,
    title: "Featured",
    subtitle: "The site's own front-page carousel",
    style: SectionStyle.SimpleSingleRow,
  },
];

export const PREFERENCE_DEFAULTS: Record<string, string | string[] | boolean | number> = {
  [PreferenceID.HideLocked]: false,
  [PreferenceID.LabelNovels]: true,
  ...Object.fromEntries(
    DISCOVER_SECTIONS.map((section) => [`${PreferenceID.SectionPrefix}-${section.id}`, true]),
  ),
};

/** A novel has a `novel_id` and no `series_id`. The two are counted apart, so they overlap. */
export type Numbered = { series_id?: number | null; novel_id?: number | null };

/** A series as the listing endpoints return it; the shape varies slightly per endpoint. */
export type SeriesListItem = Numbered & {
  title: string;
  description?: string;
  language?: string;
  type?: string;
  categories?: string[];
  tags?: string[];
  country?: string;
  author?: string[];
  artist?: string[];
  publisher?: string[];
  year?: number;
  status?: string;
  likes?: number;
  popularityRank?: number;
  cover: string;
  last_edit: number;
  updated?: number;
  time?: number;
  chapters?: ChapterListItem[];
};

export type ChapterListItem = {
  chapter: string;
  title?: string;
  language?: string;
  release_date: number;
  token: string;
};

export type HomepageBlock = {
  title: string;
  showChapters?: boolean;
  carousel?: boolean;
  series: SeriesListItem[];
};

export type CarouselSlide = Numbered & {
  title: string;
  image: string;
  categories?: string[];
  link?: string | null;
};

export type HomepageResponse = {
  pageProps: {
    popularEntries?: { blocks: HomepageBlock[] };
    latestEntries?: { blocks: HomepageBlock[] };
    staffPicks?: { blocks: HomepageBlock[] };
    novels?: { blocks: HomepageBlock[] };
    latestNovels?: { blocks: HomepageBlock[] };
    carousel?: CarouselSlide[];
  };
};

export type BrowseResponse = {
  pageProps: {
    series: SeriesListItem[];
  };
};

/** How a title keeps its newest chapters for those who pay. */
export type EarlyAccess = {
  unlock_policy?: string | null;
  locked_chapter_count?: number | null;
  locked_chapter_percent?: number | null;
  locked_chapter_max?: number | null;
};

export type SeriesDetail = Numbered &
  EarlyAccess & {
    title: string;
    altTitles?: string[];
    description?: string;
    language?: string;
    type?: string;
    tags?: string[];
    country?: string;
    author?: string[];
    artist?: string[];
    publisher?: string[];
    year?: number;
    status?: string;
    likes?: number;
    cover: string;
    last_edit: number;
  };

export type ChapterDetail = {
  chapter_id: number;
  chapter: string;
  title?: string;
  release_date: number;
  price?: string | null;
  public_release?: number | null;
  token: string;
};

export type SeriesDetailResponse = {
  // A novel's page names its one title `novels`.
  pageProps: { series?: SeriesDetail; novels?: SeriesDetail; chapters?: ChapterDetail[] };
};

export type ChapterImage = { name: string };

export type ChapterReaderResponse = {
  pageProps: {
    chapter: {
      token: string;
      chapter: string;
      chapter_title?: string;
      images?: Record<string, ChapterImage>;
      /** A novel's text, left out while the chapter is in early access. */
      content?: string | null;
    };
  };
};

/** The advanced-search choices, resolved from the form before filtering runs locally. */
export type SearchCriteria = {
  query: string;
  includedCategories: string[];
  excludedCategories: string[];
  matchAllCategories: boolean;
  types: string[];
  status: string[];
  includedPublishers: string[];
  excludedPublishers: string[];
  includedAuthors: string[];
  excludedAuthors: string[];
  includedArtists: string[];
  excludedArtists: string[];
  years: string[];
  language: string;
  country: string;
  sort: string;
};
