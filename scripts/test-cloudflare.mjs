#!/usr/bin/env bun
/* SPDX-License-Identifier: GPL-3.0-or-later */

import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import { CloudflareError, HttpClient, RequestOrigin } from "@mana-app/types";
import {
  buildClient,
  imageClient,
  getText,
  isApiChallenge,
  isChallengePage,
} from "../src/common/network.ts";
import { challengeAtRoot, fallbackUnlessCloudflare } from "../src/common/cloudflare.ts";
import { ManaStore } from "./harness/runtime.mjs";

function bridge(reply) {
  let id = 0;
  const bodies = new Map(),
    requests = [];
  return {
    requests,
    requiresOperation: false,
    now: () => Date.now(),
    async send(message) {
      if (message.operation === 0) {
        requests.push(message);
        const result = await reply(message);
        const bodyID = String(++id);
        bodies.set(bodyID, result.body ?? "");
        return {
          bodyID,
          sessionID: "test",
          status: result.status,
          headers: result.headers ?? {},
          url: message.url,
        };
      }
      if (message.operation === 1) return { value: bodies.get(message.bodyID) ?? "" };
      if (message.operation === 2) bodies.delete(message.bodyID);
      return {};
    },
  };
}
const url = "https://site.test/api/list";
const challenge = {
  status: 403,
  headers: { server: "cloudflare", "content-type": "text/html" },
  body: '<html><script src="/cdn-cgi/challenge-platform/h/g/orchestrate/chl_page/v1"></script></html>',
};
const isCF = (error) => error?.name === "CloudflareError";
let checks = 0;
for (const [name, response, expected] of [
  ["native header", { status: 200, headers: { "cf-mitigated": "challenge" }, body: "" }, true],
  ["native interstitial", challenge, true],
  [
    "HTTP 200 interstitial",
    {
      status: 200,
      headers: { "content-type": "text/html" },
      body: "<html><title>Just a moment...</title><script>window._cf_chl_opt={};</script></html>",
    },
    true,
  ],
  [
    "ordinary JSON 403",
    {
      status: 403,
      headers: { "content-type": "application/json" },
      body: '{"error":"expired_token"}',
    },
    false,
  ],
  [
    "ordinary HTML 503",
    {
      status: 503,
      headers: { "content-type": "text/html" },
      body: "<html><title>Maintenance</title></html>",
    },
    false,
  ],
  ["untyped 403", { status: 403, body: "Forbidden" }, false],
  [
    "normal Turnstile widget",
    {
      status: 200,
      headers: { "content-type": "text/html" },
      body: '<html><title>Sign in</title><script src="https://challenges.cloudflare.com/turnstile/v0/api.js"></script><input name="cf-turnstile-response"></html>',
    },
    false,
  ],
  [
    "JSON mentioning Cloudflare",
    {
      status: 200,
      headers: { "content-type": "application/json" },
      body: '{"text":"_cf_chl_opt = historical example"}',
    },
    false,
  ],
]) {
  globalThis.__manaHTTPBridge = bridge(async () => response);
  const client = buildClient({
    baseUrl: "https://site.test",
    requests: 1000,
    json: true,
    maxRetries: 0,
  });
  let result, failure;
  try {
    result = await client.get(url);
  } catch (error) {
    failure = error;
  }
  assert.equal(isCF(failure), expected, `${name}: ${failure?.message ?? "success"}`);
  if (!expected && response.status >= 400) assert.ok(failure, `${name} lost its HTTP failure`);
  if (!failure) {
    assert.equal(globalThis.__manaHTTPBridge.requests[0].headers["user-agent"], undefined);
    await result.text();
  }
  checks++;
}
assert.equal(isChallengePage('<input name="cf-turnstile-response">'), false);
assert.equal(isChallengePage('<h1 id="challenge-error-title">Verify you are human</h1>'), true);
assert.equal(isChallengePage('<script>x.open("POST", "/_v")</script>'), true);
assert.equal(isChallengePage("<script>var pow_nonce = 1, pow_hash = 'a';</script>"), true);
assert.equal(isChallengePage("<p>pow_nonce</p>"), false);
const nativeBridge = bridge(async () => challenge);
globalThis.__manaHTTPBridge = nativeBridge;
let interceptorCalled = false;
const native = new HttpClient().setRetry(0).addResponseInterceptor((response) => {
  interceptorCalled = true;
  return response;
});
await assert.rejects(native.get(url), isCF);
assert.equal(
  interceptorCalled,
  false,
  "runtime must detect the challenge before source interceptors",
);
checks++;
const error = new CloudflareError(url);
assert.throws(
  () => fallbackUnlessCloudflare(error, []),
  (value) => value === error,
);
const elsewhere = new Error("not a challenge");
assert.equal(challengeAtRoot(elsewhere, "https://site.test"), elsewhere);
const moved = challengeAtRoot(error, "https://site.test");
assert.ok(isCF(moved) && moved.resolutionURL === "https://site.test/");
assert.deepEqual(fallbackUnlessCloudflare(new Error("optional metadata absent"), []), []);
await assert.rejects(
  getText(
    {
      get: async () => {
        throw error;
      },
    },
    url,
  ),
  (value) => value === error,
);
assert.equal(
  await isApiChallenge({
    status: 403,
    headers: { get: () => "text/plain" },
    text: async () => "Forbidden",
  }),
  false,
);
checks++;
globalThis.__manaHTTPBridge = bridge(async () => challenge);
const images = imageClient({ referer: "https://site.test/" });
await assert.rejects(
  images[Symbol.for("mana.http.image.v1")]({
    url: "https://site.test/image.webp",
    origin: RequestOrigin.Page,
  }),
  isCF,
);
checks++;

