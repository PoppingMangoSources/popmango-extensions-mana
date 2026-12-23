/* SPDX-License-Identifier: GPL-3.0-or-later */

import { CatalogRating, DefinedLanguages, type SourceConfig } from "@mana-app/types";

import { ThemesiaSource } from "../templates/mangathemesia/base.ts";
import { ROWS } from "../templates/mangathemesia/model.ts";

const BASE_URL = "https://lagoonscans.net";

const info = {
  id: "lagoonscans",
  name: "LagoonScans",
  version: "1.0.0",
  description: "Comics from lagoonscans.net.",
  website: BASE_URL,
  rating: CatalogRating.MIXED,
  supportedLanguages: [DefinedLanguages.ENGLISH],
  thumbnail: "LagoonScans.png",
  developers: [{ name: "PoppingMango", github: "https://github.com/PoppingMangoSources" }],
};

const config: SourceConfig = {
  disableUpdateChecks: false,
  cloudflareResolutionURL: BASE_URL,
  owningLinks: ["lagoonscans.net"],
};

export class Target extends ThemesiaSource {
  constructor() {
    super(info, config, {
      directory: "manga",
      sections: [
        ROWS.featured,
        ROWS.today,
        ROWS.popular.weekly,
        ROWS.update,
        ROWS.recommendation,
        ROWS.popular.monthly,
        ROWS.popular.alltime,
      ],
    });
  }
}
