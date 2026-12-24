/* SPDX-License-Identifier: GPL-3.0-or-later */

import { CatalogRating, DefinedLanguages, type SourceConfig } from "@mana-app/types";

import { ObsidianSource } from "../templates/obsidian/base.ts";
import { ROWS } from "../templates/obsidian/model.ts";

const BASE_URL = "https://kencomics.com";

const info = {
  id: "kenscans",
  name: "KenScans",
  version: "1.0.0",
  description: "Manga, manhwa and manhua from kencomics.com.",
  website: BASE_URL,
  rating: CatalogRating.MIXED,
  supportedLanguages: [DefinedLanguages.ENGLISH],
  thumbnail: "KenScans.png",
  developers: [{ name: "PoppingMango", github: "https://github.com/PoppingMangoSources" }],
};

const config: SourceConfig = {
  disableUpdateChecks: false,
  cloudflareResolutionURL: BASE_URL,
  owningLinks: ["kencomics.com"],
};

export class Target extends ObsidianSource {
  constructor() {
    super(info, config, {
      sections: [
        ROWS.heroSlides,
        ROWS.pinned,
        ROWS.discounted,
        ROWS.popularToday,
        ROWS.latest,
        ROWS.topRated,
        ROWS.recentlyAdded,
        ROWS.picks,
        ROWS.completed,
      ],
    });
  }
}
