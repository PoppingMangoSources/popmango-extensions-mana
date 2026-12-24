/* SPDX-License-Identifier: GPL-3.0-or-later */

import { UPLOADS_PER_PAGE, type Upload, type UploadPage } from "./model.ts";

/** How many titles' lists are kept; the one opened longest ago makes room for the next. */
const MOST_TITLES = 150;
const INDEX_KEY = "comix.uploads";
const keyOf = (hid: string): string => `${INDEX_KEY}.${hid}`;

/** Asked for together: enough to be quick, few enough to stop soon when the site refuses. */
const PAGES_AT_ONCE = 3;

export type History = { uploads: Upload[]; names: Record<string, string> };

/** An upload as stored: its fields in order, since their names would be most of the size. */
type Row = [
  id: number,
  number: number | null,
  volume: number,
  whole: 0 | 1,
  name: string,
  by: string,
  official: 0 | 1,
  votes: number,
  at: number,
];

const toRow = (upload: Upload): Row => [
  upload.id,
  upload.number,
  upload.volume,
  upload.whole ? 1 : 0,
  upload.name,
  upload.by,
  upload.official ? 1 : 0,
  upload.votes,
  upload.at,
];

const fromRow = ([id, number, volume, whole, name, by, official, votes, at]: Row): Upload => ({
  id,
  number,
  volume,
  whole: whole === 1,
  name,
  by,
  official: official === 1,
  votes,
  at,
});

type Saved = History & {
  /** Not the whole list yet, but its newest part, up to where the site stopped answering. */
  partial: boolean;
};

/**
 * Every title's uploads, newest first, as the site lists them: a hundred to a page, with a
 * check for a person after some ten pages in a row. A popular title has more pages than that,
 * so what was read is saved and read on from, and once whole it only costs what is new.
 */
export class ChapterHistory {
  /** Forgets every saved list, so each title reads its whole list again. */
  async clear(): Promise<void> {
    const titles = (await ObjectStore.stringArray(INDEX_KEY).catch(() => null)) ?? [];
    for (const hid of titles) await ObjectStore.remove(keyOf(hid));
    await ObjectStore.remove(INDEX_KEY);
  }

  private readonly loading = new Map<string, Promise<History>>();

  constructor(private readonly fetchPage: (hid: string, page: number) => Promise<UploadPage>) {}

  load(hid: string): Promise<History> {
    let running = this.loading.get(hid);
    if (!running) {
      running = this.read(hid).finally(() => this.loading.delete(hid));
      this.loading.set(hid, running);
    }
    return running;
  }

  /** What is stored of a title, without asking the site. */
  async saved(hid: string): Promise<Upload[]> {
    return (await this.stored(hid))?.uploads ?? [];
  }

  private async read(hid: string): Promise<History> {
    const saved = await this.stored(hid);
    const names = { ...saved?.names };
    let known = saved;
    let uploads: Upload[] = [];
    let next = 1;
    let last = 1;

    try {
      while (next <= last) {
        const wanted = Math.min(next === 1 ? 1 : PAGES_AT_ONCE, last - next + 1);
        const asked = Array.from({ length: wanted }, (_, at) => this.fetchPage(hid, next + at));
        // Pages after one that failed are dropped, so what is saved never has a hole in it.
        const answers = await Promise.allSettled(asked);
        for (const answer of answers) {
          if (answer.status === "rejected") throw answer.reason;
          const page = answer.value;
          next++;
          last = page.lastPage;
          Object.assign(names, page.names);
          uploads = append(uploads, page.uploads);

          const older = known && olderThan(uploads, known.uploads);
          if (!known || !older) continue;
          const joined = keepDates([...uploads, ...older], known.uploads);
          if (known.partial) {
            // Read on from the end of what is saved, a page early in case uploads were removed.
            uploads = joined;
            next = Math.max(next, Math.floor(joined.length / UPLOADS_PER_PAGE));
            known = undefined;
          }
          // The rest is unchanged once the two add up to what the site counts.
          if (joined.length === page.total) return await this.keep(hid, joined, names, false);
          if (!known) break;
        }
      }
    } catch (error) {
      // A whole list that could not be checked for more is still the title's chapters.
      if (saved && !saved.partial) {
        return { uploads: newestFirst([...uploads, ...saved.uploads]), names };
      }
      if (uploads.length > (saved?.uploads.length ?? 0)) await this.keep(hid, uploads, names, true);
      throw error;
    }
    return this.keep(hid, keepDates(uploads, saved?.uploads ?? []), names, false);
  }

  private async stored(hid: string): Promise<Saved | undefined> {
    const value = await ObjectStore.string(keyOf(hid)).catch(() => null);
    if (!value) return undefined;
    const { rows, ...saved } = JSON.parse(value) as Omit<Saved, "uploads"> & { rows: Row[] };
    return { ...saved, uploads: rows.map(fromRow) };
  }

  private async keep(
    hid: string,
    uploads: Upload[],
    names: Record<string, string>,
    partial: boolean,
  ): Promise<History> {
    const history: Saved = { uploads, names, partial };
    // A full store costs the next open a few more requests, never the chapters just read.
    await this.write(hid, history).catch(() => undefined);
    return history;
  }

  private async write(hid: string, { uploads, ...rest }: Saved): Promise<void> {
    await ObjectStore.set(keyOf(hid), JSON.stringify({ ...rest, rows: uploads.map(toRow) }));
    const index = (await ObjectStore.stringArray(INDEX_KEY).catch(() => null)) ?? [];
    if (index[0] === hid) return;
    const titles = [hid, ...index.filter((other) => other !== hid)];
    await ObjectStore.set(INDEX_KEY, titles.slice(0, MOST_TITLES));
    for (const old of titles.slice(MOST_TITLES)) await ObjectStore.remove(keyOf(old));
  }
}

/** An upload added while pages were being read pushes the last ones onto the next page. */
function append(uploads: readonly Upload[], page: readonly Upload[]): Upload[] {
  const ids = new Set(uploads.map(({ id }) => id));
  return [...uploads, ...page.filter(({ id }) => !ids.has(id))];
}

/** The saved uploads older than the last one just read, if that one was already saved. */
function olderThan(read: readonly Upload[], saved: readonly Upload[]): Upload[] | undefined {
  const last = read[read.length - 1]?.id;
  const at = saved.findIndex(({ id }) => id === last);
  return at < 0 ? undefined : saved.slice(at + 1);
}

/** The date first worked out is the closest one; `3mos ago` says less than `2h ago` did. */
function keepDates(uploads: readonly Upload[], saved: readonly Upload[]): Upload[] {
  const dates = new Map(saved.map(({ id, at }) => [id, at]));
  return uploads.map((upload) => ({ ...upload, at: dates.get(upload.id) ?? upload.at }));
}

function newestFirst(uploads: readonly Upload[]): Upload[] {
  const byId = new Map(uploads.map((upload) => [upload.id, upload]));
  return [...byId.values()].sort((left, right) => right.id - left.id);
}
