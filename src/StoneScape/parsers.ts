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
  type SectionStyle,
  type Tag,
} from "@mana-app/types";

import {
  panelMode,
  clean,
  compactCount,
  relativeTime,
  decodeEntities,
  resolveUrl,
  summaryFromHtml,
  titleCase,
  chapterDocument,
  escapeHtml,
} from "../common/index.ts";
import { readable, toHighlight as drawTile } from "../common/series.ts";
import {
  BASE_URL,
  CONTENT_RATING_GENRES,
  type ChapterPagesResponse,
  type NovelChapterResponse,
  type Series,
  type SeriesChapterDetails,
} from "./model.ts";

/** Covers, banners and pages all arrive as site-relative paths. */
export function absoluteUrl(target: string | null | undefined): string {
  const value = (target ?? "").trim();
  return value ? resolveUrl(value, BASE_URL) : "";
}

export function seriesUrl(slug: string): string {
  return `${BASE_URL}/series/${slug}`;
}

/**
 * A tile's cover is the series' own cover, on every row including the hero.
 *
 * The banner is a wide crop the site uses at the top of a page. Substituting it anywhere
 * would show a different picture for the same series depending on where the reader met
 * it, so it is never used. The site serves the path relative to its root.
 */
function coverUrl(series: Series): string {
  return absoluteUrl(series.coverUrl);
}

export function parseStatus(status: string | null | undefined): PublicationStatus | undefined {
  switch ((status ?? "").toLowerCase()) {
    case "ongoing":
      return PublicationStatus.ONGOING;
    case "completed":
      return PublicationStatus.COMPLETED;
    case "hiatus":
      return PublicationStatus.HIATUS;
    case "dropped":
    case "cancelled":
      return PublicationStatus.CANCELLED;
    default:
      return undefined;
  }
}

/** The site states no rating of its own, so its genres are what a rating is read from. */
export function parseRating(genres: readonly string[] | null | undefined): ContentRating {
  const lower = (genres ?? []).map((genre) => genre.trim().toLowerCase());
  const matches = (rating: string): boolean =>
    CONTENT_RATING_GENRES[rating]?.some((genre) => lower.includes(genre)) === true;

  if (matches("explicit")) return ContentRating.EXPLICIT;
  if (matches("mature")) return ContentRating.MATURE;
  return ContentRating.SAFE;
}

export const isNovel = (series: Series): boolean =>
  (series.contentType ?? "").toLowerCase() === "novel";

/** The catalogue is Korean unless a series says otherwise. */
function parseContentType(series: Series): ContentType {
  // A novel opens in the book reader, whatever country it comes from.
  if (isNovel(series)) return ContentType.NOVEL;
  switch ((series.countryOfOrigin ?? "").toUpperCase()) {
    case "JP":
      return ContentType.MANGA;
    case "CN":
      return ContentType.MANHUA;
    default:
      return ContentType.MANHWA;
  }
}

function parseTimestamp(value: string | null | undefined): Date | undefined {
  if (!value) return undefined;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? undefined : date;
}

/** `"12.00"` reads better as `12`, and `"12.50"` as `12.5`. */
export function formatChapterNumber(value: string | null | undefined): string {
  const raw = (value ?? "").trim();
  const number = Number.parseFloat(raw);
  return Number.isFinite(number) ? String(number) : raw;
}

function viewCount(series: Series): number | undefined {
  if (series.totalViews == null) return undefined;
  const value = Number.parseInt(String(series.totalViews), 10);
  return Number.isFinite(value) ? value : undefined;
}

/** The site marks its rating with a filled star, so the tiles do too. */
function formatScore(rating: number | null | undefined): string {
  if (rating == null || !Number.isFinite(rating) || rating <= 0) return "";
  return `★ ${rating.toFixed(1)}`;
}

function genreTitle(genre: string): string {
  return clean(genre)
    .replace(/[-_]/g, " ")
    .replace(/\b\w/g, (character) => character.toUpperCase());
}

