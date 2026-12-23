/* SPDX-License-Identifier: GPL-3.0-or-later */

import { CatalogRating, DefinedLanguages, type SourceConfig } from "@mana-app/types";

import { IkenSource } from "../templates/iken/base.ts";
import { ROWS } from "../templates/iken/model.ts";

const BASE_URL = "https://sanascans.com";

const info = {
  id: "sanascans",
  name: "SanaScans",
  version: "1.0.0",
  description: "Comics and novels from sanascans.com.",
  website: BASE_URL,
  rating: CatalogRating.MIXED,
  supportedLanguages: [DefinedLanguages.ENGLISH],
  thumbnail: "SanaScans.png",
  developers: [{ name: "PoppingMango", github: "https://github.com/PoppingMangoSources" }],
};

const config: SourceConfig = {
  disableUpdateChecks: false,
  cloudflareResolutionURL: BASE_URL,
  owningLinks: ["sanascans.com"],
};

export class Target extends IkenSource {
  constructor() {
    super(info, config, [
      ROWS.featured,
      ROWS.today,
      ROWS.novels,
      ROWS.latest,
      ROWS.new,
      ROWS.popular,
      ROWS.updates,
    ]);
  }
}
