/* SPDX-License-Identifier: GPL-3.0-or-later */

import {
  SourceContextOrigin,
  type Badge,
  type Highlight,
  type SourceContext,
} from "@mana-app/types";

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
 * How a pill words where a title has got to.
 *
 * The ring a `Pair` uses is a thin outline that all but disappears at pill size over
 * artwork, so the pill takes a filled mark instead. A type goes without one: it is already a
 * noun the reader knows on sight.
 */
function statusPill(state: string | undefined | null): string {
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
 * A chapter's label as a tile writes it: `Ch. 12`, whatever the site calls it in English.
 * A French site's `Chapitre` and an `Episode` are other words, and stay as they are.
 */
export function shortChapter(label: string | undefined | null): string {
  return (label ?? "").trim().replace(/^((?:🔒\s*)?)ch(?:apter|ap)?\.?\s*(?=\d)/i, "$1Ch. ");
}

/** What a site can say of a title in a word or two. A count is as the site or `compactCount` has it. */
export type TileFacts = {
  /** The newest chapter's label. */
  chapter?: string;
  /** How many chapters there are, such as `173 Chapters`. Said only where no newest one is named. */
  chapters?: string;
  rating?: string;
  views?: string;
  likes?: string;
  follows?: string;
  reads?: string;
  comments?: string;
  type?: string;
  status?: string;
  genres?: readonly string[];
  /** Something else the site says, such as the author. A pill never takes it. */
  note?: string;
  /** How long ago it was updated. */
  updated?: string;
};

export type TileFact = keyof TileFacts;

const COUNTS = ["rating", "views", "likes", "follows", "reads", "comments"] as const;

/**
 * What a pill takes, best first: the first of these a site gives. The newest chapter is not one
 * of them, as it is always the first thing in the line under the title.
 */
export const PILL_ORDER: readonly TileFact[] = [
  ...COUNTS,
  "type",
  "status",
  "chapters",
  "genres",
  "updated",
];

/** What the line under a title takes, best first: the first two a site gives that the pill left. */
export const SUBTITLE_ORDER: readonly TileFact[] = [
  "chapter",
  "chapters",
  ...COUNTS,
  "type",
  "status",
  "genres",
  "note",
  "updated",
];

const MARKS: Partial<Record<TileFact, string>> = {
  rating: Mark.Rating,
  views: Mark.Views,
  likes: Mark.Likes,
  follows: Mark.Likes,
  reads: Mark.Views,
  comments: Mark.Comments,
};

/** A third fact is cut off at the edge of a tile. */
const SUBTITLE_FACTS = 2;

/** Facts as one line, two at most, for a heading a row words for itself. Blanks are skipped. */
export function subtitleOf(...facts: (string | undefined | null)[]): string {
  return facts
    .map((fact) => shortChapter(fact))
    .filter(Boolean)
    .slice(0, SUBTITLE_FACTS)
    .join(" • ");
}

/**
 * The pill over a cover and the line under its title, in the house order. Every tile that has
 * a pill gets both from here, so that no source weighs a view against a status its own way, and
 * so that nothing is said twice: what the pill takes stays out of the line beneath it.
 *
 * `pill` is for a row that is about one thing, such as a title's place in a chart, and goes
 * over the order. `lead` puts a fact right after the chapter, for a row that asks for it.
 *
 * A detailed tile draws no pill. Its info rows say everything, the pill's pick included.
 */
export function tileText(
  facts: TileFacts,
  { pill, lead }: { pill?: string | undefined; lead?: TileFact | undefined } = {},
): Pick<Highlight, "badge" | "subtitle"> {
  const said = (fact: TileFact): string[] => {
    if (fact === "genres") return [...(facts.genres ?? [])];
    if (fact === "chapters" && facts.chapter) return [];
    const value = (facts[fact] ?? "").trim();
    if (!value) return [];
    if (fact === "chapter") return [shortChapter(value)];
    if (fact === "type" || fact === "status") return [titleCase(value)];
    const mark = MARKS[fact];
    return [mark && !value.startsWith(mark) ? `${mark} ${value}` : value];
  };
  const own = pill?.trim();
  const taken = own ? undefined : PILL_ORDER.find((fact) => said(fact).some(Boolean));
  const picked = taken && (taken === "status" ? statusPill(facts.status) : said(taken)[0]);
  const badge = toBadge(own || picked);
  const order: readonly TileFact[] = lead
    ? ["chapter", lead, ...SUBTITLE_ORDER.filter((fact) => fact !== "chapter" && fact !== lead)]
    : SUBTITLE_ORDER;
  const subtitle = subtitleOf(
    ...order.flatMap((fact) => {
      if (fact === taken) return said(fact).slice(1);
      return said(fact);
    }),
  );
  return { ...(subtitle ? { subtitle } : {}), ...(badge ? { badge } : {}) };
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
