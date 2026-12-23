/* SPDX-License-Identifier: GPL-3.0-or-later */

import {
  AdditionalInfoType,
  ContentRating,
  additionalInfo,
  type AdditionalInfoSection,
  type Content,
  type Highlight,
  type Pair,
} from "@mana-app/types";

import {
  Mark,
  clean,
  contentTypeOf,
  decodeEntities,
  firstFilled,
  panelMode,
  parseDate,
  parseStatus,
  relativeTime,
  resolveUrl,
  statusPill,
  titleCase,
  toBadge,
  typePill,
} from "../common/index.ts";
import {
  BASE_URL,
  DEMOGRAPHIC_OPTIONS,
  FORMAT_OPTIONS,
  LANGUAGE_OPTIONS,
  MEDIA_URL,
  STATUS_OPTIONS,
  titleUrl,
  type Catalogue,
  type HomeAnswer,
  type HomeSection,
  type TileStyle,
  type TitleAnswer,
  type Unit,
  type Work,
} from "./model.ts";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** The widest the site's own pages ask for. Without a width there is no cover. */
const COVER_WIDTH = 480;

function nameIn(
  options: readonly { id: string; title: string }[],
  id: string | null | undefined,
): string {
  return options.find((option) => option.id === id)?.title ?? "";
}

/** The site files a few kinds of comic apart, and calls them all comics. */
function typeName(origin: string | null | undefined): string {
  if (!origin) return "";
  return ["manga", "manhwa", "manhua"].includes(origin) ? typePill(origin) : "Comic";
}

function ratingOf(rating: string | null | undefined): ContentRating | undefined {
  switch (rating) {
    case "safe":
      return ContentRating.SAFE;
    case "suggestive":
      return ContentRating.SUGGESTIVE;
    case "mature":
    case "erotica":
      return ContentRating.MATURE;
    case "explicit":
    case "pornographic":
      return ContentRating.EXPLICIT;
    default:
      return undefined;
  }
}

function coverOf({ slug, coverUrl }: Pick<Work, "slug" | "coverUrl">): string {
  const url = resolveUrl(coverUrl || `${MEDIA_URL}/api/covers/${slug}`, BASE_URL);
  return `${url}${url.includes("?") ? "&" : "?"}w=${COVER_WIDTH}`;
}

/** A date as exactly as it is known: `2026`, `Oct 2026` or `Oct 8, 2026`. */
export function publicationDate(
  date: string | null | undefined,
  precision: string | null | undefined,
): string {
  const [, year, month, day] = /^(\d{4})-(\d{2})-(\d{2})/.exec(date ?? "") ?? [];
  if (!year) return "";
  const name = MONTHS[Number(month) - 1];
  if (precision === "year" || !name) return year;
  return precision === "month" ? `${name} ${year}` : `${name} ${Number(day)}, ${year}`;
}

/** What the reader has to read: the most chapters of any one of their languages. */
function chapterCount(work: Work, languages: readonly string[]): string {
  const count = Math.max(
    0,
    ...(work.languages ?? [])
      .filter((entry) => languages.includes(entry.language))
      .map((entry) => entry.readableUnits ?? 0),
  );
  return count > 0 ? `${count} chapter${count === 1 ? "" : "s"}` : "";
}

/**
 * A title as a row draws it, with at most two things in the subtitle. The pill takes the type,
 * or the status of a title without one, and stays out of the subtitle; the rows that draw info
 * pairs have no pill, and their subtitle is the chapter the title has got to.
 */
