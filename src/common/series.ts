/* SPDX-License-Identifier: GPL-3.0-or-later */

import type { Cheerio } from "cheerio";
import type { AnyNode, Element } from "domhandler";
import {
  AdditionalInfoType,
  ContentRating,
  ContentType,
  DefinedLanguages,
  additionalInfo,
  type AdditionalInfoSection,
  type Chapter,
  type Content,
  type Highlight,
  type Pair,
  SectionStyle,
  type Tag,
} from "@mana-app/types";

import { escapeHtml } from "./books.ts";
import { placeUnnumbered } from "./chapters.ts";
import {
  Mark,
  shortChapter,
  subtitleOf,
  tileText,
  titleCase,
  type TileFact,
} from "./highlights.ts";
import { relativeTime } from "./dates.ts";
import { clean, parseStatus } from "./html.ts";
import { contentTypeOf, panelMode } from "./reading.ts";
import { isDetailedStyle } from "./sections.ts";
import { resolveUrl } from "./urls.ts";

/**
 * How a series looks in the app, whatever site it came from. A template reads its site into
 * the types here, and they are drawn the same way for all of them.
 */

export type ChapterLine = { label: string; age: string; locked: boolean };

/** A title as a listing or a home row shows it. */
export type Card = {
  id: string;
  title: string;
  cover: string;
  type?: string;
  /** Filed among the site's novels, where a type such as Fanfiction does not say so. */
  novel?: boolean;
  status?: string;
  genres?: string[];
  score?: string;
  /** What the site counts, short enough for a tile. */
  views?: string;
  likes?: string;
  follows?: string;
  reads?: string;
  comments?: string;
  discount?: string;
  rank?: string;
  /** How many chapters it has, such as `173 Chapters`. */
  count?: string;
  /** Something the site says that the house order has no place for, such as the author. */
  note?: string;
  chapters?: ChapterLine[];
  /** How long ago it was updated, where no chapter of it is shown to say so. */
  updated?: string;
  /** The site marks it as adult. */
  adult?: boolean;
  /** Where the site rates each title itself. */
  contentRating?: ContentRating | undefined;
};

/** The newest chapter by itself, for a list that names no others. */
export function newestOnly(label: string | undefined, at?: Date): ChapterLine[] {
  return label ? [{ label, age: relativeTime(at), locked: false }] : [];
}

export type Listing = { cards: Card[]; isLastPage: boolean };

/** A row of a title's chapter list, before it is numbered. */
export type ChapterRow = {
  id: string;
  label: string;
  date: Date | undefined;
  locked: boolean;
  thumbnail?: string;
  /** Who put the chapter up, where a title has them from several groups. */
  group?: string;
};

export type Details = {
  title: string;
  cover: string;
  summary: string;
  authors: string[];
  artists: string[];
  type: string;
  status: string;
  tags: Tag[];
  /** Genres the page names without showing them, which still say who a title is for. */
  hiddenGenres?: string[];
  otherTitles?: string[];
  facts?: Pair[];
  /** Titles the site sets beside this one, under the site's own heading. */
  related?: { title: string; cards: readonly Card[] };
};

/** A tile fits four rows under a heading, and a fifth pushes the title off it. */
const TILE_ROWS = 4;

/** A third genre wraps, which pushes the tile out of its row. */
const TILE_GENRES = 2;

/** A chapter's label, in the languages the sources are in and with the words sites cut short. */
const CHAPTER =
  /^(?:vol(?:ume|\.)?\s*(\d+(?:\.\d+)?)\s*[-:,.]?\s*)?(chapter|chapitre|chap|ch|episode|ep)\.?\s*:?\s*(\d+(?:\.\d+)?)(?!\.?\d)\s*[-:.|\u00b7\u2013\u2014]*\s*(.*)$/i;

const WHOLE_WORDS: Record<string, string> = { ch: "Chapter", chap: "Chapter", ep: "Episode" };

/** Reader shorthand, "ml" being male lead, which sites show in capitals. */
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

/** A title's other names, parted by whatever the site parts them with. */
export function otherNames(raw: string): string[] {
  // Commas are also part of names, so they only part them where nothing else does.
  const marks = /[\n\u2022|;]|\s\/|\/\s/;
  return raw
    .split(marks.test(raw) ? marks : /,\s/)
    .map(clean)
    .filter((name) => name && !/^(?:unknown|updating|n\/a|-)$/i.test(name));
}

function ratingOf(genres: readonly string[], adult: boolean): ContentRating {
  if (adult) return ContentRating.EXPLICIT;
  const said = genres.map((genre) => genre.toLowerCase());
  if (said.some((genre) => /^(?:adult|hentai|\u00e9?e?rotique)$|^smut|18\+/.test(genre))) {
    return ContentRating.EXPLICIT;
  }
  return said.some((genre) => genre === "ecchi" || genre === "mature")
    ? ContentRating.SUGGESTIVE
    : ContentRating.SAFE;
}

