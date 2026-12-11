/* SPDX-License-Identifier: GPL-3.0-or-later */

import type { SearchRequest } from "@mana-app/types";

import { FilterReader, resolveSortId, type QueryParams } from "../common/index.ts";
import { DETAILED_TAG_KINDS } from "./detailed-tags.ts";
import {
  EARLIEST_YEAR,
  FilterID,
  SORT_OPTIONS,
  SortID,
  TAG_GROUPS,
  TYPE_OPTIONS,
  detailedFilterId,
} from "./model.ts";

/** Tags and detailed tags a browse asks for and leaves out. */
export type Tags = { tags?: string[]; without?: string[]; btags?: string[]; bwithout?: string[] };

export function joined(values: readonly string[]): string | undefined {
  return values.length > 0 ? values.join(",") : undefined;
}

/** Asked-for tags come out of the ones the settings leave out, so a search can override them. */
export function unlessAsked(blocked: readonly string[], asked: readonly string[]): string[] {
  const wanted = new Set(asked.map((tag) => tag.toLowerCase()));
  return blocked.filter((tag) => !wanted.has(tag.toLowerCase()));
}

/** `/manga/{id}`, `/read/{id}~…` and the old `/title/{id}`, the last resolved by the site. */
export function idFromUrl(url: string): string | undefined {
  return /toonkotsu\.com\/(?:manga|read|title)\/([0-9a-z]+)/i.exec(url)?.[1]?.toLowerCase();
}

/** The site finds a creator by slug, keeping only letters and digits within each word. */
function creatorSlug(name: string): string {
  return name
    .split(/[\s-]+/)
    .map((word) => word.replace(/[^0-9a-z]/gi, "").toLowerCase())
    .filter(Boolean)
    .join("-");
}

/** What a search asks of the catalogue, and the settings it overrides for itself. */
export type SearchQuery = {
  params: QueryParams;
  tags: Tags;
  ratings: string[];
  origins: string[];
  publisher: string;
};

export function readSearch(request: SearchRequest, query: string): SearchQuery {
  const filters = new FilterReader(request);
  const types = filters.options(FilterID.Types);
  const tags = TAG_GROUPS.map((group) => filters.excludable(group.id));
  const detailed = DETAILED_TAG_KINDS.map((kind) => filters.excludable(detailedFilterId(kind.id)));
  const btags = detailed.flatMap((tag) => tag.included);
  const publisher = filters.option(FilterID.Publisher);
  // A stepper has no empty state, so its bound stands for "not asked".
  const stepped = (id: string, unset: number) => {
    const value = filters.number(id);
    return Number.isFinite(value) && value !== unset ? String(Math.floor(value)) : "";
  };
  const chaptersMin = stepped(FilterID.ChaptersMin, 0);
  const chaptersMax = stepped(FilterID.ChaptersMax, 0);

  const sortId = resolveSortId(SORT_OPTIONS, request, SortID.Relevance);
  const ascending =
    request.sort?.id === sortId
      ? request.sort.ascending
      : SORT_OPTIONS.find((option) => option.id === sortId)?.defaultAscending;
  // Every sort reads best first but titles, which start at A.
  const reversed = sortId === SortID.Title ? ascending === false : ascending === true;

  return {
    params: {
      q: query || undefined,
      mode: filters.option(FilterID.TagMode) === "any" ? "any" : undefined,
      // Weight and spoilers only narrow the detailed tags a search asks for.
      ...(btags.length > 0
        ? {
            bweight: filters.option(FilterID.Weight) || undefined,
            bspoil: filters.toggle(FilterID.Spoilers) ? "1" : undefined,
          }
        : {}),
      status: joined(filters.options(FilterID.Statuses)),
      demographic: joined(filters.options(FilterID.Demographics)),
      score: filters.option(FilterID.Score) || undefined,
      ch: chaptersMin || chaptersMax ? `${chaptersMin}-${chaptersMax}` : undefined,
      from: stepped(FilterID.YearFrom, EARLIEST_YEAR) || undefined,
      to: stepped(FilterID.YearTo, EARLIEST_YEAR) || undefined,
      updated: filters.option(FilterID.Updated) || undefined,
      added: filters.option(FilterID.Added) || undefined,
      letter: filters.option(FilterID.Letter) || undefined,
      by: creatorSlug(filters.text(FilterID.Author)) || undefined,
      publisher: publisher || undefined,
      // Best Match needs words to rank against; without them the site's own order stands.
      sort: sortId === SortID.Relevance && !query ? undefined : sortId,
      dir: reversed ? "asc" : undefined,
    },
    tags: {
      tags: tags.flatMap((tag) => tag.included),
      without: tags.flatMap((tag) => tag.excluded),
      btags,
      bwithout: detailed.flatMap((tag) => tag.excluded),
    },
    ratings: filters.options(FilterID.ContentRatings),
    origins: TYPE_OPTIONS.filter((option) => types.includes(option.id)).map(
      (option) => option.origin,
    ),
    publisher,
  };
}
