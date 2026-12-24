/* SPDX-License-Identifier: GPL-3.0-or-later */

import { CatalogRating, DefinedLanguages, type SourceConfig } from "@mana-app/types";

import { ThemesiaSource } from "../templates/mangathemesia/base.ts";
import { ROWS } from "../templates/mangathemesia/model.ts";

const BASE_URL = "https://athreascans.com";

const info = {
  id: "athreascans",
  name: "AthreaScans",
  version: "1.0.2",
  description: "Comics from athreascans.com.",
  website: BASE_URL,
  rating: CatalogRating.EXPLICIT,
  supportedLanguages: [DefinedLanguages.ENGLISH],
  thumbnail: "AthreaScans.png",
  developers: [{ name: "PoppingMango", github: "https://github.com/PoppingMangoSources" }],
};

const config: SourceConfig = {
  disableUpdateChecks: false,
  cloudflareResolutionURL: BASE_URL,
  owningLinks: ["athreascans.com"],
};

export class Target extends ThemesiaSource {
  constructor() {
    super(info, config, { directory: "manga", sections: [ROWS.featured, ROWS.new, ROWS.update] });
  }
}
