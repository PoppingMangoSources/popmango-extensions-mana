/* SPDX-License-Identifier: GPL-3.0-or-later */

import {
  CatalogRating,
  CloudflareError,
  DefinedLanguages,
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
  type PageRequestHandler,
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
  FilterReader,
  PreferenceStore,
  buildPreferenceMenu,
  createClearanceProbe,
  pageOf,
  sectionById,
  toPageSections,
} from "../common/index.ts";
import { groupList, othersOf, toChapters } from "./chapters.ts";
import { ComixApi } from "./client.ts";
import { ChapterHistory } from "./history.ts";
import { pageClient } from "./images.ts";
import {
  BASE_URL,
  DOMAINS,
  FilterID,
  HOME_SECTIONS,
  PAGE_SIZE,
  PREFERENCE_DEFAULTS,
  PreferenceID,
  RANKING_SIZE,
  RATINGS,
  ROW_SIZE,
  SORT_OPTIONS,
  sectionPreferenceKey,
  type Catalogue,
  type HomeSection,
} from "./model.ts";
import { hidFromUrl, parseContent, parsePages, parseTile, parseTiles } from "./parsers.ts";
import { buildForm, readSearch, shownBy } from "./search.ts";
import { buildSettingsSections } from "./settings.ts";
import type { SiteParams } from "./signing.ts";

const info: SourceInfo = {
  id: "comix",
  name: "Comix",
  version: "1.0.0",
  description: "Manga, manhwa and manhua in English from comix.li.",
  website: BASE_URL,
  rating: CatalogRating.MIXED,
  supportedLanguages: [DefinedLanguages.ENGLISH],
  thumbnail: "Comix.png",
  developers: [{ name: "PoppingMango", github: "https://github.com/PoppingMangoSources" }],
};

const config: SourceConfig = {
  disableUpdateChecks: false,
  cloudflareResolutionURL: BASE_URL,
  owningLinks: DOMAINS,
};

const NOTHING: PagedSearchResult = { results: [], isLastPage: true };

/** Tried in place of an upload that no longer opens, before giving up on the chapter. */
const MOST_OTHERS = 3;

