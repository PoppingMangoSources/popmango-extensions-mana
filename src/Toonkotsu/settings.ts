/* SPDX-License-Identifier: GPL-3.0-or-later */

import type { Option } from "@mana-app/types";

import type { PreferenceSection } from "../common/index.ts";
import { DETAILED_TAG_KINDS } from "./detailed-tags.ts";
import {
  BROWSE_ADULT_OPTIONS,
  COVER_EDITION_OPTIONS,
  DISCOVER_SECTIONS,
  GENRE_CHOICES,
  MOST_READ_PERIODS,
  PLATFORMS,
  POPULAR_PERIODS,
  PreferenceID,
  ROTATE,
  SETTINGS_RATING_OPTIONS,
  TALL_PAGE_OPTIONS,
  TAG_GROUPS,
  TITLE_LANGUAGE_OPTIONS,
  TYPE_OPTIONS,
  bestOfYearOptions,
  blockedDetailedKey,
  blockedTagsKey,
  sectionPreferenceKey,
  type SiteTag,
} from "./model.ts";
import { showsRated } from "./parsers.ts";

/** Lists read from the site; each answers empty rather than raising a challenge. */
export type SettingsLists = {
  tags: () => Promise<readonly SiteTag[]>;
  publishers: () => Promise<readonly Option[]>;
  groups: () => Promise<readonly Option[]>;
  ratings: () => Promise<readonly string[]>;
};

const ROTATING: Option = { id: ROTATE, title: "Rotate Daily" };

