/* SPDX-License-Identifier: GPL-3.0-or-later */

import { CatalogRating, DefinedLanguages, type SourceConfig } from "@mana-app/types";

import { classicSections } from "../templates/keyoapp/model.ts";
import { KeyoappClassicSource } from "../templates/keyoapp/classic.ts";

const BASE_URL = "https://kewnscans.org";

const info = {
  id: "kewnscans",
  name: "KewnScans",
  version: "1.0.1",
  description: "Comics from kewnscans.org.",
  website: BASE_URL,
  rating: CatalogRating.MIXED,
  supportedLanguages: [DefinedLanguages.ENGLISH],
  thumbnail: "KewnScans.png",
  developers: [{ name: "PoppingMango", github: "https://github.com/PoppingMangoSources" }],
};

const config: SourceConfig = {
  disableUpdateChecks: false,
  cloudflareResolutionURL: BASE_URL,
  owningLinks: ["kewnscans.org"],
};

export class Target extends KeyoappClassicSource {
  constructor() {
    super(info, config, {
      sections: classicSections({
        featured: true,
        headings: ["Trending", "Latest Updates", "Recently Added"],
      }),
    });
  }
}
