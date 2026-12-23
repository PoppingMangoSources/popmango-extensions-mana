/* SPDX-License-Identifier: GPL-3.0-or-later */

import { load, type Cheerio, type CheerioAPI } from "cheerio";
import type { AnyNode, Element } from "domhandler";
import {
  SearchPickerSheet,
  type Option,
  type SearchForm,
  type SearchRequest,
} from "@mana-app/types";

import {
  FilterReader,
  TimedCache,
  buildSearchForm,
  clean,
  parseDate,
  resolveSortId,
  resolveUrl,
  text,
  withQuery,
} from "../../common/index.ts";
import { genreName, type ChapterRow, type Listing } from "../../common/series.ts";
import { MadaraSource } from "./base.ts";
import { FilterID, RELEVANCE, SORTS, type Browse } from "./model.ts";

const OPTIONS_LIFETIME_MS = 24 * 60 * 60_000;

/** The most chapters the site gives at a time. */
const CHAPTERS_PER_PAGE = 100;

/** The part of the site's text that is about the title, and not about the site. */
const PLOT = /^(?:main plot|highlights of)/i;

type ChaptersPage = {
  data: {
    chapters: { chapter_name: string; chapter_slug: string; updated_at: string }[];
    last_page: number;
  };
};

/**
 * Sites that look like Madara and are not WordPress. They have their own addresses for lists,
 * and find titles by name or by one genre, never both.
 */
export abstract class MadaraCloneSource extends MadaraSource {
  private readonly genres = new TimedCache<Option[]>(`${this.info.id}.genres`, OPTIONS_LIFETIME_MS);

  protected override titleUrl(id: string): string {
    return `${this.siteUrl}/${this.site.directory}/${id}`;
  }

  protected override chapterUrl(titleId: string, chapterId: string): string {
    return `${this.titleUrl(titleId)}/${chapterId}`;
  }

  /** The address meant for the site's own script is half of one on some of its pages. */
  protected override imageUrl(image: Cheerio<AnyNode>): string {
    return resolveUrl(clean(image.attr("src")), this.siteUrl);
  }

  protected override ageOf(node: Cheerio<Element>): string {
    const age = super.ageOf(node);
    return age === "Current" ? "just now" : age;
  }

  protected override hasMore($: CheerioAPI): boolean {
    return $("ul.pagination > li:last-child:not(.disabled) > a[href]").length > 0;
  }

  protected override browse(
    { path = this.site.directory, sort }: Browse,
    page: number,
  ): Promise<Listing> {
    return this.listing(withQuery(`${this.siteUrl}/${path}`, { orderby: sort, page }), page);
  }

  protected override find(request: SearchRequest, page: number): Promise<Listing> {
    const sort = resolveSortId(SORTS, request);
    const genre = new FilterReader(request).option(FilterID.Genres);
    if (request.query) {
      const url = withQuery(`${this.siteUrl}/`, {
        s: request.query,
        post_type: "wp-manga",
        orderby: sort === RELEVANCE ? undefined : sort,
        page,
      });
      return this.listing(url, page);
    }
    return this.browse(
      {
        ...(genre ? { path: `manga-genre/${genre}` } : {}),
        sort: sort === RELEVANCE ? "latest" : sort,
      },
      page,
    );
  }

  override async getSearchForm(): Promise<SearchForm> {
    const options = await this.genres.get(async () => {
      const $ = load(await this.page(`${this.siteUrl}/${this.site.directory}`));
      const genres = new Map<string, Option>();
      for (const link of $("a[href*='/manga-genre/']").toArray()) {
        const id = /\/manga-genre\/([^/?#]+)/.exec($(link).attr("href") ?? "")?.[1] ?? "";
        const title = genreName(text($(link)));
        if (id && title && !genres.has(id)) genres.set(id, { id, title });
      }
      return [...genres.values()].sort((a, b) => a.title.localeCompare(b.title));
    });
    return buildSearchForm({
      footer: "The site searches by name or by genre. A genre is left out while a name is typed.",
      fields: [SearchPickerSheet({ id: FilterID.Genres, title: "Genre", options })],
    });
  }

  protected override summary($: CheerioAPI): string {
    const heading = $(".summary__content :is(h2, h3)").filter((_, each) =>
      PLOT.test(text($(each))),
    );
    return heading
      .first()
      .nextUntil("h2, h3")
      .toArray()
      .map((paragraph) => text($(paragraph)))
      .join("\n\n");
  }

  protected override async fetchChapters(id: string): Promise<ChapterRow[]> {
    const read = async (page: number) => {
      const url = `${this.siteUrl}/api/comics/${id}/chapters`;
      const query = { page, per_page: CHAPTERS_PER_PAGE };
      return (await this.data<ChaptersPage>(withQuery(url, query))).data;
    };
    const first = await read(1);
    const rest = await Promise.all(
      Array.from({ length: Math.max(0, first.last_page - 1) }, (_, index) => read(index + 2)),
    );
    return [first, ...rest].flatMap(({ chapters }) =>
      chapters.map((chapter) => ({
        id: chapter.chapter_slug,
        label: chapter.chapter_name,
        date: parseDate(chapter.updated_at),
        locked: false,
      })),
    );
  }
}
