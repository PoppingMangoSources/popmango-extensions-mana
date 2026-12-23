/* SPDX-License-Identifier: GPL-3.0-or-later */

import { load, type Cheerio, type CheerioAPI } from "cheerio";
import type { Element } from "domhandler";
import {
  ContentRating,
  additionalInfo,
  type AdditionalInfoSection,
  type Content,
  type Highlight,
  type Pair,
  type Tag,
} from "@mana-app/types";

import {
  Mark,
  absoluteImage,
  clean,
  compactCount,
  firstFilled,
  contentTypeOf,
  hasNextPage,
  imageSrc,
  mangaUpdatesId,
  panelMode,
  parseStatus,
  resolveUrl,
  summaryOf,
  text,
  titleCase,
  toBadge,
  typePill,
} from "../common/index.ts";
import {
  BASE_URL,
  SHELF_PREFIX,
  TYPE_OPTIONS,
  titleUrl,
  type Card,
  type HomeSection,
  type Shelf,
  type TileStyle,
} from "./model.ts";

/**
 * A page with its streamed parts put in place. The site sends slots, `<template id="P:x">`,
 * and fills each later from a `<div id="S:x">`, which can hold slots of its own. Scripts and
 * icons are most of a page and nothing here reads them, so they are not parsed.
 */
function loadPage(html: string): CheerioAPI {
  const $ = load(html.replace(/<(script|svg)\b[\s\S]*?<\/\1>/g, ""));
  const chunks = new Map(
    $("div[id^='S:']")
      .toArray()
      .map((chunk) => [chunk.attribs["id"]!.slice(2), $(chunk)]),
  );
  for (const slot of $("template[id^='P:']").toArray()) {
    const chunk = chunks.get(slot.attribs["id"]!.slice(2));
    if (chunk) $(slot).replaceWith(chunk.contents());
  }
  return $;
}

/** The page's data, which the site pushes as strings one script at a time. */
export function flightOf(html: string): string {
  let flight = "";
  for (const [, pushed] of html.matchAll(/self\.__next_f\.push\(\[1,([\s\S]*?)\]\)<\/script>/g)) {
    try {
      flight += JSON.parse(pushed!) as string;
    } catch {
      // A push that is not a lone string carries no page data.
    }
  }
  return flight;
}

