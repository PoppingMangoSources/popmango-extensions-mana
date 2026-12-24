/* SPDX-License-Identifier: GPL-3.0-or-later */

import type { PreferenceField, PreferenceSection } from "../common/index.ts";
import {
  FORMAT_OPTIONS,
  GENRE_OPTIONS,
  HOME_SECTIONS,
  PreferenceID,
  RATING_OPTIONS,
  THEME_OPTIONS,
  TYPE_OPTIONS,
  sectionPreferenceKey,
} from "./model.ts";

const groups = (key: string, title: string): PreferenceField => ({
  type: "text",
  key,
  title,
  placeholder: "Group names, with a comma between",
});

export function buildSettingsSections(): PreferenceSection[] {
  return [
    {
      header: "Content",
      footer:
        "Applies to the home page and search. A search's own Type and Content Rating override " +
        "these.",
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
        { type: "toggle", key: PreferenceID.LargeCovers, title: "Large Covers in Lists" },
      ],
    },
    {
      header: "Hidden Genres",
      footer: "Titles with any of these are left out of the home page and search.",
      fields: [
        {
          type: "multiselect",
          key: PreferenceID.HiddenGenres,
          title: "Genres",
          options: GENRE_OPTIONS,
          sheet: true,
        },
        {
          type: "multiselect",
          key: PreferenceID.HiddenThemes,
          title: "Themes",
          options: THEME_OPTIONS,
          sheet: true,
        },
        {
          type: "multiselect",
          key: PreferenceID.HiddenFormats,
          title: "Formats",
          options: FORMAT_OPTIONS,
          sheet: true,
        },
      ],
    },
    {
      header: "Chapters",
      footer:
        "One Upload per Chapter takes your preferred groups first, then the official release, " +
        "then the group with the most chapters of that title. Prefer Volume Releases lists " +
        "whole volumes in place of chapters where a title has them.",
      fields: [
        { type: "toggle", key: PreferenceID.OneUpload, title: "One Upload per Chapter" },
        { type: "toggle", key: PreferenceID.Volumes, title: "Prefer Volume Releases" },
        groups(PreferenceID.PreferredGroups, "Preferred Groups"),
        groups(PreferenceID.HiddenGroups, "Hidden Groups"),
      ],
    },
    {
      header: "Home Sections",
      footer: "Each row is one request, so turning one off makes the home page load sooner.",
      fields: HOME_SECTIONS.map((section) => ({
        type: "toggle" as const,
        key: sectionPreferenceKey(section.id),
        title: section.title,
      })),
    },
  ];
}
