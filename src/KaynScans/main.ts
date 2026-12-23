/* SPDX-License-Identifier: GPL-3.0-or-later */

import { CatalogRating, DefinedLanguages, type SourceConfig } from "@mana-app/types";

import { VineSource } from "../templates/vinetheme/base.ts";
import { ROWS, newest, topTen } from "../templates/vinetheme/model.ts";

const BASE_URL = "https://kaynscans.com";

const info = {
  id: "kaynscans",
  name: "KaynScans",
  version: "1.0.0",
  description: "Manga, manhwa, manhua and novels from kaynscans.com.",
  website: BASE_URL,
  rating: CatalogRating.MIXED,
  supportedLanguages: [DefinedLanguages.ENGLISH],
  thumbnail: "KaynScans.png",
  developers: [{ name: "PoppingMango", github: "https://github.com/PoppingMangoSources" }],
};

const config: SourceConfig = {
  disableUpdateChecks: false,
  cloudflareResolutionURL: BASE_URL,
  owningLinks: ["kaynscans.com"],
};

export class Target extends VineSource {
  constructor() {
    super(info, config, {
      sections: [
        ROWS.popular,
        ROWS.picks,
        topTen("Top 10 In All"),
        ROWS.latestComics,
        ROWS.latestNovels,
        newest("New Series"),
        ROWS.sale,
        ROWS.collections,
      ],
    });
  }
}
