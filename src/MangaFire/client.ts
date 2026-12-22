/* SPDX-License-Identifier: GPL-3.0-or-later */

import { CloudflareError, HttpClient } from "@mana-app/types";

import {
  ACCEPT_LANGUAGE,
  HTML_ACCEPT,
  TimedCache,
  challengedUrl,
  isApiChallenge,
  withDefaults,
} from "../common/index.ts";
import {
  API_PATH,
  BASE_URL,
  CHAPTER_PAGE_SIZE,
  PAGE_SIZE,
  type ApiList,
  type ChapterItem,
  type DetailsResponse,
  type PagesResponse,
  type TagsResponse,
  type TitleItem,
  type VolumeItem,
} from "./model.ts";
import { readBody, readSiteKeys, sign, type QueryParam, type SiteKeys } from "./vrf.ts";

/** The site says when its keys are retired, so this only bounds a copy nobody asked about. */
const KEYS_LIFETIME_MS = 30 * 24 * 60 * 60_000;

/** Surfaces the API's own error text instead of a bare status code. */
function errorMessage(body: string): string | undefined {
  let parsed: unknown;
  try {
    parsed = JSON.parse(body);
  } catch {
    return undefined;
  }

  if (typeof parsed === "object" && parsed !== null && !Array.isArray(parsed)) {
    const record = parsed as Record<string, unknown>;
    for (const field of ["message", "error"]) {
      const value = record[field];
      if (typeof value === "string" && value) return value;
    }
  }
  return undefined;
}

/**
 * Escapes the marks `encodeURIComponent` leaves alone too. A URL parser may escape some of them
 * on the way out, and a query that changes after it was signed is refused.
 */
function encode(value: string): string {
  return encodeURIComponent(value).replace(
    /[!'()*]/g,
    (mark) => `%${mark.charCodeAt(0).toString(16).toUpperCase()}`,
  );
}

/** `with_total` is what makes the site report the last page, so the rest can load together. */
function listParams(language: string, page: number): QueryParam[] {
  return [
    ["language", language],
    ["order", "desc"],
    ["page", String(page)],
    ["limit", String(CHAPTER_PAGE_SIZE)],
    ["with_total", "1"],
  ];
}

export type TitleQuery = {
  page: number;
  keyword?: string | undefined;
  order?: string | undefined;
  params?: readonly QueryParam[] | undefined;
};

export class MangaFireApi {
  private client: HttpClient | undefined;
  // The home page fires every row at once; identical calls in flight share one response.
  private readonly inFlight = new Map<string, Promise<unknown>>();
  // Stored, so a launch after the first signs its requests without opening a WebView.
  private readonly keys = new TimedCache<SiteKeys>("mangafire.keys", KEYS_LIFETIME_MS);

  private get http(): HttpClient {
    this.client ??= new HttpClient()
      .setRateLimit(3, 1000)
      .addRequestInterceptor((request) => {
        withDefaults(request.headers, {
          referer: `${BASE_URL}/`,
          accept: "application/json",
          "accept-language": ACCEPT_LANGUAGE,
        });
        return request;
      })
      .addResponseInterceptor(async (response) => {
        // This API also refuses a retired key, which no challenge page can help with, so a
        // refusal is only a challenge when Cloudflare wrote it.
        if (await isApiChallenge(response)) {
          throw new CloudflareError(challengedUrl(response, BASE_URL));
        }
        return response;
      });
    return this.client;
  }

  private loadKeys = async (): Promise<SiteKeys> => {
    const home = await this.http.get(`${BASE_URL}/`, { headers: { accept: HTML_ACCEPT } });
    return readSiteKeys(BASE_URL, await home.requireOk().text());
  };

  /** Drops keys the site retired, unless another request already replaced them. */
  private async retire(used: SiteKeys): Promise<void> {
    const current = await this.keys.get(this.loadKeys);
    if (current.sign === used.sign) await this.keys.clear();
  }

  private async request<T>(target: string): Promise<T> {
    for (let attempt = 0; ; attempt++) {
      const keys = await this.keys.get(this.loadKeys);
      const vrf = `${target.includes("?") ? "&" : "?"}vrf=${sign(target, keys)}`;
      const response = await this.http.get(`${BASE_URL}${target}${vrf}`);
      const body = await readBody(response, keys);

      if (response.status === 403 && body.includes('"key_retired"') && attempt === 0) {
        await this.retire(keys);
        continue;
      }
      // The site's own puzzle, which a reader solves on the page like any other challenge.
      if (response.status === 403 && body.includes('"captcha_required"')) {
        throw new CloudflareError(BASE_URL);
      }
      if (response.status >= 400) {
        const stated = errorMessage(body);
        throw new Error(
          stated
            ? `MangaFire rejected the request: ${stated} (HTTP ${response.status})`
            : `MangaFire rejected the request (HTTP ${response.status})`,
        );
      }

      try {
        return JSON.parse(body) as T;
      } catch {
        throw new Error(`MangaFire returned a response that was not JSON: ${target}`);
      }
    }
  }

  private get<T>(path: string, params: readonly QueryParam[] = []): Promise<T> {
    const query = params.map(([key, value]) => `${encode(key)}=${encode(value)}`).join("&");
    const target = `${API_PATH}${path}${query ? `?${query}` : ""}`;

    const running = this.inFlight.get(target) as Promise<T> | undefined;
    if (running) return running;

    const request = this.request<T>(target).finally(() => {
      if (this.inFlight.get(target) === request) this.inFlight.delete(target);
    });
    this.inFlight.set(target, request);
    return request;
  }

  fetchTitles(query: TitleQuery): Promise<ApiList<TitleItem>> {
    const params: QueryParam[] = [
      ["page", String(query.page)],
      ["limit", String(PAGE_SIZE)],
      ...(query.params ?? []),
    ];
    if (query.keyword) params.push(["keyword", query.keyword]);
    if (query.order) {
      const [key, direction] = query.order.split(":");
      params.push([`order[${key}]`, direction ?? "desc"]);
    }

    return this.get<ApiList<TitleItem>>("/titles", params);
  }

  fetchDetails(id: string): Promise<DetailsResponse> {
    return this.get<DetailsResponse>(`/titles/${id}`);
  }

  fetchChapters(id: string, language: string, page: number): Promise<ApiList<ChapterItem>> {
    return this.get<ApiList<ChapterItem>>(`/titles/${id}/chapters`, listParams(language, page));
  }

  fetchVolumes(id: string, language: string, page: number): Promise<ApiList<VolumeItem>> {
    return this.get<ApiList<VolumeItem>>(`/titles/${id}/volumes`, listParams(language, page));
  }

  fetchPages(chapterId: string): Promise<PagesResponse> {
    return this.get<PagesResponse>(`/chapters/${chapterId}`);
  }

  fetchVolumePages(volumeId: string): Promise<PagesResponse> {
    return this.get<PagesResponse>(`/volumes/${volumeId}`);
  }

  /** Names are searched as tags; an author filter has to become an id before it is used. */
  fetchTags(keyword: string): Promise<TagsResponse> {
    return this.get<TagsResponse>("/tags", [["keyword", keyword]]);
  }
}
