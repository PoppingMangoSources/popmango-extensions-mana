/* SPDX-License-Identifier: GPL-3.0-or-later */

import { CatalogRating, DefinedLanguages, SectionStyle, type SourceConfig } from "@mana-app/types";

import { asHero } from "../common/series-source.ts";
import type { Card } from "../common/series.ts";
import { IkenSource } from "../templates/iken/base.ts";
import { ROWS, row, type IkenSection, type ListQuery } from "../templates/iken/model.ts";
import { Payload } from "../templates/iken/payload.ts";

const BASE_URL = "https://hivetoons.org";

const info = {
  id: "hivescans",
  name: "HiveScans",
  version: "1.0.3",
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
  /** Written by hand and often behind, so said only of a title nothing else on the page knows. */
  chapterCount?: number;
};

const { DetailedDoubleRowPaged, DetailedVerticalListGrouped } = SectionStyle;

const mostViewed = (seriesType: string): ListQuery => ({
  path: "/query",
  view: "archive",
  orderBy: "totalViews",
  orderDirection: "desc",
  seriesType,
});

const FEATURED = row(
  "featured",
  "Featured Series",
  { data: "combinedSliderPosts" },
  DetailedDoubleRowPaged,
);

const SECTIONS: IkenSection[] = [
  {
    ...asHero(row("popular-comics", "Popular", { list: mostViewed("MANGA,MANHWA,MANHUA") })),
    lead: "status",
  },
  FEATURED,
  { ...ROWS.new, lead: "status" },
  row(
    "latest",
    "Latest Releases",
    { data: "latestMangaPosts", and: "latestNovelPosts" },
    DetailedVerticalListGrouped,
    { path: "/query", view: "archive", orderBy: "lastChapterAddedAt", orderDirection: "desc" },
  ),
  { ...row("top-novels", "Top Novels", { list: mostViewed("NOVEL") }), lead: "status" },
  ROWS.popular,
];

const SLIDES = "const hvtXHeroLibrary = ";

function slides(html: string): Card[] {
  const blocks = (new Payload(html).read("heroSections") ?? []) as { html?: string }[];
  const script = blocks.map((block) => block.html ?? "").find((block) => block.includes(SLIDES));
  const list = script?.slice(script.indexOf(SLIDES) + SLIDES.length).split(/\n\];/)[0];
  if (!list) return [];
  return (JSON.parse(`${list}]`) as Slide[]).flatMap((slide) => {
    const id = decodeURIComponent(/\/series\/([^/?#]+)/.exec(slide.seriesUrl)?.[1] ?? "");
    const { seriesTitle: title, thumbnail: cover, type = "", genres = [], chapterCount } = slide;
    const count = chapterCount ? { count: `${chapterCount} Chapters` } : {};
    return id && title && cover ? [{ id, title, cover, type, genres, ...count }] : [];
  });
}

/** The software's own slider, which the site has turned off, stands in where its own fails. */
export class Target extends IkenSource {
  protected override readonly labelsNovels = true;

  constructor() {
    super(info, config, SECTIONS);
  }

  protected override parseHome(
    html: string,
    sections: readonly IkenSection[],
  ): Map<string, Card[]> {
    const rows = super.parseHome(html, sections);
    if (!sections.some(({ id }) => id === FEATURED.id)) return rows;
    let cards = rows.get(FEATURED.id) ?? [];
    try {
      const written = slides(html);
      const known = this.known(new Payload(html));
      if (written.length > 0) cards = written.map((card) => ({ ...card, ...known.get(card.id) }));
    } catch {
      // The slider is written by hand, so one slip in it must not cost the page.
    }
    if (cards.length > 0) rows.set(FEATURED.id, cards);
    return rows;
  }
}
