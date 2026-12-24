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

/** Loli and Shota: left out of every listing, and never offered. */
export const ALWAYS_EXCLUDED = ["42", "58"];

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
  Types: "types",
  HiddenGenres: "hidden-genres",
  HiddenThemes: "hidden-themes",
  HiddenFormats: "hidden-formats",
  LargeCovers: "large-covers",
  OneUpload: "one-upload-per-chapter",
  Volumes: "prefer-volume-releases",
  PreferredGroups: "preferred-groups",
  HiddenGroups: "hidden-groups",
} as const;

export type TileStyle = "simple" | "ranked" | "latest";

export type HomeSection = PageSectionSpec & {
  tile: TileStyle;
  /** A ranking comes whole; a listing comes a page at a time. */
  path: "/manga/top" | "/manga";
  params: SiteParams;
  /** Off until the reader asks for it. */
  off?: boolean;
};

const PERIODS: [days: number, title: string][] = [
  [1, "Today"],
  [7, "Last 7 Days"],
  [30, "Last 30 Days"],
  [90, "Last 3 Months"],
  [180, "Last 6 Months"],
  [365, "Last Year"],
];

const popular = (days: number, style: SectionStyle, off = false): HomeSection => ({
  id: `popular-${days}`,
  title: `Most Recent Popular • ${PERIODS.find(([period]) => period === days)![1]}`,
  style,
  tile: "simple",
  path: "/manga/top",
  params: { type: "trending", days },
  off,
});

const follows = (days: number, style: SectionStyle, off = false): HomeSection => ({
  id: `follows-${days}`,
  title: `Most Follows New Comics • ${PERIODS.find(([period]) => period === days)![1]}`,
  style,
  tile: style === SectionStyle.DetailedDoubleRowPaged ? "ranked" : "simple",
  path: "/manga/top",
  params: { type: "follows", days },
  off,
});

const listing = (
  id: string,
  title: string,
  params: SiteParams,
  style = SectionStyle.SimpleSingleRow,
): HomeSection => ({ id, title, style, tile: "simple", path: "/manga", params });

/**
 * The site's home rows, one for each period its two rankings can be switched to. The longer
 * periods repeat much of the shorter ones, so they start switched off.
 */
export const HOME_SECTIONS: HomeSection[] = [
  popular(1, SectionStyle.SimpleHeroPaged),
  popular(7, SectionStyle.SimpleDoubleRow),
  follows(1, SectionStyle.DetailedDoubleRowPaged),
  {
    ...listing("latest-hot", "Latest Updates • Hot", {
      scope: "hot",
      order: { chapter_updated_at: "desc" },
    }),
    style: SectionStyle.DetailedVerticalListGrouped,
    tile: "latest",
  },
  listing(
    "latest-new",
    "Latest Updates • New",
    { order: { chapter_updated_at: "desc" } },
    SectionStyle.SimpleDoubleRow,
  ),
  listing("added", "Recently Added", { order: { created_at: "desc" } }),
  listing("webtoon", "Trending Webtoon", {
    types: ["manhwa", "manhua"],
    order: { views_7d: "desc" },
  }),
  listing("manga", "Trending Manga", { types: ["manga"], order: { views_7d: "desc" } }),
  popular(30, SectionStyle.SimpleSingleRow),
  follows(7, SectionStyle.SimpleSingleRow),
  follows(30, SectionStyle.SimpleSingleRow),
  popular(90, SectionStyle.SimpleSingleRow, true),
  popular(180, SectionStyle.SimpleSingleRow, true),
  popular(365, SectionStyle.SimpleSingleRow, true),
  follows(90, SectionStyle.SimpleSingleRow, true),
  follows(180, SectionStyle.SimpleSingleRow, true),
  follows(365, SectionStyle.SimpleSingleRow, true),
];

export const sectionPreferenceKey = (id: string): string => `section.${id}`;

export const PREFERENCE_DEFAULTS: Record<string, PreferenceValue> = {
  // What the site itself shows a visitor who changed nothing.
  [PreferenceID.Ratings]: ["safe", "suggestive"],
  [PreferenceID.Types]: TYPE_OPTIONS.map((option) => option.id),
  [PreferenceID.HiddenGenres]: [],
  [PreferenceID.HiddenThemes]: [],
  [PreferenceID.HiddenFormats]: [],
  [PreferenceID.LargeCovers]: false,
  [PreferenceID.OneUpload]: false,
  [PreferenceID.Volumes]: false,
  [PreferenceID.PreferredGroups]: "",
  [PreferenceID.HiddenGroups]: "",
  ...Object.fromEntries(HOME_SECTIONS.map(({ id, off }) => [sectionPreferenceKey(id), !off])),
};

/** What the reader's settings let the site list. */
export type Catalogue = {
  ratings: string[];
  types: string[];
  /** Genres, themes and formats to leave out, by number. */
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
