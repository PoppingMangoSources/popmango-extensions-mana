/* SPDX-License-Identifier: GPL-3.0-or-later */

import {
  ContentRating,
  ContentType,
  SectionStyle,
  additionalInfo,
  type Content,
  type Highlight,
  type Option,
  type Pair,
} from "@mana-app/types";
import * as cheerio from "cheerio";
import type { Cheerio, CheerioAPI } from "cheerio";
import type { AnyNode } from "domhandler";

import {
  isNovelType,
  novelTitle,
  Mark,
  clean,
  contentTypeOf,
  isNode,
  panelMode,
  parseDate,
  parseFlight,
  parseStatus,
  resolveUrl,
  text,
  titleCase,
  type FlightNode,
} from "../common/index.ts";
import { newestOnly, toHighlight, type Card } from "../common/series.ts";
import {
  BASE_URL,
  LANGUAGE_OPTIONS,
  RATINGS,
  STATUS_OPTIONS,
  TYPE_OPTIONS,
  titleUrl,
  type ChapterGroup,
  type FilterLists,
  type HomeSection,
} from "./model.ts";

/** What a link to the site opens: a title, or a chapter by its source's series and its id. */
export function linkFrom(url: string): { title?: string; chapter?: string } {
  const [, kind, id = "", chapter] =
    /^(?:https?:\/\/(?:www\.)?yaoi\.me)?\/(series|chapter)\/(\d+)(?:\/(\d+))?/i.exec(url) ?? [];
  if (kind === "series") return { title: id };
  return chapter ? { chapter: `${id}/${chapter}` } : {};
}

/** Covers are shrunk to the width in their query; without one the site sends the original. */
const coverFrom = (src: string | undefined): string =>
  src ? resolveUrl(src.split("?")[0]!, BASE_URL) : "";

const TILE = "a.tile[href^='/series/']";

/** What parts of the site can enclose a tile, with the facts it prints beside the cover. */
const BOXES = ["div.relative.flex", "div.min-w-0", "div.grid > div"];

/** A tile with what the site prints around it, or alone where it has all of that inside. */
function boxOf(tile: Cheerio<AnyNode>): Cheerio<AnyNode> {
  const boxes = BOXES.map((box) => tile.closest(box) as Cheerio<AnyNode>);
  return boxes.find((box) => box.find(TILE).length === 1) ?? tile;
}

const wordsOf = (options: readonly Option[]): Set<string> =>
  new Set(options.map(({ title }) => title.toLowerCase()));

const TYPES = wordsOf(TYPE_OPTIONS);
const STATUSES = new Set([...wordsOf(STATUS_OPTIONS), "ongoing"]);
/** What the line of genres under a title opens with. */
const NOT_GENRES = new Set([
  ...wordsOf(LANGUAGE_OPTIONS),
  ...TYPES,
  ...STATUSES,
  ...RATINGS.map(([id]) => id),
]);

function cardOf($: CheerioAPI, tile: Cheerio<AnyNode>, id: string, title: string): Card {
  const box = boxOf(tile);
  const words = [box, box.find("*")].flatMap((nodes) =>
    nodes.toArray().map((node) => text($(node))),
  );
  const said = (known: ReadonlySet<string>) => words.find((word) => known.has(word.toLowerCase()));
  const found = (pattern: RegExp) => words.find((word) => pattern.test(word));

  const trail = box
    .find(".card-trail, .card-trail *")
    .contents()
    .toArray()
    .flatMap((node) => (node.type === "text" ? node.data.split(/[,\u00b7\u2022|]/) : []))
    .map((word) => clean(word))
    .filter(Boolean);
  const star = box.find(".lucide-star").first().closest("span");
  const score = Number.parseFloat(
    /\d+(?:\.\d+)?/.exec(text(box.find(".card-rating").first()) || text(star))?.[0] ?? "",
  );
  const count = Number.parseInt(found(/^\d+ ch(?:\.|apters?)$/i) ?? "", 10);
  const chapter =
    box
      .find("a[href^='/chapter/']")
      .toArray()
      .map((link) => text($(link)))
      .find((label) => /\d/.test(label)) ?? found(/^ch(?:apter|\.)?\s*\d+(?:\.\d+)?$/i);
  const rated = RATINGS.find(([rating]) => trail.some((word) => word.toLowerCase() === rating));
  const mature = box.is(".mature-cover") || box.find(".mature-cover").length > 0;

  return {
    id,
    title,
    cover: coverFrom(tile.find("img").first().attr("src")),
    type: said(TYPES) ?? "",
    status: said(STATUSES) ?? "",
    score: score > 0 ? score.toFixed(1) : "",
    count: count > 0 ? `${count} ${count === 1 ? "Chapter" : "Chapters"}` : "",
    chapters: newestOnly(chapter, parseDate(box.find("time[datetime]").last().attr("datetime"))),
    genres: trail.filter((word) => !NOT_GENRES.has(word.toLowerCase()) && !/\d/.test(word)),
    contentRating: rated?.[1] ?? (mature ? ContentRating.EXPLICIT : undefined),
  };
}

