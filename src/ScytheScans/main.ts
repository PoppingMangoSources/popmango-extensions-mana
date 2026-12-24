/* SPDX-License-Identifier: GPL-3.0-or-later */

import { CatalogRating, DefinedLanguages, type SourceConfig } from "@mana-app/types";

import { ThemesiaSource } from "../templates/mangathemesia/base.ts";
import { ROWS } from "../templates/mangathemesia/model.ts";

const BASE_URL = "https://scythescans.com";

const info = {
  id: "scythescans",
  name: "ScytheScans",
  version: "1.0.1",
  description: "Comics from scythescans.com.",
  website: BASE_URL,
  rating: CatalogRating.MIXED,
  supportedLanguages: [DefinedLanguages.ENGLISH],
  thumbnail: "ScytheScans.png",
  developers: [{ name: "PoppingMango", github: "https://github.com/PoppingMangoSources" }],
};

const config: SourceConfig = {
  disableUpdateChecks: false,
  cloudflareResolutionURL: BASE_URL,
  owningLinks: ["scythescans.com"],
};

export class Target extends ThemesiaSource {
  constructor() {
    super(info, config, {
      directory: "manga",
      sections: [ROWS.featured, ROWS.today, ROWS.popularSeries, ROWS.update, ROWS.recommendation],
    });
  }
}
