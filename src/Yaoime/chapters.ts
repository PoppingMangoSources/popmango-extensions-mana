/* SPDX-License-Identifier: GPL-3.0-or-later */

import type { Chapter } from "@mana-app/types";

import { clean, placeUnnumbered } from "../common/index.ts";
import {
  LANGUAGE_OPTIONS,
  appLanguage,
  chapterUrl,
  type ChapterGroup,
  type ChapterVariant,
} from "./model.ts";

/** The number a label names. A bare number can begin a name, as in `12 Days Later`. */
const LABEL_NUMBER =
  /^(?:vol(?:ume)?\.?\s*\d+(?:\.\d+)?\s*)?ch(?:apter)?\.?\s*(\d+(?:\.\d+)?)(?=\s*[:.-]|\s|$)/i;

export function labelNumber(label: string): number | undefined {
  const number = LABEL_NUMBER.exec(label)?.[1];
  return number === undefined ? undefined : Number(number);
}

export const chapterIdOf = ({ s, id }: ChapterVariant): string => `${s}/${id}`;

const languageOf = ({ lang }: ChapterVariant): string => {
  const code = (lang || "en").toLowerCase();
  return LANGUAGE_OPTIONS.find((option) => option.id.toLowerCase() === code)?.id ?? code;
};

const numberOf = ({ num, numReal }: ChapterGroup): number | undefined =>
  numReal === 1 && typeof num === "number" ? num : undefined;

/** An extra's number is a running count, `Bonus 7` being 164, unless its label says the same. */
function placeOf(group: ChapterGroup): number | undefined {
  const number = numberOf(group);
  return group.extra && labelNumber(group.label) !== number ? undefined : number;
}

type Entry = {
  variant: ChapterVariant;
  title: string;
  number: number;
  numbered: boolean;
  volume?: number | null | undefined;
  date: number;
};

const entry = (
  variant: ChapterVariant,
  title: string,
  number: number | undefined,
  { vol, createdAt }: ChapterGroup,
): Entry => ({
  variant,
  title,
  number: number ?? 0,
  numbered: number !== undefined,
  volume: vol,
  date: createdAt ?? 0,
});

/**
 * One row for each whole number of a volume, as the site's own `Deduplicate chapters & clean
 * order` has it: no extras, and a chapter in parts opened at its first.
 */
function cleanList(groups: readonly ChapterGroup[]): Entry[] {
  const rows = new Map<string, ChapterGroup[]>();
  for (const group of groups) {
    const number = numberOf(group);
    if (number === undefined || group.extra) continue;
    const variants = group.variants.filter((variant) => !variant.d);
    if (variants.length === 0) continue;
    const key = `${group.vol ?? 0}/${Math.floor(number)}`;
    rows.set(key, [...(rows.get(key) ?? []), { ...group, variants }]);
  }
  const entries = [...rows.values()].map((parts) => {
    const first = parts.reduce((least, part) => (part.num! < least.num! ? part : least));
    const date = Math.max(...parts.map((part) => part.createdAt ?? 0));
    const number = Math.floor(first.num!);
    return entry(first.variants[0]!, `Chapter ${number}`, number, { ...first, createdAt: date });
  });
  // A number that starts again in the next volume needs the volume to be told apart.
  return entries.map((row) =>
    row.volume != null && entries.some((other) => other !== row && other.number === row.number)
      ? { ...row, title: `Vol. ${row.volume} ${row.title}` }
      : row,
  );
}

/** Every upload of a chapter, less those that no longer open where another does. */
function fullList(groups: readonly ChapterGroup[]): Entry[] {
  return groups.flatMap((group) => {
    const opens = group.variants.filter((variant) => !variant.d);
    return (opens.length > 0 ? opens : group.variants).map((variant) =>
      entry(variant, clean(group.label), placeOf(group), group),
    );
  });
}

/** The chapters in the reader's languages, newest first as the site has them. */
export function toChapters(
  listed: readonly ChapterGroup[],
  languages: readonly string[],
  sources: Readonly<Record<string, string>>,
  deduplicate: boolean,
): Chapter[] {
  const groups = listed
    .map((group) => ({
      ...group,
      variants: group.variants.filter((variant) => languages.includes(languageOf(variant))),
    }))
    .filter((group) => group.variants.length > 0);
  const tidy = deduplicate ? cleanList(groups) : [];
  // A title of nothing but extras would have no list at all.
  const entries = (tidy.length > 0 ? tidy : fullList(groups)).reverse();
  placeUnnumbered(entries);

  return entries
    .map(({ variant, title, number, volume, date }, index): Chapter => {
      const id = chapterIdOf(variant);
      const source = clean(sources[String(variant.s)]);
      return {
        chapterId: id,
        title,
        number,
        index,
        ...(volume == null ? {} : { volume }),
        date: new Date(date),
        language: appLanguage(languageOf(variant)),
        webUrl: chapterUrl(id),
        ...(source ? { provider: { id: String(variant.s), name: source } } : {}),
      };
    })
    .reverse();
}
