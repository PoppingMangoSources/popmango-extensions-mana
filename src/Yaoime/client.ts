/* SPDX-License-Identifier: GPL-3.0-or-later */

import type { HttpClient } from "@mana-app/types";

import {
  TimedCache,
  buildClient,
  challengeAtRoot,
  imageClient,
  withQuery,
} from "../common/index.ts";
import type { QueryParams } from "../common/index.ts";
import { sign, unseal } from "./cipher.ts";
import {
  BASE_URL,
  HOME_SECTIONS,
  RATINGS,
  TITLE_CACHE_MS,
  TYPE_OPTIONS,
  UNUSED_SECTIONS,
  titleUrl,
  type Catalogue,
  type FilterLists,
  type ReaderChapter,
} from "./model.ts";
import { parseFilterLists } from "./parsers.ts";
import { ADULT_RATINGS, MINOR_TAGS } from "./tags.ts";

const LISTS_LIFETIME_MS = 24 * 60 * 60_000;

/** The widths the site serves a page at. A wider page comes as it was uploaded. */
const PAGE_WIDTHS = [90, 140, 200, 260, 360, 500, 720, 1000, 1400];

/** The site keeps a visitor's settings in a cookie, and its 18+ prompt's answer in another. */
function settingsCookie(catalogue: Catalogue, home?: readonly string[]): string {
  const adult = catalogue.ratings.some((id) => ADULT_RATINGS.includes(id));
  const settings = {
    hiddenTypes: TYPE_OPTIONS.map(({ id }) => id).filter((id) => !catalogue.types.includes(id)),
    hiddenRatings: RATINGS.map(([id]) => id).filter((id) => !catalogue.ratings.includes(id)),
    hiddenTags: [
      ...(adult ? MINOR_TAGS : []),
      ...catalogue.excluded.map((name) => name.toLowerCase()),
    ],
    chapterLangs: catalogue.languages.map((language) => language.toLowerCase()),
    titleLang: catalogue.titleLanguage,
    officialOnly: catalogue.officialOnly,
    home,
  };
  return `yf.adult=1; yf.settings=${encodeURIComponent(JSON.stringify(settings))}`;
}

/** The rows wanted, in order, then the others with a minus, which the site leaves out. */
function homeOrder(shown: readonly string[]): string[] {
  const hidden = HOME_SECTIONS.map(({ id }) => id).filter((id) => !shown.includes(id));
  return [...shown, ...[...hidden, ...UNUSED_SECTIONS].map((id) => `-${id}`)];
}

export class YaoimeApi {
  /** Covers and pages are on the site's own host, behind the same check as its pages. */
  readonly images = imageClient({ referer: `${BASE_URL}/` });

  private client: HttpClient | undefined;
  private readingClient: HttpClient | undefined;
  private readonly inFlight = new Map<string, Promise<string>>();
  private readonly lists = new TimedCache<FilterLists>("yaoime.filters", LISTS_LIFETIME_MS);
  private recent: { key: string; at: number; html: string } | undefined;

  private get http(): HttpClient {
    this.client ??= buildClient({ baseUrl: BASE_URL, requests: 3, interval: 1 });
    return this.client;
  }

  /** Identical requests in flight share one answer. */
  private page(url: string, cookie: string): Promise<string> {
    const key = `${url}\n${cookie}`;
    let running = this.inFlight.get(key);
    if (!running) {
      running = this.http
        .get(url, { headers: { cookie } })
        .then((response) => response.text())
        .finally(() => this.inFlight.delete(key));
      this.inFlight.set(key, running);
    }
    return running;
  }

  home(catalogue: Catalogue, shown: readonly string[]): Promise<string> {
    return this.page(`${BASE_URL}/`, settingsCookie(catalogue, homeOrder(shown)));
  }

  /** The whole of one home row, on one page. */
  shelf(catalogue: Catalogue, id: string): Promise<string> {
    return this.page(`${BASE_URL}/discover/${id}`, settingsCookie(catalogue));
  }

  browse(catalogue: Catalogue, params: QueryParams, page: number): Promise<string> {
    return this.page(
      withQuery(`${BASE_URL}/browse`, {
        langs: catalogue.languages.join(","),
        ...params,
        page: page > 1 ? page : undefined,
      }),
      settingsCookie(catalogue),
    );
  }

  /** A title's page, which has its chapters too. The last one is kept for a moment. */
  async title(catalogue: Catalogue, id: string): Promise<string> {
    const cookie = settingsCookie(catalogue);
    const key = `${id}\n${cookie}`;
    const { recent } = this;
    if (recent?.key === key && Date.now() - recent.at < TITLE_CACHE_MS) return recent.html;
    const html = await this.page(titleUrl(id), cookie);
    this.recent = { key, at: Date.now(), html };
    return html;
  }

  filterLists(catalogue: Catalogue): Promise<FilterLists> {
    return this.lists.get(async () => parseFilterLists(await this.browse(catalogue, {}, 1)));
  }

  async reader(chapterId: string): Promise<ReaderChapter> {
    const [series, chapter] = chapterId.split("/");
    const path = `/api/reader/chapter?s=${series}&c=${chapter}`;
    const time = String(Math.floor(Date.now() / 1000) * 1000);
    const answer = await this.reading
      .get(`${BASE_URL}${path}`, { headers: { "x-yf-t": time, "x-yf-s": sign(path, time) } })
      .catch((error: unknown) => {
        throw challengeAtRoot(error, BASE_URL);
      });
    const body = await answer
      .json<{ chapter?: ReaderChapter; error?: string }>()
      .catch((): { chapter?: ReaderChapter; error?: string } => ({}));
    if (!answer.ok || !body.chapter) {
      throw new Error(
        body.error
          ? `yaoi.me did not open this chapter: ${body.error}`
          : `yaoi.me did not open this chapter (HTTP ${answer.status}).`,
      );
    }
    return body.chapter;
  }

  /** The reader says in words why it refuses a chapter, so its refusals are read as answers. */
  private get reading(): HttpClient {
    this.readingClient ??= buildClient({
      baseUrl: BASE_URL,
      requests: 3,
      interval: 1,
      accept: "application/json",
      statusValidator: () => true,
    });
    return this.readingClient;
  }

  async pages(chapterId: string): Promise<string[]> {
    const { pages, sealed } = await this.reader(chapterId);
    const hashes = sealed ? await unseal(sealed) : pages.map(({ hash }) => hash ?? "");
    // A gap would read as a page the chapter never had.
    if (pages.length === 0 || hashes.length !== pages.length || hashes.some((hash) => !hash)) {
      throw new Error("yaoi.me did not return every page of this chapter.");
    }
    return hashes.map((hash, index) => {
      const width = pages[index]?.w ?? Number.POSITIVE_INFINITY;
      return withQuery(`${BASE_URL}/i/p/${hash}`, {
        w: PAGE_WIDTHS.find((served) => served >= width),
      });
    });
  }
}
