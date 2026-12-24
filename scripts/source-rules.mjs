/* SPDX-License-Identifier: GPL-3.0-or-later */

/**
 * The rules that read a source's code rather than its build.
 *
 * Each one is a function of the source alone, so `test-source-rules.mjs` can hand it a line
 * that breaks it and a line that does not. A rule there without both is a failing test: a
 * check nobody has seen fail is not known to work.
 *
 * `error` stops the build. `note` is a judgement call, printed for whoever is changing that
 * source and never failing anything. Add a rule here only for something the guides already
 * say, and only as an error when nothing legitimate breaks it.
 */

import { parseSync } from "oxc-parser";

/** Sources a rule does not fit, and why. One that stops being needed is itself an error. */
export const EXEMPT = {
  "user-agent": {
    MangaDex: "refuses every browser's user-agent, and the app's own is one",
    Mangago: "answers its reader and its listings to different ones",
  },
};

const CLIENT_FACTORIES = new Set(["buildClient", "imageClient"]);
const SMALL_ICON = 128;

function walk(node, visit, parents = []) {
  visit(node, parents);
  const inside = [...parents, node];
  for (const value of Object.values(node)) {
    for (const child of Array.isArray(value) ? value : [value]) {
      if (child?.type) walk(child, visit, inside);
    }
  }
}

const literal = (node) =>
  node?.type === "Literal" && typeof node.value === "string" ? node.value : undefined;

const propertiesOf = (node) =>
  new Map(
    (node?.type === "ObjectExpression" ? node.properties : [])
      .filter((property) => property.type === "Property" && !property.computed)
      .map((property) => [property.key.name ?? property.key.value, property.value]),
  );

/** The arrays of `{ id, title }` a source offers as options, sorts or rows. */
function optionLists(file, found) {
  walk(file.ast, (node) => {
    if (node.type !== "ArrayExpression") return;
    const entries = node.elements
      .filter((element) => element?.type === "ObjectExpression")
      .map((element) => ({ node: element, properties: propertiesOf(element) }))
      .filter(({ properties }) => properties.has("id") && properties.has("title"));
    if (entries.length > 0) found(entries);
  });
}

/** Width and height of a PNG, or nothing when the bytes are not one. */
export function pngSize(bytes) {
  if (!bytes || bytes.length < 24) return undefined;
  if (bytes.toString("latin1", 0, 8) !== "\x89PNG\r\n\x1a\n") return undefined;
  return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) };
}

