/* SPDX-License-Identifier: GPL-3.0-or-later */

import { CatalogRating, DefinedLanguages, type SourceConfig } from "@mana-app/types";

import { MadaraSource } from "../templates/madara/base.ts";
import { ROWS, chart, latest, row } from "../templates/madara/model.ts";

const BASE_URL = "https://manhuanext.com";

const info = {
  id: "manhuanext",
  name: "ManhuaNext",
  version: "1.0.0",
  description: "Manhua from manhuanext.com.",
  website: BASE_URL,
  rating: CatalogRating.MIXED,
  supportedLanguages: [DefinedLanguages.ENGLISH],
  thumbnail: "ManhuaNext.png",
  developers: [{ name: "PoppingMango", github: "https://github.com/PoppingMangoSources" }],
};

const config: SourceConfig = {
  disableUpdateChecks: false,
  cloudflareResolutionURL: BASE_URL,
  owningLinks: ["manhuanext.com"],
};

export class Target extends MadaraSource {
  constructor() {
    super(info, config, {
      directory: "manga",
      sections: [
        ROWS.featured,
        chart("Popular Series"),
        row("picks", "Editor Choices"),
        latest("Latest"),
        ROWS.trending,
        ROWS.views,
        ROWS.new,
      ],
    });
  }

  protected override chapterLabel(raw: string): string {
    return super.chapterLabel(raw).replace(/\s*-?\s*\u25b6.*$/, "");
  }
}
