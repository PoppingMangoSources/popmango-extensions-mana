/* SPDX-License-Identifier: GPL-3.0-or-later */

import {
  CatalogRating,
  CloudflareError,
  ContentRating,
  type Chapter,
  type ChapterData,
  type ChapterSource,
  type Content,
  type DeepLinkContext,
  type Form,
  type Highlight,
  type HttpClient,
  type ImageRequest,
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
  PreferenceStore,
  buildPreferenceMenu,
  createClearanceProbe,
  fallbackUnlessCloudflare,
  isMigration,
  pageOf,
  sectionById,
  toPageSections,
} from "../common/index.ts";
import { scopesFor, toChapters, type ChapterList } from "./chapters.ts";
import { OniSagaApi } from "./client.ts";
import {
  BASE_URL,
  HOME_SECTIONS,
  PAGE_SIZE,
  PREFERENCE_DEFAULTS,
  PreferenceID,
  ROW_SIZE,
  SORT_OPTIONS,
  SUPPORTED_LANGUAGES,
  TYPE_OPTIONS,
  originsOf,
  sectionPreferenceKey,
  type BrowseFilters,
  type Catalogue,
  type HomeAnswer,
  type Scope,
  type TileStyle,
  type TitleAnswer,
  type Work,
} from "./model.ts";
import { parseContent, parseShelf, slugFrom, toHighlight } from "./parsers.ts";
import { buildForm, readSearch } from "./search.ts";
import { buildSettingsSections } from "./settings.ts";

const info: SourceInfo = {
  id: "onisaga",
  name: "OniSaga",
  version: "1.0.5",
  description: "Manga, manhwa, manhua and comics in many languages from onisaga.com.",
  website: BASE_URL,
  rating: CatalogRating.MIXED,
  supportedLanguages: SUPPORTED_LANGUAGES,
  thumbnail: "OniSaga.png",
  developers: [{ name: "PoppingMango", github: "https://github.com/PoppingMangoSources" }],
};

const config: SourceConfig = {
  disableUpdateChecks: false,
  cloudflareResolutionURL: BASE_URL,
  owningLinks: ["onisaga.com"],
};

const RATINGS: [id: string, rating: ContentRating][] = [
  ["safe", ContentRating.SAFE],
  ["suggestive", ContentRating.SUGGESTIVE],
  ["mature", ContentRating.MATURE],
  ["explicit", ContentRating.EXPLICIT],
];

