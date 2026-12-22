/* SPDX-License-Identifier: GPL-3.0-or-later */

import {
  SearchExcludableMultiPicker,
  SearchExcludableMultiPickerSheet,
  SearchListSection,
  SearchMenuPicker,
  SearchMultiPicker,
  SearchSortSection,
  SearchTagsSection,
  SearchTextField,
  type SearchForm,
  type SearchRequest,
} from "@mana-app/types";

import { FilterReader, resolveSortId, type QueryParams } from "../common/index.ts";
import {
  CHAPTER_COUNT_OPTIONS,
  DEMOGRAPHIC_OPTIONS,
  FORMAT_OPTIONS,
  FilterID,
  GENRE_OPTIONS,
  LANGUAGE_OPTIONS,
  MATCH_OPTIONS,
  RATING_OPTIONS,
  RELEASED_OPTIONS,
  SORT_OPTIONS,
  STATUS_OPTIONS,
  SortID,
  THEME_OPTIONS,
  TYPE_OPTIONS,
  currentYear,
  type Catalogue,
} from "./model.ts";

export function buildForm(): SearchForm {
  return {
    sections: [
      SearchTagsSection({
        header: "Genres",
        field: SearchExcludableMultiPicker({
          id: FilterID.Genres,
          title: "Genres",
          options: GENRE_OPTIONS,
        }),
      }),
      SearchListSection({
        header: "Tags",
        footer: "Match decides whether a series needs all the genres and tags chosen, or any.",
        children: [
          SearchExcludableMultiPickerSheet({
            id: FilterID.Formats,
            title: "Formats",
            options: FORMAT_OPTIONS,
          }),
          SearchExcludableMultiPickerSheet({
            id: FilterID.Themes,
            title: "Themes",
            options: THEME_OPTIONS,
          }),
          SearchMenuPicker({
            id: FilterID.Match,
            title: "Match",
            options: MATCH_OPTIONS,
          }),
        ],
      }),
      SearchListSection({
        header: "Catalogue",
        footer: "Type and Content Rating fall back to Settings when left empty.",
        children: [
          SearchMultiPicker({
            id: FilterID.Types,
            title: "Type",
            options: TYPE_OPTIONS,
          }),
          SearchMultiPicker({
            id: FilterID.Statuses,
            title: "Status",
            options: STATUS_OPTIONS,
          }),
          SearchMultiPicker({
            id: FilterID.Ratings,
            title: "Content Rating",
            options: RATING_OPTIONS,
          }),
          SearchMultiPicker({
            id: FilterID.Demographics,
            title: "Demographic",
            options: DEMOGRAPHIC_OPTIONS,
          }),
          SearchMultiPicker({
            id: FilterID.Languages,
            title: "Original Language",
            options: LANGUAGE_OPTIONS,
          }),
        ],
      }),
      SearchListSection({
        header: "Release Year",
        footer: "A year typed below replaces that end of the menu's range.",
        children: [
          SearchMenuPicker({
            id: FilterID.Released,
            title: "Released",
            options: RELEASED_OPTIONS,
          }),
          SearchTextField({
            id: FilterID.YearFrom,
            title: "From Year",
            placeholder: "From year, e.g. 2015",
          }),
          SearchTextField({
            id: FilterID.YearTo,
            title: "To Year",
            placeholder: "To year, e.g. 2020",
          }),
        ],
      }),
      SearchListSection({
        header: "Chapters",
        footer: "A number typed below replaces the menu.",
        children: [
          SearchMenuPicker({
            id: FilterID.ChapterCount,
            title: "Chapters",
            options: CHAPTER_COUNT_OPTIONS,
          }),
          SearchTextField({
            id: FilterID.MinChapters,
            title: "Minimum Chapters",
            placeholder: "Minimum chapters, 1 to 10000",
          }),
        ],
      }),
      SearchListSection({
        header: "Author, Artist or Studio",
        children: [
          SearchTextField({
            id: FilterID.Author,
            title: "Author",
            placeholder: "Author",
          }),
          SearchTextField({
            id: FilterID.Artist,
            title: "Artist",
            placeholder: "Artist",
          }),
          SearchTextField({
            id: FilterID.Studio,
            title: "Studio",
            placeholder: "Studio",
          }),
        ],
      }),
      SearchSortSection({ header: "Sort" }),
    ],
  };
}

type Years = [from: number | undefined, to: number | undefined];

function releasedYears(range: string): Years {
  const year = currentYear();
  switch (range) {
    case "this-year":
      return [year, undefined];
    case "last-5-years":
      return [year - 4, undefined];
    case "2010s":
      return [2010, 2019];
    case "2000s":
      return [2000, 2009];
    case "before-2000":
      return [undefined, 1999];
    default:
      return [undefined, undefined];
  }
}

/** A typed whole number, or nothing when the field is empty; anything else is said so. */
function typedNumber(value: string, name: string, low: number, high: number): number | undefined {
  if (!value) return undefined;
  const number = /^\d+$/.test(value) ? Number(value) : Number.NaN;
  if (!(number >= low && number <= high)) throw new Error(`${name} must be ${low} to ${high}.`);
  return number;
}

/** What a search asks browse for, and the settings as that search overrides them. */
export function readSearch(
  request: SearchRequest,
  settings: Catalogue,
): { params: QueryParams; catalogue: Catalogue } {
  const filters = new FilterReader(request);
  const query = request.query?.trim() ?? "";
  const picks = [FilterID.Genres, FilterID.Formats, FilterID.Themes].map((id) =>
    filters.excludable(id),
  );
  const tags = picks.flatMap((pick) => pick.included);
  const types = filters.options(FilterID.Types);
  const ratings = filters.options(FilterID.Ratings);
  const [from, to] = releasedYears(filters.option(FilterID.Released));

  return {
    params: {
      q: query,
      sort: resolveSortId(SORT_OPTIONS, request, SortID.Popular),
      tag: tags,
      xtag: picks.flatMap((pick) => pick.excluded),
      match: filters.option(FilterID.Match),
      status: filters.options(FilterID.Statuses),
      demographic: filters.options(FilterID.Demographics),
      language: filters.options(FilterID.Languages),
      from: typedNumber(filters.text(FilterID.YearFrom), "From year", 1800, 9999) ?? from,
      to: typedNumber(filters.text(FilterID.YearTo), "To year", 1800, 9999) ?? to,
      chapters:
        typedNumber(filters.text(FilterID.MinChapters), "Minimum chapters", 1, 10_000) ??
        filters.option(FilterID.ChapterCount),
      author: filters.text(FilterID.Author),
      artist: filters.text(FilterID.Artist),
      studio: filters.text(FilterID.Studio),
    },
    catalogue: {
      ratings: ratings.length > 0 ? ratings : settings.ratings,
      types: types.length > 0 ? types : settings.types,
      // A genre asked for comes off the hidden ones rather than being both wanted and left out.
      hiddenGenres: settings.hiddenGenres.filter((genre) => !tags.includes(genre)),
    },
  };
}
