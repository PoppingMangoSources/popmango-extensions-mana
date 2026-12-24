/* SPDX-License-Identifier: GPL-3.0-or-later */

import { CloudflareError, HttpClient, type HttpResponse } from "@mana-app/types";

import {
  ACCEPT_LANGUAGE,
  challengedUrl,
  isApiChallenge,
  withDefaults,
  withQuery,
} from "../common/index.ts";
import {
  API_URL,
  BASE_URL,
  ContentKind,
  type ContentKindId,
  type NovelChapterResponse,
  PAGE_SIZE,
  SortID,
  type BannerResponse,
  type ChapterListResponse,
  type ChapterPagesResponse,
  type GenreResponse,
  type PopularPeriod,
  type Series,
  type SeriesQuery,
  type SeriesResponse,
} from "./model.ts";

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

export class StoneScapeApi {
  private client: HttpClient | undefined;
  // The home page fires every row at once; identical calls in flight share one response.
  private readonly inFlight = new Map<string, Promise<unknown>>();

  private get http(): HttpClient {
    this.client ??= new HttpClient()
      .setRateLimit(5, 1000)
      .addRequestInterceptor((request) => {
        withDefaults(request.headers, {
          origin: BASE_URL,
          referer: `${BASE_URL}/`,
          accept: "application/json, text/plain, */*",
          "accept-language": ACCEPT_LANGUAGE,
        });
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

  private async get<T>(url: string): Promise<T> {
    const running = this.inFlight.get(url) as Promise<T> | undefined;
    if (running) return running;

    const request = (async () => {
      const response = await this.http.get(url);
      const body = await response.text();

      if (response.status >= 400) {
        const stated = errorMessage(body);
        throw new Error(
          stated
            ? `StoneScape rejected the request: ${stated} (HTTP ${response.status})`
            : `StoneScape rejected the request (HTTP ${response.status})`,
        );
      }

      try {
        return JSON.parse(body) as T;
      } catch {
        throw new Error(`StoneScape returned a response that was not JSON: ${url}`);
      }
    })().finally(() => {
      if (this.inFlight.get(url) === request) this.inFlight.delete(url);
    });

    this.inFlight.set(url, request);
    return request;
  }

  seriesUrl(query: SeriesQuery): string {
    return withQuery(`${API_URL}/series`, {
      page: query.page,
      limit: query.limit ?? PAGE_SIZE,
      // Left out, the site searches its comics and its novels together.
      contentType: query.kind,
      genres: query.genres?.length ? query.genres.join(",") : undefined,
      status: query.status,
      search: query.search,
      // `latest` is the site's own default and it rejects nothing by omitting it.
      sort: query.sort === SortID.Latest ? undefined : query.sort,
    });
  }

  fetchSeries(query: SeriesQuery): Promise<SeriesResponse> {
    return this.get<SeriesResponse>(this.seriesUrl(query));
  }

  fetchPopular(
    period: PopularPeriod,
    limit: number,
    page = 1,
    kind: ContentKindId = ContentKind.Comic,
  ): Promise<SeriesResponse> {
    return this.get<SeriesResponse>(
      withQuery(`${API_URL}/series/popular`, { page, period, contentType: kind, limit }),
    );
  }

  fetchBanner(kind: ContentKindId = ContentKind.Comic): Promise<BannerResponse> {
    return this.get<BannerResponse>(
      `${API_URL}/${kind === ContentKind.Novel ? "novel-banner-config" : "banner-config"}`,
    );
  }

  /**
   * A novel chapter's text, with the response it came in: the book reader is handed that
   * response with its body swapped for the finished document. The API finds the chapter by
   * its number, not its id.
   */
  async fetchNovelChapter(
    slug: string,
    chapterNumber: string,
  ): Promise<{ response: HttpResponse; chapter: NovelChapterResponse }> {
    const response = await this.http.get(
      `${API_URL}/series/by-slug/${encodeURIComponent(slug)}/chapters/${encodeURIComponent(chapterNumber)}/novel-content`,
    );
    const body = await response.text();
    if (response.status >= 400) {
      const stated = errorMessage(body);
      throw new Error(
        stated
          ? `StoneScape rejected the request: ${stated} (HTTP ${response.status})`
          : `StoneScape rejected the request (HTTP ${response.status})`,
      );
    }
    try {
      return { response, chapter: JSON.parse(body) as NovelChapterResponse };
    } catch {
      throw new Error("StoneScape returned a chapter that was not JSON.");
    }
  }

  fetchGenres(): Promise<GenreResponse> {
    return this.get<GenreResponse>(`${API_URL}/genres`);
  }

  fetchSeriesDetails(slug: string): Promise<Series> {
    return this.get<Series>(`${API_URL}/series/by-slug/${encodeURIComponent(slug)}`);
  }

  fetchChapters(slug: string): Promise<ChapterListResponse> {
    return this.get<ChapterListResponse>(
      `${API_URL}/series/by-slug/${encodeURIComponent(slug)}/chapters`,
    );
  }

  fetchChapterPages(chapterId: string): Promise<ChapterPagesResponse> {
    return this.get<ChapterPagesResponse>(
      `${API_URL}/chapters/${encodeURIComponent(chapterId)}/pages`,
    );
  }
}
