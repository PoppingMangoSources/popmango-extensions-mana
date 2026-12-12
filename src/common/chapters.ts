/* SPDX-License-Identifier: GPL-3.0-or-later */

/**
 * Numbers for chapters the site left unnumbered, from where they sit in reading order: a
 * run before the first numbered chapter counts up from 0, one between two numbered chapters
 * falls between them, and one after the last follows it. Numbering them past the end
 * instead put a Prologue at Ch.101 of a 100-chapter series, and reading it marked the whole
 * series read for trackers and progress.
 */
export function placeUnnumbered(chapters: { number: number; numbered: boolean }[]): void {
  let start = 0;
  while (start < chapters.length) {
    if (chapters[start]!.numbered) {
      start++;
      continue;
    }
    let end = start;
    while (end < chapters.length && !chapters[end]!.numbered) end++;
    const before = start > 0 ? chapters[start - 1]!.number : undefined;
    const after = end < chapters.length ? chapters[end]!.number : undefined;
    const count = end - start;
    for (let offset = 0; offset < count; offset++) {
      let number: number;
      if (before === undefined) {
        const step = after === undefined ? 1 : Math.min(0.1, after / count);
        number = after === undefined ? offset + 1 : offset * step;
      } else {
        const step = after === undefined ? 0.1 : Math.min(0.1, (after - before) / (count + 1));
        number = before + step * (offset + 1);
      }
      chapters[start + offset]!.number = Math.round(number * 1000) / 1000;
    }
    start = end;
  }
}