class ComixSource
  implements
    ChapterSource,
    SearchProvider,
    PageLinkResolver,
    PageRequestHandler,
    SourcePreferenceProvider
{
  readonly info = info;
  readonly config = config;

  // Asked before the home page hands over its rows, where the app passes a challenge itself.
  private readonly ensureClearance = createClearanceProbe(`${BASE_URL}/`);
  private readonly preferences = new PreferenceStore(info.id, PREFERENCE_DEFAULTS);
  private readonly api = new ComixApi();
  private readonly history = new ChapterHistory((hid, page) => this.api.uploads(hid, page));
  private readonly images = pageClient();

  /** The reader's settings, narrowed to the ratings the app itself allows. */
  private async catalogue(context?: SourceContext): Promise<Catalogue> {
    const [ratings, types, largeCovers, ...hidden] = await Promise.all([
      this.preferences.strings(PreferenceID.Ratings),
      this.preferences.strings(PreferenceID.Types),
      this.preferences.flag(PreferenceID.LargeCovers),
      this.preferences.strings(PreferenceID.HiddenGenres),
      this.preferences.strings(PreferenceID.HiddenThemes),
      this.preferences.strings(PreferenceID.HiddenFormats),
    ]);
    const allowed = context?.allowedContentRatings;
    return {
      ratings: RATINGS.filter(
        ([id, , rating]) => ratings.includes(id) && (!allowed || allowed.includes(rating)),
      ).map(([id]) => id),
      types,
      hidden: hidden.flat(),
      largeCovers,
    };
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

  async getSectionsForPage(_link: PageLink): Promise<PageSection[]> {
    const [enabled] = await Promise.all([
      Promise.all(HOME_SECTIONS.map(({ id }) => this.preferences.flag(sectionPreferenceKey(id)))),
      this.ensureClearance(),
    ]);
    return toPageSections(HOME_SECTIONS.filter((_, index) => enabled[index]));
  }

  async resolvePageSection(link: PageLink, sectionID: string): Promise<ResolvedPageSection> {
    const section = sectionById(HOME_SECTIONS, sectionID);
    if (!section) return { items: [] };
    const { results } = await this.listSection(section, 1, ROW_SIZE, link.context);
    return { items: results };
  }

  /** A row and the page behind it, which only differ in how much is asked for. */
  private async listSection(
    section: HomeSection,
    page: number,
    limit: number,
    context?: SourceContext,
  ): Promise<PagedSearchResult> {
    const settings = await this.catalogue(context);
    // A row of one type shows nothing to a reader who hides that type.
    const kinds = section.params["types"] as string[] | undefined;
    const types = kinds ? settings.types.filter((type) => kinds.includes(type)) : settings.types;
    if (settings.ratings.length === 0 || types.length === 0) return NOTHING;

    const params = { ...section.params, ...shownBy({ ...settings, types }) };
    if (section.path === "/manga/top") {
      if (page > 1) return NOTHING;
      const items = await this.api.ranking(params, limit);
      return { results: parseTiles(items, section.tile, settings.largeCovers), isLastPage: true };
    }
    return this.list(params, page, limit, section.tile, settings.largeCovers);
  }

  private async list(
    params: SiteParams,
    page: number,
    limit: number,
    tile: HomeSection["tile"],
    largeCovers: boolean,
  ): Promise<PagedSearchResult> {
    const { items, meta } = await this.api.list(params, page, limit);
    return { results: parseTiles(items, tile, largeCovers), isLastPage: !meta.hasNext };
  }

  async search(request: SearchRequest): Promise<PagedSearchResult> {
    const page = pageOf(request);
    const section = sectionById(HOME_SECTIONS, request.listId);
    if (section) {
      const limit = section.path === "/manga/top" ? RANKING_SIZE : PAGE_SIZE;
      return this.listSection(section, page, limit, request.context);
    }

    // A pasted title link is the title itself rather than words to search for.
    const linked = await this.linked(request.query ?? "");
    if (linked) return { results: [linked], isLastPage: true };

    const settings = await this.catalogue(request.context);
    const params = readSearch(request, settings);
    if (!params) return NOTHING;
    const filters = new FilterReader(request);
    const [authors, artists] = await Promise.all([
      this.person("author", filters.text(FilterID.Author)),
      this.person("artist", filters.text(FilterID.Artist)),
    ]);
    // A name the site does not know matches nothing, rather than everything.
    if (!authors || !artists) return NOTHING;
    return this.list(
      { ...params, authors, artists },
      page,
      PAGE_SIZE,
      "simple",
      settings.largeCovers,
    );
  }

  /** The site goes by a number, so a typed name is looked up. Undefined when it knows nobody. */
  private async person(kind: "author" | "artist", name: string): Promise<number[] | undefined> {
    if (!name) return [];
    const people = await this.api.people(kind, name);
    // One person can be listed twice, with their native name after it on one of them.
    const plain = (label: string) => label.replace(/\s*\([^)]*\)$/, "").toLowerCase();
    const same = people.filter(({ label }) => plain(label) === plain(name));
    const found = same.length > 0 ? same : people.slice(0, 1);
    return found.length > 0 ? found.map(({ id }) => id) : undefined;
  }

  async getContent(contentId: string): Promise<Content> {
    const [page, { ratings, largeCovers }] = await Promise.all([
      this.api.title(contentId),
      this.catalogue(),
    ]);
    return parseContent(page, ratings, largeCovers);
  }

  async getChapters(contentId: string): Promise<Chapter[]> {
    const [history, one, volumes, preferred, hidden] = await Promise.all([
      this.history.load(contentId),
      this.preferences.flag(PreferenceID.OneUpload),
      this.preferences.flag(PreferenceID.Volumes),
      this.preferences.text(PreferenceID.PreferredGroups, ""),
      this.preferences.text(PreferenceID.HiddenGroups, ""),
    ]);
    return toChapters(contentId, history, {
      one,
      volumes,
      preferred: groupList(preferred),
      hidden: groupList(hidden),
    });
  }

  async getChapterData(contentId: string, chapterId: string): Promise<ChapterData> {
    let failure: unknown;
    const open = async (id: string): Promise<ChapterData | undefined> => {
      try {
        const pages = parsePages(await this.api.pagesOf(id));
        return pages.length > 0 ? { pages: pages.map((url) => ({ url })) } : undefined;
      } catch (error) {
        if (error instanceof CloudflareError) throw error;
        failure ??= error;
        return undefined;
      }
    };

    const opened = await open(chapterId);
    if (opened) return opened;
    const others = othersOf(chapterId, await this.history.saved(contentId));
    for (const { id } of others.slice(0, MOST_OTHERS)) {
      const other = await open(String(id));
      if (other) return other;
    }
    throw failure ?? new Error("Comix has no pages for this chapter. It may have been removed.");
  }

  getPageTransport(_request: ImageRequest): HttpClient {
    return this.images;
  }

  private async linked(url: string): Promise<Highlight | undefined> {
    const hid = hidFromUrl(url);
    if (!hid) return undefined;
    const { detail } = await this.api.title(hid);
    return parseTile(detail, "simple", false);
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

export class Target extends ComixSource {}
