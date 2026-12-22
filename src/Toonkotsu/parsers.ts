/* SPDX-License-Identifier: GPL-3.0-or-later */

import {
  additionalInfo,
  AdditionalInfoType,
  ContentRating,
  type AdditionalInfoSection,
  type Chapter,
  type Content,
  type Highlight,
  type Pair,
} from "@mana-app/types";

import {
  compactCount,
  contentTypeOf,
  firstFilled,
  mangaUpdatesId,
  Mark,
  panelMode,
  parseStatus,
  placeUnnumbered,
  statusPill,
  titleCase,
  toBadge,
  typePill,
} from "../common/index.ts";
import {
  BASE_URL,
  IMAGE_URL,
  STATUS_OPTIONS,
  TAG_GROUPS,
  TYPE_OPTIONS,
  chapterUrl,
  titleUrl,
  type Card,
  type ChapterEntry,
  type ChaptersResponse,
  type Editions,
  type SiteTag,
} from "./model.ts";

export type Display = { native: boolean; original: boolean };

/** What the reader's settings leave out of a list the site does not filter for them. */
export type Shown = {
  ratings: readonly string[];
  origins: readonly string[];
  tags: ReadonlySet<string>;
  publishers: ReadonlySet<string>;
};

/** The site reads any original language it does not name as a comic. */
function originOf(card: Card): string {
  const language = card.originalLanguage ?? "";
  return ["ja", "ko", "zh"].find((origin) => language.startsWith(origin)) ?? "en";
}

/** Cards flag erotica and pornographic titles alike as adult. */
export function allows(card: Card, shown: Shown): boolean {
  const rating = card.adult
    ? shown.ratings.includes("erotica") || shown.ratings.includes("pornographic")
    : shown.ratings.includes(card.suggestive ? "suggestive" : "safe");
  return (
    rating &&
    (shown.origins.length === TYPE_OPTIONS.length || shown.origins.includes(originOf(card))) &&
    !(card.tagNames ?? []).some((tag) => shown.tags.has(tag.toLowerCase())) &&
    !(card.publisher && shown.publishers.has(card.publisher))
  );
}

function contentRatingOf(card: Card): ContentRating {
  if (card.adult) return ContentRating.EXPLICIT;
  return card.suggestive ? ContentRating.SUGGESTIVE : ContentRating.SAFE;
}

function typeOf(card: Card): string {
  return TYPE_OPTIONS.find((option) => option.origin === originOf(card))?.kind ?? "";
}

function statusOf(card: Card): string {
  return (
    STATUS_OPTIONS.find((option) => option.id === card.status)?.title ?? titleCase(card.status)
  );
}

/** Covers are bare file names; an edition the reader did not choose stands in for a missing one. */
function coverUrl(card: Card, display: Display, editions = card.editions): string {
  const english = editions?.e ? `ed-e-${editions.e}.webp` : undefined;
  const original = editions?.o ? `ed-o-${editions.o}.webp` : undefined;
  const file = (display.original ? (original ?? english) : (english ?? original)) ?? card.cover;
  return file ? `${IMAGE_URL}/api/cover/${card.id}/${file}?s=512` : "";
}

function titleOf(card: Card, display: Display): string {
  return (display.native && card.native?.trim()) || card.title;
}

function ratingText(card: Card): string {
  return typeof card.rating === "number" && card.rating > 0
    ? `${Mark.Rating} ${card.rating.toFixed(1)}`
    : "";
}

/** A related title with its relation, unless the site's title already ends with it. */
function named(title: string, relation: string | undefined): string {
  if (!relation) return title;
  const label = `(${titleCase(relation)})`;
  return title.toLowerCase().endsWith(label.toLowerCase()) ? title : `${title} ${label}`;
}

/** A group as the reader sees it, an official one ticked rather than labelled. */
function groupName(name: string): string {
  return name.replace(/\s*\(official\)/gi, " ✓").trim();
}

