/* SPDX-License-Identifier: GPL-3.0-or-later */

import type { Cheerio } from "cheerio";
import type { Element } from "domhandler";
import type { Chapter } from "@mana-app/types";

import { parseDate, placeUnnumbered, text } from "../common/index.ts";
import { chapterUrl } from "./model.ts";
import { chapterIdFrom, loadPage } from "./parsers.ts";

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
  /** The site marks an upload it has had complaints about. */
  warning: boolean;
  likes: number;
  date: Date | undefined;
};

export type ChapterPage = { uploads: Upload[][]; pages: number };

/** One page of a title's chapters, each row with every group's upload of it. */
export function parseChapterPage(html: string): ChapterPage {
  const $ = loadPage(html);
  const pages = $("a[href*='page='][href$='#chapters']")
    .toArray()
    .map((link) => Number(/[?&]page=(\d+)/.exec(link.attribs["href"] ?? "")?.[1] ?? 1));

  const uploads = $("section#chapters li.ch-row")
    .toArray()
    .filter(
      (row) =>
        row.attribs["aria-hidden"] !== "true" &&
        !/display:\s*none/.test(row.attribs["style"] ?? ""),
    )
    .map((element) => {
      const row = $(element);
      const name = row.find(".ch-num").first().clone();
      // The number is written once to be seen and once to be read aloud.
      name.find(".visually-hidden").remove();
      const written = text(name);
      const value = Number.parseFloat(/^\D*(\d+(?:\.\d+)?)$/.exec(written)?.[1] ?? "");
      const title = text(row.find(".ch-title").first());
      const chapter = {
        label: [written, title].filter(Boolean).join(" - ") || "Oneshot",
        number: Number.isFinite(value) ? value : 0,
        numbered: Number.isFinite(value),
      };
      const likes = (node: Cheerio<Element>) =>
        Number.parseInt(text(node.first()).replace(/,/g, ""), 10) || 0;

      const listed: Upload[] = row
        .find("a.ch-link")
        .first()
        .toArray()
        .map((link) => ({
          ...chapter,
          id: chapterIdFrom(link.attribs["href"]),
          group:
            text(row.find(".ch-source-name, .ch-credit-group").first()) ||
            text(row.find(".ch-source").first()),
          official:
            row.find(
              ".ch-source .verified-mark, .ch-source-trigger .verified-mark, .ch-sources-item.is-current .verified-mark",
            ).length > 0,
          warning: false,
          likes: likes(row.find(".ch-likes")),
          date: parseDate(row.find("time.ch-time").attr("datetime")),
        }));
      const others: Upload[] = row
        .find("a.ch-sources-item")
        .toArray()
        .map((link) => ({
          ...chapter,
          id: chapterIdFrom(link.attribs["href"]),
          group: text($(link).find(".ch-sources-name")),
          official: $(link).find(".verified-mark").length > 0,
          warning: $(link).find(".dot-warn").length > 0,
          likes: likes($(link).find(".ch-sources-likes")),
          date: parseDate(text($(link).find(".ch-sources-time"))),
        }));
      return [...listed, ...others].filter((upload) => upload.id);
    });

  return { uploads, pages: Math.max(1, ...pages) };
}

/** Best first: the reader's preferred groups, then no warning, then the most liked. */
function compare(left: Upload, right: Upload, preferred: readonly string[]): number {
  const place = (upload: Upload) => {
    const position = preferred.indexOf(upload.group.toLowerCase());
    return position < 0 ? preferred.length : position;
  };
  return (
    place(left) - place(right) ||
    Number(left.warning) - Number(right.warning) ||
    right.likes - left.likes ||
    (left.id < right.id ? -1 : 1)
  );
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