// Neither site sits behind Cloudflare, so only the SDK's own detection is asked of them; an
// interstitial served as a 200 is something only a Cloudflare-fronted site can send.
const NOT_CLOUDFLARE = new Set(["MangaDex.mana", "MangaUpdates.mana"]);
let sources = 0;
for (const response of [
  challenge,
  {
    status: 200,
    headers: { "content-type": "text/html" },
    body: "<html><title>Just a moment...</title><script>window._cf_chl_opt={};</script></html>",
  },
]) {
  for (const entry of fs.readdirSync(new URL("../dist/sources/", import.meta.url))) {
    if (!entry.endsWith(".mana")) continue;
    if (response !== challenge && NOT_CLOUDFLARE.has(entry)) continue;
    const io = bridge(async () => response);
    let webviews = 0;
    const sandbox = {
      ObjectStore: new ManaStore(),
      SecureStore: new ManaStore(),
      __manaHTTPBridge: io,
      console,
      setTimeout,
      clearTimeout,
      WebViewPage: {
        create: async () => {
          webviews++;
          throw new Error("Unexpected source-owned Cloudflare WebView");
        },
      },
    };
    vm.createContext(sandbox);
    vm.runInContext(
      fs.readFileSync(new URL(`../dist/sources/${entry}`, import.meta.url), "utf8"),
      sandbox,
    );
    const source = new sandbox.Target();
    assert.equal(typeof source.search, "function", `${entry}: missing search`);
    await assert.rejects(
      source.search({ query: "test", page: 1 }),
      isCF,
      `${entry}: source swallowed or replaced the challenge`,
    );
    assert.ok(io.requests.length > 0, `${entry}: no request was exercised`);
    assert.equal(webviews, 0, `${entry}: delayed the native handler with a custom WebView`);
    sources++;
  }
}
console.log(
  `Cloudflare checks passed: ${checks} detection/transport cases and ${sources} bundled source runs against native and HTTP 200 challenges.`,
);

// The app passes a challenge on its own only for calls like getSectionsForPage, not for rows
// resolved lazily after it. Every source behind Cloudflare probes its front page there, so a
// challenge surfaces where it is bypassed; an ordinary failure must not take the home page
// down, and a passed probe is not asked again on the next open.
const PROBED = fs
  .readdirSync(new URL("../dist/sources/", import.meta.url))
  .filter((entry) => entry.endsWith(".mana") && !NOT_CLOUDFLARE.has(entry))
  .map((entry) => entry.slice(0, -".mana".length));
