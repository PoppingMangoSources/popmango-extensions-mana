/* SPDX-License-Identifier: GPL-3.0-or-later */

import { CatalogRating, DefinedLanguages, type SourceConfig } from "@mana-app/types";

import { EzManhwaSource } from "../templates/ezmanhwa/base.ts";
import { ROWS } from "../templates/ezmanhwa/model.ts";

const BASE_URL = "https://ezmanga.org";

const info = {
  id: "ezmanga",
  name: "EzManga",
  version: "1.0.2",
  description: "Manhwa, manhua and novels from ezmanga.org.",
  website: BASE_URL,
  rating: CatalogRating.MIXED,
  supportedLanguages: [DefinedLanguages.ENGLISH],
  thumbnail: "EzManga.png",
  developers: [{ name: "PoppingMango", github: "https://github.com/PoppingMangoSources" }],
};

const config: SourceConfig = {
  disableUpdateChecks: false,
  cloudflareResolutionURL: BASE_URL,
  owningLinks: ["ezmanga.org"],
};

export class Target extends EzManhwaSource {
  protected override readonly labelsNovels = true;

  constructor() {
    super(info, config, {
      apiUrl: "https://vapi.ezmanga.org/api/v1",
      sections: [
        ROWS.featured,
        ROWS.popular,
        ROWS.pinned,
        ROWS.latest,
        ROWS.newSeries,
        ROWS.editorsPick,
      ],
    });
  }
}
