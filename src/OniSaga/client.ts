/* SPDX-License-Identifier: GPL-3.0-or-later */

import {
  Body,
  CloudflareError,
  RequestOrigin,
  type HttpBody,
  type HttpClient,
  type HttpResponse,
  type JsonValue,
} from "@mana-app/types";

import { IMAGE_ACCEPT, buildClient, imageClient, resolveUrl } from "../common/index.ts";
import {
  BASE_URL,
  MAX_LANGUAGES,
  MAX_TERMS,
  MEDIA_URL,
  PAGE_SIZE,
  TITLE_CACHE_MS,
  originsOf,
  type BrowseAnswer,
  type BrowseFilters,
  type Catalogue,
  type HomeAnswer,
  type ReaderPage,
  type Scope,
  type Terms,
  type TitleAnswer,
  type Work,
} from "./model.ts";

/** How many listings keep their place, so that scrolling one leaves the others where they were. */
const MAX_LISTINGS = 16;

/** Seconds before a page's link runs out at which it counts as run out. */
const EXPIRY_MARGIN = 30;

function limited({ include, exclude }: Terms): Terms | undefined {
  const wanted = [...new Set(include)].slice(0, MAX_TERMS);
  const unwanted = [...new Set(exclude)]
    .filter((term) => !wanted.includes(term))
    .slice(0, MAX_TERMS);
  return wanted.length + unwanted.length > 0 ? { include: wanted, exclude: unwanted } : undefined;
}

const filled = (list: string[] | undefined) => (list?.length ? list : undefined);

/** A search as the site's API takes it. What is undefined is left out of the request. */
function browseInput(catalogue: Catalogue, filters: BrowseFilters, limit: number) {
  const none: Terms = { include: [], exclude: [] };
  const genres = filters.genres ?? none;
  return {
    q: filters.q || undefined,
    origin: originsOf(filters.types ?? catalogue.types),
    form: filled(filters.form),
    status: filled(filters.status),
    demographic: filled(filters.demographic),
    ratings: catalogue.ratings,
    languages: catalogue.languages.slice(0, MAX_LANGUAGES),
    genres: limited({
      include: genres.include,
      exclude: [...genres.exclude, ...catalogue.hiddenGenres],
    }),
    themes: limited(filters.themes ?? none),
    tags: limited(filters.tags ?? none),
    year: filters.year,
    readable: filters.readable || undefined,
    // Nothing is a match without a query.
    sort: filters.sort === "relevance" && !filters.q ? "updated" : filters.sort,
    limit,
  };
}

/** The media host serves only what it marks `p=sg`; the main host has the age cookie for the rest. */
export function mediaUrl(url: string): string {
  const absolute = resolveUrl(url, BASE_URL);
  return /[?&]p=sg(?:&|$)/.test(absolute) ? absolute : absolute.replace(MEDIA_URL, BASE_URL);
}

function hasExpired(url: string): boolean {
  const expiry = Number(/[?&]e=(\d+)/.exec(url)?.[1] ?? Number.NaN);
  return Date.now() / 1000 + EXPIRY_MARGIN >= expiry;
}

export class OniSagaApi {
  private client: HttpClient | undefined;
  private imageHttp: HttpClient | undefined;
  private readonly inFlight = new Map<string, Promise<unknown>>();
  private readonly cursors = new Map<string, string[]>();
  private recent: { slug: string; at: number; answer: TitleAnswer } | undefined;
  private confirmed: Promise<void> | undefined;
  /** The new links of the last chapter whose own ran out, by page. */
  private renewed = new Map<string, string>();

  constructor(private readonly isAdult: () => Promise<boolean>) {}

  private get http(): HttpClient {
    this.client ??= buildClient({
      baseUrl: BASE_URL,
      requests: 3,
      interval: 1,
      accept: "application/json",
      statusValidator: () => true,
    });
    return this.client;
  }

  /**
   * Covers and pages. The site's own reader asks once more for a page that is not found, and
   * often gets it.
   */
  get images(): HttpClient {
    this.imageHttp ??= imageClient({ referer: `${BASE_URL}/`, accept: IMAGE_ACCEPT })
      .addRequestInterceptor(async (request, context) => {
        if (context.origin === RequestOrigin.Page) request.url = await this.freshPage(request.url);
        return request;
      })
      .setRetry({
        maxRetries: 2,
        shouldRetry: ({ outcome, retriesUsed }) =>
          "status" in outcome
            ? [429, 502, 503, 504].includes(outcome.status) ||
              (outcome.status === 404 && retriesUsed === 0)
            : true,
      });
    return this.imageHttp;
  }

  /** The API only takes a POST, and a challenge can only be passed on a page that loads. */
  private async post(path: string, body: HttpBody): Promise<HttpResponse> {
    try {
      return await this.http.post(`${BASE_URL}${path}`, body);
    } catch (error) {
      throw error instanceof CloudflareError ? new CloudflareError(`${BASE_URL}/`) : error;
    }
  }

