/* SPDX-License-Identifier: GPL-3.0-or-later */

import { CatalogRating, DefinedLanguages, type SourceConfig } from "@mana-app/types";

import { GuyaSource } from "../templates/guya/base.ts";
import { everything } from "../templates/guya/model.ts";

const BASE_URL = "https://guya.cubari.moe";

const info = {
  id: "guya",
  name: "Guya",
  version: "1.0.0",
  description: "Kaguya-sama, Oshi no Ko and more by Aka Akasaka, from guya.cubari.moe.",
  website: BASE_URL,
  rating: CatalogRating.SAFE,
  supportedLanguages: [DefinedLanguages.ENGLISH],
  thumbnail: "Guya.png",
  developers: [{ name: "PoppingMango", github: "https://github.com/PoppingMangoSources" }],
};

const config: SourceConfig = {
  disableUpdateChecks: false,
  cloudflareResolutionURL: BASE_URL,
  owningLinks: ["guya.cubari.moe", "guya.moe"],
};

export class Target extends GuyaSource {
  constructor() {
    // The six titles of the site's Read menu are all it has.
    super(info, config, { sections: [{ ...everything("Read"), viewMore: false }] });
  }
}
