/* SPDX-License-Identifier: GPL-3.0-or-later */

/**
 * Says whether the app's documentation or toolchain has moved on since the guides were last
 * checked against them.
 *
 * `platform.md` and `api.md` condense the docs site and the two packages at the versions
 * below. A newer release is not a failure, only work: read what changed, fold it into the
 * guides, then move these marks. It reports and never fails, because a third party
 * publishing is no fault in this repository.
 */

import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

const CHECKED = {
  "@mana-app/types": "0.1.1",
  "@mana-app/dev": "0.2.0",
  docs: "79eab09cb0e9263ccd0c2c03fae1bfb494d8bc1c",
};
const DOCS_REPOSITORY = "https://github.com/Mana-iOS/mana-ios.github.io";

const inActions = process.env.GITHUB_ACTIONS === "true";
const moved = [];

function say(what, now, then) {
  if (now === then) return console.log(`current  ${what} ${now}`);
  moved.push(what);
  const line = `${what} is at ${now}; the guides were checked against ${then}`;
  console.log(inActions ? `::warning::${line}` : `MOVED    ${line}`);
}

async function latest(name) {
  const response = await fetch(`https://registry.npmjs.org/${name.replace("/", "%2f")}`);
  if (!response.ok) throw new Error(`the registry answered ${response.status} for ${name}`);
  return (await response.json())["dist-tags"].latest;
}

const manifest = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
try {
  for (const name of ["@mana-app/types", "@mana-app/dev"]) {
    const wanted = (manifest.dependencies?.[name] ?? manifest.devDependencies?.[name])?.replace(/^\D+/, "");
    say(`${name} in package.json`, wanted, CHECKED[name]);
    say(`${name} published`, await latest(name), CHECKED[name]);
  }
  const head = execFileSync("git", ["ls-remote", DOCS_REPOSITORY, "HEAD"], { encoding: "utf8" });
  say("docs site", head.split(/\s/)[0], CHECKED.docs);
} catch (error) {
  console.log(`could not check: ${error.message}`);
}
if (moved.length > 0) {
  console.log("\nRead what changed, fold it into platform.md and api.md, then update CHECKED here.");
}
