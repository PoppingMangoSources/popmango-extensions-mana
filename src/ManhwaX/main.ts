/* SPDX-License-Identifier: GPL-3.0-or-later */

import { CatalogRating, DefinedLanguages, type SourceConfig } from "@mana-app/types";

import { ThemesiaSource } from "../templates/mangathemesia/base.ts";
import { ROWS } from "../templates/mangathemesia/model.ts";

const BASE_URL = "https://manhwax.top";

const info = {
  id: "manhwax",
  name: "ManhwaX",
  version: "1.0.0",
  description: "Adult manhwa from manhwax.top.",
  website: BASE_URL,
  rating: CatalogRating.EXPLICIT,
  supportedLanguages: [DefinedLanguages.ENGLISH],
  thumbnail: "ManhwaX.png",
  developers: [{ name: "PoppingMango", github: "https://github.com/PoppingMangoSources" }],
};

const config: SourceConfig = {
  disableUpdateChecks: false,
  cloudflareResolutionURL: BASE_URL,
  owningLinks: ["manhwax.top"],
};

export class Target extends ThemesiaSource {
  constructor() {
    super(info, config, {
      directory: "manga",
      adult: true,
      sections: [
        ROWS.featured,
        ROWS.popular.weekly,
        ROWS.newest,
        ROWS.recommendation,
        ROWS.popular.monthly,
        ROWS.popular.alltime,
      ],
    });
  }
}
