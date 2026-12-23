/* SPDX-License-Identifier: GPL-3.0-or-later */

import {
  SearchExcludableMultiPicker,
  SearchExcludableMultiPickerSheet,
  SearchListSection,
  SearchMultiPicker,
  SearchSortSection,
  SearchTagsSection,
  SearchTextField,
  SearchToggle,
  type SearchForm,
  type SearchRequest,
} from "@mana-app/types";

import { FilterReader, resolveSortId, slugify } from "../common/index.ts";
import {
  DEMOGRAPHIC_OPTIONS,
  FORMAT_OPTIONS,
  FilterID,
  GENRE_OPTIONS,
  SORT_OPTIONS,
  STATUS_OPTIONS,
  SortID,
  THEME_OPTIONS,
  TYPE_OPTIONS,
  type BrowseFilters,
  type Terms,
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
        header: "Themes and Tags",
        footer:
          "The list has the most used themes. Type any other by name, separated by commas, " +
          "with a minus in front to leave it out: Magic, -Military.",
        children: [
          SearchExcludableMultiPickerSheet({
            id: FilterID.Themes,
            title: "Themes",
            options: THEME_OPTIONS,
          }),
          SearchTextField({
            id: FilterID.MoreThemes,
            title: "More Themes",
            placeholder: "More themes, e.g. Samurai, -Zombies",
          }),
          SearchTextField({
            id: FilterID.Tags,
            title: "Tags",
            placeholder: "Tags, e.g. Demons, -Murder",
          }),
        ],
      }),
      SearchListSection({
        header: "Catalogue",
        footer: "Type falls back to Settings when left empty.",
        children: [
          SearchMultiPicker({ id: FilterID.Types, title: "Type", options: TYPE_OPTIONS }),
          SearchMultiPicker({ id: FilterID.Statuses, title: "Status", options: STATUS_OPTIONS }),
          SearchMultiPicker({ id: FilterID.Formats, title: "Format", options: FORMAT_OPTIONS }),
          SearchMultiPicker({
            id: FilterID.Demographics,
            title: "Demographic",
            options: DEMOGRAPHIC_OPTIONS,
          }),
          SearchToggle({ id: FilterID.Readable, title: "Has Readable Chapters" }),
        ],
      }),
      SearchListSection({
        header: "Publication Year",
        children: [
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
      SearchSortSection({ header: "Sort" }),
    ],
  };
}

/** Names as they are typed, `Magic, -Military`, as the site's slugs. */
export function parseTerms(typed: string): Terms {
  const terms: Terms = { include: [], exclude: [] };
  for (const part of typed.split(",")) {
    const name = part.trim();
    const slug = slugify(name.normalize("NFD").replace(/\p{M}/gu, ""));
    if (slug) (/^[-\u2010-\u2015\u2212]/.test(name) ? terms.exclude : terms.include).push(slug);
  }
  return terms;
}

function typedYear(value: string, name: string): number | undefined {
  if (!value) return undefined;
  if (!/^\d{4}$/.test(value)) throw new Error(`${name} must be a year, like 2015.`);
  return Number(value);
}

/** What a search asks browse for. */
export function readSearch(request: SearchRequest): BrowseFilters {
  const filters = new FilterReader(request);
  const picked = (id: string): Terms => {
    const { included, excluded } = filters.excludable(id);
    return { include: included, exclude: excluded };
  };
  const themes = picked(FilterID.Themes);
  const typed = parseTerms(filters.text(FilterID.MoreThemes));
  const from = typedYear(filters.text(FilterID.YearFrom), "From year");
  const to = typedYear(filters.text(FilterID.YearTo), "To year");
  if (from !== undefined && to !== undefined && from > to) {
    throw new Error("From year can't be after To year.");
  }
  const types = filters.options(FilterID.Types);

  return {
    q: request.query?.trim(),
    ...(types.length > 0 ? { types } : {}),
    form: filters.options(FilterID.Formats),
    status: filters.options(FilterID.Statuses),
    demographic: filters.options(FilterID.Demographics),
    genres: picked(FilterID.Genres),
    themes: {
      include: [...themes.include, ...typed.include],
      exclude: [...themes.exclude, ...typed.exclude],
    },
    tags: parseTerms(filters.text(FilterID.Tags)),
    year:
      from === undefined && to === undefined
        ? undefined
        : { ...(from === undefined ? {} : { from }), ...(to === undefined ? {} : { to }) },
    readable: filters.toggle(FilterID.Readable),
    sort: resolveSortId(SORT_OPTIONS, request, SortID.Relevance),
  };
}