/** Templates for sites whose front page has no rows in it, so their sources probe it instead. */
const EMPTY_FRONT_PAGES = ["guya", "mangataro"];
/** Fill rows from the site's home page as well, on every open. */
const READS_HOME = new Set([
  "FlameComics",
  "OniSaga",
  "Webnex",
  "Yaoime",
  ...PROBED.filter((name) => {
    const source = fs.readFileSync(new URL(`../src/${name}/main.ts`, import.meta.url), "utf8");
    const template = /from "\.\.\/templates\/([^/"]+)\//.exec(source)?.[1];
    return template !== undefined && !EMPTY_FRONT_PAGES.includes(template);
  }),
]);
/** That read meets a challenge itself, so they probe only when no row makes it. */
const PROBES_ALONE = READS_HOME;
function openSource(name, reply, settings = {}) {
  const io = bridge(reply);
  const sandbox = {
    ObjectStore: new ManaStore(settings),
    SecureStore: new ManaStore(),
    __manaHTTPBridge: io,
    console,
    setTimeout,
    clearTimeout,
  };
  vm.createContext(sandbox);
  vm.runInContext(
    fs.readFileSync(new URL(`../dist/sources/${name}.mana`, import.meta.url), "utf8"),
    sandbox,
  );
  return { io, source: new sandbox.Target() };
}
for (const name of PROBED) {
  const load = (reply) => openSource(name, reply);
  const home = { id: "home" };

  const blocked = load(async () => challenge);
  await assert.rejects(
    blocked.source.getSectionsForPage(home),
    (error) => isCF(error) && /^https:\/\/[^/]+\/?$/.test(error.resolutionURL),
    `${name}: a challenged front page must surface from getSectionsForPage`,
  );

  const down = load(async () => ({ status: 502, headers: {}, body: "" }));
  const sections = await down.source.getSectionsForPage(home);
  assert.ok(sections.length > 0, `${name}: an ordinary failure must not empty the home page`);

  const open = load(async () => ({
    status: 200,
    headers: { "content-type": "text/html" },
    body: "<html>Site</html>",
  }));
  await open.source.getSectionsForPage(home);
  const asked = open.io.requests.length;
  const reads = READS_HOME.has(name) ? 1 : 0;
  const probes = PROBES_ALONE.has(name) ? 0 : 1;
  assert.equal(asked, probes + reads, `${name}: the probe must be one request`);
  await open.source.getSectionsForPage(home);
  assert.equal(
    open.io.requests.length,
    asked + reads,
    `${name}: a passed probe must be remembered`,
  );
}

// The site's home page cannot leave out a lower rating, so these settings fill every row from
// browse and nothing else would ask the front page.
const { source: narrowed, io: narrowedIO } = openSource("Webnex", async () => challenge, {
  "webnex.content-ratings": ["suggestive"],
});
await assert.rejects(narrowed.getSectionsForPage({ id: "home" }), isCF);
assert.deepEqual(
  narrowedIO.requests.map((request) => request.url),
  ["https://webnex.cc/"],
);
assert.equal(narrowedIO.requests[0].headers.cookie, undefined, "this read the home page itself");

// With every row the home answer fills switched off, the rest are listings asked for later.
const listed = openSource("OniSaga", async () => challenge, {
  "onisaga.section.spotlight": false,
  "onisaga.section.trending": false,
  "onisaga.languages": ["fr"],
});
await assert.rejects(listed.source.getSectionsForPage({ id: "home" }), isCF);
assert.deepEqual(
  listed.io.requests.map((request) => request.url),
  ["https://onisaga.com/"],
);

// The check some sites run themselves names itself only on a page asked for as a browser asks;
// a page's data is refused with a bare 401, and the API answers throughout.
const CHECKED = [
  "DesireScans",
  "DivaScans",
  "DrakeScans",
  "ElfToon",
  "KaynScans",
  "NovelDex(Comics)",
];
for (const name of CHECKED) {
  const reply = async ({ url: asked, headers }) => {
    if (asked.includes("/api/"))
      return {
        status: 200,
        headers: { "content-type": "application/json" },
        body: '{"data":[],"meta":{"hasMore":false}}',
      };
    if (headers.rsc) return { status: 401, headers: {}, body: "" };
    return {
      status: 200,
      headers: { "content-type": "text/html; charset=utf-8", "x-pow-challenge": "required" },
      body: "<html><title>Security Check</title></html>",
    };
  };
  const { source } = openSource(name, reply);
  const atRoot = (error) => isCF(error) && /^https:\/\/[^/]+\/$/.test(error.resolutionURL);
  await assert.rejects(source.getSectionsForPage({ id: "home" }), atRoot, `${name}: home`);
  await assert.rejects(source.getChapterData("comic/title", "1"), atRoot, `${name}: reader`);
  assert.equal((await source.search({ query: "title", page: 1 })).results.length, 0);

  // A 401 with no check behind it stays what it is.
  const refused = openSource(name, async (message) =>
    message.headers.rsc ? { status: 401, headers: {}, body: "" } : { status: 200, body: "<html>" },
  );
  await assert.rejects(
    refused.source.getChapterData("comic/title", "1"),
    (error) => !isCF(error),
    `${name}: an ordinary 401 is not a check`,
  );
}

console.log(`Home pages probe for challenges before their rows in ${PROBED.length} sources.`);
