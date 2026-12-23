/* SPDX-License-Identifier: GPL-3.0-or-later */

import { CloudflareError, HttpClient, type HttpResponse } from "@mana-app/types";

import {
  fallbackUnlessCloudflare,
  UrlBuilder,
  challengedUrl,
  isApiChallenge,
  withDefaults,
} from "../common/index.ts";
import {
  BASE_URL,
  BUILD_ID_TTL_MS,
  FALLBACK_BUILD_ID,
  PAYLOAD_TTL_MS,
  type BrowseResponse,
  type ChapterReaderResponse,
  type HomepageResponse,
  type SeriesDetailResponse,
  type SeriesListItem,
} from "./model.ts";
import { isNovel, pathOf } from "./parsers.ts";

type Cached<T> = { value: Promise<T>; at: number };

export class FlameComicsApi {
  private client: HttpClient | undefined;

  private buildId: string | undefined;
  private buildIdAt = 0;

  private home: Cached<HomepageResponse> | undefined;
  private browse: Cached<BrowseResponse> | undefined;

  private get http(): HttpClient {
    this.client ??= new HttpClient()
      .setRateLimit(3, 1000)
      .addRequestInterceptor((request) => {
        withDefaults(request.headers, { referer: `${BASE_URL}/` });
        return request;
      })
      .addResponseInterceptor(async (response) => {
        // The challenged URL is what the app opens for the reader; Cloudflare answers it
        // with the interstitial, and the clearance it mints covers the whole domain.
        if (await isApiChallenge(response)) {
          throw new CloudflareError(challengedUrl(response, BASE_URL));
        }
        return response;
      });
    return this.client;
  }

  private async fetchOk(url: string): Promise<HttpResponse> {
    const response = await this.http.get(url);
    if (response.status >= 400) {
      throw new Error(`Flame Comics rejected the request (HTTP ${response.status})`);
    }
    return response;
  }

  /** The front page's data names the build every other page's data is kept under. */
  private async fetchBuildId(): Promise<string> {
    if (!this.buildId || Date.now() - this.buildIdAt >= BUILD_ID_TTL_MS) {
      await this.fetchHome().catch((error: unknown) => fallbackUnlessCloudflare(error, undefined));
    }
    return this.buildId ?? FALLBACK_BUILD_ID;
  }

  /**
   * Fetches a `/_next/data/<build id>/…` payload, retrying once with a fresh build id
   * a redeploy rotates it and every stored id 404s at that moment.
   */
  private async fetchData(path: string, query?: Record<string, string>): Promise<HttpResponse> {
    const attempt = (buildId: string): Promise<HttpResponse> => {
      const url = new UrlBuilder(BASE_URL).addPathComponent("_next").addPathComponent("data");
      url.addPathComponent(buildId);
      for (const segment of `${path}.json`.split("/")) url.addPathComponent(segment);
      for (const [key, value] of Object.entries(query ?? {})) url.setQueryItem(key, value);
      return this.fetchOk(url.build());
    };

    const current = await this.fetchBuildId();
    try {
      return await attempt(current);
    } catch (error) {
      if (error instanceof CloudflareError) throw error;

      this.buildId = undefined;
      this.home = undefined;
      const refreshed = await this.fetchBuildId();
      if (refreshed === current) throw error;
      return attempt(refreshed);
    }
  }

  private cached<T>(slot: Cached<T> | undefined, load: () => Promise<T>): Cached<T> {
    if (slot && Date.now() - slot.at < PAYLOAD_TTL_MS) return slot;
    const value = load();
    return { value, at: Date.now() };
  }

  /** The front page itself carries every home row, so the whole page costs a single request. */
  async fetchHome(): Promise<HomepageResponse> {
    this.home = this.cached(this.home, () =>
      this.readHome().catch((error: unknown) => {
        this.home = undefined;
        throw error;
      }),
    );
    return this.home.value;
  }

  private async readHome(): Promise<HomepageResponse> {
    const html = await (await this.fetchOk(`${BASE_URL}/`)).text();
    const data = /<script id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/.exec(html)?.[1];
    if (!data) throw new Error("Flame Comics sent its front page without its data");
    const { buildId, props } = JSON.parse(data) as { buildId: string; props: HomepageResponse };
    this.buildId = buildId;
    this.buildIdAt = Date.now();
    return props;
  }

  /** The site has no search endpoint; browse returns every series and is filtered here. */
  async fetchBrowse(): Promise<BrowseResponse> {
    this.browse = this.cached(this.browse, () =>
      this.fetchData("browse")
        .then((response) => response.json<BrowseResponse>())
        .catch((error: unknown) => {
          this.browse = undefined;
          throw error;
        }),
    );
    return this.browse.value;
  }

  async fetchTitle(id: string): Promise<SeriesDetailResponse> {
    const response = await this.fetchData(pathOf(id), { id: id.replace("novel/", "") });
    return response.json<SeriesDetailResponse>();
  }

  /** The answer comes with it, for a novel's chapter to be handed over in. */
  async fetchChapter(id: string, token: string) {
    const query = { id: id.replace("novel/", ""), token };
    const response = await this.fetchData(`${pathOf(id)}/${token}`, query);
    const { pageProps } = await response.json<ChapterReaderResponse>();
    return { response, chapter: pageProps.chapter };
  }

  /**
   * The recommendations come from a plain API route rather than a page payload, so this one
   * carries no build id and survives a redeploy untouched.
   */
  async fetchSimilar(id: string, limit: number): Promise<SeriesListItem[]> {
    const url = new UrlBuilder(BASE_URL)
      .addPathComponent("api")
      .addPathComponent("similar")
      .setQueryItem("id", id.replace("novel/", ""))
      .setQueryItem("type", isNovel(id) ? "novel" : "series")
      .setQueryItem("limit", limit)
      .build();

    const parsed: unknown = await (await this.fetchOk(url)).json();
    return Array.isArray(parsed) ? (parsed as SeriesListItem[]) : [];
  }
}
