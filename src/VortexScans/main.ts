/* SPDX-License-Identifier: GPL-3.0-or-later */

import { CatalogRating, DefinedLanguages, type SourceConfig } from "@mana-app/types";

import { IkenSource } from "../templates/iken/base.ts";
import { ROWS } from "../templates/iken/model.ts";

const BASE_URL = "https://vortexscans.org";

const info = {
  id: "vortexscans",
  name: "VortexScans",
  version: "1.0.0",
  description: "Comics and novels from vortexscans.org.",
  website: BASE_URL,
  rating: CatalogRating.MIXED,
  supportedLanguages: [DefinedLanguages.ENGLISH],
  thumbnail: "VortexScans.png",
  developers: [{ name: "PoppingMango", github: "https://github.com/PoppingMangoSources" }],
};

const config: SourceConfig = {
  disableUpdateChecks: false,
  cloudflareResolutionURL: BASE_URL,
  owningLinks: ["vortexscans.org"],
};

/** The site has a novels row of its own making, in place of the software's. */
const NOVELS = {
  ...ROWS.novels,
  title: "Novels-Only",
  from: { data: "customSliderPostsById" },
};

export class Target extends IkenSource {
  constructor() {
    super(info, config, [
      ROWS.featured,
      ROWS.today,
      NOVELS,
      ROWS.pinned,
      ROWS.latest,
      ROWS.new,
      ROWS.collections,
      ROWS.popular,
    ]);
  }
}
