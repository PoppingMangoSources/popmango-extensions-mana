/* SPDX-License-Identifier: GPL-3.0-or-later */

// The one hash this needs rather than the whole library, which is ten times its size. It adds
// itself to the core.
import CryptoJS from "crypto-js/core";
import "crypto-js/sha256";
import { inflateSync } from "fflate";

import { base64ToBytes, bytesToBase64Url, bytesToUtf8, utf8ToBytes } from "../common/index.ts";

type SiteValue = string | number | readonly (string | number)[] | Readonly<Record<string, string>>;

/** A request's parameters nested as the site's own script has them, which is what it signs. */
export type SiteParams = Record<string, SiteValue | undefined>;

/** What the site's own script signs and decodes with. A new build of the site replaces it. */
export type SiteKeys = {
  /** The script's path, for signing through it when signing here no longer matches. */
  script: string;
  kid: string;
  /** The HMAC's two hash states, already past their padded key, then a mask for answers. */
  material: string;
  /** Whether a token signed here is the one the site's own script makes. */
  native: boolean;
};

const STATE_BYTES = 32;
const BLOCK_BYTES = 64;
const MASK_BYTES = 1024;
const MAC_BYTES = 12;

/** Every parameter by its full name, in the order they are signed in. */
export function pairsOf(params: SiteParams): [name: string, value: string][] {
  return Object.keys(params)
    .sort()
    .flatMap((name): [string, string][] => {
      const value = params[name];
      if (value === undefined || value === "") return [];
      if (Array.isArray(value)) {
        return value.map((entry, index) => [`${name}[${index}]`, String(entry)]);
      }
      if (typeof value === "object") {
        const fields = value as Readonly<Record<string, string>>;
        return Object.keys(fields)
          .sort()
          .map((key) => [`${name}[${key}]`, fields[key]!]);
      }
      return [[name, String(value)]];
    });
}

const queryWith = (params: SiteParams, encode: (text: string) => string): string =>
  pairsOf(params)
    .map(([name, value]) => `${encode(name)}=${encode(value)}`)
    .join("&");

export const queryOf = (params: SiteParams): string => queryWith(params, encodeURIComponent);

type Midway = { _hash: CryptoJS.lib.WordArray; _nDataBytes: number };

/** SHA-256 of a block that is already hashed into `state`, then `message`. */
function resume(state: Uint8Array, message: CryptoJS.lib.WordArray): CryptoJS.lib.WordArray {
  const hasher = CryptoJS.algo.SHA256.create();
  const midway = hasher as unknown as Midway;
  midway._hash = CryptoJS.lib.WordArray.create(wordsOf(state));
  midway._nDataBytes = BLOCK_BYTES;
  return hasher.finalize(message);
}

function wordsOf(bytes: Uint8Array): number[] {
  const words: number[] = [];
  for (let at = 0; at < bytes.length; at++) {
    words[at >>> 2] = (words[at >>> 2] ?? 0) | (bytes[at]! << (24 - (at % 4) * 8));
  }
  return words;
}

/**
 * The token the site asks for on a request. It covers the path and the parameters as they
 * read before they are escaped for the address.
 */
export function sign(path: string, params: SiteParams, keys: SiteKeys): string {
  const query = queryWith(params, (text) => text);
  const message = utf8ToBytes(`z|${path}${query ? `?${query}` : ""}`);
  const material = base64ToBytes(keys.material);
  const inner = resume(
    material.subarray(0, STATE_BYTES),
    CryptoJS.lib.WordArray.create(wordsOf(message), message.length),
  );
  const outer = resume(material.subarray(STATE_BYTES, STATE_BYTES * 2), inner);
  const mac = new Uint8Array(MAC_BYTES);
  for (let at = 0; at < MAC_BYTES; at++) mac[at] = outer.words[at >>> 2]! >>> (24 - (at % 4) * 8);
  return `${keys.kid}~${bytesToBase64Url(mac)}`;
}

/** An answer marked `x-enc: 3`: where in the mask it starts, then masked, deflated JSON. */
export function decode(body: Uint8Array, keys: SiteKeys): string {
  const mask = base64ToBytes(keys.material).subarray(STATE_BYTES * 2);
  const start = (body[0]! << 8) | body[1]!;
  const deflated = body.subarray(2);
  const plain = deflated.map((byte, at) => byte ^ mask[(start + at) % MASK_BYTES]!);
  return bytesToUtf8(inflateSync(plain));
}

