/* SPDX-License-Identifier: GPL-3.0-or-later */

import { CatalogRating, DefinedLanguages, type SourceConfig } from "@mana-app/types";

import { ThemesiaSource } from "../templates/mangathemesia/base.ts";
import { STOCK } from "../templates/mangathemesia/model.ts";

const BASE_URL = "https://kingofshojo.com";

const info = {
  id: "kingofshojo",
  name: "KingOfShojo",
  version: "1.0.0",
  description: "Shojo manga and manhwa from kingofshojo.com.",
  website: BASE_URL,
  rating: CatalogRating.MIXED,
  supportedLanguages: [DefinedLanguages.ENGLISH],
  thumbnail: "KingOfShojo.png",
  developers: [{ name: "PoppingMango", github: "https://github.com/PoppingMangoSources" }],
};

const config: SourceConfig = {
  disableUpdateChecks: false,
  cloudflareResolutionURL: BASE_URL,
  owningLinks: ["kingofshojo.com"],
};

export class Target extends ThemesiaSource {
  constructor() {
    super(info, config, { directory: "manga", sections: STOCK });
  }
}