export function toHighlight(
  work: Work,
  tile: TileStyle,
  languages: readonly string[],
  extra: { rank?: number; units?: readonly Unit[] } = {},
): Highlight {
  const contentRating = ratingOf(work.contentRating);
  const base = {
    id: work.slug,
    title: clean(work.title) || work.slug,
    cover: coverOf(work),
    webUrl: titleUrl(work.slug),
    ...(contentRating === undefined ? {} : { contentRating }),
  };
  const type = typeName(work.origin);
  const status = nameIn(STATUS_OPTIONS, work.publicationStatus);
  const chapters = chapterCount(work, languages);
  // A title's newest chapter can be in a language the reader has not chosen.
  const latest =
    work.latest && (languages.length === 0 || languages.includes(work.latest.language))
      ? work.latest
      : undefined;
  // The count takes in every version of a chapter, so it can be far above the newest one.
  const progress = latest?.label || chapters;

  if (tile === "ranked" || tile === "latest" || tile === "added") {
    const [newest, ...older] = (extra.units ?? (latest ? [latest] : [])).map((unit) => ({
      key: unit.label,
      value: relativeTime(parseDate(unit.at)),
    }));
    const heading =
      tile === "latest" && newest
        ? [newest.key, newest.value].filter(Boolean).join(" • ")
        : progress;
    const info: Pair[] = [
      { key: "Rank", value: tile === "ranked" && extra.rank ? `#${extra.rank}` : "" },
      { key: "Type", value: type && `${Mark.Type} ${type}` },
      { key: "Status", value: status && `${Mark.Status} ${status}` },
      ...(tile === "latest" ? older.slice(0, 2) : []),
      {
        key: "Added",
        value: tile === "added" ? relativeTime(parseDate(work.publishedAt)) : "",
      },
    ];
    return {
      ...base,
      ...(heading ? { subtitle: heading } : {}),
      info: info.filter((pair) => pair.value),
    };
  }

  const began = publicationDate(work.startDate, work.startPrecision);
  const state = type ? status : "";
  const subtitles: Record<typeof tile, string[]> = {
    spotlight: [state, progress],
    simple: [state, progress],
    // Every title in the row has the same status.
    finished: [chapters],
    began: [began && `Began ${began}`],
  };
  const subtitle = subtitles[tile].filter(Boolean).join(" • ");
  return {
    ...base,
    ...(subtitle ? { subtitle } : {}),
    badge: toBadge(firstFilled(type, statusPill(status))),
  };
}

/**
 * The titles a home row has, less those the reader's settings leave out: the page is the same
 * for everyone. A row left short is given up to its listing, which fills it with titles the
 * settings allow. Latest Updates is not, as only this page has the chapters before the newest.
 */
export function parseShelf(
  home: HomeAnswer,
  section: HomeSection,
  { ratings, languages }: Catalogue,
  origins: readonly string[] | undefined,
): Highlight[] {
  const shelf = section.shelf?.(home) ?? [];
  const tiles = shelf.flatMap(({ work, units }, index) => {
    if (!work?.slug) return [];
    const read = (language: string) => languages.includes(language);
    const known = work.languages ?? [];
    const shown = units?.filter((unit) => read(unit.language));
    if (
      (work.contentRating && !ratings.includes(work.contentRating)) ||
      (origins && !origins.includes(work.origin ?? "")) ||
      (known.length > 0 && !known.some((entry) => read(entry.language))) ||
      shown?.length === 0
    ) {
      return [];
    }
    return toHighlight(work, section.tile, languages, {
      rank: index + 1,
      ...(shown ? { units: shown } : {}),
    });
  });
  const short = tiles.length < shelf.length;
  return short && section.browse && section.tile !== "latest" ? [] : tiles;
}

/** Markdown as the plain text the app prints: links by their label, no marks. */
function plain(markdown: string | null | undefined): string {
  return decodeEntities(
    (markdown ?? "")
      .replace(/\r\n/g, "\n")
      .replace(/!\[[^\]]*\]\([^)]*\)/g, "")
      .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
      .replace(/^[ \t]*(?:#{1,6}|>)[ \t]*/gm, "")
      .replace(/(\*{1,3}|_{1,3})(\S(?:[^*_]*\S)?)\1/g, "$2")
      .replace(/\\([^\w\s])/g, "$1")
      .replace(/\n{3,}/g, "\n\n")
      .trim(),
  );
}

/** Where each of the site's outside ids leads, and the tracker of the app's that takes it. */
const EXTERNAL_SITES: Record<
  string,
  { name: string; tracker?: string; url: (id: string) => string }