/** A title without its locked chapters. */
export function readable(card: Card): Card {
  const chapters = card.chapters?.filter(({ locked }) => !locked);
  if (!chapters || chapters.length === card.chapters?.length) return card;
  const updated = card.chapters?.[0]?.age;
  return { ...card, chapters, ...(updated ? { updated } : {}) };
}

/**
 * A title as a row draws it. A detailed row puts the newest chapter in its heading and the rest
 * in info rows: a list of new chapters opens with when each was added, and any other row with what
 * readers make of a title. Elsewhere the pill and the line beneath share what there is, in
 * the house order.
 */
export function toHighlight(
  card: Card,
  style: SectionStyle,
  webUrl: string,
  lead?: TileFact,
): Highlight {
  const { contentRating } = card;
  const base = {
    id: card.id,
    title: card.title,
    cover: card.cover,
    webUrl,
    ...(contentRating === undefined ? {} : { contentRating }),
  };
  const [newest, ...older] = card.chapters ?? [];
  // A chapter's name would fill the tile, and its page shows it.
  const label = (line: ChapterLine | undefined) =>
    line
      ? shortChapter(`${line.locked ? `${Mark.Locked} ` : ""}${readLabel(line.label).short}`)
      : "";
  const genres = (card.genres ?? []).map(genreName).filter(Boolean);
  const updated = newest?.age || card.updated || "";

  if (isDetailedStyle(style)) {
    const marked = (mark: string, value = "") =>
      value && !value.startsWith(mark) ? `${mark} ${value}` : value;
    const about: Pair[] = [
      { key: "Type", value: marked(Mark.Type, titleCase(card.type)) },
      { key: "Status", value: marked(Mark.Status, titleCase(card.status)) },
    ];
    const measured: Pair[] = [
      { key: "Rating", value: marked(Mark.Rating, card.score) },
      { key: "Views", value: marked(Mark.Views, card.views) },
      { key: "Likes", value: marked(Mark.Likes, card.likes) },
      { key: "Follows", value: marked(Mark.Likes, card.follows) },
      { key: "Reads", value: marked(Mark.Views, card.reads) },
      { key: "Comments", value: marked(Mark.Comments, card.comments) },
    ].filter((pair) => pair.value);
    const when: Pair = { key: "Updated", value: updated };
    const lists =
      style === SectionStyle.DetailedVerticalListGrouped ||
      style === SectionStyle.DetailedVerticalList;
    const measuredFirst = card.rank || (!lists && measured.length > 0);
    const rest: Pair[] = [
      { key: "Chapters", value: newest ? (card.count ?? "").replace(/\s*chapters?$/i, "") : "" },
      { key: "Genres", value: genres.slice(0, TILE_GENRES).join(", ") },
    ];
    const info = (
      measuredFirst
        ? [...measured, ...about, when, ...rest]
        : [
            when,
            ...about,
            ...older.map((line) => ({ key: label(line), value: line.age })),
            ...measured,
            ...rest,
          ]
    ).filter((pair) => pair.value);
    const heading = subtitleOf(label(newest) || card.count, card.rank);
    return { ...base, ...(heading ? { subtitle: heading } : {}), info: info.slice(0, TILE_ROWS) };
  }

  const { score, views, likes, follows, reads, comments, count, type, status, note } = card;
  const facts = {
    chapter: label(newest),
    ...(count ? { chapters: count } : {}),
    ...(score ? { rating: score } : {}),
    ...(views ? { views } : {}),
    ...(likes ? { likes } : {}),
    ...(follows ? { follows } : {}),
    ...(reads ? { reads } : {}),
    ...(comments ? { comments } : {}),
    ...(type ? { type } : {}),
    ...(status ? { status } : {}),
    genres,
    ...(note ? { note } : {}),
    updated,
  };
  const pill = card.rank || (score ? "" : card.discount);
  return { ...base, ...tileText(facts, { pill, lead }) };
}

export function toContent(
  details: Details,
  titleUrl: (id: string) => string,
  id: string,
  adult: boolean,
): Content {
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

  const related = details.related?.cards.filter((card) => card.id !== id) ?? [];
  const sections: AdditionalInfoSection[] = [
    ...(related.length > 0
      ? [
          additionalInfo.highlights.section({
            id: "related",
            title: details.related!.title,
            hasMore: false,
            items: related.map((card) =>
              additionalInfo.highlights.item({
                type: AdditionalInfoType.Highlights,
                id: card.id,
                title: card.title,
                cover: card.cover,
                webUrl: titleUrl(card.id),
              }),
            ),
          }),
        ]
      : []),
    ...(people.size > 0
      ? [
          additionalInfo.staff.section({
            id: "staff",
            title: "Staff",
            hasMore: false,
            items: [...people].map(([name, roles]) =>
              additionalInfo.staff.item({ id: name, title: name, subtitle: roles.join(", ") }),
            ),
          }),
        ]
      : []),
  ];

  return {
    title,
    cover,
    webUrl: titleUrl(id),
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
    ...(sections.length > 0 ? { additionalInfo: sections } : {}),
  };
}

