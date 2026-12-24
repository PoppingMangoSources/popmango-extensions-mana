/* SPDX-License-Identifier: GPL-3.0-or-later */

import { CatalogRating, DefinedLanguages, type SourceConfig } from "@mana-app/types";

import { MangaKSource } from "../templates/mangak/base.ts";
import { ROWS, latest, newest, topToday, trendingWeek } from "../templates/mangak/model.ts";

const BASE_URL = "https://toontop.io";

const info = {
  id: "toontop",
  name: "ToonTop",
  version: "1.0.1",
  description: "Webtoons from toontop.io.",
  website: BASE_URL,
  rating: CatalogRating.EXPLICIT,
  supportedLanguages: [DefinedLanguages.ENGLISH],
  thumbnail: "ToonTop.png",
  developers: [{ name: "PoppingMango", github: "https://github.com/PoppingMangoSources" }],
};

const config: SourceConfig = {
  disableUpdateChecks: false,
  cloudflareResolutionURL: BASE_URL,
  owningLinks: ["toontop.io"],
};

export class Target extends MangaKSource {
  constructor() {
    super(info, config, {
      apiUrl: "https://api.toontop.io",
      webtoons: true,
      sections: [
        ROWS.trendingToday,
        trendingWeek("Week"),
        topToday("Top Today"),
        latest("Latest Updates"),
        newest("Latest Updates \u2022 New"),
        ROWS.topWeek,
        ROWS.topMonth,
        ROWS.views,
        ROWS.collections,
      ],
    });
  }
}
