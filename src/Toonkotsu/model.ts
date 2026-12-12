/* SPDX-License-Identifier: GPL-3.0-or-later */

import { SectionStyle, type Option, type SortOption } from "@mana-app/types";

import type { PageSectionSpec } from "../common/index.ts";
import { DETAILED_TAG_KINDS } from "./detailed-tags.ts";

export const BASE_URL = "https://toonkotsu.com";
/** Covers and pages are served from here, as the site's own pages ask for them. */
export const IMAGE_URL = "https://img.toonkotsu.com";

/** What browse answers with per page, so a page here is a page there. */
export const PAGE_SIZE = 36;

/** Tags and publishers change rarely, and the search form and settings both read them. */
export const LISTS_LIFETIME_MS = 24 * 60 * 60 * 1000;

export const EARLIEST_YEAR = 1900;

export function currentYear(): number {
  return new Date().getFullYear();
}

export const FilterID = {
  Genres: "genre",
  Formats: "format",
  Themes: "theme",
  Content: "content",
  TagMode: "tag_mode",
  Weight: "weight",
  Spoilers: "spoilers",
  Statuses: "statuses",
  ContentRatings: "content_ratings",
  Types: "types",
  Demographics: "demographics",
  Score: "score",
  ChaptersMin: "chapters_min",
  ChaptersMax: "chapters_max",
  YearFrom: "year_from",
  YearTo: "year_to",
  Updated: "updated",
  Added: "added",
  Author: "author",
  Publisher: "publisher",
  Letter: "letter",
} as const;

export function detailedFilterId(kind: number): string {
  return `detailed_${kind}`;
}

export const PreferenceID = {
  ContentRatings: "content-ratings",
  Types: "types",
  TitleLanguage: "title-language",
  CoverEdition: "cover-edition",
  ShowSpoilerTags: "show-spoiler-tags",
  DeduplicateChapters: "deduplicate-chapters",
  HiddenUploads: "hidden-uploads",
  BrowseAdult: "browse-adult",
  TallPages: "tall-pages",
  // Kept from when this was a text field of hidden groups, so the list carries over.
  BlockedGroups: "hidden-groups",
  BlockedGroupList: "blocked-group-list",
  BlockedPublishers: "blocked-publishers",
  PopularPeriod: "popular-period",
  TopType: "top-type",
  GenreSpotlight: "genre-spotlight",
  PublisherSpotlight: "publisher-spotlight",
  BestOfYear: "best-of-year",
  MostReadPeriod: "most-read-period",
  SectionPrefix: "section",
} as const;

export function blockedTagsKey(group: string): string {
  return `blocked-tags-${group}`;
}

export function blockedDetailedKey(kind: number): string {
  return `blocked-detailed-${kind}`;
}

export function sectionPreferenceKey(sectionId: string): string {
  return `${PreferenceID.SectionPrefix}-${sectionId}`;
}

/** The site's tag groups, by their `/api/tags` group id, in the order its filter lists them. */
export const TAG_GROUPS: readonly { id: string; title: string }[] = [
  { id: FilterID.Genres, title: "Genres" },
  { id: FilterID.Formats, title: "Formats" },
  { id: FilterID.Themes, title: "Themes" },
  { id: FilterID.Content, title: "Content" },
];

export const SortID = {
  Relevance: "relevance",
  Follows: "follows",
  Rating: "rating",
  Updated: "updated",
  Added: "added",
  Title: "title",
  Year: "year",
} as const;

/** The site's order menu, under its names. Best Match needs typed words to rank against. */
export const SORT_OPTIONS: SortOption[] = [
  { id: SortID.Relevance, title: "Best Match", isDefault: true },
  { id: SortID.Follows, title: "Most Read", isOrderable: true, defaultAscending: false },
  { id: SortID.Rating, title: "Top Rated", isOrderable: true, defaultAscending: false },
  { id: SortID.Updated, title: "Latest Chapter", isOrderable: true, defaultAscending: false },
  { id: SortID.Added, title: "Recently Added", isOrderable: true, defaultAscending: false },
  { id: SortID.Title, title: "Title", isOrderable: true, defaultAscending: true },
  { id: SortID.Year, title: "Year", isOrderable: true, defaultAscending: false },
];

