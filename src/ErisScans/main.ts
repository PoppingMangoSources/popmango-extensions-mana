/* SPDX-License-Identifier: GPL-3.0-or-later */

import { CatalogRating, DefinedLanguages, type SourceConfig } from "@mana-app/types";

import { classicSections } from "../templates/keyoapp/model.ts";
import { KeyoappClassicSource } from "../templates/keyoapp/classic.ts";

const BASE_URL = "https://erisscans.com";

const info = {
  id: "erisscans",
  name: "ErisScans",
  version: "1.0.3",
  description: "Comics from erisscans.com.",
  website: BASE_URL,
  rating: CatalogRating.EXPLICIT,
  supportedLanguages: [DefinedLanguages.ENGLISH],
  thumbnail: "ErisScans.png",
  developers: [{ name: "PoppingMango", github: "https://github.com/PoppingMangoSources" }],
};

const config: SourceConfig = {
  disableUpdateChecks: false,
  cloudflareResolutionURL: BASE_URL,
  owningLinks: ["erisscans.com"],
};

export class Target extends KeyoappClassicSource {
  constructor() {
    super(info, config, {
      sections: classicSections({
        headings: [
          "Trending",
          "Pinned Series",
          "Latest Updates",
          "Recently Added",
          "Completed Series",
        ],
      }),
    });
  }
}