export const RULES = [
  {
    id: "user-agent",
    level: "error",
    check({ files }, report) {
      for (const file of files) {
        walk(file.ast, (node) => {
          const isKey =
            node.type === "Property" &&
            String(node.key.name ?? node.key.value).toLowerCase() === "user-agent";
          const isSet =
            node.type === "CallExpression" &&
            literal(node.arguments[0])?.toLowerCase() === "user-agent" &&
            ["set", "addHeader"].includes(node.callee.property?.name);
          if (isKey || isSet) {
            report(file, node, "writes its own user-agent, which a Cloudflare clearance won't match");
          }
        });
      }
    },
  },
  {
    id: "client-per-call",
    level: "error",
    check({ files }, report) {
      for (const file of files) {
        walk(file.ast, (node, parents) => {
          const name = node.callee?.name;
          const builds =
            (node.type === "NewExpression" && name === "HttpClient") ||
            (node.type === "CallExpression" && CLIENT_FACTORIES.has(name));
          if (!builds) return;
          const inMethod = parents.some((parent) => parent.type === "MethodDefinition");
          const kept = parents.some(
            (parent) => parent.type === "AssignmentExpression" && parent.operator === "??=",
          );
          if (inMethod && !kept) {
            report(file, node, "builds a client on every call, so nothing limits its requests");
          }
        });
      }
    },
  },
  {
    id: "option-list",
    level: "error",
    check({ files }, report) {
      for (const file of files) {
        optionLists(file, (entries) => {
          const seen = new Set();
          for (const { node, properties } of entries) {
            const id = literal(properties.get("id"));
            const title = literal(properties.get("title"));
            if (id !== undefined && seen.has(id)) report(file, node, `lists the id "${id}" twice`);
            if (id !== undefined) seen.add(id);
            if (title !== undefined && title !== title.trim().replace(/\s+/g, " ")) {
              report(file, node, `the title ${JSON.stringify(title)} has stray spaces`);
            }
          }
          const defaults = entries.filter(
            ({ properties }) => properties.get("isDefault")?.value === true,
          );
          if (defaults.length > 1) report(file, defaults[1].node, "marks two options as the default");
        });
      }
    },
  },
  {
    id: "owning-links",
    level: "error",
    check({ files, website }, report) {
      const host = /^https?:\/\/(?:www\.)?([^/:]+)/i.exec(website ?? "")?.[1]?.toLowerCase();
      if (!host) return;
      for (const file of files) {
        walk(file.ast, (node) => {
          if (node.type !== "Property" || node.key.name !== "owningLinks") return;
          // A list worked out from the source's mirrors can't be read here.
          if (node.value.type !== "ArrayExpression") return;
          const links = node.value.elements.map((element) => literal(element)?.toLowerCase());
          if (!links.some((link) => link?.replace(/^www\./, "") === host)) {
            report(file, node, `owningLinks leaves out ${host}, so its links won't open here`);
          }
        });
      }
    },
  },
  {
    id: "icon",
    level: "error",
    check({ icon }, report) {
      if (!icon) return;
      const size = pngSize(icon.bytes);
      if (!size) report(icon, undefined, "is not a PNG");
      else if (size.width !== size.height) {
        report(icon, undefined, `is ${size.width}x${size.height}, and the app draws a square`);
      }
    },
  },
  {
    id: "small-icon",
    level: "note",
    check({ icon }, report) {
      const size = pngSize(icon?.bytes);
      if (size && size.width < SMALL_ICON) {
        report(icon, undefined, `is only ${size.width} pixels wide, which looks soft in the app`);
      }
    },
  },
  {
    id: "evaluate-script",
    level: "note",
    check({ files }, report) {
      for (const file of files) {
        walk(file.ast, (node) => {
          if (node.type === "CallExpression" && node.callee.property?.name === "evaluateScript") {
            report(file, node, "uses evaluateScript, and a second one on the same page throws");
          }
        });
      }
    },
  },
  {
    id: "webview-seconds",
    level: "error",
    check({ files }, report) {
      const tooLong = (options) =>
        ["timeout", "idleTimeout"].find((key) => {
          const value = propertiesOf(options).get(key);
          return value?.type === "Literal" && typeof value.value === "number" && value.value >= 1000;
        });
      for (const file of files) {
        walk(file.ast, (node) => {
          if (node.type !== "CallExpression" || node.callee.type !== "MemberExpression") return;
          const method = node.callee.property?.name;
          const options =
            method === "create" && node.callee.object?.name === "WebViewPage"
              ? node.arguments[0]
              : method === "goto"
                ? node.arguments[1]
                : undefined;
          const key = tooLong(options);
          if (key) report(file, node, `gives a WebView \`${key}\` in milliseconds; it takes seconds`);
        });
      }
    },
  },
  {
    id: "own-pill",
    level: "error",
    check({ files }, report) {
      // The order is one list in src/common/highlights.ts, and a source with a list of its own
      // is how the same fact came to be a pill in one source and a subtitle in the next.
      for (const file of files) {
        walk(file.ast, (node) => {
          if (node.type === "CallExpression" && node.callee.name === "toBadge") {
            report(file, node, "makes a pill of its own; tileText or toHighlight picks it");
          }
          const tile = propertiesOf(node);
          if (tile.has("badge") && tile.has("cover")) {
            report(file, tile.get("badge"), "makes a pill of its own; tileText or toHighlight picks it");
          }
        });
      }
    },
  },
  {
    id: "list-tile",
    level: "error",
    check({ files }, report) {
      for (const file of files) {
        walk(file.ast, (node) => {
          const tile = propertiesOf(node);
          // Where a parser keeps its selectors, `link` is a string rather than somewhere to go.
          if (tile.has("cover") && tile.has("link") && literal(tile.get("link")) === undefined) {
            report(file, tile.get("link"), "draws a cover that opens a list instead of a title");
          }
        });
      }
    },
  },
  {
    id: "divider-comment",
    level: "note",
    check({ files }, report) {
      for (const file of files) {
        const first = file.comments.find(({ value }) => /^\s*[-=*#]{3,}.*[-=*#]{3,}\s*$/.test(value));
        if (first && first.type === "Line") {
          report(file, first, "has divider comments, which say what the code is and not why");
        }
      }
    },
  },
  {
    id: "lowercase-title",
    level: "note",
    check({ files }, report) {
      for (const file of files) {
        optionLists(file, (entries) => {
          for (const { node, properties } of entries) {
            const title = literal(properties.get("title"));
            // A mirror is listed by its address, which has no capital to be missing.
            if (title && /^\p{Ll}/u.test(title) && !/^\S+\.\S+$/.test(title)) {
              report(file, node, `shows the reader "${title}" without a capital`);
            }
          }
        });
      }
    },
  },
  {
    id: "unused-export",
    level: "note",
    check({ files }, report) {
      const names = (file) => file.code.match(/[A-Za-z_$][\w$]*/g) ?? [];
      const uses = new Map();
      for (const name of files.flatMap(names)) uses.set(name, (uses.get(name) ?? 0) + 1);
      for (const file of files) {
        for (const statement of file.ast.body) {
          if (statement.type !== "ExportNamedDeclaration") continue;
          const { declaration } = statement;
          const declared = declaration?.declarations?.map(({ id }) => id) ?? [declaration?.id];
          for (const id of declared) {
            if (id?.name && id.name !== "Target" && uses.get(id.name) === 1) {
              report(file, statement, `exports ${id.name}, which nothing uses`);
            }
          }
        }
      }
    },
  },
];

/** A file as the rules read it. */
export function parseFile(file, code) {
  const { program, comments } = parseSync(file, code);
  return { file, code, ast: program, comments };
}

/** Everything the rules have to say about one source, errors and notes together. */
export function sourceRuleProblems(source, rules = RULES) {
  const problems = [];
  for (const { id, level, check } of rules) {
    const found = [];
    check(source, (where, node, message) => {
      const line = node ? where.code.slice(0, node.start).split("\n").length : undefined;
      found.push({ rule: id, level, file: where.file, line, message });
    });
    const reason = EXEMPT[id]?.[source.name];
    if (!reason) problems.push(...found);
    else if (found.length === 0) {
      problems.push({
        rule: id,
        level: "error",
        file: "scripts/source-rules.mjs",
        message: `${source.name} no longer needs its exemption`,
      });
    }
  }
  return problems;
}
