/* SPDX-License-Identifier: GPL-3.0-or-later */

import {
  AdditionalInfoType,
  CatalogRating,
  CloudflareError,
  ContentRating,
  DefinedLanguages,
  additionalInfo,
  SearchExcludableMultiPicker,
  SearchMultiPicker,
  SectionStyle,
  type BooleanState,
  type CGSize,
  type Chapter,
  type ChapterData,
  type ChapterPage,
  type Content,
  type ChapterSource,
  type DeepLinkContext,
  type Form,
  type HttpClient,
  type Highlight,
  type ImageRedrawHandler,
  type Option,
  type PageLink,
  type PageLinkResolver,
  type PageSection,
  type PagedSearchResult,
  type RedrawInstruction,
  type RedrawWithSizeCommand,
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
  TimedCache,
  buildPreferenceMenu,
  buildSearchForm,
  pageOf,
  relativeTime,
  resolveSortId,
  sectionById,
  toPageSections,
  type PreferenceValue,
  createClearanceProbe,
} from "../common/index.ts";
import { newestOnly, toHighlight } from "../common/series.ts";
import { buildMangagoClient } from "./client.ts";
import {
  CONTENT_TYPE_OPTIONS,
  DISCOVER_SECTIONS,
  DOMAIN,
  FilterID,
  GENRE_OPTIONS,
  PreferenceID,
  PREFERENCE_DEFAULTS,
  SECTION_ALIASES,
  SORT_OPTIONS,
  STATUS_OPTIONS,
  SortID,
  genreIdFromTitle,
  genreTitle,
  sortValue,
  type MangagoListing,
  type DiscoverSection,
  topGenre,
} from "./model.ts";
import {
  absoluteUrl,
  buildGenreBrowseUrl,
  buildLatestUrl,
  buildSearchUrl,
  genresAboveRatingPolicy,
  ratingForGenres,
  hasNextPage,
  parseChapters,
  parseContent,
  parseGenrePanel,
  parseFrontPage,
  parseLatestUpdates,
  parseListings,
  parseRelated,
} from "./parsers.ts";
import {
  buildTemplatePageUrl,
  canonicalReaderUrl,
  decodeImgsrcs,
  deriveDescramblingKeys,
  parseChapterJsUrl,
  parseCurlTemplate,
  parseDescrambleCols,
  parseImgsrcs,
  parsePcurlTemplate,
  parseTotalPages,
  parseHexEncodedVariable,
  isUsableChapterJs,
  buildNumericChapterUrls,
  parseDescrambleKey,
  resolveChapterJsUrl,
  sojsonV4Decode,
  type DescrambleKey,
  type ReaderCrypto,
} from "./reader.ts";
import { buildSettingsSections, sectionPreferenceKey } from "./settings.ts";
import { decodeHex } from "../common/bytes.ts";

const info: SourceInfo = {
  id: "mangago",
  name: "Mangago",
  version: "1.2.9",
  description: "Manga, manhwa and doujinshi from mangago.me.",
  website: DOMAIN,
  rating: CatalogRating.MIXED,
  supportedLanguages: [DefinedLanguages.ENGLISH],
  thumbnail: "Mangago.png",
  developers: [{ name: "PoppingMango", github: "https://github.com/PoppingMangoSources" }],
};

const DETAIL_CACHE_MS = 60_000;

/** Keyed by the script's own versioned URL, so a reader bump misses rather than goes stale. */
const CHAPTER_JS_STORE_PREFIX = "mangago.chapter-js:";

/** The front page's carousel and Top 10s change by the day, so a quarter of an hour is nothing. */
const FRONT_PAGE_CACHE_MS = 15 * 60 * 1000;

const REDRAW_GATE_TIMEOUT_MS = 3_000;

const config: SourceConfig = {
  disableUpdateChecks: false,
  cloudflareResolutionURL: DOMAIN,
  owningLinks: ["mangago.me", "www.mangago.me", "mangago.zone", "youhim.me"],
};

