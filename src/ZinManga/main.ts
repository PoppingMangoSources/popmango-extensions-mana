/* SPDX-License-Identifier: GPL-3.0-or-later */

import { CatalogRating, DefinedLanguages, type SourceConfig } from "@mana-app/types";

import { MadaraCloneSource } from "../templates/madara/clone.ts";
import { ROWS, chart, latest, slider } from "../templates/madara/model.ts";

const BASE_URL = "https://www.zinmanga.net";

const info = {
  id: "zinmanga",
  name: "ZinManga",
  version: "1.0.1",
  description: "Manga, manhwa and manhua from zinmanga.net.",
  website: BASE_URL,
  rating: CatalogRating.EXPLICIT,
  supportedLanguages: [DefinedLanguages.ENGLISH],
  thumbnail: "ZinManga.png",
  developers: [{ name: "PoppingMango", github: "https://github.com/PoppingMangoSources" }],
};

const config: SourceConfig = {
  disableUpdateChecks: false,
  cloudflareResolutionURL: BASE_URL,
  owningLinks: ["zinmanga.net"],
};

export class Target extends MadaraCloneSource {
  constructor() {
    super(info, config, {
      directory: "manga",
      sections: [
        slider("Popular Manga - Manhua - Manhwa Updates"),
        chart("Top Day"),
        ROWS.trending,
        latest("Latest Manga Updates"),
        ROWS.views,
        ROWS.new,
      ],
    });
  }
}
