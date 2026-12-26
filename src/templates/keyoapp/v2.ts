/* SPDX-License-Identifier: GPL-3.0-or-later */

import { load, type Cheerio, type CheerioAPI } from "cheerio";
import type { Element } from "domhandler";
import type { Option } from "@mana-app/types";

import {
  absoluteImage,
  imageSrc,
  parseDate,
  parseStatus,
  relativeTime,
  summaryOf,
  text,
  textsOf,
  withQuery,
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
import { V2_SORTS, type HomeSection, type Search, type SearchOptions } from "./model.ts";

const PAGE_SIZE = 20;

/** Series and chapters are both one word after the host, so only the page says which it is. */
function pathOf(href: string | undefined): string {
  return /^(?:https?:\/\/[^/]+)?\/([^/?#]+)/.exec(href ?? "")?.[1] ?? "";
}

/** The second version of the software, which answers searches and chapter lists as JSON. */
/**
 * A home card names no type, and the site writes "[ Novel ]" before only some of its novels. The
 * novel rows list nothing else, so their cards are said to be novels.
 */
function novelsIn({ from, browse }: HomeSection, cards: Card[]): Card[] {
  const novels = browse?.type === "novel" || ("path" in from && /[?&]type=novel\b/.test(from.path));
  return novels ? cards.map((card) => ({ ...card, novel: true })) : cards;
}

export class KeyoappV2Source extends KeyoappSource {
  protected readonly sorts = V2_SORTS;

  /** Whether a title is a novel, once its page has said so. */
  private readonly novels = new Map<string, boolean>();

  protected titleUrl(id: string): string {
    return `${this.siteUrl}/${id}`;
  }

  protected chapterUrl(_titleId: string, id: string): string {
    return `${this.siteUrl}/${id}`;
  }

  private parseCard($: CheerioAPI, element: Element): Card | undefined {
    const link = $(element);
    const id = pathOf(link.attr("href"));
    const title = link.attr("title")?.trim() || text(link.find("h2, h3").first());
    const cover = absoluteImage(link.find("img").first(), this.siteUrl);
    if (!id || !title || !cover) return undefined;
    const [score, reviews] = [
      text(link.find("span.inline-flex > .font-semibold").first()),
      text(link.find("span.inline-flex > .opacity-70").first()).replace(/\D/g, ""),
    ];
    const discount = text(link.find(".ps-off").first());
    // Where a card has no type, the site marks a novel with an icon by its name.
    const novel = link.find("svg[aria-label='Novel']").length > 0;
    return {
      id,
      title,
      cover,
      ...(novel ? { novel } : {}),
      type: link.attr("data-type") ?? "",
      status: link.attr("data-status") ?? "",
      genres: textsOf($, link.find("span.rounded-full")),
      ...(score ? { score } : {}),
      ...(reviews ? { comments: reviews } : {}),
      ...(discount ? { discount: discount.replace("OFF", "Off") } : {}),
    };
  }

  /** A card in Recently Updated, which lists the newest chapters. */
  private parseUpdate($: CheerioAPI, element: Element): Card | undefined {
    const card = $(element);
    const link = card.find(".ru-title a").first();
    const id = pathOf(link.attr("href"));
    const cover = absoluteImage(card.find("img.ru-cover-img").first(), this.siteUrl);
    if (!id || !cover) return undefined;
    return {
      id,
      title: text(link),
      cover,
      chapters: card
        .find("a.ru-row")
        .toArray()
        .map((row) => ({
          label: text($(row).find(".ru-ch")),
          age: relativeTime(parseDate($(row).find("time").attr("datetime"))),
          locked: $(row).attr("data-ch-locked") === "1",
        })),
    };
  }

  private cards($: CheerioAPI, nodes: Cheerio<Element>): Card[] {
    const cards = new Map<string, Card>();
    for (const element of nodes.toArray()) {
      const card =
        element.name === "article" ? this.parseUpdate($, element) : this.parseCard($, element);
      if (card && !cards.has(card.id)) cards.set(card.id, card);
    }
    return [...cards.values()];
  }

  protected parseHome(html: string, sections: readonly HomeSection[]): Map<string, Card[]> {
    const $ = load(html);
    const rows = new Map<string, Card[]>();
    for (const section of sections) {
      const { id, from } = section;
      let nodes: Cheerio<Element> | undefined;
      if ("selector" in from) nodes = $<Element, string>(from.selector);
      if ("heading" in from) {
        // A heading can be drawn again for phones; the first with cards under it is the row.
        nodes = $<Element, string>("section")
          .filter((_, section) => text($(section).find("h2").first()) === from.heading)
          .filter((_, section) => $(section).find("a[data-slide-card]").length > 0)
          .first()
          .find("a[data-slide-card]");
      }
      const cards = nodes ? novelsIn(section, this.cards($, nodes)) : [];
      if (cards.length > 0) rows.set(id, cards);
    }
    return rows;
  }

  protected async readRow(section: HomeSection): Promise<Card[]> {
    const { from } = section;
    if (!("path" in from)) return [];
    const $ = load(await this.page(`${this.siteUrl}${from.path}`));
    return novelsIn(
      section,
      this.cards($, $<Element, string>("article.ru-card, a[data-slide-card]")),
    );
  }

  protected async readOptions(): Promise<SearchOptions> {
    const $ = load(await this.page(`${this.siteUrl}/?browse=1`));
    const offered = (name: string): Option[] =>
      $("a.fsel-opt")
        .toArray()
        .flatMap((element) => {
          const [, key, value] =
            /[?&](type|status|tag\[\])=([^&]+)/.exec(
              decodeURIComponent(($(element).attr("href") ?? "").replace(/\+/g, " ")),
            ) ?? [];
          const title = genreName(text($(element).find(".fsel-opt-label")));
          return key === name && value && title ? [{ id: value, title }] : [];
        });
    return {
      types: offered("type"),
      statuses: offered("status"),
      mainGenres: [],
      genres: offered("tag[]"),
    };
  }

  protected async list(search: Search, page: number): Promise<Listing> {
    const { html, has_more } = await this.data<{ html: string; has_more: boolean }>(
      withQuery(`${this.siteUrl}/`, {
        _ajax: "search",
        q: search.query,
        sort: search.sort,
        type: search.type,
        status: search.status,
        "tag[]": search.genres,
        offset: (page - 1) * PAGE_SIZE,
      }),
    );
    const $ = load(html);
    return { cards: this.cards($, $<Element, string>("a.group[href]")), isLastPage: !has_more };
  }

  protected async readDetails(id: string): Promise<Details> {
    const $ = load(await this.recentPage(this.titleUrl(id)));
    const title = text($("[data-series-uid]").length > 0 ? $("h1").first() : $());
    if (!title) throw new Error("The site has no series here.");

    // The page comes in three layouts, and each says who made a title and what it is its own way.
    const labelled = (label: string) =>
      text(
        $("div.bg-surface.rounded-lg")
          .filter((_, block) => text($(block).find(".text-xs").first()) === label)
          .first()
          .find("span.text-sm")
          .first(),
      );
    const credited = (role: string) =>
      $(".l3-person")
        .toArray()
        .filter((person) => text($(person).find(".l3-role")) === role)
        .flatMap((person) => names(text($(person).find(".truncate"))));
    // "Mangatoon · Action · Ongoing": the type, a genre and the status.
    const meta = text($(".l2-meta span").first()).split(" · ").filter(Boolean);
    const facts = [...meta, ...textsOf($, $(".l3-fact"))].map((fact) =>
      fact.replace(/ series$/i, ""),
    );
    const status = facts.find((fact) => parseStatus(fact) !== undefined) ?? "";
    const type = labelled("Type") || (facts.find((fact) => fact !== status) ?? "");
    this.novels.set(id, /novel/i.test(type));
    const byline = text($("p.l2-by").first()).replace(/^By\s*/, "");
    const tagline = $(".l2-tagline a");

    return {
      title,
      cover:
        imageSrc($(".l2-poster img").first()) ||
        ($("meta[property='og:image']").attr("content") ?? ""),
      summary: summaryOf($("#series-desc").first()),
      authors: [...names(byline || labelled("Author")), ...credited("Author")],
      artists: [...names(labelled("Artist")), ...credited("Artist")],
      type,
      status: labelled("Status") || status,
      tags: toTags(
        (tagline.length > 0 ? tagline : $("a[href*='tag%5B%5D']"))
          .toArray()
          .map((link) => ({ id: text($(link)).toLowerCase(), name: text($(link)) })),
      ),
    };
  }

  /**
   * Some novels are pictures of their pages, and a chapter doesn't say it is one. The title's
   * page does, and has usually been read by the time a chapter is opened.
   */
  protected override async isNovel(id: string): Promise<boolean> {
    if (!this.site.sections.some((section) => section.id === "novels")) return false;
    if (!this.novels.has(id)) await this.readDetails(id).catch(() => undefined);
    return this.novels.get(id) ?? false;
  }

  protected async readChapters(id: string): Promise<ChapterRow[]> {
    const { rows_html } = await this.data<{ rows_html: string }>(
      withQuery(`${this.siteUrl}/`, { _chapters_html: 1, series_slug: id }),
    );
    const $ = load(rows_html);
    return $("a.chapter-row")
      .toArray()
      .map((row) => ({
        id: pathOf($(row).attr("href")),
        label: $(row).attr("data-ch-label") ?? "",
        date: parseDate($(row).attr("data-ch-date")),
        locked: $(row).attr("data-ch-locked") === "1",
        thumbnail: $(row).attr("data-ch-cover") ?? "",
      }));
  }

  protected parseReader(html: string): Reader {
    const $ = load(html);
    const pages = $<Element, string>("#strip-reader .reader-page");
    // A novel's pages are notes with text in them, and pictures between those.
    const written = pages.filter((_, page) => $(page).find(".prose-note").length > 0).length > 0;
    return {
      title: text($("h1").first()) || text($("title").first()),
      pages: pages.toArray().flatMap((page) => imageSrc($(page)) || []),
      prose: written
        ? pages
            .toArray()
            .map((page) => {
              const note = $(page).find(".prose-note");
              return proseOf(note.length > 0 ? note : $(page), this.siteUrl);
            })
            .join("\n")
        : "",
    };
  }

  protected async linkedTitle(url: string): Promise<string> {
    const $ = load(await this.page(url));
    return (
      $("#sidebar-ch-list[data-series-slug]").attr("data-series-slug") ??
      $("[data-series-slug]").first().attr("data-series-slug") ??
      ""
    );
  }
}
