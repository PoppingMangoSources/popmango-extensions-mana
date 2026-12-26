/* SPDX-License-Identifier: GPL-3.0-or-later */

/**
 * The shared runtime every source in this repository is written against.
 *
 * Nothing here is source-specific — a source imports what it needs and keeps
 * its own file to the parsing and URL shapes of the site it covers.
 */

export * from "./network.ts";
export * from "./cloudflare.ts";
export * from "./query.ts";
export * from "./filters.ts";
export * from "./search.ts";
export * from "./reading.ts";
export * from "./sections.ts";
export * from "./highlights.ts";
export * from "./preferences.ts";
export * from "./dates.ts";
export * from "./urls.ts";
export * from "./html.ts";
// `aes.ts` is deliberately absent. It imports `crypto-js`, whose modules mutate a shared
// object and so cannot be tree-shaken — re-exporting it here put the whole cipher into every
// source that imported anything at all from this barrel, at ninety kilobytes each. A source
// that needs CBC imports `./aes.ts` directly; CTR has no dependency and is exported below.
export * from "./aes-ctr.ts";
export * from "./bytes.ts";
export * from "./cache.ts";
export * from "./books.ts";
export * from "./novels.ts";
export * from "./chapters.ts";
export * from "./flight.ts";
