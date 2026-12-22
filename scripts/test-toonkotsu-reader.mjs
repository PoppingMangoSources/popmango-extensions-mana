#!/usr/bin/env node
/* SPDX-License-Identifier: GPL-3.0-or-later */

import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import { createWebViewPage, ManaStore } from "./harness/runtime.mjs";

const bundle = fs.readFileSync(new URL("../dist/sources/Toonkotsu.mana", import.meta.url), "utf8");
const TITLE = "wtest00001";
const CHAPTER = `${TITLE}~x~abcdefghijkl~ch0001`;
const HIDDEN = `${TITLE}~x~mnopqrstuvwx~ch0001`;
const GONE = `${TITLE}~x~zzzzzzzzzzzz~ch0001`;
/** Pages the hidden upload has; the listed one it belongs to has fewer. */
const HIDDEN_PAGES = 7;
const PLAIN = Buffer.from("RIFF0000WEBPVP8 plain page");
const JPEG = Buffer.from("flattened jpeg");
const SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" width="800" height="1600" viewBox="0 0 800 1600">\n' +
  '<use href="#s0" y="3"/>\n' +
  '<image id="s0" x="0" y="0" width="800" height="801" href="data:image/avif;base64,AAAA"/>\n' +
  '<image id="s1" x="0" y="800" width="800" height="800" href="data:image/avif;base64,BBBB"/>\n' +
  "</svg>";

/** What the site answers a page request without its cookie: a 200 that sets it and reloads. */
const COOKIE_PAGE = '<!DOCTYPE html><html><body><script>document.cookie="tkv=1;path=/";location.reload()</script></body></html>';

/** A page as the site serves it, its payload split across scripts mid-row. */
function pageOf(payload) {
  const middle = Math.floor(payload.length / 2);
  const script = (row) => `<script nonce="n">self.__next_f.push(${JSON.stringify(row).replaceAll("<", "\\u003c")})</script>`;
  return `<!DOCTYPE html><html><body>${script([0])}${script([1, payload.slice(0, middle)])}${script([1, payload.slice(middle)])}</body></html>`;
}

