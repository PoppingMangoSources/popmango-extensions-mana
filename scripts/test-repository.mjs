import assert from "node:assert/strict";
import { test } from "node:test";
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import {
  markdownProblems,
  mentionProblems,
  sourceProblems,
  staleHelpers,
  workflowProblems,
} from "./check-repository.mjs";
import { SectionStyle } from "@mana-app/types";
import { movedSite, tileNotes, verify } from "./verify-source.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));

test("parse source rules as code, excluding comments and strings", () => {
  assert.deepEqual(
    sourceProblems('// const x: any = fetch("url");\nconst x = "optional: false";', "file.ts"),
    [],
  );
  for (const code of [
    "const x: any = 1;",
    "const x = { optional: false };",
    "fetch('url');",
    "new TextDecoder();",
    "class S { getPageTransport() { return new HttpClient(); } }",
  ]) {
    assert.ok(sourceProblems(code, "file.ts").length > 0, code);
  }
  assert.deepEqual(
    sourceProblems(
      'page.evaluate(async () => { const r = await fetch("url"); return r.text(); });',
      "file.ts",
    ),
    [],
  );
  assert.deepEqual(
    sourceProblems(
      "const client = new HttpClient(); class S { getPageTransport() { return client; } }",
      "file.ts",
    ),
    [],
  );
});

const workflow = `name: Test
on: [push]
jobs:
  test:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v7
        with:
          fetch-depth: 0
      - run: bun run validate --event
`;
test("reject skipped, missing, interpolated and duplicate workflow validation", () => {
  assert.deepEqual(workflowProblems(workflow, "test.yaml"), []);
  for (const broken of [
    workflow.replace("bun run validate --event", "echo skipped"),
    workflow.replace(
      "      - run: bun run validate --event",
      "      - if: false\n        run: bun run validate --event",
    ),
    workflow.replace(
      "      - run: bun run validate --event",
      "      - continue-on-error: true\n        run: bun run validate --event",
    ),
    workflow.replace("fetch-depth: 0", "fetch-depth: 1"),
    workflow.replace("bun run validate --event", "echo ${{ inputs.source }}"),
    workflow + "name: duplicate\n",
  ])
    assert.ok(workflowProblems(broken, "test.yaml").length > 0, broken);
  const publishFirst = workflow
    .replace("name: Test", "name: Deploy")
    .replace(
      "      - run: bun run validate --event",
      "      - uses: peaceiris/actions-gh-pages@v4\n      - run: bun run validate --event",
    );
  assert.ok(
    workflowProblems(publishFirst, "deploy.yaml").some((error) =>
      error.includes("publishing must follow"),
    ),
  );
});

test("local documentation links must resolve from their actual location", (t) => {
  const directory = fs.mkdtempSync(path.join(tmpdir(), "mana-docs-"));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  fs.writeFileSync(path.join(directory, "AGENTS.md"), "rules");
  assert.deepEqual(markdownProblems("[rules](AGENTS.md)", "README.md", directory), []);
  assert.equal(markdownProblems("[rules](missing.md)", "README.md", directory).length, 1);
});

test("a link that would notify another repository is refused, and our own is not", () => {
  for (const text of [
    "See https://github.com/someone/else/pull/12",
    "// from github.com/someone/else/commit/abc123",
    "Fixes someone/else#12",
  ])
    assert.equal(mentionProblems(text, "a.md").length, 1, text);
  assert.deepEqual(
    mentionProblems(
      "https://github.com/PoppingMangoSources/popmango-extensions-mana/pull/1 https://github.com/someone/else #fff",
      "a.md",
    ),
    [],
  );
});

test("a guide cannot describe a shared helper that is gone", () => {
  const code = "export function kept() {}";
  assert.deepEqual(staleHelpers("`kept(url)` reads a page.", code, "toolkit.md"), []);
  assert.equal(staleHelpers("- `gone(url, x)` reads a page.", code, "toolkit.md").length, 1);
});

