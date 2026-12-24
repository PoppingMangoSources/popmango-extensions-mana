/* SPDX-License-Identifier: GPL-3.0-or-later */

import {
  SearchMenuPicker,
  type ChapterData,
  type PageLink,
  type PageSection,
  type SearchForm,
  type SearchRequest,
  type SourceConfig,
  type SourceInfo,
} from "@mana-app/types";
import { load } from "cheerio";

import {
  FilterReader,
  Mark,
  TimedCache,
  buildSearchForm,
  clean,
  compactCount,
  relativeTime,
  resolveSortId,
  resolveUrl,
  sectionById,
  summaryFromHtml,
  text,
  textsOf,
} from "../../common/index.ts";
import { SeriesSource } from "../../common/series-source.ts";
import {
  names,
  otherNames,
  type Card,
  type ChapterRow,
  type Details,
  type Listing,
} from "../../common/series.ts";
import {
  ALPHABETICAL,
  FilterID,
  SORTS,
  type GuyaSection,
  type GuyaSite,
  type Index,
  type Series,
  type SiteChapter,
} from "./model.ts";

/** How long the site's titles are kept. Every row and every search is read from them. */
const LIBRARY_LIFETIME_MS = 5 * 60_000;

const ROW_SIZE = 15;
const PAGE_SIZE = 30;

/** How many of the newest chapters fill the home row, some being of the same title. */
const NEWEST_CHAPTERS = 200;

/** A title, with the list it is in where the site has several. */
type Entry = Card & { list?: string };

const paged = (cards: readonly Card[], page: number): Listing => ({
  cards: cards.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE),
  isLastPage: cards.length <= page * PAGE_SIZE,
});

