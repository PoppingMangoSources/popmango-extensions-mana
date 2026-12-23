/* SPDX-License-Identifier: GPL-3.0-or-later */

import {
  CloudflareError,
  SectionStyle,
  SearchMenuPicker,
  SearchMultiPickerSheet,
  SearchPickerSheet,
  type Chapter,
  type ChapterData,
  type ChapterSource,
  type Content,
  type DeepLinkContext,
  type Form,
  type Highlight,
  type HttpClient,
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
  FilterReader,
  PreferenceStore,
  TimedCache,
  buildClient,
  buildPreferenceMenu,
  buildSearchForm,
  challengeAtRoot,
  chapterDocument,
  createClearanceProbe,
  fallbackUnlessCloudflare,
  htmlChapter,
  pageOf,
  resolveSortId,
  sectionById,
  toPageSections,
} from "../../common/index.ts";
import { toChapters, toContent, toHighlight } from "./build.ts";
import {
  FilterID,
  PreferenceID,
  sectionPreferenceKey,
  type Card,
  type ChapterRow,
  type Details,
  type HomeSection,
  type KeyoappSite,
  type Listing,
  type Reader,
  type Search,
  type SearchOptions,
} from "./model.ts";

/** How long a site's genre list is kept. New genres are rare and the page is large. */
const OPTIONS_LIFETIME_MS = 24 * 60 * 60_000;

