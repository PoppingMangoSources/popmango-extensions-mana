/* SPDX-License-Identifier: GPL-3.0-or-later */

import {
  CatalogRating,
  DefinedLanguages,
  SectionStyle,
  type HttpClient,
  type SourceConfig,
} from "@mana-app/types";

import { IMAGE_ACCEPT, imageClient } from "../common/index.ts";
import { asHero } from "../common/series-source.ts";
import { ThemesiaSource } from "../templates/mangathemesia/base.ts";
import { charts, row } from "../templates/mangathemesia/model.ts";

const BASE_URL = "https://sushiscan.net";

const info = {
  id: "sushiscan",
  name: "SushiScan",
  version: "1.0.2",
  description: "French manga from sushiscan.net.",
  website: BASE_URL,
  rating: CatalogRating.MIXED,
  supportedLanguages: [DefinedLanguages.FRENCH],
  thumbnail: "SushiScan.png",
  developers: [{ name: "PoppingMango", github: "https://github.com/PoppingMangoSources" }],
};

const config: SourceConfig = {
  disableUpdateChecks: false,
  cloudflareResolutionURL: BASE_URL,
  owningLinks: ["sushiscan.net"],
};

const HOT = charts("Tendances", {
  weekly: "Hebdomadaire",
  monthly: "Mensuelle",
  alltime: "Annuelle",
});

const SECTIONS = [
  // The site has no slider.
  asHero(row("today", "Populaire Aujourd’hui", { heading: "Populaire aujourd’hui" })),
  HOT.weekly,
  HOT.monthly,
  row(
    "latest",
    "Dernières Sorties",
    { heading: "Dernières Sorties" },
    SectionStyle.DetailedVerticalListGrouped,
    { order: "update" },
  ),
  HOT.alltime,
];

/** The site refuses its covers and its pages alike without its referer. */
export class Target extends ThemesiaSource {
  private readonly images = imageClient({ referer: `${BASE_URL}/`, accept: IMAGE_ACCEPT });

  constructor() {
    super(info, config, { directory: "catalogue", sections: SECTIONS });
  }

  getCoverTransport(): HttpClient {
    return this.images;
  }

  getPageTransport(): HttpClient {
    return this.images;
  }
}
