/* SPDX-License-Identifier: GPL-3.0-or-later */

import { CatalogRating, DefinedLanguages, type SourceConfig } from "@mana-app/types";

import { MadaraSource } from "../templates/madara/base.ts";
import { ROWS, latest, slider } from "../templates/madara/model.ts";

const BASE_URL = "https://tritinia.org";

const info = {
  id: "tritiniascans",
  name: "TritiniaScans",
  version: "1.0.1",
  description: "Manga from tritinia.org.",
  website: BASE_URL,
  rating: CatalogRating.MIXED,
  supportedLanguages: [DefinedLanguages.ENGLISH],
  thumbnail: "TritiniaScans.png",
  developers: [{ name: "PoppingMango", github: "https://github.com/PoppingMangoSources" }],
};

const config: SourceConfig = {
  disableUpdateChecks: false,
  cloudflareResolutionURL: BASE_URL,
  owningLinks: ["tritinia.org"],
};

export class Target extends MadaraSource {
  constructor() {
    super(info, config, {
      directory: "manga",
      sections: [
        slider("Popular Manga Updates"),
        ROWS.trending,
        ROWS.views,
        latest("Latest Manga Releases"),
        ROWS.new,
      ],
    });
  }
}
