/* SPDX-License-Identifier: GPL-3.0-or-later */

import {
  LABEL_NOVELS_SECTION,
  type PreferenceField,
  type PreferenceSection,
} from "../common/index.ts";
import {
  HOME_SECTIONS,
  LANGUAGE_OPTIONS,
  MAX_EXCLUDED,
  PreferenceID,
  RATING_OPTIONS,
  TITLE_OPTIONS,
  TYPE_OPTIONS,
  excludedTagsKey,
  sectionPreferenceKey,
  type FilterLists,
} from "./model.ts";
import { groupTags, namedOptions } from "./search.ts";

/** `lists` is empty when the site did not give its genres and tags, and their pickers go. */
export function buildSettingsSections({ genres, tags }: FilterLists): PreferenceSection[] {
  const exclusions: PreferenceField[] = [
    { key: PreferenceID.ExcludedGenres as string, title: "Excluded Genres", names: genres },
    ...groupTags(tags).map(({ id, title, names }) => ({ key: excludedTagsKey(id), title, names })),
  ]
    .filter(({ names }) => names.length > 0)
    .map(({ key, title, names }) => ({
      type: "multiselect",
      key,
      title,
      options: namedOptions(names),
      maxSelectionCount: MAX_EXCLUDED,
      sheet: true,
    }));

  return [
    {
      header: "Languages",
      footer: "Which titles are listed, and the languages their chapters are shown in.",
      fields: [
        {
          type: "multiselect",
          key: PreferenceID.Languages,
          title: "Languages",
          options: LANGUAGE_OPTIONS,
          minSelectionCount: 1,
          sheet: true,
        },
      ],
    },
    {
      header: "Content",
      footer:
        "Applies to the home page and search. Titles without a known type or rating always " +
        "show. A search's own Type and Content Rating override these.",
      fields: [
        {
          type: "multiselect",
          key: PreferenceID.Ratings,
          title: "Content Rating",
          options: RATING_OPTIONS,
          minSelectionCount: 1,
        },
        {
          type: "multiselect",
          key: PreferenceID.Types,
          title: "Types",
          options: TYPE_OPTIONS,
          minSelectionCount: 1,
        },
        {
          type: "select",
          key: PreferenceID.TitleLanguage,
          title: "Title Language",
          options: TITLE_OPTIONS,
        },
      ],
    },
    ...(exclusions.length > 0
      ? [
          {
            header: "Excluded Genres and Tags",
            footer: `Titles with any of these are hidden. The site takes ${MAX_EXCLUDED} in all.`,
            fields: exclusions,
          },
        ]
      : []),
    {
      header: "Chapters",
      footer:
        "Official Chapters Only hides broken copies, notices and batches that repeat chapters, " +
        "and prefers an official translation where there is one. Deduplicate Chapters keeps one " +
        "row for each chapter number, in order, without extras and split parts.",
      fields: [
        { type: "toggle", key: PreferenceID.OfficialOnly, title: "Official Chapters Only" },
        { type: "toggle", key: PreferenceID.Deduplicate, title: "Deduplicate Chapters" },
      ],
    },
    LABEL_NOVELS_SECTION,
    {
      header: "Home Sections",
      fields: HOME_SECTIONS.map((section) => ({
        type: "toggle" as const,
        key: sectionPreferenceKey(section.id),
        title: section.title,
      })),
    },
  ];
}
