/* SPDX-License-Identifier: GPL-3.0-or-later */

import type { Cheerio, CheerioAPI } from "cheerio";
import type { AnyNode, Element } from "domhandler";
import {
  ContentRating,
  ContentType,
  DefinedLanguages,
  additionalInfo,
  type Chapter,
  type Content,
  type Highlight,
  type Pair,
  type SectionStyle,
  type Tag,
} from "@mana-app/types";

import {
  Mark,
  clean,
  contentTypeOf,
  escapeHtml,
  firstFilled,
  isDetailedStyle,
  panelMode,
  parseStatus,
  placeUnnumbered,
  resolveUrl,
  statusPill,
  subtitleOf,
  text,
  titleCase,
  toBadge,
  typePill,
} from "../../common/index.ts";
import type { Card, ChapterLine, ChapterRow, Details } from "./model.ts";

/** A tile fits four rows under a heading, and a fifth pushes the title off it. */
const TILE_ROWS = 4;

/** Reader shorthand, "ml" being male lead, that the sites' own genre lists show in capitals. */
const INITIALISMS = new Set(["fl", "jk", "mc", "ml", "sf"]);

/** A genre as the site shows it. Some arrive in lower case and get their capitals from CSS. */
export function genreName(raw: string): string {
  const name = clean(raw).replace(/^,\s*|\s*,$/g, "");
  if (/\p{Lu}/u.test(name)) return name;
  return name.replace(/(^|[\s/(])([\p{L}\d]+)/gu, (_, before: string, word: string) =>
    INITIALISMS.has(word)
      ? before + word.toUpperCase()
      : before + word.charAt(0).toUpperCase() + word.slice(1),
  );
}

/** Genres once each, whatever case one is repeated in, under the id search takes. */
export function toTags(genres: readonly { id: string; name: string }[]): Tag[] {
  const tags = new Map<string, Tag>();
  for (const { id, name } of genres) {
    const title = genreName(name);
    const key = title.toLowerCase();
    if (title && !tags.has(key)) tags.set(key, { id, title });
  }
  return [...tags.values()];
}

/** The people a credit names. */
export function names(credit: string): string[] {
  return [
    ...new Set(
      credit
        .split(/[,&/]/)
        .map((name) => name.trim())
        .filter(Boolean),
    ),
  ];
}

/** Everything the page has that matches, as text. */
export function textsOf($: CheerioAPI, nodes: Cheerio<AnyNode>): string[] {
  return nodes
    .toArray()
    .map((node) => text($(node)))
    .filter(Boolean);
}

function ratingOf(genres: readonly string[], adult: boolean): ContentRating {
  if (adult) return ContentRating.EXPLICIT;
  const said = genres.map((genre) => genre.toLowerCase());
  if (said.some((genre) => /^(?:adult|hentai)$|^smut|18\+/.test(genre))) {
    return ContentRating.EXPLICIT;
  }
  return said.some((genre) => genre === "ecchi" || genre === "mature")
    ? ContentRating.SUGGESTIVE
    : ContentRating.SAFE;
}

/**
 * A title as a row draws it. A detailed row puts the newest chapter in its heading and the
 * rest in info rows; elsewhere the pill takes the best thing the site says about the title
 * and the line beneath takes what is left.
 */
export function toHighlight(card: Card, style: SectionStyle, webUrl: string): Highlight {
  const base = { id: card.id, title: card.title, cover: card.cover, webUrl };
  const [newest, ...older] = card.chapters ?? [];
  // A chapter's name would fill the tile, and its page shows it.
  const label = (line: ChapterLine | undefined) =>
    line
      ? `${line.locked ? `${Mark.Locked} ` : ""}${/^chapter\s+[\d.]*\d/i.exec(line.label)?.[0] ?? line.label}`
      : "";

  if (isDetailedStyle(style)) {
    const info: Pair[] = [
      { key: "Updated", value: newest?.age ?? "" },
      { key: "Type", value: card.type ? `${Mark.Type} ${titleCase(card.type)}` : "" },
      { key: "Status", value: card.status ? `${Mark.Status} ${titleCase(card.status)}` : "" },
      ...older.map((line) => ({ key: label(line), value: line.age })),
    ].filter((pair) => pair.value);
    return {
      ...base,
      ...(newest ? { subtitle: label(newest) } : {}),
      info: info.slice(0, TILE_ROWS),
    };
  }

  const type = typePill(card.type);
  const pill = firstFilled(
    card.score && `${Mark.Rating} ${card.score}`,
    card.rank,
    card.discount,
    type,
    statusPill(card.status),
  );
  const subtitle = subtitleOf(
    label(newest),
    card.reviews,
    pill === type ? "" : type,
    pill === statusPill(card.status) ? "" : titleCase(card.status),
    ...(card.genres ?? []).map(genreName),
  );
  return { ...base, ...(subtitle ? { subtitle } : {}), badge: toBadge(pill) };
}

export function toContent(details: Details, webUrl: string, adult: boolean): Content {
  const { title, cover, summary, type, status, tags, authors, artists } = details;
  const contentType = contentTypeOf(type);
  const state = parseStatus(status);
  const strips = /webtoon|mangatoon/i.test(type);
  const panel =
    contentType === ContentType.NOVEL
      ? undefined
      : panelMode({
          direction: strips ? "vertical" : "",
          ...(contentType === undefined ? {} : { type: contentType }),
          tags: tags.map((tag) => tag.title),
        });

  const people = new Map<string, string[]>();
  for (const [role, credited] of [
    ["Author", authors],
    ["Artist", artists],
  ] as const) {
    for (const name of credited) people.set(name, [...(people.get(name) ?? []), role]);
  }

  const info: Pair[] = [
    { key: "Type", value: type && `${Mark.Type} ${titleCase(type)}` },
    { key: "Status", value: status && `${Mark.Status} ${titleCase(status)}` },
    ...(details.facts ?? []),
  ].filter((pair) => pair.value);
  const otherTitles = (details.otherTitles ?? []).filter((name) => name !== title);

  return {
    title,
    cover,
    webUrl,
    ...(otherTitles.length > 0 ? { additionalTitles: otherTitles } : {}),
    ...(summary ? { summary } : {}),
    ...(state === undefined ? {} : { status: state }),
    ...(contentType === undefined ? {} : { contentType }),
    ...(panel === undefined ? {} : { recommendedPanelMode: panel }),
    contentRating: ratingOf(
      [...tags.map((tag) => tag.title), ...(details.hiddenGenres ?? [])],
      adult,
    ),
    tags,
    ...(info.length > 0 ? { info } : {}),
    ...(people.size > 0 ? { creators: [...people.keys()] } : {}),
    ...(people.size > 0
      ? {
          additionalInfo: [
            additionalInfo.staff.section({
              id: "staff",
              title: "Staff",
              hasMore: false,
              items: [...people].map(([name, roles]) =>
                additionalInfo.staff.item({ id: name, title: name, subtitle: roles.join(", ") }),
              ),
            }),
          ],
        }
      : {}),
  };
}

/** A chapter's number and its whole label, with the name set off the same way on every site. */
function readLabel(raw: string): { number: number | undefined; title: string } {
  const label = clean(raw);
  const match = /^chapter\s*(\d+(?:\.\d+)?)(?![\d.])\s*[-:\u2013\u2014]*\s*(.*)$/i.exec(label);
  if (!match) return { number: undefined, title: label || "Oneshot" };
  const [, number = "", name = ""] = match;
  return {
    number: Number.parseFloat(number),
    title: `Chapter ${number}${name ? ` - ${name}` : ""}`,
  };
}

/** The chapter list, newest first as every one of these sites has it. */
export function toChapters(
  rows: readonly ChapterRow[],
  hideLocked: boolean,
  webUrl: (id: string) => string,
): Chapter[] {
  const chapters = new Map(
    rows
      .filter((row) => row.id && !(hideLocked && row.locked))
      .map((row) => [row.id, row] as const),
  );
  const ordered = [...chapters.values()].reverse().map((row) => {
    const { number, title } = readLabel(row.label);
    return { row, title, number: number ?? 0, numbered: number !== undefined };
  });
  placeUnnumbered(ordered);
  return ordered
    .map(({ row, title, number }, index) => ({
      chapterId: row.id,
      number,
      index,
      title: `${row.locked ? `${Mark.Locked} ` : ""}${title}`,
      date: row.date ?? new Date(0),
      language: DefinedLanguages.ENGLISH,
      webUrl: webUrl(row.id),
      ...(row.thumbnail ? { thumbnail: row.thumbnail } : {}),
    }))
    .reverse();
}

const PLAIN_TAGS = new Set("p br b strong i em u s h1 h2 h3 h4 ul ol li blockquote hr".split(" "));

/** A chapter's prose with its plain markup and pictures, and none of the site's own. */
export function proseOf($: CheerioAPI, nodes: Cheerio<AnyNode>, siteUrl: string): string {
  const written = (node: AnyNode): string => {
    if (node.type === "text") return escapeHtml(node.data);
    if (node.type !== "tag") return "";
    const element = node as Element;
    if (element.name === "svg" || element.name === "button") return "";
    if (element.name === "img") {
      const source = resolveUrl(
        element.attribs["data-src"] ?? element.attribs["src"] ?? "",
        siteUrl,
      );
      return source ? `<img src="${escapeHtml(source)}">` : "";
    }
    const inside = element.children.map(written).join("");
    if (!PLAIN_TAGS.has(element.name)) return inside;
    return element.name === "br" || element.name === "hr"
      ? `<${element.name}>`
      : `<${element.name}>${inside}</${element.name}>`;
  };
  return nodes.toArray().map(written).join("\n").trim();
}
