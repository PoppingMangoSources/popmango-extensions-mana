/* SPDX-License-Identifier: GPL-3.0-or-later */

import {
  CatalogRating,
  CloudflareError,
  ContentRating,
  DefinedLanguages,
  SearchExcludableMultiPicker,
  SearchExcludableMultiPickerSheet,
  SearchListSection,
  SearchMenuPicker,
  SearchMultiPicker,
  SearchPickerSheet,
  SearchSortSection,
  SearchStepper,
  SearchTagsSection,
  SearchTextField,
  SearchToggle,
  type Chapter,
  type ChapterData,
  type Content,
  type ChapterSource,
  type DeepLinkContext,
  type Form,
  type Highlight,
  type HttpClient,
  type ImageRequest,
  type Option,
  type PageLink,
  type PageLinkResolver,
  type PageRequestHandler,
  type PageSection,
  type PagedSearchResult,
  type ResolvedPageSection,
  type SearchForm,
  type SearchProvider,
  type SearchRequest,
  type SortOption,
  type SourceConfig,
  type SourceContext,
  type SourceInfo,
  type SourcePreferenceProvider,
} from "@mana-app/types";

import {
  PreferenceStore,
  TimedCache,
  buildPreferenceMenu,
  createClearanceProbe,
  fallbackUnlessCloudflare,
  isMigration,
  pageOf,
  sectionById,
  toPageSections,
  withCovers,
  type QueryParams,
} from "../common/index.ts";
import { ToonkotsuApi } from "./client.ts";
import { DETAILED_TAG_KINDS } from "./detailed-tags.ts";
import {
  ADDED_OPTIONS,
  BASE_URL,
  CONTENT_RATING_OPTIONS,
  DEMOGRAPHIC_OPTIONS,
  DISCOVER_SECTIONS,
  EARLIEST_YEAR,
  FilterID,
  GENRE_CHOICES,
  LETTER_OPTIONS,
  LISTS_LIFETIME_MS,
  PAGE_SIZE,
  MOST_READ_PERIODS,
  PLATFORMS,
  POPULAR_PERIODS,
  PREFERENCE_DEFAULTS,
  PreferenceID,
  ROTATE,
  ROTATING_GENRES,
  ROTATING_PLATFORM_COUNT,
  SCORE_OPTIONS,
  SORT_OPTIONS,
  STATUS_OPTIONS,
  SectionID,
  SortID,
  TAG_GROUPS,
  TAG_MODE_OPTIONS,
  TYPE_OPTIONS,
  UPDATED_OPTIONS,
  WEIGHT_OPTIONS,
  blockedDetailedKey,
  blockedTagsKey,
  currentYear,
  detailedFilterId,
  sectionPreferenceKey,
  browseRatings,
  siteRatings,
  yearOf,
  type Card,
  type CardList,
  type ChaptersResponse,
  type LatestResponse,
  type NamedCount,
  type SiteTag,
} from "./model.ts";
import { countPages, holdSlices, isSvg, pageClient, pageUrl, slicesIn } from "./pages.ts";
import {
  allows,
  blockedGroupKeys,
  isBlocked,
  parseChapters,
  parseContent,
  showsRated,
  toHighlight,
  type Display,
  type Shown,
  type TileStyle,
} from "./parsers.ts";
import { idFromUrl, joined, readSearch, unlessAsked, type Tags } from "./search.ts";
import { buildSettingsSections } from "./settings.ts";

const info: SourceInfo = {
  id: "toonkotsu",
  name: "Toonkotsu",
  version: "1.2.18",
  description: "Manga, manhwa and manhua from toonkotsu.com.",
  website: BASE_URL,
  rating: CatalogRating.MIXED,
  supportedLanguages: [DefinedLanguages.ENGLISH],
  thumbnail: "Toonkotsu.png",
  developers: [{ name: "PoppingMango", github: "https://github.com/PoppingMangoSources" }],
};

const config: SourceConfig = {
  disableUpdateChecks: false,
  cloudflareResolutionURL: BASE_URL,
  owningLinks: ["toonkotsu.com"],
};

const TILE_STYLES: Record<string, TileStyle> = {
  [SectionID.Popular]: "hero",
  [SectionID.Rated]: "ranked",
  [SectionID.TopType]: "detailed",
  [SectionID.Genre]: "detailed",
  [SectionID.Latest]: "detailed",
  [SectionID.Views]: "detailed",
  [SectionID.Week]: "detailed",
};