/** The site files its comics by country; its own word for the format follows from that. */
function formatKind(series: Series): string {
  if (isNovel(series)) return "Novel";
  switch ((series.countryOfOrigin ?? "").toUpperCase()) {
    case "JP":
      return "Manga";
    case "CN":
      return "Manhua";
    default:
      return "Manhwa";
  }
}

function formatStatus(series: Series): string {
  return titleCase(series.publicationStatus);
}

/**
 * Every listing endpoint returns the rating, genres, views and last chapter alongside the
 * cover, so a tile is filled without a second request per row.
 */
export function toHighlight(series: Series, style: SectionStyle, showLocked: boolean): Highlight {
  const newest = series.latestChapter ? [series.latestChapter] : [];
  const count = series.chapterCount ?? 0;
  const card = {
    id: series.slug,
    title: decodeEntities(clean(series.title)),
    cover: coverUrl(series),
    type: formatKind(series),
    status: formatStatus(series),
    score: formatScore(series.averageRating),
    views: compactCount(viewCount(series)),
    genres: (series.genres ?? []).map(genreTitle),
    count: count > 0 ? `${count} ${count === 1 ? "Chapter" : "Chapters"}` : "",
    chapters: (series.recentChapters?.length ? series.recentChapters : newest).map((chapter) => ({
      label: `Chapter ${formatChapterNumber(chapter.chapterNumber)}`,
      age: relativeTime(parseTimestamp(chapter.createdAt ?? series.lastChapterUploadedAt)),
      locked: chapter.locked === true,
    })),
    contentRating: parseRating(series.genres),
  };
  return drawTile(showLocked ? card : readable(card), style, seriesUrl(series.slug));
}

function creator(value: string | null | undefined): string | undefined {
  const cleaned = decodeEntities(clean(value ?? ""));
  if (!cleaned || cleaned === "-" || /^(?:n\/a|unknown|tba)$/i.test(cleaned)) return undefined;
  return cleaned;
}

export function parseContent(series: Series): Content {
  const genres = series.genres ?? [];
  const tags: Tag[] = genres
    .map((genre) => clean(genre))
    .filter(Boolean)
    // The id stays the site's own slug, which is what the genre filter matches on.
    .map((genre) => ({ id: genre.toLowerCase(), title: genreTitle(genre) }));

  const status = parseStatus(series.publicationStatus);
  const title = decodeEntities(clean(series.title));
  const original = decodeEntities(clean(series.originalTitle ?? ""));
  const creators = [creator(series.author), creator(series.artist)].filter(
    (name): name is string => name !== undefined,
  );

  // The stat line the site prints under the title, in its own order.
  const info: Pair[] = [];
  const score = formatScore(series.averageRating);
  if (score) info.push({ key: "Rating", value: score });
  if (series.ratingCount != null) info.push({ key: "Ratings", value: String(series.ratingCount) });
  if (series.chapterCount != null) {
    info.push({ key: "Chapters", value: String(series.chapterCount) });
  }
  if (series.bookmarkCount != null) {
    info.push({ key: "Bookmarks", value: String(series.bookmarkCount) });
  }
  const views = compactCount(viewCount(series));
  if (views) info.push({ key: "Views", value: `⏯︎ ${views}` });

  const panel = panelMode({
    type: parseContentType(series),
    tags: tags.map((tag) => tag.title),
  });

  return {
    title,
    cover: coverUrl(series),
    summary: summaryFromHtml(series.description ?? ""),
    additionalTitles: original && original.toLowerCase() !== title.toLowerCase() ? [original] : [],
    tags,
    ...(status === undefined ? {} : { status }),
    contentType: parseContentType(series),
    ...(panel === undefined ? {} : { recommendedPanelMode: panel }),
    contentRating: parseRating(genres),
    ...(creators.length > 0 ? { creators: [...new Set(creators)] } : {}),
    ...(info.length > 0 ? { info } : {}),
    webUrl: seriesUrl(series.slug),
  };
}

/**
 * A paid chapter unlocks on the website, and the API says so per chapter rather than for
 * the series. `isFreeNow` is the site's own timed release, so a priced chapter that has
 * come round is readable like any other.
 */
