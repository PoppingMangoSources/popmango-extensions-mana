/* SPDX-License-Identifier: GPL-3.0-or-later */

import { CatalogRating, DefinedLanguages, type SourceConfig } from "@mana-app/types";

import { ObsidianSource } from "../templates/obsidian/base.ts";
import { ROWS } from "../templates/obsidian/model.ts";

const BASE_URL = "https://renascans.net";

const info = {
  id: "renascans",
  name: "RenaScans",
  version: "1.0.0",
  description: "Manga, manhwa and manhua from renascans.net.",
  website: BASE_URL,
  rating: CatalogRating.MIXED,
  supportedLanguages: [DefinedLanguages.ENGLISH],
  thumbnail: "RenaScans.png",
  developers: [{ name: "PoppingMango", github: "https://github.com/PoppingMangoSources" }],
};

const config: SourceConfig = {
  disableUpdateChecks: false,
  cloudflareResolutionURL: BASE_URL,
  owningLinks: ["renascans.net"],
};

export class Target extends ObsidianSource {
  constructor() {
    super(info, config, {
      addedDates: true,
      sections: [ROWS.slides, ROWS.trending, ROWS.latest, ROWS.mostPopular],
    });
  }
}
