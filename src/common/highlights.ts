/* SPDX-License-Identifier: GPL-3.0-or-later */

import { SourceContextOrigin, type Badge, type SourceContext } from "@mana-app/types";

/**
 * The frosted pill the app draws over a tile's cover, on both plain and hero highlights.
 *
 * It is one short string and the app owns everything about how it looks, so the text is
 * the whole of a source's say in it. That makes it the right home for the single number a
 * site grades a title by — a rating reads better over the artwork than crowding the line
 * under the title, and once it is here it must not also be written there.
 *
 * Empty or whitespace-only text is dropped rather than drawn as an empty pill.
 */
export function toBadge(text: string | undefined | null): Badge | undefined {
  const value = (text ?? "").trim();
  return value ? { text: value } : undefined;
}

/**
 * The house marks, so every source spells them the same.
 *
 * These are the text-presentation forms on purpose: a pill and a `Pair` both take plain
 * text, and the bare codepoints would draw in colour beside the filled marks around them.
 * `⏯︎` and `🗨︎` carry U+FE0E for exactly that reason.
 */
export const Mark = {
  Rating: "★",
  Views: "⏯︎",
  /** The same heart serves a like and a follow; a site only ever counts one of them. */
  Likes: "♥",
  Comments: "🗨︎",
  Type: "♤",
  Status: "◌",
  Locked: "🔒",
  /** The pill's own status mark, which the outline ring is too faint to be at that size. */
  StatusPill: "🔗",
} as const;

/** A word of this many letters or fewer, written in capitals, is read as an initialism. */
const INITIALISM_LENGTH = 3;

/**
 * A site's own word for a type or a status, however that site happened to shout it.
 *
 * Sites spell these every way there is — `ONGOING`, `manhwa`, `ON_HIATUS`, `Hiatus` — and a
 * tile carrying one site's shouting beside another's whisper reads as a mistake. Each word
 * is retyped in title case, and the underscores a database column uses between them are read
 * as the spaces they stand for.
 *
 * Two things are left exactly as the site wrote them: a word it capitalised itself, which is
 * a choice rather than a column, and a short all-capitals word, which is an initialism —
 * MangaUpdates files its western comics under `OEL`, and "Oel" is not a word.
 */
export function titleCase(value: string | undefined | null): string {
  const text = (value ?? "").replace(/_/g, " ").trim();
  if (!text) return "";

  // Judged over the whole phrase, not word by word: "ON HIATUS" is a shouted status and
  // wants retyping, while the "ON" inside it read alone would look like an initialism.
  const shouted = text === text.toUpperCase() && text !== text.toLowerCase();
  const whispered = text === text.toLowerCase() && text !== text.toUpperCase();
  if (!shouted && !whispered) return text;
  if (shouted && !/[\s\-/]/.test(text) && text.length <= INITIALISM_LENGTH) return text;

  return text.replace(/[^\s\-/]+/g, (word) => {
    const lower = word.toLowerCase();
    return lower.charAt(0).toUpperCase() + lower.slice(1);
  });
}

/**
 * How a pill words what a title is, which is not how an info row words it.
 *
 * A `Pair` sits in a column with a key beside it, and takes the outline spade to tell the
 * rows apart. The pill wants the word on its own: a type is already a noun the reader knows
 * on sight, so a mark in front of it only crowds the artwork it sits over.
 */
export function typePill(kind: string | undefined | null): string {
  return titleCase(kind);
}

/**
 * How a pill words where a title has got to.
 *
 * The ring a `Pair` uses is a thin outline that all but disappears at pill size over
 * artwork, so the pill takes a filled mark instead, as it does for a type.
 */
export function statusPill(state: string | undefined | null): string {
  const value = titleCase(state);
  return value ? `${Mark.StatusPill} ${value}` : "";
}

/**
 * A count, short enough to sit in a pill beside everything else.
 *
 * A count of none is nothing a site has said about a title, so it reads as absent rather
 * than as a zero — otherwise a tile nobody has followed yet takes a pill saying so, and the
 * rating or the type that should have had it never gets a look in.
 */
export function compactCount(value: number | null | undefined): string {
  if (value == null || !Number.isFinite(value) || value <= 0) return "";
  if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(1)}M`;
  if (value >= 1_000) return `${(value / 1_000).toFixed(1)}K`;
  return String(value);
}

/**
 * The first of these the site actually filled in, or `""` when it filled in none.
 *
 * A pill wants the best thing a site says about a title, and not every title has the best
 * one — so pass the candidates in the house order and let it fall through:
 *
 * 1. what the site grades it — a rating, else what it has been read, else the likes,
 *    follows or comments it counts;
 * 2. what the title *is* — its type;
 * 3. where the title has got to — its status;
 * 4. nothing, which is a bare cover rather than an empty pill.
 *
 * Compare the answer against the candidates to see which one was taken — whatever the pill
 * carries comes out of that card's **subtitle**, or the tile says the same thing twice on
 * two lines a thumb's width apart.
 *
 * Its **info rows** are not touched. A `Pair` list is the reader's read of a title — rating,
 * genres, status, latest chapter, in that order every time — and a row silently missing
 * because a pill happened to take it leaves a hole where the eye expects a number. The rows
 * are far enough from the pill, and labelled, that the repetition reads as confirmation
 * rather than clutter.
 */
export function firstFilled(...candidates: (string | undefined | null)[]): string {
  for (const candidate of candidates) {
    const value = (candidate ?? "").trim();
    if (value) return value;
  }
  return "";
}

/** A third fact is cut off at the edge of a tile. */
const SUBTITLE_FACTS = 2;

/**
 * The line under a title: the chapter first wherever the site gives one, then the one other
 * thing worth saying. Pass them in that order. Blanks are skipped, so a title without a
 * chapter moves up to the next fact, and whatever the pill took is passed as a blank.
 */
export function subtitleOf(...facts: (string | undefined | null)[]): string {
  return facts
    .map((fact) => (fact ?? "").trim())
    .filter(Boolean)
    .slice(0, SUBTITLE_FACTS)
    .join(" • ");
}

/**
 * Whether this request came from the app moving a title between sources.
 *
 * A migration walks a whole library through `getContent`, and wants only enough metadata
 * to match a title — so anything a source fetches on top of the details themselves is
 * bought once per title and thrown away. `MIGRATION` is the only origin defined, and the
 * host does not always send one, so an absent context means an ordinary read.
 */
export function isMigration(context: SourceContext | undefined): boolean {
  return context?.origin === SourceContextOrigin.MIGRATION;
}

/**
 * Drops anything the site gave no cover for.
 *
 * A tile is a cover with a name under it. One with nothing to draw is a grey rectangle the
 * reader cannot tell from a failed load, and every row here is a strip of covers — so a
 * title the site has not illustrated yet is left out rather than shown as a hole.
 */
export function withCovers<T extends { cover?: string }>(items: readonly T[]): T[] {
  return items.filter((item) => Boolean(item.cover?.trim()));
}
