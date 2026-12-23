/* SPDX-License-Identifier: GPL-3.0-or-later */

import {
  CatalogRating,
  CloudflareError,
  ContentRating,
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
  IMAGE_ACCEPT,
  PreferenceStore,
  buildPreferenceMenu,
  createClearanceProbe,
  fallbackUnlessCloudflare,
  imageClient,
  pageOf,
  resolveUrl,
  sectionById,
  toPageSections,
  type QueryParams,
} from "../common/index.ts";
import { parseChapterPage, toChapters, type GroupRules } from "./chapters.ts";
import { WebnexApi } from "./client.ts";
import {
  BASE_URL,
  EXACT_SECTIONS,
  HOME_SECTIONS,
  PREFERENCE_DEFAULTS,
  PreferenceID,
  RATING_OPTIONS,
  SHELF_PREFIX,
  SORT_OPTIONS,
  SectionID,
  TYPE_OPTIONS,
  sectionPreferenceKey,
  type Catalogue,
  type HomeSection,
  type TileStyle,
} from "./model.ts";
import {
  chapterIdFrom,
  flightOf,
  parseContent,
  parseHome,
  parseListing,
  parseReader,
  shelfHighlight,
  titleIdFrom,
  toHighlight,
} from "./parsers.ts";
import { buildForm, readSearch } from "./search.ts";
import { buildSettingsSections } from "./settings.ts";

const info: SourceInfo = {
  id: "webnex",
  name: "Webnex",
  version: "1.0.7",
  description: "Manga, manhwa and manhua from webnex.cc.",
  website: BASE_URL,
  rating: CatalogRating.MIXED,
  supportedLanguages: [DefinedLanguages.ENGLISH],
  thumbnail: "Webnex.png",
  developers: [{ name: "PoppingMango", github: "https://github.com/PoppingMangoSources" }],
};

const config: SourceConfig = {
  disableUpdateChecks: false,
  cloudflareResolutionURL: BASE_URL,
  owningLinks: ["webnex.cc"],
};

/** Whether the ratings skip a lower one, which the home page's single ceiling cannot do. */
function skipsRating(ratings: readonly string[]): boolean {
  const chosen = RATING_OPTIONS.map((option) => ratings.includes(option.id));
  return chosen.slice(0, chosen.lastIndexOf(true)).includes(false);
}

/** The host's own content policy narrows what the site is asked for. */
function within(catalogue: Catalogue, context?: SourceContext): Catalogue {
  const allowed = context?.allowedContentRatings;
  if (!allowed) return catalogue;
  const ratings = catalogue.ratings.filter((id) => {
    if (id === "safe") return true;
    return allowed.includes(
      id === "suggestive" ? ContentRating.SUGGESTIVE : ContentRating.EXPLICIT,
    );
  });
  return { ...catalogue, ratings: ratings.length > 0 ? ratings : ["safe"] };
}

