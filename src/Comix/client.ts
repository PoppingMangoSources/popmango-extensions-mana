/* SPDX-License-Identifier: GPL-3.0-or-later */

import {
  CloudflareError,
  HttpStatusError,
  type HttpClient,
  type HttpResponse,
} from "@mana-app/types";

import {
  HTML_ACCEPT,
  TimedCache,
  buildClient,
  bytesToBase64,
  challengeAtRoot,
  delay,
  hostOf,
} from "../common/index.ts";
import { KeptPage } from "../common/kept-page.ts";
import {
  BASES,
  BASE_URL,
  UPLOADS_PER_PAGE,
  type ApiDetail,
  type ApiList,
  type ApiPages,
  type ApiTitle,
  type ApiUpload,
  type RequestMode,
  type UploadPage,
} from "./model.ts";
import { parseTitlePage, parseUploads, type TitlePage } from "./parsers.ts";
import {
  decode,
  queryOf,
  runSite,
  sign,
  type Sealed,
  type SiteKeys,
  type SiteParams,
  type SiteResult,
} from "./signing.ts";

/** The site says when its keys are retired, so this only bounds a copy nobody asked about. */
const KEYS_LIFETIME_MS = 30 * 24 * 60 * 60_000;

/** A new build reaches the site's servers one by one, so a moment later they agree again. */
const ROLLOUT_WAIT_MS = 3000;

/** How long Automatic keeps sending through the page once the site turned a plain request away. */
const THROUGH_PAGE_MS = 15 * 60_000;

const API_HEADERS = { "x-requested-with": "XMLHttpRequest", "x-rt": "0" };

/** Nested, listed and escaped values at once, so a token that matches here matches anywhere. */
const SAMPLE: [path: string, params: SiteParams] = [
  "/manga",
  { content_rating: ["safe", "suggestive"], keyword: "a & b", order: { score: "desc" }, page: 1 },
];

export class ComixApi {
  private base = BASE_URL;
  private client: HttpClient | undefined;
  /** Kept open by the address it is on, for reading keys and for signing with the site's script. */
  private readonly pages = new Map<string, KeptPage>();
  private readonly inFlight = new Map<string, Promise<unknown>>();
  // Stored, so a launch after the first signs its requests without opening a WebView.
  private readonly keys = new TimedCache<SiteKeys>("comix.keys", KEYS_LIFETIME_MS);
  /** Set once the site turned a request signed here away; its own script then signs them. */
  private throughSite = false;
  /** Until when Automatic sends requests from the page. */
  private pageUntil = 0;
  private readonly tagIds = new Map<string, Promise<string[]>>();

  /** `modeOf` reads the Requests setting, which can change between any two requests. */
  constructor(private readonly modeOf: () => Promise<RequestMode>) {}

  private get http(): HttpClient {
    // The app runs up to twenty of a source's calls at once, and the site asks for its check
    // sooner the more it is asked: the burst lets the home rows load together, the pace after
    // it is what spaces a library update.
    this.client ??= buildClient({
      baseUrl: BASE_URL,
      requests: 3,
      interval: 1,
      burst: 6,
      accept: "application/json",
      headers: API_HEADERS,
      originFor: (url) => `https://${hostOf(url)}`,
      sendOrigin: false,
      statusValidator: () => true,
      maxRetries: 1,
    });
    return this.client;
  }

  /** Asks the address that last answered, then the others when it is down or has moved. */
  private async send(path: string, accept?: string): Promise<HttpResponse> {
    let failure: unknown;
    for (const base of [this.base, ...BASES.filter((other) => other !== this.base)]) {
      try {
        const headers: Record<string, string> = accept ? { accept } : {};
        const response = await this.http.get(`${base}${path}`, { headers });
        if (response.status < 500 && !response.url.includes("/user/domain-move")) {
          this.base = base;
          return response;
        }
        failure = new HttpStatusError(response);
      } catch (error) {
        if (error instanceof CloudflareError) throw challengeAtRoot(error, base);
        failure = error;
      }
    }
    throw failure;
  }

