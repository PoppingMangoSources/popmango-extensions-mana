/* SPDX-License-Identifier: GPL-3.0-or-later */

import { CatalogRating, DefinedLanguages, type SourceConfig } from "@mana-app/types";

import { asHero } from "../common/series-source.ts";
import { ThemesiaSource } from "../templates/mangathemesia/base.ts";
import { ROWS } from "../templates/mangathemesia/model.ts";

const BASE_URL = "https://violetmanga.com";

const info = {
  id: "violetscans",
  name: "VioletScans",
  version: "1.0.3",
  description: "Comics and novels from violetmanga.com.",
  website: BASE_URL,
  rating: CatalogRating.MIXED,
  supportedLanguages: [DefinedLanguages.ENGLISH],
  thumbnail: "VioletScans.png",
  developers: [{ name: "PoppingMango", github: "https://github.com/PoppingMangoSources" }],
};

const config: SourceConfig = {
  disableUpdateChecks: false,
  cloudflareResolutionURL: BASE_URL,
  owningLinks: ["violetmanga.com"],
};

export class Target extends ThemesiaSource {
  protected override readonly labelsNovels = true;

  constructor() {
    super(info, config, {
      directory: "comics",
      sections: [
        asHero(ROWS.today),
        ROWS.new,
        ROWS.latestComics,
        ROWS.latestManga,
        ROWS.latestNovels,
        ROWS.banners,
        ROWS.picks,
        ROWS.completed,
      ],
    });
  }
}
