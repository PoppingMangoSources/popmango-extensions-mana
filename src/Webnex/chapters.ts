/* SPDX-License-Identifier: GPL-3.0-or-later */

import type { Chapter } from "@mana-app/types";

import {
  clean,
  isNode,
  parseDate,
  parseFlight,
  placeUnnumbered,
  type FlightNode,
} from "../common/index.ts";
import { chapterUrl } from "./model.ts";
import { chapterIdFrom } from "./parsers.ts";

export type GroupRules = {
  /** Lowercase names, the preferred ones in the reader's order. */
  hidden: readonly string[];
  preferred: readonly string[];
  onePerChapter: boolean;
};

type Upload = {
  id: string;
  label: string;
  number: number;
  numbered: boolean;
  group: string;
  official: boolean;
  likes: number;
  date: Date | undefined;
};

export type ChapterPage = { uploads: Upload[][]; pages: number };

/** The props of every element inside that has the class, in the order they are drawn. */
function classed(value: unknown, name: string): FlightNode[] {
  if (Array.isArray(value)) return value.flatMap((item) => classed(item, name));
  if (!isNode(value)) return [];
  const own = String(value["className"] ?? "")
    .split(" ")
    .includes(name)
    ? [value]
    : [];
  return [...own, ...classed(value["children"], name)];
}

/** What an element shows. A `$` string points elsewhere, and one the text starts with is doubled. */
function shown(value: unknown): string {
  if (typeof value === "string")
    return value.replace(/^\$(?:\$|.*)/, (start) => (start === "$$" ? "$" : ""));
  if (typeof value === "number") return String(value);
  if (Array.isArray(value)) return (value[0] === "$" ? [value[3]] : value).map(shown).join("");
  // The number is written once to be seen and once to be read aloud.
  return isNode(value) && value["className"] !== "visually-hidden" ? shown(value["children"]) : "";
}

/** An upload in the menu a row gets when several groups have the chapter. */
type Choice = {
  href: string;
  name: string;
  official: boolean;
  likes: number;
  time: string;
};

function menuIn(value: unknown): { current: Choice; choices: Choice[] } | undefined {
  if (Array.isArray(value)) {
    for (const item of value) {
      const menu = menuIn(item);
      if (menu) return menu;
    }
    return undefined;
  }
  if (!isNode(value)) return undefined;
  return Array.isArray(value["choices"]) && isNode(value["current"])
    ? (value as unknown as { current: Choice; choices: Choice[] })
    : menuIn(value["children"]);
}

/**
 * One page of a title's chapters, each row with every group's upload of it. Read from the
 * page's data: its markup is several times the size, and parsing that is what a long title's
 * list would wait for.
 */
export function parseChapterPage(payload: string): ChapterPage {
  const pages = [...payload.matchAll(/[?&]page=(\d+)#chapters"/g)].map((match) => Number(match[1]));
  const list = classed(parseFlight(payload), "ch-list")[0];

  const uploads = classed(list, "ch-row")
    .filter(
      (row) =>
        String(row["aria-hidden"]) !== "true" &&
        !(isNode(row["style"]) && row["style"]["display"] === "none"),
    )
    .map((row) => {
      const part = (name: string) => classed(row, name)[0];
      const written = clean(shown(part("ch-num")));
      const value = Number.parseFloat(/^\D*(\d+(?:\.\d+)?)$/.exec(written)?.[1] ?? "");
      const chapter = {
        label: [written, clean(shown(part("ch-title")))].filter(Boolean).join(" - ") || "Oneshot",
        number: Number.isFinite(value) ? value : 0,
        numbered: Number.isFinite(value),
      };
      const menu = menuIn(row);
      const listed: Upload = {
        ...chapter,
        id: chapterIdFrom(String(part("ch-link")?.["href"] ?? "")),
        group: clean(menu?.current.name ?? shown(part("ch-credit-group") ?? part("ch-source"))),
        official: menu?.current.official ?? part("verified-mark") !== undefined,
        likes: Number.parseInt(clean(shown(part("ch-likes"))).replace(/,/g, ""), 10) || 0,
        date: parseDate(String(part("ch-time")?.["dateTime"] ?? "")),
      };
      const others = (menu?.choices ?? []).map((choice): Upload => ({
        ...chapter,
        id: chapterIdFrom(choice.href),
        group: clean(choice.name),
        official: choice.official,
        likes: choice.likes,
        date: parseDate(choice.time),
      }));
      return [listed, ...others].filter((upload) => upload.id);
    });

  return { uploads, pages: Math.max(1, ...pages) };
}

/** Best first: the reader's preferred groups, then the most liked. */
function compare(left: Upload, right: Upload, preferred: readonly string[]): number {
  const place = (upload: Upload) => {
    const position = preferred.indexOf(upload.group.toLowerCase());
    return position < 0 ? preferred.length : position;
  };
  return place(left) - place(right) || right.likes - left.likes || (left.id < right.id ? -1 : 1);
}

/**
 * The chapter list, newest first as the site has it. A row keeps one upload per group. One per
 * Chapter goes further and keeps the best upload of each number, along with any other row its
 * group gave the same number, which is a second part rather than a second copy.
 */
export function toChapters(rows: readonly Upload[][], rules: GroupRules): Chapter[] {
  const kept = rows.flatMap((row) => {
    const groups = new Set<string>();
    return row
      .filter((upload) => !rules.hidden.includes(upload.group.toLowerCase()))
      .sort((left, right) => compare(left, right, rules.preferred))
      .filter((upload) => {
        const group = upload.group.toLowerCase();
        if (!group || !upload.numbered) return true;
        if (groups.has(group)) return false;
        groups.add(group);
        return true;
      });
  });

  const best = new Map<number, Upload>();
  if (rules.onePerChapter) {
    for (const upload of kept) {
      const current = upload.numbered ? best.get(upload.number) : undefined;
      if (upload.numbered && (!current || compare(upload, current, rules.preferred) < 0)) {
        best.set(upload.number, upload);
      }
    }
  }
  const chosen = kept.filter((upload) => {
    const winner = upload.numbered ? best.get(upload.number) : undefined;
    return (
      !winner ||
      winner === upload ||
      (upload.group !== "" && upload.group.toLowerCase() === winner.group.toLowerCase())
    );
  });

  // Copied, because the numbers given to unnumbered chapters are written in place.
  const reading = chosen.map((upload) => ({ ...upload })).reverse();
  placeUnnumbered(reading);
  return reading
    .map((upload, index): Chapter => ({
      chapterId: upload.id,
      title: upload.label,
      number: upload.number,
      index,
      date: upload.date ?? new Date(0),
      language: "en",
      webUrl: chapterUrl(upload.id),
      ...(upload.group
        ? {
            provider: {
              id: upload.group.toLowerCase(),
              name: upload.official ? `${upload.group} ✓` : upload.group,
            },
          }
        : {}),
    }))
    .reverse();
}
