/* SPDX-License-Identifier: GPL-3.0-or-later */

import { CatalogRating, DefinedLanguages, type SourceConfig } from "@mana-app/types";

import { MangaKSource } from "../templates/mangak/base.ts";
import { ROWS, latest, newest, topToday, trendingWeek } from "../templates/mangak/model.ts";

const BASE_URL = "https://mangak.io";

const info = {
  id: "mangak",
  name: "MangaK",
  version: "1.0.1",
  description: "Manga, manhwa and manhua from mangak.io.",
  website: BASE_URL,
  rating: CatalogRating.EXPLICIT,
  supportedLanguages: [DefinedLanguages.ENGLISH],
  thumbnail: "MangaK.png",
  developers: [{ name: "PoppingMango", github: "https://github.com/PoppingMangoSources" }],
};

const config: SourceConfig = {
  disableUpdateChecks: false,
  cloudflareResolutionURL: BASE_URL,
  owningLinks: ["mangak.io"],
};

export class Target extends MangaKSource {
  constructor() {
    super(info, config, {
      apiUrl: "https://api.mangak.io",

      sections: [
        ROWS.trendingToday,
        trendingWeek("This Week"),
        ROWS.popularToday,
        ROWS.popularWeek,
        latest("Recently Updated"),
        newest("New Manga"),
        ROWS.weekly,
        topToday("Top Day"),
        ROWS.topWeek,
        ROWS.topMonth,
        ROWS.views,
      ],
    });
  }
}