export function chapterIsLocked(chapter: SeriesChapterDetails): boolean {
  return (chapter.price ?? 0) > 0 && chapter.isFreeNow !== true && chapter.isPurchased !== true;
}

export function parseChapters(
  chapters: readonly SeriesChapterDetails[],
  showLocked: boolean,
): Chapter[] {
  const parsed = chapters
    .filter((chapter) => showLocked || !chapterIsLocked(chapter))
    .map((chapter) => {
      const value = Number.parseFloat(chapter.chapterNumber);
      // Whether the site gave a number at all, which is not the same as whether that
      // number is zero: a prologue is numbered 0 and belongs ahead of chapter 1.
      const numbered = Number.isFinite(value);
      const locked = chapterIsLocked(chapter);
      const name = decodeEntities(clean(chapter.title ?? ""));
      const label = `Chapter ${formatChapterNumber(chapter.chapterNumber)}`;

      return {
        chapterId: chapter.chapterId,
        number: numbered ? value : 0,
        index: 0,
        // The app prints this verbatim and never joins the number onto it, so the label
        // is built here. A locked row says so rather than failing when it is opened.
        title: `${name && name !== label ? `${label} - ${name}` : label}${locked ? " (Locked)" : ""}`,
        date: parseTimestamp(chapter.releaseDate ?? chapter.createdAt) ?? new Date(0),
        language: DefinedLanguages.ENGLISH,
        webUrl: undefined,
        numbered,
      };
    });

  // A chapter the site left unnumbered — a side story, an extra — would otherwise sit at 0
  // and become what the app opens first, so those are numbered above the main run in listed
  // order. A chapter the site numbered 0 is chapter zero and is left exactly where it is.
  const highest = parsed.reduce((max, chapter) => Math.max(max, chapter.number), 0);
  const extras = parsed.filter((chapter) => !chapter.numbered);
  extras.forEach((chapter, position) => {
    chapter.number = highest + (extras.length - position);
  });

  // index 0 must be the earliest chapter, or the app resumes partway through.
  return parsed
    .sort((left, right) => left.number - right.number)
    .map(({ numbered: _numbered, ...chapter }, index) => ({ ...chapter, index }))
    .reverse();
}

export function parsePages(response: ChapterPagesResponse): string[] {
  const pages = response.pages?.length ? response.pages : (response.images ?? []);

  return [...pages]
    .sort(
      (left, right) =>
        (left.pageNumber ?? Number.MAX_SAFE_INTEGER) -
        (right.pageNumber ?? Number.MAX_SAFE_INTEGER),
    )
    .map((page) => absoluteUrl(page.url))
    .filter(Boolean);
}

/** A pasted series link is treated as a search for that series. */
export function slugFromUrl(value: string): string | undefined {
  return /^https?:\/\/(?:www\.)?stonescape\.xyz\/series\/([^/?#]+)/i.exec(value.trim())?.[1];
}

/**
 * A novel chapter as one HTML document for the book reader: its heading, the author's notes
 * either side of the text, and any illustrations after it, with the site's relative image
 * paths made absolute so the reader can load them.
 */
export function novelChapterHtml(response: NovelChapterResponse, fallbackTitle: string): string {
  const number = Number.parseFloat(response.chapterNumber ?? "");
  const label = Number.isFinite(number) ? `Chapter ${number}` : fallbackTitle;
  const name = decodeEntities(clean(response.title ?? ""));
  const heading = name ? `${label}: ${name}` : label;
  const illustrations = [...(response.illustrations ?? [])]
    .sort((left, right) => left.pageNumber - right.pageNumber)
    .map((image) => `<p><img src="${escapeHtml(absoluteUrl(image.imageUrl))}" alt=""/></p>`)
    .join("");
  const body = [
    `<h1>${escapeHtml(heading)}</h1>`,
    response.noteBeforeHtml ?? "",
    response.contentHtml ?? "",
    response.noteAfterHtml ?? "",
    illustrations,
  ]
    .join("")
    .replace(/(\s(?:src|href)=["'])\/(?!\/)/g, `$1${BASE_URL}/`);
  return chapterDocument(heading, body);
}
