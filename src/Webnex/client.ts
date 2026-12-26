/* SPDX-License-Identifier: GPL-3.0-or-later */

import { CloudflareError, type HttpClient, type HttpResponse } from "@mana-app/types";

import {
  HTML_ACCEPT,
  buildClient,
  challengeAtRoot,
  isChallengePage,
  withQuery,
  type QueryParams,
} from "../common/index.ts";
import { KeptPage } from "../common/kept-page.ts";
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
import { flightOf } from "./parsers.ts";
import { askPages, openPageList, type PageAnswer } from "./reader.ts";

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
  // Reused while the host keeps it open, and opened again on the site once it has closed it.
  private readonly reader = new KeptPage(`${BASE_URL}/robots.txt`);

  private get http(): HttpClient {
    this.client ??= buildClient({
      baseUrl: BASE_URL,
      requests: 6,
      interval: 1,
    });
    return this.client;
  }

  /** What the site serves to its own scripts rather than as a page. */
  private async data(url: string, headers: Record<string, string>): Promise<HttpResponse> {
    try {
      return await this.http.get(url, { headers });
    } catch (error) {
      throw challengeAtRoot(error, BASE_URL);
    }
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

  /** A title's page, which has its details and its newest chapters. Kept for a moment. */
  async title(id: string): Promise<string> {
    const url = titleUrl(id);
    const { recent } = this;
    if (recent?.url === url && Date.now() - recent.at < PAGE_CACHE_MS) return recent.html;
    const html = await this.page(url);
    this.recent = { url, at: Date.now(), html };
    return html;
  }

  /**
   * The data of a further page of a title's chapters, without the markup. The site redirects
   * a request that has the header and not the parameter.
   */
  async chapterPage(id: string, page: number): Promise<string> {
    const url = `${titleUrl(id)}?page=${page}`;
    const response = await this.data(`${url}&_rsc=`, { accept: "*/*", rsc: "1" });
    const data = await response.text();
    // A title put behind the cookie page has no rows here; its full page is opened past it.
    return data.includes('"ch-row"') ? data : flightOf(await this.page(url));
  }

  chapter(id: string): Promise<string> {
    return this.page(chapterUrl(id));
  }

  /** A chapter's pages, asked for in a WebView as the site's reader asks for them. */
  async pages(id: string): Promise<string[]> {
    const path = `/read/${id}`;
    const { status, body } = JSON.parse(await this.reader.run(askPages, path)) as {
      status: number;
      body: string;
    };
    if (isChallengePage(body)) throw new CloudflareError(`${BASE_URL}/`);
    let answer: PageAnswer = {};
    try {
      answer = JSON.parse(body) as PageAnswer;
    } catch {
      // A page of markup rather than the list: said below by its status.
    }
    if (status !== 200) {
      throw new Error(
        answer.message || `Webnex did not give this chapter's pages (HTTP ${status}).`,
      );
    }
    const pages = openPageList(answer, path);
    if (pages.length === 0) {
      throw new Error(answer.message || "Webnex returned no pages for this chapter.");
    }
    return pages;
  }
}
