/* SPDX-License-Identifier: GPL-3.0-or-later */

import { CatalogRating, DefinedLanguages, type SourceConfig } from "@mana-app/types";

import { MadaraCloneSource } from "../templates/madara/clone.ts";
import { ROWS, chart, latest, slider } from "../templates/madara/model.ts";

const BASE_URL = "https://www.zazamanga.com";

const info = {
  id: "zazamanga",
  name: "ZazaManga",
  version: "1.0.1",
  description: "Manga, manhwa and manhua from zazamanga.com.",
  website: BASE_URL,
  rating: CatalogRating.EXPLICIT,
  supportedLanguages: [DefinedLanguages.ENGLISH],
  thumbnail: "ZazaManga.png",
  developers: [{ name: "PoppingMango", github: "https://github.com/PoppingMangoSources" }],
};

const config: SourceConfig = {
  disableUpdateChecks: false,
  cloudflareResolutionURL: BASE_URL,
  owningLinks: ["zazamanga.com"],
};

export class Target extends MadaraCloneSource {
  constructor() {
    super(info, config, {
      directory: "manga",
      selectors: {
        tile: ".page-item-detail, .slider-item",
        name: ".widget-title a",
        genres: ".post-content .tags a",
      },
      sections: [
        slider("New Volumes"),
        chart("Top Day"),
        ROWS.trending,
        latest("Latest Manga Releases"),
        ROWS.views,
        ROWS.new,
      ],
    });
  }
}
