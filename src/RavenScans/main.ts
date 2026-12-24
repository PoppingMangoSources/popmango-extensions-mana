/* SPDX-License-Identifier: GPL-3.0-or-later */

import { CatalogRating, DefinedLanguages, type SourceConfig } from "@mana-app/types";

import { ThemesiaSource } from "../templates/mangathemesia/base.ts";
import { ROWS } from "../templates/mangathemesia/model.ts";

const BASE_URL = "https://ravenscans.org";

const info = {
  id: "ravenscans",
  name: "RavenScans",
  version: "1.0.1",
  description: "Comics from ravenscans.org.",
  website: BASE_URL,
  rating: CatalogRating.EXPLICIT,
  supportedLanguages: [DefinedLanguages.ENGLISH],
  thumbnail: "RavenScans.png",
  developers: [{ name: "PoppingMango", github: "https://github.com/PoppingMangoSources" }],
};

const config: SourceConfig = {
  disableUpdateChecks: false,
  cloudflareResolutionURL: BASE_URL,
  owningLinks: ["ravenscans.org"],
};

export class Target extends ThemesiaSource {
  constructor() {
    super(info, config, {
      directory: "manga",
      sections: [
        ROWS.featured,
        ROWS.today,
        ROWS.charts.weekly,
        ROWS.newest,
        ROWS.recommendation,
        ROWS.charts.monthly,
        ROWS.charts.alltime,
      ],
    });
  }
}