export const SectionID = {
  Popular: "popular",
  Rated: "rated",
  TopType: "top-type",
  Genre: "genre",
  Publisher: "publisher",
  Best: "best",
  Latest: "latest",
  Followed: "followed",
  Fresh: "fresh",
  Added: "added",
  Views: "views90",
  Completed: "completed",
  Short: "short",
  Week: "week",
  Binge: "binge",
  Gems: "gems",
} as const;

/**
 * The home rows. The titles of the rows a setting changes are filled in when the page is
 * built; the ones here name them in the settings.
 */
export const DISCOVER_SECTIONS: PageSectionSpec[] = [
  {
    id: SectionID.Popular,
    title: "Most Popular",
    style: SectionStyle.SimpleHeroPaged,
    viewMore: false,
  },
  {
    id: SectionID.Rated,
    title: "Top Rated of All Time",
    subtitle: "The best rated titles of all",
    style: SectionStyle.DetailedDoubleRowPaged,
  },
  {
    id: SectionID.TopType,
    title: "Top Manga",
    style: SectionStyle.DetailedSingleRowPaged,
  },
  {
    id: SectionID.Publisher,
    title: "Most Popular on a Platform",
    style: SectionStyle.SimpleSingleRow,
  },
  {
    id: SectionID.Best,
    title: "The Best of the Year",
    style: SectionStyle.SimpleSingleRow,
  },
  {
    id: SectionID.Genre,
    title: "Most Popular by Genre",
    style: SectionStyle.DetailedDoubleRowPaged,
  },
  {
    id: SectionID.Added,
    title: "Recently Added",
    subtitle: "Titles that are new to the catalogue",
    style: SectionStyle.SimpleSingleRow,
  },
  {
    id: SectionID.Latest,
    title: "Latest Titles",
    subtitle: "The newest chapters",
    style: SectionStyle.DetailedVerticalListGrouped,
  },
  {
    id: SectionID.Followed,
    title: "Most Read",
    style: SectionStyle.SimpleSingleRow,
  },
  {
    id: SectionID.Fresh,
    title: "New and Popular Right Now",
    subtitle: "The most read titles of the last month",
    style: SectionStyle.SimpleSingleRow,
  },
  {
    id: SectionID.Views,
    title: "Most Viewed in 90 Days",
    subtitle: "The titles opened most on the site in the last 90 days",
    style: SectionStyle.DetailedTripleRowPaged,
    viewMore: false,
  },
  {
    id: SectionID.Completed,
    title: "Finished and Loved",
    subtitle: "Completed series with the best ratings",
    style: SectionStyle.SimpleDoubleRow,
  },
  {
    id: SectionID.Short,
    title: "Short Reads",
    subtitle: "Finished in 30 chapters or fewer, best rated first",
    style: SectionStyle.SimpleDoubleRow,
  },
  {
    id: SectionID.Week,
    title: "Updated This Week",
    subtitle: "A new chapter in the last 7 days",
    style: SectionStyle.DetailedTripleRowPaged,
  },
  {
    id: SectionID.Binge,
    title: "Long and Finished",
    subtitle: "Completed series of 100 chapters or more",
    style: SectionStyle.SimpleSingleRow,
  },
  {
    id: SectionID.Gems,
    title: "Little Known, Well Rated",
    subtitle: "Rated 8 or more, the fewest reads first",
    style: SectionStyle.SimpleSingleRow,
  },
];

export const POPULAR_PERIODS: readonly (Option & { words: string })[] = [
  { id: "day", title: "Today", words: "Today" },
  { id: "week", title: "This Week", words: "This Week" },
  { id: "month", title: "This Month", words: "This Month" },
  { id: "all", title: "All Time", words: "of All Time" },
];

export const MOST_READ_PERIODS: readonly (Option & { words: string })[] = [
  { id: "all", title: "All Time", words: "of All Time" },
  { id: "this", title: "This Year", words: "This Year" },
  { id: "last", title: "Last Year", words: "Last Year" },
];

/** A year setting's choice as a year: this one, the last, or one named outright. */
export function yearOf(choice: string): number {
  if (choice === "this") return currentYear();
  if (choice === "last") return currentYear() - 1;
  return Number.parseInt(choice, 10) || currentYear();
}

export function bestOfYearOptions(): Option[] {
  const years: Option[] = [];
  for (let year = currentYear() - 2; year >= 1990; year--) {
    years.push({ id: String(year), title: String(year) });
  }
  return [{ id: "this", title: "This Year" }, { id: "last", title: "Last Year" }, ...years];
}

