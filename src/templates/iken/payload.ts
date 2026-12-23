/* SPDX-License-Identifier: GPL-3.0-or-later */

/**
 * Reads the data a page hands to its own scripts. It is JavaScript rather than JSON: every
 * object is kept in a numbered slot as it is written (`$R[7]={…}`), and one met again is
 * named by its slot. There is nothing here to run it with, so the lists wanted are parsed.
 */
export class Payload {
  private readonly slots = new Map<string, unknown>();

  constructor(private readonly source: string) {}

  /** The value the page gives a name, or undefined where it has none. */
  read(name: string): unknown {
    const at = this.source.search(new RegExp(`[{,]${name}:`));
    if (at < 0) return undefined;
    return new Reader(this.source, at + name.length + 2, (slot) => this.slot(slot)).value();
  }

  private slot(slot: string): unknown {
    if (!this.slots.has(slot)) {
      const written = `$R[${slot}]=`;
      const at = this.source.indexOf(written);
      // Set first, so an object that names itself ends here.
      this.slots.set(slot, undefined);
      if (at >= 0) {
        const reader = new Reader(this.source, at + written.length, (other) => this.slot(other));
        this.slots.set(slot, reader.value());
      }
    }
    return this.slots.get(slot);
  }
}

class Reader {
  constructor(
    private readonly source: string,
    private at: number,
    private readonly slot: (slot: string) => unknown,
  ) {}

  value(): unknown {
    const next = this.source[this.at];
    if (next === '"') return this.string();
    if (next === "[") return this.list("]");
    if (next === "{") return this.object();
    // A slot filled on the way to the value: `($R[4]=[],new Map)`.
    if (next === "(") return this.list(")").pop();
    if (next === "$") return this.slotted();
    if (this.source.startsWith("new ", this.at)) return this.built();
    const word = this.match(/[^,\]})]*/y);
    if (word === "!0") return true;
    if (word === "!1") return false;
    if (word === "null" || word === "void 0") return undefined;
    const number = Number(word);
    if (word === "" || Number.isNaN(number)) throw new Error("The page's data could not be read.");
    return number;
  }

  private match(pattern: RegExp): string {
    pattern.lastIndex = this.at;
    const found = pattern.exec(this.source)?.[0] ?? "";
    this.at += found.length;
    return found;
  }

  private string(): string {
    const written = this.match(/"(?:[^"\\]|\\.)*"/y);
    return JSON.parse(written.replace(/\\x([\da-f]{2})/gi, "\\u00$1")) as string;
  }

  private list(end: string): unknown[] {
    const items: unknown[] = [];
    this.at += 1;
    while (this.at < this.source.length && this.source[this.at] !== end) {
      items.push(this.value());
      if (this.source[this.at] === ",") this.at += 1;
    }
    this.at += 1;
    return items;
  }

  private object(): Record<string, unknown> {
    const fields: Record<string, unknown> = {};
    this.at += 1;
    while (this.at < this.source.length && this.source[this.at] !== "}") {
      const key = this.source[this.at] === '"' ? this.string() : this.match(/[\w$]+/y);
      this.at += 1;
      fields[key] = this.value();
      if (this.source[this.at] === ",") this.at += 1;
    }
    this.at += 1;
    return fields;
  }

  private slotted(): unknown {
    const [, slot = "", written] = /^\$R\[(\d+)\](=?)/.exec(this.match(/\$R\[\d+\]=?/y)) ?? [];
    return written ? this.value() : this.slot(slot);
  }

  /** `new Date("…")` is the text it was given, and `new Map([…])` its pairs. */
  private built(): unknown {
    this.match(/new \w+/y);
    return this.source[this.at] === "(" ? this.list(")")[0] : [];
  }
}
