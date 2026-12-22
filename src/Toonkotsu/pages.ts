/* SPDX-License-Identifier: GPL-3.0-or-later */

import { HttpClient, OutcomeKind, RequestOrigin, type HttpResponse } from "@mana-app/types";

import { base64ToBytes, hostOf, withQuery } from "../common/index.ts";
import { BASE_URL, IMAGE_URL } from "./model.ts";

export function pageUrl(chapterId: string, index: number): string {
  return `${IMAGE_URL}/api/page/${encodeURIComponent(chapterId)}/data/${index}`;
}

/** No chapter runs this long; it bounds the search when the guess was too low. */
const MOST_PAGES = 2000;

/**
 * How many pages an upload has, for one the site lists nowhere. A page that exists
 * redirects to the image CDN, and one past the end is refused by the image host itself, so
 * asking costs a header each. A hidden upload usually has as many pages as its chapter's
 * listed one, so the first round asks around that; one with no first page is no longer
 * stored. Each later round asks several pages at once, a round trip being the cost.
 */
export async function countPages(chapterId: string, guess: number): Promise<number> {
  const exists = async (index: number) => {
    const response = await pageClient().head(pageUrl(chapterId, index));
    return !(response.status === 404 && hostOf(response.url) === hostOf(IMAGE_URL));
  };
  const start = Math.max(1, guess);
  const [first, last, past] = await Promise.all([exists(0), exists(start - 1), exists(start)]);
  if (!first) return 0;
  if (last && !past) return start;

  // The highest page known to exist and the lowest known not to.
  let low = last ? start : 0;
  let high = last ? MOST_PAGES : start - 1;
  while (high - low > 1) {
    const step = Math.max(1, Math.ceil((high - low) / 8));
    const asked: number[] = [];
    for (let index = low + step; index < high; index += step) asked.push(index);
    const found = await Promise.all(asked.map(exists));
    asked.forEach((index, position) => {
      if (found[position]) low = Math.max(low, index);
      else high = Math.min(high, index);
    });
  }
  return low + 1;
}

type Element = {
  id: string;
  tagName: string;
  getAttribute(name: string): string | null;
};

/** The page's own globals, as `drawSlices` reaches them; this runtime has no DOM of its own. */
type PageScope = {
  DOMParser: new () => {
    parseFromString(
      text: string,
      type: string,
    ): {
      documentElement: Element & { children: ArrayLike<Element> };
      getElementsByTagName(name: string): ArrayLike<Element>;
    };
  };
  Image: new () => { src: string; decode(): Promise<void> };
  document: {
    createElement(name: "canvas"): {
      width: number;
      height: number;
      getContext(kind: "2d"): {
        drawImage(image: unknown, x: number, y: number, width: number, height: number): void;
      } | null;
      toDataURL(type: string, quality: number): string;
    };
  };
};

/**
 * A tall page comes as an SVG of stacked image slices, which the app cannot decode. This
 * paints them onto one canvas in the order the SVG does — the shifted `<use>` copies first,
 * so they only show in the gaps between slices — and hands it back as JPEG.
 *
 * Runs inside the WebView through `evaluate`, so nothing outside this body is in scope. That
 * includes the helper the bundler puts in place of `async`, which is why it is written without.
 */
export function drawSlices(svg: string): Promise<string> {
  const page = globalThis as unknown as PageScope;
  const parsed = new page.DOMParser().parseFromString(svg, "image/svg+xml");
  const root = parsed.documentElement;
  const number = (element: Element, name: string) => Number(element.getAttribute(name)) || 0;

  const loading = Array.from(parsed.getElementsByTagName("image")).map((element) => {
    const image = new page.Image();
    image.src = element.getAttribute("href") ?? element.getAttribute("xlink:href") ?? "";
    return image.decode().then(() => [element.id, { element, image }] as const);
  });

  return Promise.all(loading).then((loaded) => {
    const slices = new Map(loaded);
    const canvas = page.document.createElement("canvas");
    canvas.width = number(root, "width");
    canvas.height = number(root, "height");
    const context = canvas.getContext("2d");
    if (!context) throw new Error("This WebView has no canvas");
    for (const element of Array.from(root.children)) {
      const copy = element.tagName === "use";
      const slice = slices.get(copy ? (element.getAttribute("href") ?? "").slice(1) : element.id);
      if (!slice) continue;
      const at = slice.element;
      context.drawImage(
        slice.image,
        number(at, "x"),
        number(at, "y") + (copy ? number(element, "y") : 0),
        number(at, "width"),
        number(at, "height"),
      );
    }
    return canvas.toDataURL("image/jpeg", 0.92).replace(/^data:[^,]*,/, "");
  });
}

type CanvasPage = Awaited<ReturnType<typeof WebViewPage.create>>;

/**
 * One page kept open for every drawing. The app gives a source one WebView at a time, so
 * opening one per drawing made each wait for the last to close and load its own document;
 * kept open, a drawing costs only the drawing. It closes itself after 30 idle seconds.
 */
