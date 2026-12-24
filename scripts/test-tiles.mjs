#!/usr/bin/env bun
/* SPDX-License-Identifier: GPL-3.0-or-later */

/** The house order: what a tile says and in which place, and which rows a home page opens with. */

import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import { SectionStyle } from "@mana-app/types";

import { shortChapter, tileText } from "../src/common/highlights.ts";
import { toHighlight } from "../src/common/series.ts";
import { ManaStore } from "./harness/runtime.mjs";

const everything = {
  chapter: "Chapter 12",
  chapters: "40 Chapters",
  rating: "8.4",
  views: "1.2K",
  likes: "310",
  follows: "95",
  reads: "88",
  comments: "7",
  type: "MANHWA",
  status: "ongoing",
  genres: ["Action", "Drama"],
  updated: "2 hours ago",
};

// Taking away whatever the pill just took leaves the next one down to be picked.
const left = { ...everything, chapter: "" };
const pills = [];
const subtitles = [];
for (const fact of [
  "rating",
  "views",
  "likes",
  "follows",
  "reads",
  "comments",
  "type",
  "status",
  "chapters",
  "genres",
  "updated",
]) {
  const { badge, subtitle } = tileText(left);
  pills.push(badge.text);
  subtitles.push(subtitle ?? "");
  delete left[fact];
}
assert.deepEqual(pills, [
  "\u2605 8.4",
  "\u23ef\ufe0e 1.2K",
  "\u2665 310",
  "\u2665 95",
  "\u23ef\ufe0e 88",
  "\u{1f5e8}\ufe0e 7",
  "Manhwa",
  "\u{1f517} Ongoing",
  "40 Chapters",
  "Action",
  "2 hours ago",
]);
assert.equal(subtitles[0], "40 Chapters \u2022 \u23ef\ufe0e 1.2K");
assert.equal(subtitles[6], "40 Chapters \u2022 Ongoing");
assert.equal(subtitles[8], "Action \u2022 Drama", "a count the pill took is not said again");
assert.equal(subtitles[9], "Drama \u2022 2 hours ago");
assert.deepEqual(tileText({}), {}, "a title nothing is said of has no pill and no subtitle");

const subtitleOfAll = (options) => tileText(everything, options).subtitle;
assert.equal(subtitleOfAll(), "Ch. 12 \u2022 \u23ef\ufe0e 1.2K");
assert.equal(subtitleOfAll({ lead: "status" }), "Ch. 12 \u2022 Ongoing");
assert.equal(subtitleOfAll({ pill: "#1" }), "Ch. 12 \u2022 \u2605 8.4");

for (const [label, short] of [
  ["Chapter 12", "Ch. 12"],
  ["chapter 7.5", "Ch. 7.5"],
  ["Ch.3", "Ch. 3"],
  ["\u{1f512} Chapter 61", "\u{1f512} Ch. 61"],
  ["Vol. 2 Ch. 5", "Vol. 2 Ch. 5"],
  ["Chapitre 4", "Chapitre 4"],
  ["Episode 107", "Episode 107"],
  ["Prologue", "Prologue"],
]) {
  assert.equal(shortChapter(label), short);
}

const card = {
  id: "a",
  title: "A",
  cover: "https://a.test/a.jpg",
  type: "Manhwa",
  score: "8.4",
  chapters: [{ label: "Chapter 12", age: "1 hour ago", locked: false }],
};
const detailed = toHighlight(card, SectionStyle.DetailedDoubleRowPaged, "https://a.test/a");
assert.equal(detailed.badge, undefined, "a detailed tile draws no pill");
assert.ok(detailed.subtitle.startsWith("Ch. 12"));
assert.equal(detailed.info[0].key, "Rating", "a detailed tile opens with what the site counts");
const latest = toHighlight(card, SectionStyle.DetailedVerticalListGrouped, "https://a.test/a");
assert.equal(latest.info[0].key, "Updated");

/**
 * Between the hero and the latest row, detailed rows come before plain ones, and the row right
 * above the latest is never a detailed one: two rows of small tiles run into each other.
 */
const nameOf = (section) => SectionStyle[section.style] ?? "";
const isLatest = (section) => nameOf(section).startsWith("DetailedVerticalList");
const isDetailed = (section) => nameOf(section).startsWith("Detailed");
const isHero = (section) => nameOf(section).startsWith("SimpleHero");

function orderProblem(sections) {
  const latestAt = sections.findIndex(isLatest);
  if (latestAt < 0) return undefined;
  const above = sections.slice(0, latestAt).filter((section) => !isHero(section));
  const plainAt = above.findIndex((section) => !isDetailed(section));
  const late = above.find((section, at) => isDetailed(section) && plainAt >= 0 && at > plainAt);
  if (late) return `"${late.title}" is detailed and comes after a plain row`;
  const last = above.at(-1);
  if (last && isDetailed(last)) return `"${last.title}" is detailed and sits right above the latest`;
  return undefined;
}

const row = (style) => ({ title: style, style: SectionStyle[style] });
const [HERO, PLAIN, DETAILED, LATEST] = [
  "SimpleHeroPaged",
  "SimpleSingleRow",
  "DetailedDoubleRowPaged",
  "DetailedVerticalListGrouped",
].map(row);
assert.equal(orderProblem([HERO, DETAILED, PLAIN, LATEST, DETAILED]), undefined);
assert.equal(orderProblem([HERO, LATEST]), undefined);
assert.match(orderProblem([HERO, PLAIN, DETAILED, PLAIN, LATEST]), /after a plain row/);
assert.match(orderProblem([HERO, DETAILED, LATEST]), /right above/);

let pages = 0;
for (const entry of fs.readdirSync(new URL("../dist/sources/", import.meta.url))) {
  if (!entry.endsWith(".mana")) continue;
  const sandbox = {
    ObjectStore: new ManaStore(),
    SecureStore: new ManaStore(),
    // A site that is down leaves every row a source has, unfilled.
    __manaHTTPBridge: {
      requiresOperation: false,
      now: () => Date.now(),
      send: async ({ operation, url }) =>
        operation === 0
          ? { bodyID: "1", sessionID: "test", status: 502, headers: {}, url }
          : { value: "" },
    },
    console,
    setTimeout,
    clearTimeout,
  };
  vm.createContext(sandbox);
  vm.runInContext(
    fs.readFileSync(new URL(`../dist/sources/${entry}`, import.meta.url), "utf8"),
    sandbox,
  );
  const sections = await new sandbox.Target().getSectionsForPage({ id: "home" });
  assert.ok(sections.length > 0, `${entry}: no rows`);
  assert.equal(orderProblem(sections), undefined, entry);
  pages++;
}
console.log(`Tiles follow the house order, and so do the rows of ${pages} home pages.`);