function chapterLabel(entry: Pick<ChapterEntry, "number" | "title">): string {
  return entry.number == null ? entry.title?.trim() || "Oneshot" : `Ch. ${entry.number}`;
}

/** How far a title has got: its newest chapter where the list says, else how many it has. */
function progressOf(card: Card): string {
  if (card.latest?.label) return card.latest.label;
  if (!card.chapters) return "";
  return `${card.chapters} ${card.chapters === 1 ? "Chapter" : "Chapters"}`;
}

export type TileStyle = "hero" | "ranked" | "detailed" | "simple";

/**
 * A title as a row draws it. The hero and the plain rows take a pill, which then stays out
 * of the subtitle; the detailed rows draw info rows instead. The ranked row's info rows
 * describe the title, so its rating rides in the subtitle.
 */
export function toHighlight(
  card: Card,
  display: Display,
  style: TileStyle,
  latest?: ChapterEntry,
): Highlight {
  const rating = ratingText(card);
  const kind = typeOf(card);
  const state = statusOf(card);
  const reads = compactCount(card.follows);
  const progress = latest
    ? [chapterLabel(latest), latest.groups?.map(groupName).join(" & ")].filter(Boolean).join(" • ")
    : progressOf(card);

  const pill =
    style === "hero"
      ? firstFilled(rating, typePill(kind), statusPill(state))
      : firstFilled(
          rating,
          reads ? `${Mark.Views} ${reads}` : "",
          typePill(kind),
          statusPill(state),
        );

  const subtitle = (
    style === "hero"
      ? [pill === typePill(kind) ? "" : kind, progress]
      : style === "ranked"
        ? [progress, rating]
        : [progress]
  )
    .filter(Boolean)
    .join(" • ");

  const info: Pair[] = [];
  if (style === "ranked") {
    if (kind) info.push({ key: "Type", value: kind });
    if (state) info.push({ key: "Status", value: state });
    if (card.year) info.push({ key: "Year", value: String(card.year) });
    const genre = card.genres?.[0] ?? card.tagNames?.[0];
    if (genre) info.push({ key: "Genre", value: genre });
  } else {
    if (rating) info.push({ key: "Rating", value: rating });
    if (kind) info.push({ key: "Type", value: kind });
    if (state) info.push({ key: "Status", value: state });
    if (reads) info.push({ key: "Reads", value: `${Mark.Views} ${reads}` });
  }

  const detailed = style === "ranked" || style === "detailed";
  return {
    id: card.id,
    title: titleOf(card, display),
    cover: coverUrl(card, display),
    ...(subtitle ? { subtitle } : {}),
    contentRating: contentRatingOf(card),
    webUrl: titleUrl(card.id),
    ...(detailed ? { info } : { badge: toBadge(pill) }),
  };
}

/** The payload a page carries, which its scripts push in pieces that can end mid-row. */
export function embeddedFlight(html: string): string {
  let payload = "";
  for (const [, pushed] of html.matchAll(
    /<script[^>]*>self\.__next_f\.push\(([\s\S]*?)\)<\/script>/g,
  )) {
    const row: unknown = JSON.parse(pushed!);
    if (Array.isArray(row) && typeof row[1] === "string") payload += row[1];
  }
  return payload;
}

/**
 * The payload's rows, one `id:json` per line. A text row, `id:T<hex>,…`, is that many UTF-8
 * bytes with no newline after it, so the row that follows starts on the same line.
 */
