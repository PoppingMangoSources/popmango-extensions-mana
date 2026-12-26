#!/usr/bin/env node
/* SPDX-License-Identifier: GPL-3.0-or-later */

import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import { createHttpBridge, createWebViewPage, ManaStore } from "./harness/runtime.mjs";

const bundle = fs.readFileSync(new URL("../dist/sources/Webnex.mana", import.meta.url), "utf8");
const SITE = "https://webnex.cc";

/** The list sealed the way the site seals it, under a salt and the chapter's path. */
function seal(pages, salt, path) {
  let state = 0x811c9dc5;
  for (const char of `${salt}|${path}`) state = Math.imul(state ^ char.charCodeAt(0), 0x1000193) >>> 0;
  const next = () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let value = Math.imul(state ^ (state >>> 15), 1 | state);
    value = (value + Math.imul(value ^ (value >>> 7), 61 | value)) ^ value;
    return ((value ^ (value >>> 14)) >>> 0) & 255;
  };
  const bytes = Buffer.from(JSON.stringify(pages)).map((byte) => byte ^ next());
  return { v: 3, s: salt, d: Buffer.from(bytes).toString("base64") };
}

const CHAPTERS = {
  "t1-a": ["https://images.webnex.cc/catalog/v1/chapter-pages/a/1.webp", "/api/image/official/a2"],
  "t1-b": ["/api/image/official/b1"],
  // Sent as it is, which the site's reader also takes.
  "t1-plain": ["/api/image/official/p1"],
};

/** The site's side of the reader: a cookie per chapter, made by that chapter's script. */
const site = { cookies: new Set(), loaded: [], asked: [], gotos: [] };

const page = {
  location: { origin: SITE },
  document: {
    get cookie() {
      return [...site.cookies].join("; ");
    },
    head: {
      append(script) {
        site.loaded.push(script.src);
        const chapter = /^\/read\/([^/]+)\/open$/.exec(script.src)?.[1];
        if (chapter) site.cookies.add(`wnx_${chapter}=1`);
        queueMicrotask(() => script.onload?.());
      },
    },
    createElement: () => ({ remove() {} }),
  },
  async fetch(url, init) {
    site.asked.push([url, init.referrer]);
    const chapter = /^\/read\/([^/]+)\/pages\?f=3$/.exec(url)?.[1];
    const reply = (status, body) => ({ status, text: async () => JSON.stringify(body) });
    if (!CHAPTERS[chapter]) return reply(404, { pages: [], message: "This chapter is gone." });
    if (!site.cookies.has(`wnx_${chapter}=1`)) {
      return reply(403, { pages: [], message: "Open this chapter on webnex.cc to read." });
    }
    if (chapter === "t1-plain") return reply(200, { pages: CHAPTERS[chapter] });
    return reply(200, seal(CHAPTERS[chapter], `salt-${chapter}`, `/read/${chapter}`));
  },
};

globalThis.fetch = async (url) => {
  throw new Error(`Unexpected request outside the reader: ${url}`);
};

const sandbox = {
  __manaHTTPBridge: createHttpBridge(),
  ObjectStore: new ManaStore(),
  SecureStore: new ManaStore(),
  console,
  setTimeout,
  clearTimeout,
  queueMicrotask,
  WebViewPage: createWebViewPage({
    goto: (url) => site.gotos.push(url),
    // The function runs with the page's globals in place of the sandbox's.
    evaluate: (fn, args) => vm.runInNewContext(`(${fn})(...args)`, { ...page, args, globalThis: page }),
  }),
};
const context = vm.createContext(sandbox);
vm.runInContext(bundle, context);
const target = new context.Target();
const addresses = async (id) =>
  [...(await target.getChapterData("title", id)).pages].map((entry) => entry.url);

assert.deepEqual(await addresses("t1-a"), [
  "https://images.webnex.cc/catalog/v1/chapter-pages/a/1.webp",
  `${SITE}/api/image/official/a2`,
]);
assert.deepEqual(site.gotos, [`${SITE}/robots.txt`], "the reader runs on a script-free page");
assert.deepEqual(site.loaded, ["/read/t1-a/open"], "only the chapter's own script runs");
assert.deepEqual(site.asked, [["/read/t1-a/pages?f=3", `${SITE}/read/t1-a`]], "the list is asked for once, after the script");

assert.deepEqual(await addresses("t1-b"), [`${SITE}/api/image/official/b1`]);
assert.equal(site.gotos.length, 1, "a second chapter reuses the page");
assert.equal(site.asked.length, 2, "each chapter costs its script and one ask");

assert.deepEqual(await addresses("t1-plain"), [`${SITE}/api/image/official/p1`], "a plain list is read too");
await assert.rejects(addresses("t1-gone"), /This chapter is gone\./, "the site's own reason is shown");

// An official page nobody has read yet is refused without the site's referer, and one already
// read passes from the site's cache without it, so only the transport shows the rule holds.
assert.equal(typeof target.getPageTransport, "function", "pages go through the source's transport");
const official = { url: `${SITE}/api/image/official/a2`, origin: 2 };
const sent = [];
globalThis.fetch = async (url, init) => {
  sent.push(new Headers(init?.headers).get("referer"));
  return new Response("image", { headers: { "content-type": "image/webp" } });
};
await target.getPageTransport(official)[Symbol.for("mana.http.image.v1")](official);
assert.deepEqual(sent, [`${SITE}/`], "a page is asked for with the site's referer");

console.log("Webnex page checks passed: sealed lists, the chapter script, a kept page and refusals.");