test("the live check knows a moved site and a tile that fights its layout", () => {
  assert.equal(movedSite("https://site.test", "https://www.site.test/home"), undefined);
  assert.match(movedSite("https://site.test", "https://site.example/"), /site\.example/);

  const detailed = { title: "Latest", style: SectionStyle.DetailedVerticalList };
  const covers = { title: "Popular", style: SectionStyle.SimpleSingleRow };
  const pill = { badge: { text: "Manga" } };
  assert.equal(tileNotes(detailed, [pill]).length, 1);
  assert.equal(tileNotes(covers, [pill]).length, 0);
  assert.equal(tileNotes(covers, [{ subtitle: "A \u2022 B \u2022 C" }]).length, 1);
  assert.equal(tileNotes(covers, [{ subtitle: "Ch. 1 \u2022 2h ago" }]).length, 0);
  assert.equal(tileNotes(covers, [{ subtitle: "Chapter 1 \u2022 2h ago" }]).length, 1);
  assert.equal(tileNotes(covers, [{ subtitle: "Ongoing \u2022 Ch. 1" }]).length, 1);
  assert.equal(tileNotes(covers, [{ subtitle: "12 Chapters \u2022 Ongoing" }]).length, 0);
  const said = { subtitle: "Ch. 1", info: [{ key: "Latest", value: "Ch. 1" }] };
  assert.equal(tileNotes(detailed, [said]).length, 1);
});

function fixture(t) {
  const cwd = fs.mkdtempSync(path.join(tmpdir(), "mana-source-rules-"));
  t.after(() => fs.rmSync(cwd, { recursive: true, force: true }));
  const write = (file, text) => {
    fs.mkdirSync(path.dirname(path.join(cwd, file)), { recursive: true });
    fs.writeFileSync(path.join(cwd, file), text);
  };
  fs.symlinkSync(path.join(root, "node_modules"), path.join(cwd, "node_modules"), "dir");
  for (const script of ["check-sources.mjs", "source-rules.mjs"]) {
    write(`scripts/${script}`, fs.readFileSync(path.join(root, "scripts", script), "utf8"));
  }
  write("assets/Fake.png", fs.readFileSync(path.join(root, "assets/Repository.png")));
  write("dist/assets/Fake.png", "image");
  write("media/sources/fake.png", "image");
  write(
    "scripts/probes/Fake.json",
    JSON.stringify({ query: "title", contentId: "", chapterId: "" }),
  );
  fs.mkdirSync(path.join(cwd, "src/common"), { recursive: true });
  const source = (version, suffix = "", id = "fake") => {
    write(
      "src/Fake/main.ts",
      `const info = { id: "${id}", version: "${version}" }; export class Target { getChapters() {} } ${suffix}`,
    );
    write(
      "dist/sources.json",
      JSON.stringify({
        sources: [
          {
            id,
            name: "Fake",
            path: "Fake",
            version,
            thumbnail: "Fake.png",
            supportedLanguages: ["en_US"],
            environment: "source",
            intents: 2 ** 21,
          },
        ],
      }),
    );
  };
  source("1.0.0");
  write("CHANGELOG.md", "## Fake (current: v1.0.0)\n\n### Added\n- Added the source.\n");
  const git = (...args) =>
    execFileSync("git", args, { cwd, encoding: "utf8", stdio: "pipe" }).trim();
  git("init", "-q");
  git("config", "user.name", "Test");
  git("config", "user.email", "test@example.com");
  git("add", "src", "CHANGELOG.md");
  git("-c", "commit.gpgsign=false", "commit", "-qm", "Initial source");
  const check = () =>
    spawnSync(process.execPath, ["scripts/check-sources.mjs", "--base", "HEAD"], {
      cwd,
      encoding: "utf8",
    });
  return { cwd, write, source, check, git };
}

