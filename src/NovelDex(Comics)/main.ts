/* SPDX-License-Identifier: GPL-3.0-or-later */

import {
  CatalogRating,
  DefinedLanguages,
  type HttpClient,
  type ImageRequest,
  type SourceConfig,
} from "@mana-app/types";

import { VineSource } from "../templates/vinetheme/base.ts";
import { ROWS, newestOfAll, topTen, type ReaderPage } from "../templates/vinetheme/model.ts";
import { pageClient, piecedPage } from "./pages.ts";

const BASE_URL = "https://noveldex.io";

const info = {
  id: "noveldex-comics",
  name: "NovelDex(Comics)",
  version: "1.0.2",
  description: "The comics from noveldex.io.",
  website: BASE_URL,
  rating: CatalogRating.EXPLICIT,
  supportedLanguages: [DefinedLanguages.ENGLISH],
  thumbnail: "NovelDexComics.png",
  developers: [{ name: "PoppingMango", github: "https://github.com/PoppingMangoSources" }],
};

const config: SourceConfig = {
  disableUpdateChecks: false,
  cloudflareResolutionURL: BASE_URL,
  owningLinks: ["noveldex.io"],
};

export class Target extends VineSource {
  // The site's own switch, without which its front page is all novels.
  protected override readonly headers = { rsc: "1", cookie: "content-mode=comics" };

  protected override readonly marksAdult = true;

  private readonly images = pageClient(BASE_URL);

  constructor() {
    super(info, config, {
      comicsOnly: true,
      sections: [
        ROWS.featured,
        topTen("Top 10 Comics"),
        ROWS.popular,
        ROWS.latestComics,
        newestOfAll("New Comics"),
        ROWS.sale,
      ],
    });
  }

  /** Newer chapters come with every page cut into pieces, and a key to where they go. */
  protected override async pagesOf(
    pages: readonly ReaderPage[],
    chapterId: string,
  ): Promise<string[]> {
    // A page with an address of its own can still carry the pieces of an earlier version.
    const cut = ({ imageUrl, fragmentMap }: ReaderPage) => !imageUrl && Boolean(fragmentMap);
    if (!pages.some(cut)) return super.pagesOf(pages, chapterId);
    const { key } = await this.data<{ key: string }>(`${BASE_URL}/api/fragments/${chapterId}/key`);
    const joined = pages.map(async (page) =>
      cut(page) ? { ...page, imageUrl: await piecedPage(page, key, BASE_URL) } : page,
    );
    return super.pagesOf(await Promise.all(joined), chapterId);
  }

  getPageTransport(_request: ImageRequest): HttpClient {
    return this.images;
  }
}