export const ROTATE = "rotate";

/** The genre row's choices, as the site's own row offers them. */
export const GENRE_CHOICES: readonly Option[] = [
  "Action",
  "Adventure",
  "Award Winning",
  "Comedy",
  "Drama",
  "Ecchi",
  "Fantasy",
  "Gender Bender",
  "Gourmet",
  "Historical",
  "Horror",
  "Mahou Shoujo",
  "Martial Arts",
  "Mecha",
  "Mystery",
  "Psychological",
  "Romance",
  "School Life",
  "Sci-Fi",
  "Shoujo Ai",
  "Shounen Ai",
  "Slice Of Life",
  "Supernatural",
  "Suspense",
  "Thriller",
  "Tragedy",
  "Yaoi",
  "Yuri",
  "Apocalypse",
  "Arranged Marriage",
  "Boys Love",
  "Childhood Friends",
  "Crime",
  "Cultivation",
  "Demons",
  "Dungeons",
  "Female Protagonist",
  "Food & Cooking",
  "Gag Comedy",
  "Game Elements",
  "Girls Love",
  "Harem",
  "Isekai",
  "Iyashikei",
  "Magic",
  "Military",
  "Monsters",
  "Murim",
  "Music",
  "Office Romance",
  "Overpowered Protagonist",
  "Regression",
  "Reincarnation",
  "Revenge",
  "Reverse Harem",
  "Sports",
  "Superpowers",
  "Survival",
  "Time Travel",
  "Transmigration",
  "Vampires",
  "Video Games",
  "Villainess",
  "Weak to Strong",
  "Zombies",
].map((name) => ({ id: name, title: name === "Slice Of Life" ? "Slice of Life" : name }));

/** The genres a rotating row picks from, a day at a time. */
export const ROTATING_GENRES: readonly string[] = [
  "Action",
  "Revenge",
  "Romance",
  "Fantasy",
  "Isekai",
  "Comedy",
  "Martial Arts",
  "Drama",
  "Mystery",
  "Horror",
  "Sci-Fi",
  "Slice Of Life",
  "Sports",
  "Thriller",
  "Reincarnation",
];

/** The platform row's choices, as the site's own row offers them: the publisher it asks for, and its label. */
export const PLATFORMS: readonly Option[] = [
  ["Tapas", "Tapas"],
  ["INKR", "INKR Comics"],
  ["WEBTOON", "Webtoon"],
  ["WebComics", "WebComics"],
  ["MANGA Plus", "MANGA Plus"],
  ["Pocket Comics", "Pocket Comics"],
  ["Manta", "Manta"],
  ["Manga Planet", "Manga Planet"],
  ["Manga UP!", "Manga Up!"],
  ["Lezhin", "Lezhin"],
  ["Comikey", "Comikey"],
  ["Kodansha", "Kodansha Comics"],
  ["VIZ", "VIZ Media"],
  ["Toomics", "Toomics"],
  ["Seven Seas", "Seven Seas Entertainment"],
  ["Yen Press", "Yen Press"],
  ["Tappytoon", "Tappytoon"],
  ["Daycomics", "Daycomics"],
  ["DLsite", "DLsite"],
  ["Marvel", "Marvel Comics"],
  ["Image", "Image Comics"],
  ["DC", "DC Comics"],
  ["Dark Horse", "Dark Horse Comics"],
  ["IDW", "IDW Publishing"],
  ["Mad Cave", "Mad Cave Studios"],
  ["TOKYOPOP", "TOKYOPOP"],
  ["K MANGA", "K MANGA"],
  ["Alpha Manga", "Alpha Manga"],
  ["J-Novel Club", "J-Novel Club"],
  ["Dynamite", "Dynamite Entertainment"],
  ["FAKKU", "FAKKU"],
  ["BOOM!", "Boom! Studios"],
  ["Renta!", "Renta!"],
  ["Oni Press", "Oni Press"],
  ["DENPA", "DENPA BOOKS"],
  ["MangaPlaza", "MangaPlaza"],
  ["Irodori", "Irodori Comics"],
  ["Crunchyroll", "Crunchyroll"],
  ["Ignition", "Ignition Press"],
  ["One Peace", "One Peace Books"],
  ["SuBLime", "SuBLime"],
  ["Animate", "Animate International"],
  ["Coolmic", "Coolmic"],
].map(([title, publisher]) => ({ id: publisher!, title: title! }));