/**
 * The titles under `root`, each once: a chapter with several uploads has a row for each. A list
 * row keeps its name in a second link to the same title.
 */
function tilesIn(
  $: CheerioAPI,
  root: Cheerio<AnyNode>,
  { style, ranked }: Pick<HomeSection, "style" | "ranked">,
  label: boolean,
): Highlight[] {
  const found = new Map<string, Highlight>();
  for (const node of root.find(TILE).toArray()) {
    const tile = $(node);
    const href = tile.attr("href") ?? "";
    const id = linkFrom(href).title;
    if (!id || found.has(id)) continue;
    const named = root.find("a.card-title").filter((_, link) => $(link).attr("href") === href);
    const title = clean(tile.attr("title")) || text(named.first());
    if (!title) continue;
    const card = cardOf($, tile, id, title);
    const labelled = { ...card, title: novelTitle(card.title, isNovelType(card.type), label) };
    const rank = ranked ? { rank: `#${found.size + 1}` } : {};
    found.set(id, toHighlight({ ...labelled, ...rank }, style, titleUrl(id)));
  }
  return [...found.values()];
}

/** The rows of the home page, by id. The site writes its headings in another case at times. */
export function parseHome(
  html: string,
  sections: readonly HomeSection[],
  label: boolean,
): Map<string, Highlight[]> {
  const $ = cheerio.load(html);
  const heads = $("div.section-head").toArray();
  return new Map(
    sections.map((section) => {
      const { id, title } = section;
      const head = heads.find(
        (node) =>
          text($(node).children("h2.section-title").first()).toLowerCase() === title.toLowerCase(),
      );
      const content = head ? $(head).next() : $();
      return [id, tilesIn($, content, section, label)];
    }),
  );
}

export function parseList(
  html: string,
  label: boolean,
): { results: Highlight[]; isLastPage: boolean } {
  const $ = cheerio.load(html);
  const main = $("main").first();
  const next = main
    .find("nav a[href*='page=']")
    .toArray()
    .some((link) => text($(link)).includes("Next"));
  return { results: tilesIn($, main, { style: SectionStyle.Grid }, label), isLastPage: !next };
}

/** The first object in the data a page streams that `wanted` accepts, however deep it sits. */
function findInFlight(html: string, wanted: (node: FlightNode) => boolean): FlightNode | undefined {
  let flight = "";
  for (const [, pushed] of html.matchAll(/self\.__next_f\.push\(\[1,([\s\S]*?)\]\)<\/script>/g)) {
    flight += JSON.parse(pushed!) as string;
  }
  const waiting: unknown[] = [parseFlight(flight)];
  while (waiting.length > 0) {
    const value = waiting.pop();
    if (Array.isArray(value)) waiting.push(...(value as unknown[]));
    else if (isNode(value)) {
      if (wanted(value)) return value;
      waiting.push(...Object.values(value));
    }
  }
  return undefined;
}

export function parseFilterLists(html: string): FilterLists {
  const lists = findInFlight(
    html,
    ({ genres, tags }) => Array.isArray(genres) && Array.isArray(tags),
  );
  if (!lists) throw new Error("yaoi.me did not return its list of genres and tags.");
  const names = (list: unknown) => (list as { name: string }[]).map(({ name }) => name);
  return { genres: names(lists["genres"]), tags: names(lists["tags"]) };
}

export function parseChapterGroups(html: string): ChapterGroup[] {
  const list = findInFlight(
    html,
    ({ groups }) =>
      Array.isArray(groups) &&
      (groups.length === 0 || (isNode(groups[0]) && Array.isArray(groups[0]["variants"]))),
  );
  if (!list) throw new Error("yaoi.me did not return this title's chapters.");
  return list["groups"] as ChapterGroup[];
}

