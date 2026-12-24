/* SPDX-License-Identifier: GPL-3.0-or-later */

import {
  AdditionalInfoType,
  additionalInfo,
  type AdditionalInfoSection,
  type Content,
  type ContentRating,
  type Highlight,
  type Pair,
} from "@mana-app/types";

import {
  Mark,
  clean,
  compactCount,
  contentTypeOf,
  decodeEntities,
  firstFilled,
  mangaUpdatesId,
  panelMode,
  parseDate,
  resolveUrl,
  subtitleOf,
  summaryFromHtml,
  titleCase,
  toBadge,
  typePill,
  withCovers,
} from "../common/index.ts";
import {
  BASE_URL,
  DOMAINS,
  RATINGS,
  STATUSES,
  THEME_OPTIONS,
  titleUrl,
  type ApiDetail,
  type ApiList,
  type ApiPages,
  type ApiTitle,
  type ApiUpload,
  type Term,
  type TileStyle,
  type Upload,
  type UploadPage,
} from "./model.ts";

/** A title's id from any link to it or to one of its chapters, at any of the site's addresses. */
export function hidFromUrl(value: string): string | undefined {
  const link = /^https?:\/\/(?:www\.)?([^/]+)\/title\/([a-z0-9]+)(?=[-/?#]|$)/i.exec(value.trim());
  return link && DOMAINS.includes(link[1]!.toLowerCase()) ? link[2] : undefined;
}

function coverOf({ poster }: ApiTitle, large: boolean): string {
  const path = large ? (poster?.large ?? poster?.medium) : (poster?.medium ?? poster?.large);
  return path ? resolveUrl(path, BASE_URL) : "";
}

const ratingOf = ({ contentRating }: ApiTitle): ContentRating | undefined =>
  RATINGS.find(([id]) => id === contentRating)?.[2];

const statusOf = ({ status }: ApiTitle): string =>
  STATUSES.find(({ id }) => id === status)?.title ?? titleCase(status);

const scoreOf = ({ ratedAvg }: ApiTitle): string =>
  ratedAvg ? `${Mark.Rating} ${ratedAvg.toFixed(1)}` : "";

const chapterOf = ({ latestChapter }: ApiTitle): string =>
  latestChapter ? `Chapter ${latestChapter}` : "";

const rows = (...pairs: [key: string, value: string][]): Pair[] =>
  pairs.filter(([, value]) => value).map(([key, value]) => ({ key, value }));

const marked = (mark: string, value: string): string => (value ? `${mark} ${value}` : "");

/** A pill over the cover and the chapter beneath it. */
function pilled(pill: string, chapter: string): Partial<Highlight> {
  const badge = toBadge(pill);
  return { ...(chapter ? { subtitle: chapter } : {}), ...(badge ? { badge } : {}) };
}

/** What a tile says besides its cover and title, which its row's style decides. */
function tileText(item: ApiTitle, tile: TileStyle, rank: number): Partial<Highlight> {
  const type = titleCase(item.type);
  const chapter = chapterOf(item);
  const updated = item.chapterUpdatedAtFormatted ?? "";
  if (tile === "rank") return pilled(`#${rank}`, chapter);
  if (tile === "time") return pilled(updated, chapter);
  if (tile === "type") return pilled(typePill(type), chapter);
  if (tile === "simple") {
    const badge = toBadge(firstFilled(scoreOf(item), typePill(type)));
    const subtitle = subtitleOf(chapter, badge?.text === type ? "" : type);
    return { ...(subtitle ? { subtitle } : {}), ...(badge ? { badge } : {}) };
  }
  const subtitle = tile === "latest" ? chapter : subtitleOf(chapter, updated);
  const info = rows(
    ["Updated", tile === "latest" ? updated : ""],
    ["Follows", tile === "ranked" ? marked(Mark.Likes, compactCount(item.followsTotal)) : ""],
    ["Type", marked(Mark.Type, type)],
    ["Status", marked(Mark.Status, statusOf(item))],
    ["Rating", scoreOf(item)],
  );
  return { ...(subtitle ? { subtitle } : {}), info };
}

/** `rank` is the title's place in a ranking, counted from one. */
export function parseTile(
  item: ApiTitle,
  tile: TileStyle,
  largeCovers: boolean,
  rank = 0,
): Highlight {
  const contentRating = ratingOf(item);
  return {
    id: item.hid,
    title: decodeEntities(clean(item.title)),
    cover: coverOf(item, largeCovers),
    ...tileText(item, tile, rank),
    ...(contentRating === undefined ? {} : { contentRating }),
    webUrl: titleUrl(item.hid),
  };
}

export function parseTiles(
  items: readonly ApiTitle[],
  tile: TileStyle,
  largeCovers: boolean,
): Highlight[] {
  return withCovers(items.map((item, at) => parseTile(item, tile, largeCovers, at + 1)));
}

export type TitlePage = { detail: ApiDetail; recommended: ApiTitle[] };

/** A title's page carries the answers its own scripts start from, each under its query. */
export function parseTitlePage(html: string): TitlePage | undefined {
  const data = /<script[^>]*\bid="initial-data"[^>]*>([\s\S]*?)<\/script>/.exec(html)?.[1];
  if (!data) return undefined;
  const { queries } = JSON.parse(data) as { queries?: Record<string, unknown> };
  const answer = (kind: string): unknown =>
    Object.entries(queries ?? {}).find(([query]) => query.startsWith(`["manga","${kind}",`))?.[1];
  const detail = answer("detail") as ApiDetail | undefined;
  const recommended = answer("recommended") as ApiList<ApiTitle> | undefined;
  return detail?.hid ? { detail, recommended: recommended?.items ?? [] } : undefined;
}

const LINKS: [key: string, title: string][] = [
  ["al", "AniList"],
  ["mal", "MyAnimeList"],
  ["mu", "MangaUpdates"],
  ["md", "MangaDex"],
  ["mb", "MangaBaka"],
];

function trackersOf(links: Record<string, string | null>): Record<string, string> {
  const ids: [tracker: string, id: string | undefined][] = [
    ["anilist", /\/manga\/(\d+)/.exec(links["al"] ?? "")?.[1]],
    ["mal", /\/manga\/(\d+)/.exec(links["mal"] ?? "")?.[1]],
    ["mangaupdates", mangaUpdatesId(links["mu"] ?? "")],
  ];
  return Object.fromEntries(ids.filter((entry): entry is [string, string] => Boolean(entry[1])));
}

function moreInfo(
  { detail, recommended }: TitlePage,
  ratings: readonly string[],
  largeCovers: boolean,
): AdditionalInfoSection[] {
  const sections: AdditionalInfoSection[] = [];
  // One person is often both, which the site lists twice.
  const people = [
    ...(detail.authors ?? []).map(({ title }) => ({ title, role: "Author" })),
    ...(detail.artists ?? []).map(({ title }) => ({ title, role: "Artist" })),
    ...(detail.publishers ?? []).map(({ title }) => ({ title, role: "Publisher" })),
  ];
  const roles = new Map<string, string[]>();
  for (const { title, role } of people) roles.set(title, [...(roles.get(title) ?? []), role]);
  if (roles.size > 0) {
    sections.push(
      additionalInfo.staff.section({
        id: "staff",
        title: "Staff",
        hasMore: false,
        items: [...roles].map(([title, held]) =>
          additionalInfo.staff.item({ id: title, title, subtitle: held.join(" • ") }),
        ),
      }),
    );
  }

  const tagSection = (id: string, title: string, terms: readonly Term[] | null | undefined) => {
    if (!terms?.length) return;
    const items = terms.map((term) =>
      additionalInfo.tags.item({ id: String(term.id), title: term.title }),
    );
    sections.push(additionalInfo.tags.section({ id, title, items }));
  };
  // The site files its themes among the genres.
  const isTheme = ({ id }: Term) => THEME_OPTIONS.some((theme) => theme.id === String(id));
  const genres = detail.genres ?? [];
  tagSection(
    "genres",
    "Genres",
    genres.filter((term) => !isTheme(term)),
  );
  tagSection("themes", "Themes", genres.filter(isTheme));
  tagSection("formats", "Formats", detail.formats);
  tagSection("demographics", "Demographics", detail.demographics);
  tagSection("tags", "Tags", detail.tags);

  const similar = withCovers(
    recommended
      .filter(({ contentRating }) => !contentRating || ratings.includes(contentRating))
      .map((item) => parseTile(item, "simple", largeCovers)),
  );
  if (similar.length > 0) {
    sections.push(
      additionalInfo.highlights.section({
        id: "recommended",
        title: "Recommended",
        hasMore: false,
        items: similar.map(({ id, title, cover, contentRating, webUrl }) =>
          additionalInfo.highlights.item({
            type: AdditionalInfoType.Highlights,
            id,
            title,
            cover,
            ...(contentRating === undefined ? {} : { contentRating }),
            ...(webUrl === undefined ? {} : { webUrl }),
          }),
        ),
      }),
    );
  }

  const links = LINKS.flatMap(([key, title]) => {
    const url = detail.links?.[key];
    return url ? [additionalInfo.links.item({ id: key, title, url })] : [];
  });
  if (links.length > 0) {
    sections.push(additionalInfo.links.section({ id: "links", title: "Links", items: links }));
  }
  return sections;
}

export function parseContent(
  page: TitlePage,
  ratings: readonly string[],
  largeCovers: boolean,
): Content {
  const { detail } = page;
  const title = decodeEntities(clean(detail.title));
  const terms = [
    ...(detail.genres ?? []),
    ...(detail.formats ?? []),
    ...(detail.demographics ?? []),
  ];
  const type = contentTypeOf(detail.type);
  const panel = panelMode({
    ...(type === undefined ? {} : { type }),
    tags: terms.map((term) => term.title),
  });
  const status = STATUSES.find(({ id }) => id === detail.status)?.status;
  const contentRating = ratingOf(detail);
  const creators = [...(detail.authors ?? []), ...(detail.artists ?? [])].map((one) => one.title);
  const trackerInfo = trackersOf(detail.links ?? {});
  const years = [detail.startDate, detail.endDate].filter((year) => year && year !== "?");

  const info = rows(
    ["Rating", [scoreOf(detail), votesOf(detail)].filter(Boolean).join(" • ")],
    ["Rank", detail.rank ? `#${detail.rank}` : ""],
    ["Follows", marked(Mark.Likes, compactCount(detail.followsTotal))],
    ["Type", marked(Mark.Type, titleCase(detail.type))],
    ["Status", marked(Mark.Status, statusOf(detail))],
    ["Year", [...new Set(years)].join(" to ")],
  );

  return {
    title,
    cover: coverOf(detail, true),
    summary: summaryFromHtml(detail.synopsisHtml ?? detail.synopsis ?? ""),
    additionalTitles: [...new Set(detail.altTitles ?? [])].filter((name) => name !== title),
    tags: terms.map((term) => ({ id: String(term.id), title: term.title })),
    ...(status === undefined ? {} : { status }),
    ...(type === undefined ? {} : { contentType: type }),
    ...(panel === undefined ? {} : { recommendedPanelMode: panel }),
    ...(contentRating === undefined ? {} : { contentRating }),
    ...(creators.length > 0 ? { creators: [...new Set(creators)] } : {}),
    ...(info.length > 0 ? { info } : {}),
    ...(Object.keys(trackerInfo).length > 0 ? { trackerInfo } : {}),
    additionalInfo: moreInfo(page, ratings, largeCovers),
    webUrl: titleUrl(detail.hid),
  };
}

function votesOf({ ratedAvg, ratedCount }: ApiTitle): string {
  const count = ratedAvg ? compactCount(ratedCount) : "";
  return count ? `${count} votes` : "";
}

/** Who an upload is from: its group, or else the reader who made it. */
function uploaderOf({ group, creator }: ApiUpload): { by: string; name: string } {
  if (group) return { by: String(group.id), name: decodeEntities(clean(group.name)) };
  if (creator) return { by: `u${creator.id}`, name: decodeEntities(clean(creator.name)) };
  return { by: "", name: "" };
}

export function parseUploads({ items, meta }: ApiList<ApiUpload>): UploadPage {
  const names: Record<string, string> = {};
  const uploads = items.map((item): Upload => {
    const { by, name } = uploaderOf(item);
    if (by) names[by] = name;
    return {
      id: item.id,
      number: item.number ?? null,
      volume: item.volume ?? 0,
      whole: Boolean(item.isVolumeRelease),
      name: decodeEntities(clean(item.name)),
      by,
      official: Boolean(item.isOfficial),
      votes: item.votes ?? 0,
      at: parseDate(item.createdAtFormatted)?.getTime() ?? 0,
    };
  });
  return { uploads, names, total: meta.total, lastPage: meta.lastPage };
}

/** The hosts an image is on besides its own, nearest first; a page goes by its place in `alt`. */
function otherHosts(host: string, index: number, pages: NonNullable<ApiPages["pages"]>): string[] {
  const [label = "", ...rest] = host.split(".");
  const alt = pages.alt ?? [];
  const domains = [rest.join("."), alt[index % alt.length], pages.alt2].filter(Boolean);
  const labels = [label, pages.alt_node].filter(Boolean);
  const hosts = labels.flatMap((first) => domains.map((domain) => `${first}.${domain}`));
  return [...new Set(hosts)].filter((other) => other !== host);
}

/** A chapter's images, each naming its other hosts after the `#`, where only the source looks. */
export function parsePages({ pages }: ApiPages): string[] {
  return (pages?.items ?? [])
    .filter(({ url }) => url)
    .map(({ url }, index) => {
      const host = /^https?:\/\/([^/]+)/.exec(url)?.[1] ?? "";
      const others = otherHosts(host, index, pages!);
      return others.length > 0 ? `${url}#alt=${others.join(",")}` : url;
    });
}
