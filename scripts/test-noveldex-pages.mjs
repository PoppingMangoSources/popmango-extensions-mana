#!/usr/bin/env node
/* SPDX-License-Identifier: GPL-3.0-or-later */

import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import vm from "node:vm";
import { createHttpBridge, createWebViewPage, ManaStore } from "./harness/runtime.mjs";

const bundle = fs.readFileSync(
  new URL("../dist/sources/NovelDex(Comics).mana", import.meta.url),
  "utf8",
);
const SITE = "https://noveldex.io";
const KEY = Buffer.alloc(32, 7);
const IV = Buffer.alloc(12, 9);
const JOINED = Buffer.from("joined jpeg");
const PIECE = Buffer.from("RIFF0000WEBPVP8 a piece");

/** A page of two pieces, its map encrypted the way the site does: a key of its own per page. */
function piecedPage(id, pageNumber) {
  const key = crypto.createHmac("sha256", KEY).update(id).digest();
  const cipher = crypto.createCipheriv("aes-256-gcm", key, IV);
  const map = JSON.stringify({
    w: 800,
    h: 1000,
    // Listed out of order, as the site does not promise one.
    fragments: [
      { idx: 1, x: 500, y: 0, w: 300, h: 1000 },
      { idx: 0, x: 0, y: 0, w: 499, h: 1000 },
    ],
  });
  const sealed = Buffer.concat([cipher.update(map), cipher.final(), cipher.getAuthTag()]);
  return {
    id,
    pageNumber,
    imageUrl: "",
    fragmentMap: sealed.toString("base64"),
    fragmentMapIv: IV.toString("base64"),
    fragments: [0, 1].map((fragmentIndex) => ({
      fragmentIndex,
      imageUrl: `/uploads/${id}-${fragmentIndex}.webp`,
    })),
  };
}

const plain = (pageNumber) => ({ id: `p${pageNumber}`, pageNumber, imageUrl: `/uploads/${pageNumber}.webp` });

const CHAPTERS = {
  // Out of order, and with an address on one page that also carries old pieces.
  1: [piecedPage("b", 2), plain(1), { ...piecedPage("c", 3), imageUrl: "/uploads/3.webp" }],
  2: [plain(1), plain(2)],
  3: [plain(1), { id: "kept-back", pageNumber: 2, imageUrl: "", isRedacted: true }],
};

const stats = { requests: [], gotos: [], draws: [] };

/** The site, for the harness's own bridge, which also runs the cipher as the app does. */
globalThis.fetch = async (url) => {
  stats.requests.push(url);
  const reply = (body, type) => new Response(body, { headers: { "content-type": type } });
  const number = /\/chapter\/(\d+)\?_rsc$/.exec(url)?.[1];
  if (number) {
    const chapter = { id: `ch-${number}`, number: Number(number), title: "", pages: CHAPTERS[number] };
    return reply(`1:${JSON.stringify({ isUnlocked: true, chapter })}\n`, "text/x-component");
  }
  if (url === `${SITE}/api/fragments/ch-1/key`) {
    return reply(JSON.stringify({ key: KEY.toString("base64") }), "application/json");
  }
  if (url.startsWith(`${SITE}/uploads/`)) return reply(PIECE, "image/webp");
  throw new Error(`Unexpected request: ${url}`);
};

function load() {
  const sandbox = {
    __manaHTTPBridge: createHttpBridge(),
    ObjectStore: new ManaStore(),
    SecureStore: new ManaStore(),
    console,
    setTimeout,
    clearTimeout,
    WebViewPage: createWebViewPage({
      goto: (url) => stats.gotos.push(url),
      evaluate: (fn, args) => fn(...args),
    }),
    Image: class {
      src = "";
      async decode() {}
    },
    document: {
      createElement: () => ({
        width: 0,
        height: 0,
        getContext() {
          stats.size = [this.width, this.height];
          return { drawImage: (image, ...place) => stats.draws.push([image.src, ...place]) };
        },
        toDataURL: (type) => `data:${type};base64,${JOINED.toString("base64")}`,
      }),
    },
  };
  sandbox.self = sandbox;
  const context = vm.createContext(sandbox);
  vm.runInContext(bundle, context);
  return new context.Target();
}

const target = load();
const image = Symbol.for("mana.http.image.v1");
const fetchPage = (url) => {
  const request = { url, origin: 2 };
  return target.getPageTransport(request)[image](request);
};
const addresses = async (number) => {
  const { pages } = await target.getChapterData("comic/test", String(number));
  return [...pages.map((page) => page.url)];
};

const pages = await addresses(1);
assert.deepEqual(pages, [
  `${SITE}/uploads/1.webp`,
  `${SITE}/uploads/b-1.webp#size=800,1000&pieces=/uploads/b-1.webp,500,0,300,1000;/uploads/b-0.webp,0,0,499,1000`,
  `${SITE}/uploads/3.webp`,
]);

const whole = await fetchPage(pages[0]);
assert.deepEqual(Buffer.from(await whole.bytes()), PIECE);
assert.equal(stats.gotos.length, 0, "a page in one piece opens no WebView");

const joined = await fetchPage(pages[1]);
assert.equal(joined.headers.get("content-type"), "image/jpeg");
assert.deepEqual(Buffer.from(await joined.bytes()), JOINED);
assert.deepEqual(stats.gotos, [`${SITE}/robots.txt`], "pieces are joined on the site's own address");
assert.deepEqual([...stats.size], [800, 1000]);
assert.deepEqual(
  stats.draws,
  [
    ["/uploads/b-1.webp", 500, 0, 301, 1001],
    ["/uploads/b-0.webp", 0, 0, 500, 1001],
    ["/uploads/b-1.webp", 500, 0, 300, 1000],
    ["/uploads/b-0.webp", 0, 0, 499, 1000],
  ],
  "every piece is painted a pixel larger first, then at its own size",
);
await Promise.all([fetchPage(pages[1]), fetchPage(pages[1])]);
assert.equal(stats.gotos.length, 1, "later pages reuse the page the first one opened");

assert.deepEqual(await addresses(2), [`${SITE}/uploads/1.webp`, `${SITE}/uploads/2.webp`]);
assert.equal(
  stats.requests.filter((url) => url.includes("/api/fragments/")).length,
  1,
  "a chapter of whole pages asks for no key",
);
await assert.rejects(addresses(3), /gave no pages/, "a chapter with a page kept back does not open with a gap");

console.log("NovelDex page checks passed: whole, pieced, mixed and withheld pages.");
