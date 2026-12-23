/* SPDX-License-Identifier: GPL-3.0-or-later */

import { CatalogRating, DefinedLanguages, type SourceConfig } from "@mana-app/types";

import { classicSections } from "../templates/keyoapp/model.ts";
import { KeyoappClassicSource } from "../templates/keyoapp/classic.ts";

const BASE_URL = "https://nyanukafe.com";

const info = {
  id: "nyanukafe",
  name: "NyanuKafe",
  version: "1.0.0",
  description: "Comics from nyanukafe.com.",
  website: BASE_URL,
  rating: CatalogRating.MIXED,
  supportedLanguages: [DefinedLanguages.ENGLISH],
  thumbnail: "NyanuKafe.png",
  developers: [{ name: "PoppingMango", github: "https://github.com/PoppingMangoSources" }],
};

const config: SourceConfig = {
  disableUpdateChecks: false,
  cloudflareResolutionURL: BASE_URL,
  owningLinks: ["nyanukafe.com"],
};

export class Target extends KeyoappClassicSource {
  constructor() {
    super(info, config, {
      sections: classicSections({
        headings: ["Trending", "Pinned Series", "Latest Updates", "Recently Added"],
      }),
    });
  }
}
