/* SPDX-License-Identifier: GPL-3.0-or-later */

import {
  CatalogRating,
  CloudflareError,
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
  fallbackUnlessCloudflare,
  pageOf,
  sectionById,
  toPageSections,
} from "../common/index.ts";
import { chapterIdOf, toChapters } from "./chapters.ts";
import { YaoimeApi } from "./client.ts";
import {
  BASE_URL,
  HOME_SECTIONS,
  MAX_EXCLUDED,
  PREFERENCE_DEFAULTS,
  PreferenceID,
  RATINGS,
  SORT_OPTIONS,
  SUPPORTED_LANGUAGES,
  excludedTagsKey,
  sectionPreferenceKey,
  type Catalogue,
  type FilterLists,
  type HomeSection,
  type ReaderChapter,
} from "./model.ts";
import {
  linkFrom,
  parseChapterGroups,
  parseContent,
  parseHome,
  parseList,
  titleIdOf,
} from "./parsers.ts";
import { buildForm, readSearch } from "./search.ts";
import { buildSettingsSections } from "./settings.ts";
import { TAG_GROUPS } from "./tags.ts";

const info: SourceInfo = {
  id: "yaoime",
  name: "Yaoime",
  version: "1.0.4",
  description: "Boys' love manga, manhwa, manhua and doujinshi in many languages from yaoi.me.",
  website: BASE_URL,
  rating: CatalogRating.EXPLICIT,
  supportedLanguages: SUPPORTED_LANGUAGES,
  thumbnail: "Yaoime.png",
  developers: [{ name: "PoppingMango", github: "https://github.com/PoppingMangoSources" }],
};

const config: SourceConfig = {
  disableUpdateChecks: false,
  cloudflareResolutionURL: BASE_URL,
  owningLinks: ["yaoi.me"],
};

const NO_LISTS: FilterLists = { genres: [], tags: [] };
const NOTHING: PagedSearchResult = { results: [], isLastPage: true };

