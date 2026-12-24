/* SPDX-License-Identifier: GPL-3.0-or-later */

import { CatalogRating, DefinedLanguages, type SourceConfig } from "@mana-app/types";

import { MadaraSource } from "../templates/madara/base.ts";
import { ROWS, slider, latest } from "../templates/madara/model.ts";

const BASE_URL = "https://ksgroupscans.com";

const info = {
  id: "ksgroupscans",
  name: "KSGroupScans",
  version: "1.0.2",
  description: "Manga from ksgroupscans.com.",
  website: BASE_URL,
  rating: CatalogRating.MIXED,
  supportedLanguages: [DefinedLanguages.ENGLISH],
  thumbnail: "KSGroupScans.png",
  developers: [{ name: "PoppingMango", github: "https://github.com/PoppingMangoSources" }],
};

const config: SourceConfig = {
  disableUpdateChecks: false,
  cloudflareResolutionURL: BASE_URL,
  owningLinks: ["ksgroupscans.com"],
};

export class Target extends MadaraSource {
  constructor() {
    super(info, config, {
      directory: "manga",
      sections: [
        slider("Popular Manga"),
        ROWS.trending,
        ROWS.views,
        latest("Latest Manga Releases"),
        ROWS.new,
      ],
    });
  }
}