export function parseFlight(payload: string): unknown[] {
  const rows = new Map<string, unknown>();
  let at = 0;
  while (at < payload.length) {
    const colon = payload.indexOf(":", at);
    if (colon < 0) break;
    const id = payload.slice(at, colon);
    if (payload[colon + 1] === "T") {
      const comma = payload.indexOf(",", colon);
      let left = Number.parseInt(payload.slice(colon + 2, comma), 16);
      at = comma + 1;
      const start = at;
      while (left > 0 && at < payload.length) {
        const code = payload.codePointAt(at)!;
        left -= code < 0x80 ? 1 : code < 0x800 ? 2 : code < 0x10000 ? 3 : 4;
        at += code < 0x10000 ? 1 : 2;
      }
      rows.set(id, payload.slice(start, at));
      continue;
    }
    const newline = payload.indexOf("\n", colon);
    const end = newline < 0 ? payload.length : newline;
    try {
      // A missing value is written as the string `$undefined`, which would read as a flag that is set.
      rows.set(
        id,
        JSON.parse(payload.slice(colon + 1, end), (_, value: unknown) =>
          value === "$undefined" ? undefined : value,
        ),
      );
    } catch {
      // A hint or module row, such as `:HL[…]` or `c0:I[…]`.
    }
    at = end + 1;
  }
  return resolved(rows);
}

/**
 * Every row with the rows it refers to put in place. A row names another as `$id`, or `$Lid`
 * for one streamed later, and the site's longer lists (staff, links) carry on in rows reached
 * only that way.
 */
function resolved(rows: ReadonlyMap<string, unknown>): unknown[] {
  const done = new Map<string, unknown>();
  const open = new Set<string>();
  const row = (id: string): unknown => {
    if (!done.has(id)) {
      open.add(id);
      done.set(id, walk(rows.get(id)));
      open.delete(id);
    }
    return done.get(id);
  };
  const walk = (value: unknown): unknown => {
    if (typeof value === "string") {
      const id = /^\$L?([0-9a-f]+)$/.exec(value)?.[1];
      return id !== undefined && rows.has(id) && !open.has(id) ? row(id) : value;
    }
    if (Array.isArray(value)) return value.map(walk);
    if (isNode(value)) {
      return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, walk(item)]));
    }
    return value;
  };
  return [...rows.keys()].map(row);
}

type Node = Record<string, unknown>;

