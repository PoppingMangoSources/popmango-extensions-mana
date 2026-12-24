/* SPDX-License-Identifier: GPL-3.0-or-later */

import {
  SearchExcludableMultiPickerSheet,
  SearchListSection,
  SearchMenuPicker,
  SearchMultiPicker,
  SearchSortSection,
  SearchTextField,
  type SearchForm,
  type SearchRequest,
} from "@mana-app/types";

import { FilterReader, resolveSortId } from "../common/index.ts";
import {
  ADULT_RATINGS,
  DEMOGRAPHIC_OPTIONS,
  FORMAT_OPTIONS,
  FilterID,
  GENRE_OPTIONS,
  MINOR_TERMS,
  MODE_OPTIONS,
  RATINGS,
  RATING_OPTIONS,
  SORT_OPTIONS,
  STATUSES,
  THEME_OPTIONS,
  TYPE_OPTIONS,
  type Catalogue,
} from "./model.ts";
import type { SiteParams } from "./signing.ts";

const field = (id: string, title: string, placeholder: string) =>
  SearchTextField({ id, title, placeholder });

export function buildForm(): SearchForm {
  return {
    sections: [
      SearchListSection({
        header: "Genres",
        footer: "Including one that Settings hides shows it for that search.",
        children: [
          SearchExcludableMultiPickerSheet({
            id: FilterID.Genres,
            title: "Genres",
            options: GENRE_OPTIONS,
          }),
          SearchExcludableMultiPickerSheet({
            id: FilterID.Themes,
            title: "Themes",
            options: THEME_OPTIONS,
          }),
          SearchExcludableMultiPickerSheet({
            id: FilterID.Formats,
            title: "Formats",
            options: FORMAT_OPTIONS,
          }),
          SearchMenuPicker({ id: FilterID.Mode, title: "Match", options: MODE_OPTIONS }),
        ],
      }),
      SearchListSection({
        header: "Catalogue",
        footer: "Type and Content Rating fall back to Settings when left empty.",
        children: [
          SearchMultiPicker({ id: FilterID.Types, title: "Type", options: TYPE_OPTIONS }),
          SearchMultiPicker({
            id: FilterID.Statuses,
            title: "Status",
            options: STATUSES.map(({ id, title }) => ({ id, title })),
          }),
          SearchMultiPicker({
            id: FilterID.Demographics,
            title: "Demographic",
            options: DEMOGRAPHIC_OPTIONS,
          }),
          SearchMultiPicker({
            id: FilterID.Ratings,
            title: "Content Rating",
            options: RATING_OPTIONS,
          }),
        ],
      }),
      SearchListSection({
        header: "Year and Chapters",
        children: [
          field(FilterID.YearFrom, "From Year", "From year, e.g. 2015"),
          field(FilterID.YearTo, "To Year", "To year, e.g. 2020"),
          field(FilterID.MinChapters, "Minimum Chapters", "Minimum chapters"),
          field(FilterID.MaxChapters, "Maximum Chapters", "Maximum chapters"),
        ],
      }),
      SearchListSection({
        header: "Author or Artist",
        children: [
          field(FilterID.Author, "Author", "Author"),
          field(FilterID.Artist, "Artist", "Artist"),
        ],
      }),
      SearchSortSection({ header: "Sort" }),
    ],
  };
}

/** What every listing asks for, so that a page is full of titles the reader wants to see. */
export function shownBy({ ratings, types, hidden }: Catalogue): SiteParams {
  return {
    content_rating: ratings,
    types: types.length < TYPE_OPTIONS.length ? types : undefined,
    genres_ex: hidden,
  };
}

const listOf = (value: SiteParams[string]): string[] =>
  Array.isArray(value) ? value.map(String) : [];

/**
 * Loli and Shota are listed and hidden like any other term, but never asked for beside
 * Erotica or Pornographic. A search for one of them drops those two ratings; anything else
 * that includes the ratings leaves the terms out. Undefined when nothing is left to ask for.
 */
export function guarded(params: SiteParams): SiteParams | undefined {
  const ratings = listOf(params["content_rating"]);
  if (!ratings.some((id) => ADULT_RATINGS.includes(id))) return params;
  if (listOf(params["genres_in"]).some((id) => MINOR_TERMS.includes(id))) {
    const kept = ratings.filter((id) => !ADULT_RATINGS.includes(id));
    return kept.length > 0 ? { ...params, content_rating: kept } : undefined;
  }
  return { ...params, genres_ex: [...new Set([...listOf(params["genres_ex"]), ...MINOR_TERMS])] };
}

/** A typed whole number, or nothing when the field is empty; anything else is said so. */
function typedNumber(filters: FilterReader, id: string, name: string): string | undefined {
  const typed = filters.text(id);
  if (typed && !/^\d{1,5}$/.test(typed)) throw new Error(`${name} must be a whole number.`);
  return typed || undefined;
}

/**
 * What a search asks for: its own type and rating over the settings', but never a rating the
 * app does not allow. Undefined when that leaves nothing to ask for.
 */
export function readSearch(request: SearchRequest, settings: Catalogue): SiteParams | undefined {
  const filters = new FilterReader(request);
  const terms = [FilterID.Genres, FilterID.Themes, FilterID.Formats].map((id) =>
    filters.excludable(id),
  );
  const included = terms.flatMap((term) => term.included);
  const excluded = terms.flatMap((term) => term.excluded);
  const types = filters.options(FilterID.Types);
  const asked = filters.options(FilterID.Ratings);
  const ratings = asked.length > 0 ? asked : settings.ratings;
  const allowed = request.context?.allowedContentRatings;
  const permitted = RATINGS.filter(
    ([id, , rating]) => ratings.includes(id) && (!allowed || allowed.includes(rating)),
  ).map(([id]) => id);
  if (permitted.length === 0) return undefined;

  const keyword = request.query?.trim() || undefined;
  const sort = resolveSortId(SORT_OPTIONS, request, "relevance");
  const ascending =
    request.sort?.ascending ?? SORT_OPTIONS.find(({ id }) => id === sort)?.defaultAscending;
  // With no words to match, the site's own default is its latest updates.
  const by = sort === "relevance" && !keyword ? "chapter_updated_at" : sort;

  return guarded({
    ...shownBy({
      ...settings,
      ratings: permitted,
      types: types.length > 0 ? types : settings.types,
      hidden: [...new Set([...settings.hidden, ...excluded])].filter(
        (id) => !included.includes(id),
      ),
    }),
    keyword,
    order: { [by]: ascending ? "asc" : "desc" },
    genres_in: included,
    genres_mode: included.length > 1 ? filters.option(FilterID.Mode, "and") : undefined,
    statuses: filters.options(FilterID.Statuses),
    // The site's own form says `demos`, which its API ignores.
    demographics: filters.options(FilterID.Demographics),
    year_from: typedNumber(filters, FilterID.YearFrom, "From year"),
    year_to: typedNumber(filters, FilterID.YearTo, "To year"),
    min_chap: typedNumber(filters, FilterID.MinChapters, "Minimum chapters"),
    max_chap: typedNumber(filters, FilterID.MaxChapters, "Maximum chapters"),
  });
}
