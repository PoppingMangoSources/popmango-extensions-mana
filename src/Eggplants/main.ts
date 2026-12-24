/* SPDX-License-Identifier: GPL-3.0-or-later */

import { CatalogRating, DefinedLanguages, type SourceConfig } from "@mana-app/types";

import { MadaraSource } from "../templates/madara/base.ts";
import { ROWS, chart, latest, row, slider } from "../templates/madara/model.ts";

const BASE_URL = "https://eggplants.net";

const info = {
  id: "eggplants",
  name: "Eggplants",
  version: "1.0.1",
  description: "Yaoi manga and manhwa from eggplants.net.",
  website: BASE_URL,
  rating: CatalogRating.MIXED,
  supportedLanguages: [DefinedLanguages.ENGLISH],
  thumbnail: "Eggplants.png",
  developers: [{ name: "PoppingMango", github: "https://github.com/PoppingMangoSources" }],
};

const config: SourceConfig = {
  disableUpdateChecks: false,
  cloudflareResolutionURL: BASE_URL,
  owningLinks: ["eggplants.net"],
};

export class Target extends MadaraSource {
  constructor() {
    super(info, config, {
      directory: "manga",
      sections: [
        slider("New Manga Updates"),
        row("hot", "Hot Manga Updates"),
        chart("Most Viewed Today"),
        latest("Latest Manga Updates"),
        ROWS.trending,
        ROWS.views,
      ],
    });
  }
}
