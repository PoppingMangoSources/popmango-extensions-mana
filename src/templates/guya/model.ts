/* SPDX-License-Identifier: GPL-3.0-or-later */

import { SectionStyle, type SortOption } from "@mana-app/types";

import type { SeriesSection } from "../../common/series-source.ts";

/** Every title at once, by name. */
export type Index = Record<
  string,
  {
    slug: string;
    cover?: string | null;
    author?: string | null;
    /** In seconds. Zero for a title without a chapter. */
    last_updated?: number;
  }
>;

export type SiteChapter = {
  title?: string | null;
  volume?: string | null;
  folder: string;
  is_public?: boolean;
  /** The files of each group's version, by the id of the group. */
  groups: Record<string, string[]>;
  /** In seconds, by the id of the group. */
  release_date?: Record<string, number>;
};

export type Series = {
  title: string;
  description?: string | null;
  author?: string | null;
  artist?: string | null;
  cover?: string | null;
  /** The names of the groups by their ids. */
  groups: Record<string, string>;
  /** The ids of the groups, the one the site shows first at the front. */
  preferred_sort?: string[];
  /** By their numbers. */
  chapters: Record<string, SiteChapter>;
};

/** A page of the site's that has some of its titles. */
export type List = {
  /** The folder it is at. */
  id: string;
  title: string;
  adult?: boolean;
};

/** Where a row is: one of the lists, every title that is not adult, or the newest chapters. */
type From = { list: string } | { all: true } | { chapters: true };

export type GuyaSection = SeriesSection<From>;

export type GuyaSite = {
  /** The home rows, in the order they are shown. */
  sections: readonly GuyaSection[];
  /** For a site that has its titles in more than one list. */
  lists?: readonly List[];
};

export const FilterID = { List: "list" } as const;

const { DetailedVerticalListGrouped, SimpleHeroPaged, SimpleSingleRow } = SectionStyle;

/** The site's titles, the last updated first, by the name it gives them. */
export const everything = (title: string): GuyaSection => ({
  id: "all",
  title,
  style: SimpleHeroPaged,
  from: { all: true },
  viewMore: true,
});

export const listRow = ({ id, title }: List, style = SimpleSingleRow): GuyaSection => ({
  id,
  title,
  style,
  from: { list: id },
  viewMore: true,
});

export const latest = (title: string): GuyaSection => ({
  id: "latest",
  title,
  style: DetailedVerticalListGrouped,
  from: { chapters: true },
  viewMore: true,
});

export const ALPHABETICAL = "alphabetical";

export const SORTS: SortOption[] = [
  { id: "latest", title: "Latest Chapter", isDefault: true },
  { id: ALPHABETICAL, title: "Alphabetical" },
];
