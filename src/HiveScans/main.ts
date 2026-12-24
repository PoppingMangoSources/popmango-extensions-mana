/* SPDX-License-Identifier: GPL-3.0-or-later */

import { CatalogRating, DefinedLanguages, type SourceConfig } from "@mana-app/types";

import type { Card } from "../common/series.ts";
import { IkenSource } from "../templates/iken/base.ts";
import { ROWS, type IkenSection } from "../templates/iken/model.ts";
import { Payload } from "../templates/iken/payload.ts";

const BASE_URL = "https://hivetoons.org";

const info = {
  id: "hivescans",
  name: "HiveScans",
  version: "1.0.1",
  description: "Comics and novels from hivetoons.org.",
  website: BASE_URL,
  rating: CatalogRating.MIXED,
  supportedLanguages: [DefinedLanguages.ENGLISH],
  thumbnail: "HiveScans.png",
  developers: [{ name: "PoppingMango", github: "https://github.com/PoppingMangoSources" }],
};

const config: SourceConfig = {
  disableUpdateChecks: false,
  cloudflareResolutionURL: BASE_URL,
  owningLinks: ["hivetoons.org"],
};

/** An entry of the slider the site wrote for itself over its front page. */
type Slide = {
  seriesTitle: string;
  seriesUrl: string;
  thumbnail: string;
  type?: string;
  genres?: string[];
};

const SLIDES = "const hvtXHeroLibrary = ";

function slides(html: string): Card[] {
  const blocks = (new Payload(html).read("heroSections") ?? []) as { html?: string }[];
  const script = blocks.map((block) => block.html ?? "").find((block) => block.includes(SLIDES));
  const list = script?.slice(script.indexOf(SLIDES) + SLIDES.length).split(/\n\];/)[0];
  if (!list) return [];
  return (JSON.parse(`${list}]`) as Slide[]).flatMap((slide) => {
    const id = decodeURIComponent(/\/series\/([^/?#]+)/.exec(slide.seriesUrl)?.[1] ?? "");
    const { seriesTitle: title, thumbnail: cover, type = "", genres = [] } = slide;
    return id && title && cover ? [{ id, title, cover, type, genres }] : [];
  });
}

/** The software's own slider, which the site has turned off, stands in where its own fails. */
export class Target extends IkenSource {
  constructor() {
    super(info, config, [
      ROWS.featured,
      ROWS.today,
      ROWS.popular,
      ROWS.latest,
      ROWS.new,
      ROWS.novels,
      ROWS.weekly,
    ]);
  }

  protected override parseHome(
    html: string,
    sections: readonly IkenSection[],
  ): Map<string, Card[]> {
    const rows = super.parseHome(html, sections);
    if (!rows.has(ROWS.featured.id)) return rows;
    try {
      const cards = slides(html);
      if (cards.length > 0) rows.set(ROWS.featured.id, cards);
    } catch {
      // The slider is written by hand, so one slip in it must not cost the page.
    }
    return rows;
  }
}
