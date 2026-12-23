/* SPDX-License-Identifier: GPL-3.0-or-later */

import { DefinedLanguages, SectionStyle, type Option, type SortOption } from "@mana-app/types";

import { slugify, type PageSectionSpec, type PreferenceValue } from "../common/index.ts";

export const BASE_URL = "https://onisaga.com";
/** Covers and pages anyone may see. The rest answer on the main host, to the age cookie. */
export const MEDIA_URL = "https://media.onisaga.com";

/** How long a title's answer is kept: its details and its chapters are asked for moments apart. */
export const TITLE_CACHE_MS = 30_000;

export const PAGE_SIZE = 42;
export const ROW_SIZE = 18;
/** What the site takes at most in one request. */
export const MAX_LANGUAGES = 10;
export const MAX_TERMS = 20;

export const titleUrl = (slug: string): string => `${BASE_URL}/title/${slug}`;
export const chapterUrl = (slug: string, releaseId: string): string =>
  `${BASE_URL}/read/${slug}/${releaseId}`;

/** The site's terms go by the slug of their name. */
const terms = (names: readonly string[]): Option[] =>
  names.map((title) => ({ id: slugify(title), title }));

/** Each choice adds to the one before it, as the site's own settings do. */
export const RATING_OPTIONS: Option[] = [
  { id: "safe", title: "All Ages" },
  { id: "suggestive", title: "Include Suggestive" },
  { id: "adult", title: "18+ (I'm 18 or Older)" },
];

export const TYPE_OPTIONS: Option[] = [
  { id: "manga", title: "Manga" },
  { id: "manhwa", title: "Manhwa" },
  { id: "manhua", title: "Manhua" },
  { id: "comic", title: "Comics" },
];

/** The site files these apart and lists them together under Comics. */
const COMIC_ORIGINS = ["comic", "oel", "other_asian", "other"];

/** Nothing while every type is chosen, so a title the site gave none still shows. */
export function originsOf(types: readonly string[]): string[] | undefined {
  if (TYPE_OPTIONS.every((option) => types.includes(option.id))) return undefined;
  return types.flatMap((type) => (type === "comic" ? COMIC_ORIGINS : [type]));
}

export const STATUS_OPTIONS: Option[] = [
  { id: "releasing", title: "Ongoing" },
  { id: "completed", title: "Finished" },
  { id: "hiatus", title: "Hiatus" },
  { id: "cancelled", title: "Cancelled" },
  { id: "announced", title: "Announced" },
];

export const FORMAT_OPTIONS: Option[] = [
  { id: "serial", title: "Serial" },
  { id: "oneshot", title: "One-shot" },
  { id: "anthology", title: "Anthology" },
  { id: "doujinshi", title: "Doujinshi" },
  { id: "artbook", title: "Art Book" },
];

export const DEMOGRAPHIC_OPTIONS: Option[] = [
  { id: "shounen", title: "Shounen" },
  { id: "shoujo", title: "Shoujo" },
  { id: "seinen", title: "Seinen" },
  { id: "josei", title: "Josei" },
  { id: "kodomo", title: "Kodomo" },
];

export const LANGUAGE_OPTIONS: Option[] = [
  { id: "en", title: "English" },
  { id: "ar", title: "Arabic" },
  { id: "bn", title: "Bengali" },
  { id: "pt-BR", title: "Brazilian Portuguese" },
  { id: "bg", title: "Bulgarian" },
  { id: "zh", title: "Chinese" },
  { id: "zh-Hant", title: "Chinese (Traditional)" },
  { id: "fr", title: "French" },
  { id: "de", title: "German" },
  { id: "hu", title: "Hungarian" },
  { id: "id", title: "Indonesian" },
  { id: "it", title: "Italian" },
  { id: "ja", title: "Japanese" },
  { id: "ko", title: "Korean" },
  { id: "es-419", title: "Latin American Spanish" },
  { id: "fa", title: "Persian" },
  { id: "pl", title: "Polish" },
  { id: "pt", title: "Portuguese" },
  { id: "ru", title: "Russian" },
  { id: "es", title: "Spanish" },
  { id: "th", title: "Thai" },
  { id: "tr", title: "Turkish" },
  { id: "uk", title: "Ukrainian" },
  { id: "vi", title: "Vietnamese" },
];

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
  "zh-Hant": "zh_Hant",
};

export const appLanguage = (code: string): string => APP_LANGUAGES[code] ?? code;

/** The app lists a source only to readers of a language it names. */
export const SUPPORTED_LANGUAGES = LANGUAGE_OPTIONS.map((option) => appLanguage(option.id));

export const GENRE_OPTIONS = terms([
  "Action",
  "Adventure",
  "Boys' Love",
  "Comedy",
  "Cooking",
  "Crime",
  "Drama",
  "Fantasy",
  "Gender Bender",
  "Girls' Love",
  "Harem",
  "Historical",
  "Horror",
  "Isekai",
  "Magical Girls",
  "Martial Arts",
  "Mecha",
  "Medical",
  "Music",
  "Mystery",
  "Philosophical",
  "Psychological",
  "Romance",
  "Science Fiction",
  "Slice of Life",
  "Sports",
  "Superhero",
  "Supernatural",
  "Thriller",
  "Tragedy",
  "Wuxia",
]);

