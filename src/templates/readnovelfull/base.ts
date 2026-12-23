/* SPDX-License-Identifier: GPL-3.0-or-later */

import type { ChapterData, HttpResponse, SourceConfig, SourceInfo } from "@mana-app/types";
import { load, type Cheerio, type CheerioAPI } from "cheerio";
import type { AnyNode, Element } from "domhandler";

import {
  Mark,
  challengeAtRoot,
  clean,
  parseDate,
  relativeTime,
  resolveUrl,
  sectionById,
  summaryOf,
  text,
  textsOf,
  titleCase,
  withQuery,
} from "../../common/index.ts";
import { SeriesSource } from "../../common/series-source.ts";
import {
  otherNames,
  proseOf,
  toTags,
  type Card,
  type ChapterLine,
  type ChapterRow,
  type Details,
  type Listing,
} from "../../common/series.ts";
import type { NovelSection, NovelSite } from "./model.ts";

/** Everything on these sites is one, and none of them says so. */
export const TYPE = "Novel";

const PROSE = "#article, #chapter-content, #chr-content";

/** A score, or nothing where nobody has given one, which is written as a zero. */
export const scoreOf = (said: string): string => {
  const score = Number.parseFloat(said);
  return score > 0 ? String(score) : "";
};

/** A chapter as a tile names it. */
export const lineOf = (label: string, when = ""): ChapterLine => ({
  label: clean(label),
  age: relativeTime(parseDate(when)),
  locked: false,
});

/** What a version of the software calls things on a title's page. */
export type TitleMarkup = {
  title: string;
  summary: string;
  score: string;
  /** Each fact, and the name of it in there. */
  facts: string;
  factName: (fact: Cheerio<AnyNode>) => string;
};

/**
 * Every site on this software, which comes in two versions of markup. A source on it says how
 * its own search is asked and where its chapter list is, which no two sites have alike.
 */
export abstract class ReadNovelFullSource extends SeriesSource<NovelSection> {
  protected abstract readonly at: TitleMarkup;
  /** The link to the next page of a list. */
  protected abstract readonly next: string;

  constructor(
    info: SourceInfo & { website: string },
    config: SourceConfig,
    protected readonly site: NovelSite,
  ) {
    super(info, config, site.sections);
  }

  protected abstract featured($: CheerioAPI): Card[];
  /** The titles under a heading of the front page's. */
  protected abstract under($: CheerioAPI, heading: string): Card[];
  protected abstract listed($: CheerioAPI): Card[];
  protected abstract relatedTo($: CheerioAPI): Card[];

  protected titleUrl(id: string): string {
    return `${this.siteUrl}${this.site.folder}${id}${this.site.ending ?? ""}`;
  }

  protected chapterUrl(titleId: string, chapterId: string): string {
    return this.titleUrl(`${titleId}/${chapterId}`);
  }

