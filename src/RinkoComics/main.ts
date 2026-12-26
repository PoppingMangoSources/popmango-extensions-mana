/* SPDX-License-Identifier: GPL-3.0-or-later */

import {
  CloudflareError,
  CatalogRating,
  DefinedLanguages,
  SearchMultiPickerSheet,
  SearchPicker,
  type Chapter,
  type ChapterData,
  type ChapterSource,
  type Content,
  type DeepLinkContext,
  type Form,
  type CoverRequestHandler,
  type HttpClient,
  type ImageRequest,
  type PageRequestHandler,
  type Option,
  type PageLink,
  type PageLinkResolver,
  type PageSection,
  type PagedSearchResult,
  type ResolvedPageSection,
  type SearchForm,
  type SearchProvider,
  type SearchRequest,
  type SortOption,
  type SourceConfig,
  type SourceInfo,
  type SourcePreferenceProvider,
} from "@mana-app/types";

import {
  chapterDocument,
  fallbackUnlessCloudflare,
  FilterReader,
  htmlChapter,
  PreferenceStore,
  TimedCache,
  buildPreferenceMenu,
  labelNovels,
  novelTitle,
  buildSearchForm,
  pageOf,
  resolveSortId,
  sectionById,
  toPageSections,
  type PreferenceValue,
  IMAGE_ACCEPT,
  imageClient,
  createClearanceProbe,
} from "../common/index.ts";
import type { Card, Listing } from "../common/series.ts";
import { RinkoComicsApi, type BrowseQuery } from "./client.ts";
import {
  BASE_URL,
  DISCOVER_SECTIONS,
  FilterID,
  GENRE_LIFETIME_MS,
  CHAPTERS_PER_PAGE,
  MAX_CHAPTER_PAGES,
  PREFERENCE_DEFAULTS,
  PreferenceID,
  HOME_CACHE_MS,
  SORT_OPTIONS,
  SectionID,
  SortID,
  TYPE_OPTIONS,
  TypeID,
  type ChapterRow,
} from "./model.ts";
import {
  chapterIsLocked,
  chapterPath,
  contentUrl,
  kindOf,
  parseBrowse,
  parseChapterRows,
  parseContent,
  parseGenres,
  parseHome,
  parseLoadMore,
  parseNonce,
  parseNovelHome,
  parsePages,
  parseProse,
  pathOf,
  toChapters,
  toHighlight,
} from "./parsers.ts";
import { buildSettingsSections, sectionPreferenceKey } from "./settings.ts";

const info: SourceInfo = {
  id: "rinkocomics",
  name: "RinkoComics",
  version: "1.2.8",
  description: "Comics and novels from rinkocomics.com.",
  website: BASE_URL,
  rating: CatalogRating.SAFE,
  supportedLanguages: [DefinedLanguages.ENGLISH],
  thumbnail: "RinkoComics.png",
  developers: [{ name: "PoppingMango", github: "https://github.com/PoppingMangoSources" }],
};

const config: SourceConfig = {
  disableUpdateChecks: false,
  cloudflareResolutionURL: BASE_URL,
  owningLinks: ["rinkocomics.com"],
};

