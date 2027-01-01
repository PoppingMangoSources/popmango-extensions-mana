#!/usr/bin/env node
/* SPDX-License-Identifier: GPL-3.0-or-later */

/**
 * The repository's own rules, made enforceable.
 *
 * AGENTS.md, `.claude/skills/mana-extension/SKILL.md` and its references describe how a
 * source has to be shaped. Every rule they list is one that has already shipped broken at
 * least once, and every one of those failures was silent: the bundler strips types without
 * checking them, a missing icon draws a placeholder without an error, and an intent that is
 * not set is a feature the app simply never offers.
 *
 * `verify-source.mjs` is the other half of this and needs the live site. This half needs
 * nothing but the build, so it can gate every push.
 *
 * Usage:
 *   node scripts/check-sources.mjs             # every source
 *   node scripts/check-sources.mjs Kagane      # one source
 *   node scripts/check-sources.mjs --base main # also compare versions against a git ref
 *
 * Notes are judgement calls that fail nothing. They are listed for a source that is named or
 * that changed against the base, and only counted for the rest.
 */

import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

import { SectionStyle } from "@mana-app/types";

import { parseFile, sourceRuleProblems } from "./source-rules.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SRC = path.join(ROOT, "src");
const DIST = path.join(ROOT, "dist");

const GREEN = "[32m";
const RED = "[31m";
const YELLOW = "[33m";
const DIM = "[2m";
const RESET = "[0m";

/** Intent bits, from `references/api.md`. The app reads this mask and nothing else. */
const Intent = {
  preferenceMenuBuilder: 0,
  pageLinkResolver: 3,
  providesSearch: 10,
  providesSearchForm: 11,
  providesSearchSortOptions: 12,
  chaptersInContent: 20,
  providesChapters: 21,
  canHandleURL: 22,
  coverTransport: 25,
  pageTransport: 26,
};

const has = (intents, bit) => (BigInt(intents) & (1n << BigInt(bit))) !== 0n;

