/* SPDX-License-Identifier: GPL-3.0-or-later */

import type { Cheerio, CheerioAPI } from "cheerio";
import type { Element } from "domhandler";

import { absoluteImage, clean, text, textsOf } from "../../common/index.ts";
import type { Card } from "../../common/series.ts";
import { ReadNovelFullSource, TYPE, lineOf, scoreOf, type TitleMarkup } from "./base.ts";

/** Its newer markup, where the front page has a `.home-recommendations` board. */
export abstract class ReadNovelFullModernSource extends ReadNovelFullSource {
  protected readonly at: TitleMarkup = {
    title: ".m-desc h1.tit",
    summary: "h4.abstract + div.txt",
    score: ".m-desc .vote",
    facts: ".m-imgtxt .item",
    factName: (fact) => fact.find(".glyphicon").attr("title") ?? "",
  };

  protected readonly next = ".jump-pc strong + a[href]:not([href^='javascript'])";

  /** Small covers have a bigger one beside them, `1234ss.jpg` being `1234s.jpg`. */
  private cover(image: Cheerio<Element>): string {
    return absoluteImage(image, this.siteUrl).replace(/(\/\d+s)s(?=\.\w+$)/, "$1");
  }

  private tiles($: CheerioAPI, tiles: Cheerio<Element>): Card[] {
    return this.cardsOf(tiles, (node) => {
      const tile = $(node);
      const link = tile.find("h3.tit a").first();
      const newest = tile.find("a.chapter").first();
      const label = newest.attr("title") || text(newest);
      return {
        id: this.titleId(link),
        title: text(link),
        cover: this.cover(tile.find(".pic img").first()),
        genres: textsOf($, tile.find("a[href*='/genre/']")),
        score: scoreOf(text(tile.find(".core span").first())),
        ...(label ? { chapters: [lineOf(label)] } : {}),
      };
    });
  }

  private releases($: CheerioAPI, rows: Cheerio<Element>): Card[] {
    return this.cardsOf(rows, (node) => {
      const row = $(node);
      const link = row.find("a.home-release-title");
      return {
        id: this.titleId(link),
        title: text(link),
        cover: this.cover(row.find(".home-release-pic img")),
        type: TYPE,
        chapters: [
          lineOf(text(row.find(".chapter-full")), text(row.find(".home-release-time"))),
        ].filter(({ label }) => label),
      };
    });
  }

  protected featured($: CheerioAPI): Card[] {
    return this.tiles($, $(".home-recommendations div.li"));
  }

  private section($: CheerioAPI, heading: string): Cheerio<Element> {
    return $("div.g-tit")
      .filter((_, node) => clean($(node).find("h3").text()) === heading)
      .first()
      .parent();
  }

  protected under($: CheerioAPI, heading: string): Card[] {
    const section = this.section($, heading);
    const releases = this.releases($, section.find("ul.home-release-list li"));
    return releases.length > 0 ? releases : this.tiles($, section.find(".home-shelf-grid div.li"));
  }

  protected listed($: CheerioAPI): Card[] {
    return this.tiles($, $("div.li-row div.li"));
  }

  protected relatedTo($: CheerioAPI): Card[] {
    return this.cardsOf(this.section($, this.site.related ?? "").find("ul.ul-list6 li"), (node) => {
      const link = $(node).find("a.con");
      return {
        id: this.titleId(link),
        title: text(link),
        cover: this.cover($(node).find(".pic img")),
      };
    });
  }
}
