/* SPDX-License-Identifier: GPL-3.0-or-later */

import type { Chapter, Provider } from "@mana-app/types";

import { clean, parseDate, placeUnnumbered } from "../common/index.ts";
import {
  appLanguage,
  chapterUrl,
  type ChapterUnit,
  type Release,
  type Scope,
  type TitleAnswer,
} from "./model.ts";

/** A title's chapters in one language. */
export type ChapterList = {
  language: string;
  units: ChapterUnit[];
  groups: Map<string, string>;
};

/** The site's words for an upload that names no group. */
const KIND_NAMES: Record<string, string> = {
  official: "Official",
  official_simulpub: "Official Simulpub",
  machine: "Machine Translation",
  raw: "Original Language",
};

/**
 * Where to read each language: some are only, or almost only, in another numbering of the
 * title, so the one with the most chapters is taken, and the site's default when they tie.
 */
export function scopesFor({ model }: TitleAnswer, languages: readonly string[]): Scope[] {
  const rank = (scope: { streamId: string; readableUnits: number }) =>
    scope.readableUnits + (scope.streamId === model.scope?.streamId ? 0.5 : 0);
  return languages.flatMap(
    (language) =>
      model.options.languages
        .filter((scope) => scope.language === language && scope.readableUnits > 0)
        .sort((left, right) => rank(right) - rank(left))[0] ?? [],
  );
}

const SEPARATOR = String.raw`(?:\s*[-\u2010-\u2015:\u00b7|,.]\s*|\s+|$)`;
const VOLUME = new RegExp(String.raw`^vol(?:ume)?\.?\s*\d+(?:\.\d+)?${SEPARATOR}`, "i");
const NUMBER = new RegExp(
  String.raw`^(?:chapter|chap|ch|episode|ep)\.?\s*(\d+(?:\.\d+)?)${SEPARATOR}`,
  "i",
);

/**
 * A chapter's label with its own name, where it has one. Uploads often repeat the label there,
 * in one form or another: `Chapter 46 46`, `Vol. 1 Ch. 1`, `Ep. 45 - Blunder`.
 */
export function chapterTitle(
  label: string,
  title: string | null | undefined,
  number: number | undefined,
): string {
  const same = (value: string) => number === undefined || Number(value) === number;
  let name = clean(title).replace(VOLUME, "");
  const numbered = NUMBER.exec(name);
  if (numbered && same(numbered[1]!)) name = name.slice(numbered[0].length);
  if (/^[\d.]+$/.test(name) && same(name)) name = "";
  if (name.toLowerCase().startsWith(label.toLowerCase())) {
    const rest = name.slice(label.length);
    if (!/^[\p{L}\p{N}]/u.test(rest)) name = rest.replace(/^[\s\-\u2010-\u2015:\u00b7|,.]+/, "");
  }
  return [label, name].filter(Boolean).join(" - ");
}

function providerOf(release: Release, groups: ReadonlyMap<string, string>): Provider | undefined {
  const kind = release.releaseKind ?? "";
  const names = (release.groupIds ?? []).flatMap((id) => clean(groups.get(id)) || []);
  const name = names.join(", ") || KIND_NAMES[kind];
  if (!name) return undefined;
  return { id: name.toLowerCase(), name: kind.startsWith("official") ? `${name} ✓` : name };
}

/** A chapter's uploads that can be read, the one the site would open first. */
function uploadsOf({ selection }: ChapterUnit, deduplicate: boolean): Release[] {
  const uploads = (selection?.candidates ?? []).filter((release) => release.isReadable);
  const chosen = uploads.findIndex((release) => release.id === selection?.selectedReleaseId);
  if (chosen > 0) uploads.unshift(...uploads.splice(chosen, 1));
  return deduplicate ? uploads.slice(0, 1) : uploads;
}

/** Every language's chapters as one list, newest first. */
export function toChapters(
  lists: readonly ChapterList[],
  slug: string,
  deduplicate: boolean,
): Chapter[] {
  const reading = lists.flatMap(({ language, units, groups }) => {
    const placed = [...units]
      .sort((left, right) => Number(left.storyOrder) - Number(right.storyOrder))
      .map((unit) => {
        const number = Number.parseFloat(unit.number ?? "");
        // Side stories count from one again, beside the chapters.
        const numbered = Number.isFinite(number) && unit.kind !== "side_story";
        return { unit, number: numbered ? number : 0, numbered };
      });
    placeUnnumbered(placed);
    return placed.flatMap(({ unit, number, numbered }) =>
      uploadsOf(unit, deduplicate).map((release) => {
        const volume = Number.parseFloat(unit.volume ?? "");
        const provider = providerOf(release, groups);
        return {
          chapterId: release.id,
          title: chapterTitle(
            clean(unit.label),
            release.title || unit.title,
            numbered ? number : undefined,
          ),
          number,
          ...(Number.isFinite(volume) ? { volume } : {}),
          date: parseDate(release.readableAt ?? release.publishedAt) ?? new Date(0),
          language: appLanguage(language),
          webUrl: chapterUrl(slug, release.id),
          ...(provider ? { provider } : {}),
        };
      }),
    );
  });

  // One language keeps the site's own reading order. Several only have their numbers in common.
  if (lists.length > 1) reading.sort((left, right) => left.number - right.number);
  return reading.map((chapter, index): Chapter => ({ ...chapter, index })).reverse();
}