  /** The ids in an address: a title's, and a chapter's where it is one. */
  protected idsIn(href: string): string[] {
    const { folder, ending = "" } = this.site;
    const path = resolveUrl(href, this.siteUrl)
      .replace(/[?#].*$/, "")
      .slice(this.siteUrl.length);
    if (!path.startsWith(folder) || !path.endsWith(ending)) return [];
    const ids = path.slice(folder.length, path.length - ending.length).split("/");
    return ids.length > 2 ? [] : ids;
  }

  protected titleId(link: Cheerio<AnyNode>): string {
    return this.idsIn(link.attr("href") ?? "")[0] ?? "";
  }

  /** Cards that can be drawn, once each. */
  protected cardsOf(nodes: Cheerio<Element>, read: (node: Element) => Card): Card[] {
    const cards = nodes
      .toArray()
      .map(read)
      .filter(({ id, title, cover }) => id && title && cover);
    return [...new Map(cards.map((card) => [card.id, card])).values()];
  }

  /** What the site gives its own scripts, where a challenge can't be opened as a page. */
  protected async fragment(url: string): Promise<CheerioAPI> {
    try {
      return load(await this.page(url));
    } catch (error) {
      throw challengeAtRoot(error, this.siteUrl);
    }
  }

  protected onFrontPage({ from }: NovelSection): boolean {
    return !("list" in from) && !("covers" in from);
  }

  protected parseHome(html: string, sections: readonly NovelSection[]): Map<string, Card[]> {
    const $ = load(html);
    const rows = new Map<string, Card[]>();
    for (const { id, from } of sections) {
      if ("list" in from) continue;
      const cards = "heading" in from ? this.under($, from.heading) : this.featured($);
      if (cards.length > 0) rows.set(id, cards);
    }
    return rows;
  }

  protected async readRow({ id, from }: NovelSection): Promise<Card[]> {
    if ("list" in from) return (await this.listing(from.list, 1)).cards;
    if (!("covers" in from) || !from.covers) return [];
    const [html, { cards }] = await Promise.all([
      this.recentPage(this.homeUrl),
      this.listing(from.covers, 1),
    ]);
    const covers = new Map(cards.map((card) => [card.id, card.cover]));
    const section = sectionById(this.site.sections, id);
    const rows = section ? this.parseHome(html, [section]).get(id) : undefined;
    return (rows ?? []).flatMap((card) => {
      const cover = covers.get(card.id);
      return cover ? { ...card, cover } : [];
    });
  }

  /** A page of a list. */
  protected pageOf(path: string, page: number): string {
    return withQuery(path, { page: page > 1 ? page : undefined });
  }

  protected async listing(path: string, page: number): Promise<Listing> {
    const $ = await this.fragment(`${this.siteUrl}/${this.pageOf(path, page)}`);
    return { cards: this.listed($), isLastPage: $(this.next).length === 0 };
  }

  protected more(listId: string, page: number): Promise<Listing> | undefined {
    const list = sectionById(this.site.sections, listId)?.list;
    return list === undefined ? undefined : this.listing(list, page);
  }

  /** The id search takes for a genre, which its title page has the name of. */
  protected genreId(name: string): string {
    return name;
  }

  protected async readDetails(id: string, bare: boolean): Promise<Details> {
    const { at, site } = this;
    const $ = load(await this.recentPage(this.titlePage(id)));
    const title = text($(at.title).first());
    if (!title) throw new Error("The site has no such title");

    const facts = new Map(
      $(at.facts)
        .toArray()
        .map((node) => {
          const fact = $(node);
          const name = at.factName(fact);
          // One without an address opens the rest of a long list.
          const linked = textsOf($, fact.find("a[href]"));
          // Some are only text, and the first markup has their name in it too.
          const said = text(fact);
          const plain = said.startsWith(name) ? said.slice(name.length) : said;
          return [name, linked.length > 0 ? linked : [plain.replace(/^[:\s]+/, "")]] as const;
        }),
    );
    const said = (...names: string[]) => names.flatMap((name) => facts.get(name) ?? []);
    const score = scoreOf(text($(at.score).first()));

    return {
      title,
      cover: resolveUrl($("meta[property='og:image']").attr("content") ?? "", this.siteUrl),
      summary: summaryOf($(at.summary).first()),
      authors: [...new Set(said("Author"))],
      artists: [],
      type: TYPE,
      status: titleCase(said("Status")[0]?.toLowerCase()),
      tags: toTags(said("Genre", "Tag").map((name) => ({ id: this.genreId(name), name }))),
      otherTitles: otherNames(said("Alternative names").join("\n")),
      facts: [
        { key: "Rating", value: score && `${Mark.Rating} ${score}` },
        // A plain "Language" is the translation's, the same for every title.
        { key: "Language", value: (said("Original Language")[0] ?? "").replace(/ Novel$/, "") },
        { key: "Released", value: said("Year of publishing")[0] ?? "" },
        { key: "Publisher", value: said("Source", "Publishers").join(", ") },
      ],
      ...(bare || !site.related
        ? {}
        : { related: { title: site.related, cards: this.relatedTo($) } }),
    };
  }

  /** The address a title is read at. */
  protected titlePage(id: string): string {
    return this.titleUrl(id);
  }

  /** The chapters that links or options name, which every one of these lists has oldest first. */
  protected chaptersIn(
    $: CheerioAPI,
    nodes: Cheerio<Element>,
    address: "href" | "value",
  ): ChapterRow[] {
    return nodes
      .toArray()
      .map((node) => ({
        id: this.idsIn($(node).attr(address) ?? "")[1] ?? "",
        // The text can have a count of comments after it.
        label: $(node).attr("title") || text($(node)),
        date: undefined,
        locked: false,
      }))
      .reverse();
  }

  async getChapterData(contentId: string, chapterId: string): Promise<ChapterData> {
    const response: HttpResponse = await this.http.get(this.chapterUrl(contentId, chapterId));
    const $ = load(await response.text());
    return this.chapterData(
      response,
      {
        title: text($("title")),
        pages: [],
        prose: proseOf($(PROSE).first().contents(), this.siteUrl),
      },
      true,
    );
  }

  protected async linkedTitle(url: string): Promise<string> {
    return this.idsIn(url)[0] ?? "";
  }
}