/** The first platforms in the site's order, which a rotating row picks from. */
export const ROTATING_PLATFORM_COUNT = 15;

/** The site's four ratings; cards flag the last two alike as adult. */
export const CONTENT_RATING_OPTIONS: Option[] = [
  { id: "safe", title: "Safe" },
  { id: "suggestive", title: "Suggestive" },
  { id: "erotica", title: "Erotica" },
  { id: "pornographic", title: "Pornographic" },
];

/** Settings take the two adult ratings as one, as cards do; search keeps the site's four. */
export const SETTINGS_RATING_OPTIONS: Option[] = [
  { id: "safe", title: "Safe" },
  { id: "suggestive", title: "Suggestive" },
  { id: "adult", title: "Adult (Erotica & Pornographic)" },
];

/** What search and the rows the site browses ask for, where it tells the adult ratings apart. */
export const BROWSE_ADULT_OPTIONS: Option[] = [
  { id: "same", title: "Same as Content Ratings" },
  { id: "none", title: "Safe & Suggestive" },
  { id: "erotica", title: "Up to Erotica" },
  { id: "pornographic", title: "Up to Pornographic" },
];

const RATING_LADDER: Record<string, string[]> = {
  none: ["safe", "suggestive"],
  erotica: ["safe", "suggestive", "erotica"],
  pornographic: ["safe", "suggestive", "erotica", "pornographic"],
};

/** The ratings asked of the site's browse; a host that bars explicit content still has its way. */
export function browseRatings(
  ratings: readonly string[],
  reach: string,
  barred: boolean,
): string[] {
  const ladder = RATING_LADDER[reach];
  if (!ladder) return [...ratings];
  return barred ? ladder.filter((rating) => rating === "safe" || rating === "suggestive") : ladder;
}

/** The site's ratings for those chosen in settings, including any saved before they were joined. */
export function siteRatings(chosen: readonly string[]): string[] {
  return CONTENT_RATING_OPTIONS.map((option) => option.id).filter(
    (id) =>
      chosen.includes(id) ||
      (chosen.includes("adult") && (id === "erotica" || id === "pornographic")),
  );
}

/** The site files a title by its original language; the ids are those saved before it did. */
export const TYPE_OPTIONS: readonly (Option & { origin: string; kind: string })[] = [
  { id: "manga", title: "Manga", origin: "ja", kind: "Manga" },
  { id: "manhwa", title: "Manhwa", origin: "ko", kind: "Manhwa" },
  { id: "manhua", title: "Manhua", origin: "zh", kind: "Manhua" },
  { id: "oel", title: "Comics", origin: "en", kind: "Comic" },
];

export const DEMOGRAPHIC_OPTIONS: Option[] = [
  { id: "shounen", title: "Shounen" },
  { id: "shoujo", title: "Shoujo" },
  { id: "seinen", title: "Seinen" },
  { id: "josei", title: "Josei" },
  { id: "none", title: "None" },
];

export const STATUS_OPTIONS: Option[] = [
  { id: "ongoing", title: "Ongoing" },
  { id: "completed", title: "Completed" },
  { id: "hiatus", title: "On Hiatus" },
  { id: "cancelled", title: "Cancelled" },
];

export const TAG_MODE_OPTIONS: Option[] = [
  { id: "all", title: "All Tags" },
  { id: "any", title: "Any Tag" },
];

export const WEIGHT_OPTIONS: Option[] = [
  { id: "", title: "Any" },
  { id: "0", title: "Defining Only" },
  { id: "1", title: "Core and Up" },
  { id: "2", title: "Recurrent and Up" },
];

export const SCORE_OPTIONS: Option[] = [
  { id: "", title: "Any" },
  ...[6, 7, 8, 9].map((score) => ({ id: String(score), title: `${score}+` })),
];

export const UPDATED_OPTIONS: Option[] = [
  { id: "", title: "Any Time" },
  { id: "1", title: "Today" },
  { id: "7", title: "This Week" },
  { id: "30", title: "This Month" },
  { id: "90", title: "The Last 3 Months" },
  { id: "365", title: "This Year" },
];

export const ADDED_OPTIONS: Option[] = [
  { id: "", title: "Any Time" },
  { id: "7", title: "This Week" },
  { id: "30", title: "This Month" },
  { id: "90", title: "The Last 3 Months" },
];

