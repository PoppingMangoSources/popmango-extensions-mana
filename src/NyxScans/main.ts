/* SPDX-License-Identifier: GPL-3.0-or-later */

import { CatalogRating, DefinedLanguages, type SourceConfig } from "@mana-app/types";

import { IkenSource } from "../templates/iken/base.ts";
import { ROWS } from "../templates/iken/model.ts";

const BASE_URL = "https://nyxscans.com";

const info = {
  id: "nyxscans",
  name: "NyxScans",
  version: "1.0.1",
  description: "Comics and novels from nyxscans.com.",
  website: BASE_URL,
  rating: CatalogRating.MIXED,
  supportedLanguages: [DefinedLanguages.ENGLISH],
  thumbnail: "NyxScans.png",
  developers: [{ name: "PoppingMango", github: "https://github.com/PoppingMangoSources" }],
};

const config: SourceConfig = {
  disableUpdateChecks: false,
  cloudflareResolutionURL: BASE_URL,
  owningLinks: ["nyxscans.com"],
};

export class Target extends IkenSource {
  constructor() {
    super(info, config, [
      ROWS.featured,
      ROWS.today,
      ROWS.popular,
      ROWS.latest,
      ROWS.new,
      ROWS.novels,
      ROWS.collections,
      ROWS.updates,
    ]);
  }
}
