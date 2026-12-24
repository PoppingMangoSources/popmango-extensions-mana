/* SPDX-License-Identifier: GPL-3.0-or-later */

import assert from "node:assert/strict";
import { test } from "node:test";

import { EXEMPT, RULES, parseFile, sourceRuleProblems } from "./source-rules.mjs";

function png(width, height) {
  const bytes = Buffer.alloc(24);
  bytes.write("\x89PNG\r\n\x1a\n", "latin1");
  bytes.writeUInt32BE(width, 16);
  bytes.writeUInt32BE(height, 20);
  return { file: "assets/Fake.png", bytes };
}

const source = ({ name = "Fake", code = "", ...rest }) => ({
  name,
  website: "https://www.fake.test",
  files: [parseFile("src/Fake/main.ts", code)],
  ...rest,
});

/** For every rule, what has to set it off and what has to leave it quiet. */
const CASES = {
  "user-agent": {
    bad: [
      { code: 'client.addHeaders({ "User-Agent": "Mozilla" });' },
      { code: 'request.headers.set("user-agent", "Mozilla");' },
    ],
    good: [{ code: '// no user-agent\nclient.addHeaders({ accept: "*/*" });' }],
  },
  "client-per-call": {
    bad: [
      { code: "class S { search() { return new HttpClient().get(url); } }" },
      { code: "class S { get http() { return buildClient({}); } }" },
    ],
    good: [
      { code: "class S { get http() { this.client ??= buildClient({}); return this.client; } }" },
      { code: "class S { images = imageClient({}); }" },
      { code: "function build() { return new HttpClient(); }" },
    ],
  },
  "option-list": {
    bad: [
      { code: 'const x = [{ id: "a", title: "A" }, { id: "a", title: "B" }];' },
      { code: 'const x = [{ id: "a", title: "Slice of\\n Life" }];' },
      { code: 'const x = [{ id: "a", title: "A " }];' },
      {
        code: 'const x = [{ id: "a", title: "A", isDefault: true }, { id: "b", title: "B", isDefault: true }];',
      },
    ],
    good: [
      { code: 'const x = [{ id: "a", title: "A", isDefault: true }, { id: "b", title: "B" }];' },
      { code: 'const x = [{ id: "a", title: "A" }]; const y = [{ id: "a", title: "A" }];' },
    ],
  },
  "owning-links": {
    bad: [{ code: 'const config = { owningLinks: ["other.test"] };' }],
    good: [
      { code: 'const config = { owningLinks: ["fake.test"] };' },
      { code: "const config = { owningLinks: MIRRORS.map((mirror) => mirror.title) };" },
    ],
  },
  icon: {
    bad: [{ icon: { file: "assets/Fake.png", bytes: Buffer.from("GIF89a") } }, { icon: png(256, 128) }],
    good: [{ icon: png(256, 256) }],
  },
  "small-icon": { bad: [{ icon: png(70, 70) }], good: [{ icon: png(128, 128) }] },
  "evaluate-script": {
    bad: [{ code: 'page.evaluateScript("1");' }],
    good: [{ code: "page.evaluate(() => 1); // never evaluateScript" }],
  },
  "webview-seconds": {
    bad: [
      { code: "await WebViewPage.create({ timeout: 30_000 });" },
      { code: "await WebViewPage.create({ idleTimeout: 60000 });" },
      { code: 'await page.goto(url, { waitUntil: "load", timeout: 15000 });' },
    ],
    good: [
      { code: "await WebViewPage.create({ timeout: 30, idleTimeout: 60 });" },
      { code: "await WebViewPage.create({ timeout: SECONDS });" },
      { code: "await page.goto(url, { timeout: 45 });" },
      { code: "await http.get(url, { timeoutMs: 30_000 });" },
    ],
  },
  "own-pill": {
    bad: [
      { code: "const badge = toBadge(score);" },
      { code: 'const tile = { id, title, cover, badge: { text: "New" } };' },
    ],
    good: [
      { code: "const tile = { id, title, cover, ...tileText({ rating }) };" },
      { code: 'const at = { badge: ".type-badge" };' },
    ],
  },
  "list-tile": {
    bad: [{ code: "const tile = { id, title, cover, link: { request: { page: 1, listId: id } } };" }],
    good: [
      { code: "const row = { id, title, viewMoreLink: { request: { page: 1, listId: id } } };" },
      { code: 'const at = { cover: "img", title: "h3" };' },
      { code: 'const at = { cover: "img", link: "a.title", title: "h3" };' },
    ],
  },
  "divider-comment": {
    bad: [{ code: "// ======= Browsing =======\nconst x = 1;" }],
    good: [{ code: "// The site repeats a title --- once per language.\nconst x = 1;" }],
  },
  "lowercase-title": {
    bad: [{ code: 'const x = [{ id: "a", title: "action" }];' }],
    good: [
      { code: 'const x = [{ id: "action", title: "Action" }];' },
      { code: 'const x = [{ id: "a", title: "mirror.test" }];' },
    ],
  },
  "unused-export": {
    bad: [{ code: "export const left = 1;" }, { code: "export function left() {}" }],
    good: [{ code: "export const kept = 1; use(kept);" }, { code: "export class Target {}" }],
  },
};

test("every rule has something that breaks it and something that does not", () => {
  assert.deepEqual(Object.keys(CASES).sort(), RULES.map(({ id }) => id).sort());
});

for (const rule of RULES) {
  test(`${rule.id} catches what it is for and nothing else`, () => {
    const { bad, good } = CASES[rule.id];
    assert.ok(bad.length > 0 && good.length > 0);
    for (const input of bad) {
      const found = sourceRuleProblems(source(input), [rule]);
      assert.equal(found.length, 1, JSON.stringify(input));
      assert.equal(found[0].level, rule.level);
      assert.ok(found[0].file, "a problem names its file");
    }
    for (const input of good) {
      assert.deepEqual(sourceRuleProblems(source(input), [rule]), [], JSON.stringify(input));
    }
  });
}

test("an exemption quiets its rule for that source, and must still be needed", () => {
  const code = 'client.addHeaders({ "user-agent": "Mozilla" });';
  const [name] = Object.keys(EXEMPT["user-agent"]);
  const rules = RULES.filter(({ id }) => id === "user-agent");
  assert.deepEqual(sourceRuleProblems(source({ name, code }), rules), []);
  const [stale] = sourceRuleProblems(source({ name }), rules);
  assert.match(stale.message, /no longer needs its exemption/);
});

test("a problem points at its own line", () => {
  const code = '\n\nconst x = [{ id: "a", title: "A " }];';
  assert.equal(sourceRuleProblems(source({ code }))[0].line, 3);
});
