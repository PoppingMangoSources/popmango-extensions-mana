/* SPDX-License-Identifier: GPL-3.0-or-later */

import type { SourceConfig, SourceInfo } from "@mana-app/types";
import type { Cheerio, CheerioAPI } from "cheerio";
import type { Element } from "domhandler";

import { absoluteImage, clean, text } from "../../common/index.ts";
import type { Card } from "../../common/series.ts";
import { ReadNovelFullSource, TYPE, lineOf, type TitleMarkup } from "./base.ts";
import type { NovelSite } from "./model.ts";

/** Its first markup, where rows are under `.header-list` and lists are `h3.novel-title`. */
export abstract class ReadNovelFullClassicSource extends ReadNovelFullSource {
  protected readonly at: TitleMarkup = {
    title: ".books h3.title",
    summary: ".desc-text",
    score: "[itemprop='ratingValue']",
    facts: "ul.info-meta > li",
    factName: (fact) => text(fact.find("h3").first()).replace(/:$/, ""),
  };

  protected readonly next = "ul.pagination li.next:not(.disabled) a";

  constructor(
    info: SourceInfo & { website: string },
    config: SourceConfig,
    site: NovelSite,
    /** Where a cover is by its title's id. The newest chapters are listed without any. */
    private readonly covers: string,
  ) {
    super(info, config, site);
  }

  protected featured(): Card[] {
    return [];
  }

  private card(link: Cheerio<Element>): Card {
    const id = this.titleId(link);
    return { id, title: link.attr("title") || text(link), cover: `${this.covers}${id}.jpg` };
  }

  protected under($: CheerioAPI, heading: string): Card[] {
    const section = $("div.header-list")
      .filter((_, node) => clean($(node).find("h2").text()) === heading)
      .first()
      .parent();
    const releases = section.find(".row:has(.col-chap)");
    if (releases.length > 0) {
      return this.cardsOf(releases, (node) => ({
        ...this.card($(node).find("h3 a").first()),
        type: TYPE,
        chapters: [
          lineOf($(node).find(".col-chap a").attr("title") ?? "", text($(node).find(".col-time"))),
        ].filter(({ label }) => label),
      }));
    }
    return this.cardsOf(section.find("a[title]:has(img)"), (node) => {
      // A finished one is labelled "Full - 120 chapters".
      const length = /\d+ chapters$/i.exec(text($(node).find(".caption small")))?.[0];
      return { ...this.card($(node)), ...(length ? { count: length.replace("c", "C") } : {}) };
    });
  }

  protected listed($: CheerioAPI): Card[] {
    return this.cardsOf($("h3.novel-title a"), (node) => {
      const row = $(node).closest(".row");
      const newest = row.find("a:has(.chapter-title)").attr("title");
      return {
        ...this.card($(node)),
        note: text(row.find(".author").first()),
        ...(newest ? { chapters: [lineOf(newest)] } : {}),
      };
    });
  }

  protected relatedTo($: CheerioAPI): Card[] {
    return this.cardsOf($("a.related-novel__link"), (node) => ({
      ...this.card($(node)),
      cover: absoluteImage($(node).find("img"), this.siteUrl),
    }));
  }
}
