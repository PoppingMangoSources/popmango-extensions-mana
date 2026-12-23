/* SPDX-License-Identifier: GPL-3.0-or-later */

import { SectionStyle } from "@mana-app/types";

import type { SeriesSection } from "../../common/series-source.ts";

/**
 * Where a row is: at the top of the front page with no heading, under one of its headings, or
 * a list asked for on its own.
 */
type From =
  | { featured: true }
  | {
      heading: string;
      /** A list of the same titles, for a front page whose covers are too small to show. */
      covers?: string;
    }
  | { list: string };

export type NovelSection = SeriesSection<From> & {
  /** The list that has more of the same, where the site has one. */
  list?: string;
};

export type NovelSite = {
  /** What the address of a title starts with, and what it ends with. */
  folder: string;
  ending?: string;
  /** The heading over the titles set beside one, where their covers are big enough to show. */
  related?: string;
  /** The home rows, in the order they are shown. */
  sections: readonly NovelSection[];
};

const { DetailedVerticalListGrouped, SimpleDoubleRow, SimpleHeroPaged, SimpleSingleRow } =
  SectionStyle;

const row = (
  id: string,
  title: string,
  from: From,
  style: SectionStyle,
  list?: string,
): NovelSection => ({
  id,
  title,
  style,
  from,
  viewMore: list !== undefined,
  ...(list === undefined ? {} : { list }),
});

/** The titles at the top of the front page. */
export const FEATURED = row("featured", "Featured", { featured: true }, SimpleHeroPaged);

/** The newest chapters, under the front page's own heading for them. */
export const latest = (heading: string, list: string, covers?: string) =>
  row(
    "latest",
    heading,
    { heading, ...(covers === undefined ? {} : { covers }) },
    DetailedVerticalListGrouped,
    list,
  );

/** A row of the front page's, by its heading. */
export const shelf = (id: string, heading: string, list?: string, style = SimpleSingleRow) =>
  row(id, heading, { heading }, style, list);

/** A list from the site's menu that its front page does not have. */
export const listed = (id: string, title: string, list: string) =>
  row(id, title, { list }, SimpleDoubleRow, list);
