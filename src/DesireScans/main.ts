/* SPDX-License-Identifier: GPL-3.0-or-later */

import { CatalogRating, DefinedLanguages, type SourceConfig } from "@mana-app/types";

import { VineSource } from "../templates/vinetheme/base.ts";
import { ROWS, newest, topTen } from "../templates/vinetheme/model.ts";

const BASE_URL = "https://desirescans.com";

const info = {
  id: "desirescans",
  name: "DesireScans",
  version: "1.0.1",
  description: "Manhwa and manga from desirescans.com.",
  website: BASE_URL,
  rating: CatalogRating.EXPLICIT,
  supportedLanguages: [DefinedLanguages.ENGLISH],
  thumbnail: "DesireScans.png",
  developers: [{ name: "PoppingMango", github: "https://github.com/PoppingMangoSources" }],
};

const config: SourceConfig = {
  disableUpdateChecks: false,
  cloudflareResolutionURL: BASE_URL,
  owningLinks: ["desirescans.com"],
};

export class Target extends VineSource {
  constructor() {
    super(info, config, {
      comicsOnly: true,
      sections: [
        ROWS.featured,
        ROWS.popular,
        topTen("Top 10 Comics"),
        ROWS.latestComics,
        newest("New Comics"),
        ROWS.picks,
        ROWS.collections,
        ROWS.sale,
      ],
    });
  }
}