/** What every list takes from the reader's settings. */
/** `browse` is what the site's browse is asked for, which can tell the adult ratings apart. */
type Settings = Shown & { display: Display; detailed: string[]; browse: string[] };

/** A page of a row or a search, with the settings its cards are filtered by. */
type Listing = { cards: Card[]; more: boolean; shown: Settings };

/** The day's pick from a rotating row's choices. */
function todays<T>(choices: readonly T[]): T {
  return choices[Math.floor(Date.now() / 86_400_000) % choices.length]!;
}

class ToonkotsuSource
  implements
    ChapterSource,
    SearchProvider,
    PageLinkResolver,
    SourcePreferenceProvider,
    PageRequestHandler
{
  readonly info = info;
  readonly config = config;

  private readonly api = new ToonkotsuApi();
  private readonly preferences = new PreferenceStore(info.id, PREFERENCE_DEFAULTS);
  // Asked before the home page hands over its rows, where the app passes a challenge itself.
  private readonly ensureClearance = createClearanceProbe(`${BASE_URL}/`);
  private readonly tagsCache = new TimedCache<SiteTag[]>("toonkotsu.tags", LISTS_LIFETIME_MS);
  private readonly publishersCache = new TimedCache<string[]>(
    "toonkotsu.publishers",
    LISTS_LIFETIME_MS,
  );
  private readonly groupsCache = new TimedCache<string[]>("toonkotsu.groups", LISTS_LIFETIME_MS);
  private readonly longStrips = new Map<string, Promise<boolean>>();
  // The chapter list and the reader read the same list moments apart.
  private chapterList:
    | { id: string; expires: number; response: Promise<ChaptersResponse> }
    | undefined;

  private siteTags(): Promise<SiteTag[]> {
    return this.tagsCache.get(async () => {
      const { tags } = await this.api.json<{ tags?: SiteTag[] }>("/api/tags");
      if (!tags?.length) throw new Error("Toonkotsu listed no tags");
      return tags;
    });
  }

  /** The site lists some publishers twice. */
  private publishers(): Promise<string[]> {
    return this.publishersCache.get(async () => {
      const { publishers } = await this.api.json<{ publishers?: NamedCount[] }>("/api/publishers");
      if (!publishers?.length) throw new Error("Toonkotsu listed no publishers");
      return [...new Set(publishers.map((publisher) => publisher.name))].sort((left, right) =>
        left.localeCompare(right),
      );
    });
  }

  /** Every group the site credits, for the block list; a joint credit is listed as itself. */
  private groups(): Promise<string[]> {
    return this.groupsCache.get(async () => {
      const { groups } = await this.api.json<{ groups?: NamedCount[] }>("/api/groups");
      if (!groups?.length) throw new Error("Toonkotsu listed no groups");
      return [...new Set(groups.map((group) => group.name.trim()).filter(Boolean))].sort(
        (left, right) => left.localeCompare(right),
      );
    });
  }

  /** The groups picked from the site's list and the ones typed in, as one block list. */
  private async blockedGroups(): Promise<Set<string>> {
    const [picked, typed] = await Promise.all([
      this.preferences.strings(PreferenceID.BlockedGroupList),
      this.preferences.text(PreferenceID.BlockedGroups, ""),
    ]);
    return blockedGroupKeys(picked, typed);
  }

  private barsExplicit(context?: SourceContext): boolean {
    const allowed = context?.allowedContentRatings;
    return allowed !== undefined && !allowed.includes(ContentRating.EXPLICIT);
  }

  /** A host policy that bars explicit content narrows what the site is asked for. */
  private async ratings(context?: SourceContext): Promise<string[]> {
    const chosen = siteRatings(await this.preferences.strings(PreferenceID.ContentRatings));
    const ratings = this.barsExplicit(context)
      ? chosen.filter((rating) => rating === "safe" || rating === "suggestive")
      : chosen;
    return ratings.length > 0 ? ratings : ["safe"];
  }

  private async settings(context?: SourceContext): Promise<Settings> {
    const [ratings, reach, types, titles, covers, publishers, groups, kinds] = await Promise.all([
      this.ratings(context),
      this.preferences.text(PreferenceID.BrowseAdult, "same"),
      this.preferences.strings(PreferenceID.Types),
      this.preferences.text(PreferenceID.TitleLanguage, "english"),
      this.preferences.text(PreferenceID.CoverEdition, "english"),
      this.preferences.strings(PreferenceID.BlockedPublishers),
      Promise.all(TAG_GROUPS.map((group) => this.preferences.strings(blockedTagsKey(group.id)))),
      Promise.all(
        DETAILED_TAG_KINDS.map((kind) => this.preferences.strings(blockedDetailedKey(kind.id))),
      ),
    ]);
    const origins = TYPE_OPTIONS.filter((option) => types.includes(option.id)).map(
      (option) => option.origin,
    );
    return {
      ratings,
      browse: browseRatings(ratings, reach, this.barsExplicit(context)),
      origins: origins.length > 0 ? origins : TYPE_OPTIONS.map((option) => option.origin),
      tags: new Set(groups.flat().map((tag) => tag.toLowerCase())),
      publishers: new Set(publishers),
      display: { native: titles === "native", original: covers === "original" },
      detailed: kinds.flat(),
    };
  }

  async getSortOptions(): Promise<SortOption[]> {
    return SORT_OPTIONS;
  }

  async getSearchForm(): Promise<SearchForm> {
    const [tags, publishers, ratings] = await Promise.all([
      this.siteTags().catch((error: unknown) => fallbackUnlessCloudflare(error, [] as SiteTag[])),
      this.publishers().catch((error: unknown) => fallbackUnlessCloudflare(error, [] as string[])),
      this.ratings(),
    ]);
    const tagOptions = (group: string): Option[] => [
      ...new Map(
        tags
          .filter((tag) => tag.group === group)
          .map((tag) => [tag.name.toLowerCase(), { id: tag.name, title: tag.name }]),
      ).values(),
    ];
    const tagFields = TAG_GROUPS.filter((group) => group.id !== FilterID.Genres).flatMap(
      (group) => {
        const options = tagOptions(group.id);
        return options.length > 0
          ? [SearchExcludableMultiPickerSheet({ id: group.id, title: group.title, options })]
          : [];
      },
    );
    const year = (id: string, title: string) =>
      SearchStepper({
        id,
        title,
        lowerBound: EARLIEST_YEAR,
        upperBound: currentYear() + 1,
        step: 1,
      });
    const chapters = (id: string, title: string) =>
      SearchStepper({ id, title, lowerBound: 0, upperBound: 2000, step: 10 });

    // Each part of the site's filter under its own heading, with every field on the form
    // itself, so nothing waits behind a row that has to be opened first.
    return {
      sections: [
        SearchTagsSection({
          header: "Genres",
          field: SearchExcludableMultiPicker({
            id: FilterID.Genres,
            title: "Genres",
            options: tagOptions(FilterID.Genres),
          }),
        }),
        SearchListSection({
          header: "Tags",
          children: [
            ...tagFields,
            SearchMenuPicker({
              id: FilterID.TagMode,
              title: "Tag Match",
              options: TAG_MODE_OPTIONS,
            }),
          ],
        }),
        SearchListSection({
          header: "Catalogue",
          footer: "Content Rating and Type fall back to Settings when left empty.",
          children: [
            SearchMultiPicker({
              id: FilterID.ContentRatings,
              title: "Content Rating",
              options: CONTENT_RATING_OPTIONS,
            }),
            SearchMultiPicker({
              id: FilterID.Types,
              title: "Type",
              options: TYPE_OPTIONS.map(({ id, title }) => ({ id, title })),
            }),
            SearchMultiPicker({ id: FilterID.Statuses, title: "Status", options: STATUS_OPTIONS }),
            SearchMultiPicker({
              id: FilterID.Demographics,
              title: "Demographic",
              options: DEMOGRAPHIC_OPTIONS,
            }),
            ...(publishers.length > 0
              ? [
                  SearchPickerSheet({
                    id: FilterID.Publisher,
                    title: "Publisher",
                    options: [
                      { id: "", title: "Any" },
                      ...publishers.map((name) => ({ id: name, title: name })),
                    ],
                  }),
                ]
              : []),
          ],
        }),
        SearchListSection({
          header: "Publication",
          children: [
            year(FilterID.YearFrom, "Year From"),
            year(FilterID.YearTo, "Year To"),
            chapters(FilterID.ChaptersMin, "Chapters From"),
            chapters(FilterID.ChaptersMax, "Chapters To"),
            SearchMenuPicker({
              id: FilterID.Score,
              title: "Minimum Rating",
              options: SCORE_OPTIONS,
            }),
            SearchMenuPicker({ id: FilterID.Updated, title: "Updated", options: UPDATED_OPTIONS }),
            SearchMenuPicker({ id: FilterID.Added, title: "Added", options: ADDED_OPTIONS }),
          ],
        }),
        SearchListSection({
          header: "Title and Credits",
          children: [
            SearchMenuPicker({
              id: FilterID.Letter,
              title: "Starts With",
              options: LETTER_OPTIONS,
            }),
            SearchTextField({
              id: FilterID.Author,
              title: "Author or Artist",
              placeholder: "Author or artist, e.g. Eiichiro Oda",
            }),
          ],
        }),
        SearchListSection({
          header: "Detailed Tags",
          footer: "Weight and spoilers narrow only the detailed tags a search asks for.",
          children: [
            ...DETAILED_TAG_KINDS.map((kind) =>
              SearchExcludableMultiPickerSheet({
                id: detailedFilterId(kind.id),
                title: kind.title,
                options: kind.tags
                  .filter(([, , rated]) => showsRated(rated, ratings))
                  .map(([id, name]) => ({ id: String(id), title: name })),
              }),
            ),
            SearchMenuPicker({ id: FilterID.Weight, title: "Weight", options: WEIGHT_OPTIONS }),
            SearchToggle({ id: FilterID.Spoilers, title: "Include Spoiler Tags" }),
          ],
        }),
        SearchSortSection({ header: "Sort" }),
      ],
    };
  }

  async getPreferenceMenu(): Promise<Form> {
    // Settings never send the reader to a challenge; an unreadable list is left out until
    // the home page, which asks the same site, has passed it.
    return buildPreferenceMenu(
      this.preferences,
      buildSettingsSections({
        tags: () => this.siteTags().catch(() => []),
        publishers: async () =>
          (await this.publishers().catch(() => [])).map((name) => ({ id: name, title: name })),
        groups: async () =>
          (await this.groups().catch(() => [])).map((name) => ({ id: name, title: name })),
        ratings: () => this.ratings(),
      }),
    );
  }

  /** The rows whose names a setting changes, worded as the site words them. */
  private async headings(): Promise<Record<string, { title: string; subtitle: string }>> {
    const [period, genre, platform, best, read, type] = await Promise.all([
      this.preferences.text(PreferenceID.PopularPeriod, "week"),
      this.genre(),
      this.platform(),
      this.preferences.text(PreferenceID.BestOfYear, "this"),
      this.preferences.text(PreferenceID.MostReadPeriod, "all"),
      this.topType(),
    ]);
    const popular = POPULAR_PERIODS.find((option) => option.id === period) ?? POPULAR_PERIODS[1]!;
    const followed =
      MOST_READ_PERIODS.find((option) => option.id === read) ?? MOST_READ_PERIODS[0]!;
    const genreTitle = GENRE_CHOICES.find((option) => option.id === genre)?.title ?? genre;
    const year = yearOf(best);
    return {
      [SectionID.Popular]: {
        title: `Most Popular ${popular.words}`,
        subtitle: `The most read titles ${popular.words.toLowerCase()}`,
      },
      [SectionID.TopType]: {
        title: `Top ${type.title}`,
        subtitle: `The most read ${type.title.toLowerCase()} of all time`,
      },
      [SectionID.Genre]: {
        title: `Most Popular ${genreTitle}`,
        subtitle: `The most read ${genreTitle} titles`,
      },
      [SectionID.Publisher]: {
        title: `Most Popular on ${platform.title}`,
        subtitle: `The most read titles on ${platform.title}`,
      },
      [SectionID.Best]: {
        title: `The Best of ${year}`,
        subtitle: `The best rated titles that started in ${year}`,
      },
      [SectionID.Followed]: {
        title: `Most Read ${followed.words}`,
        subtitle: "The titles read most",
      },
    };
  }

  private async genre(): Promise<string> {
    const chosen = await this.preferences.text(PreferenceID.GenreSpotlight, ROTATE);
    return chosen === ROTATE ? todays(ROTATING_GENRES) : chosen;
  }

  private async topType(): Promise<(typeof TYPE_OPTIONS)[number]> {
    const chosen = await this.preferences.text(PreferenceID.TopType, "manga");
    return TYPE_OPTIONS.find((option) => option.id === chosen) ?? TYPE_OPTIONS[0]!;
  }

  private async platform(): Promise<Option> {
    const chosen = await this.preferences.text(PreferenceID.PublisherSpotlight, ROTATE);
    return (
      PLATFORMS.find((option) => option.id === chosen) ??
      todays(PLATFORMS.slice(0, ROTATING_PLATFORM_COUNT))
    );
  }

  async getSectionsForPage(link: PageLink): Promise<PageSection[]> {
    if (link.id !== "home") return [];

    const [enabled, headings] = await Promise.all([
      Promise.all(
        DISCOVER_SECTIONS.map((section) => this.preferences.flag(sectionPreferenceKey(section.id))),
      ),
      this.headings(),
      this.ensureClearance(),
    ]);
    return toPageSections(
      DISCOVER_SECTIONS.filter((_, index) => enabled[index]).map((section) => ({
        ...section,
        ...headings[section.id],
      })),
    );
  }

  async resolvePageSection(link: PageLink, sectionID: string): Promise<ResolvedPageSection> {
    if (!sectionById(DISCOVER_SECTIONS, sectionID)) return { items: [] };
    const { results } = await this.loadSection(sectionID, 1, link.context);
    // Browse already answers a page of this size; the rankings and feeds answer more than a strip.
    return { items: results.slice(0, PAGE_SIZE) };
  }

  private async loadSection(
    id: string,
    page: number,
    context?: SourceContext,
  ): Promise<PagedSearchResult> {
    const settings = await this.settings(context);
    const style = TILE_STYLES[id] ?? "simple";

    if (id === SectionID.Latest) {
      const { items = [] } = await this.api.json<LatestResponse>("/api/latest", { page: page - 1 });
      const blocked = await this.blockedGroups();
      const results = items.flatMap(({ manga, chapters = [] }) => {
        const chapter = chapters.find((entry) => !isBlocked(entry, blocked));
        return chapter && allows(manga, settings)
          ? [toHighlight(manga, settings.display, style, chapter)]
          : [];
      });
      return { results: withCovers(results), isLastPage: items.length === 0 };
    }

    const { cards, more, shown } = await this.sectionCards(id, page, settings);
    return {
      results: withCovers(
        cards
          .filter((card) => allows(card, shown))
          .map((card) => toHighlight(card, settings.display, style)),
      ),
      isLastPage: !more,
    };
  }

  private async sectionCards(id: string, page: number, settings: Settings): Promise<Listing> {
    const fixed = async (path: string, params: QueryParams): Promise<Listing> => ({
      cards: (await this.api.json<CardList>(path, params)).items ?? [],
      more: false,
      shown: settings,
    });
    // The rankings take one type or all of them; anything between is filtered here.
    const top = async (kind: string): Promise<Listing> => {
      const origin = settings.origins.length === 1 ? settings.origins[0] : "all";
      const list = await this.api.json<CardList>("/api/top", { kind, origin, page: page - 1 });
      return { cards: list.items ?? [], more: page < (list.pages ?? 0), shown: settings };
    };
    const browse = (params: QueryParams, tags?: Tags) => this.browse(params, page, settings, tags);

    switch (id) {
      case SectionID.Popular:
        return fixed("/api/home/popular", {
          period: await this.preferences.text(PreferenceID.PopularPeriod, "week"),
        });
      case SectionID.Rated:
        return top("rated");
      case SectionID.TopType:
        // The site's rankings refuse comics; browse by reads is the same order for all four.
        // The row is one type by its own setting, so the Types setting does not empty it.
        return this.browse({ sort: SortID.Follows, origin: (await this.topType()).origin }, page, {
          ...settings,
          origins: TYPE_OPTIONS.map((option) => option.origin),
        });
      case SectionID.Genre:
        return browse({ sort: SortID.Follows }, { tags: [await this.genre()] });
      case SectionID.Publisher:
        return browse({ publisher: (await this.platform()).id, sort: SortID.Follows });
      case SectionID.Best:
        return browse({
          sort: SortID.Rating,
          year: yearOf(await this.preferences.text(PreferenceID.BestOfYear, "this")),
        });
      case SectionID.Followed: {
        const period = await this.preferences.text(PreferenceID.MostReadPeriod, "all");
        return period === "all"
          ? top("followed")
          : browse({ sort: SortID.Follows, year: yearOf(period) });
      }
      case SectionID.Fresh:
        return browse({ added: 30, sort: SortID.Follows });
      case SectionID.Added:
        return top("new");
      case SectionID.Views:
        return fixed("/api/most-viewed", { days: 90 });
      case SectionID.Completed:
        return browse({ status: "completed", score: 8, sort: SortID.Rating });
      case SectionID.Short:
        return browse({ status: "completed", ch: "-30", sort: SortID.Rating });
      case SectionID.Week:
        return browse({ updated: 7, sort: SortID.Updated });
      case SectionID.Binge:
        return browse({ status: "completed", ch: "100-" });
      case SectionID.Gems:
        return browse({ score: 8, sort: SortID.Follows, dir: "asc" });
      default:
        return { cards: [], more: false, shown: settings };
    }
  }

  /**
   * The catalogue, with what the settings leave out asked of the site itself. A tag or a
   * detailed tag the request asks for comes off the settings' lists, here and in what the
   * cards are filtered by, rather than being both asked for and left out.
   */
  private async browse(
    params: QueryParams,
    page: number,
    settings: Settings,
    { tags = [], without = [], btags = [], bwithout = [] }: Tags = {},
  ): Promise<Listing> {
    const blocked = unlessAsked([...settings.tags], tags);
    const list = await this.api.json<CardList>("/api/browse", {
      rating: joined(settings.browse),
      origin: settings.origins.length < TYPE_OPTIONS.length ? joined(settings.origins) : undefined,
      ...params,
      tags: joined(tags),
      without: joined([...blocked, ...without]),
      btags: joined(btags),
      bwithout: joined([...unlessAsked(settings.detailed, btags), ...bwithout]),
      page: page > 1 ? page - 1 : undefined,
    });
    return {
      cards: list.items ?? [],
      more: page < (list.pages ?? 0),
      // The site has already left out the ratings not asked for.
      shown: { ...settings, ratings: settings.browse, tags: new Set(blocked) },
    };
  }

  async search(request: SearchRequest): Promise<PagedSearchResult> {
    if (request.listId && sectionById(DISCOVER_SECTIONS, request.listId)) {
      return this.loadSection(request.listId, pageOf(request), request.context);
    }

    const query = request.query?.trim() ?? "";
    const linked = idFromUrl(query);
    if (linked) {
      const found = await this.linkedResult(linked, request.context);
      if (found) return { results: [found], isLastPage: true };
    }

    const settings = await this.settings(request.context);
    const asked = readSearch(request, query);
    // The search's own ratings, types and publisher override the settings for it.
    const { cards, more, shown } = await this.browse(
      asked.params,
      pageOf(request),
      {
        ...settings,
        browse: asked.ratings.length > 0 ? asked.ratings : settings.browse,
        origins: asked.origins.length > 0 ? asked.origins : settings.origins,
        publishers: new Set([...settings.publishers].filter((name) => name !== asked.publisher)),
      },
      asked.tags,
    );
    return {
      results: withCovers(
        cards
          .filter((card) => allows(card, shown))
          .map((card) => toHighlight(card, settings.display, "simple")),
      ),
      isLastPage: !more,
    };
  }

  /** A pasted link is the title it names, worth one request; a link to nothing falls back to searching. */
  private async linkedResult(id: string, context?: SourceContext): Promise<Highlight | undefined> {
    try {
      const contentId = await this.api.currentId(id);
      const [list, settings] = await Promise.all([
        this.api.json<CardList>("/api/titles", { ids: contentId }),
        this.settings(context),
      ]);
      const card = list.items?.[0];
      return card ? toHighlight(card, settings.display, "simple") : undefined;
    } catch (error) {
      if (error instanceof CloudflareError) throw error;
      return undefined;
    }
  }

  async getContent(contentId: string, context?: SourceContext): Promise<Content> {
    const id = await this.api.currentId(contentId);
    const migrating = isMigration(context);
    const [payload, settings, spoilers, tags] = await Promise.all([
      this.api.flight(`/manga/${id}`),
      this.settings(context),
      this.preferences.flag(PreferenceID.ShowSpoilerTags),
      // Only the grouping under the site's headings needs the tag list, and a migration
      // reads the name and nothing else.
      migrating ? Promise.resolve([]) : this.siteTags().catch(() => []),
    ]);
    return parseContent(payload, id, {
      display: settings.display,
      ratings: settings.ratings,
      spoilers,
      tags,
      shown: settings,
    });
  }

  private chaptersOf(id: string): Promise<ChaptersResponse> {
    const cached = this.chapterList;
    if (cached && cached.id === id && cached.expires > Date.now()) return cached.response;
    const response = this.api.json<ChaptersResponse>(`/api/chapters/${id}`);
    this.chapterList = { id, expires: Date.now() + 30_000, response };
    response.catch(() => {
      if (this.chapterList?.response === response) this.chapterList = undefined;
    });
    return response;
  }

  async getChapters(contentId: string): Promise<Chapter[]> {
    const id = await this.api.currentId(contentId);
    const [response, blocked, deduplicate, hidden] = await Promise.all([
      this.chaptersOf(id),
      this.blockedGroups(),
      this.preferences.flag(PreferenceID.DeduplicateChapters),
      this.preferences.flag(PreferenceID.HiddenUploads),
    ]);
    return parseChapters(response, { blocked, deduplicate, hidden });
  }

  async getChapterData(contentId: string, chapterId: string): Promise<ChapterData> {
    // Chapters saved before the site's rework were numbers; their uploads are under new ids.
    if (!chapterId.includes("~")) throw new Error("Refresh the chapter list to read this title.");
    const id = await this.api.currentId(contentId);
    // The chapter list is where the site states how many pages an upload has. A hidden upload
    // is in it only as another's `also`, and its reader page sends a browser to that one.
    const { chapters = [] } = await this.chaptersOf(id);
    const listed = chapters.find((entry) => entry.id === chapterId);
    const count =
      listed?.pages ??
      (await countPages(
        chapterId,
        chapters.find((entry) => entry.also?.includes(chapterId))?.pages ?? 1,
      ));
    if (!count) throw new Error("This upload is no longer on Toonkotsu.");
    const urls = Array.from({ length: count }, (_, index) => pageUrl(chapterId, index));
    const slices = (await this.preferences.text(PreferenceID.TallPages, "webview")) === "slices";
    return {
      pages: (slices ? await this.sliced(urls, id, chapterId) : urls).map((url) => ({ url })),
    };
  }

  /**
   * Whether a title is read as one long strip, as the site's reader says. Only the reader's
   * payload carries it, and it is large, so each title is asked once.
   */
  private longStrip(id: string, chapterId: string): Promise<boolean> {
    let known = this.longStrips.get(id);
    if (!known) {
      known = this.api
        .flight(`/read/${chapterId}`)
        .then((payload) => /"longStrip":true/.test(payload));
      this.longStrips.set(id, known);
      known.catch(() => this.longStrips.delete(id));
    }
    return known;
  }

  /**
   * A chapter with tall pages listed one page per slice, which needs every page read now;
   * the slices are kept, so the reader asks the network for none of them again. Tall pages
   * fill the chapters that have them, so one with none among its first, middle and last
   * pages opens as it is. The site slices paged manga too, where a slice is a strip of a
   * page rather than a page; those are drawn whole instead.
   */
  private async sliced(urls: readonly string[], id: string, chapterId: string): Promise<string[]> {
    const probes = [...new Set([0, Math.floor(urls.length / 2), urls.length - 1])];
    const [strip, tall] = await Promise.all([
      this.longStrip(id, chapterId).catch(() => false),
      Promise.all(probes.map(async (index) => isSvg(await pageClient().get(urls[index]!)))),
    ]);
    if (!strip || !tall.includes(true)) return [...urls];

    const slices = new Map<string, ReturnType<typeof slicesIn>>();
    let next = 0;
    const worker = async () => {
      while (next < urls.length) {
        const url = urls[next++]!;
        const response = await pageClient().get(url);
        if (isSvg(response)) slices.set(url, slicesIn(await response.text()));
      }
    };
    await Promise.all(Array.from({ length: 8 }, worker));
    holdSlices(slices);
    return urls.flatMap((url) => {
      const count = slices.get(url)?.length ?? 0;
      return count > 0
        ? Array.from({ length: count }, (_, slice) => `${url}#slice=${slice}`)
        : [url];
    });
  }

  getPageTransport(_request: ImageRequest): HttpClient {
    return pageClient();
  }

  async handleURL(url: string): Promise<DeepLinkContext | null> {
    const id = idFromUrl(url);
    const content = id ? await this.linkedResult(id) : undefined;
    return content ? { content } : null;
  }
}

export class Target extends ToonkotsuSource {}
