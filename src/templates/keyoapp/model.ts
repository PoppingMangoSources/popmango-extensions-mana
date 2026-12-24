/* SPDX-License-Identifier: GPL-3.0-or-later */

import { SectionStyle, type Option, type SortOption } from "@mana-app/types";

import { asHero, type SeriesSection } from "../../common/series-source.ts";

/** What sets one site apart from the others on the same software. */
export type KeyoappSite = {
  /** For a site whose series are all adult, whatever their genres say. */
  adult?: boolean;
  /** The home rows, in the order they are shown. */
  sections: readonly HomeSection[];
};

/** The choices the site's own search offers, read off the site. */
export type SearchOptions = {
  types: Option[];
  statuses: Option[];
  /** The short list of broad genres some sites keep beside the full one. */
  mainGenres: Option[];
  genres: Option[];
};

export type Search = {
  query: string;
  sort: string;
  type: string;
  status: string;
  mainGenre: string;
  genres: string[];
};

/** Where a row is: a heading or selector on the front page, or a tab asked for alone. */
type From = { heading: string } | { selector: string } | { tab: string } | { path: string };

export type HomeSection = SeriesSection<From> & {
  /** The search that lists more of the same, where the site has one. */
  browse?: Partial<Search>;
};

export const FilterID = {
  Type: "type",
  Status: "status",
  MainGenre: "main-genre",
  Genres: "genres",
} as const;

const strip = (
  id: string,
  title: string,
  from: HomeSection["from"],
  browse?: Partial<Search>,
): HomeSection => ({
  id,
  title,
  style: SectionStyle.SimpleSingleRow,
  viewMore: browse !== undefined,
  from,
  ...(browse === undefined ? {} : { browse }),
});

const styled = (style: SectionStyle, section: HomeSection): HomeSection => ({ ...section, style });

const latest = (section: HomeSection) => styled(SectionStyle.DetailedVerticalListGrouped, section);

/** A ranking the site keeps behind chips. The front page carries only Today's. */
const v2Period = (kind: "trending" | "reviewed", chip: string, range: string): HomeSection => {
  const title = kind === "trending" ? "Trending Now" : "Most Reviewed Series";
  const parameter = kind === "trending" ? "_trending" : "_most_reviewed";
  return strip(
    `${kind}-${range}`,
    `${title} • ${chip}`,
    range === "today" ? { heading: title } : { path: `/?${parameter}=1&range=${range}` },
  );
};

/** The rows of the newer software. Not every site publishes novels or sells at a discount. */
export function v2Sections({ novels = false } = {}): HomeSection[] {
  return [
    asHero(strip("featured", "Featured Series", { heading: "Featured Series" })),
    styled(SectionStyle.SimpleDoubleRow, v2Period("trending", "Today", "today")),
    v2Period("reviewed", "Month", "monthly"),
    latest(
      strip("latest", "Recently Updated", { selector: "article.ru-card" }, { sort: "latest" }),
    ),
    strip("editors", "Editor's Choice", { heading: "Editor's Choice" }),
    strip("added", "Newly Added Series", { selector: "#home-newly-added + #series-grid a.group" }),
    ...(novels
      ? [
          strip("novels", "Novels", { heading: "Novels" }, { type: "novel" }),
          latest(
            strip("latest-novels", "Recently Updated • Novels", {
              path: "/recently-updated?type=novel",
            }),
          ),
        ]
      : []),
    v2Period("trending", "Week", "weekly"),
    v2Period("trending", "Month", "monthly"),
    v2Period("trending", "All", "all"),
    v2Period("reviewed", "Today", "today"),
    v2Period("reviewed", "Week", "weekly"),
    v2Period("reviewed", "All", "all"),
    strip("discounted", "Discounted Series", { heading: "Discounted Series" }),
  ];
}

/** The tabs over Latest Chapters, by the name the site's own switch takes. */
const LIVEWIRE_TABS = {
  new: "New",
  free: "Free",
  one_shot: "One-shot",
  complete: "Complete",
  adult: "Adult",
} as const;

export function livewireSections({
  tabs,
  trendingFree = false,
}: {
  tabs: readonly (keyof typeof LIVEWIRE_TABS)[];
  trendingFree?: boolean;
}): HomeSection[] {
  const best = (chip: string): HomeSection => ({
    ...strip(`best-${chip.toLowerCase()}`, `The Best • ${chip}`, {
      selector: `[x-show="activeTab === '${chip.toLowerCase()}'"]`,
    }),
    ranked: true,
  });
  const popular = strip("popular", "Popular", { heading: "Popular" }, { sort: "popular" });
  return [
    asHero(strip("featured", "Featured", { selector: "section[data-home-section=slider]" })),
    { ...styled(SectionStyle.SimpleDoubleRow, popular), ranked: true },
    trendingFree ? strip("trending", "Trending Free", { heading: "Trending free" }) : best("Today"),
    latest(strip("latest", "Latest Chapters", { selector: ".latest-poster" }, { sort: "latest" })),
    ...tabs.map((tab) =>
      strip(
        `latest-${tab.replace("_", "-")}`,
        `Latest Chapters • ${LIVEWIRE_TABS[tab]}`,
        { tab },
        tab === "complete" ? { status: "completed", sort: "latest" } : undefined,
      ),
    ),
    ...(trendingFree ? [best("Today")] : []),
    best("Weekly"),
    best("Monthly"),
  ];
}

const CLASSIC_ROWS = {
  Trending: SectionStyle.SimpleDoubleRow,
  "Pinned Series": SectionStyle.SimpleSingleRow,
  "Latest Updates": SectionStyle.DetailedVerticalListGrouped,
  "Recently Added": SectionStyle.SimpleSingleRow,
  "Completed Series": SectionStyle.SimpleSingleRow,
} as const;

/**
 * The rows of the older software, by the headings the site has. Where a site has no slider of
 * its own, what is trending there is shown as one.
 */
export function classicSections({
  featured = false,
  headings,
}: {
  featured?: boolean;
  headings: readonly (keyof typeof CLASSIC_ROWS)[];
}): HomeSection[] {
  return [
    ...(featured
      ? [
          asHero(
            strip("featured", "Featured", {
              selector: "a.splide__slide[href*='/series/']:not(.splide__slide--clone)",
            }),
          ),
        ]
      : []),
    ...headings.map((heading) =>
      styled(
        heading === "Trending" && !featured ? SectionStyle.SimpleHeroPaged : CLASSIC_ROWS[heading],
        strip(
          heading.toLowerCase().replace(/ .*/, ""),
          heading,
          { heading },
          heading === "Completed Series" ? { status: "completed" } : undefined,
        ),
      ),
    ),
  ];
}

export const V2_SORTS: SortOption[] = [
  { id: "latest", title: "Latest", isDefault: true },
  { id: "trending", title: "Trending" },
  { id: "popular", title: "Popular" },
  { id: "views", title: "Most Viewed" },
  { id: "rating", title: "Top Rated" },
  { id: "az", title: "A-Z" },
  { id: "za", title: "Z-A" },
];

export const LIVEWIRE_SORTS: SortOption[] = [
  { id: "default", title: "Default", isDefault: true },
  { id: "latest", title: "Latest" },
  { id: "oldest", title: "Oldest" },
  { id: "popular", title: "Popular" },
  { id: "most_viewed", title: "Most Viewed" },
  { id: "most_rated", title: "Most Rated" },
];