test("a template change needs a new version from the sources built on it", (t) => {
  const { write, source, check, git } = fixture(t);
  const uses = 'import { Base } from "../templates/shared/base.ts"; new Base();';
  write("src/templates/shared/base.ts", "export class Base { run() { return 1; } }\n");
  source("1.0.0", uses);
  git("add", "src");
  git("-c", "commit.gpgsign=false", "commit", "-qm", "Use a template");
  assert.equal(check().status, 0);

  write("src/templates/shared/base.ts", "export class Base { run() { return 2; } }\n");
  assert.notEqual(check().status, 0);
  source("1.0.1", uses);
  write("CHANGELOG.md", "## Fake (current: v1.0.1)\n\n### Fixed\n- Fixed the template.\n");
  const { status, stdout } = check();
  assert.equal(status, 0, stdout);

  write("src/templates/shared/base.ts", "export class Base {} export class Target {}\n");
  assert.notEqual(check().status, 0);
});

test("a source can start from another one on the same template", (t) => {
  const cwd = fs.mkdtempSync(path.join(tmpdir(), "mana-new-source-like-"));
  t.after(() => fs.rmSync(cwd, { recursive: true, force: true }));
  fs.mkdirSync(path.join(cwd, "scripts"));
  fs.copyFileSync(path.join(root, "scripts/new-source.mjs"), path.join(cwd, "scripts/new-source.mjs"));
  for (const name of ["GenzToon", "Webnex"]) {
    fs.cpSync(path.join(root, "src", name), path.join(cwd, "src", name), { recursive: true });
  }
  const scaffold = (like) =>
    spawnSync(
      process.execPath,
      ["scripts/new-source.mjs", "Fresh", "--url", "https://fresh.test", "--like", like],
      { cwd, encoding: "utf8" },
    );
  assert.notEqual(scaffold("Webnex").status, 0, "a source without a template is no start");
  assert.equal(scaffold("GenzToon").status, 0);
  const main = fs.readFileSync(path.join(cwd, "src/Fresh/main.ts"), "utf8");
  assert.match(main, /id: "fresh"/);
  assert.match(main, /version: "1\.0\.0"/);
  assert.match(main, /owningLinks: \["fresh\.test"\]/);
  assert.doesNotMatch(main, /genz/i);
  assert.match(main, /name: "PoppingMango"/);
});

test("a scaffolded source starts at 1.0.0 and meets a challenge on its home page", (t) => {
  const cwd = fs.mkdtempSync(path.join(tmpdir(), "mana-new-source-"));
  t.after(() => fs.rmSync(cwd, { recursive: true, force: true }));
  fs.mkdirSync(path.join(cwd, "scripts"));
  fs.copyFileSync(path.join(root, "scripts/new-source.mjs"), path.join(cwd, "scripts/new-source.mjs"));
  fs.cpSync(path.join(root, "src/Template"), path.join(cwd, "src/Template"), { recursive: true });
  fs.writeFileSync(path.join(cwd, "CHANGELOG.md"), "# Changelog\n\n## Old (current: v1.2.0)\n");
  execFileSync(
    process.execPath,
    ["scripts/new-source.mjs", "Fresh", "--id", "fresh", "--url", "https://fresh.test"],
    { cwd, stdio: "pipe" },
  );
  const main = fs.readFileSync(path.join(cwd, "src/Fresh/main.ts"), "utf8");
  assert.match(main, /version: "1\.0\.0"/);
  assert.match(main, /await this\.ensureClearance\(\);/);
  assert.match(
    fs.readFileSync(path.join(cwd, "CHANGELOG.md"), "utf8"),
    /## Fresh \(current: v1\.0\.0\)/,
  );
});

