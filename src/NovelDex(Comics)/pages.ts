/* SPDX-License-Identifier: GPL-3.0-or-later */

import { Cipher, Crypto, HttpClient, type HttpResponse } from "@mana-app/types";
// The two modules this needs rather than the whole library, which is ten times their size.
import Base64 from "crypto-js/enc-base64";
import HmacSHA256 from "crypto-js/hmac-sha256";

import { base64ToBytes, bytesToUtf8, resolveUrl } from "../common/index.ts";
import { KeptPage, type CanvasScope } from "../common/kept-page.ts";
import type { ReaderPage } from "../templates/vinetheme/model.ts";

/** Where each piece of a page goes, as the site encrypts it. */
type PieceMap = {
  w: number;
  h: number;
  fragments: { idx: number; x: number; y: number; w: number; h: number }[];
};

/**
 * The address of a page the site cut into pieces: its first piece, with the size of the whole
 * and where every piece goes in the fragment, so that a page can still be put together when
 * all the app has kept is its address.
 */
export async function piecedPage(
  { id, fragmentMap, fragmentMapIv, fragments }: ReaderPage,
  chapterKey: string,
  siteUrl: string,
): Promise<string> {
  const key = HmacSHA256(id, Base64.parse(chapterKey)).toString(Base64);
  const map = JSON.parse(
    bytesToUtf8(
      await Crypto.decrypt(
        Cipher.aesGcm({ key: base64ToBytes(key), iv: base64ToBytes(fragmentMapIv ?? "") }),
        base64ToBytes(fragmentMap ?? ""),
      ),
    ),
  ) as PieceMap;
  const addresses = new Map(
    fragments?.map(({ fragmentIndex, imageUrl }) => [fragmentIndex, imageUrl]),
  );
  const pieces = map.fragments.map(({ idx, x, y, w, h }) => {
    const address = addresses.get(idx);
    if (!address) throw new Error("The site left out a piece of this page.");
    return [address, x, y, w, h].join(",");
  });
  const first = pieces[0]?.split(",")[0] ?? "";
  return `${resolveUrl(first, siteUrl)}#size=${map.w},${map.h}&pieces=${pieces.join(";")}`;
}

/**
 * Loads a page's pieces and paints them onto one canvas. Some of the site's layouts are a
 * pixel short between pieces, so each is first painted a pixel larger, which then only shows
 * in those gaps.
 *
 * Runs inside the WebView, so nothing outside this body is in scope.
 */
export function joinPieces(size: string, pieces: string): Promise<string> {
  const page = globalThis as unknown as CanvasScope;
  const loading = pieces.split(";").map((piece) => {
    const [address = "", ...place] = piece.split(",");
    const [x = 0, y = 0, width = 0, height = 0] = place.map(Number);
    const image = new page.Image();
    image.src = address;
    return image.decode().then(() => ({ image, x, y, width, height }));
  });

  return Promise.all(loading).then((loaded) => {
    const canvas = page.document.createElement("canvas");
    [canvas.width = 0, canvas.height = 0] = size.split(",").map(Number);
    const context = canvas.getContext("2d");
    if (!context) throw new Error("This WebView has no canvas");
    for (const over of [1, 0]) {
      for (const { image, x, y, width, height } of loaded) {
        context.drawImage(image, x, y, width + over, height + over);
      }
    }
    return canvas.toDataURL("image/jpeg", 0.92).replace(/^data:[^,]*,/, "");
  });
}

/** Pages load as they are, except those in pieces, which are put together first. */
export function pageClient(siteUrl: string): HttpClient {
  // The pieces are on the site's own address, without which the canvas could not be read back.
  const canvas = new KeptPage(`${siteUrl}/robots.txt`);
  const join = async (response: HttpResponse, size: string, pieces: string) =>
    response.withBody(base64ToBytes(await canvas.run(joinPieces, size, pieces)), {
      contentType: "image/jpeg",
    });
  return new HttpClient().addResponseInterceptor((response) => {
    const { size, pieces } = response.request.fragmentParams;
    return response.ok && size && pieces ? join(response, size, pieces) : response;
  });
}
