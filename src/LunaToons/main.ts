/* SPDX-License-Identifier: GPL-3.0-or-later */

import { CatalogRating, DefinedLanguages, type SourceConfig } from "@mana-app/types";

import { v2Sections } from "../templates/keyoapp/model.ts";
import { KeyoappV2Source } from "../templates/keyoapp/v2.ts";

const BASE_URL = "https://lunatoons.net";

const info = {
  id: "lunatoons",
  name: "LunaToons",
  version: "1.0.4",
  description: "Comics from lunatoons.net.",
  website: BASE_URL,
  rating: CatalogRating.EXPLICIT,
  supportedLanguages: [DefinedLanguages.ENGLISH],
  thumbnail: "LunaToons.png",
  developers: [{ name: "PoppingMango", github: "https://github.com/PoppingMangoSources" }],
};

const config: SourceConfig = {
  disableUpdateChecks: false,
  cloudflareResolutionURL: BASE_URL,
  owningLinks: ["lunatoons.net"],
};

export class Target extends KeyoappV2Source {
  constructor() {
    super(info, config, { sections: v2Sections() });
  }
}