/** Patterns that mean a source is written against an API that no longer exists. */
const REMOVED_API = [
  [/\bgetSearchFilters\s*\(/, "getSearchFilters — replaced by getSearchForm"],
  [/\bisNSFW\b/, "Content.isNSFW — replaced by contentRating"],
  [/\bdisableTagNavigation\b/, "SourceConfig.disableTagNavigation — the key was removed"],
  [/\bSearchPickerPresentation\b/, "SearchPickerPresentation — use the matching builder"],
  [/\bNetworkClientBuilder\b/, "NetworkClientBuilder — replaced by HttpClient"],
  [/\bNetwork(?:Client|Request|Response)\b/, "the Network* types — replaced by the Http* ones"],
  [/\bsetStatusValidator\s*\(/, "setStatusValidator — every status now reaches the caller"],
  [
    /\bwillRequestImage\s*\(/,
    "willRequestImage — replaced by getCoverTransport and getPageTransport",
  ],
  [/\bresponseEncoding\b/, "responseEncoding — read the body with bytes() or base64()"],
  [/\boverrideDownloadRequest\s*\(/, "overrideDownloadRequest — removed in Build 55"],
  [/\bgetBrowsePageLinks\s*\(/, "getBrowsePageLinks — removed in Build 55"],
  [/\bgetReadChapterMarkers\s*\(/, "getReadChapterMarkers — removed in Build 55"],
];

const failures = [];
const notes = [];

/**
 * GitHub reads these off the log and pins them to the line they name, so a broken rule
 * shows up on the pull request's diff rather than only in a job nobody opens.
 */
const annotating = process.env.GITHUB_ACTIONS === "true";

function annotate(level, message, where) {
  if (!annotating) return;
  const location = where?.file
    ? `file=${where.file}${where.line ? `,line=${where.line}` : ""},`
    : "";
  // A literal newline would end the workflow command early.
  console.log(`::${level} ${location}title=Source rules::${message.replace(/\n/g, "%0A")}`);
}

function check(source, ok, message, where) {
  if (!ok) {
    failures.push(`${source}: ${message}`);
    annotate("error", `${source}: ${message}`, where);
  }
  return ok;
}

/** Where a pattern first matches, so an annotation can point at the line itself. */
function findInFiles(files, pattern) {
  for (const file of files) {
    const body = read(file) ?? "";
    const match = pattern.exec(body);
    if (!match) continue;
    return {
      file: path.relative(ROOT, file),
      line: body.slice(0, match.index).split("\n").length,
    };
  }
  return undefined;
}

function read(file) {
  return fs.existsSync(file) ? fs.readFileSync(file, "utf-8") : undefined;
}

/** Every `.ts` file under a directory, so a rule can be applied to a whole source. */
function sourceFiles(dir) {
  const found = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) found.push(...sourceFiles(full));
    else if (entry.name.endsWith(".ts")) found.push(full);
  }
  return found;
}

/** The shared templates a source is built on, as directories under src/templates. */
function templatesOf(files) {
  const found = new Set();
  for (const file of files) {
    for (const [, name] of (read(file) ?? "").matchAll(/from "\.\.\/templates\/([\w-]+)\//g)) {
      found.add(path.join(SRC, "templates", name));
    }
  }
  return [...found];
}

/** Where a file was at `ref`. A source renamed to its site's name is the same source, not a new one. */
function pathAt(ref, file) {
  const renamed = execFileSync("git", ["diff", "--name-status", "-M", "--diff-filter=R", ref], {
    cwd: ROOT,
    encoding: "utf-8",
  })
    .split("\n")
    .map((line) => line.split("\t"))
    .find(([, , to]) => to === file);
  return renamed?.[1] ?? file;
}

function versionAt(ref, file) {
  try {
    const blob = execFileSync("git", ["show", `${ref}:${file}`], {
      cwd: ROOT,
      encoding: "utf-8",
      stdio: ["ignore", "pipe", "ignore"],
    });
    return /version:\s*"(\d+\.\d+\.\d+)"/.exec(blob)?.[1];
  } catch {
    return undefined;
  }
}

/**
 * A push bumps the patch digit by one. The minor digit moves only when it is asked for by
 * name (AGENTS.md), and then by one with the patch reset; a major bump is never right.
 */
function checkVersionBump(name, before, after, where, changed) {
  if (!before) {
    check(name, after === "1.0.0", "a new source must start at 1.0.0", where);
    return;
  }
  if (!changed) {
    check(name, before === after, "an unchanged source must retain its version", where);
    return;
  }

  const [oldMajor, oldMinor, oldPatch] = before.split(".").map(Number);
  const [newMajor, newMinor, newPatch] = after.split(".").map(Number);
  const patch = newMajor === oldMajor && newMinor === oldMinor && newPatch === oldPatch + 1;
  const minor = newMajor === oldMajor && newMinor === oldMinor + 1 && newPatch === 0;

  check(
    name,
    patch || minor,
    `version went ${before} → ${after}; the patch digit moves by one, or the minor digit by one with the patch reset`,
    where,
  );
}

function checkSource(source, catalog, changelog, base) {
  const name = source.name;
  const dir = path.join(SRC, source.path);
  const own = sourceFiles(dir);
  const templates = templatesOf(own);
  // What a source inherits from its template is as much its own as what it writes.
  const files = [...own, ...templates.flatMap((template) => sourceFiles(template))];
  const code = files.map((file) => read(file) ?? "").join("\n");
  check(
    name,
    Array.isArray(source.supportedLanguages) && source.supportedLanguages.length > 0,
    "supportedLanguages must not be empty",
  );

  // --- Assets: an icon in the wrong place draws a placeholder and reports nothing.
  const thumb = source.thumbnail ?? "";
  if (thumb && !thumb.startsWith("http")) {
    check(name, !thumb.includes("/"), `thumbnail "${thumb}" must be a bare filename in assets/`);
    check(
      name,
      fs.existsSync(path.join(ROOT, "assets", thumb)),
      `assets/${thumb} is missing — the toolchain packages only the project-root assets/`,
    );
    check(name, fs.existsSync(path.join(DIST, "assets", thumb)), `dist/assets/${thumb} is missing`);
  }
  check(
    name,
    !fs.existsSync(path.join(dir, "assets")),
    "src/<Name>/assets/ is never packaged — move the icon to the project-root assets/",
  );
  // `update-readme.mjs` looks for exactly this path and omits the image if it is absent.
  check(
    name,
    fs.existsSync(path.join(ROOT, "media", "sources", `${source.path.toLowerCase()}.png`)),
    `media/sources/${source.path.toLowerCase()}.png is missing — the README row will have no icon`,
  );

  // --- Probe fixture: without one, the live contract test has nothing to open.
  const probePath = path.join(ROOT, "scripts", "probes", `${source.path}.json`);
  const probeRaw = read(probePath);
  if (check(name, probeRaw !== undefined, `scripts/probes/${source.path}.json is missing`)) {
    let probe;
    try {
      probe = JSON.parse(probeRaw);
    } catch {
      check(name, false, `scripts/probes/${source.path}.json is not valid JSON`);
    }
    if (probe) {
      check(name, Boolean(probe.query?.trim()), "probe must provide a nonempty search query");
    }
  }

  // --- Version and CHANGELOG have to agree; nothing else enforces it.
  check(name, /^\d+\.\d+\.\d+$/.test(source.version), `version "${source.version}" is not X.Y.Z`);
  const escaped = name.replace(/[()]/g, "\\$&");
  const heading = new RegExp(`^## ${escaped} \\(current: v(\\d+\\.\\d+\\.\\d+)\\)`, "m");
  const stated = heading.exec(changelog)?.[1];
  const changelogAt = {
    file: "CHANGELOG.md",
    line: changelog.slice(0, heading.exec(changelog)?.index ?? 0).split("\n").length,
  };
  if (check(name, stated !== undefined, "no CHANGELOG heading", { file: "CHANGELOG.md" })) {
    check(
      name,
      stated === source.version,
      `CHANGELOG says v${stated} but info.version is ${source.version}`,
      changelogAt,
    );
  }
  let changed = false;
  if (base) {
    const before = pathAt(base, `src/${source.path}/main.ts`);
    let previous;
    try {
      previous = execFileSync("git", ["show", `${base}:${before}`], {
        cwd: ROOT,
        encoding: "utf-8",
        stdio: ["ignore", "pipe", "ignore"],
      });
    } catch {}
    // Sort options and the like can have ids of their own above the source's.
    const oldId = previous && /\binfo\b[^={]*=\s*\{\s*id:\s*"([^"]+)"/.exec(previous)?.[1];
    if (oldId) check(name, oldId === source.id, "source id must remain stable for saved libraries");
    changed =
      execFileSync(
        "git",
        [
          "diff",
          "--name-only",
          base,
          "--",
          `src/${source.path}/`,
          `assets/${source.thumbnail}`,
          ...templates.map((template) => `${path.relative(ROOT, template)}/`),
        ],
        {
          cwd: ROOT,
          encoding: "utf-8",
        },
      ).trim() !== "";
    checkVersionBump(
      name,
      versionAt(base, before),
      source.version,
      { file: `src/${source.path}/main.ts` },
      changed,
    );
    if (changed) {
      const delta = execFileSync("git", ["diff", "--unified=0", base, "--", "CHANGELOG.md"], {
        cwd: ROOT,
        encoding: "utf-8",
      });
      check(
        name,
        delta.includes(`+## ${name} (current: v${source.version})`),
        "changed source needs its current-version CHANGELOG entry",
      );
    }
  }

  // --- Intents: the mask is what the app reads, so it has to match the methods.
  const intents = source.intents;
  if (/\bgetChapters\s*\(/.test(code)) {
    check(
      name,
      !has(intents, Intent.chaptersInContent),
      "getChapters exists but chaptersInContent is set — the app will expect inline chapters",
    );
  }
  // A tracker keeps a reading position against an account and serves no chapters of its own.
  if (source.environment === "source") {
    check(
      name,
      has(intents, Intent.providesChapters) || has(intents, Intent.chaptersInContent),
      "neither providesChapters nor chaptersInContent is set — no chapters will ever load",
    );
  }
  for (const [method, bit] of [
    ["getSearchForm", Intent.providesSearchForm],
    ["getSortOptions", Intent.providesSearchSortOptions],
    ["getPreferenceMenu", Intent.preferenceMenuBuilder],
    ["getCoverTransport", Intent.coverTransport],
    ["getPageTransport", Intent.pageTransport],
    ["handleURL", Intent.canHandleURL],
  ]) {
    if (new RegExp(`\\b${method}\\s*\\(`).test(code)) {
      check(
        name,
        has(intents, bit),
        `${method} is written but its intent bit is clear — check that Target extends the class you edited`,
      );
    }
  }
  check(
    name,
    has(intents, Intent.pageLinkResolver) ||
      !/\bgetSectionsForPage\s*\(/.test(code) ||
      !/\bresolvePageSection\s*\(/.test(code),
    "getSectionsForPage and resolvePageSection are both written but the home page bit is clear",
  );

  // --- Removed API surface: these build cleanly and fail silently on the device.
  for (const [pattern, description] of REMOVED_API) {
    const at = findInFiles(files, new RegExp(pattern.source, pattern.flags));
    check(name, at === undefined, `uses ${description}`, at);
  }

  // The app asks `isSourceSetup`, while mana-dev still detects setup by `isRunnerSetup`, so
  // a source with one and not the other either never reports setup or is never asked.
  const sourceSetup = findInFiles(files, /\basync\s+isSourceSetup\s*\(/);
  const runnerSetup = findInFiles(files, /\basync\s+isRunnerSetup\s*\(/);
  check(
    name,
    (sourceSetup === undefined) === (runnerSetup === undefined),
    "defines only one of isSourceSetup and isRunnerSetup — define both",
    sourceSetup ?? runnerSetup,
  );

  // A chapter handed to the book reader only opens there when its title is a novel; listed
  // as a comic it lands in the image reader with nothing to show.
  const bookChapter = findInFiles(files, /\bhtmlChapter\s*\(/);
  check(
    name,
    bookChapter === undefined || findInFiles(files, /ContentType\.NOVEL\b/) !== undefined,
    "returns book chapters but never marks a title ContentType.NOVEL",
    bookChapter,
  );
  // The book reader reads novels now; refusing one by name is a capability left on the floor.
  const proseRefusal = findInFiles(files, /cannot be shown here|text rather than images/);
  check(
    name,
    proseRefusal === undefined,
    "refuses a novel chapter — return it with htmlChapter as a book instead",
    proseRefusal,
  );

  // --- Globals the runtime lacks, and the polyfills mana-dev prepends that src/common already
  // answers — one source should read like the next.
  for (const [pattern, description] of [
    [/\bnew URL\s*\(/, "`new URL` — use UrlBuilder or resolveUrl"],
    [/\bnew URLSearchParams\s*\(/, "`URLSearchParams` — use withQuery"],
    // Explicit browser-scope properties are used inside serialized WebView functions.
    [/(?<![.\w])crypto\.subtle\b/, "`crypto.subtle` — use Cipher and Crypto from @mana-app/types"],
    [/\bnew TextDecoder\s*\(/, "`TextDecoder` — the runtime has none"],
    [/\bnew TextEncoder\s*\(/, "`TextEncoder` — the runtime has none; use utf8ToBytes"],
    [/(?<![.\w])atob\s*\(/, "`atob` — use base64ToBytes"],
    [/(?<![.\w])Buffer\./, "`Buffer` — use the helpers in src/common/bytes.ts"],
    [/[^.\w]fetch\s*\(/, "`fetch` — use HttpClient"],
    [/(?<![.\w])btoa\s*\(/, "`btoa`: the runtime has none; use bytesToBase64"],
    [/\bnew (?:XMLHttpRequest|WebSocket)\b/, "a browser transport the runtime lacks; use HttpClient"],
    [/(?<![.\w])moment(?:\s*\(|\.[a-z])/, "the host's `moment`; use the helpers in src/common/dates.ts"],
  ]) {
    const at = findInFiles(files, new RegExp(pattern.source, pattern.flags));
    check(name, at === undefined, `uses ${description}`, at);
  }

  // --- Section styles: a style outside the enum renders as nothing in particular.
  const styles = [...code.matchAll(/SectionStyle\.(\w+)/g)].map((match) => match[1]);
  for (const style of new Set(styles)) {
    check(name, style in SectionStyle, `SectionStyle.${style} is not a style the app knows`);
  }

  // --- The rules that read the code itself, each with its own test.
  const iconFile = path.join(ROOT, "assets", thumb);
  const problems = sourceRuleProblems({
    name,
    website: source.website,
    files: own.map((file) => parseFile(path.relative(ROOT, file), read(file) ?? "")),
    icon:
      thumb && !thumb.startsWith("http") && fs.existsSync(iconFile)
        ? { file: `assets/${thumb}`, bytes: fs.readFileSync(iconFile) }
        : undefined,
  });
  report(name, problems);

  return { files: files.length, changed, templates };
}

function report(name, problems) {
  for (const { level, rule, file, line, message } of problems) {
    const at = `${file}${line ? `:${line}` : ""}`;
    if (level === "error") check(name, false, `${at} ${message} (${rule})`, { file, line });
    else notes.push({ name, text: `${at} ${message} (${rule})` });
  }
}

/**
 * A template's code is judged once, not once per source. The sources are read with it, since
 * they are what uses its exports, and their own problems are already reported.
 */
function checkTemplate(template, sources) {
  const inside = `${path.relative(ROOT, template)}/`;
  const files = [template, ...sources.map((source) => path.join(SRC, source.path))]
    .flatMap((dir) => sourceFiles(dir))
    .map((file) => parseFile(path.relative(ROOT, file), read(file) ?? ""));
  const name = path.relative(SRC, template);
  const problems = sourceRuleProblems({ name, website: undefined, files, icon: undefined });
  report(
    name,
    problems.filter(({ file }) => file.startsWith(inside)),
  );
  return name;
}

function main() {
  const argv = process.argv.slice(2);
  const baseIndex = argv.indexOf("--base");
  const base = baseIndex >= 0 ? argv[baseIndex + 1] : undefined;
  const only = argv.filter((value, index) => {
    if (value.startsWith("--")) return false;
    return index !== baseIndex + 1 || baseIndex < 0;
  });

  const catalogPath = path.join(DIST, "sources.json");
  if (!fs.existsSync(catalogPath)) {
    console.error(`${RED}dist/sources.json not found — run "bun run build" first${RESET}`);
    process.exit(1);
  }

  const catalog = JSON.parse(fs.readFileSync(catalogPath, "utf-8"));
  const changelog = read(path.join(ROOT, "CHANGELOG.md")) ?? "";

  // A Target in shared code would turn it into an extension of its own.
  for (const shared of ["common", "templates"]) {
    const dir = path.join(SRC, shared);
    for (const file of fs.existsSync(dir) ? sourceFiles(dir) : []) {
      if (/\bclass Target\b/.test(read(file) ?? "")) {
        failures.push(`${shared}: ${path.relative(ROOT, file)} declares a Target class`);
      }
    }
  }
  const actual = fs
    .readdirSync(SRC)
    .filter(
      (name) =>
        name !== "Template" &&
        name !== "common" &&
        name !== "templates" &&
        fs.statSync(path.join(SRC, name)).isDirectory() &&
        sourceFiles(path.join(SRC, name)).some((file) => /\bclass Target\b/.test(read(file) ?? "")),
    );
  for (const name of actual)
    check(
      name,
      catalog.sources.some((source) => source.path === name),
      "source is missing from built catalog",
    );
  for (const field of ["id", "name", "path"]) {
    const values = catalog.sources.map((source) => source[field]);
    check(
      "catalog",
      values.every(Boolean) && new Set(values).size === values.length,
      `${field} must be present and unique`,
    );
  }

  // The app takes what follows a dot for the file's extension and never adds `.mana`.
  const dotted = catalog.sources.filter((source) => source.path?.includes("."));
  if (dotted.length > 0) {
    const paths = dotted.map((source) => source.path).join(", ");
    console.error(`${RED}${paths}: a bundle's path must not contain a dot${RESET}`);
    process.exit(1);
  }

  const sources = catalog.sources.filter(
    (source) => only.length === 0 || only.includes(source.name) || only.includes(source.path),
  );
  if (sources.length === 0) {
    console.error(`${RED}no matching source in dist/sources.json${RESET}`);
    process.exit(1);
  }

  const shown = new Set();
  const users = new Map();
  console.log();
  for (const source of sources) {
    const before = failures.length;
    const { files, changed, templates } = checkSource(source, catalog, changelog, base);
    const broke = failures.length - before;
    if (changed || only.length > 0) shown.add(source.name);
    for (const template of templates) {
      users.set(template, [...(users.get(template) ?? []), source]);
    }
    const mark = broke > 0 ? `${RED}FAIL${RESET}` : `${GREEN}PASS${RESET}`;
    console.log(
      `  ${mark} ${source.name.padEnd(14)} ${DIM}v${source.version}, ${files} files${RESET}`,
    );
  }

  // Naming one source leaves out the others that use its template, so this waits for them all.
  if (only.length === 0) {
    for (const [template, sources] of users) {
      const name = checkTemplate(template, sources);
      if (sources.some((source) => shown.has(source.name))) shown.add(name);
    }
  }

  const listed = notes.filter(({ name }) => shown.has(name));
  if (listed.length > 0) {
    console.log(`\n${YELLOW}Notes: fix these or know why not${RESET}`);
    for (const { name, text } of listed) console.log(`  ${name}: ${text}`);
  }
  const rest = notes.length - listed.length;
  if (rest > 0) {
    console.log(`\n${DIM}${rest} note(s) on other sources; name one to see its own${RESET}`);
  }

  if (failures.length > 0) {
    console.log(`\n${RED}Failures${RESET}`);
    for (const failure of failures) console.log(`  ${failure}`);
    console.log(`\n${RED}${failures.length} rule(s) broken${RESET}\n`);
    process.exit(1);
  }

  console.log(`\n${GREEN}all automated source checks passed${RESET}\n`);
}

main();
