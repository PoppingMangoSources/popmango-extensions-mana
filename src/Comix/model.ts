/* SPDX-License-Identifier: GPL-3.0-or-later */

import {
  ContentRating,
  PublicationStatus,
  SectionStyle,
  type Option,
  type SortOption,
} from "@mana-app/types";

import type { PageSectionSpec, PreferenceValue } from "../common/index.ts";
import type { SiteParams } from "./signing.ts";

export const BASE_URL = "https://comix.li";

/** The same site at three addresses, each tried when the one before it does not answer. */
export const BASES = [BASE_URL, "https://comix.st", "https://comix.ws"];

/** The addresses its links have been shared under, the retired one included. */
export const DOMAINS = ["comix.li", "comix.st", "comix.ws", "comix.to"];

export const PAGE_SIZE = 28;
export const ROW_SIZE = 30;
/** The most the site lists of a ranking, on one page. */
export const RANKING_SIZE = 50;
/** The most uploads the site lists on a page. */
export const UPLOADS_PER_PAGE = 100;

export const titleUrl = (hid: string): string => `${BASE_URL}/title/${hid}`;

export const TYPE_OPTIONS: Option[] = [
  { id: "manga", title: "Manga" },
  { id: "manhwa", title: "Manhwa" },
  { id: "manhua", title: "Manhua" },
  { id: "other", title: "Other" },
];

export const STATUSES: (Option & { status?: PublicationStatus })[] = [
  { id: "releasing", title: "Releasing", status: PublicationStatus.ONGOING },
  { id: "finished", title: "Finished", status: PublicationStatus.COMPLETED },
  { id: "on_hiatus", title: "On Hiatus", status: PublicationStatus.HIATUS },
  { id: "discontinued", title: "Discontinued", status: PublicationStatus.CANCELLED },
  { id: "not_yet_released", title: "Not Yet Released" },
];

/** The site's ratings, lowest first, beside the app's own word for each. */
export const RATINGS: [id: string, title: string, rating: ContentRating][] = [
  ["safe", "Safe", ContentRating.SAFE],
  ["suggestive", "Suggestive", ContentRating.SUGGESTIVE],
  ["erotica", "Erotica", ContentRating.MATURE],
  ["pornographic", "Pornographic", ContentRating.EXPLICIT],
];

export const RATING_OPTIONS: Option[] = RATINGS.map(([id, title]) => ({ id, title }));

/** The site takes a genre, a theme or a format by number. */
const numbered = (names: Record<string, number>): Option[] =>
  Object.entries(names).map(([title, id]) => ({ id: String(id), title }));

export const GENRE_OPTIONS = numbered({
  Action: 6,
  Adult: 87264,
  Adventure: 7,
  "Boys Love": 8,
  Comedy: 9,
  Crime: 10,
  Drama: 11,
  Ecchi: 87265,
  Fantasy: 12,
  "Girls Love": 13,
  Hentai: 87266,
  Historical: 14,
  Horror: 15,
  Isekai: 16,
  "Magical Girls": 17,
  Mature: 87267,
  Mecha: 18,
  Medical: 19,
  Mystery: 20,
  Philosophical: 21,
  Psychological: 22,
  Romance: 23,
  "Sci-Fi": 24,
  "Slice of Life": 25,
  Smut: 87268,
  Sports: 26,
  Superhero: 27,
  Thriller: 28,
  Tragedy: 29,
  Wuxia: 30,
});

export const THEME_OPTIONS = numbered({
  Aliens: 31,
  Animals: 32,
  Cooking: 33,
  Crossdressing: 34,
  Delinquents: 35,
  Demons: 36,
  Genderswap: 37,
  Ghosts: 38,
  Gyaru: 39,
  Harem: 40,
  Incest: 41,
  Loli: 42,
  Mafia: 43,
  Magic: 44,
  "Martial Arts": 45,
  Military: 46,
  "Monster Girls": 47,
  Monsters: 48,
  Music: 49,
  Ninja: 50,
  "Office Workers": 51,
  Police: 52,
  "Post-Apocalyptic": 53,
  Reincarnation: 54,
  "Reverse Harem": 55,
  Samurai: 56,
  "School Life": 57,
  Shota: 58,
  Supernatural: 59,
  Survival: 60,
});

export const FORMAT_OPTIONS = numbered({
  "4-Koma": 93164,
  Adaptation: 93167,
  Anthology: 93165,
  "Award Winning": 93166,
  Doujinshi: 93168,
  "Full Color": 93172,
  "Long Strip": 93170,
  Oneshot: 93169,
  "Web Comic": 93171,
});

/**
 * Loli and Shota, as themes and as tags. Listed and hidden like any other term, but never
 * asked for together with Erotica or Pornographic.
 */
