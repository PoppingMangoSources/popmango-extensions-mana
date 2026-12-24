/* SPDX-License-Identifier: GPL-3.0-or-later */

import type { Option } from "@mana-app/types";

import type { PreferenceField, PreferenceSection } from "../common/index.ts";
import {
  DEMOGRAPHIC_OPTIONS,
  FORMAT_OPTIONS,
  GENRE_OPTIONS,
  HOME_SECTIONS,
  PERIOD_OPTIONS,
  PreferenceID,
  RATING_OPTIONS,
  REQUEST_MODES,
  THEME_OPTIONS,
  TYPE_OPTIONS,
  UPLOAD_CHOICES,
  sectionPreferenceKey,
} from "./model.ts";
import { TAG_OPTIONS } from "./tags.ts";

const groups = (key: string, title: string): PreferenceField => ({
  type: "text",
  key,
  title,
  placeholder: `${title}, with a comma between`,
});

const hidden = (key: string, title: string, options: readonly Option[]): PreferenceField => ({
  type: "multiselect",
  key,
  title,
  options,
  sheet: true,
});

export type SettingsActions = {
  resetFilters: () => Promise<void>;
  resetAll: () => Promise<void>;
  clearChapters: () => Promise<void>;
};

export function buildSettingsSections(actions: SettingsActions): PreferenceSection[] {
  return [
    {
      header: "Content",
      footer:
        "Applies to the home page, listings and search. Erotica and Pornographic are hidden " +
        "until you choose them.",
      fields: [
        {
          type: "multiselect",
          key: PreferenceID.Ratings,
          title: "Content Rating",
          options: RATING_OPTIONS,
          minSelectionCount: 1,
        },
        { type: "toggle", key: PreferenceID.LargeCovers, title: "Large Covers in Lists" },
      ],
    },
    {
      header: "Home",
      footer: "The period each of the site's two rankings covers.",
      fields: [
        {
          type: "select",
          key: PreferenceID.PopularPeriod,
          title: "Most Recent Popular",
          options: PERIOD_OPTIONS,
        },
        {
          type: "select",
          key: PreferenceID.FollowsPeriod,
          title: "Most Follows New Comics",
          options: PERIOD_OPTIONS,
        },
      ],
    },
    {
      header: "Chapters",
      footer:
        "Comix often has several uploads of one chapter. Show One Upload per Chapter keeps " +
        "one of them, and your preferred groups and the official release always come first.\n\n" +
        "Prefer One Group keeps the group that did most of the series wherever it has the " +
        "chapter, and fills the rest from others.\n\n" +
        "Best Upload per Chapter picks each chapter on its own, the official upload or else " +
        "the one with the most likes, so the group can change from one chapter to the next.\n\n" +
        "Prefer Volume Releases lists whole volumes in place of chapters where a title has " +
        "them. Changing these settings can show chapters you read as unread; changing them " +
        "back brings that back.",
      fields: [
        { type: "toggle", key: PreferenceID.OneUpload, title: "Show One Upload per Chapter" },
        {
          type: "select",
          key: PreferenceID.UploadChoice,
          title: "How to Choose Uploads",
          options: UPLOAD_CHOICES,
        },
        { type: "toggle", key: PreferenceID.Volumes, title: "Prefer Volume Releases" },
        groups(PreferenceID.PreferredGroups, "Preferred Groups"),
        groups(PreferenceID.HiddenGroups, "Hidden Groups"),
      ],
    },
    {
      header: "Connection",
      footer:
        "If Comix keeps asking for its check after you pass it, Web View sends requests from " +
        "inside a web view, as the site's own page does. It is slower.\n\n" +
        "Automatic uses Normal and moves to Web View when Comix turns requests away, then " +
        "tries Normal again after a while. Web View and Normal stay as you set them.",
      fields: [
        { type: "select", key: PreferenceID.Requests, title: "Requests", options: REQUEST_MODES },
      ],
    },
    {
      header: "Content Filters",
      footer:
        "Titles with any of these are left out of the home page, listings and search. Custom " +
        "Hidden Tags hides tags that are not in the list: type each as a title shows it.",
      fields: [
        hidden(PreferenceID.HiddenTypes, "Hidden Types", TYPE_OPTIONS),
        hidden(PreferenceID.HiddenDemographics, "Hidden Demographics", DEMOGRAPHIC_OPTIONS),
        hidden(PreferenceID.HiddenGenres, "Hidden Genres", GENRE_OPTIONS),
        hidden(PreferenceID.HiddenThemes, "Hidden Themes", THEME_OPTIONS),
        hidden(PreferenceID.HiddenFormats, "Hidden Formats", FORMAT_OPTIONS),
        hidden(PreferenceID.HiddenTags, "Hidden Tags", TAG_OPTIONS),
        {
          type: "text",
          key: PreferenceID.CustomTags,
          title: "Custom Hidden Tags",
          placeholder: "Custom hidden tags, e.g. Time Loop, Murim",
        },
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
    {
      footer:
        "Reset Content Filters empties every hide-list above. Clear Saved Chapter Lists makes " +
        "each title read its whole list again the next time it opens. This screen shows the " +
        "change once you open it again.",
      fields: [
        {
          type: "button",
          id: "reset-filters",
          title: "Reset Content Filters",
          isDestructive: true,
          action: actions.resetFilters,
        },
        {
          type: "button",
          id: "reset-all",
          title: "Reset All Settings",
          isDestructive: true,
          action: actions.resetAll,
        },
        {
          type: "button",
          id: "clear-chapters",
          title: "Clear Saved Chapter Lists",
          isDestructive: true,
          action: actions.clearChapters,
        },
      ],
    },
  ];
}