export function buildSettingsSections(lists: SettingsLists): PreferenceSection[] {
  const tagsOf = async (group: string): Promise<Option[]> => {
    const names = new Map(
      (await lists.tags())
        .filter((tag) => tag.group === group)
        .map((tag) => [tag.name.toLowerCase(), tag.name]),
    );
    return [...names.values()]
      .sort((left, right) => left.localeCompare(right))
      .map((name) => ({ id: name, title: name }));
  };

  return [
    {
      header: "Content",
      footer:
        "Applies to the home page and search. The Content Rating and Type filters override " +
        "them for one search.",
      fields: [
        {
          type: "multiselect",
          key: PreferenceID.ContentRatings,
          title: "Content Ratings",
          options: SETTINGS_RATING_OPTIONS,
          minSelectionCount: 1,
        },
        {
          type: "multiselect",
          key: PreferenceID.Types,
          title: "Types",
          options: TYPE_OPTIONS.map(({ id, title }) => ({ id, title })),
          minSelectionCount: 1,
        },
      ],
    },
    {
      header: "Browse Rows and Search",
      footer:
        "What search and the rows the site browses show, which can tell erotica from " +
        "pornographic. Most Popular, Top Rated, Latest Titles, Most Read of All Time, Recently " +
        "Added, Most Viewed and related titles mark a title only as adult, so they always " +
        "follow Content Ratings above.",
      fields: [
        {
          type: "select",
          key: PreferenceID.BrowseAdult,
          title: "Adult Titles",
          options: BROWSE_ADULT_OPTIONS,
        },
      ],
    },
    {
      header: "Titles and Covers",
      footer: "A title with no native name, or no other edition of its cover, keeps its usual one.",
      fields: [
        {
          type: "select",
          key: PreferenceID.TitleLanguage,
          title: "Titles",
          options: TITLE_LANGUAGE_OPTIONS,
        },
        {
          type: "select",
          key: PreferenceID.CoverEdition,
          title: "Covers",
          options: COVER_EDITION_OPTIONS,
        },
      ],
    },
    {
      header: "Details",
      footer: "The detailed tags the site marks as giving away the story stay hidden unless shown.",
      fields: [{ type: "toggle", key: PreferenceID.ShowSpoilerTags, title: "Show Spoiler Tags" }],
    },
    {
      header: "Chapters",
      footer:
        "Deduplicate Chapters keeps the upload the site lists first for each chapter, or " +
        "another group's when that one is blocked. Hidden Uploads adds the other uploads the " +
        "site keeps for a chapter but leaves out of its list; their group is unknown, and some " +
        "are no longer stored and will not open.",
      fields: [
        { type: "toggle", key: PreferenceID.DeduplicateChapters, title: "Deduplicate Chapters" },
        { type: "toggle", key: PreferenceID.HiddenUploads, title: "Hidden Uploads" },
      ],
    },
    {
      header: "Tall Pages",
      footer:
        "The site sends a tall page as a stack of slices. WebView joins them into one page " +
        "on a hidden canvas as you read. Slices as Pages shows each slice of a long strip " +
        "title as its own page, the images as the site sends them, but such a chapter is " +
        "read in full before it opens. Paged manga, which the site slices too, is always " +
        "joined.",
      fields: [
        {
          type: "select",
          key: PreferenceID.TallPages,
          title: "Tall Pages",
          options: TALL_PAGE_OPTIONS,
        },
      ],
    },
    {
      header: "Blocked and Hidden",
      footer:
        "Titles with any of these tags or from these publishers are left out of the home " +
        "page and search, unless a search asks for them.",
      fields: [
        ...TAG_GROUPS.map((group) => ({
          type: "multiselect" as const,
          key: blockedTagsKey(group.id),
          title: group.title,
          options: () => tagsOf(group.id),
        })),
        {
          type: "multiselect",
          key: PreferenceID.BlockedPublishers,
          title: "Publishers",
          options: lists.publishers,
          sheet: true,
        },
      ],
    },
    {
      header: "Blocked Scanlation Groups",
      footer:
        "A chapter is hidden when every group on it is blocked, as the site's own setting " +
        "does. Type any group the list does not have; upper and lower case don't matter.",
      fields: [
        {
          type: "multiselect",
          key: PreferenceID.BlockedGroupList,
          title: "Scanlation Groups",
          options: lists.groups,
          sheet: true,
        },
        {
          type: "text",
          key: PreferenceID.BlockedGroups,
          title: "Other Groups",
          placeholder: "Other group names, comma separated",
        },
      ],
    },
    {
      header: "Blocked Detailed Tags",
      footer:
        "The site's detailed tags, by kind. They apply to search and to the rows the site " +
        "browses, unless a search asks for them; the ranked and latest rows cannot check them.",
      fields: DETAILED_TAG_KINDS.map((kind) => ({
        type: "multiselect" as const,
        key: blockedDetailedKey(kind.id),
        title: kind.title,
        options: async () => {
          const ratings = await lists.ratings();
          return kind.tags
            .filter(([, , rated]) => showsRated(rated, ratings))
            .map(([id, name]) => ({ id: String(id), title: name }));
        },
      })),
    },
    {
      header: "Home",
      footer: "Rotating rows change every day.",
      fields: [
        {
          type: "select",
          key: PreferenceID.PopularPeriod,
          title: "Most Popular",
          options: POPULAR_PERIODS.map(({ id, title }) => ({ id, title })),
        },
        {
          type: "select",
          key: PreferenceID.TopType,
          title: "Top Manga",
          options: TYPE_OPTIONS.map(({ id, title }) => ({ id, title })),
        },
        {
          type: "select",
          key: PreferenceID.GenreSpotlight,
          title: "Most Popular by Genre",
          options: [ROTATING, ...GENRE_CHOICES],
        },
        {
          type: "select",
          key: PreferenceID.PublisherSpotlight,
          title: "Most Popular on a Platform",
          options: [ROTATING, ...PLATFORMS],
        },
        {
          type: "select",
          key: PreferenceID.BestOfYear,
          title: "The Best of",
          options: bestOfYearOptions(),
        },
        {
          type: "select",
          key: PreferenceID.MostReadPeriod,
          title: "Most Read",
          options: MOST_READ_PERIODS.map(({ id, title }) => ({ id, title })),
        },
      ],
    },
    {
      header: "Home Sections",
      footer: "Turn off the rows you don't read to make the home page load faster.",
      fields: DISCOVER_SECTIONS.map((section) => ({
        type: "toggle" as const,
        key: sectionPreferenceKey(section.id),
        title: section.title,
      })),
    },
  ];
}