/** Just enough of a page's DOM for the slice painter: the SVG read back, and a canvas that records. */
function pageGlobals(draws) {
  const attributes = (text) =>
    Object.fromEntries([...text.matchAll(/([\w:-]+)="([^"]*)"/g)].map((match) => [match[1], match[2]]));
  const element = (tagName, attrs) => ({
    tagName,
    id: attrs.id ?? "",
    getAttribute: (name) => attrs[name] ?? null,
  });
  return {
    DOMParser: class {
      parseFromString(svg) {
        const children = [...svg.matchAll(/<(use|image)\b([^>]*)\/>/g)].map(([, tag, attrs]) =>
          element(tag, attributes(attrs)),
        );
        const root = element("svg", attributes(/<svg\b([^>]*)>/.exec(svg)[1]));
        return {
          documentElement: { ...root, children },
          getElementsByTagName: (name) => children.filter((child) => child.tagName === name),
        };
      }
    },
    Image: class {
      src = "";
      async decode() {}
    },
    document: {
      createElement: () => ({
        width: 0,
        height: 0,
        getContext: () => ({
          drawImage: (image, x, y, width, height) => draws.push([image.src.slice(-4), x, y, width, height]),
        }),
        toDataURL: (type) => `data:${type};base64,${JPEG.toString("base64")}`,
      }),
    },
  };
}

function load(settings = {}, { longStrip = true } = {}) {
  const bodies = new Map();
  const stats = { requests: [], gets: [], gotos: [], draws: [] };
  let next = 0;
  const keep = (bytes) => {
    const bodyID = String(++next);
    bodies.set(bodyID, Buffer.from(bytes));
    return { bodyID, sessionID: "test" };
  };
  const reply = (status, body, url, type = "application/json") => ({
    ...keep(typeof body === "string" || Buffer.isBuffer(body) ? body : JSON.stringify(body)),
    status,
    url,
    headers: { "content-type": type },
  });
  const bridge = {
    requiresOperation: false,
    now: () => Date.now(),
    async send(message) {
      if (message.operation === 0) {
        const { url } = message;
        stats.requests.push(url);
        // Method 0 is a GET; counting a hidden upload's pages asks with HEAD.
        if (!message.method) stats.gets.push(url);
        const cookies = new Headers(message.headers).get("cookie") ?? "";
        if (/^https:\/\/toonkotsu\.com\/(read|manga|title)\//.test(url) && !/\btkv=1\b/.test(cookies)) {
          return reply(200, COOKIE_PAGE, url, "text/html");
        }
        // The site redirects an id from before its rework to the title's new page.
        if (url === "https://toonkotsu.com/title/ktm04") {
          return reply(200, "", `https://toonkotsu.com/manga/${TITLE}`, "text/html");
        }
        if (url === `https://toonkotsu.com/api/chapters/${TITLE}`) {
          const entry = { id: CHAPTER, number: "1", pages: 3, groups: ["Tapas (Official)"], also: [HIDDEN, GONE] };
          return reply(200, { chapters: [entry] }, url);
        }
        // Only the reader's payload says whether a title is read as one long strip.
        if (url.startsWith("https://toonkotsu.com/read/")) {
          const reader = JSON.stringify({ manga: { id: TITLE, longStrip } });
          return reply(200, pageOf(`1:${reader}\n`), url, "text/html");
        }
        // A text row runs straight into the next row, with no newline between them.
        if (url.startsWith(`https://toonkotsu.com/manga/${TITLE}`)) {
          const text = "héllo";
          const card = JSON.stringify({ id: TITLE, title: "Test Title", authors: ["Author"], cover: "c.jpg" });
          // A missing flag is written as "$undefined", which is not a title flagged adult.
          const similar = { id: "wsimilar01", title: "Similar", adult: "$undefined", suggestive: "$undefined" };
          const related = JSON.stringify({
            collections: [],
            groups: [{ key: "similar", label: "Similar titles", items: [{ manga: similar }] }],
          });
          // The site lists the first few staff and leaves the rest to a row it names as `$L5`.
          const person = (name, role, picture) => [
            "$",
            "li",
            name,
            {
              children: [
                ...(picture ? [["$", "img", null, { src: picture }]] : []),
                ["$", "span", null, { children: name }],
                ["$", "span", null, { children: role }],
              ],
            },
          ];
          const staff = JSON.stringify([
            "$",
            "section",
            null,
            { "aria-label": "Staff", children: ["$", "ul", null, { children: [person("Writer One", "Story", `/api/portrait/${TITLE}/s0`), "$L5"] }] },
          ]);
          const scores = JSON.stringify([
            "$",
            "section",
            null,
            {
              "aria-label": "Scores",
              children: [
                ["$", "dt", null, { children: "AniList" }],
                ["$", "dd", null, { children: [["$", "span", null, { children: "8.2" }], ["$", "span", null, { children: ["296", " votes"] }], null] }],
              ],
            },
          ]);
          return reply(
            200,
            pageOf(`1:T${Buffer.byteLength(text).toString(16)},${text}2:${card}\n3:${related}\n4:${staff}\n5:${JSON.stringify(person("Artist Two", "Art"))}\n6:${scores}\n`),
            url,
            "text/html",
          );
        }
        // A page that exists redirects to the image CDN, which refuses a HEAD; one past the
        // end is refused by the image host itself.
        for (const [id, pages] of [[HIDDEN, HIDDEN_PAGES], [GONE, 0]]) {
          const page = new RegExp(`/api/page/${id}/data/(\\d+)$`).exec(url);
          if (page) {
            return Number(page[1]) < pages
              ? reply(404, "", "https://cdn.test/p/signed", "text/plain")
              : reply(404, { error: "missing" }, url);
          }
        }
        // The CDN can refuse a page; asked again with `r=`, the image host serves it itself.
        if (url.endsWith("/data/2")) return reply(403, "", "https://cdn.test/p/signed", "text/plain");
        if (url.endsWith("/data/2?r=1")) return reply(200, PLAIN, url, "image/webp");
        if (url.endsWith("/data/0?r=1")) return reply(200, PLAIN, url, "image/webp");
        if (url === "https://img.toonkotsu.com/robots.txt") return reply(200, "User-agent: *", url, "text/plain");
        if (url.endsWith("/data/0")) return reply(200, PLAIN, url, "image/webp");
        if (url.endsWith("/data/1")) return reply(200, SVG, url, "image/svg+xml");
        throw new Error(`Unexpected request: ${url}`);
      }
      if (message.operation === 1) {
        return { value: bodies.get(message.bodyID).toString(message.reader === 1 ? "base64" : "utf8") };
      }
      if (message.operation === 4) return keep(Buffer.from(message.value, "base64"));
      return {};
    },
  };
  const sandbox = {
    __manaHTTPBridge: bridge,
    ObjectStore: new ManaStore(settings),
    SecureStore: new ManaStore(),
    console,
    setTimeout,
    clearTimeout,
    WebViewPage: createWebViewPage({
      goto: (url) => stats.gotos.push(url),
      evaluate: (fn, args) => fn(...args),
    }),
    ...pageGlobals(stats.draws),
  };
  sandbox.self = sandbox;
  const context = vm.createContext(sandbox);
  vm.runInContext(bundle, context);
  return { target: new context.Target(), stats };
}

{
  const { target, stats } = load();
  const chapter = await target.getChapterData("ktm04", CHAPTER);
  // Spread into this realm: the bundle's arrays are the sandbox's, which deepEqual tells apart.
  assert.deepEqual(
    [...chapter.pages.map((page) => page.url)],
    [0, 1, 2].map((index) => `https://img.toonkotsu.com/api/page/${CHAPTER}/data/${index}`),
  );
  assert.ok(stats.requests.includes("https://toonkotsu.com/title/ktm04"), "an old id is resolved by the site");

  const hidden = await target.getChapterData(TITLE, HIDDEN);
  assert.equal(hidden.pages.length, HIDDEN_PAGES, "a hidden upload's pages are counted from the image host");
  await assert.rejects(target.getChapterData(TITLE, GONE), /no longer on Toonkotsu/);

  const content = await target.getContent(TITLE);
  assert.equal(content.title, "Test Title", "the row after a text row is read");
  const similar = content.additionalInfo.find((section) => section.title === "Similar titles");
  assert.equal(similar?.items[0]?.title, "Similar", "a missing flag does not hide a related title");
  assert.equal(content.additionalInfo[0], similar, "related titles come first, under the summary");
  const staff = content.additionalInfo.find((section) => section.title === "Staff");
  assert.deepEqual(
    [...staff.items.map((person) => `${person.title}/${person.subtitle}`)],
    ["Writer One/Story", "Artist Two/Art"],
    "staff in a row named by reference are read",
  );
  assert.equal(staff.items[0].image, `https://toonkotsu.com/api/portrait/${TITLE}/s0`);
  assert.ok(
    content.info.some((row) => row.key === "AniList" && row.value === "★ 8.2 • 296 votes"),
    "another site's score is listed with its votes",
  );

  await assert.rejects(target.getChapterData(TITLE, "1487335"), /Refresh the chapter list/);
}

{
  const { target, stats } = load();
  const image = Symbol.for("mana.http.image.v1");
  const fetchPage = (index) => {
    const request = { url: `https://img.toonkotsu.com/api/page/${CHAPTER}/data/${index}`, origin: 2 };
    return target.getPageTransport(request)[image](request);
  };

  const plain = await fetchPage(0);
  assert.equal(plain.headers.get("content-type"), "image/webp");
  assert.deepEqual(Buffer.from(await plain.bytes()), PLAIN);
  assert.equal(stats.gotos.length, 0, "a plain page opens no WebView");

  const sliced = await fetchPage(1);
  assert.equal(sliced.headers.get("content-type"), "image/jpeg");
  assert.deepEqual(Buffer.from(await sliced.bytes()), JPEG);
  assert.deepEqual(stats.gotos, ["https://toonkotsu.com/robots.txt"], "the slices are drawn on a script-free page");
  assert.deepEqual(
    stats.draws,
    [
      ["AAAA", 0, 3, 800, 801],
      ["AAAA", 0, 0, 800, 801],
      ["BBBB", 0, 800, 800, 800],
    ],
    "the shifted copy is painted first, then each slice in the SVG's order",
  );
  await fetchPage(1);
  assert.equal(stats.gotos.length, 1, "a second drawing reuses the page the first one opened");

  const retried = await fetchPage(2);
  assert.deepEqual(Buffer.from(await retried.bytes()), PLAIN);
  assert.deepEqual(
    stats.requests.filter((url) => url.includes("/data/2")),
    [`https://img.toonkotsu.com/api/page/${CHAPTER}/data/2`, `https://img.toonkotsu.com/api/page/${CHAPTER}/data/2?r=1`],
    "a refused page is asked again the way the site's reader asks",
  );
  // After a page needed the image host itself, the next is asked of it from the start.
  await fetchPage(0);
  assert.equal(stats.requests.at(-1), `https://img.toonkotsu.com/api/page/${CHAPTER}/data/0?r=1`);
}

{
  // Each slice of a tall page as its own page, handed over as the image it already is.
  const { target, stats } = load({ "toonkotsu.tall-pages": "slices" });
  const chapter = await target.getChapterData(TITLE, CHAPTER);
  const base = `https://img.toonkotsu.com/api/page/${CHAPTER}/data`;
  assert.deepEqual(
    [...chapter.pages.map((page) => page.url)],
    [`${base}/0`, `${base}/1#slice=0`, `${base}/1#slice=1`, `${base}/2`],
  );
  const image = Symbol.for("mana.http.image.v1");
  const request = { url: `${base}/1#slice=1`, origin: 2 };
  const slice = await target.getPageTransport(request)[image](request);
  assert.equal(slice.headers.get("content-type"), "image/avif");
  assert.equal(Buffer.from(await slice.bytes()).toString("base64"), "BBBB");
  const downloads = stats.requests.filter((url) => url === `${base}/1`).length;
  assert.equal(downloads, 2, "a tall page is read when the chapter opens, and never for a slice");

  // No tall page among the ones looked at: the chapter opens as it is, without being read.
  const plain = await target.getChapterData(TITLE, HIDDEN);
  assert.equal(plain.pages.length, HIDDEN_PAGES);
  assert.ok(plain.pages.every((page) => !page.url.includes("#")));
  const read = stats.gets.filter((url) => url.includes(`${HIDDEN}/data/`));
  assert.equal(read.length, 3, "only the first, middle and last pages are looked at");
}

{
  // The site slices paged manga too; there a slice is a strip of a page, so pages stay whole.
  const { target } = load({ "toonkotsu.tall-pages": "slices" }, { longStrip: false });
  const chapter = await target.getChapterData(TITLE, CHAPTER);
  assert.ok(chapter.pages.every((page) => !page.url.includes("#")), "a paged title is not split");
}

{
  const listed = await load().target.getChapters(TITLE);
  assert.deepEqual([...listed.map((chapter) => chapter.chapterId)], [CHAPTER]);
  assert.equal(listed[0].provider.name, "Tapas ✓", "an official upload is ticked");
  const all = await load({ "toonkotsu.hidden-uploads": true }).target.getChapters(TITLE);
  // Newest first, so the hidden uploads come before the listed one they follow.
  assert.deepEqual([...all.map((chapter) => chapter.chapterId)], [GONE, HIDDEN, CHAPTER]);
  assert.equal(all[0].provider.name, "Hidden Upload");
  assert.equal(all[0].title, "Ch. 1");
}

console.log("Toonkotsu reader checks passed: old ids, page counts, hidden uploads, related titles, staff, scores, sliced, split and retried pages.");