> = {
  anilist: { name: "AniList", tracker: "anilist", url: (id) => `https://anilist.co/manga/${id}` },
  mal: { name: "MyAnimeList", tracker: "mal", url: (id) => `https://myanimelist.net/manga/${id}` },
  mangaupdates: {
    name: "MangaUpdates",
    tracker: "mangaupdates",
    // Its pages go by the same number, written in base 36.
    url: (id) => `https://www.mangaupdates.com/series/${Number(id).toString(36)}`,
  },
  kitsu: { name: "Kitsu", tracker: "kitsu", url: (id) => `https://kitsu.app/manga/${id}` },
  animeplanet: {
    name: "Anime-Planet",
    tracker: "animeplanet",
    url: (id) => `https://www.anime-planet.com/manga/${id}`,
  },
  mangadex: { name: "MangaDex", url: (id) => `https://mangadex.org/title/${id}` },
  mangabaka: { name: "MangaBaka", url: (id) => `https://mangabaka.org/${id}` },
  bangumi: { name: "Bangumi", url: (id) => `https://bgm.tv/subject/${id}` },
  shikimori: { name: "Shikimori", url: (id) => `https://shikimori.one/mangas/${id}` },
  ann: {
    name: "Anime News Network",
    url: (id) => `https://www.animenewsnetwork.com/encyclopedia/manga.php?id=${id}`,
  },
};

const TERM_GROUPS: [group: string, title: string][] = [
  ["genre", "Genres"],
  ["theme", "Themes"],
  ["format", "Format"],
  ["content_warning", "Content Warnings"],
  ["tag", "Tags"],
];

function readingDirection(layout: string | null | undefined, tags: readonly string[]): string {
  if (layout === "vertical_strip") return "vertical";
  if (layout === "paged_rtl" || layout === "yonkoma") return "rtl";
  if (layout === "paged_ltr") return "ltr";
  return tags.some((tag) => /^(?:long strip|web comic)$/i.test(tag)) ? "vertical" : "";
}