class MangagoSource
  implements
    ChapterSource,
    SearchProvider,
    PageLinkResolver,
    SourcePreferenceProvider,
    ImageRedrawHandler
{
  readonly info = info;
  readonly config = config;
  // Asked before the home page hands over its rows, where the app passes a challenge itself.
  private readonly ensureClearance = createClearanceProbe(`${DOMAIN}/`);

  private client: HttpClient | undefined;
  private readonly preferences = new PreferenceStore(
    info.id,
    PREFERENCE_DEFAULTS as Record<string, PreferenceValue>,
  );

  private readonly scriptCache = new Map<string, string>();
  private readonly pageCache = new Map<string, ChapterPage[]>();
  private readonly descrambleKeys = new Map<string, DescrambleKey>();
  private genreOptions: Option[] | undefined;
  private detailCache: { contentId: string; html: string; at: number } | undefined;
  private readonly frontPageCache = new TimedCache<Record<string, Highlight[]>>(
    "mangago.front-page",
    FRONT_PAGE_CACHE_MS,
  );
  private pendingRedraw: DescrambleKey | undefined;
  // The app calls the redraw pair concurrently per image and only the first call
  // carries the URL, so the handshake is serialised rather than held in a field.
  private redrawQueue: Promise<void> = Promise.resolve();
  private releaseRedraw: (() => void) | undefined;

  private get http(): HttpClient {
    this.client ??= buildMangagoClient();
    return this.client;
  }

  private async fetchHtml(url: string, headers?: Record<string, string>): Promise<string> {
    const response = await this.http.get(url, headers ? { headers } : undefined);
    return response.text();
  }

  private async hiddenGenreTitles(): Promise<string[]> {
    return (await this.preferences.strings(PreferenceID.HiddenGenres)).map(genreTitle);
  }

  private async contentType(): Promise<string> {
    return this.preferences.text(PreferenceID.ContentType, "all");
  }

  private async settingsExcludedGenres(context?: SourceContext): Promise<string[]> {
    const excluded = await this.hiddenGenreTitles();
    if ((await this.contentType()) === "manga") excluded.push("Webtoons");
    excluded.push(...genresAboveRatingPolicy(context?.allowedContentRatings));
    return excluded;
  }

  private async sectionEnabled(sectionId: string): Promise<boolean> {
    return this.preferences.flag(sectionPreferenceKey(sectionId));
  }

  private async genres(): Promise<Option[]> {
    if (this.genreOptions) return this.genreOptions;
    try {
      const titles = parseGenrePanel(await this.fetchHtml(`${DOMAIN}/genre/all/`));
      if (titles.length > 0) {
        this.genreOptions = titles.map((title) => ({ id: genreIdFromTitle(title), title }));
        return this.genreOptions;
      }
    } catch (error) {
      if (error instanceof CloudflareError) throw error;
    }
    this.genreOptions = GENRE_OPTIONS;
    return this.genreOptions;
  }

  async getSortOptions(): Promise<SortOption[]> {
    return SORT_OPTIONS;
  }

  async getSearchForm(): Promise<SearchForm> {
    return buildSearchForm({
      header: "Filters",
      footer: "Filters apply to browsing. A text search is served by the site unfiltered.",
      fields: [
        SearchMultiPicker({
          id: FilterID.Statuses,
          title: "Status",
          options: STATUS_OPTIONS,
        }),
      ],
      tags: SearchExcludableMultiPicker({
        id: FilterID.Genres,
        title: "Genres",
        options: await this.genres(),
      }),
      tagsHeader: "Genres",
      sortHeader: "Sort",
    });
  }

  async getPreferenceMenu(): Promise<Form> {
    return buildPreferenceMenu(
      this.preferences,
      // Settings never send the reader to a challenge; the built-in list stands in until the
      // home page, which reads the same site, has passed it.
      buildSettingsSections(() => this.genres().catch(() => GENRE_OPTIONS)),
    );
  }

  async getSectionsForPage(_link: PageLink): Promise<PageSection[]> {
    const [enabled] = await Promise.all([
      Promise.all(DISCOVER_SECTIONS.map((section) => this.sectionEnabled(section.id))),
      this.ensureClearance(),
    ]);

    return toPageSections(DISCOVER_SECTIONS.filter((_, position) => enabled[position]));
  }

  async resolvePageSection(link: PageLink, sectionID: string): Promise<ResolvedPageSection> {
    const id = SECTION_ALIASES[sectionID] ?? sectionID;
    const spec = sectionById(DISCOVER_SECTIONS, id);
    const { results } = await this.loadSection(id, spec, 1, true, link.context);
    return { items: results };
  }

  async search(request: SearchRequest): Promise<PagedSearchResult> {
    const listId = request.listId ? (SECTION_ALIASES[request.listId] ?? request.listId) : undefined;
    if (listId) {
      const spec = sectionById(DISCOVER_SECTIONS, listId);
      if (spec) return this.loadSection(listId, spec, pageOf(request), false, request.context);
    }

    const page = pageOf(request);
    const query = request.query?.trim() ?? "";

    if (query) {
      const html = await this.fetchHtml(buildSearchUrl(query, page));
      return {
        results: await this.toHighlights(parseListings(html)),
        isLastPage: !hasNextPage(html),
      };
    }

    const filters = new FilterReader(request);
    const genres = filters.excludable(FilterID.Genres);
    const included = genres.included.map((id) => genreTitle(id));
    const excluded = genres.excluded.map((id) => genreTitle(id));

    if ((await this.contentType()) === "webtoons" && !included.includes("Webtoons")) {
      included.push("Webtoons");
    }

    const statuses = filters.options(FilterID.Statuses);

    const html = await this.fetchHtml(
      buildGenreBrowseUrl({
        included,
        excluded: [...excluded, ...(await this.settingsExcludedGenres(request.context))],
        page,
        sort: sortValue(resolveSortId(SORT_OPTIONS, request, SortID.Views)),
        ...(statuses.length > 0 ? { statuses } : {}),
      }),
    );

    return {
      results: await this.toHighlights(parseListings(html)),
      isLastPage: !hasNextPage(html),
    };
  }

  private async fetchDetail(contentId: string): Promise<string> {
    const cached = this.detailCache;
    if (cached && cached.contentId === contentId && Date.now() - cached.at < DETAIL_CACHE_MS) {
      return cached.html;
    }

    const html = await this.fetchHtml(absoluteUrl(contentId));
    this.detailCache = { contentId, html, at: Date.now() };
    return html;
  }

  async getContent(contentId: string): Promise<Content> {
    const html = await this.fetchDetail(contentId);
    const removeTitleVersion =
      (await this.preferences.get(PreferenceID.RemoveTitleVersion)) === true;

    const content = parseContent(html, contentId, { removeTitleVersion });
    const related = parseRelated(html);

    if (related.length === 0) return content;

    return {
      ...content,
      additionalInfo: [
        ...(content.additionalInfo ?? []),
        additionalInfo.highlights.section({
          id: "related",
          title: "You Might Also Like",
          hasMore: false,
          items: related.slice(0, 10).map((item) =>
            additionalInfo.highlights.item({
              type: AdditionalInfoType.Highlights,
              id: item.id,
              title: item.title,
              cover: item.cover,
              webUrl: absoluteUrl(item.id),
            }),
          ),
        }),
      ],
    };
  }

  async getChapters(contentId: string): Promise<Chapter[]> {
    const html = await this.fetchDetail(contentId);
    const hideRaws = (await this.preferences.get(PreferenceID.HideRaws)) === true;
    return parseChapters(html, { hideRaws });
  }

  async getChapterData(_contentId: string, chapterId: string): Promise<ChapterData> {
    const readerUrl = canonicalReaderUrl(absoluteUrl(chapterId));

    const cached = this.pageCache.get(readerUrl);
    if (cached && cached.length > 0) return { pages: cached };

    const pages = await this.loadChapterPages(readerUrl);
    if (pages.length === 0) throw new Error(`No pages found for chapter "${chapterId}"`);

    this.pageCache.set(readerUrl, pages);
    return { pages };
  }

  async handleURL(url: string): Promise<DeepLinkContext | null> {
    const match = /\/read-manga\/([^/?#]+)/i.exec(url);
    if (!match?.[1]) return null;

    const contentId = `/read-manga/${match[1]}/`;
    try {
      const content = await this.getContent(contentId);
      return {
        content: {
          id: contentId,
          title: content.title,
          cover: content.cover,
          ...(content.contentRating === undefined ? {} : { contentRating: content.contentRating }),
          webUrl: absoluteUrl(contentId),
        },
      };
    } catch (error) {
      if (error instanceof CloudflareError) throw error;
      return null;
    }
  }

  async shouldRedrawImage(url: string): Promise<BooleanState> {
    const key = this.descrambleKeys.get(stripFragment(url));
    if (!key) return { state: false };

    let release!: () => void;
    const ours = new Promise<void>((resolve) => {
      release = resolve;
      const timer = (globalThis as { setTimeout?: (fn: () => void, ms: number) => unknown })
        .setTimeout;
      timer?.(resolve, REDRAW_GATE_TIMEOUT_MS);
    });

    const ahead = this.redrawQueue;
    this.redrawQueue = ahead.then(() => ours);
    await ahead;

    this.pendingRedraw = key;
    this.releaseRedraw = release;
    return { state: true };
  }

  async redrawImageWithSize(size: CGSize): Promise<RedrawWithSizeCommand> {
    const key = this.pendingRedraw;
    this.pendingRedraw = undefined;
    this.releaseRedraw?.();
    this.releaseRedraw = undefined;

    if (!key) return { size, commands: [] };

    const cols = key.cols;
    const unitWidth = Math.floor(size.width / cols);
    const unitHeight = Math.floor(size.height / cols);
    if (unitWidth <= 0 || unitHeight <= 0) return { size, commands: [] };

    const commands: RedrawInstruction[] = [];
    for (let index = 0; index < cols * cols; index++) {
      const destinationIndex = key.order[index] ?? 0;

      const sourceRow = Math.floor(index / cols);
      const sourceColumn = index - sourceRow * cols;
      const destinationRow = Math.floor(destinationIndex / cols);
      const destinationColumn = destinationIndex - destinationRow * cols;

      commands.push({
        source: {
          origin: { x: sourceColumn * unitWidth, y: sourceRow * unitHeight },
          size: { width: unitWidth, height: unitHeight },
        },
        destination: {
          origin: { x: destinationColumn * unitWidth, y: destinationRow * unitHeight },
          size: { width: unitWidth, height: unitHeight },
        },
      });
    }

    return { size, commands };
  }

  private frontPage(): Promise<Record<string, Highlight[]>> {
    // By far the heaviest thing this source reads, for a hundred or so tiles across every row
    // but one, so the tiles are kept and the page is fetched again only once they are stale.
    return this.frontPageCache.get(async () => {
      const listings = parseFrontPage(await this.fetchHtml(`${DOMAIN}/`));
      // A page that arrived but did not parse must not be remembered: empty rows would then
      // stand for the whole lifetime rather than being retried.
      if (!listings["featured_manga"]?.length) throw new Error("the front page carried no rows");
      const rows = await Promise.all(
        Object.entries(listings).map(async ([id, items]) => {
          const genre = topGenre(id);
          return [
            id,
            await this.toHighlights(items, genre ? ratingForGenres([genre]) : undefined),
          ] as const;
        }),
      );
      return Object.fromEntries(rows);
    });
  }

  private async loadSection(
    sectionId: string,
    spec: DiscoverSection | undefined,
    page: number,
    capped = true,
    context?: SourceContext,
  ): Promise<PagedSearchResult> {
    const limit = capped ? spec?.limit : undefined;

    if (sectionId === "featured_manga") {
      // Featured has never failed on its own. Passing a Cloudflare challenge on from here is
      // what put one in front of the reader and broke the home page in 1.2.2, so a failure
      // stays an empty row.
      const featured = await this.frontPage()
        .then((rows) => rows[sectionId] ?? [])
        .catch(() => []);
      return { results: featured.slice(0, limit), isLastPage: true };
    }

    if (sectionId === "new_chapters") {
      const html = await this.fetchHtml(buildLatestUrl(page));
      const listings = await this.filterNewChapters(parseLatestUpdates(html), context);
      return {
        results: await this.toHighlights(listings, undefined, spec?.style),
        isLastPage: !hasNextPage(html),
      };
    }

    const genre = topGenre(sectionId);
    const excluded = await this.settingsExcludedGenres(context);
    if (genre && excluded.length === 0) {
      return { results: (await this.frontPage())[sectionId] ?? [], isLastPage: true };
    }

    // The front page names no genres on its Top 10s, so nothing can be hidden from them. The
    // genre's own list can leave genres out, which matters more here than the site's order.
    const included = genre ? [genre] : [];
    const html = await this.fetchHtml(
      buildGenreBrowseUrl({ included, excluded, page, sort: "comment_count" }),
    );
    const listings = parseListings(html).slice(0, limit);
    return {
      results: await this.toHighlights(listings, ratingForGenres(included), spec?.style),
      isLastPage: limit !== undefined || !hasNextPage(html),
    };
  }

  private async filterNewChapters(
    items: MangagoListing[],
    context?: SourceContext,
  ): Promise<MangagoListing[]> {
    const hidden = new Set(
      (await this.settingsExcludedGenres(context)).map((g) => g.toLowerCase()),
    );
    const webtoonsOnly = (await this.contentType()) === "webtoons";
    if (hidden.size === 0 && !webtoonsOnly) return items;

    return items.filter((item) => {
      const genres = (item.genres ?? []).map((genre) => genre.trim().toLowerCase());
      if (genres.some((genre) => hidden.has(genre))) return false;
      if (webtoonsOnly && !genres.includes("webtoons")) return false;
      return true;
    });
  }

  private async toHighlights(
    items: MangagoListing[],
    fallbackRating?: ContentRating,
    style = SectionStyle.Grid,
  ): Promise<Highlight[]> {
    return items.map(({ id, title, cover, subtitle, publishDate, genres = [] }) =>
      toHighlight(
        {
          id,
          title,
          cover,
          genres,
          chapters: newestOnly(subtitle),
          // Only the latest list says when, and when is what that row is about.
          ...(publishDate ? { rank: relativeTime(publishDate) } : {}),
          contentRating: genres.length
            ? ratingForGenres(genres)
            : (fallbackRating ?? ContentRating.SAFE),
        },
        style,
        absoluteUrl(id),
      ),
    );
  }

  private async resolveReaderPage(
    chapterUrl: string,
  ): Promise<{ html: string; loadedUrl: string }> {
    const canonical = canonicalReaderUrl(chapterUrl);
    const candidates = [canonical, ...buildNumericChapterUrls(canonical)].filter(
      (candidate, index, all) => all.indexOf(candidate) === index,
    );

    let cloudflare: unknown;
    for (const candidate of candidates) {
      try {
        const html = await this.fetchHtml(candidate);
        if (html.includes("imgsrcs")) return { html, loadedUrl: candidate };
      } catch (error) {
        if (error instanceof CloudflareError) cloudflare = error;
      }
    }

    if (cloudflare) throw cloudflare;
    throw new Error("No usable reader page for this chapter");
  }

  /**
   * The deobfuscated `chapter.js`, kept across launches.
   *
   * Every chapter of every title decodes through the same script, and deobfuscating it costs
   * a request and a pass over a few hundred kilobytes. The key is the script's own versioned
   * URL, so the site bumping its reader misses the stored copy rather than being served a
   * stale one — no expiry to choose, and none to get wrong.
   *
   * A stored value is validated before it is trusted: a truncated write, or one left by an
   * older shape of this source, would otherwise be a chapter that never opens again. For the
   * same reason only a validated decode is written back.
   */
  private async loadChapterJs(scriptUrl: string): Promise<string> {
    const cached = this.scriptCache.get(scriptUrl);
    if (cached) return cached;

    const storeKey = `${CHAPTER_JS_STORE_PREFIX}${scriptUrl}`;
    try {
      const stored = await ObjectStore.string(storeKey);
      if (stored && isUsableChapterJs(stored)) {
        this.scriptCache.set(scriptUrl, stored);
        return stored;
      }
    } catch {
      // Unreadable or written by an older shape: fetch it again rather than fail.
    }

    const script = sojsonV4Decode(await this.fetchHtml(scriptUrl));
    if (isUsableChapterJs(script)) {
      this.scriptCache.set(scriptUrl, script);
      await ObjectStore.set(storeKey, script).catch(() => undefined);
    }
    return script;
  }

  private async loadCrypto(html: string, loadedUrl: string): Promise<ReaderCrypto> {
    const src = parseChapterJsUrl(html);
    if (!src) throw new Error("Could not find chapter.js");

    const scriptUrl = resolveChapterJsUrl(src, loadedUrl);

    const script = await this.loadChapterJs(scriptUrl);

    const keyHex = parseHexEncodedVariable(script, "key");
    const ivHex = parseHexEncodedVariable(script, "iv");
    if (!keyHex) throw new Error("Could not find the AES key");
    if (!ivHex) throw new Error("Could not find the AES IV");

    return {
      script,
      key: decodeHex(keyHex),
      iv: decodeHex(ivHex),
      cols: parseDescrambleCols(script),
    };
  }

  private async loadChapterPages(chapterUrl: string): Promise<ChapterPage[]> {
    const { html, loadedUrl } = await this.resolveReaderPage(chapterUrl);

    const blob = parseImgsrcs(html);
    if (!blob) throw new Error("Could not read the chapter's image list");

    const crypto = await this.loadCrypto(html, loadedUrl);
    const first = await decodeImgsrcs(blob, crypto, true);
    const totalPages = parseTotalPages(html);

    const complete =
      first.length > 0 &&
      first.every((entry) => entry !== "") &&
      (totalPages === 0 || first.length >= totalPages);

    if (complete) return this.toPages(first, crypto);

    const template = parseCurlTemplate(html) ?? parsePcurlTemplate(html);
    if (totalPages <= 0 || !template) return this.toPages(first.filter(Boolean), crypto);

    const slots: string[] = Array.from({ length: totalPages }, () => "");
    const fill = (images: string[]): void => {
      for (let i = 0; i < images.length && i < totalPages; i++) {
        const url = images[i]?.trim();
        if (url && !slots[i]) slots[i] = url;
      }
    };
    fill(first);

    const windowSize = Math.max(1, first.filter(Boolean).length);
    for (let page = 1; page <= totalPages; page += windowSize) {
      if (slots[page - 1]) continue;
      try {
        const pageHtml = await this.fetchHtml(buildTemplatePageUrl(template, loadedUrl, page));
        const pageBlob = parseImgsrcs(pageHtml);
        if (pageBlob) fill(await decodeImgsrcs(pageBlob, crypto, true));
      } catch (error) {
        if (error instanceof CloudflareError) throw error;
      }
    }

    for (let page = 1; page <= totalPages; page++) {
      if (slots[page - 1]) continue;
      try {
        const pageHtml = await this.fetchHtml(buildTemplatePageUrl(template, loadedUrl, page));
        const pageBlob = parseImgsrcs(pageHtml);
        if (pageBlob) fill(await decodeImgsrcs(pageBlob, crypto, true));
      } catch (error) {
        if (error instanceof CloudflareError) throw error;
      }
    }

    return this.toPages(slots.filter(Boolean), crypto);
  }

  private async toPages(images: string[], crypto: ReaderCrypto): Promise<ChapterPage[]> {
    const resolved = images.map((image) => absoluteUrl(image));
    const scrambled = resolved.filter((url) => url.includes("cspiclink"));

    if (scrambled.length > 0 && crypto.cols > 0) {
      try {
        const keys = await deriveDescramblingKeys(crypto.script, scrambled);
        for (const [url, raw] of keys) {
          const key = parseDescrambleKey(raw, crypto.cols);
          if (key) this.descrambleKeys.set(stripFragment(url), key);
        }
      } catch {}
    }

    return resolved.map((url) => ({ url }));
  }
}

function stripFragment(url: string): string {
  const hash = url.indexOf("#");
  return hash >= 0 ? url.slice(0, hash) : url;
}

export { CONTENT_TYPE_OPTIONS };

export class Target extends MangagoSource {}
