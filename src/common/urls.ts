/* SPDX-License-Identifier: GPL-3.0-or-later */

/**
 * A small chainable URL builder.
 *
 * The JavaScriptCore environment these sources run in does not provide the
 * browser `URL`, so sources get this instead. Query items keep insertion
 * order, and a key set to an array is repeated once per value — which is how
 * most sites express multi-select filters.
 */
export class UrlBuilder {
  private base: string;
  private pathComponents: string[] = [];
  private queryItems: Array<[string, string]> = [];
  private fragment?: string;

  constructor(base: string) {
    // Strip a trailing slash so path components join predictably.
    this.base = base.replace(/\/+$/, "");
  }

  addPathComponent(component: string | number): this {
    const value = String(component).replace(/^\/+|\/+$/g, "");
    if (value.length > 0) this.pathComponents.push(value);
    return this;
  }

  /**
   * Sets a query item. An array value is expanded into one item per entry;
   * `undefined` and empty strings are dropped so callers can pass optional
   * values straight through.
   */
  setQueryItem(
    key: string,
    value: string | number | boolean | Array<string | number> | undefined,
  ): this {
    if (value === undefined) return this;

    const values = Array.isArray(value) ? value : [value];
    for (const entry of values) {
      const asString = String(entry);
      if (asString.length === 0) continue;
      this.queryItems.push([key, asString]);
    }
    return this;
  }

  /**
   * Replaces the whole path at once.
   *
   * Useful when a site hands back a path in an attribute and it just needs
   * hanging off the domain.
   */
  setPath(path: string): this {
    this.pathComponents = path
      .replace(/^\/+|\/+$/g, "")
      .split("/")
      .filter((component) => component.length > 0);
    return this;
  }

  /** Removes every query item previously set under `key`. */
  removeQueryItem(key: string): this {
    this.queryItems = this.queryItems.filter(([existing]) => existing !== key);
    return this;
  }

  setFragment(fragment: string | undefined): this {
    this.fragment = fragment;
    return this;
  }

  build(): string {
    let url = this.base;

    if (this.pathComponents.length > 0) url += "/" + this.pathComponents.join("/");

    if (this.queryItems.length > 0) {
      const query = this.queryItems
        .map(([key, value]) => `${encodeURIComponent(key)}=${encodeURIComponent(value)}`)
        .join("&");
      url += (url.includes("?") ? "&" : "?") + query;
    }

    if (this.fragment !== undefined && this.fragment.length > 0) url += "#" + this.fragment;

    return url;
  }

  toString(): string {
    return this.build();
  }
}

/**
 * Resolves a possibly-relative `href` against a base URL.
 *
 * Sites mix absolute URLs, protocol-relative URLs and root-relative paths
 * inside the same listing, so parsers run every link through this.
 */
export function resolveUrl(href: string, base: string): string {
  const trimmed = href.replace(/\\\//g, "/").trim();

  if (trimmed.length === 0) return "";
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed)) return trimmed;
  if (trimmed.startsWith("//")) {
    const scheme = /^([a-z][a-z0-9+.-]*):/i.exec(base)?.[1] ?? "https";
    return `${scheme}:${trimmed}`;
  }

  const origin = /^[a-z][a-z0-9+.-]*:\/\/[^/]+/i.exec(base)?.[0] ?? base.replace(/\/+$/, "");
  if (trimmed.startsWith("/")) return origin + trimmed;
  return `${origin}/${trimmed.replace(/^\.\//, "")}`;
}

/**
 * Returns the host of a URL, without the scheme, port or path.
 *
 * Used when a cookie needs a domain and only the request URL is at hand.
 */
export function hostOf(target: string): string {
  // Protocol-relative hrefs are common in scraped markup, and a host compared
  // against a mirror list has to be lowercased and free of any port.
  const normalised = target.startsWith("//") ? `https:${target}` : target;
  return /^[a-z][a-z0-9+.-]*:\/\/([^/:?#]+)/i.exec(normalised)?.[1]?.toLowerCase() ?? "";
}

/**
 * A MangaUpdates series id, as its tracker takes it, from a link to the series.
 *
 * The site's own links carry the id two ways: the old query form spells it out, and the
 * current path form encodes it in base36. The API only ever takes the number.
 */
export function mangaUpdatesId(url: string): string {
  const legacy = /\/series\.html\?(?:[^#]*&)?id=(\d+)/i.exec(url)?.[1];
  if (legacy) return legacy;

  // The segment has to end where the path does, or a hyphenated word would be read as
  // an id by its first half.
  const slug = /\/series\/([0-9a-z]+)(?:[/?#]|$)/i.exec(url)?.[1];
  if (!slug) return "";
  if (/^\d+$/.test(slug)) return slug;

  const decoded = Number.parseInt(slug, 36);
  // Round-tripping rules out a slug that merely starts with base36 characters. A word
  // that survives it still reaches the API, which answers for an id that does not exist.
  if (!Number.isSafeInteger(decoded) || decoded.toString(36) !== slug.toLowerCase()) return "";
  return String(decoded);
}