function isNode(value: unknown): value is Node {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Every object in the payload that matches, in document order. */
function findAll(rows: readonly unknown[], matches: (node: Node) => boolean): Node[] {
  const found: Node[] = [];
  const visit = (value: unknown): void => {
    if (Array.isArray(value)) {
      value.forEach(visit);
    } else if (isNode(value)) {
      if (matches(value)) found.push(value);
      Object.values(value).forEach(visit);
    }
  };
  rows.forEach(visit);
  return found;
}

function find(rows: readonly unknown[], matches: (node: Node) => boolean): Node | undefined {
  return findAll(rows, matches)[0];
}

/** An element's text. Elements are `["$", type, key, props]`, and `$`-strings point elsewhere. */
function textOf(value: unknown): string {
  if (typeof value === "string") return value.startsWith("$") ? "" : value;
  if (typeof value === "number") return String(value);
  if (Array.isArray(value)) {
    return value[0] === "$"
      ? textOf((value[3] as Node | undefined)?.children)
      : value.map(textOf).join("");
  }
  return isNode(value) ? textOf(value["children"]) : "";
}

/** Each `[props]` of an element of this type under `value`. */
function elements(value: unknown, type: string): Node[] {
  const found: Node[] = [];
  const visit = (node: unknown): void => {
    if (!Array.isArray(node)) {
      if (isNode(node)) Object.values(node).forEach(visit);
      return;
    }
    if (node[0] === "$" && node[1] === type && isNode(node[3])) found.push(node[3]);
    node.forEach(visit);
  };
  visit(value);
  return found;
}

function links(section: Node | undefined): { href: string; label: string }[] {
  return elements(section, "a").flatMap((link) => {
    const href = typeof link["href"] === "string" ? link["href"] : "";
    const label = String(link["aria-label"] ?? "").replace(/\s*\(opens in a new tab\)$/, "");
    return /^https?:\/\//.test(href) ? [{ href, label: label || textOf(link) }] : [];
  });
}

/** The details list, keyed by its terms. A term appears twice, and only the first is whole. */
/**
 * A details value's text. The site sets some values as text followed by a second part in its
 * own element ("40 Volumes (Ongoing)" then "362 Chapters (Ongoing)") and spaces them with CSS,
 * so the two are kept apart here.
 */
function valueOf(value: unknown): string {
  if (!Array.isArray(value) || value[0] === "$") {
    return isNode(value) || (Array.isArray(value) && value[0] === "$")
      ? valueOf(isNode(value) ? value["children"] : (value[3] as Node | undefined)?.["children"])
      : textOf(value);
  }
  return value.reduce<string>((text, part, index) => {
    const next = valueOf(part);
    const apart =
      index > 0 && typeof value[index - 1] === "string" && Array.isArray(part) && /\S$/.test(text);
    return next ? `${text}${apart ? " • " : ""}${next}` : text;
  }, "");
}

function details(rows: readonly unknown[]): Map<string, string> {
  const result = new Map<string, string>();
  for (const row of rows) {
    const terms = elements(row, "dt").map(textOf);
    const values = elements(row, "dd").map(valueOf);
    terms.forEach((term, index) => {
      const value = values[index]?.trim();
      if (term && value && !result.has(term)) result.set(term, value);
    });
  }
  return result;
}

function trackers(urls: readonly string[]): Record<string, string> {
  const result: Record<string, string> = {};
  for (const url of urls) {
    const anilist = /anilist\.co\/manga\/(\d+)/.exec(url)?.[1];
    const mal = /myanimelist\.net\/manga\/(\d+)/.exec(url)?.[1];
    const mangaUpdates = /mangaupdates\.com/.test(url) ? mangaUpdatesId(url) : "";
    if (anilist) result["anilist"] = anilist;
    if (mal) result["mal"] = mal;
    if (mangaUpdates) result["mangaupdates"] = mangaUpdates;
  }
  return result;
}

/** The site's rule for showing a rated tag, where 1 is suggestive and 2 is adult. */
export function showsRated(rated: number, ratings: readonly string[]): boolean {
  return (
    (rated < 2 || ratings.includes("erotica") || ratings.includes("pornographic")) &&
    (rated < 1 || ratings.includes("suggestive"))
  );
}

type DetailedTag = { name: string; spoiler?: boolean; rated?: number };

/** The rows the details list adds to what the card already says, under the site's names. */
const DETAIL_ROWS = [
  "First published",
  "In its country",
  "Original publisher",
  "English publisher",
  "Magazine",
  "Adapted from",
];

export type ContentOptions = {
  display: Display;
  ratings: readonly string[];
  spoilers: boolean;
  tags: readonly SiteTag[];
  shown: Shown;
};

export function parseContent(payload: string, contentId: string, options: ContentOptions): Content {
  const rows = parseFlight(payload);
  // The title's own card points elsewhere in the payload for its credits; this is the copy
  // that carries them. The site answers a title it does not have with its error page.
  const card = find(rows, (node) => node["id"] === contentId && Array.isArray(node["authors"])) as
    | Card
    | undefined;
  if (!card) throw new Error("Toonkotsu did not return this title.");

  const { display } = options;
  // The title's state appears more than once, and only one copy carries its rank.
  const states = findAll(
    rows,
    (node) => node["id"] === contentId && typeof node["contentRating"] === "string",
  );
  const state = states.find((node) => isNode(node["rank"])) ?? states[0];
  const editions = find(
    rows,
    (node) => node["mangaId"] === contentId && isNode(node["editions"]),
  )?.["editions"] as Editions | undefined;
  const summary = find(
    rows,
    (node) => Object.keys(node).length === 1 && typeof node["text"] === "string",
  );
  const detailed = (find(
    rows,
    (node) =>
      Array.isArray(node["tags"]) && isNode(node["tags"][0]) && "spoiler" in node["tags"][0],
  )?.["tags"] ?? []) as DetailedTag[];
  const facts = details(rows);
  const sectioned = (label: string) => find(rows, (node) => node["aria-label"] === label);

  const title = titleOf(card, display);
  // Each name is the last of its row's spans, after the one holding its language's flag.
  const names = elements(sectioned("Also known as"), "li").map((item) => {
    const spans = elements(item, "span");
    return textOf(spans[spans.length - 1]?.["children"]);
  });
  const additionalTitles = [
    ...new Set(
      [card.title, card.native, card.altTitle, ...names].map((name) => name?.trim() ?? ""),
    ),
  ].filter((name) => name && name !== title);

  const tagNames = [
    ...new Map((card.tagNames ?? []).map((tag) => [tag.toLowerCase(), tag])).values(),
  ];
  const contentType = contentTypeOf(originOf(card)) ?? contentTypeOf("comic");
  const status = parseStatus(card.status ?? "");
  const rated = String(state?.["contentRating"] ?? "");
  const contentRating =
    rated === "erotica" || rated === "pornographic"
      ? ContentRating.EXPLICIT
      : rated === "suggestive"
        ? ContentRating.SUGGESTIVE
        : rated
          ? ContentRating.SAFE
          : contentRatingOf(card);

  const info: Pair[] = [];
  const rating = ratingText(card);
  if (rating) info.push({ key: "Rating", value: rating });
  const rank = state?.["rank"] as { place?: number } | undefined;
  if (rank?.place) info.push({ key: "Rank", value: `#${rank.place.toLocaleString("en-US")}` });
  const reads = compactCount(card.follows);
  if (reads) info.push({ key: "Reads", value: `${Mark.Views} ${reads}` });
  if (card.chapters) info.push({ key: "Chapters", value: String(card.chapters) });
  if (card.year) info.push({ key: "Year", value: String(card.year) });
  for (const term of DETAIL_ROWS) {
    const value = facts.get(term);
    if (value) info.push({ key: titleCase(term.toLowerCase()), value });
  }

  // The site's other scores, each with its count or rank where it gives one.
  const scores = sectioned("Scores");
  const sites = elements(scores, "dt").map(textOf);
  elements(scores, "dd").forEach((cell, index) => {
    const parts = ((cell["children"] ?? []) as unknown[]).map(textOf).filter(Boolean);
    const site = sites[index]?.trim();
    if (site && parts[0]) {
      info.push({
        key: site,
        value: [`${Mark.Rating} ${parts[0]}`, ...parts.slice(1)].join(" • "),
      });
    }
  });

  const sections: AdditionalInfoSection[] = [];

  // Related titles, more by the author, similar titles and more on the publisher, in the
  // site's order and first, as the site shows them under the summary. An item carries no
  // subtitle, so a related title's relation goes in its name.
  const related = find(rows, (node) => Array.isArray(node["groups"]) && "collections" in node);
  for (const group of (related?.["groups"] ?? []) as {
    key?: string;
    label?: string;
    items?: { manga?: Card; relation?: string }[];
  }[]) {
    const items = (group.items ?? []).filter(
      (item): item is { manga: Card; relation?: string } =>
        Boolean(item.manga?.id) && allows(item.manga!, options.shown),
    );
    if (items.length === 0) continue;
    sections.push(
      additionalInfo.highlights.section({
        id: `related-${group.key ?? group.label}`,
        title: group.label ?? "Similar titles",
        hasMore: false,
        items: items.map(({ manga, relation }) =>
          additionalInfo.highlights.item({
            type: AdditionalInfoType.Highlights,
            id: manga.id,
            title: named(titleOf(manga, display), relation),
            cover: coverUrl(manga, display),
            contentRating: contentRatingOf(manga),
            webUrl: titleUrl(manga.id),
          }),
        ),
      }),
    );
  }

  const tagSection = (id: string, sectionTitle: string, tags: readonly string[]) => {
    if (tags.length === 0) return;
    sections.push(
      additionalInfo.tags.section({
        id,
        title: sectionTitle,
        items: tags.map((tag) => additionalInfo.tags.item({ id: tag, title: tag })),
      }),
    );
  };
  const groups = new Map(options.tags.map((tag) => [tag.name.toLowerCase(), tag.group]));
  for (const group of TAG_GROUPS) {
    tagSection(
      group.id,
      group.title,
      tagNames.filter((tag) => groups.get(tag.toLowerCase()) === group.id),
    );
  }
  tagSection(
    "detailed",
    "Detailed Tags",
    detailed
      .filter(
        (tag) => (options.spoilers || !tag.spoiler) && showsRated(tag.rated ?? 0, options.ratings),
      )
      .map((tag) => tag.name),
  );

  // A character's row is its picture, its name and its native name; a staff row's last span
  // is the role. Portraits are served by the site itself, not its image host.
  const people = (label: string) =>
    elements(sectioned(label), "li").flatMap((item, index) => {
      // Only the innermost spans, since an outer one holds the name and the native name together.
      const spans = elements(item, "span")
        .filter((span) => elements(span["children"], "span").length === 0)
        .map((span) => textOf(span["children"]).trim())
        .filter(Boolean);
      const name = textOf(elements(item, "a")[0]?.["children"]).trim() || spans[0] || "";
      const detail = spans[spans.length - 1];
      const portrait = elements(item, "img")[0]?.["src"];
      return name
        ? [
            {
              id: `${index}-${name}`,
              title: name,
              ...(detail && detail !== name ? { subtitle: detail } : {}),
              ...(typeof portrait === "string" ? { image: `${BASE_URL}${portrait}` } : {}),
            },
          ]
        : [];
    });
  const characters = people("Characters");
  if (characters.length > 0) {
    sections.push(
      additionalInfo.characters.section({
        id: "characters",
        title: "Characters",
        hasMore: false,
        items: characters.map((character) => additionalInfo.characters.item(character)),
      }),
    );
  }
  const staff = people("Staff");
  if (staff.length > 0) {
    sections.push(
      additionalInfo.staff.section({
        id: "staff",
        title: "Staff",
        hasMore: false,
        items: staff.map((person) => additionalInfo.staff.item(person)),
      }),
    );
  }

  // The trackers the site links first, then the places to read and the rest.
  const trackerLinks = links(find(rows, (node) => node["data-links"] === "trackers"));
  const allLinks = [
    ...new Map(
      [...trackerLinks, ...links(find(rows, (node) => node["data-links"] === "places"))].map(
        (link) => [link.href, link],
      ),
    ).values(),
  ];
  if (allLinks.length > 0) {
    sections.push(
      additionalInfo.links.section({
        id: "links",
        title: "Links",
        items: allLinks.map((link) =>
          additionalInfo.links.item({ id: link.href, title: link.label, url: link.href }),
        ),
      }),
    );
  }

  const creators = [...new Set([...(card.authors ?? []), ...(card.artists ?? [])])];
  const panel = panelMode({ type: contentType, tags: tagNames });
  const tracked = trackers(trackerLinks.map((link) => link.href));
  const synopsis = typeof summary?.["text"] === "string" ? summary["text"].trim() : "";

  return {
    title,
    cover: coverUrl(card, display, editions ?? card.editions),
    ...(synopsis ? { summary: synopsis } : {}),
    additionalTitles,
    tags: tagNames.map((tag) => ({ id: tag, title: tag })),
    ...(status === undefined ? {} : { status }),
    ...(contentType === undefined ? {} : { contentType }),
    ...(panel === undefined ? {} : { recommendedPanelMode: panel }),
    contentRating,
    ...(creators.length > 0 ? { creators } : {}),
    ...(info.length > 0 ? { info } : {}),
    ...(Object.keys(tracked).length > 0 ? { trackerInfo: tracked } : {}),
    ...(sections.length > 0 ? { additionalInfo: sections } : {}),
    webUrl: titleUrl(contentId),
  };
}

/** A group's name as the site's block list matches it, without its official mark. */
function groupKey(name: string): string {
  return name
    .trim()
    .toLowerCase()
    .replace(/\s*(?:\(official\)|✓)$/, "")
    .trim();
}

/** Groups picked from the site's list, whole, and the ones typed in, comma separated. */
export function blockedGroupKeys(picked: readonly string[], typed: string): Set<string> {
  return new Set([...picked, ...typed.split(",")].map(groupKey).filter(Boolean));
}

/** As on the site: hidden only when every credit is blocked, a joint credit when all of it is. */
export function isBlocked(
  entry: Pick<ChapterEntry, "groups">,
  blocked: ReadonlySet<string>,
): boolean {
  const groups = entry.groups ?? [];
  return (
    blocked.size > 0 &&
    groups.length > 0 &&
    groups.every(
      (group) =>
        blocked.has(groupKey(group)) ||
        group.split(" & ").every((part) => blocked.has(groupKey(part))),
    )
  );
}

export type ChapterOptions = {
  blocked: ReadonlySet<string>;
  deduplicate: boolean;
  /** Add each chapter's uploads that the site leaves out of its list, after the listed one. */
  hidden: boolean;
};

/**
 * The list newest first, one row per group and chapter as the site lists it, in its own
 * reading order. Deduplicating keeps the upload the site shows first for each chapter, or
 * another group's when that one is blocked; unnumbered chapters all stay. Hidden uploads
 * follow the listed one they belong to.
 */
export function parseChapters(response: ChaptersResponse, options: ChapterOptions): Chapter[] {
  const reset = response.numbersReset === true;
  const kept: ChapterEntry[] = [];
  const slots = new Map<string, number>();
  for (const entry of response.chapters ?? []) {
    if (isBlocked(entry, options.blocked)) continue;
    if (!options.deduplicate || entry.number == null) {
      kept.push(entry);
      continue;
    }
    // Numbering that restarts each volume repeats a number across volumes.
    const slot = reset ? `${entry.volume ?? ""}|${entry.number}` : entry.number;
    const position = slots.get(slot);
    if (position === undefined) {
      slots.set(slot, kept.length);
      kept.push(entry);
    } else if (kept[position]!.alt && !entry.alt) {
      kept[position] = entry;
    }
  }

  // A hidden upload is known only by its id, so it borrows its chapter's number and label.
  const listed = new Set((response.chapters ?? []).map((entry) => entry.id));
  const hidden = new Set<string>();
  const rows = options.hidden
    ? kept.flatMap((entry) => [
        entry,
        ...(entry.also ?? [])
          .filter((id) => !listed.has(id) && !hidden.has(id))
          .map((id) => {
            hidden.add(id);
            return { ...entry, id, groups: [] };
          }),
      ])
    : kept;

  const placed = rows.map((entry) => {
    const number = Number.parseFloat(entry.number ?? "");
    return {
      entry,
      number: Number.isFinite(number) ? number : 0,
      numbered: Number.isFinite(number),
    };
  });
  placeUnnumbered(placed);

  return placed
    .map(({ entry, number }, index): Chapter => {
      const volume = Number.parseFloat(String(entry.volume ?? ""));
      const label = [Number.isFinite(volume) ? `Vol. ${entry.volume}` : "", chapterLabel(entry)]
        .filter(Boolean)
        .join(" ");
      const named =
        entry.number != null && entry.title?.trim() ? `${label} - ${entry.title.trim()}` : label;
      const groups = (entry.groups ?? []).join(" & ");
      const date = entry.date ?? entry.added;
      return {
        chapterId: entry.id,
        title: named,
        number,
        index,
        ...(Number.isFinite(volume) ? { volume } : {}),
        date: date ? new Date(date) : new Date(0),
        language: "en",
        webUrl: chapterUrl(entry.id),
        ...(hidden.has(entry.id)
          ? { provider: { id: "hidden", name: "Hidden Upload" } }
          : groups
            ? { provider: { id: groups.toLowerCase(), name: groupName(groups) } }
            : {}),
      };
    })
    .reverse();
}
