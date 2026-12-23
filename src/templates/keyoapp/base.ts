/* SPDX-License-Identifier: GPL-3.0-or-later */

import {
  SearchMenuPicker,
  SearchMultiPickerSheet,
  SearchPickerSheet,
  type ChapterData,
  type SearchForm,
  type SearchRequest,
  type SourceConfig,
  type SourceInfo,
} from "@mana-app/types";

import {
  FilterReader,
  TimedCache,
  buildSearchForm,
  resolveSortId,
  sectionById,
} from "../../common/index.ts";
import { SeriesSource, type Reader } from "../../common/series-source.ts";
import type { Listing } from "../../common/series.ts";
import {
  FilterID,
  type HomeSection,
  type KeyoappSite,
  type Search,
  type SearchOptions,
} from "./model.ts";

/** How long a site's genre list is kept. New genres are rare and the page is large. */
const OPTIONS_LIFETIME_MS = 24 * 60 * 60_000;

/** A search with nothing asked for, which a row's own listing fills in. */
const EVERYTHING: Search = {
  query: "",
  sort: "",
  type: "",
  status: "",
  mainGenre: "",
  genres: [],
};

/** What every Keyoapp site shares. Each version of the software says how its pages are read. */
export abstract class KeyoappSource extends SeriesSource<HomeSection> {
  private readonly options: TimedCache<SearchOptions>;

  constructor(
    info: SourceInfo & { website: string },
    config: SourceConfig,
    protected readonly site: KeyoappSite,
  ) {
    super(info, config, site.sections, site.adult);
    this.options = new TimedCache(`${info.id}.search-options`, OPTIONS_LIFETIME_MS);
  }

  protected abstract readOptions(): Promise<SearchOptions>;
  protected abstract list(search: Search, page: number): Promise<Listing>;
  protected abstract parseReader(html: string): Reader;

  protected onFrontPage({ from }: HomeSection): boolean {
    return !("tab" in from) && !("path" in from);
  }

  /** The choices come from the site. Without them search still takes a title and a sort. */
  async getSearchForm(): Promise<SearchForm> {
    const options = await this.options
      .get(() => this.readOptions())
      .catch((): SearchOptions => ({ types: [], statuses: [], mainGenres: [], genres: [] }));
    const { types, statuses, mainGenres, genres } = options;
    return buildSearchForm({
      fields: [
        ...(types.length > 0
          ? [SearchMenuPicker({ id: FilterID.Type, title: "Type", options: types })]
          : []),
        ...(statuses.length > 0
          ? [SearchMenuPicker({ id: FilterID.Status, title: "Status", options: statuses })]
          : []),
        ...(mainGenres.length > 0
          ? [SearchMenuPicker({ id: FilterID.MainGenre, title: "Main Genre", options: mainGenres })]
          : []),
        ...(genres.length > 0
          ? [this.genreField({ id: FilterID.Genres, title: "Genres", options: genres })]
          : []),
      ],
      includeSort: this.sorts.length > 1,
    });
  }

  protected genreField(
    field: Parameters<typeof SearchMultiPickerSheet>[0],
  ): ReturnType<typeof SearchMultiPickerSheet> | ReturnType<typeof SearchPickerSheet> {
    return SearchMultiPickerSheet(field);
  }

  protected more(listId: string, page: number): Promise<Listing> | undefined {
    const browse = sectionById(this.site.sections, listId)?.browse;
    return browse && this.list({ ...EVERYTHING, ...browse }, page);
  }

  protected find(request: SearchRequest, page: number): Promise<Listing> {
    const filters = new FilterReader(request);
    return this.list(
      {
        query: request.query ?? "",
        sort: resolveSortId(this.sorts, request),
        type: filters.option(FilterID.Type),
        status: filters.option(FilterID.Status),
        mainGenre: filters.option(FilterID.MainGenre),
        genres: filters.options(FilterID.Genres),
      },
      page,
    );
  }

  /** Whether the book reader opens this title, where a chapter could be mistaken for a comic's. */
  protected async isNovel(_id: string): Promise<boolean> {
    return false;
  }

  async getChapterData(contentId: string, chapterId: string): Promise<ChapterData> {
    const [response, isNovel] = await Promise.all([
      this.http.get(this.chapterUrl(contentId, chapterId)),
      this.isNovel(contentId),
    ]);
    return this.chapterData(response, this.parseReader(await response.text()), isNovel);
  }
}
