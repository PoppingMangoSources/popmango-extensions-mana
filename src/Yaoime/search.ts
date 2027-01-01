/* SPDX-License-Identifier: GPL-3.0-or-later */

import {
  SearchExcludableMultiPickerSheet,
  SearchListSection,
  SearchMenuPicker,
  SearchSortSection,
  SearchTextField,
  SearchToggle,
  type SearchForm,
  type SearchRequest,
} from "@mana-app/types";

import { FilterReader, resolveSortId, type QueryParams } from "../common/index.ts";
import {
  DEMOGRAPHIC_OPTIONS,
  FilterID,
  RATING_OPTIONS,
  SORT_OPTIONS,
  STATUS_OPTIONS,
  SortID,
  TYPE_OPTIONS,
  UPDATED_OPTIONS,
  tagFilterId,
  type Catalogue,
  type FilterLists,
} from "./model.ts";
import { TAG_GROUPS, tagGroup } from "./tags.ts";

/** The site's tags under its own headings, less the groups with none. */
export function groupTags(
  tags: readonly string[],
): { id: string; title: string; names: string[] }[] {
  return TAG_GROUPS.map(({ id, title }) => ({
    id,
    title,
    names: tags.filter((tag) => tagGroup(tag) === id),
  })).filter(({ names }) => names.length > 0);
}

export const namedOptions = (names: readonly string[]) =>
  names.map((name) => ({ id: name, title: name }));

const field = (id: string, title: string, placeholder: string) =>
  SearchTextField({ id, title, placeholder });

export function buildForm({ genres, tags }: FilterLists): SearchForm {
  const lists = [
    { id: FilterID.Genres as string, title: "Genres", names: genres },
    ...groupTags(tags).map((group) => ({ ...group, id: tagFilterId(group.id) })),
  ].filter(({ names }) => names.length > 0);

  return {
    sections: [
      ...(lists.length > 0
        ? [
            SearchListSection({
              header: "Genres and Tags",
              footer: "Including one that Settings excludes shows it for that search.",
              children: lists.map(({ id, title, names }) =>
                SearchExcludableMultiPickerSheet({ id, title, options: namedOptions(names) }),
              ),
            }),
          ]
        : []),
      SearchListSection({
        header: "Catalogue",
        footer: "Type and Content Rating fall back to Settings when left empty.",
        children: [
          SearchMenuPicker({
            id: FilterID.Type,
            title: "Type",
            options: TYPE_OPTIONS,
          }),
          SearchMenuPicker({
            id: FilterID.Status,
            title: "Status",
            options: STATUS_OPTIONS,
          }),
          SearchMenuPicker({
            id: FilterID.Rating,
            title: "Content Rating",
            options: RATING_OPTIONS,
          }),
          SearchMenuPicker({
            id: FilterID.Demographic,
            title: "Demographic",
            options: DEMOGRAPHIC_OPTIONS,
          }),
          SearchMenuPicker({
            id: FilterID.Updated,
            title: "Updated Within",
            options: UPDATED_OPTIONS,
          }),
          SearchToggle({ id: FilterID.Anime, title: "Has an Anime" }),
          SearchToggle({ id: FilterID.Licensed, title: "Officially Licensed" }),
        ],
      }),
      SearchListSection({
        header: "Year, Chapters and Rating",
        children: [
          field(FilterID.YearFrom, "From Year", "From year, e.g. 2015"),
          field(FilterID.YearTo, "To Year", "To year, e.g. 2020"),
          field(FilterID.MinChapters, "Minimum Chapters", "Minimum chapters"),
          field(FilterID.MaxChapters, "Maximum Chapters", "Maximum chapters"),
          field(FilterID.MinRating, "Minimum Rating", "Minimum rating, 0 to 100"),
          field(FilterID.MaxRating, "Maximum Rating", "Maximum rating, 0 to 100"),
          field(FilterID.MinPages, "Minimum Pages", "Minimum pages"),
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

/** A typed whole number, or nothing when the field is empty; anything else is said so. */
function typedNumber(filters: FilterReader, id: string, name: string): string {
  const typed = filters.text(id);
  if (typed && !/^\d{1,5}$/.test(typed)) throw new Error(`${name} must be a whole number.`);
  return typed;
}

/** What a search asks browse for, and the settings as that search overrides them. */
export function readSearch(
  request: SearchRequest,
  settings: Catalogue,
): { params: QueryParams; catalogue: Catalogue } {
  const filters = new FilterReader(request);
  const genres = filters.excludable(FilterID.Genres);
  const tags = TAG_GROUPS.map(({ id }) => filters.excludable(tagFilterId(id)));
  const included = tags.flatMap((group) => group.included);
  const wanted = [...genres.included, ...included].map((name) => name.toLowerCase());

  const query = request.query?.trim() ?? "";
  const chosen = resolveSortId(SORT_OPTIONS, request, SortID.Relevance);
  // Relevance needs words to rank by; without them the site sorts by the update time.
  const sort = chosen === SortID.Relevance && !query ? SortID.Update : chosen;
  const option = SORT_OPTIONS.find(({ id }) => id === sort);
  const ascending =
    (request.sort?.id === sort ? request.sort.ascending : undefined) ??
    option?.defaultAscending ??
    false;
  // The site sorts popularity by rank, so its ascending order starts at the most popular.
  const reversed = ascending !== (sort === SortID.Popular);
  const type = filters.option(FilterID.Type);
  const rating = filters.option(FilterID.Rating);

  return {
    params: {
      q: query || undefined,
      sort,
      dir: option?.isOrderable ? (reversed ? "asc" : "desc") : undefined,
      type,
      status: filters.option(FilterID.Status),
      content: rating,
      demographic: filters.option(FilterID.Demographic),
      updatedWithin: filters.option(FilterID.Updated),
      anime: filters.toggle(FilterID.Anime) ? 1 : undefined,
      licensed: filters.toggle(FilterID.Licensed) ? 1 : undefined,
      yearFrom: typedNumber(filters, FilterID.YearFrom, "From year"),
      yearTo: typedNumber(filters, FilterID.YearTo, "To year"),
      minChapters: typedNumber(filters, FilterID.MinChapters, "Minimum chapters"),
      maxChapters: typedNumber(filters, FilterID.MaxChapters, "Maximum chapters"),
      minRating: typedNumber(filters, FilterID.MinRating, "Minimum rating"),
      maxRating: typedNumber(filters, FilterID.MaxRating, "Maximum rating"),
      minPages: typedNumber(filters, FilterID.MinPages, "Minimum pages"),
      author: filters.text(FilterID.Author),
      artist: filters.text(FilterID.Artist),
      genre: genres.included.join(","),
      without: genres.excluded.join(","),
      tags: included.join(","),
      withoutTags: tags.flatMap((group) => group.excluded).join(","),
    },
    catalogue: {
      ...settings,
      types: type ? [type] : settings.types,
      ratings: rating ? [rating] : settings.ratings,
      // Asked for and hidden at once, it would find nothing.
      excluded: settings.excluded.filter((name) => !wanted.includes(name.toLowerCase())),
    },
  };
}