export function parseContent(
  { slug, title, coverUrl, model }: TitleAnswer,
  relatedWorks: readonly Work[],
): Content {
  const { detail, options } = model;
  const terms = (detail.terms ?? []).filter((term) => !term.spoiler);
  const demographic = nameIn(DEMOGRAPHIC_OPTIONS, detail.demographic);
  const namesOf = (list: { name: string; role: string }[] | null | undefined, role: string) =>
    [
      ...new Set(
        (list ?? []).filter((entry) => entry.role === role).map((entry) => clean(entry.name)),
      ),
    ].join(", ");

  const sections: AdditionalInfoSection[] = TERM_GROUPS.flatMap(([group, heading]) => {
    const items = terms
      .filter((term) => term.group === group)
      .map((term) => additionalInfo.tags.item({ id: term.slug, title: term.name }));
    return items.length > 0
      ? additionalInfo.tags.section({ id: group, title: heading, items })
      : [];
  });

  const roles = new Map<string, Set<string>>();
  for (const { name, role } of detail.credits ?? []) {
    const person = clean(name);
    if (!person) continue;
    roles.set(person, (roles.get(person) ?? new Set()).add(titleCase(role.replace(/_/g, " "))));
  }
  const creators = [...roles.keys()];
  if (creators.length > 0) {
    sections.push(
      additionalInfo.staff.section({
        id: "staff",
        title: "Staff",
        hasMore: false,
        items: creators.map((person) =>
          additionalInfo.staff.item({
            id: person,
            title: person,
            subtitle: [...(roles.get(person) ?? [])].join(", "),
          }),
        ),
      }),
    );
  }

  const related = [...new Map(relatedWorks.map((work) => [work.slug, work])).values()].filter(
    (work) => work.slug && work.slug !== slug,
  );
  if (related.length > 0) {
    sections.push(
      additionalInfo.highlights.section({
        id: "related",
        title: "Related",
        hasMore: false,
        items: related.map((work) =>
          additionalInfo.highlights.item({
            type: AdditionalInfoType.Highlights,
            ...toHighlight(work, "simple", []),
          }),
        ),
      }),
    );
  }

  const trackerInfo: Record<string, string> = {};
  const links = (detail.external_ids ?? []).flatMap(({ namespace, value }) => {
    const site = EXTERNAL_SITES[namespace];
    if (!site || !value) return [];
    if (site.tracker) trackerInfo[site.tracker] = value;
    const url = site.url(value);
    return additionalInfo.links.item({ id: url, title: site.name, url });
  });
  if (links.length > 0) {
    sections.push(additionalInfo.links.section({ id: "links", title: "Links", items: links }));
  }

  const type = typeName(detail.origin);
  const status = nameIn(STATUS_OPTIONS, detail.publication_status);
  const readable = options.languages.filter((scope) => scope.readableUnits > 0);
  const languages = [...new Set(readable.map((scope) => scope.language))];
  const info: Pair[] = [
    { key: "Type", value: type && `${Mark.Type} ${type}` },
    { key: "Status", value: status && `${Mark.Status} ${status}` },
    {
      key: "Chapters",
      value: String(Math.max(0, ...readable.map((scope) => scope.readableUnits)) || ""),
    },
    {
      key: languages.length === 1 ? "Language" : "Languages",
      value: languages.map((code) => nameIn(LANGUAGE_OPTIONS, code) || code).join(", "),
    },
    { key: "Demographic", value: demographic },
    {
      key: "Format",
      value: detail.form === "serial" ? "" : nameIn(FORMAT_OPTIONS, detail.form),
    },
    { key: "First Published", value: publicationDate(detail.start_date, detail.start_precision) },
    { key: "Last Published", value: publicationDate(detail.end_date, detail.end_precision) },
    { key: "Publisher", value: namesOf(detail.organizations, "original_publisher") },
    { key: "Serialization", value: namesOf(detail.organizations, "serialized_in") },
    { key: "Licensor", value: namesOf(detail.organizations, "licensor") },
  ].filter((pair) => pair.value);

  const background = detail.descriptions?.find((entry) => entry.kind === "background")?.body;
  const summary = [plain(detail.synopsis_md), plain(background)].filter(Boolean).join("\n\n");
  const contentType = contentTypeOf(detail.origin);
  const panel = panelMode({
    direction: readingDirection(
      detail.layout,
      terms.map((term) => term.name),
    ),
    ...(contentType === undefined ? {} : { type: contentType }),
  });
  const publicationStatus = parseStatus(detail.publication_status ?? "");
  const contentRating = ratingOf(detail.content_rating);

  return {
    title,
    cover: coverOf({ slug, coverUrl }),
    additionalTitles: [...new Set((detail.titles ?? []).map((name) => clean(name.title)))].filter(
      (name) => name && name !== title,
    ),
    ...(summary ? { summary } : {}),
    ...(publicationStatus === undefined ? {} : { status: publicationStatus }),
    ...(contentType === undefined ? {} : { contentType }),
    ...(panel === undefined ? {} : { recommendedPanelMode: panel }),
    ...(contentRating === undefined ? {} : { contentRating }),
    ...(creators.length > 0 ? { creators } : {}),
    tags: [
      ...(demographic && detail.demographic
        ? [{ id: detail.demographic, title: demographic }]
        : []),
      ...terms
        .filter((term) => ["genre", "theme", "tag"].includes(term.group))
        .map((term) => ({ id: term.slug, title: term.name })),
    ],
    ...(info.length > 0 ? { info } : {}),
    ...(Object.keys(trackerInfo).length > 0 ? { trackerInfo } : {}),
    ...(sections.length > 0 ? { additionalInfo: sections } : {}),
    webUrl: titleUrl(slug),
  };
}

/** The title a link to the site names: its own page, or the one a chapter belongs to. */
export function slugFrom(url: string): string {
  return /^https?:\/\/(?:www\.)?onisaga\.com\/(?:title|read)\/([^/?#]+)/i.exec(url)?.[1] ?? "";
}
