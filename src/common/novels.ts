import { ContentType } from "@mana-app/types";

import type { PreferenceSection } from "./preferences.ts";
import { contentTypeOf } from "./reading.ts";

/** Writes (Novel) after a novel's title. On until the reader turns it off. */
export const LABEL_NOVELS = "labelNovels";

/** The switch, for a source whose novels sit beside comics that can share their names. */
export const LABEL_NOVELS_SECTION: PreferenceSection = {
  header: "Titles",
  footer:
    "Adds (Novel) after the titles of novels, so a novel and the comic made from it can be " +
    "told apart.",
  fields: [{ type: "toggle", key: LABEL_NOVELS, title: "Label Novels" }],
};

/** Some sites write the label into the title themselves, in front or after, in either bracket. */
const WRITTEN = /^\s*[([]\s*novel\s*[)\]]\s*|\s*[([]\s*novel\s*[)\]]\s*$/gi;

export const isNovelType = (type: string | null | undefined): boolean =>
  contentTypeOf(type) === ContentType.NOVEL;

/**
 * A title with (Novel) after it, once, or without it when the reader turned the label off. A
 * label the site wrote itself is the one this replaces, so a title never carries two.
 */
export function novelTitle(title: string, novel: boolean, label: boolean): string {
  const trimmed = title.trim();
  const bare = trimmed.replace(WRITTEN, "");
  return label && (novel || bare !== trimmed) ? `${bare} (Novel)` : bare;
}

/** Tiles with their novels named so, for a source that knows a novel by its id. */
export function labelNovels<Item extends { id: string; title: string }>(
  items: readonly Item[],
  isNovel: (id: string) => boolean,
  label: boolean,
): Item[] {
  return items.map((item) => ({ ...item, title: novelTitle(item.title, isNovel(item.id), label) }));
}
