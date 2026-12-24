/* SPDX-License-Identifier: GPL-3.0-or-later */

import { CatalogRating, DefinedLanguages, type SourceConfig } from "@mana-app/types";

import { livewireSections } from "../templates/keyoapp/model.ts";
import { KeyoappLivewireSource } from "../templates/keyoapp/livewire.ts";

const BASE_URL = "https://artlapsa.com";

const info = {
  id: "artlapsa",
  name: "ArtLapsa",
  version: "1.0.3",
  description: "Comics from artlapsa.com.",
  website: BASE_URL,
  rating: CatalogRating.EXPLICIT,
  supportedLanguages: [DefinedLanguages.ENGLISH],
  thumbnail: "ArtLapsa.png",
  developers: [{ name: "PoppingMango", github: "https://github.com/PoppingMangoSources" }],
};

const config: SourceConfig = {
  disableUpdateChecks: false,
  cloudflareResolutionURL: BASE_URL,
  owningLinks: ["artlapsa.com"],
};

export class Target extends KeyoappLivewireSource {
  constructor() {
    super(info, config, {
      sections: livewireSections({
        tabs: ["new", "free", "one_shot", "complete", "adult"],
        trendingFree: true,
      }),
    });
  }
}
