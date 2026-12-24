/* SPDX-License-Identifier: GPL-3.0-or-later */

import {
  CatalogRating,
  DefinedLanguages,
  SearchExcludableMultiPickerSheet,
  SearchMenuPicker,
  SearchTextField,
  type Option,
  type SearchForm,
  type SearchRequest,
  type SortOption,
  type SourceConfig,
} from "@mana-app/types";
import { load } from "cheerio";

import {
  FilterReader,
  TimedCache,
  buildSearchForm,
  resolveSortId,
  titleCase,
  withQuery,
} from "../common/index.ts";
import { asHero } from "../common/series-source.ts";
import type { Card, ChapterRow, Listing } from "../common/series.ts";
import { ReadNovelFullClassicSource } from "../templates/readnovelfull/classic.ts";
import { latest, listed, shelf, type NovelSection } from "../templates/readnovelfull/model.ts";

const BASE_URL = "https://novelping.com";

/** How long the site's genres and tags are kept. New ones are rare. */
const OPTIONS_LIFETIME_MS = 24 * 60 * 60_000;

const HOT = "hot";

const FULL_COVERS = "https://images.novelping.com/novel/";

/** More chapters than any title has. */
const EVERY_LENGTH = 100_000;

const FilterID = {
  Genres: "genres",
  GenreMatch: "genre_mode",
  Tags: "tags",
  TagMatch: "tag_mode",
  Status: "status",
  Language: "language",
  Author: "author",
  WithoutAuthor: "author_exclude",
  MinChapters: "min_chapters",
  MaxChapters: "max_chapters",
  StartYear: "start_year",
  EndYear: "end_year",
} as const;

const SORTS: SortOption[] = [
  // The site spells it this way.
  { id: "LASTEST", title: "Last Updated", isDefault: true },
  { id: "NEW", title: "Recently Added" },
  { id: "ALL_TIME", title: "Top (Most Viewed)" },
  { id: "POPULAR", title: "Popular This Week" },
  { id: "RATING", title: "Top Rated" },
  { id: "CHAPTERS", title: "Most Chapters" },
];

const MATCHES: Option[] = [
  { id: "AND", title: "Match All" },
  { id: "OR", title: "Match Any" },
];

const STATUSES: Option[] = [
  { id: "ongoing", title: "Ongoing" },
  { id: "completed", title: "Completed" },
];

const LANGUAGES: Option[] = [
  { id: "EN", title: "English" },
  { id: "CN", title: "Chinese" },
  { id: "JP", title: "Japanese" },
  { id: "KR", title: "Korean" },
];

/** Names the site shouts like the others, which are not words. */
const INITIALS: Record<string, string> = { "LGBT+": "LGBT+", LITRPG: "LitRPG" };

const info = {
  id: "novelping",
  name: "NovelPing",
  version: "1.0.1",
  description: "Web novels and light novels from novelping.com.",
  website: BASE_URL,
  rating: CatalogRating.MIXED,
  supportedLanguages: [DefinedLanguages.ENGLISH],
  thumbnail: "NovelPing.png",
  developers: [{ name: "PoppingMango", github: "https://github.com/PoppingMangoSources" }],
};

const config: SourceConfig = {
  disableUpdateChecks: false,
  cloudflareResolutionURL: BASE_URL,
  owningLinks: ["novelping.com"],
};

export class Target extends ReadNovelFullClassicSource {
  protected readonly sorts = SORTS;

  private readonly options = new TimedCache<{ genres: Option[]; tags: Option[] }>(
    `${info.id}.options`,
    OPTIONS_LIFETIME_MS,
  );

  constructor() {
    super(
      info,
      config,
      {
        folder: "/book/",
        related: "Readers Also Read",
        sections: [
          asHero(shelf(HOT, "Hot Novel", "sort/hot")),
          listed("popular", "Most Popular", "sort/popular"),
          shelf("completed", "Novel Completed", "sort/complete"),
          latest("Latest Release", "sort/updates"),
        ],
      },
      "https://images.novelping.com/novel_164_245/",
    );
  }

  /** The covers in every other row are too small for a carousel. */
  protected override parseHome(
    html: string,
    sections: readonly NovelSection[],
  ): Map<string, Card[]> {
    const rows = super.parseHome(html, sections);
    const hot = rows.get(HOT);
    if (hot)
      rows.set(
        HOT,
        hot.map((card) => ({ ...card, cover: `${FULL_COVERS}${card.id}.jpg` })),
      );
    return rows;
  }