  /** The site's signing script, which its front page names, or else its main script does. */
  private async scriptPath(): Promise<string> {
    const home = await (await this.send("/", HTML_ACCEPT)).requireOk().text();
    const named = /\/assets\/[^"'\s]+\/secure-[\w-]+\.js/.exec(home)?.[0];
    if (named) return named;
    const main = /(\/assets\/[^"'\s]+\/)main-[\w-]+\.js/.exec(home);
    const inside = main && (await (await this.send(main[0])).requireOk().text());
    const file = inside && /secure-[\w-]+\.js/.exec(inside)?.[0];
    if (!file) throw new Error("Comix's page no longer names the script its keys come from.");
    return `${main[1]}${file}`;
  }

  private async inSite(
    script: string,
    path: string,
    params: SiteParams,
    sealed: Sealed | null,
    query: string | null = null,
  ): Promise<SiteResult> {
    if (typeof WebViewPage === "undefined") {
      throw new Error("This version of Mana cannot read Comix's keys (no WebView support).");
    }
    let page = this.pages.get(this.base);
    if (!page) {
      // A script-free document on the site's origin; the one script needed is imported there.
      page = new KeptPage(`${this.base}/robots.txt`);
      this.pages.set(this.base, page);
    }
    const answer = await page.run(runSite, script, path, params, sealed, query);
    return JSON.parse(answer) as SiteResult;
  }

  private readonly loadKeys = async (): Promise<SiteKeys> => {
    const script = await this.scriptPath();
    const { kid, material, token } = await this.inSite(script, ...SAMPLE, null);
    const stored = bytesToBase64(Uint8Array.from(material));
    const keys = { script, kid, material: stored, native: false };
    return { ...keys, native: Boolean(kid) && sign(...SAMPLE, keys) === token };
  };

  /** Drops keys the site retired, unless another request already replaced them. */
  private async retire(used: SiteKeys): Promise<void> {
    if ((await this.keys.get(this.loadKeys)).kid === used.kid) await this.keys.clear();
  }

  private async ask(path: string, params: SiteParams, keys: SiteKeys): Promise<HttpResponse> {
    const token =
      keys.native && !this.throughSite
        ? sign(path, params, keys)
        : (await this.inSite(keys.script, path, params, null)).token;
    const query = queryOf({ ...params, _: token });
    return this.send(`/api/v1${path}?${query}`);
  }

  /** An answer's text, opened by the site's own script when it is sealed in an unknown form. */
  private async textOf(
    response: HttpResponse,
    path: string,
    params: SiteParams,
    keys: SiteKeys,
  ): Promise<string> {
    const form = response.headers.get("x-enc");
    if (!form) return response.text();
    const body = await response.bytes();
    if (form === "3" && keys.material) {
      try {
        return await decode(body, keys);
      } catch {
        // Sealed with something newer than these keys.
      }
    }
    const headers = { "x-enc": form, "content-type": response.headers.get("content-type") ?? "" };
    const sealed = { headers, bytes: Array.from(body) };
    return (await this.inSite(keys.script, path, params, sealed)).text;
  }

  private throughPage(mode: RequestMode): boolean {
    if (mode !== "auto") return mode === "webview";
    return Date.now() < this.pageUntil;
  }

  /** One request and its answer's text, sent from here or from the site's page. */
  private async once(
    path: string,
    params: SiteParams,
    keys: SiteKeys,
    mode: RequestMode,
  ): Promise<{ ok: boolean; status: number; text: string }> {
    if (this.throughPage(mode)) {
      const { status, text } = await this.inSite(keys.script, path, params, null, queryOf(params));
      return { ok: status >= 200 && status < 300, status, text };
    }
    const response = await this.ask(path, params, keys);
    const text = response.ok
      ? await this.textOf(response, path, params, keys)
      : await response.text();
    return { ok: response.ok, status: response.status, text };
  }

  private async request<T>(path: string, params: SiteParams): Promise<T> {
    for (let attempt = 0; ; attempt++) {
      const [keys, mode] = await Promise.all([this.keys.get(this.loadKeys), this.modeOf()]);
      let answer = await this.once(path, params, keys, mode);
      const asked = !answer.ok && answer.text.includes("captcha_required");
      if (asked && mode === "auto" && !this.throughPage(mode)) {
        // Sent from the page, a request goes out as the site's own do, with the page's cookies.
        // That is tried before the check is handed to the reader.
        this.pageUntil = Date.now() + THROUGH_PAGE_MS;
        answer = await this.once(path, params, keys, mode);
      }
      if (answer.ok) {
        const body = JSON.parse(answer.text) as { result?: T };
        // The site's own script has already taken the result out.
        return body.result ?? (body as T);
      }

      const { status, text } = answer;
      if (text.includes("captcha_required")) {
        // The site's own check, which its reader's page also stops at. The person passes it there,
        // and the pass lands in the app's cookies: the retry has to go out as the app's own
        // request, and a page opened before the pass is not asked again.
        this.pageUntil = 0;
        await this.pages.get(this.base)?.close();
        throw new CloudflareError(`${this.base}/@waf/challenge?return=%2F`);
      }
      if (attempt === 2 || !/key_retired|invalid_token|missing_token/.test(text)) {
        throw refusal(status, text);
      }
      if (attempt === 1) {
        await delay(ROLLOUT_WAIT_MS);
        this.throughSite = true;
      }
      await this.retire(keys);
    }
  }

  /** Identical requests in flight share one answer. */
  private share<T>(key: string, ask: () => Promise<T>): Promise<T> {
    const running = this.inFlight.get(key) as Promise<T> | undefined;
    if (running) return running;
    const asked = ask().finally(() => this.inFlight.delete(key));
    this.inFlight.set(key, asked);
    return asked;
  }

  private read<T>(path: string, params: SiteParams = {}): Promise<T> {
    return this.share(`${path}?${queryOf(params)}`, () => this.request<T>(path, params));
  }

  list(params: SiteParams, page: number, limit: number): Promise<ApiList<ApiTitle>> {
    return this.read("/manga", { ...params, page, limit });
  }

  ranking(params: SiteParams, limit: number): Promise<ApiTitle[]> {
    return this.read("/manga/top", { ...params, limit });
  }

  /** The title's own page has all of this without a token, so it opens even if signing fails. */
  title(hid: string): Promise<TitlePage> {
    return this.share(`title ${hid}`, async () => {
      const response = await this.send(`/title/${hid}`, HTML_ACCEPT);
      if (response.status === 404) throw new Error("Comix no longer has this title.");
      const page = parseTitlePage(await response.requireOk().text());
      return page ?? { detail: await this.read<ApiDetail>(`/manga/${hid}`), recommended: [] };
    });
  }

  async uploads(hid: string, page: number): Promise<UploadPage> {
    const answer = await this.read<ApiList<ApiUpload>>(`/manga/${hid}/chapters`, {
      page,
      limit: UPLOADS_PER_PAGE,
      order: { created_at: "desc" },
      v: 0,
      w: 0,
    });
    // Taken for the page asked for, another one's uploads would leave a hole in the list.
    if (answer.meta.page !== page) throw new Error("Comix answered with another page of chapters.");
    return parseUploads(answer);
  }

  async pagesOf(uploadId: string): Promise<ApiPages> {
    return this.read(`/chapters/${uploadId}`, { v: 0, w: 0 });
  }

  /** Names the site's own fields look up: people, or tags. */
  private async lookUp(type: string, name: string): Promise<{ id: number; label: string }[]> {
    const query = queryOf({ type, q: name, limit: 20 });
    const response = await this.send(`/api/v1/tags/search?${query}`);
    const { result } = await response
      .requireOk()
      .json<{ result: { id: number; label: string }[] }>();
    return result;
  }

  /** The people whose name matches, as the site's own author field looks them up. */
  people(kind: "author" | "artist", name: string): Promise<{ id: number; label: string }[]> {
    return this.lookUp(kind, name);
  }

  /** The tags named exactly so, ignoring case; a name the site has no tag for finds none. */
  tagsNamed(name: string): Promise<string[]> {
    const wanted = name.trim().toLowerCase();
    let found = this.tagIds.get(wanted);
    if (!found) {
      found = this.lookUp("tag", wanted).then(
        (tags) =>
          tags.filter(({ label }) => label.toLowerCase() === wanted).map(({ id }) => String(id)),
        () => {
          this.tagIds.delete(wanted);
          return [];
        },
      );
      this.tagIds.set(wanted, found);
    }
    return found;
  }
}

function refusal(status: number, text: string): Error {
  let stated = "";
  try {
    const body = JSON.parse(text) as { message?: string; error?: string };
    stated = body.message ?? body.error ?? "";
  } catch {
    // An error page in HTML says no more than its status.
  }
  return new Error(`Comix refused the request${stated ? `: ${stated}` : ""} (HTTP ${status}).`);
}