export const LETTER_OPTIONS: Option[] = [
  { id: "", title: "Any" },
  // The site asks for titles starting with anything but a letter as `0`.
  { id: "0", title: "#" },
  ..."ABCDEFGHIJKLMNOPQRSTUVWXYZ".split("").map((letter) => ({ id: letter, title: letter })),
];

/** How a tall page, sent as an SVG of stacked slices the app cannot decode, reaches the reader. */
export const TALL_PAGE_OPTIONS: Option[] = [
  { id: "webview", title: "WebView" },
  { id: "slices", title: "Slices as Pages" },
];

export const TITLE_LANGUAGE_OPTIONS: Option[] = [
  { id: "english", title: "English" },
  { id: "native", title: "Native" },
];

export const COVER_EDITION_OPTIONS: Option[] = [
  { id: "english", title: "English" },
  { id: "original", title: "Original" },
];

export const PREFERENCE_DEFAULTS: Record<string, string | string[] | boolean> = {
  [PreferenceID.ContentRatings]: ["safe", "suggestive"],
  [PreferenceID.Types]: TYPE_OPTIONS.map((option) => option.id),
  [PreferenceID.TitleLanguage]: "english",
  [PreferenceID.CoverEdition]: "english",
  [PreferenceID.ShowSpoilerTags]: false,
  [PreferenceID.DeduplicateChapters]: false,
  [PreferenceID.HiddenUploads]: false,
  [PreferenceID.BrowseAdult]: "same",
  [PreferenceID.TallPages]: "webview",
  [PreferenceID.BlockedGroups]: "",
  [PreferenceID.BlockedGroupList]: [] as string[],
  [PreferenceID.BlockedPublishers]: [] as string[],
  [PreferenceID.PopularPeriod]: "week",
  [PreferenceID.TopType]: "manga",
  [PreferenceID.GenreSpotlight]: ROTATE,
  [PreferenceID.PublisherSpotlight]: ROTATE,
  [PreferenceID.BestOfYear]: "this",
  [PreferenceID.MostReadPeriod]: "all",
  ...Object.fromEntries(TAG_GROUPS.map((group) => [blockedTagsKey(group.id), [] as string[]])),
  ...Object.fromEntries(
    DETAILED_TAG_KINDS.map((kind) => [blockedDetailedKey(kind.id), [] as string[]]),
  ),
  ...Object.fromEntries(
    DISCOVER_SECTIONS.map((section) => [sectionPreferenceKey(section.id), true]),
  ),
};

export type Editions = { e?: string | null; o?: string | null };

/** A title as every list answers it. The flags are present only when they are true. */
export type Card = {
  id: string;
  title: string;
  altTitle?: string | null;
  native?: string | null;
  cover?: string | null;
  status?: string | null;
  year?: number | null;
  rating?: number | null;
  follows?: number | null;
  authors?: string[] | null;
  artists?: string[] | null;
  originalLanguage?: string | null;
  demographic?: string | null;
  chapters?: number | null;
  publisher?: string | null;
  tagNames?: string[] | null;
  /** On the rankings only: the tags among `tagNames` that are genres. */
  genres?: string[] | null;
  adult?: boolean;
  suggestive?: boolean;
  editions?: Editions | null;
  latest?: { id?: string; label?: string | null } | null;
};

/** `page` and `pages` count from zero and are missing from the lists that do not page. */
export type CardList = { items?: Card[]; page?: number; pages?: number | null };

export type ChapterEntry = {
  id: string;
  volume?: string | number | null;
  number?: string | null;
  title?: string | null;
  pages?: number | null;
  date?: string | null;
  added?: string | null;
  groups?: string[] | null;
  /** The upload the site lists after another group's for the same chapter. */
  alt?: boolean;
  /** Every other upload of the chapter, including the ones the site leaves out of its list. */
  also?: string[] | null;
};

export type ChaptersResponse = { chapters?: ChapterEntry[]; numbersReset?: boolean };

export type LatestResponse = { items?: { manga: Card; chapters?: ChapterEntry[] }[] };

export type SiteTag = { id: string; name: string; group: string };

export type NamedCount = { name: string; count?: number };

export function titleUrl(contentId: string): string {
  return `${BASE_URL}/manga/${contentId}`;
}

export function chapterUrl(chapterId: string): string {
  return `${BASE_URL}/read/${chapterId}`;
}
