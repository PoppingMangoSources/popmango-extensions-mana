/* SPDX-License-Identifier: GPL-3.0-or-later */

import {
  CatalogRating,
  DefinedLanguages,
  SearchPickerSheet,
  type Option,
  type SearchForm,
  type SearchRequest,
  type SortOption,
  type SourceConfig,
} from "@mana-app/types";
import { load } from "cheerio";

import { FilterReader, buildSearchForm, resolveSortId, withQuery } from "../common/index.ts";
import type { ChapterRow, Listing } from "../common/series.ts";
import { FEATURED, latest, listed, shelf } from "../templates/readnovelfull/model.ts";
import { ReadNovelFullModernSource } from "../templates/readnovelfull/modern.ts";

const BASE_URL = "https://novelfull.net";

const LATEST = "latest-release-novel";
const HOT = "hot-novel";
const POPULAR = "most-popular";
const COMPLETED = "completed-novel";

const GENRE = "genre";

/** The lists in the site's menu, which are all the orders it has. */
const SORTS: SortOption[] = [
  { id: LATEST, title: "Latest Release", isDefault: true },
  { id: HOT, title: "Hot Novel" },
  { id: POPULAR, title: "Most Popular" },
  { id: COMPLETED, title: "Completed Novels" },
];

const GENRES: Option[] = [
  "Action",
  "Adult",
  "Adventure",
  "Comedy",
  "Drama",
  "Eastern",
  "Ecchi",
  "Fan-fiction",
  "Fantasy",
  "Game",
  "Gender Bender",
  "General",
  "Harem",
  "Hentai",
  "Historical",
  "Horror",
  "Isekai",
  "Josei",
  "LGBT+",
  "Magic",
  "Magical",
  "Magical Realism",
  "Manhua",
  "Martial",
  "Martial Arts",
  "Mature",
  "Mecha",
  "Military",
  "Mystery",
  "Other",
  "Psychological",
  "Reincarnation",
  "Romance",
  "School",
  "School Life",
  "Sci-fi",
  "Seinen",
  "Shoujo",
  "Shounen",
  "Shounen Ai",
  "Slice of Life",
  "Smut",
  "Sports",
  "Supernatural",
  "System",
  "Tragedy",
  "Urban",
  "Video games",
  "War",
  "Wuxia",
  "Xianxia",
  "Xuanhuan",
  "Yaoi",
  "Yuri",
].map((title) => ({ id: title, title }));

const info = {
  id: "novelfull",
  name: "NovelFull",
  version: "1.0.2",
  description: "Web novels and light novels from novelfull.net.",
  website: BASE_URL,
  rating: CatalogRating.MIXED,
  supportedLanguages: [DefinedLanguages.ENGLISH],
  thumbnail: "NovelFull.png",
  developers: [{ name: "PoppingMango", github: "https://github.com/PoppingMangoSources" }],
};

const config: SourceConfig = {
  disableUpdateChecks: false,
  cloudflareResolutionURL: BASE_URL,
  owningLinks: ["novelfull.net"],
};

export class Target extends ReadNovelFullModernSource {
  protected readonly sorts = SORTS;

  constructor() {
    super(info, config, {
      folder: "/",
      ending: ".html",
      sections: [
        FEATURED,
        listed("hot", "Hot Novel", HOT),
        listed("popular", "Most Popular", POPULAR),
        latest("Latest Release Novels", LATEST, LATEST),
        shelf("new", "Latest Novels"),
        shelf("completed", "Completed Novels", COMPLETED),
      ],
    });
  }

  protected async readChapters(id: string): Promise<ChapterRow[]> {
    const title = load(await this.recentPage(this.titleUrl(id)));
    const number = title("[data-novel-id]").first().attr("data-novel-id") ?? "";
    const $ = await this.fragment(`${BASE_URL}/ajax-chapter-option?novelId=${number}`);
    return this.chaptersIn($, $("option[value]"), "value");
  }

  protected find(request: SearchRequest, page: number): Promise<Listing> {
    if (request.query) {
      return this.listing(withQuery("search", { keyword: request.query }), page);
    }
    const genre = new FilterReader(request).text(GENRE);
    return this.listing(
      genre
        ? `genre/${encodeURIComponent(genre).replace(/%20/g, "+")}`
        : resolveSortId(SORTS, request),
      page,
    );
  }

  async getSearchForm(): Promise<SearchForm> {
    return buildSearchForm({
      footer: "The site searches by name or by genre, and lists a genre in an order of its own.",
      fields: [SearchPickerSheet({ id: GENRE, title: "Genre", options: GENRES })],
    });
  }
}
