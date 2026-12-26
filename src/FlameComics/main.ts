/* SPDX-License-Identifier: GPL-3.0-or-later */

import {
  CloudflareError,
  CatalogRating,
  DefinedLanguages,
  additionalInfo,
  SearchExcludableMultiPicker,
  SearchExcludableMultiPickerSheet,
  SearchGroup,
  SearchMultiPicker,
  SearchMultiPickerSheet,
  SearchPicker,
  SearchToggle,
  type Chapter,
  type ChapterData,
  type Content,
  type ChapterSource,
  type DeepLinkContext,
  type Form,
  type Highlight,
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
  LABEL_NOVELS,
  buildPreferenceMenu,
  labelNovels,
  novelTitle,
  buildSearchForm,
  pageOf,
  resolveSortId,
  sectionById,
  toPageSections,
  type PreferenceValue,
  isMigration,
  chapterDocument,
  htmlChapter,
} from "../common/index.ts";
import { FlameComicsApi } from "./client.ts";
import {
  BASE_URL,
  DISCOVER_SECTIONS,
  FilterID,
  PAGE_SIZE,
  PREFERENCE_DEFAULTS,
  PreferenceID,
  SORT_OPTIONS,
  SectionID,
  SortID,
  type HomepageResponse,
  type SearchCriteria,
  type SeriesListItem,
} from "./model.ts";
import {
  buildPageUrl,
  chapterHtml,
  formatChapterNumber,
  idOf,
  isNovel,
  lockedChapters,
  parseChapters,
  parseContent,
  parseCarouselHighlight,
  parseFilterOptions,
  parseHighlight,
  parseSimilar,
  titleUrl,
} from "./parsers.ts";
import { filterSeries, sortSeries } from "./search.ts";
import { buildSettingsSections, sectionPreferenceKey } from "./settings.ts";

const info: SourceInfo = {
  id: "flamecomics",
  name: "FlameComics",
  version: "1.2.6",
  description: "Comics and novels from flamecomics.xyz.",
  website: BASE_URL,
  rating: CatalogRating.SAFE,
  supportedLanguages: [DefinedLanguages.ENGLISH],
  thumbnail: "FlameComics.png",
  developers: [{ name: "PoppingMango", github: "https://github.com/PoppingMangoSources" }],
};

const config: SourceConfig = {
  disableUpdateChecks: false,
  cloudflareResolutionURL: BASE_URL,
  owningLinks: ["flamecomics.xyz"],
};

/** Which part of the front page each row is. */
const HOME_ROWS: Record<
  string,
  "popularEntries" | "staffPicks" | "novels" | "latestEntries" | "latestNovels"
> = {
  [SectionID.Popular]: "popularEntries",
  [SectionID.StaffPicks]: "staffPicks",
  [SectionID.Novels]: "novels",
  [SectionID.Latest]: "latestEntries",
  [SectionID.LatestNovels]: "latestNovels",
};

/** What the site's own page under a series asks for. */
const SIMILAR_LIMIT = 5;

