/* SPDX-License-Identifier: GPL-3.0-or-later */

import { CatalogRating, DefinedLanguages, type SourceConfig } from "@mana-app/types";

import { VineSource } from "../templates/vinetheme/base.ts";
import { ROWS, topTen } from "../templates/vinetheme/model.ts";

const BASE_URL = "https://drakecomic.net";

const info = {
  id: "drakescans",
  name: "DrakeScans",
  version: "1.0.3",
  description: "Manga, manhwa, manhua and novels from drakecomic.net.",
  website: BASE_URL,
  rating: CatalogRating.MIXED,
  supportedLanguages: [DefinedLanguages.ENGLISH],
  thumbnail: "DrakeScans.png",
  developers: [{ name: "PoppingMango", github: "https://github.com/PoppingMangoSources" }],
};

const config: SourceConfig = {
  disableUpdateChecks: false,
  cloudflareResolutionURL: BASE_URL,
  owningLinks: ["drakecomic.net"],
};

export class Target extends VineSource {
  protected override readonly labelsNovels = true;

  constructor() {
    super(info, config, {
      sections: [
        ROWS.featured,
        topTen("Top 10 In All"),
        ROWS.popular,
        ROWS.latestComics,
        ROWS.latestNovels,
        ROWS.sale,
      ],
    });
  }
}
