/* SPDX-License-Identifier: GPL-3.0-or-later */

import { CatalogRating, DefinedLanguages, type SourceConfig } from "@mana-app/types";

import { MadaraSource } from "../templates/madara/base.ts";
import { ROWS, latest, slider } from "../templates/madara/model.ts";

const BASE_URL = "https://mangaowl.io";

const info = {
  id: "mangaowl",
  name: "MangaOwl",
  version: "1.0.2",
  description: "Manga and manhwa from mangaowl.io.",
  website: BASE_URL,
  rating: CatalogRating.EXPLICIT,
  supportedLanguages: [DefinedLanguages.ENGLISH],
  thumbnail: "MangaOwl.png",
  developers: [{ name: "PoppingMango", github: "https://github.com/PoppingMangoSources" }],
};

const config: SourceConfig = {
  disableUpdateChecks: false,
  cloudflareResolutionURL: BASE_URL,
  owningLinks: ["mangaowl.io"],
};

export class Target extends MadaraSource {
  constructor() {
    super(info, config, {
      directory: "read-1",
      // Views are counted beside the date.
      selectors: { chapterAge: ".timediff" },
      sections: [slider("Popular Now"), ROWS.trending, ROWS.views, latest("What's New")],
    });
  }

  /** A search result has the chapter behind the name of its volume, or of its title. */
  protected override chapterLabel(raw: string): string {
    return super.chapterLabel(raw).replace(/^.* - (?=chapter\s)/i, "");
  }
}
