/* SPDX-License-Identifier: GPL-3.0-or-later */

import { CatalogRating, DefinedLanguages, type SourceConfig } from "@mana-app/types";

import { v2Sections } from "../templates/keyoapp/model.ts";
import { KeyoappV2Source } from "../templates/keyoapp/v2.ts";

const BASE_URL = "https://timelesstoons.net";

const info = {
  id: "timelesstoons",
  name: "TimelessToons",
  version: "1.0.3",
  description: "Comics from timelesstoons.net.",
  website: BASE_URL,
  rating: CatalogRating.MIXED,
  supportedLanguages: [DefinedLanguages.ENGLISH],
  thumbnail: "TimelessToons.png",
  developers: [{ name: "PoppingMango", github: "https://github.com/PoppingMangoSources" }],
};

const config: SourceConfig = {
  disableUpdateChecks: false,
  cloudflareResolutionURL: BASE_URL,
  owningLinks: ["timelesstoons.net"],
};

export class Target extends KeyoappV2Source {
  constructor() {
    super(info, config, { sections: v2Sections() });
  }
}
