/* SPDX-License-Identifier: GPL-3.0-or-later */

/**
 * The rows of a Next.js page's data, one `id:json` per line. A text row, `id:T<hex>,…`, is that many UTF-8
 * bytes with no newline after it, so the row that follows starts on the same line.
 */
export function parseFlight(payload: string): unknown[] {
  const rows = new Map<string, unknown>();
  let at = 0;
  while (at < payload.length) {
    const colon = payload.indexOf(":", at);
    if (colon < 0) break;
    const id = payload.slice(at, colon);
    if (payload[colon + 1] === "T") {
      const comma = payload.indexOf(",", colon);
      let left = Number.parseInt(payload.slice(colon + 2, comma), 16);
      at = comma + 1;
      const start = at;
      while (left > 0 && at < payload.length) {
        const code = payload.codePointAt(at)!;
        left -= code < 0x80 ? 1 : code < 0x800 ? 2 : code < 0x10000 ? 3 : 4;
        at += code < 0x10000 ? 1 : 2;
      }
      rows.set(id, payload.slice(start, at));
      continue;
    }
    const newline = payload.indexOf("\n", colon);
    const end = newline < 0 ? payload.length : newline;
    try {
      // A missing value is written as the string `$undefined`, which would read as a flag that is set.
      rows.set(
        id,
        JSON.parse(payload.slice(colon + 1, end), (_, value: unknown) =>
          value === "$undefined" ? undefined : value,
        ),
      );
    } catch {
      // A hint or module row, such as `:HL[…]` or `c0:I[…]`.
    }
    at = end + 1;
  }
  return resolved(rows);
}

/**
 * Every row with the rows it refers to put in place. A row names another as `$id`, or `$Lid`
 * for one streamed later, and a long list carries on in rows reached only that way.
 */
function resolved(rows: ReadonlyMap<string, unknown>): unknown[] {
  const done = new Map<string, unknown>();
  const open = new Set<string>();
  const row = (id: string): unknown => {
    if (!done.has(id)) {
      open.add(id);
      done.set(id, walk(rows.get(id)));
      open.delete(id);
    }
    return done.get(id);
  };
  const walk = (value: unknown): unknown => {
    if (typeof value === "string") {
      const id = /^\$L?([0-9a-f]+)$/.exec(value)?.[1];
      return id !== undefined && rows.has(id) && !open.has(id) ? row(id) : value;
    }
    if (Array.isArray(value)) return value.map(walk);
    if (isNode(value)) {
      return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, walk(item)]));
    }
    return value;
  };
  return [...rows.keys()].map(row);
}

export type FlightNode = Record<string, unknown>;

export function isNode(value: unknown): value is FlightNode {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