test("changed source must bump exactly one patch and add its CHANGELOG entry", (t) => {
  const { source, check, write } = fixture(t);
  assert.equal(check().status, 0);
  source("1.0.0", "// changed implementation");
  assert.equal(check().status, 1, "unchanged version cannot hide a source edit");
  source("1.1.1");
  assert.equal(check().status, 1, "minor bump keeping its patch rejected");
  source("2.0.0");
  assert.equal(check().status, 1, "major bump rejected");
  source("1.0.2");
  assert.equal(check().status, 1, "skipped patch rejected");
  source("1.0.1");
  assert.equal(check().status, 1, "missing changelog rejected");
  write("CHANGELOG.md", "## Fake (current: v1.0.1)\n\n### Fixed\n- Fixed the source.\n");
  assert.equal(check().status, 0);
  source("1.0.1", "", "renamed");
  assert.equal(check().status, 1, "saved source identity cannot change");
});

test("a source rule's error stops the check and its note does not", (t) => {
  const { source, check, write } = fixture(t);
  write("CHANGELOG.md", "## Fake (current: v1.0.1)\n\n### Fixed\n- Fixed the source.\n");
  source("1.0.1", 'page.evaluateScript("1");');
  const noted = check();
  assert.equal(noted.status, 0, noted.stdout);
  assert.match(noted.stdout, /src\/Fake\/main\.ts:1 uses evaluateScript/);
  source("1.0.1", 'const list = [{ id: "a", title: "A " }];');
  const broken = check();
  assert.equal(broken.status, 1);
  assert.match(broken.stdout, /has stray spaces \(option-list\)/);
});

test("a bundle path with a dot fails, as the app would not add .mana to it", (t) => {
  const { source, check, write, cwd } = fixture(t);
  source("1.0.0");
  const catalog = JSON.parse(fs.readFileSync(path.join(cwd, "dist/sources.json"), "utf8"));
  catalog.sources.push({ ...catalog.sources[0], id: "dotted", name: "fa.ke", path: "fa.ke" });
  write("dist/sources.json", JSON.stringify(catalog));
  const dotted = check();
  assert.equal(dotted.status, 1);
  assert.match(dotted.stderr, /fa\.ke: a bundle's path must not contain a dot/);
});

test("missing catalog entries, probe queries, icons and languages fail", (t) => {
  const { source, check, write, cwd } = fixture(t);
  write("dist/sources.json", JSON.stringify({ sources: [] }));
  assert.equal(check().status, 1);
  source("1.0.0");
  write("scripts/probes/Fake.json", "{}");
  assert.equal(check().status, 1);
  write("scripts/probes/Fake.json", '{"query":"title"}');
  const catalog = JSON.parse(fs.readFileSync(path.join(cwd, "dist/sources.json"), "utf8"));
  catalog.sources[0].supportedLanguages = [];
  write("dist/sources.json", JSON.stringify(catalog));
  assert.equal(check().status, 1);
  source("1.0.0");
  fs.rmSync(path.join(cwd, "assets/Fake.png"));
  assert.equal(check().status, 1);
});

test("blank probe ids still exercise details, chapters and reader using search results", async (t) => {
  const directory = fs.mkdtempSync(path.join(tmpdir(), "mana-contract-"));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  const bundle = path.join(directory, "Fixture.mana");
  fs.writeFileSync(
    bundle,
    `globalThis.Target = class {
    info = { id: "fixture", name: "Fixture", version: "1.0.0" };
    async search() { return { isLastPage: true, results: [{ id: "title", title: "Title", cover: "" }] }; }
    async getContent(id) { if (id !== "title") throw Error("wrong title"); return { title: "Title", cover: "" }; }
    async getChapters() { return [{ chapterId: "chapter", title: "Chapter 1", number: 1, index: 0, date: new Date(1000) }]; }
    async getChapterData(id, chapter) { if (id !== "title" || chapter !== "chapter") throw Error("reader was not selected"); return { text: "A chapter of text" }; }
  };`,
  );
  const { results } = await verify(
    "Fixture",
    { query: "title", contentId: "", chapterId: "" },
    false,
    bundle,
  );
  for (const name of ["getContent", "getChapters", "getChapterData"])
    assert.equal(results.find((result) => result.name === name)?.status, "pass", name);
});
