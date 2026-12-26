/* SPDX-License-Identifier: GPL-3.0-or-later */

import { CatalogRating, DefinedLanguages, type SourceConfig } from "@mana-app/types";

import { v2Sections } from "../templates/keyoapp/model.ts";
import { KeyoappV2Source } from "../templates/keyoapp/v2.ts";

const BASE_URL = "https://sirenscans.net";

const info = {
  id: "sirenscans",
  name: "SirenScans",
  version: "1.0.4",
  description: "Comics and novels from sirenscans.net.",
  website: BASE_URL,
  rating: CatalogRating.MIXED,
  supportedLanguages: [DefinedLanguages.ENGLISH],
  thumbnail: "SirenScans.png",
  developers: [{ name: "PoppingMango", github: "https://github.com/PoppingMangoSources" }],
};

const config: SourceConfig = {
  disableUpdateChecks: false,
  cloudflareResolutionURL: BASE_URL,
  owningLinks: ["sirenscans.net"],
};

export class Target extends KeyoappV2Source {
  protected override readonly labelsNovels = true;

  constructor() {
    super(info, config, { sections: v2Sections({ novels: true }) });
  }
}
