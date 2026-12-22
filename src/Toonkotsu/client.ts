/* SPDX-License-Identifier: GPL-3.0-or-later */

import { CloudflareError, type HttpClient } from "@mana-app/types";

import { buildClient, withQuery, type QueryParams } from "../common/index.ts";
import { BASE_URL } from "./model.ts";

/** Ids from before the site's rework; the site still redirects them to the new ones. */
const OLD_ID = /^[a-z][0-9a-z]{4}$/;

/**
 * The cookie the site's pages want. Without it they answer 200 with a script that sets it and
 * reloads, and nothing of the page; the API does not ask for it.
 */
const PAGE_COOKIE = "tkv=1";

export class ToonkotsuApi {
  private client: HttpClient | undefined;
  private readonly inFlight = new Map<string, Promise<unknown>>();
  private readonly moved = new Map<string, Promise<string>>();

  private get http(): HttpClient {
    this.client ??= buildClient({ baseUrl: BASE_URL, requests: 8, json: true, sendOrigin: false });
    return this.client;
  }

  /** The API cannot draw the interstitial, so a challenge is handed over on the front page. */
  private async request<T>(run: () => Promise<T>): Promise<T> {
    try {
      return await run();
    } catch (error) {
      if (error instanceof CloudflareError) throw new CloudflareError(`${BASE_URL}/`);
      throw error;
    }
  }

  /** A refresh asks every row at once; identical calls in flight share one answer. */
  json<T>(path: string, params?: QueryParams): Promise<T> {
    const url = withQuery(`${BASE_URL}${path}`, params);
    let running = this.inFlight.get(url) as Promise<T> | undefined;
    if (!running) {
      running = this.request(async () => (await this.http.get(url)).json<T>()).finally(() =>
        this.inFlight.delete(url),
      );
      this.inFlight.set(url, running);
    }
    return running;
  }

  /** A page's server component payload, which the site sends for the `RSC` header. */
  flight(path: string): Promise<string> {
    return this.request(async () => {
      const response = await this.http.get(withQuery(`${BASE_URL}${path}`, { _rsc: "1" }), {
        headers: { rsc: "1", accept: "*/*", cookie: PAGE_COOKIE },
      });
      return response.text();
    });
  }

  /** The new id for one saved before the rework, read off where the site redirects it. */
  currentId(contentId: string): Promise<string> {
    if (!OLD_ID.test(contentId)) return Promise.resolve(contentId);
    let running = this.moved.get(contentId);
    if (!running) {
      running = this.request(async () => {
        const response = await this.http.head(`${BASE_URL}/title/${contentId}`, {
          headers: { cookie: PAGE_COOKIE },
        });
        const id = /\/manga\/([0-9a-z]+)/.exec(response.url)?.[1];
        if (!id)
          throw new Error("This title is no longer on Toonkotsu. Migrate it to keep reading.");
        return id;
      });
      running.catch(() => this.moved.delete(contentId));
      this.moved.set(contentId, running);
    }
    return running;
  }
}
