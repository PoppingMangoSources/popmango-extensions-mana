/* SPDX-License-Identifier: GPL-3.0-or-later */

import {
  CatalogRating,
  CloudflareError,
  DefinedLanguages,
  type ChapterData,
  type SourceConfig,
} from "@mana-app/types";

import { MadaraSource } from "../templates/madara/base.ts";
import { ROWS, chart, latest, slider } from "../templates/madara/model.ts";

const BASE_URL = "https://bunmanga.com";

const info = {
  id: "bunmanga",
  name: "BunManga",
  version: "1.0.1",
  description: "Manga and manhwa from bunmanga.com.",
  website: BASE_URL,
  rating: CatalogRating.EXPLICIT,
  supportedLanguages: [DefinedLanguages.ENGLISH],
  thumbnail: "BunManga.png",
  developers: [{ name: "PoppingMango", github: "https://github.com/PoppingMangoSources" }],
};

const config: SourceConfig = {
  disableUpdateChecks: false,
  cloudflareResolutionURL: BASE_URL,
  owningLinks: ["bunmanga.com"],
};

export class Target extends MadaraSource {
  constructor() {
    super(info, config, {
      directory: "manga",
      sections: [
        slider("Popular"),
        chart("Top Daily"),
        ROWS.trending,
        latest("Latest Manga Updates"),
        ROWS.views,
        ROWS.new,
      ],
    });
  }

  /** The site's password page is refused the way a challenge is, and the app takes it for one. */
  override async getChapterData(contentId: string, chapterId: string): Promise<ChapterData> {
    try {
      return await super.getChapterData(contentId, chapterId);
    } catch (error) {
      if (!(error instanceof CloudflareError)) throw error;
      // A challenge would cover the title's page too.
      await this.page(this.titleUrl(contentId));
      throw new Error("BunManga has put a password on this chapter. Read it on the website.");
    }
  }
}
