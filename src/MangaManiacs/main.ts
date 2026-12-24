/* SPDX-License-Identifier: GPL-3.0-or-later */

import { CatalogRating, DefinedLanguages, type SourceConfig } from "@mana-app/types";

import { MadaraSource } from "../templates/madara/base.ts";
import { ROWS, slider, latest } from "../templates/madara/model.ts";

const BASE_URL = "https://mangamaniacs.org";

const info = {
  id: "mangamaniacs",
  name: "MangaManiacs",
  version: "1.0.1",
  description: "Yaoi manga and manhwa from mangamaniacs.org.",
  website: BASE_URL,
  rating: CatalogRating.EXPLICIT,
  supportedLanguages: [DefinedLanguages.ENGLISH],
  thumbnail: "MangaManiacs.png",
  developers: [{ name: "PoppingMango", github: "https://github.com/PoppingMangoSources" }],
};

const config: SourceConfig = {
  disableUpdateChecks: false,
  cloudflareResolutionURL: BASE_URL,
  owningLinks: ["mangamaniacs.org"],
};

export class Target extends MadaraSource {
  constructor() {
    super(info, config, {
      directory: "manga",
      sections: [slider("Popular"), ROWS.trending, ROWS.views, latest("Latest"), ROWS.new],
    });
  }

  /** The site files a chapter as "no 0069. Ch.069" or "0021 021. Name", its own number first. */
  protected override chapterLabel(raw: string): string {
    return super
      .chapterLabel(raw)
      .replace(/^(?:no\s*\d+\.|\d{4}(?=\s))\s*/i, "")
      .replace(/^(?=\d+\.\s)/, "Chapter ");
  }
}
