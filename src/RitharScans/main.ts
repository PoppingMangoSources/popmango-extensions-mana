/* SPDX-License-Identifier: GPL-3.0-or-later */

import { CatalogRating, DefinedLanguages, type SourceConfig } from "@mana-app/types";

import { livewireSections } from "../templates/keyoapp/model.ts";
import { KeyoappLivewireSource } from "../templates/keyoapp/livewire.ts";

const BASE_URL = "https://ritharscans.com";

const info = {
  id: "ritharscans",
  name: "RitharScans",
  version: "1.0.0",
  description: "Comics from ritharscans.com.",
  website: BASE_URL,
  rating: CatalogRating.MIXED,
  supportedLanguages: [DefinedLanguages.ENGLISH],
  thumbnail: "RitharScans.png",
  developers: [{ name: "PoppingMango", github: "https://github.com/PoppingMangoSources" }],
};

const config: SourceConfig = {
  disableUpdateChecks: false,
  cloudflareResolutionURL: BASE_URL,
  owningLinks: ["ritharscans.com"],
};

export class Target extends KeyoappLivewireSource {
  constructor() {
    super(info, config, { sections: livewireSections({ tabs: ["free"] }) });
  }
}
