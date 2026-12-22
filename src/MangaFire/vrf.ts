/* SPDX-License-Identifier: GPL-3.0-or-later */

import { Cipher, Crypto, type HttpResponse } from "@mana-app/types";
// The two modules this needs rather than the whole library, which is ten times their size.
import Hex from "crypto-js/enc-hex";
import HmacSHA256 from "crypto-js/hmac-sha256";
import { inflateSync } from "fflate";

import { bytesToBase64Url, bytesToUtf8, decodeHex } from "../common/index.ts";

/** What the site's own script signs and decrypts with, as hex. A new site build replaces them. */
export type SiteKeys = { prefix: string; sign: string; data: string };

export type QueryParam = readonly [key: string, value: string];

const PERIOD_SECONDS = 600;
const MAC_BYTES = 12;
const IV_BYTES = 12;

/**
 * The `vrf` the API asks for on every request.
 *
 * It covers the path and query exactly as they are sent, escapes included, so `target` has
 * to be the string that goes into the URL and not a tidier spelling of it.
 */
export function sign(target: string, keys: SiteKeys, now = Date.now()): string {
  const period = Math.floor(now / 1000 / PERIOD_SECONDS).toString(36);
  const mac = HmacSHA256(`${period}\n${target}`, Hex.parse(keys.sign)).toString(Hex);
  return `${keys.prefix}.${period}.${bytesToBase64Url(decodeHex(mac).subarray(0, MAC_BYTES))}`;
}

/** The response's text. One marked `x-enc` is an IV, then AES-GCM over deflated JSON. */
export async function readBody(response: HttpResponse, keys: SiteKeys): Promise<string> {
  if (response.headers.get("x-enc") !== "1") return response.text();

  const bytes = await response.bytes();
  const cipher = Cipher.aesGcm({ key: decodeHex(keys.data), iv: bytes.slice(0, IV_BYTES) });
  return bytesToUtf8(inflateSync(await Crypto.decrypt(cipher, bytes.slice(IV_BYTES))));
}

/**
 * Runs inside the WebView, so nothing outside this body is in scope. That includes the helpers
 * the bundler puts in place of `async` and `import()`, which is why it is written without them.
 *
 * The site's script imports its keys as non-extractable, so they are only readable on their
 * way in. Its signer is the one export taking two arguments, and signing anything with it
 * shows the prefix.
 */
function captureKeys(script: string): Promise<SiteKeys> {
  type ImportKey = (...args: unknown[]) => unknown;
  type Request = { url: string };
  type Signer = (request: Request, urlOf: (request: Request) => string) => Promise<Request>;
  type Tag = { type: string; textContent: string; onerror: () => void };
  const browser = globalThis as unknown as {
    SubtleCrypto: { prototype: { importKey: ImportKey } };
    location: { origin: string };
    document: { createElement(name: string): Tag; documentElement: { append(tag: Tag): void } };
    readSiteScript: (site: Record<string, unknown>) => void;
  };

  const found: Record<string, string> = {};
  const subtle = browser.SubtleCrypto.prototype;
  const importKey = subtle.importKey;
  subtle.importKey = function (this: unknown, ...args: unknown[]) {
    const algorithm = args[2] as string | { name: string };
    const name = typeof algorithm === "string" ? algorithm : algorithm.name;
    found[name] = Array.from(new Uint8Array(args[1] as ArrayBuffer), (byte) =>
      byte.toString(16).padStart(2, "0"),
    ).join("");
    return importKey.apply(this, args);
  };

  return new Promise((resolve, reject) => {
    browser.readSiteScript = (site) => {
      const signer = Object.values(site).find(
        (value): value is Signer => typeof value === "function" && value.length === 2,
      );
      if (!signer) return reject(new Error("The site's script has no signer"));
      signer({ url: `${browser.location.origin}/api/v2/me` }, (request) => request.url).then(
        (signed) =>
          resolve({
            prefix: /[?&]vrf=([^.&]+)\./.exec(signed.url)?.[1] ?? "",
            sign: found["HMAC"] ?? "",
            data: found["AES-GCM"] ?? "",
          }),
        reject,
      );
    };

    const tag = browser.document.createElement("script");
    tag.type = "module";
    tag.textContent = `import * as site from ${JSON.stringify(script)}; readSiteScript(site);`;
    tag.onerror = () => reject(new Error("The site's script did not load"));
    browser.document.documentElement.append(tag);
  });
}

const WEBVIEW_TIMEOUT_SECONDS = 30;

/** Reads the current keys out of the script the site's front page names. */
export async function readSiteKeys(baseUrl: string, home: string): Promise<SiteKeys> {
  const script = /https:[^"]+\/polyfill-[^"]+\.js/.exec(home)?.[0];
  if (!script) throw new Error("MangaFire's page no longer names the script its keys come from.");
  if (typeof WebViewPage === "undefined") {
    throw new Error("This version of Mana cannot read MangaFire's keys (no WebView support).");
  }

  const page = await WebViewPage.create({ timeout: WEBVIEW_TIMEOUT_SECONDS });
  try {
    // A script-free document on the site's origin; the one script needed is imported there.
    await page.goto(`${baseUrl}/robots.txt`, { waitUntil: "domcontentloaded" });
    const keys = await page.evaluate(captureKeys, script);
    if (!keys.prefix || !keys.sign || !keys.data) {
      throw new Error("MangaFire's script no longer gives up its keys.");
    }
    return keys;
  } finally {
    await page.close().catch(() => undefined);
  }
}
