/* SPDX-License-Identifier: GPL-3.0-or-later */

import { CatalogRating, DefinedLanguages, type SourceConfig } from "@mana-app/types";

import { MadaraSource } from "../templates/madara/base.ts";
import { ROWS, chart, latest } from "../templates/madara/model.ts";

const BASE_URL = "https://www.mangaread.org";

const info = {
  id: "mangaread",
  name: "MangaRead",
  version: "1.0.2",
  description: "Manga, manhwa and manhua from mangaread.org.",
  website: BASE_URL,
  rating: CatalogRating.MIXED,
  supportedLanguages: [DefinedLanguages.ENGLISH],
  thumbnail: "MangaRead.png",
  developers: [{ name: "PoppingMango", github: "https://github.com/PoppingMangoSources" }],
};

const config: SourceConfig = {
  disableUpdateChecks: false,
  cloudflareResolutionURL: BASE_URL,
  owningLinks: ["mangaread.org"],
};

export class Target extends MadaraSource {
  constructor() {
    super(info, config, {
      directory: "manga",
      sections: [
        ROWS.featured,
        chart("Popular Manga"),
        ROWS.views,
        latest("Latest Manga Updates"),
        ROWS.new,
      ],
    });
  }
}