let canvas: Promise<CanvasPage> | undefined;
/** A page runs one action at a time, so drawings take their turn. */
let turn: Promise<unknown> = Promise.resolve();

async function openCanvas(): Promise<CanvasPage> {
  const page = await WebViewPage.create({ timeout: 60 });
  // A script-free document on the site's origin; the slices are data URIs and need nothing else.
  await page.goto(`${BASE_URL}/robots.txt`, { waitUntil: "domcontentloaded" });
  return page;
}

/** A page that closed itself while idle is opened again, once. */
async function draw(svg: string): Promise<string> {
  for (let attempt = 0; ; attempt++) {
    canvas ??= openCanvas();
    const opened = canvas;
    try {
      return await (await opened).evaluate(drawSlices, svg);
    } catch (error) {
      if (canvas === opened) canvas = undefined;
      if (attempt > 0) throw error;
      await opened.then((page) => page.close()).catch(() => undefined);
    }
  }
}

async function flatten(response: HttpResponse): Promise<HttpResponse> {
  if (typeof WebViewPage === "undefined") {
    throw new Error(
      "This version of Mana cannot draw Toonkotsu's tall pages (no WebView support).",
    );
  }
  const svg = await response.text();
  const drawn = turn.then(() => draw(svg));
  turn = drawn.catch(() => undefined);
  return response.withBody(base64ToBytes(await drawn), { contentType: "image/jpeg" });
}

type Slice = { type: string; data: string };

/** Each slice of a tall page, in the order the SVG stacks them. */
export function slicesIn(svg: string): Slice[] {
  return [...svg.matchAll(/<image\b[^>]*?\bhref="data:([^;"]+);base64,([^"]+)"/g)].map((match) => ({
    type: match[1]!,
    data: match[2]!,
  }));
}

export function isSvg(response: HttpResponse): boolean {
  return /svg/i.test(response.headers.get("content-type") ?? "");
}

/**
 * The slices of the last chapter listed slice by slice, read when it was opened. A slice is
 * served from here, so each page is downloaded once rather than once per slice.
 */
const held = new Map<string, Slice[]>();

export function holdSlices(pages: ReadonlyMap<string, Slice[]>): void {
  held.clear();
  for (const [url, slices] of pages) held.set(url, slices);
}

/** A small answer from the image host, standing in for a page whose slices are already held. */
const STAND_IN = `${IMAGE_URL}/robots.txt`;

/** One slice of a tall page, handed to the app as the image it already is. */
async function sliceOf(response: HttpResponse, page: string, index: number): Promise<HttpResponse> {
  const slice = (held.get(page) ?? slicesIn(await response.text()))[index];
  if (!slice) throw new Error("This part of the page is missing.");
  return response.withBody(base64ToBytes(slice.data), { contentType: slice.type });
}

let pages: HttpClient | undefined;

/**
 * Set once a page could only be had by asking the image host itself, as on a network that
 * cannot reach its CDN; later pages then skip the CDN rather than each failing on it first.
 */
let direct = false;

/** What the host retries by default, kept for everything but pages. */
const TRANSIENT = new Set([429, 502, 503, 504]);

/**
 * Pages are plain images, except the tall ones the site slices: those are drawn whole, or
 * served one slice at a time where the chapter was listed that way.
 *
 * A page that fails is asked again with `?r=`, as the site's reader does: the image host then
 * serves it itself, with the cookie its first answer set, rather than through its CDN.
 */
export function pageClient(): HttpClient {
  pages ??= new HttpClient()
    .setRetry({
      maxRetries: 2,
      shouldRetry: ({ context, outcome }) =>
        outcome.kind === OutcomeKind.Error ||
        (context.origin === RequestOrigin.Page
          ? outcome.status >= 400
          : TRANSIENT.has(outcome.status)),
    })
    .addRequestInterceptor((request, context) => {
      if (
        context.origin === RequestOrigin.Page &&
        request.fragmentParams?.["slice"] !== undefined &&
        held.has(request.url)
      ) {
        // The page is kept by its own address, so the slice can still be told which it was.
        request.headers.set("x-page", request.url);
        request.url = STAND_IN;
      } else if (request.url.includes("/api/page/") && (context.attempt > 1 || direct)) {
        request.url = withQuery(request.url, { r: Math.max(1, context.attempt - 1) });
      }
      return request;
    })
    .addResponseInterceptor((response, context) => {
      if (response.ok && context.attempt > 1 && response.request.url.includes("/api/page/")) {
        direct = true;
      }
      if (context.origin !== RequestOrigin.Page || !response.ok) return response;
      const slice = response.request.fragmentParams["slice"];
      const page = response.request.headers.get("x-page") ?? response.request.url;
      if (slice !== undefined && (held.has(page) || isSvg(response))) {
        return sliceOf(response, page, Number(slice));
      }
      // A tall page in a chapter listed whole, or one the slice listing did not foresee.
      return isSvg(response) ? flatten(response) : response;
    });
  return pages;
}
