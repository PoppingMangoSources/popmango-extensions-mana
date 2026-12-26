/* SPDX-License-Identifier: GPL-3.0-or-later */

import { CatalogRating, DefinedLanguages, type SourceConfig } from "@mana-app/types";

import { v2Sections } from "../templates/keyoapp/model.ts";
import { KeyoappV2Source } from "../templates/keyoapp/v2.ts";

const BASE_URL = "https://kaizenscan.com";

const info = {
  id: "kaizenscan",
  name: "KaizenScan",
  version: "1.0.4",
  description: "Comics from kaizenscan.com.",
  website: BASE_URL,
  rating: CatalogRating.EXPLICIT,
  supportedLanguages: [DefinedLanguages.ENGLISH],
  thumbnail: "KaizenScan.png",
  developers: [{ name: "PoppingMango", github: "https://github.com/PoppingMangoSources" }],
};

const config: SourceConfig = {
  disableUpdateChecks: false,
  cloudflareResolutionURL: BASE_URL,
  owningLinks: ["kaizenscan.com"],
};

export class Target extends KeyoappV2Source {
  constructor() {
    super(info, config, { sections: v2Sections() });
  }
}