class OniSagaSource
  implements ChapterSource, SearchProvider, PageLinkResolver, SourcePreferenceProvider
{
  readonly info = info;
  readonly config = config;

  private readonly preferences = new PreferenceStore(info.id, PREFERENCE_DEFAULTS);
  private readonly api = new OniSagaApi(async () => (await this.rating()) === "adult");
  // Only for a home page that asks nothing itself. Asking both holds the rows back, and the
  // request for the rows meets a challenge just as well.
  private readonly ensureClearance = createClearanceProbe(`${BASE_URL}/`);

  private rating(): Promise<string> {
    return this.preferences.text(PreferenceID.Rating, "suggestive");
  }

  /** The reader's settings, narrowed to the ratings the app itself allows. */
  private async catalogue(context?: SourceContext): Promise<Catalogue> {
    const [rating, types, hiddenGenres, languages] = await Promise.all([
      this.rating(),
      this.preferences.strings(PreferenceID.Types),
      this.preferences.strings(PreferenceID.HiddenGenres),
      this.preferences.strings(PreferenceID.Languages),
    ]);
    const highest = rating === "adult" ? RATINGS.length : rating === "safe" ? 1 : 2;
    const allowed = context?.allowedContentRatings;
    const ratings = RATINGS.slice(0, highest)
      .filter(([id, value]) => id === "safe" || !allowed || allowed.includes(value))
      .map(([id]) => id);
    return { ratings, types, hiddenGenres, languages };
  }

  async getSortOptions(): Promise<SortOption[]> {
    return SORT_OPTIONS;
  }

  async getSearchForm(): Promise<SearchForm> {
    return buildForm();
  }

  async getPreferenceMenu(): Promise<Form> {
    return buildPreferenceMenu(this.preferences, buildSettingsSections());
  }

  /**
   * One answer has every row down to Newly Published, so it is read here and its rows are
   * handed over filled in. It is the same for everyone and mostly English, and its titles don't
   * name their genres, so for a reader with narrower settings a row with a listing behind it is
   * left for that listing to fill, as is one the answer has nothing for.
   */
  async getSectionsForPage(link: PageLink): Promise<PageSection[]> {
    if (link.id !== "home") return [];
    const [catalogue, enabled] = await Promise.all([
      this.catalogue(link.context),
      Promise.all(HOME_SECTIONS.map(({ id }) => this.preferences.flag(sectionPreferenceKey(id)))),
    ]);
    const kinds = TYPE_OPTIONS.map((option) => option.id);
    const sections = HOME_SECTIONS.filter(
      ({ id }, index) => enabled[index] && (!kinds.includes(id) || catalogue.types.includes(id)),
    );
    const origins = originsOf(catalogue.types);
    const narrowed =
      origins !== undefined ||
      catalogue.hiddenGenres.length > 0 ||
      !catalogue.languages.includes("en");
    const here = sections.filter(({ shelf, browse }) => shelf && !(narrowed && browse));

    if (here.length === 0) {
      await this.ensureClearance();
      return toPageSections(sections.filter(({ browse }) => browse));
    }

    const home = await this.api
      .home()
      .catch((error: unknown) => fallbackUnlessCloudflare<HomeAnswer>(error, {}));
    const rows = new Map(
      here.map((section) => [section.id, parseShelf(home, section, catalogue, origins)]),
    );
    return toPageSections(sections.filter(({ id, browse }) => browse || rows.get(id)?.length)).map(
      (section) => {
        const items = rows.get(section.id);
        return items?.length ? { ...section, items } : section;
      },
    );
  }

  /** Reached only by the rows a listing fills. */
  async resolvePageSection(link: PageLink, sectionID: string): Promise<ResolvedPageSection> {
    const section = sectionById(HOME_SECTIONS, sectionID);
    if (!section?.browse) return { items: [] };
    const catalogue = await this.catalogue(link.context);
    const row = await this.browse(catalogue, section.browse, 1, section.tile, ROW_SIZE);
    return { items: row.results };
  }

  private async browse(
    catalogue: Catalogue,
    filters: BrowseFilters,
    page: number,
    tile: TileStyle = "simple",
    limit = PAGE_SIZE,
  ): Promise<PagedSearchResult> {
    const { works, isLastPage } = await this.api.browse(catalogue, filters, page, limit);
    return {
      results: works.map((work) => toHighlight(work, tile, catalogue.languages)),
      isLastPage,
    };
  }

  async search(request: SearchRequest): Promise<PagedSearchResult> {
    const catalogue = await this.catalogue(request.context);
    const listing = sectionById(HOME_SECTIONS, request.listId)?.browse;
    if (listing) return this.browse(catalogue, listing, pageOf(request));

    const linked = await this.linked(request.query?.trim() ?? "");
    if (linked) return { results: [linked], isLastPage: true };
    return this.browse(catalogue, readSearch(request), pageOf(request));
  }

  async getContent(contentId: string, context?: SourceContext): Promise<Content> {
    const [title, related, { ratings }] = await Promise.all([
      this.api.title(contentId),
      isMigration(context)
        ? []
        : this.api
            .related(contentId)
            .catch((error: unknown) => fallbackUnlessCloudflare<Work[]>(error, [])),
      this.catalogue(context),
    ]);
    return parseContent(
      title,
      related.filter(({ contentRating }) => !contentRating || ratings.includes(contentRating)),
    );
  }

  async getChapters(contentId: string): Promise<Chapter[]> {
    const [title, languages, deduplicate] = await Promise.all([
      this.api.title(contentId),
      this.preferences.strings(PreferenceID.Languages),
      this.preferences.flag(PreferenceID.Deduplicate),
    ]);
    const lists = await Promise.all(
      scopesFor(title, languages).map((scope) => this.chapterList(title, scope)),
    );
    return toChapters(lists, title.slug, deduplicate);
  }

  private async chapterList(title: TitleAnswer, scope: Scope): Promise<ChapterList> {
    const { scope: given } = title.model;
    const list: ChapterList = { language: scope.language, units: [], groups: new Map() };
    let page =
      given?.streamId === scope.streamId && given.language === scope.language
        ? title
        : await this.api.title(title.slug, scope);
    for (;;) {
      const { options, list: chapters } = page.model;
      // A gap would look like chapters the site took down.
      if (!chapters) throw new Error("OniSaga did not return this title's chapters.");
      for (const group of options.groups) list.groups.set(group.id, group.name);
      list.units.push(...chapters.rows.items);
      const cursor = chapters.rows.nextCursor;
      if (!cursor || chapters.rows.items.length === 0) return list;
      page = await this.api.title(title.slug, scope, cursor);
    }
  }

  async getChapterData(_contentId: string, chapterId: string): Promise<ChapterData> {
    const pages = await this.api.pages(chapterId);
    if (pages.length === 0) throw new Error("OniSaga returned no pages for this chapter.");
    return { pages: pages.map(({ url }) => ({ url })) };
  }

  /** The covers of adult titles are on the main host, behind the cookie of its 18+ prompt. */
  getCoverTransport(_request: ImageRequest): HttpClient {
    return this.api.images;
  }

  /** Pages are signed links that run out while a chapter is open. */
  getPageTransport(_request: ImageRequest): HttpClient {
    return this.api.images;
  }

  private async linked(url: string): Promise<Highlight | undefined> {
    const id = slugFrom(url);
    if (!id) return undefined;
    const { title, cover, contentRating } = parseContent(await this.api.title(id), []);
    return { id, title, cover, ...(contentRating === undefined ? {} : { contentRating }) };
  }

  async handleURL(url: string): Promise<DeepLinkContext | null> {
    try {
      const content = await this.linked(url);
      return content ? { content } : null;
    } catch (error) {
      if (error instanceof CloudflareError) throw error;
      return null;
    }
  }
}

export class Target extends OniSagaSource {}
