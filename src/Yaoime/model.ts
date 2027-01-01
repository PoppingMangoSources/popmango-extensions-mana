/* SPDX-License-Identifier: GPL-3.0-or-later */

import {
  ContentRating,
  DefinedLanguages,
  SectionStyle,
  type Option,
  type SortOption,
} from "@mana-app/types";

import type { PageSectionSpec, PreferenceValue } from "../common/index.ts";
import { TAG_GROUPS } from "./tags.ts";

export const BASE_URL = "https://yaoi.me";

/** How long a title's page is kept: its details and its chapters are asked for moments apart. */
export const TITLE_CACHE_MS = 30_000;

/** The site accepts up to 40 hidden genres and tags in total. */
export const MAX_EXCLUDED = 40;

export const titleUrl = (id: string): string => `${BASE_URL}/series/${id}`;
/** A chapter goes by the series of the source it came from as well as its own id. */
export const chapterUrl = (id: string): string => `${BASE_URL}/chapter/${id}`;

const options = (entries: Record<string, string>): Option[] =>
  Object.entries(entries).map(([id, title]) => ({ id, title }));

export const LANGUAGE_OPTIONS = options({
  en: "English",
  ar: "Arabic",
  bg: "Bulgarian",
  my: "Burmese",
  ca: "Catalan",
  zh: "Chinese",
  hr: "Croatian",
  cs: "Czech",
  nl: "Dutch",
  fi: "Finnish",
  fr: "French",
  de: "German",
  el: "Greek",
  he: "Hebrew",
  hi: "Hindi",
  hu: "Hungarian",
  id: "Indonesian",
  it: "Italian",
  ja: "Japanese",
  kk: "Kazakh",
  km: "Khmer",
  ko: "Korean",
  ms: "Malay",
  mn: "Mongolian",
  no: "Norwegian",
  fa: "Persian",
  pl: "Polish",
  pt: "Portuguese",
  "pt-BR": "Portuguese (Brazil)",
  ro: "Romanian",
  ru: "Russian",
  sr: "Serbian",
  sk: "Slovak",
  es: "Spanish",
  "es-419": "Spanish (Latin America)",
  sv: "Swedish",
  th: "Thai",
  tr: "Turkish",
  uk: "Ukrainian",
  vi: "Vietnamese",
  bn: "Bengali",
});

const APP_LANGUAGES: Record<string, string> = {
  en: DefinedLanguages.ENGLISH,
  ja: DefinedLanguages.JAPANESE,
  ko: DefinedLanguages.KOREAN,
  zh: DefinedLanguages.CHINESE,
  fr: DefinedLanguages.FRENCH,
  es: DefinedLanguages.SPANISH,
  "pt-BR": DefinedLanguages.PORTUGUESE,
  pt: "pt_PT",
  "es-419": "es_419",
};

export const appLanguage = (code: string): string => APP_LANGUAGES[code] ?? code;

/** The app lists a source only to readers of a language it names. */
export const SUPPORTED_LANGUAGES = LANGUAGE_OPTIONS.map((option) => appLanguage(option.id));

export const TYPE_OPTIONS = options({
  doujinshi: "Doujinshi",
  manga: "Manga",
  manhwa: "Manhwa",
  manhua: "Manhua",
  oel: "OEL",
  novel: "Novel",
  other: "Other",
});

export const STATUS_OPTIONS = options({
  completed: "Completed",
  releasing: "Releasing",
  hiatus: "Hiatus",
  cancelled: "Cancelled",
  upcoming: "Upcoming",
  unknown: "Unknown",
});

/** The site's ratings, lowest first, beside the app's own word for each. */
export const RATINGS: [id: string, rating: ContentRating][] = [
  ["safe", ContentRating.SAFE],
  ["suggestive", ContentRating.SUGGESTIVE],
  ["erotica", ContentRating.MATURE],
  ["pornographic", ContentRating.EXPLICIT],
];

export const RATING_OPTIONS = options({
  safe: "Safe",
  suggestive: "Suggestive",
  erotica: "Erotica",
  pornographic: "Pornographic",
});

export const DEMOGRAPHIC_OPTIONS = options({
  Shoujo: "Shoujo",
  Seinen: "Seinen",
  Josei: "Josei",
  Shounen: "Shounen",
});

export const UPDATED_OPTIONS = options({
  "1": "24 Hours",
  "7": "A Week",
  "30": "A Month",
  "90": "3 Months",
  "365": "A Year",
});

/** Which of a title's names the site writes. */
export const TITLE_OPTIONS = options({
  site: "As Listed",
  en: "English",
  romaji: "Romanized",
  native: "Original Script",
});

const sort = (id: string, title: string, defaultAscending = false): SortOption => ({
  id,
  title,
  isOrderable: true,
  defaultAscending,
});

export const SortID = { Relevance: "relevance", Update: "update", Popular: "popular" } as const;

