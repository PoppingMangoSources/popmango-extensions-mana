/* SPDX-License-Identifier: GPL-3.0-or-later */

import {
  CloudflareError,
  SectionStyle,
  type Chapter,
  type ChapterData,
  type ChapterSource,
  type Content,
  type DeepLinkContext,
  type Form,
  type Highlight,
  type HttpClient,
  type HttpResponse,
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

import { chapterDocument, escapeHtml, htmlChapter } from "./books.ts";
import { challengeAtRoot, createClearanceProbe, fallbackUnlessCloudflare } from "./cloudflare.ts";
import { isMigration, type TileFact } from "./highlights.ts";
import { buildClient, type ClientOptions } from "./network.ts";
import { LABEL_NOVELS, LABEL_NOVELS_SECTION, isNovelType, novelTitle } from "./novels.ts";
import { PreferenceStore, buildPreferenceMenu } from "./preferences.ts";
import { pageOf, sectionById, toPageSections, type PageSectionSpec } from "./sections.ts";
import {
  readable,
  toChapters,
  toContent,
  toHighlight,
  type Card,
  type ChapterRow,
  type Details,
  type Listing,
} from "./series.ts";

/** The app asks for a title and its chapters apart, and for each row that is not filled in. */
const PAGE_CACHE_MS = 30_000;

const HIDE_LOCKED = "hide-locked-chapters";
const HIDE_ADULT = "hide-adult-titles";

const sectionKey = (id: string) => `section-${id}`;

/** A home row, with where a template finds what is in it. */
export type SeriesSection<From> = PageSectionSpec & {
  style: SectionStyle;
  from: From;
  /** Its places are what the row is about. */
  ranked?: boolean;
  /** What a tile says right after the chapter, before the rest of the house order. */
  lead?: TileFact;
};

/** A row as the carousel at the top of the page. */
export const asHero = <Section extends SeriesSection<unknown>>(section: Section): Section => ({
  ...section,
  style: SectionStyle.SimpleHeroPaged,
});

/** A row as a chart, each title beside its place in it. */
export const asChart = <Section extends SeriesSection<unknown>>(section: Section): Section => ({
  ...section,
  style: SectionStyle.DetailedDoubleRowPaged,
  ranked: true,
});

/** What the reader has asked not to be shown. */
/** What the reader's settings take out of a list, and whether novels say what they are. */
type Hidden = { locked: boolean; adult: boolean; labelNovels: boolean };

/** A novel chapter's text as HTML, or a chapter's pages. */
export type Reader = { title: string; pages: string[]; prose: string };

/**
 * What a source built on a template does the same way whatever the template: the home page
 * and its switches, locked chapters, search results, links, and one answer for the app's
 * several questions about a page. A template says how its software is read.
 */
export abstract class SeriesSource<Section extends SeriesSection<unknown>>
  implements ChapterSource, SearchProvider, PageLinkResolver, SourcePreferenceProvider
{
  protected readonly siteUrl: string;
  /** The sorts the site offers. */
  protected abstract readonly sorts: SortOption[];

  /** Headers the site wants on every request, such as a cookie its own prompt would set. */
  protected readonly headers: Record<string, string> = {};

  /** How many requests the site stands, in how many seconds. */
  protected readonly pace: Pick<ClientOptions, "requests" | "interval" | "burst"> = {
    requests: 6,
    interval: 1,
  };

  /** Offers to hide adult titles, for a site that marks them in every list it has. */
  protected readonly marksAdult: boolean = false;

  /** Offers to write (Novel) after novels' titles, for a site that has novels beside comics. */
  protected readonly labelsNovels: boolean = false;

  private readonly preferences: PreferenceStore<Record<string, boolean>>;
  // Asked when no row is on the front page, which meets a challenge as well as this would.
  private readonly ensureClearance: () => Promise<void>;
  private readonly inFlight = new Map<string, Promise<string>>();
  private recent: { url: string; at: number; body: string } | undefined;
  private client: HttpClient | undefined;

  constructor(
    readonly info: SourceInfo & { website: string },
    readonly config: SourceConfig,
    private readonly sections: readonly Section[],
    /** For a site whose series are all adult, whatever their genres say. */
    private readonly adult = false,
  ) {
    this.siteUrl = info.website;
    this.preferences = new PreferenceStore(info.id, {
      [HIDE_LOCKED]: true,
      [HIDE_ADULT]: false,
      [LABEL_NOVELS]: true,
      ...Object.fromEntries(sections.map(({ id }) => [sectionKey(id), true])),
    });
    this.ensureClearance = createClearanceProbe(`${info.website}/`);
  }

  /** Where the front page's rows are read, for a site whose own is filled in by its API. */
  protected get homeUrl(): string {
    return `${this.siteUrl}/`;
  }

  protected abstract titleUrl(id: string): string;
  protected abstract chapterUrl(titleId: string, chapterId: string): string;
  protected abstract onFrontPage(section: Section): boolean;
  /** The rows asked for that the front page carries, by section id. */
  protected abstract parseHome(html: string, sections: readonly Section[]): Map<string, Card[]>;
  /** A row the front page does not carry. */
  protected abstract readRow(section: Section): Promise<Card[]>;
  protected abstract find(request: SearchRequest, page: number): Promise<Listing>;
  /** More of a home row. */
  protected abstract more(listId: string, page: number): Promise<Listing> | undefined;
  /** `bare` asks for no more than says which title it is. */
  protected abstract readDetails(id: string, bare: boolean): Promise<Details>;
  protected abstract readChapters(id: string): Promise<ChapterRow[]>;
  /** The id of the title a page on the site belongs to. */
  protected abstract linkedTitle(url: string): Promise<string>;

  abstract getSearchForm(): Promise<SearchForm>;
  abstract getChapterData(contentId: string, chapterId: string): Promise<ChapterData>;

  protected get http(): HttpClient {
    this.client ??= buildClient({
      baseUrl: this.siteUrl,
      ...this.pace,
      headers: this.headers,
    });
    return this.client;
  }

  /** Every read of the site, for a template whose software refuses one in a way of its own. */
  protected open(url: string): Promise<HttpResponse> {
    return this.http.get(url);
  }

  /** Identical requests in flight share one answer. */
  protected page(url: string): Promise<string> {
    let running = this.inFlight.get(url);
    if (!running) {
      running = this.open(url)
        .then((response) => response.text())
        .finally(() => this.inFlight.delete(url));
      this.inFlight.set(url, running);
    }
    return running;
  }

  /** What the site serves its own scripts, where a challenge can't be opened as a page. */
  protected async data<T>(url: string): Promise<T> {
    try {
      return await (await this.open(url)).json<T>();
    } catch (error) {
      throw challengeAtRoot(error, this.siteUrl);
    }
  }

  private async readNow(url: string): Promise<string> {
    const body = await this.page(url);
    this.recent = { url, at: Date.now(), body };
    return body;
  }

  /** A page as it was a moment ago, where one page answers several of the app's questions. */
  protected async recentPage(url: string): Promise<string> {
    const { recent } = this;
    return recent?.url === url && Date.now() - recent.at < PAGE_CACHE_MS
      ? recent.body
      : this.readNow(url);
  }

  private hidesLocked(): Promise<boolean> {
    return this.preferences.flag(HIDE_LOCKED);
  }

  protected hidesAdult(): Promise<boolean> {
    return this.preferences.flag(HIDE_ADULT);
  }

  private labelNovels(): Promise<boolean> {
    return this.labelsNovels ? this.preferences.flag(LABEL_NOVELS) : Promise.resolve(false);
  }

  private async hidden(): Promise<Hidden> {
    const [locked, adult, labelNovels] = await Promise.all([
      this.hidesLocked(),
      this.hidesAdult(),
      this.labelNovels(),
    ]);
    return { locked, adult, labelNovels };
  }

  /** A source without the switch keeps its titles exactly as the site writes them. */
  private titled(title: string, novel: boolean, label: boolean): string {
    return this.labelsNovels ? novelTitle(title, novel, label) : title;
  }

  private named(card: Card, label: boolean): Card {
    return { ...card, title: this.titled(card.title, card.novel ?? isNovelType(card.type), label) };
  }

  /**
   * Hiding locked chapters hides no title. Where a site's newest chapters are all locked, as
   * novels' usually are, leaving out the titles they belong to would take the row with them.
   */
  private highlights(
    cards: readonly Card[],
    { style, ranked, lead }: Pick<SeriesSection<unknown>, "style" | "ranked" | "lead">,
    hidden: Hidden,
  ): Highlight[] {
    return cards.flatMap((card, index) => {
      if (hidden.adult && card.adult) return [];
      const shown = this.named(hidden.locked ? readable(card) : card, hidden.labelNovels);
      const rank = ranked ? { rank: `#${index + 1}` } : {};
      return [toHighlight({ ...shown, ...rank }, style, this.titleUrl(card.id), lead)];
    });
  }

  /**
   * The front page carries most rows, so it is read here and they are handed over filled in.
   * A challenge is met here too, where the app passes it. The other rows are requests of
   * their own, left for the app to ask for, as every row is when the page could not be read.
   */
  async getSectionsForPage(link: PageLink): Promise<PageSection[]> {
    if (link.id !== "home") return [];
    const [hidden, ...switches] = await Promise.all([
      this.hidden(),
      ...this.sections.map(({ id }) => this.preferences.flag(sectionKey(id))),
    ]);
    const sections = this.sections.filter((_, index) => switches[index]);
    const here = sections.filter((section) => this.onFrontPage(section));
    if (here.length === 0) {
      await this.ensureClearance();
      return toPageSections(sections);
    }

    const page = await this.readNow(this.homeUrl).catch((error: unknown) =>
      fallbackUnlessCloudflare(challengeAtRoot(error, this.siteUrl), ""),
    );
    let rows = new Map<string, Card[]>();
    try {
      rows = this.parseHome(page, here);
    } catch {
      // Asked for one at a time, the rows that can be read are, and the other says what broke.
    }
    if (rows.size === 0) return toPageSections(sections);
    const shown = sections.filter(({ id }) => rows.has(id) || !here.some((row) => row.id === id));
    return toPageSections(shown).flatMap((drawn, index) => {
      const cards = rows.get(drawn.id);
      if (!cards) return [drawn];
      const items = this.highlights(cards, shown[index]!, hidden);
      return items.length > 0 ? [{ ...drawn, items }] : [];
    });
  }

  async resolvePageSection(_link: PageLink, sectionID: string): Promise<ResolvedPageSection> {
    const section = sectionById(this.sections, sectionID);
    if (!section) return { items: [] };
    const [hidden, cards] = await Promise.all([
      this.hidden(),
      this.onFrontPage(section)
        ? this.recentPage(this.homeUrl).then(
            (html) => this.parseHome(html, [section]).get(section.id) ?? [],
          )
        : this.readRow(section),
    ]);
    return { items: this.highlights(cards, section, hidden) };
  }

  async getPreferenceMenu(): Promise<Form> {
    return buildPreferenceMenu(this.preferences, [
      {
        header: "Chapters",
        footer:
          "Locked chapters unlock on the website and cannot be opened here. Turn this off to " +
          "list them with a padlock, which shows what is ahead.",
        fields: [{ type: "toggle", key: HIDE_LOCKED, title: "Hide Locked Chapters" }],
      },
      ...(this.labelsNovels ? [LABEL_NOVELS_SECTION] : []),
      ...(this.marksAdult
        ? [
            {
              header: "Adult Titles",
              footer:
                "Leaves out what the site marks as adult, on the home page, in search and " +
                "among related titles.",
              fields: [{ type: "toggle" as const, key: HIDE_ADULT, title: "Hide Adult Titles" }],
            },
          ]
        : []),
      {
        header: "Home Sections",
        footer: "A section is left out while the site has nothing in it.",
        fields: this.sections.map(({ id, title }) => ({
          type: "toggle" as const,
          key: sectionKey(id),
          title,
        })),
      },
    ]);
  }

  async getSortOptions(): Promise<SortOption[]> {
    return this.sorts;
  }

  async search(request: SearchRequest): Promise<PagedSearchResult> {
    const page = pageOf(request);
    const query = request.query?.trim() ?? "";
    let listing = request.listId ? this.more(request.listId, page) : undefined;
    if (!listing) {
      const linked = await this.linked(query);
      if (linked) return { results: [linked], isLastPage: true };
      listing = this.find({ ...request, query }, page);
    }
    const [{ cards, isLastPage }, hidden] = await Promise.all([listing, this.hidden()]);
    const lead = sectionById(this.sections, request.listId)?.lead;
    const results = this.highlights(
      cards,
      { style: SectionStyle.Grid, ...(lead ? { lead } : {}) },
      hidden,
    );
    return { results, isLastPage };
  }

  async getContent(contentId: string, context?: SourceContext): Promise<Content> {
    const [details, hideAdult, label] = await Promise.all([
      this.readDetails(contentId, isMigration(context)),
      this.hidesAdult(),
      this.labelNovels(),
    ]);
    const { related } = details;
    return toContent(
      {
        ...details,
        title: this.titled(details.title, isNovelType(details.type), label),
        ...(related
          ? {
              related: {
                ...related,
                cards: related.cards
                  .filter(({ adult }) => !hideAdult || !adult)
                  .map((card) => this.named(card, label)),
              },
            }
          : {}),
      },
      (id) => this.titleUrl(id),
      contentId,
      this.adult,
    );
  }

  async getChapters(contentId: string): Promise<Chapter[]> {
    const [rows, hideLocked] = await Promise.all([
      this.readChapters(contentId),
      this.hidesLocked(),
    ]);
    return toChapters(
      rows,
      hideLocked,
      (id) => this.chapterUrl(contentId, id),
      this.info.supportedLanguages?.[0],
    );
  }

  /**
   * A chapter as the app opens it. The book reader, which a title marked ContentType.NOVEL
   * opens in, takes a document, so a novel's pictures are given to it as one too.
   */
  protected chapterData(response: HttpResponse, reader: Reader, isNovel = false): ChapterData {
    const { title, pages, prose } = reader;
    if (!prose && pages.length === 0) {
      throw new Error(
        "The site gave no pages. A locked chapter has to be unlocked on the website first.",
      );
    }
    const body =
      prose ||
      (isNovel ? pages.map((url) => `<p><img src="${escapeHtml(url)}"></p>`).join("\n") : "");
    return body
      ? htmlChapter(response, chapterDocument(title, body))
      : { pages: pages.map((url) => ({ url })) };
  }

  /** The title a pasted link names, or the one its chapter belongs to. */
  private async linked(url: string): Promise<Highlight | undefined> {
    const bare = url.replace(/^http:/i, "https:").replace(/^https:\/\/www\./i, "https://");
    const site = this.siteUrl.replace("://www.", "://");
    if (!bare.toLowerCase().startsWith(`${site}/`)) return undefined;
    const id = await this.linkedTitle(bare);
    if (!id) return undefined;
    const [{ title, cover, type }, label] = await Promise.all([
      this.readDetails(id, true),
      this.labelNovels(),
    ]);
    return { id, title: this.titled(title, isNovelType(type), label), cover };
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
