/* SPDX-License-Identifier: GPL-3.0-or-later */

import { CatalogRating, DefinedLanguages, SectionStyle, type SourceConfig } from "@mana-app/types";

import { GuyaSource } from "../templates/guya/base.ts";
import { everything, latest, listRow, type List } from "../templates/guya/model.ts";

const BASE_URL = "https://danke.moe";

const SERIES: List = { id: "series", title: "Series" };
const ONESHOTS: List = { id: "oneshots", title: "Oneshots" };
const NSFW: List = { id: "nsfw", title: "NSFW", adult: true };

const info = {
  id: "dankefurslesen",
  name: "DankeFursLesen",
  version: "1.0.1",
  description: "Manga series and oneshots from Danke f\u00fcrs Lesen (danke.moe).",
  website: BASE_URL,
  rating: CatalogRating.MIXED,
  supportedLanguages: [DefinedLanguages.ENGLISH],
  thumbnail: "DankeFursLesen.png",
  developers: [{ name: "PoppingMango", github: "https://github.com/PoppingMangoSources" }],
};

const config: SourceConfig = {
  disableUpdateChecks: false,
  cloudflareResolutionURL: BASE_URL,
  owningLinks: ["danke.moe"],
};

export class Target extends GuyaSource {
  constructor() {
    super(info, config, {
      lists: [SERIES, ONESHOTS, NSFW],
      sections: [
        everything("All"),
        listRow(SERIES, SectionStyle.SimpleDoubleRow),
        listRow(ONESHOTS),
        latest("Latest Chapters"),
        listRow(NSFW),
      ],
    });
  }
}