  /** Search knows genres and tags by their names in capitals. */
  protected override genreId(name: string): string {
    return name.toUpperCase();
  }

  protected async readChapters(id: string): Promise<ChapterRow[]> {
    const $ = await this.fragment(withQuery(`${BASE_URL}/ajax/chapter-archive`, { novelId: id }));
    return this.chaptersIn($, $("li[data-chapter-item] a[href]"), "href");
  }

  protected find(request: SearchRequest, page: number): Promise<Listing> {
    const filters = new FilterReader(request);
    const genres = filters.excludable(FilterID.Genres);
    const tags = filters.excludable(FilterID.Tags);
    const count = (id: string) => Math.trunc(filters.number(id, 0)) || undefined;
    // The site keeps its answers by what was asked for and not by whether it was to be left out,
    // so one of these needs something else about it that is not the same.
    const leavesOut =
      genres.excluded.length > 0 || tags.excluded.length > 0 || filters.has(FilterID.WithoutAuthor);
    const match = (id: string, chosen: string[]) =>
      chosen.length > 1 ? filters.option(id, "AND") : undefined;
    return this.listing(
      withQuery("ajax/search-results?advanced=1", {
        keyword: request.query,
        [FilterID.Genres]: genres.included.join(","),
        genres_exclude: genres.excluded.join(","),
        [FilterID.GenreMatch]: match(FilterID.GenreMatch, genres.included),
        [FilterID.Tags]: tags.included.join(","),
        tags_exclude: tags.excluded.join(","),
        [FilterID.TagMatch]: match(FilterID.TagMatch, tags.included),
        [FilterID.Status]: filters.text(FilterID.Status),
        [FilterID.Language]: filters.text(FilterID.Language),
        [FilterID.Author]: filters.text(FilterID.Author),
        [FilterID.WithoutAuthor]: filters.text(FilterID.WithoutAuthor),
        // Asked for nothing, the site lists nothing.
        [FilterID.MinChapters]: count(FilterID.MinChapters) ?? 1,
        [FilterID.MaxChapters]:
          count(FilterID.MaxChapters) ?? (leavesOut ? EVERY_LENGTH : undefined),
        [FilterID.StartYear]: count(FilterID.StartYear),
        [FilterID.EndYear]: count(FilterID.EndYear),
        sort: resolveSortId(SORTS, request),
      }),
      page,
    );
  }

  private readOptions() {
    return this.options.get(async () => {
      const $ = load(await this.page(`${BASE_URL}/search`));
      const read = (name: string): Option[] =>
        $(`input[name="${name}"]`)
          .toArray()
          .flatMap((input) => {
            const id = $(input).attr("value") ?? "";
            return id ? { id, title: INITIALS[id] ?? titleCase(id) } : [];
          });
      return { genres: read(FilterID.Genres), tags: read(FilterID.Tags) };
    });
  }

  /** Without the site's genres and tags search still takes everything else. */
  async getSearchForm(): Promise<SearchForm> {
    const { genres, tags } = await this.readOptions().catch(() => ({ genres: [], tags: [] }));
    return buildSearchForm({
      fields: [
        ...(genres.length > 0
          ? [
              SearchExcludableMultiPickerSheet({
                id: FilterID.Genres,
                title: "Genres",
                options: genres,
              }),
              SearchMenuPicker({ id: FilterID.GenreMatch, title: "Genre Match", options: MATCHES }),
            ]
          : []),
        ...(tags.length > 0
          ? [
              SearchExcludableMultiPickerSheet({ id: FilterID.Tags, title: "Tags", options: tags }),
              SearchMenuPicker({ id: FilterID.TagMatch, title: "Tag Match", options: MATCHES }),
            ]
          : []),
        SearchMenuPicker({ id: FilterID.Status, title: "Status", options: STATUSES }),
        SearchMenuPicker({ id: FilterID.Language, title: "Language", options: LANGUAGES }),
        SearchTextField({ id: FilterID.Author, title: "Author" }),
        SearchTextField({ id: FilterID.WithoutAuthor, title: "Exclude Author" }),
        SearchTextField({ id: FilterID.MinChapters, title: "Min Chapters", placeholder: "10" }),
        SearchTextField({ id: FilterID.MaxChapters, title: "Max Chapters", placeholder: "200" }),
        SearchTextField({ id: FilterID.StartYear, title: "From Year", placeholder: "2015" }),
        SearchTextField({ id: FilterID.EndYear, title: "To Year", placeholder: "2026" }),
      ],
    });
  }
}