class RinkoComicsSource
  implements
    ChapterSource,
    SearchProvider,
    PageLinkResolver,
    SourcePreferenceProvider,
    CoverRequestHandler,
    PageRequestHandler
{
  readonly info = info;
  readonly config = config;
  // Asked before the home page hands over its rows, where the app passes a challenge itself.
  private readonly ensureClearance = createClearanceProbe(`${BASE_URL}/`);
  /** The theme serves its artwork from the site itself, behind a referer check. */
  private readonly images = imageClient({
    referer: `${BASE_URL}/`,
    accept: IMAGE_ACCEPT,
  });

  private readonly api = new RinkoComicsApi();
  private readonly preferences = new PreferenceStore(
    info.id,
    PREFERENCE_DEFAULTS as Record<string, PreferenceValue>,
  );

  // The genre list is the same for every reader and changes only when the site adds one,
  // so it is kept on disk rather than read each time the filter form opens.
  private readonly genreCache = new TimedCache<Option[]>("rinkocomics.genres", GENRE_LIFETIME_MS);

  // The front page, held just long enough for every row on it to be drawn from one read.
  private home: { at: number; sections: Record<string, Card[]> } | undefined;
  private homeRequest: Promise<Record<string, Card[]>> | undefined;
  private novelHome: { at: number; cards: Card[] } | undefined;
  private novelHomeRequest: Promise<Card[]> | undefined;

  /** Where each listing a search walks was found to end. */
  private readonly lastPages = new Map<string, number>();

  async getSortOptions(): Promise<SortOption[]> {
    return SORT_OPTIONS;
  }

  /**
   * The site's own genre list, off the browse page. A failed read is not stored, so the
   * next open asks again rather than remembering the failure.
   */
  private genres(): Promise<Option[]> {
    return this.genreCache
      .get(async () => {
        const genres = parseGenres(await this.api.fetchGenrePage());
        // An empty list is a bad response, not a site with no genres. Throwing keeps it
        // out of the cache.
        if (genres.length === 0) throw new Error("RinkoComics listed no genres");
        return genres;
      })
      .catch((error: unknown) => fallbackUnlessCloudflare(error, []));
  }

  async getSearchForm(): Promise<SearchForm> {
    const genres = await this.genres();

    return buildSearchForm({
      header: "Filters",
      footer:
        "A search reads comics and novels together unless you pick a type. Anything left empty falls back to the site's own defaults.",
      fields: [SearchPicker({ id: FilterID.Type, title: "Type", options: TYPE_OPTIONS })],
      // The list comes off the site, so it takes a sheet rather than however many inline
      // rows the site happens to publish. A read that failed offers no field at all,
      // which is honester than an empty one.
      ...(genres.length > 0
        ? {
            tags: SearchMultiPickerSheet({
              id: FilterID.Genres,
              title: "Genres",
              options: genres,
            }),
            tagsHeader: "Genres",
          }
        : {}),
      sortHeader: "Sort",
    });
  }

  async getPreferenceMenu(): Promise<Form> {
    return buildPreferenceMenu(this.preferences, buildSettingsSections());
  }

  async getSectionsForPage(_link: PageLink): Promise<PageSection[]> {
    const [enabled] = await Promise.all([
      Promise.all(
        DISCOVER_SECTIONS.map((section) => this.preferences.flag(sectionPreferenceKey(section.id))),
      ),
      this.ensureClearance(),
    ]);

    return toPageSections(DISCOVER_SECTIONS.filter((_, position) => enabled[position]));
  }

  /**
   * The front page, read and parsed once for every row on it.
   *
   * Sharing a request that is in flight is not enough: the app resolves the rows one after
   * another, so by the time the second asks, the first has finished and the sharing window
   * has closed — three fetches and three parses of a whole rendered page, which is what
   * made the page slow to open. Holding the result for a few seconds collapses that to one
   * of each, while still being short enough that a deliberate refresh gets a fresh page.
   */
  private async homeSections(): Promise<Record<string, Card[]>> {
    const cached = this.home;
    if (cached && Date.now() - cached.at < HOME_CACHE_MS) return cached.sections;

    this.homeRequest ??= this.api
      .fetchHome()
      .then((html) => {
        const sections = parseHome(html);
        this.home = { at: Date.now(), sections };
        return sections;
      })
      .finally(() => {
        this.homeRequest = undefined;
      });

    return this.homeRequest;
  }

  /** The novels' release tab, held the same way as the front page. */
  private async novelReleases(): Promise<Card[]> {
    const cached = this.novelHome;
    if (cached && Date.now() - cached.at < HOME_CACHE_MS) return cached.cards;

    this.novelHomeRequest ??= this.api
      .fetchNovelHome()
      .then((html) => {
        const cards = parseNovelHome(html);
        this.novelHome = { at: Date.now(), cards };
        return cards;
      })
      .finally(() => {
        this.novelHomeRequest = undefined;
      });

    return this.novelHomeRequest;
  }

  async resolvePageSection(_link: PageLink, sectionID: string): Promise<ResolvedPageSection> {
    if (!sectionById(DISCOVER_SECTIONS, sectionID)) return { items: [] };

    const [cards, hideLocked, label] = await Promise.all([
      sectionID === SectionID.NovelLatest
        ? this.novelReleases()
        : this.homeSections().then((sections) => sections[sectionID] ?? []),
      this.preferences.flag(PreferenceID.HideLockedChapters),
      this.labelsNovels(),
    ]);
    return {
      items: labelNovels(
        cards.map((card) => toHighlight(card, sectionID, hideLocked)),
        isNovelId,
        label,
      ),
    };
  }

  async search(request: SearchRequest): Promise<PagedSearchResult> {
    const query = request.query?.trim() ?? "";

    // A pasted link is the title itself rather than words to search for.
    const linked = this.contentIdFromUrl(query);
    if (linked) {
      const content = await this.getContent(linked).catch((error: unknown) =>
        fallbackUnlessCloudflare(error, undefined),
      );
      return {
        results: content
          ? [
              {
                id: linked,
                title: content.title,
                cover: content.cover,
                ...(content.contentRating === undefined
                  ? {}
                  : { contentRating: content.contentRating }),
                webUrl: contentUrl(linked),
              },
            ]
          : [],
        isLastPage: true,
      };
    }

    const filters = new FilterReader(request);
    const page = pageOf(request);
    // New Novels' "view more" is the site's own "See all": its novel listing, newest first.
    const novels = request.listId === SectionID.Novels;

    const type = novels ? TypeID.Novel : filters.option(FilterID.Type);
    const asked = {
      page,
      search: query || undefined,
      sort: novels ? SortID.Added : resolveSortId(SORT_OPTIONS, request, SortID.Newest),
      genres: filters.options(FilterID.Genres),
    };

    // The site lists comics and novels apart, so a search for either is two listings.
    const kinds = Object.values(TypeID).filter((kind) => !type || kind === type);
    const [listings, label] = await Promise.all([
      Promise.all(kinds.map((kind) => this.listing({ ...asked, kind }))),
      this.labelsNovels(),
    ]);
    return {
      results: labelNovels(
        listings.flatMap(({ cards }) => cards.map((card) => toHighlight(card))),
        isNovelId,
        label,
      ),
      isLastPage: listings.every(({ isLastPage }) => isLastPage),
    };
  }

  /**
   * A page of one of the two listings, or nothing past its end: the site answers a page that
   * is not there with an error.
   */
  private async listing(query: BrowseQuery): Promise<Listing> {
    const list = this.api.browseUrl({ ...query, page: 1 });
    if (query.page > (this.lastPages.get(list) ?? Infinity)) return { cards: [], isLastPage: true };
    const listing = parseBrowse(await this.api.fetchBrowse(query));
    if (listing.isLastPage) this.lastPages.set(list, query.page);
    return listing;
  }

  async getContent(contentId: string): Promise<Content> {
    const [html, label] = await Promise.all([this.api.fetchPage(contentId), this.labelsNovels()]);
    const content = parseContent(html, contentId);
    return { ...content, title: novelTitle(content.title, isNovelId(contentId), label) };
  }

  private labelsNovels(): Promise<boolean> {
    return this.preferences.flag(PreferenceID.LabelNovels);
  }

  async getChapters(contentId: string): Promise<Chapter[]> {
    const [html, hideLocked] = await Promise.all([
      this.api.fetchPage(contentId),
      this.preferences.flag(PreferenceID.HideLockedChapters),
    ]);

    const rows = [...parseChapterRows(html), ...(await this.remainingChapters(html))];
    return toChapters(rows, hideLocked);
  }

  /**
   * The rest of the list, behind the theme's own load-more action.
   *
   * Each batch has to be asked for before the next offset is known, so these are sequential
   * by necessity rather than by choice — hence the page cap. Asking for several at once
   * would guess at offsets that may not exist, and this origin answers Cloudflare with a
   * timeout under load often enough that spending requests on a guess is the wrong trade.
   * What was actually costing time here was reading the same page three times over, which
   * the client now holds instead.
   */
  private async remainingChapters(html: string): Promise<ChapterRow[]> {
    const { comicId, offset } = parseLoadMore(html);
    const nonce = parseNonce(html);
    if (!comicId || !nonce) return [];

    const rows: ChapterRow[] = [];
    const inline = parseChapterRows(html).length;

    // The button states where the inline rows end, but it has been seen saying nothing, or
    // saying more than the page actually holds. Either would start the walk past chapters
    // that were never read, so it is only trusted as far as the page bears out.
    const stated = offset ?? 0;
    let next = stated > 0 && stated <= inline ? stated : inline;

    for (let page = 0; page < MAX_CHAPTER_PAGES; page++) {
      const fragment = await this.api
        .fetchChapterBatch(comicId, nonce, next)
        .catch((error: unknown) => fallbackUnlessCloudflare(error, undefined));
      if (!fragment) break;

      const batch = parseChapterRows(fragment);
      if (batch.length === 0) break;

      rows.push(...batch);
      // The offset steps by the run the endpoint hands over, not by how many rows came
      // back: a batch that parsed short would otherwise walk back over itself, and one
      // that parsed long would step over chapters that were never asked for.
      next += CHAPTERS_PER_PAGE;
    }

    return rows;
  }

  async getChapterData(_contentId: string, chapterId: string): Promise<ChapterData> {
    if (chapterIsLocked(chapterId)) {
      throw new Error(
        "This chapter is locked. It has to be unlocked on the website before it can be read.",
      );
    }

    const path = chapterPath(chapterId);
    if (kindOf(path) === TypeID.Novel) {
      // The episode's page is the response the book reader gets, with only its body swapped
      // for the prose, so the app still sees the status and address it came from.
      const response = await this.api.fetchResponse(path);
      const prose = parseProse(await response.text());
      if (!prose) {
        throw new Error(
          "RinkoComics returned no text for this episode. It may be readable only on the website.",
        );
      }
      return htmlChapter(response, chapterDocument(prose.title, prose.body));
    }

    const pages = parsePages(await this.api.fetchPage(path));
    if (pages.length === 0) {
      throw new Error(
        "RinkoComics returned no pages for this chapter. It may have been taken down, or be readable only on the website.",
      );
    }

    return { pages: pages.map((url) => ({ url })) };
  }

  getCoverTransport(_request: ImageRequest): HttpClient {
    return this.images;
  }

  getPageTransport(_request: ImageRequest): HttpClient {
    return this.images;
  }

  private contentIdFromUrl(value: string): string | undefined {
    if (!/^https?:\/\/(?:www\.)?rinkocomics\.com\//i.test(value.trim())) return undefined;
    const path = pathOf(value);
    // Only a title's own page, not a chapter or a listing.
    return /^(?:comic|novel)\/[^/]+$/i.test(path) ? path : undefined;
  }

  async handleURL(url: string): Promise<DeepLinkContext | null> {
    const contentId = this.contentIdFromUrl(url);
    if (!contentId) return null;

    try {
      const content = await this.getContent(contentId);
      return {
        content: {
          id: contentId,
          title: content.title,
          cover: content.cover,
          ...(content.contentRating === undefined ? {} : { contentRating: content.contentRating }),
          webUrl: contentUrl(contentId),
        },
      };
    } catch (error) {
      if (error instanceof CloudflareError) throw error;
      return null;
    }
  }
}

const isNovelId = (id: string): boolean => kindOf(id) === TypeID.Novel;

export class Target extends RinkoComicsSource {}
