/* SPDX-License-Identifier: GPL-3.0-or-later */

import type { Option, SortOption } from "@mana-app/types";

export const FilterID = {
  Genres: "genre[]",
  GenreMatch: "genre_match",
  Status: "status",
  Language: "language[]",
  Rating: "content_rating",
  Updated: "last_updated",
  Chapters: "chapters",
  Score: "rating",
} as const;

export const SORTS: SortOption[] = [
  { id: "updated", title: "Last Updated", isDefault: true },
  { id: "popular", title: "Most Popular" },
  { id: "rating", title: "Highest Rated" },
  { id: "collected", title: "Most Collected" },
  { id: "chapters", title: "Most Chapters" },
  { id: "title", title: "Title A - Z" },
];

export const GENRES: Option[] = [
  "Action",
  "Adult",
  "Adventure",
  "Comedy",
  "Drama",
  "Eastern",
  "Ecchi",
  "Fan-fic",
  "Fantasy",
  "Game",
  "Gender Bender",
  "Harem",
  "Historical",
  "Horror",
  "Josei",
  "Martial Arts",
  "Mature",
  "Mecha",
  "Mystery",
  "Psychological",
  "Reincarnation",
  "Romance",
  "School Life",
  "Sci-fi",
  "Seinen",
  "Shoujo",
  "Shounen Ai",
  "Shounen",
  "Slice of Life",
  "Smut",
  "Sports",
  "Supernatural",
  "System",
  "Tragedy",
  "Wuxia",
  "Xianxia",
  "Xuanhuan",
  "Yaoi",
].map((title) => ({ id: title, title }));

export const GENRE_MATCHES: Option[] = [
  { id: "all", title: "All Selected" },
  { id: "any", title: "Any Selected" },
  { id: "exclude", title: "Exclude Selected" },
];

export const STATUSES: Option[] = [
  { id: "ongoing", title: "Ongoing" },
  { id: "completed", title: "Completed" },
];

export const LANGUAGES: Option[] = [
  { id: "1", title: "Chinese" },
  { id: "2", title: "Korean" },
  { id: "3", title: "Japanese" },
  { id: "4", title: "English" },
];

export const RATINGS: Option[] = [
  { id: "general", title: "General Audiences" },
  { id: "guidance", title: "Parental Guidance Suggested" },
  { id: "suggestive", title: "Suggestive Content" },
  { id: "adults-only", title: "Explicit Content (18+)" },
];

export const UPDATED: Option[] = [
  { id: "24-hours", title: "Within 24 Hours" },
  { id: "7-days", title: "Within 7 Days" },
  { id: "30-days", title: "Within 30 Days" },
  { id: "3-months", title: "Within 3 Months" },
];

export const CHAPTERS: Option[] = [
  { id: "under-50", title: "Under 50" },
  { id: "50-100", title: "50 - 100" },
  { id: "100-200", title: "100 - 200" },
  { id: "200-500", title: "200 - 500" },
  { id: "500-1000", title: "500 - 1000" },
  { id: "over-1000", title: "Over 1000" },
];

export const SCORES: Option[] = [
  { id: "3", title: "3+ Stars" },
  { id: "4", title: "4+ Stars" },
  { id: "4.5", title: "4.5+ Stars" },
];