export const MINOR_TERMS = [
  // The themes, then the tags.
  "42",
  "58",
  "101462",
  "113446",
  "102407",
  "105051",
  "102568",
  "104264",
  "107660",
  "101600",
  "100753",
  "113898",
  "102228",
  "102229",
  "103278",
  "108794",
];

export const ADULT_RATINGS = ["erotica", "pornographic"];

export const DEMOGRAPHIC_OPTIONS = numbered({ Josei: 3, Seinen: 4, Shoujo: 1, Shounen: 2 });

export const MODE_OPTIONS: Option[] = [
  { id: "and", title: "All of Them" },
  { id: "or", title: "Any of Them" },
];

const sort = (id: string, title: string, defaultAscending?: boolean): SortOption => ({
  id,
  title,
  ...(defaultAscending === undefined ? {} : { isOrderable: true, defaultAscending }),
});

/** The site's own sorts, under its names. Only a title and a year run both ways there. */
export const SORT_OPTIONS: SortOption[] = [
  { ...sort("relevance", "Best Match"), isDefault: true },
  sort("chapter_updated_at", "Latest Update"),
  sort("created_at", "Recently Added"),
  sort("title", "Title", true),
  sort("year", "Year", false),
  sort("score", "Highest Rated"),
  sort("views_7d", "Most Viewed • 7 Days"),
  sort("views_30d", "Most Viewed • 30 Days"),
  sort("views_90d", "Most Viewed • 90 Days"),
  sort("views_total", "Most Viewed • All Time"),
  sort("follows_total", "Most Followed"),
];

export const FilterID = {
  Genres: "genres",
  Themes: "themes",
  Formats: "formats",
  Mode: "genre-mode",
  Types: "types",
  Statuses: "statuses",
  Demographics: "demographics",
  Ratings: "content-ratings",
  YearFrom: "year-from",
  YearTo: "year-to",
  MinChapters: "min-chapters",
  MaxChapters: "max-chapters",
  Author: "author",
  Artist: "artist",
} as const;

export const PreferenceID = {
  Ratings: "content-ratings",
  HiddenTypes: "hidden-types",
  HiddenDemographics: "hidden-demographics",
  HiddenGenres: "hidden-genres",
  HiddenThemes: "hidden-themes",
  HiddenFormats: "hidden-formats",
  HiddenTags: "hidden-tags",
  CustomTags: "custom-hidden-tags",
  LargeCovers: "large-covers",
  OneUpload: "one-upload-per-chapter",
  UploadChoice: "upload-choice",
  Volumes: "prefer-volume-releases",
  PreferredGroups: "preferred-groups",
  HiddenGroups: "hidden-groups",
  Requests: "requests",
  PopularPeriod: "popular-period",
  FollowsPeriod: "follows-period",
} as const;

/** The hide-lists that Reset Content Filters empties. */
export const CONTENT_FILTERS = [
  PreferenceID.HiddenTypes,
  PreferenceID.HiddenDemographics,
  PreferenceID.HiddenGenres,
  PreferenceID.HiddenThemes,
  PreferenceID.HiddenFormats,
  PreferenceID.HiddenTags,
  PreferenceID.CustomTags,
];

export type UploadChoice = "one-group" | "best";

export const UPLOAD_CHOICES: Option[] = [
  { id: "one-group", title: "Prefer One Group" },
  { id: "best", title: "Best Upload per Chapter" },
];

export type RequestMode = "auto" | "webview" | "native";

export const REQUEST_MODES: Option[] = [
  { id: "auto", title: "Automatic" },
  { id: "webview", title: "Web View" },
  { id: "native", title: "Normal" },
];

/**
 * What a tile says besides its cover and title: a pill with its rank, the age of its newest
 * chapter or its type, or, on a detailed tile, rows.
 */
export type TileStyle = "rank" | "time" | "type" | "simple" | "ranked" | "latest";

export type HomeSection = PageSectionSpec & {
  tile: TileStyle;
  /** A ranking comes whole; a listing comes a page at a time. */
  path: "/manga/top" | "/manga";
  params: SiteParams;
  /** The setting that picks a ranking's period. */
  period?: string;
};

export const PERIOD_OPTIONS: Option[] = [
  { id: "1", title: "Today" },
  { id: "7", title: "Last 7 Days" },
  { id: "30", title: "Last 30 Days" },
  { id: "90", title: "Last 3 Months" },
  { id: "180", title: "Last 6 Months" },
  { id: "365", title: "Last Year" },
];

const listing = (id: string, title: string, tile: TileStyle, params: SiteParams): HomeSection => ({
  id,
  title,
  style: SectionStyle.SimpleDoubleRow,
  tile,
  path: "/manga",
  params,
});

