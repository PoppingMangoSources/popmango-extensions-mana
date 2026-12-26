/* SPDX-License-Identifier: GPL-3.0-or-later */

import { base64ToBytes, bytesToUtf8 } from "../common/index.ts";

type Script = {
  async: boolean;
  src: string;
  onload: (() => void) | null;
  onerror: (() => void) | null;
  remove(): void;
};

/** The page's own globals, as `askPages` reaches them. */
type ReaderScope = {
  document: {
    head: { append(node: Script): void };
    createElement(name: "script"): Script;
  };
  location: { origin: string };
  fetch: (
    url: string,
    init: { cache: string; referrer: string },
  ) => Promise<{ status: number; text(): Promise<string> }>;
};

/**
 * Asks for a chapter's page list the way the site's reader does. The list answers only a
 * page holding the cookie the chapter's own script builds, and that script builds it out of
 * the document, so it has to run in one. The cookie belongs to that chapter alone, so the
 * script runs first: asking before it only buys a refusal.
 *
 * Runs inside the WebView through `evaluate`, so nothing outside this body is in scope. That
 * includes the helper the bundler puts in place of `async`, which is why it is written without.
 */
export function askPages(path: string): Promise<string> {
  const page = globalThis as unknown as ReaderScope;
  const run = (src: string) =>
    new Promise<void>((done) => {
      const script = page.document.createElement("script");
      const finish = () => {
        script.remove();
        done();
      };
      script.async = true;
      script.onload = finish;
      script.onerror = finish;
      script.src = src;
      page.document.head.append(script);
    });
  const ask = () =>
    page.fetch(`${path}/pages?f=3`, {
      cache: "no-store",
      referrer: `${page.location.origin}${path}`,
    });
  // The chapter's script also opens the visitor's session, so nothing has to run before it.
  return run(`${path}/open`)
    .then(ask)
    .then((response) =>
      response.text().then((body) => JSON.stringify({ status: response.status, body })),
    );
}

/** What the page list answers: the list sealed under a seed, the list itself, or why neither. */
export type PageAnswer = { s?: string; d?: string; pages?: unknown; message?: string };

/**
 * The list arrives XORed with a stream seeded from the answer's own salt and the chapter's
 * path, the same stream the site's reader opens it with. An answer with nothing sealed in it
 * carries the list as it is, which the site's reader takes as well.
 */
export function openPageList(answer: PageAnswer, path: string): string[] {
  const pages = answer.d ? unseal(answer.d, `${answer.s ?? ""}|${path}`) : answer.pages;
  if (!Array.isArray(pages) || pages.some((page) => typeof page !== "string")) {
    throw new Error("Webnex sent a page list it could not read.");
  }
  return pages as string[];
}

function unseal(data: string, seed: string): unknown {
  let state = 0x811c9dc5;
  for (let index = 0; index < seed.length; index++) {
    state = Math.imul(state ^ seed.charCodeAt(index), 0x1000193) >>> 0;
  }
  const next = () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let value = Math.imul(state ^ (state >>> 15), 1 | state);
    value = (value + Math.imul(value ^ (value >>> 7), 61 | value)) ^ value;
    return ((value ^ (value >>> 14)) >>> 0) & 255;
  };
  return JSON.parse(bytesToUtf8(base64ToBytes(data).map((byte) => byte ^ next())));
}