/** An answer still as the site sealed it, for its own script to open. */
export type Sealed = { headers: Record<string, string>; bytes: number[] };

/** What `runSite` comes back with. */
export type SiteResult = { kid: string; material: number[]; token: string; text: string };

/**
 * Runs the site's own signing script inside the WebView: reads its keys, signs a request, and
 * opens that request's answer when given one. The script's one export that takes two arguments
 * adds itself to an HTTP client, so it is handed one that only remembers what was added: a step
 * that signs a request and one that opens an answer.
 *
 * Nothing outside this body is in scope there, which includes the helpers the bundler puts in
 * place of `async` and `import()`.
 */
export function runSite(
  script: string,
  path: string,
  params: SiteParams,
  sealed: Sealed | null,
): Promise<string> {
  type Key = { kid: string; material: () => ArrayLike<number> };
  type Request = { params: Record<string, unknown> };
  type Step<T> = (value: T) => T | Promise<T>;
  type Site = { exports: Record<string, unknown>; holders: object[] };
  type Tag = { type: string; textContent: string; onerror: () => void };
  const browser = globalThis as unknown as {
    document: { createElement(name: string): Tag; documentElement: { append(tag: Tag): void } };
    sites?: Record<string, Promise<Site>>;
    siteLoaded: (site: Record<string, unknown>) => void;
  };

  // The browser runs a script once, so what it showed on the way in is kept for later calls.
  const load = () =>
    new Promise<Site>((resolve, reject) => {
      const holders = new Set<object>();
      const define = Object.defineProperty;
      Object.defineProperty = function <T>(target: T, name: PropertyKey, how: PropertyDescriptor) {
        holders.add(target as object);
        return define(target as object, name, how) as T;
      };
      const restore = () => {
        Object.defineProperty = define;
      };
      browser.siteLoaded = (site) => {
        restore();
        resolve({ exports: site, holders: Array.from(holders) });
      };
      const tag = browser.document.createElement("script");
      tag.type = "module";
      tag.textContent = `import * as site from ${JSON.stringify(script)}; siteLoaded(site);`;
      tag.onerror = () => {
        restore();
        reject(new Error("The site's script did not load"));
      };
      browser.document.documentElement.append(tag);
    });
  browser.sites = browser.sites || {};
  browser.sites[script] = browser.sites[script] || load();

  return browser.sites[script]!.then((site) => {
    let signing: Step<Request> | undefined;
    let opening: Step<{ data: unknown }> | undefined;
    const install = Object.values(site.exports).find(
      (value) => typeof value === "function" && value.length === 2,
    ) as ((client: unknown, other: () => void) => void) | undefined;
    if (!install) throw new Error("The site's script has no signer");
    install(
      {
        defaults: { headers: { common: {} } },
        interceptors: {
          request: { use: (step: Step<Request>) => (signing = step) },
          response: { use: (step: Step<{ data: unknown }>) => (opening = step) },
        },
      },
      () => undefined,
    );

    let key: Key | undefined;
    for (const holder of site.holders) {
      for (const name of Object.getOwnPropertyNames(holder)) {
        try {
          const value = (holder as Record<string, Partial<Key> | undefined>)[name];
          if (value && typeof value.kid === "string" && typeof value.material === "function") {
            key = value as Key;
          }
        } catch {
          // Some of the browser's own objects refuse to be read.
        }
      }
    }
    const material = key ? Array.from(key.material()) : [];
    const kid = key ? key.kid : "";

    const request = { url: path, method: "get", baseURL: "/api/v1", params, headers: {} };
    return Promise.resolve(signing!(request)).then((signed) => {
      const token = String(signed.params["_"]);
      if (!sealed) return JSON.stringify({ kid, material, token, text: "" });
      const data = Uint8Array.from(sealed.bytes).buffer;
      const headers = { ...sealed.headers, get: (name: string) => sealed.headers[name] };
      const answer = { data, status: 200, statusText: "", headers, config: signed, request: {} };
      return Promise.resolve(opening!(answer)).then((opened) => {
        const { data: plain } = opened;
        const text = typeof plain === "string" ? plain : JSON.stringify(plain);
        return JSON.stringify({ kid, material, token, text });
      });
    });
  });
}
