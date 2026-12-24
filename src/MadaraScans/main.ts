/* SPDX-License-Identifier: GPL-3.0-or-later */

import { CatalogRating, DefinedLanguages, type SourceConfig } from "@mana-app/types";

import { asHero } from "../common/series-source.ts";
import { ThemesiaSource } from "../templates/mangathemesia/base.ts";
import { ROWS } from "../templates/mangathemesia/model.ts";

const BASE_URL = "https://madarascans.net";

const info = {
  id: "madarascans",
  name: "MadaraScans",
  version: "1.0.2",
  description: "Comics from madarascans.net.",
  website: BASE_URL,
  rating: CatalogRating.MIXED,
  supportedLanguages: [DefinedLanguages.ENGLISH],
  thumbnail: "MadaraScans.png",
  developers: [{ name: "PoppingMango", github: "https://github.com/PoppingMangoSources" }],
};

const config: SourceConfig = {
  disableUpdateChecks: false,
  cloudflareResolutionURL: BASE_URL,
  owningLinks: ["madarascans.net"],
};

export class Target extends ThemesiaSource {
  constructor() {
    super(info, config, {
      directory: "series",
      sections: [
        asHero(ROWS.today),
        ROWS.new,
        ROWS.latestComics,
        ROWS.latestManga,
        ROWS.banners,
        ROWS.picks,
        ROWS.completed,
      ],
    });
  }
}