  /** The answer the site's own 18+ prompt sends. It keeps it in a cookie for half a year. */
  private confirmAge(): Promise<void> {
    this.confirmed ??= (async () => {
      const response = await this.post(
        "/api/age-confirmation",
        Body.form({ action: "confirm", next: "/robots.txt" }),
      );
      if (!response.ok) throw new Error("OniSaga did not accept the 18+ confirmation.");
    })().catch((error: unknown) => {
      this.confirmed = undefined;
      throw error;
    });
    return this.confirmed;
  }

  /** Identical requests in flight share one answer. */
  private call<T>(method: string, input: Record<string, unknown>): Promise<T> {
    const key = `${method}\n${JSON.stringify(input)}`;
    let running = this.inFlight.get(key) as Promise<T> | undefined;
    if (!running) {
      running = this.send<T>(method, input).finally(() => this.inFlight.delete(key));
      this.inFlight.set(key, running);
    }
    return running;
  }

  private async send<T>(method: string, input: Record<string, unknown>): Promise<T> {
    const adult = await this.isAdult();
    if (adult) await this.confirmAge();
    const response = await this.post(`/api/rpc/${method}`, Body.json({ json: input as JsonValue }));
    if (response.ok) return (await response.json<{ json: T }>()).json;

    // A title for adults answers a reader who has not confirmed their age like a missing one.
    if (!adult && !method.startsWith("catalog/") && [403, 404].includes(response.status)) {
      throw new Error(
        "OniSaga did not open this. If it is rated 18+, choose 18+ under Content Rating in the source's settings.",
      );
    }
    const problem = await response
      .json<{ error?: { message?: string } }>()
      .then((answer) => answer.error?.message)
      .catch(() => undefined);
    throw new Error(problem || `OniSaga returned HTTP ${response.status}.`);
  }

  home(): Promise<HomeAnswer> {
    return this.call("catalog/home", {});
  }

  /**
   * One page of a listing. The API goes from page to page only by the cursor the last one gave,
   * so a page asked for out of turn is walked to from the nearest one known.
   */
  async browse(
    catalogue: Catalogue,
    filters: BrowseFilters,
    page: number,
    limit = PAGE_SIZE,
  ): Promise<{ works: Work[]; isLastPage: boolean }> {
    const input = browseInput(catalogue, filters, limit);
    const listing = JSON.stringify(input);
    const cursors = this.cursors.get(listing) ?? [];
    this.cursors.delete(listing);
    this.cursors.set(listing, cursors);
    if (this.cursors.size > MAX_LISTINGS) {
      this.cursors.delete(this.cursors.keys().next().value as string);
    }

    // `cursors[n]` opens page n + 2.
    for (let at = Math.min(page, cursors.length + 1); ; at++) {
      const cursor = cursors[at - 2];
      const answer = await this.call<BrowseAnswer>("catalog/browse", {
        ...input,
        ...(cursor ? { cursor } : {}),
      });
      if (answer.nextCursor) cursors[at - 1] = answer.nextCursor;
      if (at === page) return { works: answer.items, isLastPage: !answer.nextCursor };
      if (!answer.nextCursor) return { works: [], isLastPage: true };
    }
  }

  /** A title's details with the first page of its chapters. The default one is kept for a moment. */
  async title(slug: string, scope?: Scope, cursor?: string): Promise<TitleAnswer> {
    const { recent } = this;
    if (!scope && recent?.slug === slug && Date.now() - recent.at < TITLE_CACHE_MS) {
      return recent.answer;
    }
    const answer = await this.call<TitleAnswer>("account/titleView", {
      slug,
      ...(scope ? { lang: scope.language, stream: scope.streamId } : {}),
      chapters: "all",
      order: "desc",
      ...(cursor ? { cc: cursor } : {}),
    });
    if (!scope) this.recent = { slug, at: Date.now(), answer };
    return answer;
  }

  /** What the title's Related tab lists. */
  async related(slug: string): Promise<Work[]> {
    const { model } = await this.call<TitleAnswer>("account/titleView", { slug, tab: "related" });
    return [...(model.detail.relations ?? []), ...(model.related?.items ?? [])];
  }

  async pages(releaseId: string): Promise<ReaderPage[]> {
    const { manifest } = await this.call<{ manifest?: { pages?: ReaderPage[] } | null }>(
      "reader/bootstrap",
      { releaseId },
    );
    return (manifest?.pages ?? []).map(({ assetId, url }) => ({ assetId, url: mediaUrl(url) }));
  }

  /**
   * A page's link that still works. The site signs each for half an hour at most, and the app
   * keeps a chapter's list for as long as it is open.
   */
  private async freshPage(url: string): Promise<string> {
    if (!hasExpired(url)) return url;
    const assetId = /\/api\/media\/([^/?]+)/.exec(url)?.[1] ?? "";
    const releaseId = /[?&]r=(\w+)/.exec(url)?.[1];
    const known = this.renewed.get(assetId);
    if (known && !hasExpired(known)) return known;
    if (!releaseId) return url;
    const pages = await this.pages(releaseId);
    this.renewed = new Map(pages.map((page) => [page.assetId, page.url]));
    return this.renewed.get(assetId) ?? url;
  }
}
