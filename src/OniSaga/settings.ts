/* SPDX-License-Identifier: GPL-3.0-or-later */

import type { PreferenceSection } from "../common/index.ts";
import {
  GENRE_OPTIONS,
  HOME_SECTIONS,
  LANGUAGE_OPTIONS,
  MAX_LANGUAGES,
  MAX_TERMS,
  PreferenceID,
  RATING_OPTIONS,
  TYPE_OPTIONS,
  sectionPreferenceKey,
} from "./model.ts";

export function buildSettingsSections(): PreferenceSection[] {
  return [
    {
      header: "Content",
      footer:
        "18+ tells OniSaga you are 18 or older, as the site's own prompt does, and adds mature " +
        "and explicit titles. A search's own Type and Genres override these. Spotlight and " +
        "Trending This Week don't say their genres, so Excluded Genres can't reach them.",
      fields: [
        {
          type: "select",
          key: PreferenceID.Rating,
          title: "Content Rating",
          options: RATING_OPTIONS,
        },
        {
          type: "multiselect",
          key: PreferenceID.Types,
          title: "Types",
          options: TYPE_OPTIONS,
          minSelectionCount: 1,
        },
        {
          type: "multiselect",
          key: PreferenceID.HiddenGenres,
          title: "Excluded Genres",
          options: GENRE_OPTIONS,
          maxSelectionCount: MAX_TERMS,
          sheet: true,
        },
      ],
    },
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
          maxSelectionCount: MAX_LANGUAGES,
          sheet: true,
        },
      ],
    },
    {
      header: "Chapters",
      footer: "Keeps OniSaga's preferred upload of each chapter instead of every group's.",
      fields: [{ type: "toggle", key: PreferenceID.Deduplicate, title: "Deduplicate Chapters" }],
    },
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
