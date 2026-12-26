/* SPDX-License-Identifier: GPL-3.0-or-later */

import { CatalogRating, DefinedLanguages, type SourceConfig } from "@mana-app/types";

import { MangaTaroSource } from "../templates/mangataro/base.ts";
import { ROWS } from "../templates/mangataro/model.ts";

const BASE_URL = "https://roliascan.com";

const info = {
  id: "roliascan",
  name: "RoliaScan",
  version: "1.0.2",
  description: "Manga, manhwa, manhua and novels from roliascan.com.",
  website: BASE_URL,
  rating: CatalogRating.MIXED,
  supportedLanguages: [DefinedLanguages.ENGLISH],
  thumbnail: "RoliaScan.png",
  developers: [{ name: "PoppingMango", github: "https://github.com/PoppingMangoSources" }],
};

const config: SourceConfig = {
  disableUpdateChecks: false,
  cloudflareResolutionURL: BASE_URL,
  owningLinks: ["roliascan.com"],
};

export class Target extends MangaTaroSource {
  protected override readonly labelsNovels = true;

  constructor() {
    super(info, config, {
      sections: [
        ROWS.featured,
        ROWS.newMonth,
        ROWS.chaptersWeek,
        ROWS.latest,
        ROWS.followedWeek,
        ROWS.popularWeek,
        ROWS.novels,
        ROWS.highScore,
        ROWS.newWeek,
        ROWS.newQuarter,
        ROWS.chaptersToday,
        ROWS.chaptersMonth,
        ROWS.followedToday,
        ROWS.followedMonth,
        ROWS.followedAll,
        ROWS.popularToday,
        ROWS.popularMonth,
      ],
    });
  }
}
