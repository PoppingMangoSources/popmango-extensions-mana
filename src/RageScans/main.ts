/* SPDX-License-Identifier: GPL-3.0-or-later */

import { CatalogRating, DefinedLanguages, type SourceConfig } from "@mana-app/types";

import { ThemesiaSource } from "../templates/mangathemesia/base.ts";
import { ROWS } from "../templates/mangathemesia/model.ts";

const BASE_URL = "https://ragescans.com";

const info = {
  id: "ragescans",
  name: "RageScans",
  version: "1.0.2",
  description: "Comics from ragescans.com.",
  website: BASE_URL,
  rating: CatalogRating.MIXED,
  supportedLanguages: [DefinedLanguages.ENGLISH],
  thumbnail: "RageScans.png",
  developers: [{ name: "PoppingMango", github: "https://github.com/PoppingMangoSources" }],
};

const config: SourceConfig = {
  disableUpdateChecks: false,
  cloudflareResolutionURL: BASE_URL,
  owningLinks: ["ragescans.com"],
};

export class Target extends ThemesiaSource {
  constructor() {
    super(info, config, {
      directory: "manga",
      sections: [
        ROWS.featured,
        ROWS.charts.weekly,
        ROWS.today,
        ROWS.newest,
        ROWS.recommendation,
        ROWS.charts.monthly,
        ROWS.charts.alltime,
      ],
    });
  }
}
