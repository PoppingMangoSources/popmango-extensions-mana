/* SPDX-License-Identifier: GPL-3.0-or-later */

import {
  ContentRating,
  ContentType,
  additionalInfo,
  type Content,
  type Highlight,
  type Pair,
} from "@mana-app/types";
import * as cheerio from "cheerio";
import type { Cheerio, CheerioAPI } from "cheerio";
import type { AnyNode } from "domhandler";

import {
  Mark,
  clean,
  contentTypeOf,
  firstFilled,
  isNode,
  panelMode,
  parseDate,
  parseFlight,
  parseStatus,
  relativeTime,
  resolveUrl,
  statusPill,
  subtitleOf,
  text,
  titleCase,
  toBadge,
  typePill,
  type FlightNode,
} from "../common/index.ts";
import {
  BASE_URL,
  RATINGS,
  titleUrl,
  type ChapterGroup,
  type FilterLists,
  type HomeSection,
  type TileStyle,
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

/** The names in a tile's corner, less what says nothing about the title itself. */
function labelsOf($: CheerioAPI, tile: Cheerio<AnyNode>): { type: string; status: string } {
  const labels = tile
    .find("span.cover-labels > span")
    .toArray()
    .map((label) => text($(label)));
  return {
    type: typePill(labels.find((label) => contentTypeOf(label) || /^doujinshi$/i.test(label))),
    status: titleCase(labels.find((label) => parseStatus(label) !== undefined)),
  };
}

type Newest = { label: string; at: string | undefined };

function toHighlight(
  $: CheerioAPI,
  tile: Cheerio<AnyNode>,
  title: string,
  style: TileStyle,
  extra: { rank?: number; newest?: Newest } = {},
): Highlight {
  const id = linkFrom(tile.attr("href") ?? "").title!;
  const { type, status } = labelsOf($, tile);
  const base = {
    id,
    title,
    cover: coverFrom(tile.find("img").first().attr("src")),
    webUrl: titleUrl(id),
    ...(tile.is(".mature-cover") || tile.find(".mature-cover").length > 0
      ? { contentRating: ContentRating.EXPLICIT }
      : {}),
  };
  if (style === "simple") {
    const pill = firstFilled(type, statusPill(status));
    const subtitle = subtitleOf(type ? status : "");
    return { ...base, ...(subtitle ? { subtitle } : {}), badge: toBadge(pill) };
  }
  const { rank, newest } = extra;
  const info: Pair[] = [
    { key: "Rank", value: rank ? `#${rank}` : "" },
    { key: "Updated", value: newest ? relativeTime(parseDate(newest.at)) : "" },
    { key: "Type", value: type && `${Mark.Type} ${type}` },
    { key: "Status", value: status && `${Mark.Status} ${status}` },
  ];
  return {
    ...base,
    ...(newest?.label ? { subtitle: newest.label } : {}),
    info: info.filter((pair) => pair.value),
  };
}

/** The titles under `root`. A list row keeps its name in a second link to the same title. */
function tilesIn($: CheerioAPI, root: Cheerio<AnyNode>, style: TileStyle): Highlight[] {
  const found = new Map<string, Highlight>();
  for (const node of root.find("a.tile[href^='/series/']").toArray()) {
    const tile = $(node);
    const href = tile.attr("href") ?? "";
    const id = linkFrom(href).title;
    if (!id || found.has(id)) continue;
    const named = root.find("a.card-title").filter((_, link) => $(link).attr("href") === href);
    const title = clean(tile.attr("title")) || text(named.first());
    if (title) found.set(id, toHighlight($, tile, title, style, { rank: found.size + 1 }));
  }
  return [...found.values()];
}

/** The newest chapters, one row for each title: a chapter with several uploads has one each. */
function releasesIn($: CheerioAPI, root: Cheerio<AnyNode>): Highlight[] {
  const found = new Map<string, Highlight>();
  for (const node of root.find("div.grid > div").toArray()) {
    const row = $(node);
    const tile = row.find("a.tile[href^='/series/']").first();
    const link = row.find("a[href^='/chapter/']").first();
    const id = linkFrom(tile.attr("href") ?? "").title;
    const title = clean(tile.attr("title")) || text(row.find("a.card-title").first());
    if (!id || !title || link.length === 0 || found.has(id)) continue;
    const newest = { label: text(link), at: row.find("time[datetime]").first().attr("datetime") };
    found.set(id, toHighlight($, tile, title, "latest", { newest }));
  }
  return [...found.values()];
}

/** The rows of the home page, by id. The site writes its headings in another case at times. */
export function parseHome(
  html: string,
  sections: readonly HomeSection[],
): Map<string, Highlight[]> {
  const $ = cheerio.load(html);
  const heads = $("div.section-head").toArray();
  return new Map(
    sections.map(({ id, title, tile }) => {
      const head = heads.find(
        (node) =>
          text($(node).children("h2.section-title").first()).toLowerCase() === title.toLowerCase(),
      );
      const content = head ? $(head).next() : $();
      return [id, tile === "latest" ? releasesIn($, content) : tilesIn($, content, tile)];
    }),
  );
}

export function parseList(html: string): { results: Highlight[]; isLastPage: boolean } {
  const $ = cheerio.load(html);
  const main = $("main").first();
  const next = main
    .find("nav a[href*='page=']")
    .toArray()
    .some((link) => text($(link)).includes("Next"));
  return { results: tilesIn($, main, "simple"), isLastPage: !next };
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

export function parseContent(html: string): Content {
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
    title,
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