/** The site's home rows in its order, its two rankings at the period the reader picks. */
export const HOME_SECTIONS: HomeSection[] = [
  {
    id: "popular",
    title: "Most Recent Popular",
    style: SectionStyle.SimpleHeroPaged,
    tile: "rank",
    path: "/manga/top",
    params: { type: "trending" },
    period: PreferenceID.PopularPeriod,
  },
  {
    id: "follows",
    title: "Most Follows New Comics",
    style: SectionStyle.DetailedDoubleRowPaged,
    tile: "ranked",
    path: "/manga/top",
    params: { type: "follows" },
    period: PreferenceID.FollowsPeriod,
  },
  listing("latest-hot", "Latest Updates • Hot", "time", {
    scope: "hot",
    order: { chapter_updated_at: "desc" },
  }),
  {
    ...listing("latest-new", "Latest Updates • New", "latest", {
      order: { chapter_updated_at: "desc" },
    }),
    style: SectionStyle.DetailedVerticalListGrouped,
  },
  listing("added", "Recently Added", "type", { order: { created_at: "desc" } }),
  listing("complete", "Complete Series", "type", {
    statuses: ["finished"],
    order: { chapter_updated_at: "desc" },
  }),
];

export const sectionPreferenceKey = (id: string): string => `section.${id}`;

export const PREFERENCE_DEFAULTS: Record<string, PreferenceValue> = {
  // What the site itself shows a visitor who changed nothing.
  [PreferenceID.Ratings]: ["safe", "suggestive"],
  ...Object.fromEntries(
    CONTENT_FILTERS.map((key) => [key, key === PreferenceID.CustomTags ? "" : []]),
  ),
  [PreferenceID.LargeCovers]: false,
  [PreferenceID.OneUpload]: false,
  [PreferenceID.UploadChoice]: "one-group",
  [PreferenceID.Volumes]: false,
  [PreferenceID.PreferredGroups]: "",
  [PreferenceID.HiddenGroups]: "",
  [PreferenceID.Requests]: "auto",
  [PreferenceID.PopularPeriod]: "7",
  [PreferenceID.FollowsPeriod]: "7",
  ...Object.fromEntries(HOME_SECTIONS.map(({ id }) => [sectionPreferenceKey(id), true])),
};

/** What the reader's settings let the site list. */
export type Catalogue = {
  ratings: string[];
  types: string[];
  /** Genres, themes, formats, demographics and tags to leave out, by number. */
  hidden: string[];
  largeCovers: boolean;
};

export type Term = { id: number; title: string };

export type ApiTitle = {
  hid: string;
  title: string;
  altTitles?: string[] | null;
  type?: string | null;
  status?: string | null;
  poster?: { medium?: string | null; large?: string | null } | null;
  latestChapter?: number | null;
  hasChapters?: boolean | null;
  chapterUpdatedAtFormatted?: string | null;
  followsTotal?: number | null;
  ratedAvg?: number | null;
  ratedCount?: number | null;
  contentRating?: string | null;
};

export type ApiDetail = ApiTitle & {
  startDate?: string | null;
  endDate?: string | null;
  rank?: number | null;
  synopsis?: string | null;
  synopsisHtml?: string | null;
  links?: Record<string, string | null> | null;
  genres?: Term[] | null;
  formats?: Term[] | null;
  demographics?: Term[] | null;
  tags?: Term[] | null;
  authors?: Term[] | null;
  artists?: Term[] | null;
  publishers?: Term[] | null;
};

export type ApiList<T> = {
  items: T[];
  meta: { page: number; lastPage: number; total: number; hasNext: boolean };
};

export type ApiUpload = {
  id: number;
  number?: number | null;
  volume?: number | null;
  isVolumeRelease?: boolean | null;
  name?: string | null;
  isOfficial?: boolean | null;
  votes?: number | null;
  createdAtFormatted?: string | null;
  group?: { id: number; name: string } | null;
  creator?: { id: number; name: string } | null;
};

export type ApiPages = {
  pages?: {
    items?: { url: string }[] | null;
    /** Domains the same images are also on. A page goes by its place in the chapter. */
    alt?: string[] | null;
    alt2?: string | null;
    /** Another first part an image host can have. */
    alt_node?: string | null;
  } | null;
};

/** An upload as it is stored: a title can have thousands, so only what a chapter needs. */
export type Upload = {
  id: number;
  number: number | null;
  volume: number;
  /** A whole volume rather than one chapter of it. */
  whole: boolean;
  name: string;
  /** Who uploaded it: a group's number, or `u` and a reader's. */
  by: string;
  official: boolean;
  votes: number;
  /** The site only says how long ago, so this is worked out when an upload is first seen. */
  at: number;
};

export type UploadPage = {
  uploads: Upload[];
  /** The uploaders' names, by `by`. */
  names: Record<string, string>;
  total: number;
  lastPage: number;
};
