/* SPDX-License-Identifier: GPL-3.0-or-later */

import type { HttpClient } from "@mana-app/types";

import { HTML_ACCEPT, buildClient, withQuery, type QueryParams } from "../common/index.ts";
import {
  BASE_URL,
  PAGE_CACHE_MS,
  RATING_OPTIONS,
  TYPE_OPTIONS,
  chapterUrl,
  titleUrl,
  type Catalogue,
  type PopularPeriod,
} from "./model.ts";
import { parseReader } from "./parsers.ts";

/** The highest rating chosen, which the site shows everything up to. */
export function ceilingOf(ratings: readonly string[]): string {
  return [...RATING_OPTIONS].reverse().find((option) => ratings.includes(option.id))?.id ?? "safe";
}

/** The site keeps a visitor's content settings in cookies rather than in the address. */
function catalogueCookie({ ratings, types, hiddenGenres }: Catalogue): string {
  const hidden = TYPE_OPTIONS.map((option) => option.id).filter((id) => !types.includes(id));
  return [
    `content-rating=${ceilingOf(ratings)}`,
    `hide-types=${encodeURIComponent(hidden.join(","))}`,
    `hide-genres=${encodeURIComponent(JSON.stringify(hiddenGenres))}`,
  ].join("; ");
}

/**
 * The site's gates set their cookie from an inline script, never from a header. The page's
 * theme script sets one of its own, so the name is what picks the right one out.
 */
function scriptCookie(html: string): string | undefined {
  return /document\.cookie[^<]*?"(wnx_[^"=;]*=[^";]+)/.exec(html)?.[1];
}

export class WebnexApi {
  private client: HttpClient | undefined;
  private readonly inFlight = new Map<string, Promise<string>>();
  private recent: { url: string; at: number; html: string } | undefined;

  private get http(): HttpClient {
    this.client ??= buildClient({
      baseUrl: BASE_URL,
      requests: 6,
      interval: 1,
    });
    return this.client;
  }

  /** Identical requests in flight share one answer. */
  private page(url: string, cookie?: string): Promise<string> {
    const key = `${url}\n${cookie ?? ""}`;
    let running = this.inFlight.get(key);
    if (!running) {
      running = this.read(url, cookie).finally(() => this.inFlight.delete(key));
      this.inFlight.set(key, running);
    }
    return running;
  }

  private async read(url: string, cookie?: string): Promise<string> {
    const get = async (value?: string) =>
      (
        await this.http.get(url, {
          headers: { accept: HTML_ACCEPT, ...(value ? { cookie: value } : {}) },
        })
      ).text();
    const html = await get(cookie);
    if (!/<title>\s*Opening series/i.test(html)) return html;
    // A title can be put behind a page that sets a cookie and loads it again.
    const opened = scriptCookie(html);
    if (!opened) throw new Error("Webnex did not open this series.");
    return get([cookie, opened].filter(Boolean).join("; "));
  }

  home(catalogue: Catalogue, period: PopularPeriod): Promise<string> {
    // This week is the page without the parameter, which is how the site links it.
    const popular = period === "week" ? undefined : period;
    return this.page(withQuery(`${BASE_URL}/`, { popular }), catalogueCookie(catalogue));
  }

  browse(catalogue: Catalogue, params: QueryParams, page: number): Promise<string> {
    const { ratings, types } = catalogue;
    return this.page(
      withQuery(`${BASE_URL}/browse`, {
        kind: types.length < TYPE_OPTIONS.length ? types : undefined,
        rated: ratings,
        rating: ceilingOf(ratings),
        ...params,
        page: page > 1 ? page : undefined,
      }),
      catalogueCookie(catalogue),
    );
  }

  shelves(catalogue: Catalogue, slug: string, page: number): Promise<string> {
    return this.page(
      withQuery(`${BASE_URL}/shelves${slug ? `/${slug}` : ""}`, {
        page: page > 1 ? page : undefined,
      }),
      catalogueCookie(catalogue),
    );
  }

  /** A title's page, or a further page of its chapters. The first is kept for a moment. */
  async title(id: string, page = 1): Promise<string> {
    const url = withQuery(titleUrl(id), { page: page > 1 ? page : undefined });
    const { recent } = this;
    if (recent?.url === url && Date.now() - recent.at < PAGE_CACHE_MS) return recent.html;
    const html = await this.page(url);
    if (page === 1) this.recent = { url, at: Date.now(), html };
    return html;
  }

  chapter(id: string): Promise<string> {
    return this.page(chapterUrl(id));
  }

  /** The page list answers only with the cookie the chapter's own page sets, and its referer. */
  async pages(id: string): Promise<string[]> {
    const html = await this.chapter(id);
    const { pagesUrl, message } = parseReader(html);
    if (!pagesUrl) throw new Error(message || "Webnex did not give this chapter's pages.");
    const cookie = scriptCookie(html);
    if (!cookie) throw new Error("Webnex did not open this chapter.");
    const response = await this.http.get(`${BASE_URL}${pagesUrl}`, {
      headers: { accept: "application/json", cookie, referer: chapterUrl(id) },
    });
    const data = await response.json<{ pages?: string[]; message?: string }>();
    if (!data.pages?.length) {
      throw new Error(data.message || "Webnex returned no pages for this chapter.");
    }
    return data.pages;
  }
}
