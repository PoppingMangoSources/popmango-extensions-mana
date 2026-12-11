/* SPDX-License-Identifier: GPL-3.0-or-later */

import { HttpClient, RequestOrigin, type HttpResponse } from "@mana-app/types";

import { base64ToBytes } from "../common/index.ts";
import { BASE_URL, IMAGE_URL } from "./model.ts";

export function pageUrl(chapterId: string, index: number): string {
  return `${IMAGE_URL}/api/page/${encodeURIComponent(chapterId)}/data/${index}`;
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
 * Runs inside the WebView through `evaluate`, so nothing outside this body is in scope.
 */
export async function drawSlices(svg: string): Promise<string> {
  const page = globalThis as unknown as PageScope;
  const parsed = new page.DOMParser().parseFromString(svg, "image/svg+xml");
  const root = parsed.documentElement;
  const number = (element: Element, name: string) => Number(element.getAttribute(name)) || 0;

  const slices = new Map<string, { element: Element; image: InstanceType<PageScope["Image"]> }>();
  for (const element of Array.from(parsed.getElementsByTagName("image"))) {
    const image = new page.Image();
    image.src = element.getAttribute("href") ?? element.getAttribute("xlink:href") ?? "";
    await image.decode();
    slices.set(element.id, { element, image });
  }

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
}

async function flatten(response: HttpResponse): Promise<HttpResponse> {
  if (typeof WebViewPage === "undefined") {
    throw new Error(
      "This version of Mana cannot draw Toonkotsu's tall pages (no WebView support).",
    );
  }
  const svg = await response.text();
  const page = await WebViewPage.create({ timeout: 60 });
  try {
    // A script-free document on the site's origin; the slices are data URIs and need nothing else.
    await page.goto(`${BASE_URL}/robots.txt`, { waitUntil: "domcontentloaded" });
    const jpeg = await page.evaluate(drawSlices, svg);
    return response.withBody(base64ToBytes(jpeg), { contentType: "image/jpeg" });
  } finally {
    await page.close();
  }
}

let pages: HttpClient | undefined;

/** Pages are plain images, except the tall ones the site slices. */
export function pageClient(): HttpClient {
  pages ??= new HttpClient().addResponseInterceptor((response, context) =>
    context.origin === RequestOrigin.Page &&
    response.ok &&
    /svg/i.test(response.headers.get("content-type") ?? "")
      ? flatten(response)
      : response,
  );
  return pages;
}