type Label = {
  number?: number;
  volume?: number;
  /** The whole label, with the name set off the same way on every site. */
  title: string;
  /** The label without the name, which is all a tile has room for. */
  short: string;
};

function readLabel(raw: string): Label {
  // A chapter some sites file under its number alone.
  const label = clean(raw).replace(/^(?=\d+(?:\.\d+)?$)/, "Chapter ");
  const match = CHAPTER.exec(label);
  if (!match) {
    const volume = Number.parseFloat(/^vol(?:ume|\.)?\s*(\d+(?:\.\d+)?)/i.exec(label)?.[1] ?? "");
    const title = label || "Oneshot";
    return { ...(Number.isNaN(volume) ? {} : { volume }), title, short: title };
  }
  const [, volume, word = "", number = "", name = ""] = match;
  const said = word.toLowerCase();
  const short = `${WHOLE_WORDS[said] ?? titleCase(said)} ${number.replace(/^0+(?=\d)/, "")}`;
  return {
    number: Number.parseFloat(number),
    ...(volume === undefined ? {} : { volume: Number.parseFloat(volume) }),
    title: `${volume === undefined ? "" : `Volume ${volume} `}${short}${name ? ` - ${name}` : ""}`,
    short,
  };
}

/** The chapter list, from rows that are newest first as sites have them. */
export function toChapters(
  rows: readonly ChapterRow[],
  hideLocked: boolean,
  webUrl: (id: string) => string,
  language: string = DefinedLanguages.ENGLISH,
): Chapter[] {
  const chapters = new Map(
    rows
      .filter((row) => row.id && !(hideLocked && row.locked))
      .map((row) => [row.id, row] as const),
  );
  const read = [...chapters.values()].reverse().map((row) => ({ row, ...readLabel(row.label) }));
  // Volumes are counted apart from chapters, and stand in for them where there are no others.
  const inVolumes = read.every(({ number }) => number === undefined);
  const ordered = read.map(({ row, title, volume, ...said }) => {
    const number = inVolumes ? volume : said.number;
    return { row, title, volume, number: number ?? 0, numbered: number !== undefined };
  });
  placeUnnumbered(ordered);
  return ordered
    .map(({ row, title, volume, number }, index) => ({
      chapterId: row.id,
      number,
      ...(volume === undefined ? {} : { volume }),
      index,
      title: `${row.locked ? `${Mark.Locked} ` : ""}${title}`,
      date: row.date ?? new Date(0),
      language,
      webUrl: webUrl(row.id),
      ...(row.thumbnail ? { thumbnail: row.thumbnail } : {}),
      ...(row.group ? { provider: { id: row.group, name: row.group } } : {}),
    }))
    .reverse();
}

const PLAIN_TAGS = new Set("p br b strong i em u s h1 h2 h3 h4 ul ol li blockquote hr".split(" "));

/** What a browser would not draw either, such as a line planted for whoever copies the page. */
const isHidden = ({ attribs }: Element): boolean =>
  "hidden" in attribs || /display:\s*none/i.test(attribs["style"] ?? "");

const BLOCK = /<(?:p|h\d|ul|ol|li|blockquote|hr)\b/;

/** A chapter's prose with its plain markup and pictures, and none of the site's own. */
export function proseOf(nodes: Cheerio<AnyNode>, siteUrl: string): string {
  const written = (node: AnyNode): string => {
    if (node.type === "text") return escapeHtml(node.data);
    if (node.type !== "tag") return "";
    const element = node as Element;
    if (element.name === "svg" || element.name === "button" || isHidden(element)) return "";
    if (element.name === "img") {
      const source = resolveUrl(
        element.attribs["data-src"] ?? element.attribs["src"] ?? "",
        siteUrl,
      );
      return source ? `<img src="${escapeHtml(source)}">` : "";
    }
    const inside = element.children.map(written).join("");
    // Lines some sites part with boxes instead of paragraphs, which would run together.
    const parts = element.name === "div" || element.name === "tr";
    if (parts && inside.trim() && !BLOCK.test(inside)) return `<p>${inside}</p>`;
    if (!PLAIN_TAGS.has(element.name)) return inside;
    return element.name === "br" || element.name === "hr"
      ? `<${element.name}>`
      : `<${element.name}>${inside}</${element.name}>`;
  };
  return nodes.toArray().map(written).join("\n").trim();
}