/** The app asks for a title and its chapters apart, and for each row that is not filled in. */
const PAGE_CACHE_MS = 30_000;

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
export abstract class KeyoappSource
  implements ChapterSource, SearchProvider, PageLinkResolver, SourcePreferenceProvider
{
  protected readonly siteUrl: string;
  /** The sorts the site offers, the first being what it uses unasked. */
  protected abstract readonly sorts: SortOption[];

  private readonly preferences: PreferenceStore<Record<string, boolean>>;
  private readonly options: TimedCache<SearchOptions>;
  // Asked when no row is on the front page, which meets a challenge as well as this would.
  private readonly ensureClearance: () => Promise<void>;
  private readonly inFlight = new Map<string, Promise<string>>();
  private recent: { url: string; at: number; html: string } | undefined;
  private client: HttpClient | undefined;

  constructor(
    readonly info: SourceInfo & { website: string },
    readonly config: SourceConfig,
    protected readonly site: KeyoappSite,
  ) {
    this.siteUrl = info.website;
    this.preferences = new PreferenceStore(info.id, {
      [PreferenceID.HideLockedChapters]: false,
      ...Object.fromEntries(site.sections.map(({ id }) => [sectionPreferenceKey(id), true])),
    });
    this.options = new TimedCache(`${info.id}.search-options`, OPTIONS_LIFETIME_MS);
    this.ensureClearance = createClearanceProbe(`${info.website}/`);
  }

  protected abstract titleUrl(id: string): string;
  protected abstract chapterUrl(id: string): string;
  protected abstract readOptions(): Promise<SearchOptions>;
  protected abstract list(search: Search, page: number): Promise<Listing>;
  protected abstract readDetails(id: string): Promise<Details>;
  protected abstract readChapters(id: string): Promise<ChapterRow[]>;
  protected abstract parseReader(html: string): Reader;
  /** The rows asked for that the front page carries, by section id. */
  protected abstract parseHome(html: string, sections: readonly HomeSection[]): Map<string, Card[]>;
  /** A row the front page does not carry. */
  protected abstract readRow(section: HomeSection): Promise<Card[]>;
  /** The id of the title a page on the site belongs to. */
  protected abstract linkedTitle(url: string): Promise<string>;

  protected get http(): HttpClient {
    this.client ??= buildClient({ baseUrl: this.siteUrl, requests: 6, interval: 1 });
    return this.client;
  }

  /** Identical requests in flight share one answer. */
  protected page(url: string): Promise<string> {
    let running = this.inFlight.get(url);
    if (!running) {
      running = this.http
        .get(url)
        .then((response) => response.text())
        .finally(() => this.inFlight.delete(url));
      this.inFlight.set(url, running);
    }
    return running;
  }

  /** What the site serves its own scripts, where a challenge can't be opened as a page. */
  protected async data<T>(url: string): Promise<T> {
    try {
      return await (await this.http.get(url)).json<T>();
    } catch (error) {
      throw challengeAtRoot(error, this.siteUrl);
    }
  }

  private async readNow(url: string): Promise<string> {
    const html = await this.page(url);
    this.recent = { url, at: Date.now(), html };
    return html;
  }

  /** A page as it was a moment ago, where one page answers several of the app's questions. */
  protected async recentPage(url: string): Promise<string> {
    const { recent } = this;
    return recent?.url === url && Date.now() - recent.at < PAGE_CACHE_MS
      ? recent.html
      : this.readNow(url);
  }

  private hidesLocked(): Promise<boolean> {
    return this.preferences.flag(PreferenceID.HideLockedChapters);
  }

  private onFrontPage(section: HomeSection): boolean {
    return !("tab" in section.from) && !("path" in section.from);
  }

  private highlights(
    cards: readonly Card[],
    section: HomeSection,
    hideLocked: boolean,
  ): Highlight[] {
    return cards.flatMap((card) => {
      if (!hideLocked || !card.chapters) {
        return toHighlight(card, section.style, this.titleUrl(card.id));
      }
      const chapters = card.chapters.filter((chapter) => !chapter.locked);
      return chapters.length > 0
        ? toHighlight({ ...card, chapters }, section.style, this.titleUrl(card.id))
        : [];
    });
  }

  /**
   * The front page carries most rows, so it is read here and they are handed over filled in.
   * A challenge is met here too, where the app passes it. The other periods and tabs are
   * requests of their own, left for the app to ask for, as every row is when the page could
   * not be read.
   */
  async getSectionsForPage(link: PageLink): Promise<PageSection[]> {
    if (link.id !== "home") return [];
    const [hideLocked, ...switches] = await Promise.all([
      this.hidesLocked(),
      ...this.site.sections.map(({ id }) => this.preferences.flag(sectionPreferenceKey(id))),
    ]);
    const sections = this.site.sections.filter((_, index) => switches[index]);
    const here = sections.filter((section) => this.onFrontPage(section));
    if (here.length === 0) {
      await this.ensureClearance();
      return toPageSections(sections);
    }

    const page = await this.readNow(`${this.siteUrl}/`).catch((error: unknown) =>
      fallbackUnlessCloudflare(error, ""),
    );
    const rows = this.parseHome(page, here);
    if (rows.size === 0) return toPageSections(sections);
    const shown = sections.filter(({ id }) => rows.has(id) || !here.some((row) => row.id === id));
    return toPageSections(shown).map((drawn, index) => {
      const cards = rows.get(drawn.id);
      return cards ? { ...drawn, items: this.highlights(cards, shown[index]!, hideLocked) } : drawn;
    });
  }

  async resolvePageSection(_link: PageLink, sectionID: string): Promise<ResolvedPageSection> {
    const section = sectionById(this.site.sections, sectionID);
    if (!section) return { items: [] };
    const [hideLocked, cards] = await Promise.all([
      this.hidesLocked(),
      this.onFrontPage(section)
        ? this.recentPage(`${this.siteUrl}/`).then(
            (html) => this.parseHome(html, [section]).get(section.id) ?? [],
          )
        : this.readRow(section),
    ]);
    return { items: this.highlights(cards, section, hideLocked) };
  }

  async getPreferenceMenu(): Promise<Form> {
    return buildPreferenceMenu(this.preferences, [
      {
        header: "Chapters",
        footer:
          "Locked chapters unlock on the website. Listed here they carry a padlock and cannot " +
          "be opened, but they show what is ahead. Turn this on to leave them out.",
        fields: [
          {
            type: "toggle",
            key: PreferenceID.HideLockedChapters,
            title: "Hide Locked Chapters",
          },
        ],
      },
      {
        header: "Home Sections",
        footer: "A section is left out while the site has nothing in it.",
        fields: this.site.sections.map(({ id, title }) => ({
          type: "toggle" as const,
          key: sectionPreferenceKey(id),
          title,
        })),
      },
    ]);
  }

  async getSortOptions(): Promise<SortOption[]> {
    return this.sorts;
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

  private async browse(search: Search, page: number): Promise<PagedSearchResult> {
    const { cards, isLastPage } = await this.list(search, page);
    return {
      results: cards.map((card) => toHighlight(card, SectionStyle.Grid, this.titleUrl(card.id))),
      isLastPage,
    };
  }

  async search(request: SearchRequest): Promise<PagedSearchResult> {
    const page = pageOf(request);
    const browse = sectionById(this.site.sections, request.listId)?.browse;
    if (browse) return this.browse({ ...EVERYTHING, ...browse }, page);

    const query = request.query?.trim() ?? "";
    const linked = await this.linked(query);
    if (linked) return { results: [linked], isLastPage: true };

    const filters = new FilterReader(request);
    return this.browse(
      {
        query,
        sort: resolveSortId(this.sorts, request),
        type: filters.option(FilterID.Type),
        status: filters.option(FilterID.Status),
        mainGenre: filters.option(FilterID.MainGenre),
        genres: filters.options(FilterID.Genres),
      },
      page,
    );
  }

  async getContent(contentId: string): Promise<Content> {
    return toContent(
      await this.readDetails(contentId),
      this.titleUrl(contentId),
      this.site.adult ?? false,
    );
  }

  async getChapters(contentId: string): Promise<Chapter[]> {
    const [rows, hideLocked] = await Promise.all([
      this.readChapters(contentId),
      this.hidesLocked(),
    ]);
    return toChapters(rows, hideLocked, (id) => this.chapterUrl(id));
  }

  async getChapterData(_contentId: string, chapterId: string): Promise<ChapterData> {
    const response = await this.http.get(this.chapterUrl(chapterId));
    const { title, pages, prose } = this.parseReader(await response.text());
    // A title marked ContentType.NOVEL opens this as a book.
    if (prose) return htmlChapter(response, chapterDocument(title, prose));
    if (pages.length === 0) {
      throw new Error(
        "The site gave no pages. A locked chapter has to be unlocked on the website first.",
      );
    }
    return { pages: pages.map((url) => ({ url })) };
  }

  /** The title a pasted link names, or the one its chapter belongs to. */
  private async linked(url: string): Promise<Highlight | undefined> {
    const bare = url.replace(/^http:/i, "https:").replace(/^https:\/\/www\./i, "https://");
    if (!bare.toLowerCase().startsWith(`${this.siteUrl}/`)) return undefined;
    const id = await this.linkedTitle(bare);
    if (!id) return undefined;
    const { title, cover } = await this.readDetails(id);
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
