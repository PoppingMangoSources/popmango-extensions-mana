// @ts-check
"use strict";

/**
 * Scaffolds a new source from src/Template.
 *
 *   node scripts/new-source.mjs <Name> --id <id> --url <https://site> [--description "..."]
 *   node scripts/new-source.mjs <Name> --url <https://site> --like <Source>
 *
 * Copies the Template directory, rewrites the class name and `info` block,
 * and seeds a CHANGELOG section. `--like` starts from a source built on a shared template in
 * src/templates instead, for a site that runs the same software.
 *
 * The README table is generated from dist/sources.json by `bun run readme`, so
 * it is deliberately left alone here.
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function parseArgs(argv) {
  const args = {
    name: undefined,
    id: undefined,
    url: undefined,
    description: undefined,
    like: undefined,
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--id") args.id = argv[++i];
    else if (arg === "--url") args.url = argv[++i];
    else if (arg === "--description") args.description = argv[++i];
    else if (arg === "--like") args.like = argv[++i];
    else if (!arg.startsWith("-") && !args.name) args.name = arg;
  }
  return args;
}

function fail(message) {
  console.error(`error: ${message}`);
  process.exit(1);
}

function readFile(file) {
  return fs.existsSync(file) ? fs.readFileSync(file, "utf-8") : "";
}

function hostOf(url) {
  return url
    .replace(/^https?:\/\//i, "")
    .replace(/\/.*$/, "")
    .toLowerCase();
}

const args = parseArgs(process.argv.slice(2));

if (!args.name) {
  console.error(
    'usage: node scripts/new-source.mjs <Name> --id <id> --url <https://site> [--description "..."] [--like <Source>]',
  );
  process.exit(2);
}
if (!/^[A-Z][A-Za-z0-9]*$/.test(args.name)) {
  fail(`"${args.name}" must be PascalCase with no spaces — it becomes the directory name`);
}

const name = args.name;
const id = (args.id ?? name.toLowerCase()).trim();
const url = (args.url ?? "").replace(/\/+$/, "");
const description = args.description ?? `Pulls comics from ${hostOf(url) || "the site"}`;

if (!url) fail("--url is required (the site's base URL, e.g. https://example.com)");
if (!/^https?:\/\//i.test(url)) fail(`--url must start with http:// or https:// (got "${url}")`);

const origin = path.join(ROOT, "src", args.like ?? "Template");
if (args.like && !readFile(path.join(origin, "main.ts")).includes('from "../templates/')) {
  fail(`src/${args.like} is not built on a template in src/templates`);
}

const dest = path.join(ROOT, "src", name);
if (fs.existsSync(dest)) fail(`src/${name} already exists`);
if (!fs.existsSync(origin))
  fail(`src/${args.like ?? "Template"} is missing, so there is nothing to copy`);

// -- copy ------------------------------------------------------------------

fs.mkdirSync(dest, { recursive: true });
for (const entry of fs.readdirSync(origin, { withFileTypes: true })) {
  const from = path.join(origin, entry.name);
  const to = path.join(dest, entry.name);
  if (entry.isDirectory()) fs.cpSync(from, to, { recursive: true });
  else fs.copyFileSync(from, to);
}

// -- rewrite main.ts -------------------------------------------------------

const mainPath = path.join(dest, "main.ts");
let main = fs.readFileSync(mainPath, "utf-8");
main = main
  // The template re-exports its class so the build's `class Target` scan does
  // not pick the template up. A real source needs that declaration.
  .replace(
    /\/\/ `new-source` turns this[\s\S]*?export \{ TemplateSource as Target \};/,
    `export class Target extends ${name}Source {}`,
  )
  .replace(/export \{ TemplateSource as Target \};/, `export class Target extends ${name}Source {}`)
  .replace(/class TemplateSource\b/, `class ${name}Source`)
  .replace(/extends TemplateSource\b/, `extends ${name}Source`)
  .replace(/\bid: "[^"]*",/, `id: "${id}",`)
  .replace(/\bname: "[^"]*",/, `name: "${name}",`)
  .replace(/thumbnail: "[^"]*",/, `thumbnail: "${name}.png",`)
  .replace(/version: "[^"]*",/, 'version: "1.0.0",')
  .replace(/description: "[^"]*",/, `description: "${description.replace(/"/g, '\\"')}",`)
  .replace(/const BASE_URL = "[^"]*";/, `const BASE_URL = "${url}";`)
  .replace(/owningLinks: \[[^\]]*\],/, `owningLinks: ["${hostOf(url)}"],`);
fs.writeFileSync(mainPath, main, "utf-8");

// -- rewrite model.ts ------------------------------------------------------

const modelPath = path.join(dest, "model.ts");
if (fs.existsSync(modelPath)) {
  const model = fs
    .readFileSync(modelPath, "utf-8")
    .replace(/export const BASE_URL = "[^"]*";/, `export const BASE_URL = "${url}";`);
  fs.writeFileSync(modelPath, model, "utf-8");
}

// -- probe -----------------------------------------------------------------

const probeDir = path.join(ROOT, "scripts", "probes");
fs.mkdirSync(probeDir, { recursive: true });
fs.writeFileSync(
  path.join(probeDir, `${name}.json`),
  `${JSON.stringify({ query: "batman", contentId: "", chapterId: "" }, null, 2)}\n`,
  "utf-8",
);

// -- CHANGELOG -------------------------------------------------------------

const changelogPath = path.join(ROOT, "CHANGELOG.md");
if (fs.existsSync(changelogPath)) {
  const changelog = fs.readFileSync(changelogPath, "utf-8");
  if (!changelog.includes(`## ${name} (current:`)) {
    const section = `## ${name} (current: v1.0.0)\n\n### Added\n\n- Initial release.\n\n`;
    const firstSection = changelog.indexOf("\n## ");
    const updated =
      firstSection === -1
        ? `${changelog.trimEnd()}\n\n${section}`
        : `${changelog.slice(0, firstSection + 1)}${section}${changelog.slice(firstSection + 1)}`;
    fs.writeFileSync(changelogPath, updated, "utf-8");
  }
}

console.log(`created src/${name}`);
console.log("");
console.log("next:");
console.log(`  1. drop an icon at assets/${name}.png (project root, not src/)`);
console.log(
  args.like
    ? `  2. set what this site has that ${args.like} does not in src/${name}/main.ts`
    : `  2. fill in the selectors in src/${name}/main.ts and the filters in model.ts`,
);
console.log(`  3. put a real contentId in scripts/probes/${name}.json — empty skips`);
console.log("     getContent, getChapters and getChapterData without saying so");
console.log(`  4. bun run typecheck && bun run build && bun run verify ${name}`);
console.log("  5. bun run readme to add it to the README table");