class FlameComicsSource
  implements ChapterSource, SearchProvider, PageLinkResolver, SourcePreferenceProvider
{
  readonly info = info;
  readonly config = config;

  private readonly api = new FlameComicsApi();
  private readonly preferences = new PreferenceStore(
    info.id,
    PREFERENCE_DEFAULTS as Record<string, PreferenceValue>,
  );

  async getSortOptions(): Promise<SortOption[]> {
    return SORT_OPTIONS;
  }

  async getSearchForm(): Promise<SearchForm> {
    const { series } = (await this.api.fetchBrowse()).pageProps;
    const options = parseFilterOptions(series);

    return buildSearchForm({
      header: "Filters",
      footer: "Everything here is applied to the site's full catalogue, which is fetched once.",
      fields: [
        SearchMultiPicker({ id: FilterID.Types, title: "Type", options: options.types }),
        SearchMultiPicker({ id: FilterID.Status, title: "Status", options: options.status }),
        SearchPicker({ id: FilterID.Language, title: "Language", options: options.languages }),
        SearchPicker({ id: FilterID.Country, title: "Country", options: options.countries }),
        SearchMultiPickerSheet({ id: FilterID.Year, title: "Year", options: options.years }),
        SearchToggle({
          id: FilterID.MatchAllCategories,
          title: "Match All Categories",
          subtitle: "Require every selected category rather than any of them",
        }),
        SearchGroup({
          id: "credits",
          title: "Credits",
          children: [
            SearchExcludableMultiPickerSheet({
              id: FilterID.Publisher,
              title: "Publisher",
              options: options.publishers,
            }),
            SearchExcludableMultiPickerSheet({
              id: FilterID.Author,
              title: "Author",
              options: options.authors,
            }),
            SearchExcludableMultiPickerSheet({
              id: FilterID.Artist,
              title: "Artist",
              options: options.artists,
            }),
          ],
        }),
      ],
      tags: SearchExcludableMultiPicker({
        id: FilterID.Categories,
        title: "Categories",
        options: options.categories,
      }),
      tagsHeader: "Categories",
      sortHeader: "Sort",
    });
  }

  async getPreferenceMenu(): Promise<Form> {
    return buildPreferenceMenu(this.preferences, buildSettingsSections());
  }

  /**
   * The front page carries the rows, so it is read here and they are handed over filled in.
   * A challenge is met here too, where the app passes it on its own.
   */
  async getSectionsForPage(_link: PageLink): Promise<PageSection[]> {
    const [enabled, home, label] = await Promise.all([
      Promise.all(
        DISCOVER_SECTIONS.map((section) => this.preferences.flag(sectionPreferenceKey(section.id))),
      ),
      this.api.fetchHome().catch((error: unknown) => fallbackUnlessCloudflare(error, undefined)),
      this.labelsNovels(),
    ]);
    const sections = toPageSections(DISCOVER_SECTIONS.filter((_, position) => enabled[position]));
    if (!home) return sections;

    return sections.flatMap((section) => {
      const items = labelNovels(this.homeItems(home, section.id), isNovel, label);
      if (items.length > 0) return { ...section, items };
      // The site can turn this row off while it still has novels, which the app then asks for.
      return section.id === SectionID.Novels ? section : [];
    });
  }

  async resolvePageSection(_link: PageLink, sectionID: string): Promise<ResolvedPageSection> {
    if (!sectionById(DISCOVER_SECTIONS, sectionID)) return { items: [] };
    return { items: await this.sectionItems(sectionID) };
  }

  private labelsNovels(): Promise<boolean> {
    return this.preferences.flag(PreferenceID.LabelNovels);
  }

  private async sectionItems(sectionID: string): Promise<Highlight[]> {
    const [home, label] = await Promise.all([this.api.fetchHome(), this.labelsNovels()]);
    const items = this.homeItems(home, sectionID);
    if (items.length > 0 || sectionID !== SectionID.Novels) {
      return labelNovels(items, isNovel, label);
    }

    const { series } = (await this.api.fetchBrowse()).pageProps;
    const novels = series.filter((item) => isNovel(idOf(item)));
    return labelNovels(
      sortSeries(novels, SortID.Popularity).map((item) => parseHighlight(item)),
      isNovel,
      label,
    );
  }

  private homeItems({ pageProps }: HomepageResponse, sectionID: string): Highlight[] {
    if (sectionID === SectionID.Featured) {
      // A slide only carries banner artwork, so the portrait cover and the chapter line are
      // taken from the same payload's own blocks whenever the title appears in one.
      const listed = new Map<string, SeriesListItem>();
      for (const container of ["popularEntries", "staffPicks", "latestEntries"] as const) {
        for (const block of pageProps[container]?.blocks ?? []) {
          for (const entry of block.series ?? []) {
            if (!listed.has(idOf(entry))) listed.set(idOf(entry), entry);
          }
        }
      }

      return (pageProps.carousel ?? [])
        .map((slide) => {
          const entry = listed.get(idOf(slide));
          return entry ? parseHighlight(entry) : parseCarouselHighlight(slide);
        })
        .filter((item): item is Highlight => item !== undefined);
    }

    const container = HOME_ROWS[sectionID];
    if (!container) return [];
    const style = sectionById(DISCOVER_SECTIONS, sectionID)?.style;

    // A container holds one or more named blocks; the row shows all of them in order.
    const items = new Map<string, Highlight>();
    for (const block of pageProps[container]?.blocks ?? []) {
      for (const entry of block.series ?? []) {
        const id = idOf(entry);
        if (id && !items.has(id)) items.set(id, parseHighlight(entry, style));
      }
    }
    return [...items.values()];
  }

  async search(request: SearchRequest): Promise<PagedSearchResult> {
    if (request.listId && sectionById(DISCOVER_SECTIONS, request.listId)) {
      const items = await this.sectionItems(request.listId);
      return { results: items, isLastPage: true };
    }

    const [browse, label] = await Promise.all([this.api.fetchBrowse(), this.labelsNovels()]);
    const { series } = browse.pageProps;
    const criteria = this.readCriteria(request);

    const matched = sortSeries(filterSeries(series, criteria), criteria.sort);

    // The catalogue arrives whole, so paging is done here rather than by the server.
    const page = pageOf(request);
    const start = (page - 1) * PAGE_SIZE;
    const window = matched.slice(start, start + PAGE_SIZE);

    return {
      // The type tells a novel from the comic of the same name.
      results: labelNovels(
        window.map((item: SeriesListItem) => parseHighlight(item)),
        isNovel,
        label,
      ),
      isLastPage: start + window.length >= matched.length,
    };
  }

  private readCriteria(request: SearchRequest): SearchCriteria {
    const filters = new FilterReader(request);
    const categories = filters.excludable(FilterID.Categories);
    const publishers = filters.excludable(FilterID.Publisher);
    const authors = filters.excludable(FilterID.Author);
    const artists = filters.excludable(FilterID.Artist);

    return {
      query: request.query?.trim() ?? "",
      includedCategories: categories.included,
      excludedCategories: categories.excluded,
      matchAllCategories: filters.toggle(FilterID.MatchAllCategories),
      types: filters.options(FilterID.Types),
      status: filters.options(FilterID.Status),
      includedPublishers: publishers.included,
      excludedPublishers: publishers.excluded,
      includedAuthors: authors.included,
      excludedAuthors: authors.excluded,
      includedArtists: artists.included,
      excludedArtists: artists.excluded,
      years: filters.options(FilterID.Year),
      language: filters.option(FilterID.Language),
      country: filters.option(FilterID.Country),
      sort: resolveSortId(SORT_OPTIONS, request, SortID.Latest),
    };
  }

  async getContent(contentId: string, context?: SourceContext): Promise<Content> {
    const [{ pageProps }, label] = await Promise.all([
      this.api.fetchTitle(contentId),
      this.labelsNovels(),
    ]);
    const detail = pageProps.novels ?? pageProps.series;
    if (!detail) throw new Error("Flame Comics has no such title");
    const parsed = parseContent(contentId, detail);
    const content = { ...parsed, title: novelTitle(parsed.title, isNovel(contentId), label) };

    // A migration walks a whole library through here and wants only enough to match a
    // title, so the extra request below is bought once per title and thrown away.
    if (isMigration(context)) return content;

    // The recommendations are worth a row but never worth the title page: a route that
    // stops answering leaves the reader with everything else.
    const similar = await this.api
      .fetchSimilar(contentId, SIMILAR_LIMIT)
      .catch((error: unknown) => fallbackUnlessCloudflare(error, [] as SeriesListItem[]));

    const items = labelNovels(
      parseSimilar(similar.filter((item) => idOf(item) !== contentId)),
      isNovel,
      label,
    );
    if (items.length === 0) return content;

    return {
      ...content,
      additionalInfo: [
        ...(content.additionalInfo ?? []),
        additionalInfo.highlights.section({
          id: "similar",
          title: "Similar Titles",
          hasMore: false,
          items,
        }),
      ],
    };
  }

  async getChapters(contentId: string): Promise<Chapter[]> {
    // One payload carries the title and its chapters.
    const [{ pageProps }, hideLocked] = await Promise.all([
      this.api.fetchTitle(contentId),
      this.preferences.flag(PreferenceID.HideLocked),
    ]);
    const chapters = pageProps.chapters ?? [];
    const locked = lockedChapters(pageProps.novels ?? pageProps.series ?? {}, chapters);
    const shown = hideLocked ? chapters.filter((entry) => !locked.has(entry.token)) : chapters;
    return parseChapters(contentId, shown, locked);
  }

  async getChapterData(contentId: string, chapterId: string): Promise<ChapterData> {
    const token = chapterId.split(":")[1];
    if (!token) throw new Error(`Unrecognised chapter id: ${chapterId}`);

    const { response, chapter } = await this.api.fetchChapter(contentId, token);
    if (isNovel(contentId)) {
      const html = chapterHtml(chapter.content ?? "");
      if (!html) {
        throw new Error("This chapter has no text yet. An early-access one opens on the website.");
      }
      const name = chapter.chapter_title ? `: ${chapter.chapter_title}` : "";
      const title = `Chapter ${formatChapterNumber(chapter.chapter)}${name}`;
      return htmlChapter(response, chapterDocument(title, html));
    }

    // `images` is keyed by page index as a string, so it is sorted numerically.
    const pages = Object.entries(chapter.images ?? {})
      .sort(([left], [right]) => Number(left) - Number(right))
      .map(([, image]) => ({ url: buildPageUrl(contentId, chapter.token, image.name) }));

    if (pages.length === 0) throw new Error(`Flame Comics returned no pages for ${chapterId}`);
    return { pages };
  }

  async handleURL(url: string): Promise<DeepLinkContext | null> {
    const [, kind, number] = /\/(series|novel)\/(\d+)/i.exec(url) ?? [];
    if (!kind || !number) return null;
    const id = kind.toLowerCase() === "novel" ? `novel/${number}` : number;

    try {
      const content = await this.getContent(id);
      return {
        content: {
          id,
          title: content.title,
          cover: content.cover,
          ...(content.contentRating === undefined ? {} : { contentRating: content.contentRating }),
          webUrl: titleUrl(id),
        },
      };
    } catch (error) {
      if (error instanceof CloudflareError) throw error;
      return null;
    }
  }
}

export class Target extends FlameComicsSource {}