/** The most used of the site's thousand themes. Any other is typed. */
export const THEME_OPTIONS = terms([
  "Acting",
  "Age Gap",
  "Animals",
  "Arranged Marriage",
  "Assassins",
  "Band",
  "Baseball",
  "Betrayal",
  "Body Horror",
  "Bullying",
  "Childhood Love",
  "Cohabitation",
  "Coming of Age",
  "Conspiracy",
  "Cultivation",
  "Cute Girls Doing Cute Things",
  "Dead Parents",
  "Delinquents",
  "Drawing",
  "Family Life",
  "Fashion",
  "First Love",
  "Found Family",
  "Gangs",
  "Guns",
  "Henshin",
  "Insecurity",
  "Iyashikei",
  "Jealousy",
  "Love Confession",
  "Magic",
  "Marriage",
  "Military",
  "Monster Girls",
  "Mythology",
  "Nobility",
  "Office Romance",
  "Office Workers",
  "Orphans",
  "Otaku Culture",
  "Parody",
  "Philosophy",
  "Police",
  "Politics",
  "Reincarnation",
  "Religion",
  "Reunion",
  "Revenge",
  "Royal Affairs",
  "Royalty",
  "School Life",
  "Shapeshifting",
  "Slapstick",
  "Special Ability",
  "Super Power",
  "Surreal Comedy",
  "Survival",
  "Swordplay",
  "Time Travel",
  "Trauma",
  "Unrequited Love",
  "Video Games",
  "War",
  "Yakuza",
  "Youkai",
]);

export const SortID = {
  Relevance: "relevance",
  Updated: "updated",
  New: "new",
  Published: "published",
  Title: "title",
} as const;

export const SORT_OPTIONS: SortOption[] = [
  { id: SortID.Relevance, title: "Best Match", isDefault: true },
  { id: SortID.Updated, title: "Latest Update" },
  { id: SortID.New, title: "New on Site" },
  { id: SortID.Published, title: "First Published" },
  { id: SortID.Title, title: "Title A to Z" },
];

export const FilterID = {
  Genres: "genres",
  Themes: "themes",
  MoreThemes: "more-themes",
  Tags: "tags",
  Types: "types",
  Statuses: "statuses",
  Formats: "formats",
  Demographics: "demographics",
  YearFrom: "year-from",
  YearTo: "year-to",
  Readable: "readable",
} as const;

export const PreferenceID = {
  Rating: "content-rating",
  Types: "types",
  HiddenGenres: "hidden-genres",
  Languages: "languages",
  Deduplicate: "deduplicate",
} as const;

/** What the reader's settings let the site show. */
export type Catalogue = {
  ratings: string[];
  types: string[];
  hiddenGenres: string[];
  languages: string[];
};

export type Terms = { include: string[]; exclude: string[] };

/** What browse is asked beyond the reader's settings. */
export type BrowseFilters = {
  q?: string | undefined;
  types?: string[];
  form?: string[];
  status?: string[];
  demographic?: string[];
  genres?: Terms;
  themes?: Terms;
  tags?: Terms;
  year?: { from?: number; to?: number } | undefined;
  readable?: boolean;
  sort: string;
};

/** A title as every listing gives it. */
export type Work = {
  slug: string;
  title?: string | null;
  coverUrl?: string | null;
  origin?: string | null;
  demographic?: string | null;
  publicationStatus?: string | null;
  contentRating?: string | null;
  startDate?: string | null;
  startPrecision?: string | null;
  /** When the title was added to the site. */
  publishedAt?: string | null;
  languages?: { language: string; readableUnits?: number | null }[] | null;
  latest?: Unit | null;
};

export type Unit = { label: string; language: string; at?: string | null };

export type BrowseAnswer = { items: Work[]; nextCursor?: string | null };

type Shelf<T> = { value?: T | null } | null;

export type HomeAnswer = {
  spotlight?: Shelf<{ card?: Work | null }[]>;
  trending?: Work[] | null;
  finished?: Shelf<Work[]>;
  latest?: Shelf<{ card?: Work | null; units?: Unit[] | null }[]>;
  newOnSite?: Shelf<Work[]>;
  newlyPublished?: Shelf<Work[]>;
};

/** One numbering of a title in one language. */
export type Scope = { streamId: string; language: string };

export type Release = {
  id: string;
  groupIds?: string[] | null;
  releaseKind?: string | null;
  readableAt?: string | null;
  publishedAt?: string | null;
  isReadable: boolean;
  title?: string | null;
};

export type ChapterUnit = {
  storyOrder: string;
  number?: string | null;
  label: string;
  title?: string | null;
  kind?: string | null;
  volume?: string | null;
  selection?: { selectedReleaseId?: string | null; candidates?: Release[] | null } | null;
};