/** The site's sort menu, in its order. Relevance and Random take no direction. */
export const SORT_OPTIONS: SortOption[] = [
  { id: SortID.Relevance, title: "Relevance", isDefault: true },
  sort("az", "Title", true),
  sort(SortID.Update, "Update Time"),
  sort("create", "Create Time"),
  { id: "random", title: "Random" },
  sort(SortID.Popular, "Popularity"),
  sort("rating", "Rating"),
  sort("chapters", "Chapters"),
  sort("pages", "Pages"),
  sort("year", "Year"),
  sort("volumes", "Volumes"),
  sort("pubstart", "First Published"),
];

export const FilterID = {
  Genres: "genres",
  Type: "type",
  Status: "status",
  Rating: "content-rating",
  Demographic: "demographic",
  Updated: "updated",
  Anime: "anime",
  Licensed: "licensed",
  YearFrom: "year-from",
  YearTo: "year-to",
  MinChapters: "min-chapters",
  MaxChapters: "max-chapters",
  MinRating: "min-rating",
  MaxRating: "max-rating",
  MinPages: "min-pages",
  Author: "author",
  Artist: "artist",
} as const;

export const tagFilterId = (group: string): string => `tags-${group}`;

export const PreferenceID = {
  Languages: "languages",
  Ratings: "content-ratings",
  Types: "types",
  TitleLanguage: "title-language",
  OfficialOnly: "official-only",
  Deduplicate: "deduplicate",
  ExcludedGenres: "excluded-genres",
} as const;

export const excludedTagsKey = (group: string): string => `excluded-tags-${group}`;

/** What the reader's settings let the site show. */
export type Catalogue = {
  languages: string[];
  ratings: string[];
  types: string[];
  titleLanguage: string;
  officialOnly: boolean;
  /** Genres and tags to leave out. */
  excluded: string[];
};

/** The genres and tags the browse page offers, the most used first. */
export type FilterLists = { genres: string[]; tags: string[] };

/** A chapter as the title's page lists it, with each upload of it. */
export type ChapterGroup = {
  label: string;
  num?: number | null;
  /** 1 when `num` is the chapter's own number rather than a running count. */
  numReal?: number | null;
  vol?: number | null;
  /** In milliseconds; 0 for an upload without a date. */
  createdAt?: number | null;
  extra?: boolean | null;
  variants: ChapterVariant[];
};

export type ChapterVariant = {
  id: number;
  /** The series of the source it came from. */
  s: number;
  /** Absent for English. */
  lang?: string | null;
  /** Set on a copy that no longer opens. */
  d?: unknown;
};

export type ReaderChapter = {
  titleId?: number | null;
  pages: { hash?: string | null; w?: number | null }[];
  /** The page hashes again, encrypted; `pages` then has none that work. */
  sealed?: string | null;
  sources?: Record<string, string> | null;
};

/** `ranked` puts each title's place in the row beside it. */
export type HomeSection = PageSectionSpec & { style: SectionStyle; ranked?: true };

/**
 * The site's rows, under its own names, with its newest chapters after the first three. An id
 * is the site's own, in its settings cookie and in the address of the row's full list.
 */
export const HOME_SECTIONS: HomeSection[] = [
  {
    id: "popular",
    title: "Popular Updates",
    style: SectionStyle.SimpleHeroPaged,
    // The one row the site has no full list for.
    viewMore: false,
  },
  {
    id: "bookmarked",
    title: "Most Bookmarked",
    style: SectionStyle.SimpleDoubleRow,
  },
  {
    id: "trending",
    title: "Trending Now",
    style: SectionStyle.SimpleSingleRow,
  },
  {
    id: "latest",
    title: "Latest Releases",
    style: SectionStyle.DetailedVerticalListGrouped,
  },
  {
    id: "top-rated",
    title: "Top Rated",
    style: SectionStyle.SimpleSingleRow,
  },
  { id: "rising", title: "Rising", style: SectionStyle.SimpleSingleRow },
  {
    id: "talked",
    title: "Most Talked About",
    style: SectionStyle.DetailedDoubleRowPaged,
    ranked: true,
  },
  {
    id: "hidden-gems",
    title: "Hidden Gems",
    style: SectionStyle.SimpleSingleRow,
  },
  { id: "binge", title: "Binge-Worthy", style: SectionStyle.SimpleSingleRow },
];

/** Rows the site's home page shows unless told not to, which have nothing for the app. */
export const UNUSED_SECTIONS = ["continue", "reviews", "creators", "about"];

export const sectionPreferenceKey = (id: string): string => `section.${id}`;

export const PREFERENCE_DEFAULTS: Record<string, PreferenceValue> = {
  [PreferenceID.Languages]: ["en"],
  [PreferenceID.Ratings]: RATING_OPTIONS.map((option) => option.id),
  [PreferenceID.Types]: TYPE_OPTIONS.map((option) => option.id),
  [PreferenceID.TitleLanguage]: "site",
  [PreferenceID.OfficialOnly]: false,
  [PreferenceID.Deduplicate]: false,
  [PreferenceID.ExcludedGenres]: [],
  ...Object.fromEntries(TAG_GROUPS.map(({ id }) => [excludedTagsKey(id), []])),
  ...Object.fromEntries(HOME_SECTIONS.map(({ id }) => [sectionPreferenceKey(id), true])),
};
