/* SPDX-License-Identifier: GPL-3.0-or-later */

import { CatalogRating, DefinedLanguages, type SourceConfig } from "@mana-app/types";

import { v2Sections } from "../templates/keyoapp/model.ts";
import { KeyoappV2Source } from "../templates/keyoapp/v2.ts";

const BASE_URL = "https://mistscans.to";

const info = {
  id: "mistscans",
  name: "MistScans",
  version: "1.0.1",
  description: "Comics from mistscans.to.",
  website: BASE_URL,
  rating: CatalogRating.MIXED,
  supportedLanguages: [DefinedLanguages.ENGLISH],
  thumbnail: "MistScans.png",
  developers: [{ name: "PoppingMango", github: "https://github.com/PoppingMangoSources" }],
};

const config: SourceConfig = {
  disableUpdateChecks: false,
  cloudflareResolutionURL: BASE_URL,
  owningLinks: ["mistscans.to"],
};

export class Target extends KeyoappV2Source {
  constructor() {
    super(info, config, { sections: v2Sections() });
  }
}
