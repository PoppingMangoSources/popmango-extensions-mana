/* SPDX-License-Identifier: GPL-3.0-or-later */

import { CatalogRating, DefinedLanguages, type SourceConfig } from "@mana-app/types";

import { VineSource } from "../templates/vinetheme/base.ts";
import { ROWS, band, newest, topTen } from "../templates/vinetheme/model.ts";

const BASE_URL = "https://divascans.org";

const info = {
  id: "divascans",
  name: "DivaScans",
  version: "1.0.3",
  description: "Manhwa and novels from divascans.org.",
  website: BASE_URL,
  rating: CatalogRating.EXPLICIT,
  supportedLanguages: [DefinedLanguages.ENGLISH],
  thumbnail: "DivaScans.png",
  developers: [{ name: "PoppingMango", github: "https://github.com/PoppingMangoSources" }],
};

const config: SourceConfig = {
  disableUpdateChecks: false,
  cloudflareResolutionURL: BASE_URL,
  owningLinks: ["divascans.org"],
};

export class Target extends VineSource {
  protected override readonly labelsNovels = true;

  constructor() {
    super(info, config, {
      sections: [
        band("Featured"),
        topTen("Top 10 In All"),
        ROWS.popular,
        ROWS.latestComics,
        ROWS.latestNovels,
        newest("New Series"),
        ROWS.sale,
      ],
    });
  }
}