class YaoimeSource
  implements ChapterSource, SearchProvider, PageLinkResolver, SourcePreferenceProvider
{
  readonly info = info;
  readonly config = config;

  private readonly preferences = new PreferenceStore(info.id, PREFERENCE_DEFAULTS);
  private readonly api = new YaoimeApi();

  /** The reader's settings, narrowed to the ratings the app itself allows. */
  private async catalogue(context?: SourceContext): Promise<Catalogue> {
    const [languages, ratings, types, titleLanguage, officialOnly, ...excluded] = await Promise.all(
      [
        this.preferences.strings(PreferenceID.Languages),
        this.preferences.strings(PreferenceID.Ratings),
        this.preferences.strings(PreferenceID.Types),
        this.preferences.text(PreferenceID.TitleLanguage, "site"),
        this.preferences.flag(PreferenceID.OfficialOnly),
        this.preferences.strings(PreferenceID.ExcludedGenres),
        ...TAG_GROUPS.map(({ id }) => this.preferences.strings(excludedTagsKey(id))),
      ],
    );
    const allowed = context?.allowedContentRatings;
    return {
      languages,
      ratings: RATINGS.filter(
        ([id, rating]) => ratings.includes(id) && (!allowed || allowed.includes(rating)),
      ).map(([id]) => id),
      types,
      titleLanguage,
      officialOnly,
      excluded: excluded.flat().slice(0, MAX_EXCLUDED),
    };
  }

  async getSortOptions(): Promise<SortOption[]> {
    return SORT_OPTIONS;
  }

  async getSearchForm(): Promise<SearchForm> {
    const lists = await this.api
      .filterLists(await this.catalogue())
      .catch((error: unknown) => fallbackUnlessCloudflare(error, NO_LISTS));
    return buildForm(lists);
  }

  async getPreferenceMenu(): Promise<Form> {
    // The settings screen can't show a challenge; the home page meets it instead.
    const lists = await this.api.filterLists(await this.catalogue()).catch(() => NO_LISTS);
    return buildPreferenceMenu(this.preferences, buildSettingsSections(lists));
  }

  /** The rows the reader has on. With every rating hidden the site would show them all. */
  private async homeSections(catalogue: Catalogue): Promise<HomeSection[]> {
    if (catalogue.ratings.length === 0) return [];
    const enabled = await Promise.all(
      HOME_SECTIONS.map(({ id }) => this.preferences.flag(sectionPreferenceKey(id))),
    );
    return HOME_SECTIONS.filter((_, index) => enabled[index]);
  }

  private async homeRows(
    catalogue: Catalogue,
    sections: readonly HomeSection[],
  ): Promise<Map<string, Highlight[]>> {
    const shown = sections.map(({ id }) => id);
    const [html, label] = await Promise.all([this.api.home(catalogue, shown), this.labelsNovels()]);
    return parseHome(html, sections, label);
  }

  /** The site puts every row on one page, so all of them are filled from one request. */
  async getSectionsForPage(link: PageLink): Promise<PageSection[]> {
    if (link.id !== "home") return [];
    const catalogue = await this.catalogue(link.context);
    const sections = await this.homeSections(catalogue);
    if (sections.length === 0) return [];
    const rows = await this.homeRows(catalogue, sections).catch((error: unknown) =>
      fallbackUnlessCloudflare(error, new Map<string, Highlight[]>()),
    );
    const filled = sections.filter(({ id }) => rows.get(id)?.length);
    // The page did not load, so each row is left to be asked for again.
    if (filled.length === 0) return toPageSections(sections);
    return toPageSections(filled).map((section) => ({ ...section, items: rows.get(section.id)! }));
  }

  /** Reached only when the home page did not fill the rows; they share one more request. */
  async resolvePageSection(link: PageLink, sectionID: string): Promise<ResolvedPageSection> {
    const catalogue = await this.catalogue(link.context);
    const rows = await this.homeRows(catalogue, await this.homeSections(catalogue));
    return { items: rows.get(sectionID) ?? [] };
  }

  async search(request: SearchRequest): Promise<PagedSearchResult> {
    const settings = await this.catalogue(request.context);
    if (settings.ratings.length === 0) return NOTHING;
    const section = sectionById(HOME_SECTIONS, request.listId);
    if (section && section.id !== "latest") {
      const [html, label] = await Promise.all([
        this.api.shelf(settings, section.id),
        this.labelsNovels(),
      ]);
      const { results } = parseList(html, label);
      return { results, isLastPage: true };
    }

    const linked = await this.linked(request.query?.trim() ?? "", settings);
    if (linked) return { results: [linked], isLastPage: true };

    const { params, catalogue } = readSearch(request, settings);
    const allowed = request.context?.allowedContentRatings;
    const asked = RATINGS.find(([id]) => id === params["content"])?.[1];
    if (asked && allowed && !allowed.includes(asked)) return NOTHING;
    const [html, label] = await Promise.all([
      this.api.browse(catalogue, params, pageOf(request)),
      this.labelsNovels(),
    ]);
    return parseList(html, label);
  }

  private labelsNovels(): Promise<boolean> {
    return this.preferences.flag(PreferenceID.LabelNovels);
  }

  async getContent(contentId: string): Promise<Content> {
    const [html, label] = await Promise.all([
      this.catalogue().then((catalogue) => this.api.title(catalogue, contentId)),
      this.labelsNovels(),
    ]);
    return parseContent(html, label);
  }

  async getChapters(contentId: string): Promise<Chapter[]> {
    const [catalogue, deduplicate] = await Promise.all([
      this.catalogue(),
      this.preferences.flag(PreferenceID.Deduplicate),
    ]);
    const groups = parseChapterGroups(await this.api.title(catalogue, contentId));
    const first = groups[0]?.variants[0];
    // Only the reader names the sources, and the list does without when it won't open.
    const { sources } =
      first && !deduplicate
        ? await this.api
            .reader(chapterIdOf(first))
            .catch((error: unknown) =>
              fallbackUnlessCloudflare<Pick<ReaderChapter, "sources">>(error, {}),
            )
        : {};
    return toChapters(groups, catalogue.languages, sources ?? {}, deduplicate);
  }

  async getChapterData(_contentId: string, chapterId: string): Promise<ChapterData> {
    return { pages: (await this.api.pages(chapterId)).map((url) => ({ url })) };
  }

  getCoverTransport(_request: ImageRequest): HttpClient {
    return this.api.images;
  }

  getPageTransport(_request: ImageRequest): HttpClient {
    return this.api.images;
  }

  /** A link's id can be that of any source of a title, so the page is asked for the title's own. */
  private async linked(url: string, catalogue: Catalogue): Promise<Highlight | undefined> {
    const link = linkFrom(url);
    if (!url.startsWith("http") || !(link.title || link.chapter)) return undefined;
    const id = link.title ?? String((await this.api.reader(link.chapter!)).titleId ?? "");
    if (!id) return undefined;
    const [html, label] = await Promise.all([this.api.title(catalogue, id), this.labelsNovels()]);
    const { title, cover, contentRating } = parseContent(html, label);
    return {
      id: titleIdOf(html),
      title,
      cover,
      ...(contentRating === undefined ? {} : { contentRating }),
    };
  }

  async handleURL(url: string): Promise<DeepLinkContext | null> {
    try {
      const content = await this.linked(url, await this.catalogue());
      return content ? { content } : null;
    } catch (error) {
      if (error instanceof CloudflareError) throw error;
      return null;
    }
  }
}

export class Target extends YaoimeSource {}
