/* SPDX-License-Identifier: GPL-3.0-or-later */

import type { CheerioAPI } from "cheerio";
import { CatalogRating, DefinedLanguages, SectionStyle, type SourceConfig } from "@mana-app/types";

import { clean, text } from "../common/index.ts";
import { asChart, asHero } from "../common/series-source.ts";
import { MadaraSource, type Fact } from "../templates/madara/base.ts";
import { latest, row, type MadaraSection } from "../templates/madara/model.ts";

const BASE_URL = "https://cocomic.co";

const info = {
  id: "cocomic",
  name: "Cocomic",
  version: "1.0.2",
  description: "Manga, manhwa and manhua from cocomic.co.",
  website: BASE_URL,
  rating: CatalogRating.EXPLICIT,
  supportedLanguages: [DefinedLanguages.ENGLISH],
  thumbnail: "Cocomic.png",
  developers: [{ name: "PoppingMango", github: "https://github.com/PoppingMangoSources" }],
};

const config: SourceConfig = {
  disableUpdateChecks: false,
  cloudflareResolutionURL: BASE_URL,
  owningLinks: ["cocomic.co"],
};

/** The site keeps its popular titles in three lanes, behind a tab each. */
const popular = (id: string, period: string, lane: number): MadaraSection => ({
  ...row(id, `Popular Manga • ${period}`, { heading: "Popular Manga", lane }),
  ranked: true,
});

const genre = (title: string, slug: string) =>
  row(slug, title, { heading: title }, SectionStyle.SimpleSingleRow, {
    path: `manga-genre/${slug}`,
    sort: "latest",
  });

const SECTIONS = [
  asHero(row("featured", "Trending", { tiles: ".cc-m-hero a.cc-m-thumb" })),
  asChart(popular("week", "Week", 0)),
  row("trending", "Trending Now", { heading: "Trending Now" }, SectionStyle.SimpleDoubleRow, {
    sort: "trending",
  }),
  row("new", "New Comics", { heading: "New Comics" }, SectionStyle.SimpleSingleRow, {
    sort: "new-manga",
  }),
  { ...latest("Latest Updates"), from: { heading: "Latest Updates" } },
  popular("month", "Month", 1),
  popular("all-time", "All-Time", 2),
  genre("Official Originals", "official-verified"),
  genre("Only Cocomic", "only-cocomic"),
  genre("Smut", "smut"),
  genre("Manhwa", "manhwa"),
  genre("Manhua", "manhua"),
  genre("Action", "action"),
  genre("Manga", "manga"),
  genre("Romance", "romance"),
  genre("Yaoi / BL", "yaoibl"),
];

/** Its own tiles, title page and reader over the theme's addresses. */
export class Target extends MadaraSource {
  /** The answer to the site's own prompt, without which it leaves its adult titles out. */
  protected override readonly headers = { cookie: "wpmanga-adault=1" };

  constructor() {
    super(info, config, {
      directory: "manga",
      selectors: {
        main: "body",
        tile: ".mobile-swimlane-card, .asura-card, .c-tabs-item__content",
        name: ".swimlane-title, .asura-card-title, .rel-title, .post-title a",
        score: ".swimlane-rating, .asura-badge-rating, .total_votes",
        type: ".asura-badge-type",
        chapter: ".chapter-num, .asura-chap-num, .latest-chap a",
        chapterRow: ".chapter-row, .asura-chap-row",
        chapterAge: ".chapter-time, .asura-chap-time",
        title: ".asura-series-title",
        cover: ".asura-poster-img",
        summary: ".asura-synopsis-content",
        // Chapter numbers are filed as genres too.
        genres: ".asura-genre-tag:not([href*='/manga-genre/ch-'])",
        related: ".asura-related-card",
        pages: ".asura-stream-images img",
      },
      sections: SECTIONS,
    });
  }

  protected override facts($: CheerioAPI): (fact: Fact) => string {
    const chip = (label: string) => {
      const value = $(".asura-chip")
        .filter((_, each) => text($(each).find(".chip-label").first()).startsWith(label))
        .find(".author-name-text, .chip-val")
        .last();
      return clean(value.text());
    };
    const said: Partial<Record<Fact, string>> = {
      author: chip("Author"),
      artist: chip("Artist"),
      released: chip("Year"),
      type: text($(".asura-hero-badge-type").first()),
      status: text($(".asura-badge-status").first()),
    };
    return (fact) => said[fact] ?? "";
  }
}