/** The page without the chapter rows it streams, which are most of it and read from its data. */
function withoutChapters(html: string): string {
  const start = '<div hidden id="S:';
  return html
    .split(start)
    .filter((part) => !/^\w+"><li class="ch-row"/.test(part))
    .join(start);
}

export function titleIdFrom(href: string | undefined): string {
  return /\/manga\/([\w-]+)/.exec(href ?? "")?.[1] ?? "";
}

export function chapterIdFrom(href: string | undefined): string {
  return /\/read\/([\w-]+)/.exec(href ?? "")?.[1] ?? "";
}

/** `Ch.218`, spaced. */
function chapterLabel(label: string): string {
  return label.replace(/^Ch\.\s*/i, "Ch. ");
}

function parseCard($: CheerioAPI, element: Element): Card | undefined {
  const item = $(element);
  const link = item.find("a.card-link, a.side-row").first();
  const id = titleIdFrom(link.attr("href"));
  const cover = absoluteImage(link.find("img.cover-img").first(), BASE_URL);
  // A tile is its cover, so a title the site has none for is left out.
  if (!id || !cover) return undefined;

  const facts = item
    .find(".card-meta > span, .side-meta > span")
    .toArray()
    .map((fact) => text($(fact)));
  // The rows that list chapters leave the type out, but the cover's address starts with it.
  const kinds = TYPE_OPTIONS.map((option) => option.id);
  const kind =
    facts.find((fact) => kinds.includes(fact.toLowerCase())) ??
    /\/covers\/(manga|manhwa|manhua)-/.exec(cover)?.[1] ??
    "";
  const newest = facts.find((fact) => /^ch\./i.test(fact));
  const listed = item
    .find(".card-chapters a")
    .toArray()
    .map((chapter) => ({
      label: chapterLabel(text($(chapter).find(".card-ch-label"))),
      age: text($(chapter).find(".card-ch-time")),
    }));

  return {
    id,
    title: text(link.find(".card-title, .side-title").first()),
    cover,
    kind: titleCase(kind),
    rank: text(item.find(".card-rank").first()),
    readers:
      /^([\d,.]+) readers?$/i.exec(facts.find((fact) => /reader/i.test(fact)) ?? "")?.[1] ?? "",
    chapters: newest
      ? [{ label: chapterLabel(newest), age: text(item.find("time").first()) }]
      : listed,
  };
}

function parseCards($: CheerioAPI, root: Cheerio<Element>): Card[] {
  return root
    .find("li.card-item, .side-list > li")
    .toArray()
    .flatMap((element) => parseCard($, element) ?? []);
}

function parseShelves($: CheerioAPI, root: Cheerio<Element>): Shelf[] {
  return root
    .find(".shelf-card")
    .toArray()
    .flatMap((element) => {
      const card = $(element);
      const link = card.find("a.shelf-card-link").first();
      const slug = /^\/shelves\/([\w-]+)/.exec(link.attr("href") ?? "")?.[1];
      const cover = absoluteImage(link.find("img.cover-img").first(), BASE_URL);
      if (!slug || !cover) return [];
      return {
        slug,
        title: text(link.find(".shelf-card-title")),
        cover,
        count: text(card.find(".shelf-card-meta > span").first()),
        // Some readers go by an invisible filler letter.
        owner: text(card.find(".shelf-owner > span").last())
          .replace(/\u3164/g, "")
          .trim(),
      };
    });
}

/**
 * A title as a row draws it. The pill takes the best thing the site says and stays out of the
 * subtitle; a detailed row draws info rows and no pill, under the newest chapter as a heading.
 */
export function toHighlight(card: Card, style: TileStyle): Highlight {
  const base = {
    id: card.id,
    title: card.title,
    cover: card.cover,
    webUrl: titleUrl(card.id),
  };
  const [newest] = card.chapters;
  const reads = compactCount(Number(card.readers.replace(/,/g, "")));
  const kind = card.kind && `${Mark.Type} ${card.kind}`;

  if (style === "ranked") {
    const info: Pair[] = [
      { key: "Rank", value: card.rank && `#${card.rank}` },
      { key: "Readers", value: reads && `${Mark.Views} ${reads}` },
      { key: "Type", value: kind },
    ].filter((pair) => pair.value);
    return { ...base, info };
  }

  if (style === "detailed" || style === "finished") {
    const info: Pair[] = kind ? [{ key: "Type", value: kind }] : [];
    // No card names its status, but every title in this row has the same one.
    if (style === "finished") info.push({ key: "Status", value: `${Mark.Status} Completed` });
    const [heading, ...older] = card.chapters.map(({ label, age }) => ({
      key: label.replace(/^Ch\. /, "Chapter "),
      value: age,
    }));
    // A tile fits four rows under a heading, and a fifth pushes the title off it.
    info.push(...older.slice(0, 4 - info.length));
    const subtitle = heading && [heading.key, heading.value].filter(Boolean).join(" • ");
    return { ...base, ...(subtitle ? { subtitle } : {}), info };
  }

  const pill = firstFilled(reads && `${Mark.Views} ${reads}`, typePill(card.kind));
  const subtitle = [
    card.rank ? `#${card.rank}` : "",
    reads ? card.kind : "",
    newest?.label,
    newest?.age,
  ]
    .filter(Boolean)
    .join(" • ");
  return { ...base, ...(subtitle ? { subtitle } : {}), badge: toBadge(pill) };
}

export function shelfHighlight(shelf: Shelf): Highlight {
  const id = `${SHELF_PREFIX}${shelf.slug}`;
  return {
    id,
    title: shelf.title,
    cover: shelf.cover,
    ...(shelf.owner ? { subtitle: `By ${shelf.owner}` } : {}),
    badge: toBadge(titleCase(shelf.count)),
    webUrl: `${BASE_URL}/shelves/${shelf.slug}`,
    link: { request: { page: 1, listId: id } },
  };
}

/** The site writes its headings in sentence case; the rows here capitalise every word. */
function capitalise(heading: string): string {
  return heading.replace(/(^|\s)\p{Ll}/gu, (start) => start.toUpperCase());
}

export type HomeRow = { title: string; items: Highlight[] };

/**
 * The rows asked for that the page carries, by section id, under the heading each was given
 * there. The Popular rows share one heading, so those keep the name of their period.
 */
export function parseHome(html: string, sections: readonly HomeSection[]): Map<string, HomeRow> {
  const $ = loadPage(html);
  const rows = new Map<string, HomeRow>();
  for (const section of sections) {
    const root = $<Element, string>(section.selector)
      .filter((_, element) => section.heading?.test(text($(element).find("h2").first())) ?? true)
      .first();
    const items = [
      ...parseCards($, root).map((card) => toHighlight(card, section.tile)),
      ...parseShelves($, root).map(shelfHighlight),
    ];
    if (items.length > 0) {
      const heading = section.period ? "" : text(root.find("h2").first());
      rows.set(section.id, { title: capitalise(heading) || section.title, items });
    }
  }
  return rows;
}

export type Listing = { cards: Card[]; shelves: Shelf[]; isLastPage: boolean };

export function parseListing(html: string): Listing {
  const $ = loadPage(html);
  const problem = text($(".notice-error").first());
  if (problem) throw new Error(problem);
  const root = $("body");
  return {
    cards: parseCards($, root),
    shelves: parseShelves($, root),
    isLastPage: !hasNextPage($, "a[aria-label='Next page']"),
  };
}

function trackerIds(urls: readonly string[]): Record<string, string> {
  const ids: Record<string, string> = {};
  for (const url of urls) {
    const anilist = /anilist\.co\/manga\/(\d+)/.exec(url)?.[1];
    const mal = /myanimelist\.net\/manga\/(\d+)/.exec(url)?.[1];
    const mangaUpdates = /mangaupdates\.com/.test(url) ? mangaUpdatesId(url) : "";
    if (anilist) ids["anilist"] = anilist;
    if (mal) ids["mal"] = mal;
    if (mangaUpdates) ids["mangaupdates"] = mangaUpdates;
  }
  return ids;
}

function ratingOf(facts: readonly string[]): ContentRating {
  const said = facts.map((fact) => fact.toLowerCase());
  if (said.some((fact) => ["18+", "erotica", "pornographic"].includes(fact))) {
    return ContentRating.EXPLICIT;
  }
  // A safe title carries no rating badge.
  return said.includes("suggestive") ? ContentRating.SUGGESTIVE : ContentRating.SAFE;
}

/** The site files many long strips under Manga; a tag or the original language gives them away. */
function isStrip(facts: readonly string[], tags: readonly string[]): boolean {
  return (
    tags.some((tag) => /^(?:long ?strip|webtoons?)$/i.test(tag)) ||
    facts.some((fact) => /^(?:korean|chinese)/i.test(fact))
  );
}

/** Browse takes a genre or a tag by its name, so that is its id too. */
function toTag(name: string): Tag {
  return { id: name, title: name };
}

/** The names a list holds once each, whatever case they are repeated in. */
function distinct(names: readonly string[]): string[] {
  const seen = new Map<string, string>();
  for (const name of names)
    if (name && !seen.has(name.toLowerCase())) seen.set(name.toLowerCase(), name);
  return [...seen.values()];
}

export function parseContent(html: string, id: string): Content {
  const $ = loadPage(withoutChapters(html));
  const texts = (selector: string) =>
    $(selector)
      .toArray()
      .map((element) => text($(element)))
      .filter(Boolean);
  const title = text($("h1.series-title").first());
  if (!title) throw new Error("Webnex could not load this series.");

  const facts = texts(".series-badges > li");
  const fact = (pattern: RegExp) => facts.find((value) => pattern.test(value));
  const kind = fact(/^(?:manga|manhwa|manhua)$/i);
  const state = facts.find((value) => parseStatus(value) !== undefined);
  const status = parseStatus(state ?? "");

  // The details list stops at a dozen tags; the page's data has them all.
  const listed = /"genres":(\[[^\]]*\]),"tags":(\[[^\]]*\])/.exec(flightOf(html));
  const all = listed
    ? [listed[1]!, listed[2]!].flatMap((list) => JSON.parse(list) as string[])
    : texts(".detail-list a.chip:not(.detail-group)");

  const sections: AdditionalInfoSection[] = [];
  const shown = new Set<string>();
  for (const row of $(".detail-row").toArray()) {
    const label = text($(row).find(".detail-label").first());
    if (!/^(?:genres|themes|format|tags)$/i.test(label)) continue;
    const chips = $(row)
      .find("a.chip")
      .toArray()
      .map((chip) => text($(chip)));
    const names = distinct(
      label.toLowerCase() === "tags"
        ? [...chips, ...all.filter((name) => !shown.has(name.toLowerCase()))]
        : chips,
    );
    for (const name of names) shown.add(name.toLowerCase());
    if (names.length === 0) continue;
    sections.push(
      additionalInfo.tags.section({
        id: label.toLowerCase(),
        title: label,
        items: names.map((name) => additionalInfo.tags.item(toTag(name))),
      }),
    );
  }

  const links = $(".tracker-row a")
    .toArray()
    .flatMap((element) => {
      const url = $(element).attr("href") ?? "";
      const name = $(element).attr("title") ?? "";
      return url && name ? [{ id: url, title: name, url }] : [];
    });
  if (links.length > 0) {
    sections.push(
      additionalInfo.links.section({
        id: "links",
        title: "Links",
        items: links.map((link) => additionalInfo.links.item(link)),
      }),
    );
  }

  const info: Pair[] = [];
  const add = (key: string, value: string | undefined) => {
    if (value) info.push({ key, value });
  };
  // An unrated title shows a dash where its score goes.
  const score = Number.parseFloat(text($(".cover-score").first()));
  if (score > 0) {
    const votes = $(".cover-score").attr("title") ?? "";
    add("Rating", [`${Mark.Rating} ${score.toFixed(1)}`, votes].filter(Boolean).join(" • "));
  }
  const views = Number(text($(".series-stats strong").first()).replace(/,/g, ""));
  add("Views", compactCount(views) && `${Mark.Views} ${compactCount(views)}`);
  add("Type", kind && `${Mark.Type} ${titleCase(kind)}`);
  add("Status", state && `${Mark.Status} ${titleCase(state)}`);
  add("Chapters", text($(".cover-chapters strong").first()));
  add("Year", fact(/^\d{4}$/));
  add("Language", fact(/^(?:japanese|korean|chinese)/i));
  add("Demographic", fact(/^(?:shounen|shoujo|seinen|josei)$/i));
  add("Updated", text($(".series-stats time").first()));

  const cover = absoluteImage($(".series-top-cover img").first(), BASE_URL);
  const additionalCovers = $(".cover-stack-peek")
    .toArray()
    .map((element) => resolveUrl(imageSrc($(element)), BASE_URL))
    .filter((url) => url && url !== cover);
  const summary = $(".series-desc p")
    .toArray()
    .map((paragraph) => summaryOf($(paragraph)))
    .filter(Boolean)
    .join("\n\n");
  const creators = distinct(texts(".series-credits a"));
  const contentType = contentTypeOf(kind);
  const panel = panelMode({
    direction: isStrip(facts, all) ? "vertical" : "",
    ...(contentType === undefined ? {} : { type: contentType }),
  });
  const trackerInfo = trackerIds(links.map((link) => link.url));

  return {
    title,
    cover,
    ...(additionalCovers.length > 0 ? { additionalCovers } : {}),
    additionalTitles: distinct(texts(".series-alt-name")).filter((name) => name !== title),
    ...(summary ? { summary } : {}),
    ...(status === undefined ? {} : { status }),
    ...(contentType === undefined ? {} : { contentType }),
    ...(panel === undefined ? {} : { recommendedPanelMode: panel }),
    contentRating: ratingOf(facts),
    ...(creators.length > 0 ? { creators } : {}),
    tags: distinct(all).map(toTag),
    ...(info.length > 0 ? { info } : {}),
    ...(Object.keys(trackerInfo).length > 0 ? { trackerInfo } : {}),
    ...(sections.length > 0 ? { additionalInfo: sections } : {}),
    webUrl: titleUrl(id),
  };
}

/** What a chapter's page says about itself: where its pages are, and the title it belongs to. */
export function parseReader(html: string): {
  pagesUrl: string;
  titleId: string;
  message: string;
} {
  const $ = load(html);
  const flight = flightOf(html);
  return {
    pagesUrl: /"pagesUrl":"(\/[^"]+)"/.exec(flight)?.[1] ?? "",
    titleId: titleIdFrom(/"series":\{[^{}]*"href":"([^"]+)"/.exec(flight)?.[1]),
    message: clean($("section.state .notice-error, body > pre").first().text()),
  };
}
