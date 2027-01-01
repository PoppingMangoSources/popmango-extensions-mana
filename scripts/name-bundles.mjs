/* SPDX-License-Identifier: GPL-3.0-or-later */
// @ts-check

/**
 * Gives every built bundle the name of its source's folder.
 *
 * The toolchain names a bundle after the name the app shows. The app adds `.mana` to that only
 * when it has no extension of its own, so a source shown as "yaoi.me" was asked for at
 * `sources/yaoi.me` and its 404 page was run as the source. Runs in `postbuild`.
 */

import fs from "node:fs";
import path from "node:path";

const ROOT = process.cwd();
const SRC = path.join(ROOT, "src");
const BUNDLES = path.join(ROOT, "dist", "sources");
const MANIFEST = path.join(ROOT, "dist", "sources.json");

/** @param {string} id */
function folderOf(id) {
  const folder = fs.readdirSync(SRC).find((name) => {
    const main = path.join(SRC, name, "main.ts");
    if (!fs.existsSync(main)) return false;
    return /\binfo\b[^={]*=\s*\{\s*id:\s*"([^"]+)"/.exec(fs.readFileSync(main, "utf8"))?.[1] === id;
  });
  if (!folder) throw new Error(`No folder in src/ declares the source "${id}"`);
  return folder;
}

const manifest = JSON.parse(fs.readFileSync(MANIFEST, "utf8"));
let renamed = false;
for (const source of manifest.sources) {
  if (fs.existsSync(path.join(SRC, source.path))) continue;
  const folder = folderOf(source.id);
  fs.renameSync(
    path.join(BUNDLES, `${source.path}.mana`),
    path.join(BUNDLES, `${folder}.mana`),
  );
  source.path = folder;
  renamed = true;
}
if (renamed) fs.writeFileSync(MANIFEST, JSON.stringify(manifest, null, 2));
