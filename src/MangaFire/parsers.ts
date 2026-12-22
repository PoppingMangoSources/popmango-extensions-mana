/* SPDX-License-Identifier: GPL-3.0-or-later */

import {
  ContentRating,
  ContentType,
  DefinedLanguages,
  PublicationStatus,
  type Chapter,
  type Content,
  type Highlight,
  type Pair,
  type Provider,
  type Tag,
} from "@mana-app/types";

import {
  Mark,
  panelMode,
  clean,
  decodeEntities,
  firstFilled,
  relativeTime,
  summaryFromHtml,
  toBadge,
  titleCase,
  typePill,
} from "../common/index.ts";
import {
  BASE_URL,
  type ChapterItem,
  type Entity,
  type PagesResponse,
  type SubtitleStyle,
  type TitleDetails,
  type TitleItem,
  type VolumeItem,
  VOLUME_PREFIX,
} from "./model.ts";

export function titleUrl(hid: string): string {
  return `${BASE_URL}/title/${hid}`;
}

/**
 * A title is addressed by its hid alone, and every link the site writes puts that first:
 * `/title/dkw-one-piece`, and a chapter link continues `/title/pm666-…/7511141-chapter-34-en`.
 * Splitting on the first `-` or `/` recovers it from any of them.
 */
export function hidFromId(value: string): string {
  return value.trim().split(/[-/]/)[0] ?? value.trim();
}

