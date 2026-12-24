/* SPDX-License-Identifier: GPL-3.0-or-later */

import { load, type Cheerio, type CheerioAPI } from "cheerio";
import type { Element } from "domhandler";
import { Body, SearchPickerSheet, type Option } from "@mana-app/types";

import {
  absoluteImage,
  challengeAtRoot,
  clean,
  hasNextPage,
  parseDate,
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
  toTags,
  type Card,
  type ChapterRow,
  type Details,
  type Listing,
} from "../../common/series.ts";
import { KeyoappSource } from "./base.ts";
import { LIVEWIRE_SORTS, type HomeSection, type Search, type SearchOptions } from "./model.ts";

const LOCKS = "img[alt=VIP], img[alt=Coin]";

function titleIdFrom(href: string | undefined): string {
  return /\/series\/([^/?#]+)/.exec(href ?? "")?.[1] ?? "";
}

function chapterIdFrom(href: string | undefined): string {
  return /\/read\/([^/?#]+)/.exec(href ?? "")?.[1] ?? "";
}

/** Months are "2mos ago" here, a spelling the date reader does not know. */
function dateOf(age: string): Date | undefined {
  return parseDate(age.replace(/mos\b/, "mo"));
}

/** A page without what nothing here reads. Its icons, comments and indents are almost half of it. */
const trimmed = (html: string): string =>
  html.replace(/<(svg|script|style)\b[\s\S]*?<\/\1>|<!--[\s\S]*?-->/g, "").replace(/\s+/g, " ");

/**
 * The posters of Latest Chapters, cut out of an answer that has the whole front page. Parsing all
 * of it once for each tab kept the app's own thread busy long enough to be seen.
 */
function postersIn(html: string): string {
  return [...html.matchAll(/<div [^>]*\blatest-poster\b/g)]
    .map(({ index }) => {
      let depth = 0;
      for (const tag of html.slice(index).matchAll(/<(\/?)div\b/g)) {
        depth += tag[1] ? -1 : 1;
        if (depth === 0) return html.slice(index, index + tag.index);
      }
      return "";
    })
    .join("</div>")
    .concat("</div>");
}

/** The third version of the software, built on Laravel Livewire. */
export class KeyoappLivewireSource extends KeyoappSource {
  protected readonly sorts = LIVEWIRE_SORTS;

  protected titleUrl(id: string): string {
    return `${this.siteUrl}/series/${id}`;
  }

  protected chapterUrl(_titleId: string, id: string): string {
    return `${this.siteUrl}/read/${id}`;
  }

  /** Search here takes one genre at a time. */
  protected override genreField(
    field: Parameters<typeof SearchPickerSheet>[0],
  ): ReturnType<typeof SearchPickerSheet> {
    return SearchPickerSheet(field);
  }

  /** A title has a link on its cover and another on its name; only the first has a picture. */
  private parseCard($: CheerioAPI, link: Cheerio<Element>): Card | undefined {
    const id = titleIdFrom(link.attr("href"));
    const title = clean(link.attr("title"));
    const cover = absoluteImage(link.find("img[src]").first(), this.siteUrl);
    if (!id || !title || !cover) return undefined;
    const rank = link.find("[data-slider-rank]").attr("data-slider-rank");
    // Over the cover, "One-shot" or "Colored" after an emoji. Most covers have only a flag.
    const said = textsOf(
      $,
      link.find("span, div").filter((_, node) => $(node).children().length === 0),
    );
    const type =
      said.flatMap((label) => /^[^ -~]\S*\s+([A-Z].*)$/.exec(label)?.[1] ?? [])[0] ??
      // A search result says it only in the address of its language, as `main_genres=manga`.
      /[?&]main_genres=([\w-]+)/.exec(
        link.parent().find("a[href*='main_genres=']").attr("href") ?? "",
      )?.[1] ??
      "";
    // A slide names its newest chapter on the sites that show one there.
    const slide = said.find((label) => /^chapter \d/i.test(label));
    const poster = link.closest(".latest-poster");
    return {
      id,
      title,
      cover,
      type,
      ...(rank ? { rank: `#${rank}` } : {}),
      ...(rank && slide ? { chapters: [{ label: slide, age: "", locked: false }] } : {}),
      ...(poster.length > 0
        ? {
            chapters: poster
              .find("a[href*='/read/']")
              .toArray()
              .map((chapter) => ({
                label: clean($(chapter).attr("title")),
                age: relativeTime(dateOf(text($(chapter).children("span").last()))),
                locked: $(chapter).find(LOCKS).length > 0,
              })),
          }
        : {}),
    };
  }

  private cards($: CheerioAPI, around: Cheerio<Element>): Card[] {
    const cards = new Map<string, Card>();
    for (const link of around.find("a[href*='/series/']").toArray()) {
      const card = this.parseCard($, $(link));
      if (card && !cards.has(card.id)) cards.set(card.id, card);
    }
    return [...cards.values()];
  }

  protected parseHome(html: string, sections: readonly HomeSection[]): Map<string, Card[]> {
    const $ = load(trimmed(html));
    const rows = new Map<string, Card[]>();
    for (const { id, from } of sections) {
      let around: Cheerio<Element> | undefined;
      if ("selector" in from) around = $<Element, string>(from.selector);
      if ("heading" in from) {
        around = $<Element, string>("h2")
          .filter((_, title) => text($(title)) === from.heading)
          .first()
          .parent();
        while (around.length > 0 && around.find("h2").length === 1) {
          if (around.find("a[href*='/series/'] img").length > 0) break;
          around = around.parent();
        }
        if (around.find("h2").length !== 1) around = undefined;
      }
      const cards = around ? this.cards($, around) : [];
      if (cards.length > 0) rows.set(id, cards);
    }
    return rows;
  }

  /** A tab is a call on the front page's own component, answered only within its session. */
  protected async readRow({ from }: HomeSection): Promise<Card[]> {
    if (!("tab" in from)) return [];
    const page = await this.recentPage(`${this.siteUrl}/`);
    const main = page.slice(page.indexOf('id="main-content"'));
    const $ = load(
      (/<script[^>]*\bdata-update-uri[^>]*>/.exec(page)?.[0] ?? "") +
        "</script>" +
        (/<div[^>]*\bwire:snapshot="[^"]*"[^>]*>/.exec(main)?.[0] ?? ""),
    );
    const script = $("script[data-update-uri]");
    const snapshot = $("div").attr("wire:snapshot");
    const address = script.attr("data-update-uri");
    if (!snapshot || !address) return [];
    let answer: { components?: { effects?: { html?: string } }[] };
    try {
      const response = await this.http.post(
        address,
        Body.json({
          _token: script.attr("data-csrf") ?? "",
          components: [
            {
              snapshot,
              updates: {},
              calls: [{ method: "switchType", params: [from.tab], metadata: {} }],
            },
          ],
        }),
        { headers: { "x-livewire": "1" } },
      );
      answer = await response.json();
    } catch (error) {
      throw challengeAtRoot(error, this.siteUrl);
    }
    const tab = load(trimmed(postersIn(answer.components?.[0]?.effects?.html ?? "")));
    return this.cards(tab, tab<Element, string>(".latest-poster"));
  }

  protected async readOptions(): Promise<SearchOptions> {
    const $ = load(await this.page(`${this.siteUrl}/search`));
    const offered = (name: string): Option[] =>
      $(`select[wire\\:model\\.live='${name}'] option`)
        .toArray()
        .flatMap((option) => {
          const id = $(option).attr("value");
          const title = genreName(text($(option)));
          return id && title ? [{ id, title }] : [];
        });
    return {
      types: offered("type"),
      statuses: offered("status"),
      mainGenres: offered("main_genres"),
      genres: offered("genre"),
    };
  }

  protected async list(search: Search, page: number): Promise<Listing> {
    const [genre = ""] = search.genres;
    // Search knows a genre by its number, and a title's page links it by name.
    const named = genre !== "" && !/^\d+$/.test(genre);
    const $ = load(
      await this.page(
        withQuery(`${this.siteUrl}/${named ? `genres/${genre}` : "search"}`, {
          title: search.query,
          sort: search.sort === "default" ? undefined : search.sort,
          status: search.status,
          type: search.type,
          main_genres: search.mainGenre,
          genre: named ? undefined : genre,
          page: page > 1 ? page : undefined,
        }),
      ),
    );
    return {
      cards: this.cards($, $<Element, string>("main#main-content")),
      isLastPage: !hasNextPage($, "a[rel=next]"),
    };
  }

  protected async readDetails(id: string): Promise<Details> {
    const $ = load(await this.recentPage(this.titleUrl(id)));
    const title = text($("h1").first());
    if (!title) throw new Error("The site has no series here.");
    const fact = (label: RegExp) =>
      $("[data-testid=series-facts] dt")
        .filter((_, name) => label.test(text($(name))))
        .first()
        .next("dd");
    const people = (label: RegExp) => {
      const linked = textsOf($, fact(label).find("a"));
      return linked.length > 0 ? linked : names(text(fact(label)));
    };
    return {
      title,
      cover: $("meta[property='og:image']").attr("content") ?? "",
      summary: $("#expand_content p")
        .toArray()
        .map((paragraph) => summaryOf($(paragraph)))
        .filter(Boolean)
        .join("\n\n"),
      authors: people(/^Authors?$/),
      artists: people(/^Artists?$/),
      type: text(fact(/^Format$/)),
      status: text(fact(/^Status$/)),
      tags: toTags(
        $("a[href*='/genres/']")
          .toArray()
          .map((link) => ({
            id: /\/genres\/([^/?#]+)/.exec($(link).attr("href") ?? "")?.[1] ?? "",
            name: text($(link)),
          })),
      ),
      otherTitles: textsOf($, $("[data-testid=series-other-names] li")),
      facts: [
        { key: "Chapters", value: text(fact(/^Chapters$/)).replace("·", "•") },
        { key: "Translated By", value: text(fact(/^Translated by$/i)) },
      ],
    };
  }

  protected async readChapters(id: string): Promise<ChapterRow[]> {
    const $ = load(await this.recentPage(this.titleUrl(id)));
    return $("#chapters > div")
      .toArray()
      .map((element) => {
        const row = $(element);
        const link = row.find("a[href*='/read/']").first();
        return {
          id: chapterIdFrom(link.attr("href")),
          label: link.attr("title") ?? "",
          // The price is small print too, but in a span.
          date: dateOf(text(row.find("div.text-xs").first())),
          locked: row.find(LOCKS).length > 0,
          thumbnail: absoluteImage(link.find("img").first(), this.siteUrl),
        };
      });
  }

  /** The reader keeps its pages as JSON inside a script's string. */
  protected parseReader(html: string): Reader {
    const $ = load(html);
    const script = $("[x-data^=immersiveReader]").attr("x-data") ?? "";
    const written = /JSON\.parse\('((?:[^'\\]|\\.)*)'\)/.exec(script)?.[1];
    const pages = written
      ? (JSON.parse(JSON.parse(`"${written}"`) as string) as { path?: string }[])
      : [];
    return {
      title: text($("title").first()),
      pages: pages.flatMap(({ path }) => path || []),
      prose: "",
    };
  }

  protected async linkedTitle(url: string): Promise<string> {
    const id = titleIdFrom(url);
    if (id || !chapterIdFrom(url)) return id;
    const $ = load(await this.page(url));
    return titleIdFrom($("a[href*='/series/']").first().attr("href"));
  }
}
