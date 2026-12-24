/* SPDX-License-Identifier: GPL-3.0-or-later */

import { CatalogRating, DefinedLanguages, type SourceConfig } from "@mana-app/types";

import { VineSource } from "../templates/vinetheme/base.ts";
import { ROWS, topTen } from "../templates/vinetheme/model.ts";

const BASE_URL = "https://elftoon.net";

const info = {
  id: "elftoon",
  name: "ElfToon",
  version: "1.0.1",
  description: "Manga, manhwa and manhua from elftoon.net.",
  website: BASE_URL,
  rating: CatalogRating.MIXED,
  supportedLanguages: [DefinedLanguages.ENGLISH],
  thumbnail: "ElfToon.png",
  developers: [{ name: "PoppingMango", github: "https://github.com/PoppingMangoSources" }],
};

const config: SourceConfig = {
  disableUpdateChecks: false,
  cloudflareResolutionURL: BASE_URL,
  owningLinks: ["elftoon.net"],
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
        ROWS.sale,
      ],
    });
  }
}