/** The titles a list page links to, which are in a script and not in its markup. */
const slugsIn = (page: string): Set<string> =>
  new Set([...page.matchAll(/href="\/read\/manga\/([^/"]+)\/"/g)].map(([, slug]) => slug!));

/** The time a chapter went up, which the site leaves in numbers for a script. Its months start at zero. */
function timeIn(cell: string): Date | undefined {
  const [year, month, day, hour, minute, second] = (cell.match(/\d+/g) ?? []).map(Number);
  return year === undefined
    ? undefined
    : new Date(Date.UTC(year, month!, day, hour, minute, second));
}

/** A chapter some titles have alone, under no number worth showing. */
const isOneshot = ({ title }: SiteChapter): boolean => /^one-?\s?shot$/i.test(clean(title ?? ""));

function labelOf(number: string, chapter: SiteChapter): string {
  if (isOneshot(chapter)) return "Oneshot";
  const volume = Number(chapter.volume) > 0 ? `Volume ${chapter.volume} ` : "";
  const title = clean(chapter.title ?? "");
  return `${volume}Chapter ${number}${title ? ` - ${title}` : ""}`;
}

/** Every site on this software, which answers for all its titles at once and for one with its chapters. */
export abstract class GuyaSource extends SeriesSource<GuyaSection> {
  protected readonly sorts = SORTS;
  protected override readonly marksAdult: boolean;

  private readonly library: TimedCache<Entry[]>;

  constructor(
    info: SourceInfo & { website: string },
    config: SourceConfig,
    private readonly site: GuyaSite,
  ) {
    super(info, config, site.sections);
    this.marksAdult = site.lists?.some(({ adult }) => adult) ?? false;
    this.library = new TimedCache(`${info.id}.library`, LIBRARY_LIFETIME_MS);
  }

  protected titleUrl(id: string): string {
    return `${this.siteUrl}/read/manga/${id}/`;
  }

  protected chapterUrl(titleId: string, chapterId: string): string {
    const [number = ""] = chapterId.split("/");
    return `${this.titleUrl(titleId)}${number.replace(".", "-")}/1/`;
  }

  /** The rows share one answer, which the front page does not have. */
  protected onFrontPage(): boolean {
    return false;
  }

  protected parseHome(): Map<string, Card[]> {
    return new Map();
  }

  /** A list of nothing but adult titles would stay on the page with nothing in it. */
  override async getSectionsForPage(link: PageLink): Promise<PageSection[]> {
    const [sections, hidesAdult] = await Promise.all([
      super.getSectionsForPage(link),
      this.hidesAdult(),
    ]);
    const adult = this.site.lists?.filter((list) => hidesAdult && list.adult) ?? [];
    return sections.filter(({ id }) => !adult.some((list) => list.id === id));
  }

  private async readLibrary(): Promise<Entry[]> {
    const { lists = [] } = this.site;
    const [index, ...pages] = await Promise.all([
      this.data<Index>(`${this.siteUrl}/api/get_all_series/`),
      ...lists.map(({ id }) => this.page(`${this.siteUrl}/${id}/`).then(slugsIn)),
    ]);
    return Object.entries(index)
      .filter(([, { slug, cover }]) => slug && cover)
      .sort(([, one], [, other]) => (other.last_updated ?? 0) - (one.last_updated ?? 0))
      .map(([title, { slug, cover, author }]) => {
        const list = lists[pages.findIndex((slugs) => slugs.has(slug))];
        return {
          id: slug,
          title: clean(title),
          cover: resolveUrl(cover ?? "", this.siteUrl),
          ...(author ? { note: names(clean(author)).join(", ") } : {}),
          ...(list ? { list: list.id, adult: list.adult ?? false } : {}),
        };
      });
  }

  /** The site's titles, the last updated first. */
  private titles(): Promise<Entry[]> {
    return this.library.get(() => this.readLibrary());
  }

  private async rowOf({ from }: GuyaSection): Promise<Card[]> {
    if ("chapters" in from) return this.newest();
    const titles = await this.titles();
    return titles.filter(({ list, adult }) => ("list" in from ? list === from.list : !adult));
  }

  protected async readRow(section: GuyaSection): Promise<Card[]> {
    const cards = await ("chapters" in section.from
      ? this.newest(NEWEST_CHAPTERS)
      : this.rowOf(section));
    return cards.slice(0, ROW_SIZE);
  }

  /** The titles of the newest chapters. The page has hundreds, too many to read all for a row. */
  private async newest(count?: number): Promise<Card[]> {
    const [page, titles] = await Promise.all([
      this.recentPage(`${this.siteUrl}/latest_chapters/`),
      this.titles(),
    ]);
    const rows = page
      .slice(Math.max(0, page.indexOf('id="chapterTable"')))
      .split("</tr>", count)
      .map((row) => row.slice(row.indexOf("<tr")));
    const $ = load(`<table>${rows.join("</tr>")}</table>`);
    const known = new Map(titles.map((title) => [title.id, title]));
    const cards = new Map<string, Card>();
    for (const node of $("tr[data-serie]").toArray()) {
      const row = $(node);
      const id = row.attr("data-serie") ?? "";
      const card = cards.get(id) ?? known.get(id);
      if (!card) continue;
      const line = {
        label: `Chapter ${row.attr("data-chapter") ?? ""}`,
        age: relativeTime(timeIn(text(row.find(".detailed-chapter-upload-date")))),
        locked: false,
      };
      cards.set(id, { ...card, chapters: [...(card.chapters ?? []), line] });
    }
    return [...cards.values()];
  }

  protected more(listId: string, page: number): Promise<Listing> | undefined {
    const section = sectionById(this.site.sections, listId);
    return section && this.rowOf(section).then((cards) => paged(cards, page));
  }

  protected async find(request: SearchRequest, page: number): Promise<Listing> {
    const wanted = new FilterReader(request).text(FilterID.List);
    const query = (request.query ?? "").toLowerCase();
    const found = (await this.titles()).filter(
      ({ title, note = "", list }) =>
        (!wanted || list === wanted) && `${title}\n${note}`.toLowerCase().includes(query),
    );
    if (resolveSortId(SORTS, request) === ALPHABETICAL) {
      found.sort((one, other) => one.title.localeCompare(other.title));
    }
    return paged(found, page);
  }

  async getSearchForm(): Promise<SearchForm> {
    const { lists } = this.site;
    return buildSearchForm({
      fields: lists
        ? [
            SearchMenuPicker({
              id: FilterID.List,
              title: "List",
              options: lists.map(({ id, title }) => ({ id, title })),
            }),
          ]
        : [],
    });
  }

  private async series(id: string): Promise<Series> {
    return JSON.parse(await this.recentPage(`${this.siteUrl}/api/series/${id}/`)) as Series;
  }

  protected async readDetails(id: string, bare: boolean): Promise<Details> {
    // Views and other names are in the title's page alone, and it can be read without them.
    const [series, page, titles] = await Promise.all([
      this.series(id),
      bare ? "" : this.page(this.titleUrl(id)).catch(() => ""),
      bare ? [] : this.titles(),
    ]);
    const $ = load(page);
    const views = Number(
      text(
        $("th")
          .filter((_, cell) => text($(cell)) === "Views")
          .first()
          .next(),
      ),
    );
    return {
      title: clean(series.title),
      cover: resolveUrl(series.cover ?? "", this.siteUrl),
      summary: summaryFromHtml(series.description ?? ""),
      authors: names(clean(series.author ?? "")),
      artists: names(clean(series.artist ?? "")),
      type: "Manga",
      status: "",
      tags: [],
      ...(titles.find((title) => title.id === id)?.adult ? { hiddenGenres: ["Adult"] } : {}),
      otherTitles: textsOf($, $("article > h2")).flatMap(otherNames),
      facts: [
        { key: "Views", value: views ? `${Mark.Views} ${compactCount(views)}` : "" },
        { key: "Chapters", value: String(Object.keys(series.chapters).length || "") },
      ],
    };
  }

  /** A chapter by its number and by the group whose version of it this is. */
  protected async readChapters(id: string): Promise<ChapterRow[]> {
    const { chapters, groups, preferred_sort: preferred = [] } = await this.series(id);
    const place = (group: string) => {
      const at = preferred.indexOf(group);
      return at < 0 ? preferred.length : at;
    };
    return Object.entries(chapters)
      .filter(([, { is_public: isPublic }]) => isPublic !== false)
      .sort(([one], [other]) => Number(other) - Number(one))
      .flatMap(([number, chapter]) =>
        Object.keys(chapter.groups)
          .sort((one, other) => place(one) - place(other))
          .map((group) => {
            const released = chapter.release_date?.[group];
            const name = clean(groups[group] ?? "");
            return {
              id: `${number}/${group}`,
              label: labelOf(number, chapter),
              date: released ? new Date(released * 1000) : undefined,
              locked: false,
              ...(name ? { group: name } : {}),
            };
          }),
      );
  }

  async getChapterData(contentId: string, chapterId: string): Promise<ChapterData> {
    const [number = "", group = ""] = chapterId.split("/");
    const chapter = (await this.series(contentId)).chapters[number];
    const files = chapter?.groups[group] ?? [];
    if (!chapter || files.length === 0) throw new Error("The site no longer has this chapter");
    const folder = `${this.siteUrl}/media/manga/${contentId}/chapters/${chapter.folder}/${group}`;
    return { pages: files.map((file) => ({ url: encodeURI(`${folder}/${file}`) })) };
  }

  protected async linkedTitle(url: string): Promise<string> {
    return /\/read(?:er)?\/(?:manga|series)\/([^/?#]+)/.exec(url)?.[1] ?? "";
  }
}