export type TitleDetail = {
  origin?: string | null;
  form?: string | null;
  layout?: string | null;
  original_language?: string | null;
  demographic?: string | null;
  publication_status?: string | null;
  start_date?: string | null;
  start_precision?: string | null;
  end_date?: string | null;
  end_precision?: string | null;
  synopsis_md?: string | null;
  content_rating?: string | null;
  titles?: { title: string }[] | null;
  credits?: { name: string; role: string }[] | null;
  terms?: { group: string; slug: string; name: string; spoiler?: boolean }[] | null;
  organizations?: { name: string; role: string }[] | null;
  relations?: Work[] | null;
  descriptions?: { kind: string; body: string }[] | null;
  external_ids?: { namespace: string; value: string }[] | null;
};

export type TitleAnswer = {
  slug: string;
  title: string;
  coverUrl?: string | null;
  model: {
    detail: TitleDetail;
    options: {
      languages: (Scope & { readableUnits: number })[];
      groups: { id: string; name: string }[];
    };
    scope?: Scope | null;
    /** Only in the answer to the title's Related tab. */
    related?: { items?: Work[] | null } | null;
    list?: { rows: { items: ChapterUnit[]; nextCursor?: string | null } } | null;
  };
};

export type ReaderPage = { assetId: string; url: string };

/**
 * What a tile says beyond its name. Spotlight and simple tiles carry a pill and a subtitle,
 * the others info rows.
 */
export type TileStyle =
  | "spotlight"
  | "simple"
  | "finished"
  | "began"
  | "ranked"
  | "latest"
  | "added";

export type HomeSection = PageSectionSpec & {
  tile: TileStyle;
  /** The titles the home page's own answer has for the row. */
  shelf?: (home: HomeAnswer) => { work: Work | null | undefined; units?: Unit[] | null }[];
  /** The listing behind the row, where the site has one. */
  browse?: BrowseFilters;
};

const works = (items: readonly Work[] | null | undefined) =>
  (items ?? []).map((work) => ({ work }));

/** The site's own format links, in its words, each a row of its newest chapters. */
const formatRow = (id: string, title: string, subtitle: string): HomeSection => ({
  id,
  title,
  subtitle,
  style: SectionStyle.SimpleSingleRow,
  tile: "simple",
  browse: { types: [id], sort: SortID.Updated },
});

/** The site's rows under its own names, with its latest updates after the first three. */
export const HOME_SECTIONS: HomeSection[] = [
  {
    id: "spotlight",
    title: "Spotlight",
    style: SectionStyle.SimpleHeroPaged,
    viewMore: false,
    tile: "spotlight",
    shelf: (home) => (home.spotlight?.value ?? []).map(({ card }) => ({ work: card })),
  },
  {
    id: "trending",
    title: "Trending This Week",
    style: SectionStyle.DetailedDoubleRowPaged,
    viewMore: false,
    tile: "ranked",
    shelf: (home) => works(home.trending),
  },
  {
    id: "finished",
    title: "Finished Series",
    style: SectionStyle.SimpleDoubleRow,
    tile: "finished",
    shelf: (home) => works(home.finished?.value),
    browse: { status: ["completed"], sort: SortID.Updated },
  },
  {
    id: "latest",
    title: "Latest Updates",
    style: SectionStyle.DetailedVerticalListGrouped,
    tile: "latest",
    shelf: (home) =>
      (home.latest?.value ?? []).map(({ card, units }) => ({ work: card, units: units ?? [] })),
    browse: { sort: SortID.Updated },
  },
  {
    id: "new",
    title: "Start A New Series",
    subtitle: "Recently added to OniSaga",
    style: SectionStyle.DetailedTripleRowPaged,
    tile: "added",
    shelf: (home) => works(home.newOnSite?.value),
    browse: { sort: SortID.New },
  },
  {
    id: "published",
    title: "Newly Published",
    subtitle: "By original publication date",
    style: SectionStyle.SimpleSingleRow,
    tile: "began",
    shelf: (home) => works(home.newlyPublished?.value),
    browse: { sort: SortID.Published },
  },
  formatRow("manga", "Manga", "Comics from Japan"),
  formatRow("manhwa", "Manhwa", "Comics and webtoons from Korea"),
  formatRow("manhua", "Manhua", "Comics from China"),
  formatRow("comic", "Western And Original", "Comics from everywhere else"),
];

export const sectionPreferenceKey = (id: string): string => `section.${id}`;

export const PREFERENCE_DEFAULTS: Record<string, PreferenceValue> = {
  [PreferenceID.Rating]: "suggestive",
  [PreferenceID.Types]: TYPE_OPTIONS.map((option) => option.id),
  [PreferenceID.HiddenGenres]: [],
  [PreferenceID.Languages]: ["en"],
  [PreferenceID.Deduplicate]: false,
  ...Object.fromEntries(HOME_SECTIONS.map(({ id }) => [sectionPreferenceKey(id), true])),
};
