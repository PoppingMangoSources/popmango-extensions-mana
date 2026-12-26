#!/usr/bin/env bun
/* SPDX-License-Identifier: GPL-3.0-or-later */

/**
 * A novel's title says so, once, while Label Novels is on, so a novel and the comic made from it
 * cannot be taken for each other. Every source that keeps novels beside comics offers the switch.
 */

import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";

import { labelNovels, novelTitle } from "../src/common/novels.ts";
import { ManaStore } from "./harness/runtime.mjs";

assert.equal(novelTitle("Solo Leveling", true, true), "Solo Leveling (Novel)");
assert.equal(novelTitle("Solo Leveling", false, true), "Solo Leveling");
assert.equal(novelTitle("Solo Leveling", true, false), "Solo Leveling");
// A label the site wrote itself is not written twice, and goes when the switch is off.
assert.equal(novelTitle("Solo Leveling [Novel]", true, true), "Solo Leveling (Novel)");
assert.equal(novelTitle("Solo Leveling (novel) ", false, true), "Solo Leveling (Novel)");
assert.equal(novelTitle("Solo Leveling (Novel)", true, false), "Solo Leveling");
assert.equal(novelTitle("[ Novel ] Solo Leveling", false, true), "Solo Leveling (Novel)");
assert.equal(novelTitle("[ Novel ] Solo Leveling", false, false), "Solo Leveling");
assert.equal(novelTitle("A Novel Idea", false, true), "A Novel Idea");

assert.deepEqual(
  labelNovels(
    [
      { id: "novel/1", title: "Omniscient Reader" },
      { id: "1", title: "Omniscient Reader" },
    ],
    (id) => id.startsWith("novel/"),
    true,
  ).map(({ title }) => title),
  ["Omniscient Reader (Novel)", "Omniscient Reader"],
);

const WITH_NOVELS = [
  "AsmodeusScans",
  "DivaScans",
  "DrakeScans",
  "EzManga",
  "FlameComics",
  "GenzToon",
  "HiveScans",
  "KaynScans",
  "NyxScans",
  "RinkoComics",
  "RoliaScan",
  "SanaScans",
  "SirenScans",
  "StoneScape",
  "ThunderScans",
  "ValirScans",
  "VioletScans",
  "Yaoime",
];

function load(name) {
  const sandbox = {
    ObjectStore: new ManaStore(),
    SecureStore: new ManaStore(),
    __manaHTTPBridge: {
      requiresOperation: false,
      now: () => Date.now(),
      send: async ({ operation, url }) =>
        operation === 0
          ? { bodyID: "1", sessionID: "test", status: 502, headers: {}, url }
          : { value: "" },
    },
    console,
    setTimeout,
    clearTimeout,
  };
  vm.createContext(sandbox);
  vm.runInContext(
    fs.readFileSync(new URL(`../dist/sources/${name}.mana`, import.meta.url), "utf8"),
    sandbox,
  );
  return new sandbox.Target();
}

/** The switch as the menu draws it: its key carries the source's id in front. */
async function toggle(name) {
  const { sections } = await load(name).getPreferenceMenu();
  return sections
    .flatMap(({ children }) => children ?? [])
    .find(({ id }) => String(id).endsWith(".labelNovels"));
}

for (const name of WITH_NOVELS) {
  const found = await toggle(name);
  assert.ok(found, `${name} has novels beside comics, so it offers Label Novels`);
  assert.equal(found.value, true, `${name} labels novels until the reader turns it off`);
}
// A site of comics alone has nothing to tell apart, and all-novel sites would label every title.
for (const name of ["MadaraScans", "NovelFull", "XCOMIC", "DesireScans"]) {
  assert.equal(await toggle(name), undefined, `${name} has no switch to offer`);
}

console.log(`Novels are labelled, by default, in the ${WITH_NOVELS.length} sources that have them.`);