class WebnexSource
  implements ChapterSource, SearchProvider, PageLinkResolver, SourcePreferenceProvider
{
  readonly info = info;
  readonly config = config;

  private readonly api = new WebnexApi();
  // Asked when no row reads the front page, which meets a challenge as well as this would.
  private readonly ensureClearance = createClearanceProbe(`${BASE_URL}/`);
  private readonly images = imageClient({ referer: `${BASE_URL}/`, accept: IMAGE_ACCEPT });
  private readonly preferences = new PreferenceStore(info.id, PREFERENCE_DEFAULTS);

  private async catalogue(context?: SourceContext): Promise<Catalogue> {
    const [ratings, types, hiddenGenres] = await Promise.all([
      this.preferences.strings(PreferenceID.Ratings),
      this.preferences.strings(PreferenceID.Types),
      this.preferences.strings(PreferenceID.HiddenGenres),
    ]);
    return within({ ratings, types, hiddenGenres }, context);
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
   * One page carries every row but two, so it is read here and its rows are handed over
   * filled in, under the headings it gives them. A challenge is met here too, where the app
   * passes it. Popular's other periods are pages of their own, left for the app to ask for,
   * as every row is when the page could not be read.
   */
  async getSectionsForPage(link: PageLink): Promise<PageSection[]> {
    if (link.id !== "home") return [];
    const [catalogue, switches] = await Promise.all([
      this.catalogue(link.context),
      Promise.all(
        HOME_SECTIONS.map(
          async ({ id }) => [id, await this.preferences.flag(sectionPreferenceKey(id))] as const,
        ),
      ),
    ]);
    const enabled = new Map(switches);
    const kinds = TYPE_OPTIONS.map((option) => option.id);
    const exact = skipsRating(catalogue.ratings);
    const sections = (exact ? EXACT_SECTIONS : HOME_SECTIONS).filter(
      ({ id }) => enabled.get(id) && (!kinds.includes(id) || catalogue.types.includes(id)),
    );
    const later = (section: HomeSection) => section.period === "day" || section.period === "month";
    const here = sections.filter((section) => !later(section));
    if (exact || here.length === 0) {
      await this.ensureClearance();
      return toPageSections(sections);
    }

    const page = await this.api
      .home(catalogue, "week")
      .catch((error: unknown) => fallbackUnlessCloudflare(error, ""));
    const rows = parseHome(page, here);
    if (rows.size === 0) return toPageSections(sections);
    return toPageSections(sections.filter((section) => later(section) || rows.has(section.id))).map(
      (section) => ({ ...section, ...rows.get(section.id) }),
    );
  }

  async resolvePageSection(link: PageLink, sectionID: string): Promise<ResolvedPageSection> {
    const section = sectionById(HOME_SECTIONS, sectionID);
    if (!section) return { items: [] };
    const catalogue = await this.catalogue(link.context);
    if ((section.period || !section.browse) && !skipsRating(catalogue.ratings)) {
      const rows = parseHome(await this.api.home(catalogue, section.period ?? "week"), [section]);
      return { items: rows.get(section.id)?.items ?? [] };
    }
    if (!section.browse) return { items: [] };
    const { results } = await this.browse(catalogue, section.browse(), 1, section.tile);
    return { items: results };
  }

  private async browse(
    catalogue: Catalogue,
    params: QueryParams,
    page: number,
    tile: TileStyle = "simple",
  ): Promise<PagedSearchResult> {
    const { cards, isLastPage } = parseListing(await this.api.browse(catalogue, params, page));
    return {
      results: cards.map((card) => toHighlight(card, tile)),
      isLastPage,
    };
  }

  async search(request: SearchRequest): Promise<PagedSearchResult> {
    const page = pageOf(request);
    const listId = request.listId ?? "";
    const catalogue = await this.catalogue(request.context);

    if (listId === SectionID.Shelves) {
      const { shelves, isLastPage } = parseListing(await this.api.shelves(catalogue, "", page));
      return { results: shelves.map(shelfHighlight), isLastPage };
    }
    if (listId.startsWith(SHELF_PREFIX)) {
      const slug = listId.slice(SHELF_PREFIX.length);
      const { cards, isLastPage } = parseListing(await this.api.shelves(catalogue, slug, page));
      return {
        results: cards.map((card) => toHighlight(card, "simple")),
        isLastPage,
      };
    }
    const list = sectionById(HOME_SECTIONS, listId)?.browse;
    if (list) return this.browse(catalogue, list(), page);

    const linked = await this.linked(request.query?.trim() ?? "");
    if (linked) return { results: [linked], isLastPage: true };

    const asked = readSearch(request, catalogue);
    return this.browse(within(asked.catalogue, request.context), asked.params, page);
  }

  async getContent(contentId: string): Promise<Content> {
    return parseContent(await this.api.title(contentId), contentId);
  }

  private async groupRules(): Promise<GroupRules> {
    const [list, hidden, preferred] = await Promise.all([
      this.preferences.text(PreferenceID.ChapterList, "group"),
      this.preferences.text(PreferenceID.HiddenGroups, ""),
      this.preferences.text(PreferenceID.PreferredGroups, ""),
    ]);
    const names = (value: string) =>
      value
        .split(",")
        .map((name) => name.trim().toLowerCase())
        .filter(Boolean);
    return {
      hidden: names(hidden),
      preferred: names(preferred),
      onePerChapter: list === "chapter",
    };
  }

  async getChapters(contentId: string): Promise<Chapter[]> {
    const [first, rules] = await Promise.all([
      this.api.title(contentId).then((html) => parseChapterPage(flightOf(html))),
      this.groupRules(),
    ]);
    const rest = await Promise.all(
      Array.from({ length: first.pages - 1 }, async (_, index) => {
        const page = parseChapterPage(await this.api.chapterPage(contentId, index + 2));
        // A gap would look like chapters the site took down.
        if (page.uploads.length === 0) throw new Error("Webnex did not return every chapter.");
        return page.uploads;
      }),
    );
    return toChapters([...first.uploads, ...rest.flat()], rules);
  }

  async getChapterData(_contentId: string, chapterId: string): Promise<ChapterData> {
    const pages = await this.api.pages(chapterId);
    return { pages: pages.map((url) => ({ url: resolveUrl(url, BASE_URL) })) };
  }

  /** An official chapter's pages come from the site itself, which refuses them without its referer. */
  getPageTransport(_request: ImageRequest): HttpClient {
    return this.images;
  }

  /** The title a link names, or the one its chapter belongs to. */
  private async linked(url: string): Promise<Highlight | undefined> {
    if (!/^https?:\/\/(?:www\.)?webnex\.cc\//i.test(url)) return undefined;
    const chapterId = chapterIdFrom(url);
    const id = chapterId
      ? parseReader(await this.api.chapter(chapterId)).titleId
      : titleIdFrom(url);
    if (!id) return undefined;
    const { title, cover } = await this.getContent(id);
    return { id, title, cover };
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

export class Target extends WebnexSource {}
