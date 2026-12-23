/* SPDX-License-Identifier: GPL-3.0-or-later */

import { CatalogRating, DefinedLanguages, type SourceConfig } from "@mana-app/types";

import { livewireSections } from "../templates/keyoapp/model.ts";
import { KeyoappLivewireSource } from "../templates/keyoapp/livewire.ts";

const BASE_URL = "https://kitsunedawn.com";

const info = {
  id: "kitsunedawn",
  name: "KitsuneDawn",
  version: "1.0.0",
  description: "Comics from kitsunedawn.com.",
  website: BASE_URL,
  rating: CatalogRating.EXPLICIT,
  supportedLanguages: [DefinedLanguages.ENGLISH],
  thumbnail: "KitsuneDawn.png",
  developers: [{ name: "PoppingMango", github: "https://github.com/PoppingMangoSources" }],
};

const config: SourceConfig = {
  disableUpdateChecks: false,
  cloudflareResolutionURL: BASE_URL,
  owningLinks: ["kitsunedawn.com"],
};

export class Target extends KeyoappLivewireSource {
  constructor() {
    super(info, config, {
      adult: true,
      sections: livewireSections({ tabs: ["new", "free", "one_shot", "complete"] }),
    });
  }
}