/** Each name on the page's credit line with what it is credited for, as in `Story & art by`. */
function creditsOf($: CheerioAPI): Map<string, Set<string>> {
  const credits = new Map<string, Set<string>>();
  const line = $("h1 ~ div")
    .toArray()
    .find((node) => $(node).find("a[href^='/author/']").length > 0);
  let role = "";
  for (const node of line ? $(line).contents().toArray() : []) {
    const part = $(node);
    const words = part.is("a") ? "" : text(part);
    if (/\bby\b/i.test(words)) role = words.toLowerCase();
    const links = part.is("a") ? [node] : part.find("a[href^='/author/']").toArray();
    for (const link of links) {
      const name = text($(link));
      if (!name) continue;
      const roles = credits.get(name) ?? new Set();
      if (role.includes("story")) roles.add("Story");
      if (role.includes("art")) roles.add("Art");
      credits.set(name, roles);
    }
  }
  return credits;
}

/** The site's own id for a title, which any of its sources' ids opens. */
export function titleIdOf(html: string): string {
  const href = cheerio.load(html)("link[rel='canonical']").attr("href") ?? "";
  return linkFrom(href).title ?? "";
}

/** The longest value of the page's fact list that is still a fact rather than a paragraph. */
const MAX_FACT = 80;

export function parseContent(html: string, label: boolean): Content {
  const $ = cheerio.load(html);
  const id = titleIdOf(html);
  const title = text($("h1").first());
  if (!id || !title) throw new Error("yaoi.me has no title at this address.");

  const facts = $("dl dt")
    .toArray()
    .map((node) => ({ key: text($(node)), value: text($(node).next("dd")) }))
    .filter(({ key, value }) => key && value && value.length <= MAX_FACT);
  const fact = (name: string) => facts.find(({ key }) => key === name)?.value ?? "";
  const format = fact("Format");
  const status = fact("Status");
  const marks: Record<string, string> = { Format: Mark.Type, Status: Mark.Status };

  // The site breaks its lines with the text's own, which it styles to show.
  const summary = $("h2.section-title")
    .filter((_, heading) => text($(heading)) === "Synopsis")
    .parent()
    .find(".prose-text")
    .first()
    .text()
    .split("\n")
    .map((line) => clean(line))
    .filter(Boolean)
    .join("\n\n");

  const chips = (path: string) => [
    ...new Set(
      $(`a.chip[href^='/${path}/']`)
        .toArray()
        .map((chip) => text($(chip)))
        .filter(Boolean),
    ),
  ];
  const genres = chips("genre");
  const tags = chips("tag").filter((tag) => !genres.includes(tag));
  const credits = [...creditsOf($)];
  const sections = [
    ...[
      { id: "genres", title: "Genres", names: genres },
      { id: "tags", title: "Tags", names: tags },
    ]
      .filter(({ names }) => names.length > 0)
      .map((group) =>
        additionalInfo.tags.section({
          id: group.id,
          title: group.title,
          items: group.names.map((name) => additionalInfo.tags.item({ id: name, title: name })),
        }),
      ),
    ...(credits.length > 0
      ? [
          additionalInfo.staff.section({
            id: "staff",
            title: "Staff",
            hasMore: false,
            items: credits.map(([name, roles]) =>
              additionalInfo.staff.item({
                id: name,
                title: name,
                subtitle: [...roles].join(" & "),
              }),
            ),
          }),
        ]
      : []),
  ];

  const badge = text($("span.badge.normal-case").first()).toLowerCase();
  const contentRating = RATINGS.find(([rating]) => rating === badge)?.[1];
  const type = /^doujinshi$/i.test(format) ? ContentType.MANGA : contentTypeOf(format);
  const panel = type === undefined ? undefined : panelMode({ type });
  const publication = parseStatus(status);
  const info: Pair[] = facts.map(({ key, value }) => ({
    key,
    value: marks[key] ? `${marks[key]} ${titleCase(value)}` : value,
  }));

  return {
    title: novelTitle(title, isNovelType(format), label),
    cover: coverFrom($("meta[property='og:image']").attr("content")),
    ...(summary ? { summary } : {}),
    ...(publication === undefined ? {} : { status: publication }),
    // The site has pictures of a novel's pages, which the app's book reader can't show.
    ...(type === undefined || type === ContentType.NOVEL ? {} : { contentType: type }),
    ...(panel === undefined ? {} : { recommendedPanelMode: panel }),
    ...(contentRating === undefined ? {} : { contentRating }),
    ...(credits.length > 0 ? { creators: credits.map(([name]) => name) } : {}),
    tags: [...genres, ...tags].map((name) => ({ id: name, title: name })),
    ...(info.length > 0 ? { info } : {}),
    ...(sections.length > 0 ? { additionalInfo: sections } : {}),
    webUrl: titleUrl(id),
  };
}
