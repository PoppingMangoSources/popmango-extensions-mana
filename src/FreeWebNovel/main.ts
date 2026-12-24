/* SPDX-License-Identifier: GPL-3.0-or-later */

import {
  CatalogRating,
  DefinedLanguages,
  SearchMenuPicker,
  SearchMultiPicker,
  SearchMultiPickerSheet,
  type SearchForm,
  type SearchRequest,
  type SourceConfig,
} from "@mana-app/types";
import { load } from "cheerio";

import { FilterReader, buildSearchForm, resolveSortId, withQuery } from "../common/index.ts";
import type { ChapterRow, Listing } from "../common/series.ts";
import { FEATURED, latest, listed, shelf } from "../templates/readnovelfull/model.ts";
import { ReadNovelFullModernSource } from "../templates/readnovelfull/modern.ts";
import {
  CHAPTERS,
  FilterID,
  GENRES,
  GENRE_MATCHES,
  LANGUAGES,
  RATINGS,
  SCORES,
  SORTS,
  STATUSES,
  UPDATED,
} from "./model.ts";

const BASE_URL = "https://freewebnovel.com";

/** The most chapters the site puts on a page of a title's. */
const CHAPTERS_PER_PAGE = 200;

const CHAPTER_LINKS = "div.m-newest2 > ul.ul-list5 a[href]";

const info = {
  id: "freewebnovel",
  name: "FreeWebNovel",
  version: "1.0.1",
  description: "Web novels from freewebnovel.com.",
  website: BASE_URL,
  rating: CatalogRating.MIXED,
  supportedLanguages: [DefinedLanguages.ENGLISH],
  thumbnail: "FreeWebNovel.png",
  developers: [{ name: "PoppingMango", github: "https://github.com/PoppingMangoSources" }],
};

const config: SourceConfig = {
  disableUpdateChecks: false,
  cloudflareResolutionURL: BASE_URL,
  owningLinks: ["freewebnovel.com"],
};

export class Target extends ReadNovelFullModernSource {
  protected readonly sorts = SORTS;
  /** Sixteen or so in ten seconds are met with a challenge, however they are spread. */
  protected override readonly pace = { requests: 1, interval: 1, burst: 4 };

  constructor() {
    super(info, config, {
      folder: "/novel/",
      related: "Related Novels",
      sections: [
        FEATURED,
        listed("popular", "Most Popular", "sort/most-popular"),
        shelf("new", "Latest Novels", "sort/latest-novel"),
        latest("Latest Release Novels", "sort/latest-release"),
        shelf("completed", "Completed Novels", "sort/completed-novel"),
      ],
    });
  }

  /** Where the site's own front page sends everyone. */
  protected override get homeUrl(): string {
    return `${BASE_URL}/home`;
  }

  /** Its lists have their page in the path, and its searches do not. */
  protected override pageOf(path: string, page: number): string {
    return path.startsWith("sort/") && page > 1 ? `${path}/${page}` : super.pageOf(path, page);
  }

  /** With as many chapters as it can have, so that most titles take one request. */
  protected override titlePage(id: string): string {
    return `${this.titleUrl(id)}?pageSize=${CHAPTERS_PER_PAGE}`;
  }

  protected async readChapters(id: string): Promise<ChapterRow[]> {
    const url = this.titlePage(id);
    const first = load(await this.recentPage(url));
    const pages = Number(first("#indexListPage").attr("data-total-page")) || 1;
    const others = await Promise.all(
      Array.from({ length: pages - 1 }, (_, index) => this.page(`${url}&page=${index + 2}`)),
    );
    return [first, ...others.map((html) => load(html))]
      .reverse()
      .flatMap(($) => this.chaptersIn($, $(CHAPTER_LINKS), "href"));
  }

  protected find(request: SearchRequest, page: number): Promise<Listing> {
    if (request.query) {
      return this.listing(withQuery("search", { keyword: request.query }), page);
    }
    const filters = new FilterReader(request);
    const genres = filters.options(FilterID.Genres);
    const one = (id: string) => ({ [id]: filters.text(id) });
    return this.listing(
      withQuery("search-adv?apply=1", {
        [FilterID.Genres]: genres,
        [FilterID.GenreMatch]:
          genres.length > 0 ? filters.option(FilterID.GenreMatch, "all") : undefined,
        [FilterID.Language]: filters.options(FilterID.Language),
        ...one(FilterID.Status),
        ...one(FilterID.Rating),
        ...one(FilterID.Updated),
        ...one(FilterID.Chapters),
        ...one(FilterID.Score),
        sort: resolveSortId(SORTS, request),
      }),
      page,
    );
  }

  async getSearchForm(): Promise<SearchForm> {
    return buildSearchForm({
      footer: "The site searches by name or by filters, so a name leaves these out.",
      fields: [
        SearchMultiPickerSheet({ id: FilterID.Genres, title: "Genres", options: GENRES }),
        SearchMenuPicker({ id: FilterID.GenreMatch, title: "Genre Match", options: GENRE_MATCHES }),
        SearchMenuPicker({ id: FilterID.Status, title: "Status", options: STATUSES }),
        SearchMultiPicker({ id: FilterID.Language, title: "Language", options: LANGUAGES }),
        SearchMenuPicker({ id: FilterID.Rating, title: "Content Rating", options: RATINGS }),
        SearchMenuPicker({ id: FilterID.Updated, title: "Last Updated", options: UPDATED }),
        SearchMenuPicker({ id: FilterID.Chapters, title: "Chapters", options: CHAPTERS }),
        SearchMenuPicker({ id: FilterID.Score, title: "Rating", options: SCORES }),
      ],
    });
  }
}
