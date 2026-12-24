/* SPDX-License-Identifier: GPL-3.0-or-later */

import {
  CloudflareError,
  CatalogRating,
  ContentRating,
  DefinedLanguages,
  SearchExcludableMultiPicker,
  SearchMultiPicker,
  SearchMultiPickerSheet,
  SearchPicker,
  SearchStepper,
  SearchTextField,
  SectionStyle,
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
  type SourceContext,
  type SourceInfo,
  type SourcePreferenceProvider,
} from "@mana-app/types";

import {
  fallbackUnlessCloudflare,
  FilterReader,
  PreferenceStore,
  buildPreferenceMenu,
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
import { MangaFireApi } from "./client.ts";
import {
  BASE_URL,
  CONTENT_RATINGS,
  DEMOGRAPHIC_OPTIONS,
  DISCOVER_SECTIONS,
  FilterID,
  GENRE_MODE_OPTIONS,
  GENRE_OPTIONS,
  MAX_CHAPTER_PAGES,
  PREFERENCE_DEFAULTS,
  PreferenceID,
  SECTION_ORDERS,
  SORT_OPTIONS,
  STATUS_OPTIONS,
  SortID,
  THEME_OPTIONS,
  TYPE_OPTIONS,
  type ApiList,
} from "./model.ts";
import {
  chapterIsVolume,
  hidFromId,
  hidFromUrl,
  parseChapters,
  parseContent,
  parseHighlights,
  parsePages,
  parseVolumes,
  titleUrl,
  volumeIdOf,
} from "./parsers.ts";
import { buildSettingsSections, sectionPreferenceKey } from "./settings.ts";
import type { QueryParam } from "./vrf.ts";

const info: SourceInfo = {
  id: "mangafire",
  name: "MangaFire",
  version: "1.2.8",
  description: "Manga, manhwa and manhua from mangafire.to.",
  website: BASE_URL,
  rating: CatalogRating.MIXED,
  supportedLanguages: [
    DefinedLanguages.ENGLISH,
    DefinedLanguages.SPANISH,
    DefinedLanguages.FRENCH,
    DefinedLanguages.JAPANESE,
    DefinedLanguages.PORTUGUESE,
  ],
  thumbnail: "MangaFire.png",
  developers: [{ name: "PoppingMango", github: "https://github.com/PoppingMangoSources" }],
};

const config: SourceConfig = {
  disableUpdateChecks: false,
  cloudflareResolutionURL: BASE_URL,
  owningLinks: ["mangafire.to"],
};

/** The site grades a title on the same four-step scale the host asks in. */
const RATING_CODES: Record<string, string> = {
  [ContentRating.SAFE]: "safe",
  [ContentRating.SUGGESTIVE]: "suggestive",
  [ContentRating.MATURE]: "erotica",
  [ContentRating.EXPLICIT]: "pornographic",
};

/**
 * One language is already indexed. Two are each indexed from zero, so a merged list has to be
 * indexed again, otherwise both claim index 0 and the app resumes in whichever it meets first.
 */
function mergeLanguages(lists: readonly Chapter[][]): Chapter[] {
  if (lists.length === 1) return lists[0] ?? [];
  return lists
    .flat()
    .sort((left, right) => left.number - right.number)
    .map((chapter, index) => ({ ...chapter, index }))
    .reverse();
}

class MangaFireSource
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
  /** The image CDN refuses a request that does not carry a referer from the site itself. */
  private readonly images = imageClient({
    referer: `${BASE_URL}/`,
    accept: IMAGE_ACCEPT,
  });

  private readonly api = new MangaFireApi();
  private readonly preferences = new PreferenceStore(
    info.id,
    PREFERENCE_DEFAULTS as Record<string, PreferenceValue>,
  );

  async getSortOptions(): Promise<SortOption[]> {
    return SORT_OPTIONS;
  }

  async getSearchForm(): Promise<SearchForm> {
    return buildSearchForm({
      header: "Filters",
      footer: "Anything left empty falls back to the site's own defaults.",
      fields: [
        SearchMultiPicker({ id: FilterID.Types, title: "Type", options: TYPE_OPTIONS }),
        SearchMultiPicker({ id: FilterID.Statuses, title: "Status", options: STATUS_OPTIONS }),
        SearchMultiPicker({
          id: FilterID.Demographics,
          title: "Demographic",
          options: DEMOGRAPHIC_OPTIONS,
        }),
        // Nearly forty themes is past what a reader wants to scroll inline.
        SearchMultiPickerSheet({ id: FilterID.Themes, title: "Themes", options: THEME_OPTIONS }),
        SearchPicker({
          id: FilterID.GenreMode,
          title: "Genre & Theme Match",
          options: GENRE_MODE_OPTIONS,
        }),
        SearchTextField({ id: FilterID.Author, title: "Author or Artist", placeholder: "Name" }),
        SearchTextField({ id: FilterID.YearFrom, title: "Year From", placeholder: "1990" }),
        SearchTextField({ id: FilterID.YearTo, title: "Year To", placeholder: "2026" }),
        SearchStepper({
          id: FilterID.MinChapters,
          title: "Minimum Chapters",
          lowerBound: 0,
          upperBound: 500,
          step: 10,
        }),
      ],
      // A tags section is always inline chips, which is what the site's fifty-odd genres are.
      tags: SearchExcludableMultiPicker({
        id: FilterID.Genres,
        title: "Genres",
        options: GENRE_OPTIONS,
      }),
      tagsHeader: "Genres",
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

  async resolvePageSection(link: PageLink, sectionID: string): Promise<ResolvedPageSection> {
    if (!sectionById(DISCOVER_SECTIONS, sectionID)) return { items: [] };
    const { results } = await this.loadSection(sectionID, 1, link.context);
    return { items: results };
  }

  /** Every row is one request, so opening the home page costs one per row and no more. */
  private async loadSection(
    sectionID: string,
    page: number,
    context?: SourceContext,
  ): Promise<PagedSearchResult> {
    const style = sectionById(DISCOVER_SECTIONS, sectionID)?.style ?? SectionStyle.Grid;

    const response = await this.api.fetchTitles({
      page,
      order: SECTION_ORDERS[sectionID],
      params: await this.ratingParams(context),
    });

    return {
      results: parseHighlights(response.data, style),
      isLastPage: response.meta?.has_more !== true,
    };
  }

  /**
   * Which grades to ask the site for, pushed into the request rather than applied to what
   * came back.
   *
   * The API grades every title itself, so asking for only the wanted grades gives full
   * pages. Filtering the rows here instead would leave each one short and ragged, and a
   * listing carries no genres to grade it by in the first place.
   *
   * Two things narrow the set and both have to hold: the reader's own choice in Settings,
   * and the host's policy for this request. Whichever is stricter wins, which is what
   * taking the overlap does.
   */
  private async ratingParams(context: SourceContext | undefined): Promise<QueryParam[]> {
    const chosen = await this.preferences.strings(PreferenceID.ContentRatings);

    const allowed = context?.allowedContentRatings ?? [];
    const permitted = allowed
      .map((rating) => RATING_CODES[rating])
      .filter((code): code is string => code !== undefined);

    const codes = CONTENT_RATINGS.filter(
      (code) =>
        (chosen.length === 0 || chosen.includes(code)) &&
        (permitted.length === 0 || permitted.includes(code)),
    );

    // Every grade wanted is the same as stating no policy, and a shorter URL to sign.
    if (codes.length === CONTENT_RATINGS.length) return [];
    return codes.map((code) => ["content_ratings[]", code] as QueryParam);
  }

  async search(request: SearchRequest): Promise<PagedSearchResult> {
    if (request.listId && sectionById(DISCOVER_SECTIONS, request.listId)) {
      return this.loadSection(request.listId, pageOf(request), request.context);
    }

    const query = request.query?.trim() ?? "";

    // A pasted title link is the title itself rather than words to search for.
    const linked = hidFromUrl(query);
    if (linked) {
      const details = await this.api
        .fetchDetails(linked)
        .catch((error: unknown) => fallbackUnlessCloudflare(error, undefined));
      const title = details?.data;
      return {
        results: title ? parseHighlights([title], SectionStyle.Grid) : [],
        isLastPage: true,
      };
    }

    const filters = new FilterReader(request);
    const params: QueryParam[] = [...(await this.ratingParams(request.context))];

    const genres = filters.excludable(FilterID.Genres);
    for (const genre of genres.included) params.push(["genres_in[]", genre]);
    for (const genre of genres.excluded) params.push(["genres_ex[]", genre]);
    for (const theme of filters.options(FilterID.Themes)) params.push(["theme_ids[]", theme]);
    for (const type of filters.options(FilterID.Types)) params.push(["types[]", type]);
    for (const status of filters.options(FilterID.Statuses)) params.push(["statuses[]", status]);
    for (const group of filters.options(FilterID.Demographics)) {
      params.push(["demographics[]", group]);
    }

    // The site matches genres and themes on one mode, so the single control sets both.
    if (filters.has(FilterID.GenreMode)) {
      const mode = filters.option(FilterID.GenreMode, "and");
      params.push(["genres_mode", mode], ["theme_mode", mode]);
    }

    for (const [id, key] of [
      [FilterID.YearFrom, "year_from"],
      [FilterID.YearTo, "year_to"],
    ] as const) {
      const year = Number.parseInt(filters.text(id) ?? "", 10);
      if (Number.isFinite(year) && year > 0) params.push([key, String(year)]);
    }

    const minChapters = filters.number(FilterID.MinChapters);
    if (Number.isFinite(minChapters) && minChapters > 0) {
      params.push(["min_chap", String(Math.floor(minChapters))]);
    }

    const author = (filters.text(FilterID.Author) ?? "").trim();
    if (author) {
      const creator = await this.creatorParam(author);
      // A name the site does not know matches nothing, which is the honest answer — not
      // the whole catalogue with the filter quietly dropped.
      if (!creator) return { results: [], isLastPage: true };
      params.push(creator);
    }

    const page = pageOf(request);
    const response = await this.api.fetchTitles({
      page,
      keyword: query || undefined,
      order: resolveSortId(SORT_OPTIONS, request, SortID.Relevance),
      params,
    });

    return {
      results: parseHighlights(response.data, SectionStyle.Grid),
      isLastPage: response.meta?.has_more !== true,
    };
  }

  /**
   * The site addresses a creator by id, so a typed name is looked up before it is used.
   * An author and an artist are separate ids, and one sent as the other filters nothing.
   */
  private async creatorParam(name: string): Promise<QueryParam | undefined> {
    const response = await this.api
      .fetchTags(name)
      .catch((error: unknown) => fallbackUnlessCloudflare(error, undefined));
    const tags = (response?.data ?? []).filter(
      (tag) => tag.type === "author" || tag.type === "artist",
    );

    const exact = tags.find((tag) => (tag.name ?? "").toLowerCase() === name.toLowerCase());
    const tag = exact ?? tags[0];
    if (tag?.id == null) return undefined;
    return [tag.type === "artist" ? "artists[]" : "authors[]", String(tag.id)];
  }

  async getContent(contentId: string): Promise<Content> {
    const response = await this.api.fetchDetails(hidFromId(contentId));
    const details = response.data;
    if (!details) throw new Error(`MangaFire returned no title for ${contentId}`);
    return parseContent(details);
  }

  async getChapters(contentId: string): Promise<Chapter[]> {
    const hid = hidFromId(contentId);
    const [languages, showVolumes, merge, officialFirst] = await Promise.all([
      this.preferences.strings(PreferenceID.Languages),
      this.preferences.flag(PreferenceID.ShowVolumes),
      this.preferences.flag(PreferenceID.MergeChapters),
      this.preferences.flag(PreferenceID.OfficialFirst),
    ]);

    const wanted = languages.length > 0 ? languages : ["en"];

    if (showVolumes) {
      const volumes = mergeLanguages(
        await Promise.all(
          wanted.map(async (language) =>
            parseVolumes(
              await this.everyPage((page) => this.api.fetchVolumes(hid, language, page)),
              language,
            ),
          ),
        ),
      );
      // Not every title is published in volumes. Falling back to the chapters is what keeps
      // the ones that are not from opening to an empty list.
      if (volumes.length > 0) return volumes;
    }

    const lists = await Promise.all(
      wanted.map(async (language) =>
        parseChapters(
          await this.everyPage((page) => this.api.fetchChapters(hid, language, page)),
          language,
          { merge, officialFirst },
        ),
      ),
    );
    return mergeLanguages(lists);
  }

  /** Every page of a list, the first of which reports how many there are. */
  private async everyPage<T>(load: (page: number) => Promise<ApiList<T>>): Promise<T[]> {
    const first = await load(1);
    const lastPage = Math.min(first.meta?.last_page ?? 1, MAX_CHAPTER_PAGES);
    // Asked for together: one after another, a long series is a dozen round trips deep.
    const rest = await Promise.all(
      Array.from({ length: Math.max(lastPage - 1, 0) }, (_, offset) => load(offset + 2)),
    );
    return [first, ...rest].flatMap((page) => page.data ?? []);
  }

  async getChapterData(_contentId: string, chapterId: string): Promise<ChapterData> {
    // A volume and a chapter are read from endpoints of their own, and which one this is
    // was decided when the list was built.
    const volume = chapterIsVolume(chapterId);
    const response = volume
      ? await this.api.fetchVolumePages(volumeIdOf(chapterId))
      : await this.api.fetchPages(chapterId);
    const pages = parsePages(response);

    if (pages.length === 0) {
      throw new Error(
        `MangaFire returned no pages for this ${volume ? "volume" : "chapter"}. It may have been taken down, or be readable only on the website.`,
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

  async handleURL(url: string): Promise<DeepLinkContext | null> {
    const hid = hidFromUrl(url);
    if (!hid) return null;

    try {
      const content = await this.getContent(hid);
      return {
        content: {
          id: hid,
          title: content.title,
          cover: content.cover,
          ...(content.contentRating === undefined ? {} : { contentRating: content.contentRating }),
          webUrl: titleUrl(hid),
        },
      };
    } catch (error) {
      if (error instanceof CloudflareError) throw error;
      return null;
    }
  }
}

export class Target extends MangaFireSource {}
