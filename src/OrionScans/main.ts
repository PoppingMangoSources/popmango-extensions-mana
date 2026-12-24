/* SPDX-License-Identifier: GPL-3.0-or-later */

import { CatalogRating, DefinedLanguages, type SourceConfig } from "@mana-app/types";

import { IkenSource } from "../templates/iken/base.ts";
import { ROWS } from "../templates/iken/model.ts";

const BASE_URL = "https://orion-scans.com";

const info = {
  id: "orionscans",
  name: "OrionScans",
  version: "1.0.1",
  description: "Comics from orion-scans.com.",
  website: BASE_URL,
  rating: CatalogRating.MIXED,
  supportedLanguages: [DefinedLanguages.ENGLISH],
  thumbnail: "OrionScans.png",
  developers: [{ name: "PoppingMango", github: "https://github.com/PoppingMangoSources" }],
};

const config: SourceConfig = {
  disableUpdateChecks: false,
  cloudflareResolutionURL: BASE_URL,
  owningLinks: ["orion-scans.com"],
};

export class Target extends IkenSource {
  constructor() {
    super(info, config, [
      ROWS.featured,
      ROWS.today,
      ROWS.popular,
      ROWS.latest,
      ROWS.new,
      ROWS.weekly,
      ROWS.updates,
    ]);
  }
}
