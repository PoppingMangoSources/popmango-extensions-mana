/* SPDX-License-Identifier: GPL-3.0-or-later */

import type { CheerioAPI } from "cheerio";
import {
  CatalogRating,
  DefinedLanguages,
  type HttpClient,
  type SourceConfig,
} from "@mana-app/types";

import { IMAGE_ACCEPT, imageClient, withQuery } from "../common/index.ts";
import { MadaraSource } from "../templates/madara/base.ts";
import { ROWS, SELECTORS, latest, slider } from "../templates/madara/model.ts";

const BASE_URL = "https://toonily.com";

const info = {
  id: "toonily",
  name: "Toonily",
  version: "1.0.2",
  description: "Manhwa from toonily.com.",
  website: BASE_URL,
  rating: CatalogRating.EXPLICIT,
  supportedLanguages: [DefinedLanguages.ENGLISH],
  thumbnail: "Toonily.png",
  developers: [{ name: "PoppingMango", github: "https://github.com/PoppingMangoSources" }],
};

const config: SourceConfig = {
  disableUpdateChecks: false,
  cloudflareResolutionURL: BASE_URL,
  owningLinks: ["toonily.com"],
};

export class Target extends MadaraSource {
  /** The answer to the site's own prompt, without which it leaves its adult titles out. */
  protected override readonly headers = { cookie: "toonily-mature=1" };

  /** Pages are refused without the site's referer. Covers are on another host, and are not. */
  private readonly images = imageClient({ referer: `${BASE_URL}/`, accept: IMAGE_ACCEPT });

  constructor() {
    super(info, config, {
      directory: "serie",
      type: "Manhwa",
      selectors: {
        tile: `${SELECTORS.tile}, .comic-slider-section li`,
        name: `${SELECTORS.name}, .txt span, .related-title`,
        genres: `${SELECTORS.genres}, .wp-manga-tags-list a`,
        summary: ".summary__content",
        related: ".related-item",
        // Every chapter ends on a banner of the site's own.
        pages: "img.wp-manga-chapter-img:not([data-src*='/assets/']):not([src*='/assets/'])",
      },
      sections: [
        slider("New On Toonily"),
        ROWS.trending,
        ROWS.views,
        latest("Latest Releases"),
        ROWS.new,
      ],
    });
  }

  /** The site moved its search, and keeps no page number when sent there from where it was. */
  protected override searchUrl(
    query: string,
    page: number,
    params: Parameters<MadaraSource["searchUrl"]>[2],
  ): string {
    const words = query && `${encodeURIComponent(query.replace(/\s+/g, "-"))}/`;
    return withQuery(`${BASE_URL}/search/${words}${page > 1 ? `page/${page}/` : ""}`, params);
  }

  /** The site follows each summary with paragraphs written for search engines. */
  protected override summary($: CheerioAPI): string {
    return super.summary($).replace(/\n*[^\n]+ is an? [\w-]+ Korean [^\n]*manhwa[\s\S]*$/, "");
  }

  getPageTransport(): HttpClient {
    return this.images;
  }
}