export function hidFromUrl(value: string): string | undefined {
  const path = /^https?:\/\/(?:www\.)?mangafire\.to\/title\/([^?#]+)/i.exec(value.trim())?.[1];
  if (!path) return undefined;
  const hid = hidFromId(path);
  return hid || undefined;
}

/** The poster comes in three sizes; a tile wants the largest the site actually has. */
function coverUrl(item: TitleItem): string {
  const poster = item.poster;
  return clean(poster?.large ?? poster?.medium ?? poster?.small ?? "");
}

export function parseStatus(status: string | null | undefined): PublicationStatus | undefined {
  switch ((status ?? "").toLowerCase()) {
    case "releasing":
      return PublicationStatus.ONGOING;
    case "finished":
      return PublicationStatus.COMPLETED;
    case "on_hiatus":
      return PublicationStatus.HIATUS;
    case "discontinued":
      return PublicationStatus.CANCELLED;
    default:
      return undefined;
  }
}

/** The site's own word for the state, behind the house symbol. */
function statusLabel(status: string | null | undefined): string {
  switch ((status ?? "").toLowerCase()) {
    case "releasing":
      return "Releasing";
    case "finished":
      return "Finished";
    case "on_hiatus":
      return "On Hiatus";
    case "discontinued":
      return "Discontinued";
    case "not_yet_released":
      return "Not Yet Released";
    default:
      return "";
  }
}

function parseContentType(type: string | null | undefined): ContentType {
  switch ((type ?? "").toLowerCase()) {
    case "manhwa":
      return ContentType.MANHWA;
    case "manhua":
      return ContentType.MANHUA;
    default:
      return ContentType.MANGA;
  }
}

/** The site's own word for the format, which is what a tile writes under the title. */
function kindLabel(type: string | null | undefined): string {
  return titleCase(clean(type ?? ""));
}

/** The site grades every title itself, on a scale of its own. */
function parseRating(grade: string | null | undefined): ContentRating | undefined {
  switch (grade) {
    case "safe":
      return ContentRating.SAFE;
    case "suggestive":
      return ContentRating.SUGGESTIVE;
    case "erotica":
      return ContentRating.MATURE;
    case "pornographic":
      return ContentRating.EXPLICIT;
    default:
      return undefined;
  }
}

/** `12` reads better than `12.0`, and `12.5` has to survive. */
export function formatChapterNumber(value: number | null | undefined): string {
  if (value == null || !Number.isFinite(value)) return "";
  return String(Number(value));
}

function parseTimestamp(seconds: number | null | undefined): Date | undefined {
  return seconds ? new Date(seconds * 1000) : undefined;
}

function formatScore(rating: number | null | undefined): string {
  if (rating == null || !Number.isFinite(rating) || rating <= 0) return "";
  return `${Mark.Rating} ${rating.toFixed(1)}`;
}

/**
 * What a tile puts under its title.
 *
 * This line carries no symbols. A glyph belongs on a labelled info row, where the key says
 * what it stands for; on the line under a title it is a mark with nothing to read it
 * against. Only `buildInfoRows` and the title page use them.
 */
function buildSubtitle(item: TitleItem, style: SubtitleStyle, taken: string): string {
  const chapter = formatChapterNumber(item.latest_chapter);
  const chapterLabel = chapter ? `Chapter ${chapter}` : "";
  const kind = kindLabel(item.type);
  const updated = parseTimestamp(item.chapter_updated_at);

  if (style === "updated") {
    return [chapterLabel, updated ? relativeTime(updated) : ""].filter(Boolean).join(" • ");
  }
  // The pill above may already be saying what the title is, in which case this line does not
  // repeat it.
  return [chapterLabel, taken === kind ? "" : kind].filter(Boolean).join(" | ");
}

/**
 * The key/value rows a vertical list draws beneath a title, which is the only style that
 * renders them — so they are built for that row alone rather than on every tile.
 */
function buildInfoRows(item: TitleItem): Pair[] {
  const rows: Pair[] = [];

  const score = formatScore(item.rated_avg);
  if (score) rows.push({ key: "Rating", value: score });

  const kind = kindLabel(item.type);
  if (kind) rows.push({ key: "Type", value: `${Mark.Type} ${kind}` });

  const state = statusLabel(item.status);
  if (state) rows.push({ key: "Status", value: `${Mark.Status} ${state}` });

  const chapter = formatChapterNumber(item.latest_chapter);
  if (chapter) rows.push({ key: "Latest", value: `Chapter ${chapter}` });

  const updated = parseTimestamp(item.chapter_updated_at);
  if (updated) rows.push({ key: "Updated", value: relativeTime(updated) });

  return rows;
}

export function parseHighlight(item: TitleItem, style: SubtitleStyle): Highlight {
  const kind = kindLabel(item.type);
  const badge = toBadge(firstFilled(formatScore(item.rated_avg), typePill(kind)));

  const subtitle = buildSubtitle(item, style, badge?.text ?? "");
  const info = style === "updated" ? buildInfoRows(item) : [];
  const contentRating = parseRating(item.content_rating);

  return {
    id: item.id,
    title: decodeEntities(clean(item.title)),
    cover: coverUrl(item),
    ...(subtitle ? { subtitle } : {}),
    ...(badge === undefined ? {} : { badge }),
    ...(info.length === 0 ? {} : { info }),
    ...(contentRating === undefined ? {} : { contentRating }),
    webUrl: titleUrl(item.id),
  };
}

export function parseHighlights(
  items: readonly TitleItem[] | null | undefined,
  style: SubtitleStyle,
): Highlight[] {
  // A row without a cover draws a blank tile, which reads as a broken source.
  return (items ?? [])
    .filter((item) => item.id && item.title)
    .map((item) => parseHighlight(item, style));
}

function entityTitles(entities: readonly Entity[] | null | undefined): string[] {
  return (entities ?? []).map((entity) => decodeEntities(clean(entity.name ?? ""))).filter(Boolean);
}

export function parseContent(details: TitleDetails): Content {
  const tags: Tag[] = [
    ...(details.genres ?? []),
    ...(details.themes ?? []),
    ...(details.demographics ?? []),
  ]
    .filter((entity) => entity.name)
    // The id stays the site's own numeric tag id, which is what the genre filter matches on.
    .map((entity) => ({
      id: String(entity.id ?? clean(entity.name ?? "")),
      title: decodeEntities(clean(entity.name ?? "")),
    }));

  const title = decodeEntities(clean(details.title));
  const status = parseStatus(details.status);
  const contentRating = parseRating(details.content_rating);
  const creators = [...entityTitles(details.authors), ...entityTitles(details.artists)];

  // The stat line the site prints under the title, in its own order.
  const info: Pair[] = [];
  const score = formatScore(details.rated_avg);
  if (score) info.push({ key: "Rating", value: score });
  const kind = kindLabel(details.type);
  if (kind) info.push({ key: "Type", value: `${Mark.Type} ${kind}` });
  const state = statusLabel(details.status);
  if (state) info.push({ key: "Status", value: `${Mark.Status} ${state}` });

  const alternates = (details.alt_titles ?? [])
    .map((name) => decodeEntities(clean(name)))
    .filter((name) => name && name.toLowerCase() !== title.toLowerCase());

  const panel = panelMode({
    type: parseContentType(details.type),
    tags: tags.map((tag) => tag.title),
  });

  return {
    title,
    cover: coverUrl(details),
    summary: summaryFromHtml(details.synopsis_html ?? ""),
    additionalTitles: [...new Set(alternates)],
    tags,
    ...(status === undefined ? {} : { status }),
    contentType: parseContentType(details.type),
    ...(panel === undefined ? {} : { recommendedPanelMode: panel }),
    ...(contentRating === undefined ? {} : { contentRating }),
    ...(creators.length > 0 ? { creators: [...new Set(creators)] } : {}),
    ...(info.length > 0 ? { info } : {}),
    webUrl: titleUrl(details.id),
  };
}

const LANGUAGES: Record<string, DefinedLanguages> = {
  en: DefinedLanguages.ENGLISH,
  es: DefinedLanguages.SPANISH,
  "es-la": DefinedLanguages.SPANISH,
  fr: DefinedLanguages.FRENCH,
  ja: DefinedLanguages.JAPANESE,
  pt: DefinedLanguages.PORTUGUESE,
  "pt-br": DefinedLanguages.PORTUGUESE,
};

export function definedLanguage(code: string): DefinedLanguages {
  return LANGUAGES[code.toLowerCase()] ?? DefinedLanguages.UNIVERSAL;
}

/** A name the site already wrote a number into is used as it stands. */
const NUMBERED = /(?:\bch(?:\.|apter)?|\bep(?:\.|isode)?)\s*\d/i;

/**
 * Who put the chapter up: the site's own word for the release, official or otherwise.
 *
 * The tick marks an official upload, the way the Kagane source here does. It earns its
 * place on a list that shows several uploads of the same chapter side by side — which is
 * the default — where the publisher's own release is the one most readers want.
 */
function parseProvider(type: string | null | undefined): Provider | undefined {
  const raw = clean(type ?? "");
  if (!raw) return undefined;

  const id = raw.toLowerCase();
  const name = raw.charAt(0).toUpperCase() + raw.slice(1).toLowerCase();
  return { id, name: id === "official" ? `${name} ✓` : name };
}

export type ChapterOptions = {
  /** Collapse the several uploads the site lists for one chapter down to a single row. */
  merge: boolean;
  /** Which upload survives that merge. Meaningless when nothing is being merged. */
  officialFirst: boolean;
};

export function parseChapters(
  items: readonly ChapterItem[] | null | undefined,
  language: string,
  options: ChapterOptions,
): Chapter[] {
  const parsed = (items ?? []).map((item) => {
    const value = Number(item.number);
    // Whether the site gave a number at all, which is not the same as whether that number
    // is zero. The site numbers a prologue 0, and chapter zero comes before chapter 1 —
    // treating it as unnumbered sorted it to the top of the list instead.
    const numbered = item.number != null && Number.isFinite(value);
    const label = numbered ? `Chapter ${formatChapterNumber(value)}` : "";
    const name = decodeEntities(clean(item.name ?? ""));
    const official = (item.type ?? "").toLowerCase() === "official";

    // The app prints this verbatim and never joins the number onto it, so the whole label
    // is built here. A name the site already wrote a number into is used as it stands.
    const title = name ? (label && !NUMBERED.test(name) ? `${label} - ${name}` : name) : label;

    const provider = parseProvider(item.type);

    return {
      chapterId: item.id,
      number: numbered ? value : 0,
      index: 0,
      ...(title ? { title } : {}),
      date: parseTimestamp(item.created_at) ?? new Date(0),
      language: definedLanguage(language),
      webUrl: undefined,
      ...(provider ? { provider } : {}),
      numbered,
      official,
    };
  });

  // The site lists several uploads of one chapter, and by default every one of them is
  // shown — a reader who wants a particular group's release can only pick it if it is
  // there. Merging is what collapses them, and only then does a preference decide which
  // upload survives: sorting that flag to the front puts it first in the pass below.
  const preferred =
    options.merge && options.officialFirst
      ? [...parsed].sort((left, right) => Number(right.official) - Number(left.official))
      : parsed;

  // Only a numbered chapter can be a duplicate of another. Every extra shares the number 0
  // without being the same chapter, so deduplicating those would keep just one of them.
  const seen = new Set<number>();
  const unique = !options.merge
    ? preferred
    : preferred.filter((chapter) => {
        if (!chapter.numbered) return true;
        if (seen.has(chapter.number)) return false;
        seen.add(chapter.number);
        return true;
      });

  // A chapter the site left unnumbered would otherwise sort ahead of chapter 1 and become
  // what the app opens first, so the extras are numbered above the main run in listed order.
  const highest = unique.reduce((max, chapter) => Math.max(max, chapter.number), 0);
  const extras = unique.filter((chapter) => !chapter.numbered);
  extras.forEach((chapter, position) => {
    chapter.number = highest + (extras.length - position);
  });

  // index 0 must be the earliest chapter, or the app resumes partway through.
  return unique
    .sort((left, right) => left.number - right.number)
    .map(({ official: _official, numbered: _numbered, ...chapter }, index) => ({
      ...chapter,
      index,
    }))
    .reverse();
}

/**
 * A volume read as one entry, for a reader who would rather have the bound release than
 * the chapters it collects. Its pages come from an endpoint of its own, so the id is
 * marked here and `chapterIsVolume` reads that mark back when the entry is opened.
 */
export function parseVolumes(
  items: readonly VolumeItem[] | null | undefined,
  language: string,
): Chapter[] {
  const parsed = (items ?? []).map((item) => {
    const value = Number(item.number);
    const number = Number.isFinite(value) && value > 0 ? value : 0;
    const name = decodeEntities(clean(item.name ?? ""));
    const label = `Vol. ${number || "?"}`;

    return {
      chapterId: `${VOLUME_PREFIX}:${item.id}`,
      number,
      index: 0,
      title: name ? `${label} - ${name}` : label,
      // The site publishes no date for a volume, and an invalid one renders broken.
      date: new Date(0),
      language: definedLanguage(language),
      webUrl: undefined,
    };
  });

  // index 0 must be the earliest volume, or the app resumes partway through.
  return parsed
    .sort((left, right) => left.number - right.number)
    .map((volume, index) => ({ ...volume, index }))
    .reverse();
}

export function chapterIsVolume(chapterId: string): boolean {
  return chapterId.startsWith(`${VOLUME_PREFIX}:`);
}

export function volumeIdOf(chapterId: string): string {
  return chapterId.slice(VOLUME_PREFIX.length + 1);
}

export function parsePages(response: PagesResponse): string[] {
  return (response.data?.pages?.items ?? []).map((page) => clean(page.url ?? "")).filter(Boolean);
}
