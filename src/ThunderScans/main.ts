/* SPDX-License-Identifier: GPL-3.0-or-later */

import { CatalogRating, DefinedLanguages, type SourceConfig } from "@mana-app/types";

import { asHero } from "../common/series-source.ts";
import { ThemesiaSource } from "../templates/mangathemesia/base.ts";
import { ROWS } from "../templates/mangathemesia/model.ts";

const BASE_URL = "https://en-thunderscans.com";

const info = {
  id: "thunderscans",
  name: "ThunderScans",
  version: "1.0.3",
  description: "Comics and novels from en-thunderscans.com.",
  website: BASE_URL,
  rating: CatalogRating.MIXED,
  supportedLanguages: [DefinedLanguages.ENGLISH],
  thumbnail: "ThunderScans.png",
  developers: [{ name: "PoppingMango", github: "https://github.com/PoppingMangoSources" }],
};

const config: SourceConfig = {
  disableUpdateChecks: false,
  cloudflareResolutionURL: BASE_URL,
  owningLinks: ["en-thunderscans.com"],
};

export class Target extends ThemesiaSource {
  protected override readonly labelsNovels = true;

  constructor() {
    super(info, config, {
      directory: "comics",
      sections: [
        asHero(ROWS.comics),
        ROWS.novels,
        ROWS.latestComics,
        ROWS.newestNovels,
        ROWS.banners,
      ],
    });
  }
}
