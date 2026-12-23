/* SPDX-License-Identifier: GPL-3.0-or-later */

import { load, type Cheerio, type CheerioAPI } from "cheerio";
import type { Element } from "domhandler";
import type { Option, SortOption } from "@mana-app/types";

import {
  TimedCache,
  imageSrc,
  parseDate,
  parseStatus,
  relativeTime,
  resolveUrl,
  summaryOf,
  text,
} from "../../common/index.ts";
import type { Reader } from "../../common/series-source.ts";
import {
  genreName,
  names,
  proseOf,
  toTags,
  type Card,
  type ChapterRow,
  type Details,
  type Listing,
} from "../../common/series.ts";
import { KeyoappSource } from "./base.ts";
import type { HomeSection, Search, SearchOptions } from "./model.ts";

/** The site sends its whole catalogue at once, so it is kept while a search is being narrowed. */
const CATALOGUE_LIFETIME_MS = 10 * 60_000;

const PAGE_SIZE = 40;

const CARDS = ".latest-poster, .editor-pick-button, button[title]";

/** A listed title, with the alternative names the site's own search looks through. */
type CatalogueEntry = Card & { names: string };

function titleIdFrom(href: string | undefined): string {
  return /\/series\/([^/?#]+)/.exec(href ?? "")?.[1] ?? "";
}

function chapterIdFrom(href: string | undefined): string {
  return /\/chapter\/([^/?#]+)/.exec(href ?? "")?.[1] ?? "";
}

function options(values: readonly string[]): Option[] {
  const found = new Map<string, Option>();
  for (const value of values) {
    const id = value.toLowerCase();
    if (id && !found.has(id)) found.set(id, { id, title: genreName(value) });
  }
  return [...found.values()].sort((left, right) => (left.title < right.title ? -1 : 1));
}

/** The first version of the software, which filters its whole catalogue in the browser. */
export class KeyoappClassicSource extends KeyoappSource {
  // The site lists its catalogue in one order and has no other.
  protected readonly sorts: SortOption[] = [{ id: "default", title: "Default", isDefault: true }];

  private readonly catalogue = new TimedCache<CatalogueEntry[]>(
    `${this.info.id}.catalogue`,
    CATALOGUE_LIFETIME_MS,
  );

  protected titleUrl(id: string): string {
    return `${this.siteUrl}/series/${id}/`;
  }

  protected chapterUrl(_titleId: string, id: string): string {
    return `${this.siteUrl}/chapter/${id}/`;
  }

  private parseCard($: CheerioAPI, element: Element): CatalogueEntry | undefined {
    const card = $(element);
    const link = card.is("a") ? card : card.find("a[href*='/series/']").first();
    const id = titleIdFrom(link.attr("href"));
    const title = link.attr("title")?.trim() ?? "";
    // A card can have a blurred copy of its cover outside the link, which is the smaller one.
    const cover = resolveUrl(
      imageSrc(link) || imageSrc(link.find("[style*=background-image]").first()),
      this.siteUrl,
    );
    if (!id || !title || !cover) return undefined;
    // A poster writes over its cover what the other cards keep in attributes.
    const written = card
      .find("span[class*=backdrop-blur]")
      .toArray()
      .map((label) => text($(label)));
    return {
      id,
      title,
      cover,
      names: (card.attr("title") ?? title).toLowerCase(),
      type:
        card.attr("data-type") ??
        written.find((label) => /^(?:manga|mangatoon|manhwa|manhua|comic|novel)$/i.test(label)) ??
        "",
      status:
        card.attr("data-status") ?? written.find((label) => parseStatus(label) !== undefined) ?? "",
      genres: this.genresOf(card),
      ...(card.hasClass("latest-poster")
        ? {
            chapters: card
              .find("a[href*='/chapter/']")
              .toArray()
              .map((chapter) => ({
                label: $(chapter).attr("title")?.trim() ?? "",
                age: relativeTime(parseDate($(chapter).attr("d"))),
                locked: this.isLocked($, $(chapter)),
              })),
          }
        : {}),
    };
  }

  /** A card's genres are a list in an attribute, with apostrophes written as underscores. */
  private genresOf(card: Cheerio<Element>): string[] {
    try {
      const tags = JSON.parse(card.attr("tags") ?? "[]") as string[];
      return tags.map((tag) => tag.replace(/___/g, "'").trim()).filter(Boolean);
    } catch {
      return [];
    }
  }

  private isLocked($: CheerioAPI, row: Cheerio<Element>): boolean {
    return (
      row.find("img[alt=Coin]").length > 0 ||
      row
        .find("span")
        .toArray()
        .some((span) => text($(span)) === "Upcoming")
    );
  }

  private cards($: CheerioAPI, nodes: Cheerio<Element>): CatalogueEntry[] {
    const cards = new Map<string, CatalogueEntry>();
    for (const element of nodes.toArray()) {
      const card = this.parseCard($, element);
      if (card && !cards.has(card.id)) cards.set(card.id, card);
    }
    return [...cards.values()];
  }

  protected parseHome(html: string, sections: readonly HomeSection[]): Map<string, Card[]> {
    const $ = load(html);
    const rows = new Map<string, Card[]>();
    for (const { id, from } of sections) {
      const nodes =
        "selector" in from
          ? $<Element, string>(from.selector)
          : "heading" in from
            ? this.underHeading($, from.heading)
            : undefined;
      const cards = nodes ? this.cards($, nodes) : [];
      if (cards.length > 0) rows.set(id, cards);
    }
    return rows;
  }

  /** A row's cards, found from its heading without reaching into the next row's. */
  private underHeading($: CheerioAPI, heading: string): Cheerio<Element> {
    for (const title of $("h2").toArray()) {
      if (text($(title)) !== heading) continue;
      let around = $(title).parent();
      while (around.length > 0 && around.find("h2").length === 1) {
        const cards = around.find(CARDS);
        if (cards.length > 0) return cards;
        around = around.parent();
      }
    }
    return $<Element, string>([]);
  }

  /** Every row of this software is on the front page. */
  protected async readRow(): Promise<Card[]> {
    return [];
  }

  private entries(): Promise<CatalogueEntry[]> {
    return this.catalogue.get(async () => {
      const $ = load(await this.page(`${this.siteUrl}/series/`));
      const entries = this.cards($, $<Element, string>("#searched_series_page > button"));
      if (entries.length === 0) throw new Error("The site did not list its series.");
      return entries;
    });
  }

  protected async readOptions(): Promise<SearchOptions> {
    const entries = await this.entries();
    return {
      types: options(entries.map((entry) => entry.type ?? "")),
      statuses: options(entries.map((entry) => entry.status ?? "")),
      mainGenres: [],
      genres: options(entries.flatMap((entry) => entry.genres ?? [])),
    };
  }

  protected async list(search: Search, page: number): Promise<Listing> {
    const query = search.query.toLowerCase();
    const matches = (await this.entries()).filter((entry) => {
      const genres = (entry.genres ?? []).map((genre) => genre.toLowerCase());
      return (
        entry.names.includes(query) &&
        (!search.type || entry.type?.toLowerCase() === search.type) &&
        (!search.status || entry.status?.toLowerCase() === search.status) &&
        search.genres.every((genre) => genres.includes(genre))
      );
    });
    return {
      cards: matches.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE),
      isLastPage: page * PAGE_SIZE >= matches.length,
    };
  }

  protected async readDetails(id: string): Promise<Details> {
    const $ = load(await this.recentPage(this.titleUrl(id)));
    const title = text($("div.grid > h1").first());
    if (!title) throw new Error("The site has no series here.");
    const labelled = (label: string) =>
      text(
        $("div.grid > div > span")
          .filter((_, name) => text($(name)) === label)
          .first()
          .parent()
          .next(),
      );
    const cover = /url\(['"]?([^'")]+)/.exec(
      $("[style*=photoURL]").first().attr("style") ?? "",
    )?.[1];
    // The description's box also holds the other titles and the genres on some sites.
    const summary = $("#expand_content p, div.overflow-hidden > p[style*='white-space']").first();
    return {
      title,
      cover: resolveUrl(cover ?? "", this.siteUrl),
      summary: summaryOf(summary),
      authors: names(labelled("Author")),
      artists: names(labelled("Artist")),
      type: labelled("Type"),
      status: labelled("Status"),
      tags: toTags(
        $("a[href*='genre=']")
          .toArray()
          .map((link) => ({
            id: genreName(text($(link))).toLowerCase(),
            name: text($(link)),
          })),
      ),
      // The keywords keep the adult genres that the page's own list leaves out.
      hiddenGenres: names($("meta[name=keywords]").attr("content") ?? ""),
    };
  }

  protected async readChapters(id: string): Promise<ChapterRow[]> {
    const $ = load(await this.recentPage(this.titleUrl(id)));
    return $<Element, string>("#chapters > a")
      .toArray()
      .map((row) => ({
        id: chapterIdFrom($(row).attr("href")),
        label: $(row).attr("title") ?? "",
        date: parseDate($(row).attr("d")),
        locked: this.isLocked($, $(row)),
        thumbnail: imageSrc($(row).find("[style*=background-image]").first()),
      }));
  }

  protected parseReader(html: string): Reader {
    const $ = load(html);
    // The page builds each address from this and the ids its placeholders carry.
    const address = /realUrl\s*=\s*`([^`]+)`/.exec(html)?.[1] ?? "";
    return {
      title: text($("title").first()),
      pages: address
        ? $("#pages > img")
            .toArray()
            .flatMap((image) => {
              const id = $(image).attr("uid");
              return id ? address.replace("${uid}", id) : [];
            })
        : [],
      prose: proseOf($("div.tiptap.novel-reader").first(), this.siteUrl),
    };
  }

  protected async linkedTitle(url: string): Promise<string> {
    const id = titleIdFrom(url);
    if (id || !chapterIdFrom(url)) return id;
    // A chapter's address has the series' number, which is not always what its page goes by.
    const $ = load(await this.page(url));
    return (
      $("a[href*='/series/']")
        .toArray()
        .map((link) => titleIdFrom($(link).attr("href")))
        .find(Boolean) ?? ""
    );
  }
}
