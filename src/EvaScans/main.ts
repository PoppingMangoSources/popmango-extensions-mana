/* SPDX-License-Identifier: GPL-3.0-or-later */

import { CatalogRating, DefinedLanguages, type SourceConfig } from "@mana-app/types";

import { asHero } from "../common/series-source.ts";
import { ThemesiaSource } from "../templates/mangathemesia/base.ts";
import { ROWS } from "../templates/mangathemesia/model.ts";

const BASE_URL = "https://evascans.net";

const info = {
  id: "evascans",
  name: "EvaScans",
  version: "1.0.2",
  description: "Comics from evascans.net.",
  website: BASE_URL,
  rating: CatalogRating.MIXED,
  supportedLanguages: [DefinedLanguages.ENGLISH],
  thumbnail: "EvaScans.png",
  developers: [{ name: "PoppingMango", github: "https://github.com/PoppingMangoSources" }],
};

const config: SourceConfig = {
  disableUpdateChecks: false,
  cloudflareResolutionURL: BASE_URL,
  owningLinks: ["evascans.net"],
};

export class Target extends ThemesiaSource {
  constructor() {
    super(info, config, {
      directory: "series",
      sections: [asHero(ROWS.comics), ROWS.banners, ROWS.latestComics],
    });
  }
}
