/* SPDX-License-Identifier: GPL-3.0-or-later */

import { Cipher, Crypto } from "@mana-app/types";
// The three modules this needs rather than the whole library, which is ten times their size.
import Hex from "crypto-js/enc-hex";
import HmacSHA256 from "crypto-js/hmac-sha256";
import SHA256 from "crypto-js/sha256";

import { base64ToBytes, bytesToBase64Url, bytesToUtf8, decodeHex } from "../common/index.ts";

// Both are in the site's reader script, the same for every visitor.
const SIGN_KEY = "85cedf4fed3602c3a35c18010b502584dee9594708ba673052d562c7f2b1a9de";
const SEAL_KEY = "10dd8dff9911000f9286d3dfd8b9f72b3f763c2f783f89f5c384cff4a11988ac";

const SALT_BYTES = 16;
const IV_BYTES = 12;

/** The reader refuses a request without this; it covers the path as sent, query included. */
export function sign(path: string, time: string): string {
  const mac = HmacSHA256(`${path} ${time}`, Hex.parse(SIGN_KEY)).toString(Hex);
  return bytesToBase64Url(decodeHex(mac));
}

/** The page hashes of a sealed chapter: a salt, an IV, then the ciphertext with its tag. */
export async function unseal(sealed: string): Promise<string[]> {
  const bytes = base64ToBytes(sealed.replace(/-/g, "+").replace(/_/g, "/"));
  const salt = [...bytes.subarray(0, SALT_BYTES)]
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
  const key = decodeHex(SHA256(Hex.parse(SEAL_KEY + salt)).toString(Hex));
  const plain = await Crypto.decrypt(
    Cipher.aesGcm({ key, iv: bytes.slice(SALT_BYTES, SALT_BYTES + IV_BYTES) }),
    bytes.slice(SALT_BYTES + IV_BYTES),
  );
  return (JSON.parse(bytesToUtf8(plain)) as { p: string[] }).p;
}
