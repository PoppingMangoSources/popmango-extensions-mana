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
const PLAIN = Buffer.from("RIFF0000WEBPVP8 plain page");
const JPEG = Buffer.from("flattened jpeg");
const SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" width="800" height="1600" viewBox="0 0 800 1600">\n' +
  '<use href="#s0" y="3"/>\n' +
  '<image id="s0" x="0" y="0" width="800" height="801" href="data:image/avif;base64,AAAA"/>\n' +
  '<image id="s1" x="0" y="800" width="800" height="800" href="data:image/avif;base64,BBBB"/>\n' +
  "</svg>";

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

function load() {
  const bodies = new Map();
  const stats = { requests: [], gotos: [], draws: [] };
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
        // The site redirects an id from before its rework to the title's new page.
        if (url === "https://toonkotsu.com/title/ktm04") {
          return reply(200, "", `https://toonkotsu.com/manga/${TITLE}`, "text/html");
        }
        if (url === `https://toonkotsu.com/api/chapters/${TITLE}`) {
          return reply(200, { chapters: [{ id: CHAPTER, number: "1", pages: 3, groups: ["Group"] }] }, url);
        }
        // A text row runs straight into the next row, with no newline between them.
        if (url.startsWith(`https://toonkotsu.com/read/${HIDDEN}`)) {
          const text = "héllo";
          const row = JSON.stringify(["$", "div", null, { chapter: { id: HIDDEN, pages: 2 } }]);
          return reply(200, `1:T${Buffer.byteLength(text).toString(16)},${text}2:${row}\n`, url, "text/x-component");
        }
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
    ObjectStore: new ManaStore(),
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
  assert.equal(hidden.pages.length, 2, "an upload the list leaves out states its pages on its reader page");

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
}

console.log("Toonkotsu reader checks passed: old ids, page counts and sliced pages.");
