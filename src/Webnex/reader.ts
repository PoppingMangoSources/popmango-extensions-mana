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
    cookie: string;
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
  // The site's own pages open a visitor's session first, once.
  const session = page.document.cookie.split("; ").some((cookie) => cookie.startsWith("wnx_web="))
    ? Promise.resolve()
    : run("/session/open");
  return session
    .then(() => run(`${path}/open`))
    .then(ask)
    .then((response) =>
      response.text().then((body) => JSON.stringify({ status: response.status, body })),
    );
}

/** What the page list answers: the list sealed under a seed, or why there is none. */
export type PageAnswer = { s?: string; d?: string; message?: string };

/**
 * The list arrives XORed with a stream seeded from the answer's own salt and the chapter's
 * path, the same stream the site's reader opens it with.
 */
export function openPageList(answer: PageAnswer, path: string): string[] {
  const seed = `${answer.s ?? ""}|${path}`;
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
  const bytes = base64ToBytes(answer.d ?? "").map((byte) => byte ^ next());
  const pages: unknown = JSON.parse(bytesToUtf8(bytes));
  if (!Array.isArray(pages) || pages.some((page) => typeof page !== "string")) {
    throw new Error("Webnex sent a page list it could not read.");
  }
  return pages as string[];
}
