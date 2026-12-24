/* SPDX-License-Identifier: GPL-3.0-or-later */

import { DefinedLanguages, type Chapter } from "@mana-app/types";

import { placeUnnumbered } from "../common/index.ts";
import type { History } from "./history.ts";
import { BASE_URL, type Upload, type UploadChoice } from "./model.ts";

export type ChapterChoices = {
  /** One upload for each chapter, rather than all of them. */
  one: boolean;
  /** How that one is picked. */
  choice: UploadChoice;
  /** Whole volumes in place of chapters, where a title has any. */
  volumes: boolean;
  /** Group names, in lower case and the reader's order. */
  preferred: readonly string[];
  hidden: readonly string[];
};

/** Group names as typed into a setting, one to a line or between commas. */
export const groupList = (typed: string): string[] =>
  typed
    .split(/[\n,]/)
    .map((name) => name.trim().toLowerCase())
    .filter(Boolean);

/** Chapters of one number, or the uploads of one whole volume. */
const sameChapter = (one: Upload, other: Upload): boolean =>
  one.whole === other.whole &&
  (one.whole ? one.volume === other.volume : one.number !== null && one.number === other.number);

/** Uploads of one chapter, best first: the reader's own groups, then the official release. */
function byChoice(
  uploads: readonly Upload[],
  nameOf: (upload: Upload) => string,
  preferred: readonly string[],
  choice: UploadChoice,
): (left: Upload, right: Upload) => number {
  const carried = new Map<string, number>();
  const liked = new Map<string, number>();
  for (const { by, votes } of uploads) {
    carried.set(by, (carried.get(by) ?? 0) + 1);
    liked.set(by, (liked.get(by) ?? 0) + votes);
  }
  const place = (upload: Upload) => {
    const at = preferred.indexOf(nameOf(upload));
    return at < 0 ? preferred.length : at;
  };
  // Whoever did most of the series, then whoever it was liked most for, so that a read does
  // not change hands from one chapter to the next. Another group fills the chapters theirs
  // has not done.
  const group = (left: Upload, right: Upload) =>
    carried.get(right.by)! - carried.get(left.by)! || liked.get(right.by)! - liked.get(left.by)!;
  return (left, right) =>
    place(left) - place(right) ||
    Number(right.official) - Number(left.official) ||
    (choice === "one-group" ? group(left, right) : 0) ||
    right.votes - left.votes ||
    right.id - left.id;
}

/** A name that only says the chapter's number or volume again. */
const REPEATED =
  /^(?:(?:vol(?:ume)?|ch(?:apter)?|ep(?:isode)?)[\s.]*\d+(?:\.\d+)?[\s:,.-]*)+(?:\([^)]*\))?$/i;
/** The number a name opens with, before what the chapter is called. */
const NUMBER_FIRST =
  /^(?:vol(?:ume)?[\s.]*\d+\s*)?(?:ch(?:apter)?|ep(?:isode)?)[\s.]*\d+(?:\.\d+)?\s*[:-]\s*/i;

function titleOf({ number, volume, whole, name }: Upload): string {
  const called = REPEATED.test(name) ? "" : name.replace(NUMBER_FIRST, "");
  const label = whole
    ? `Volume ${volume}`
    : [volume ? `Vol. ${volume}` : "", number === null ? "" : `Chapter ${number}`]
        .filter(Boolean)
        .join(" ");
  return [label, called].filter(Boolean).join(" - ") || "Chapter";
}

export function toChapters(hid: string, history: History, choices: ChapterChoices): Chapter[] {
  const nameOf = ({ by }: Upload) => (history.names[by] ?? "").toLowerCase();
  const visible = history.uploads.filter((upload) => !choices.hidden.includes(nameOf(upload)));
  const wholes = visible.filter(({ whole }) => whole);
  const singles = visible.filter(({ whole }) => !whole);
  const wanted = singles.length === 0 || (choices.volumes && wholes.length > 0) ? wholes : singles;

  const better = byChoice(wanted, nameOf, choices.preferred, choices.choice);
  const best = [...wanted].sort(better);
  const placeOf = ({ whole, volume, number }: Upload) => (whole ? volume : number);
  const listed = (choices.one ? firstOfEach(best) : best)
    .map((upload) => {
      const place = placeOf(upload);
      return { upload, number: place ?? 0, numbered: place !== null };
    })
    // Oldest first, and the best upload of a chapter last, which is the top of the app's list.
    .sort(
      (left, right) =>
        Number(right.numbered) - Number(left.numbered) ||
        left.number - right.number ||
        (left.numbered ? better(right.upload, left.upload) : left.upload.id - right.upload.id),
    );
  placeUnnumbered(listed);

  return listed
    .map(({ upload, number }, index): Chapter => {
      const name = history.names[upload.by] || (upload.official ? "Official" : "");
      return {
        chapterId: String(upload.id),
        number,
        index,
        title: titleOf(upload),
        date: new Date(upload.at),
        language: DefinedLanguages.ENGLISH,
        ...(upload.volume ? { volume: upload.volume } : {}),
        ...(name
          ? { provider: { id: upload.by || name, name: upload.official ? `${name} ✓` : name } }
          : {}),
        // The site takes any word after the id, but wants one.
        webUrl: `${BASE_URL}/title/${hid}-comix/${upload.id}-chapter-${upload.number ?? 0}`,
      };
    })
    .reverse();
}

function firstOfEach(best: readonly Upload[]): Upload[] {
  const seen = new Set<string>();
  return best.filter((upload) => {
    if (!upload.whole && upload.number === null) return true;
    const key = upload.whole ? `v${upload.volume}` : String(upload.number);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/** Other uploads of the chapter `id` is of, to open in its place, best first. */
export function othersOf(id: string, uploads: readonly Upload[]): Upload[] {
  const wanted = uploads.find((upload) => String(upload.id) === id);
  if (!wanted) return [];
  return uploads
    .filter((upload) => upload !== wanted && sameChapter(upload, wanted))
    .sort(byChoice(uploads, () => "", [], "best"));
}
