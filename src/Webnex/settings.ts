/* SPDX-License-Identifier: GPL-3.0-or-later */

import type { PreferenceSection } from "../common/index.ts";
import {
  CHAPTER_LIST_OPTIONS,
  GENRE_OPTIONS,
  HOME_SECTIONS,
  POPULAR_PERIODS,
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
        "Applies to the home page and search; the same filters in a search override them. " +
        "Choosing a rating while skipping a lower one, like Pornographic without Erotica, " +
        "keeps only the home rows that can match it exactly.",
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
          type: "multiselect",
          key: PreferenceID.HiddenGenres,
          title: "Excluded Genres",
          options: GENRE_OPTIONS,
          sheet: true,
        },
      ],
    },
    {
      header: "Chapters",
      footer:
        "One per Chapter keeps a single upload of each chapter: your preferred groups first, " +
        "in the order you list them, then the most liked one without a warning.",
      fields: [
        {
          type: "select",
          key: PreferenceID.ChapterList,
          title: "Chapter List",
          options: CHAPTER_LIST_OPTIONS,
        },
      ],
    },
    {
      header: "Preferred Groups",
      footer: "Separate names with commas. Upper and lower case don't matter.",
      fields: [
        {
          type: "text",
          key: PreferenceID.PreferredGroups,
          title: "Preferred Groups",
          placeholder: "Preferred group names, comma separated",
        },
      ],
    },
    {
      header: "Hidden Groups",
      footer: "Chapters from these groups are left out of every title's list.",
      fields: [
        {
          type: "text",
          key: PreferenceID.HiddenGroups,
          title: "Hidden Groups",
          placeholder: "Hidden group names, comma separated",
        },
      ],
    },
    {
      header: "Home",
      fields: [
        {
          type: "select",
          key: PreferenceID.PopularPeriod,
          title: "Popular",
          options: POPULAR_PERIODS,
        },
      ],
    },
    {
      header: "Home Sections",
      footer: "Your taste appears only when the site offers it.",
      fields: HOME_SECTIONS.map((section) => ({
        type: "toggle" as const,
        key: sectionPreferenceKey(section.id),
        title: section.title,
      })),
    },
  ];
}
