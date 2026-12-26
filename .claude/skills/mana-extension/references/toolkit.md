# What lives where

```
assets/<Name>.png the icon — project root, NOT inside src/
src/common/       the shared runtime — imported by every source, never copied
src/<Name>/
  client.ts       the site's network client — headers, cookies, rate limit
  model.ts        site constants, filter/sort definitions, section list, API types
  parsers.ts      HTML/JSON parsing
  main.ts         the source class
```

The toolchain copies **only the project-root `assets/` folder** into `dist/`. An icon
under `src/<Name>/assets/` is never packaged, and the app draws a placeholder with no
error anywhere. `info.thumbnail` is the bare filename in that folder, never a path.

A directory becomes a source when one of its files exports `class Target`. `src/common/`
has none, which is why it is shared code and not an extension. Never add one to it.

Only site-specific work belongs in a source directory. If you write something a second
source would want, move it to `src/common/` rather than copying it.

## `src/common/filters.ts` — `FilterReader`

**Always read search filters through this.** The runtime hands back a different JavaScript
type per field type, and `filters[id] as string` silently yields `undefined` for a
`SELECT`.

```ts
const filters = new FilterReader(request);
filters.has(id);           // present and non-empty
filters.text(id);          // string | Option -> its id
filters.option(id, "all"); // text() with a fallback
filters.options(id);       // Option[] -> ids
filters.excludable(id);    // { included, excluded }
filters.toggle(id);
filters.number(id);        // NaN when absent — guard with Number.isFinite
```

## `src/common/search.ts` — the search form

`buildSearchForm({ fields?, header?, footer?, tags?, tagsHeader?, sortHeader?, includeSort? })`
assembles a `SearchForm` from the field builders exported by `@mana-app/types`
(`SearchPicker`, `SearchMultiPicker`, `SearchExcludableMultiPicker`, `SearchToggle`,
`SearchTextField`, `SearchStepper`, `SearchDatePicker`). Declare the fields in `model.ts`.

Pass `includeSort: false` when the source has no meaningful sort, so the app does not show
an empty sort control.

`resolveSortId(SORT_OPTIONS, request, fallback)` validates `request.sort.id` against your
declared options and falls back to the one marked `isDefault`.

## `src/common/sections.ts` — home sections

```ts
private sections(): SectionSpec[] {
  return [{ id, title, subtitle?, style?, viewMore?, load: (page) => this.listing(page) }];
}

async getSectionsForPage(_link) { return toPageSections(this.sections()); }

async resolvePageSection(_link, id) {
  const spec = sectionById(this.sections(), id);
  if (!spec) return { items: [] };
  return { items: (await spec.load(1)).results };
}

async search(request) {
  const list = listResults(this.sections(), request);
  if (list) return list;
  // ...real search
}
```

`toPageSections` wires each section's `viewMoreLink` to `{ request: { page: 1, listId: id } }`
and `listResults` routes that `listId` back to the same `load`, so a section and its full
listing cannot disagree. `viewMore: false` for a carousel with no paginated equivalent.

`pageOf(request)` clamps `SearchRequest.page` to at least 1.

Section styles, and what each looks like on screen:

| Style | Shape |
| :--- | :--- |
| `SimpleHero`, `SimpleHeroPaged` | one big cover at a time, title overlaid |
| `SimpleSingleRow`, `SimpleDoubleRow`, `SimpleTripleRow` | a strip of covers, 1–3 rows deep |
| `DetailedSingleRowPaged`, `DetailedDoubleRowPaged`, `DetailedTripleRowPaged` | covers with a title and subtitle beneath |
| `DetailedVerticalList`, `DetailedVerticalListGrouped` | a vertical list; `Highlight.info` renders as key/value rows |
| `Grid` | a plain grid |

`Highlight.info` is a `Pair[]`, and it is what produces the `Chapters / Volumes / Updated`
rows in a detailed list. Only the vertical list styles render it.

## `src/common/highlights.ts` — the tile's pill, and where a request came from

```ts
const { badge, subtitle } = tileText({
  chapter: "Chapter 12", rating: "8.4", views: compactCount(series.views), type, status, genres,
});                                               // ★ 8.4 over the cover, Ch. 12 • ⏯︎ 1.2K under it
```

`tileText` picks both from whatever facts it is given, in the house order. The pill takes the
first of rating, views, likes, follows, reads, comments, type, status, number of chapters, genre
and time. The subtitle takes two: the newest chapter, written `Ch. 12`, else the number of
chapters, then the same list without what the pill took. Marks, capitals and blanks are its work,
so pass each fact as the site has it. Two options change a row:

- `pill` puts that text over the cover whatever else there is, for a row about one thing: a
  place in a chart, an editor's choice.
- `lead` puts one fact right after the chapter, as in `Ch. 12 • Ongoing`.

`toHighlight` in `src/common/series.ts` goes further: give it a `Card` and the row's style and it
draws the whole tile, info rows included. Most sources need nothing else. Those rows keep
everything the site said, since the detailed tiles that show them draw no pill. `subtitleOf` joins
two facts for a heading a row words itself, and `Mark` holds the glyphs. The app owns the tint,
blur and shape of a pill; the text is all a source supplies.

`isMigration(context)` answers whether the host asked as part of moving a library between
sources. Use it to skip whatever `getContent` fetches on top of the details themselves:

```ts
async getContent(contentId: string, context?: SourceContext): Promise<Content> {
  const content = parseContent(await this.api.fetchSeries(contentId));
  if (isMigration(context)) return content;
  …the extra request…
}
```

## `src/common/preferences.ts` — the preference menu

```ts
private readonly preferences = new PreferenceStore(NAMESPACE, DEFAULTS);

async getPreferenceMenu(): Promise<Form> {
  return buildPreferenceMenu(this.preferences, this.preferenceSections());
}
```

Fields are `text`, `toggle`, `select`, `multiselect`, `stepper`; `select` and `multiselect`
accept either an `Option[]` or an async function, so options can be fetched live. A
`multiselect` with `sheet: true` opens as a sheet — use it for a list too long to draw inline,
such as every scanlation group a site knows.
`buildPreferenceMenu` reads current values and wires `didChange` to the store for you.

Values are stored **natively** through `ObjectStore.set(key, value)` and read back with the
accessor matching the declared default — `string()`, `boolean()`, `number()`, or
`stringArray()`. Those accessors **throw when the stored value is not of the requested
type**, and an uncaught throw takes down the entire settings screen, so every read is
wrapped: a mismatched, corrupt, or legacy JSON-encoded value falls back to the default
instead of failing the form.

Two further rules the store follows, both of which protect user data:

- The element `id` is the full store key (`<namespace>.<key>`).
- A `select`/`multiselect` selection is only reconciled against its option list when that
  list is non-empty. Options are often fetched live, and a failed fetch must not blank a
  saved choice — otherwise the next edit writes the blank back.

**Keep the namespace stable** — changing it orphans every existing user setting.

## `src/common/query.ts` and `urls.ts` — building URLs

`withQuery(url, params)` drops `undefined`/`null`/empty values and encodes the rest.

`UrlBuilder` chains path components and query items, and
repeats a key once per entry when handed an array — which is how most sites express
multi-select filters.

```ts
new UrlBuilder(DOMAIN).addPathComponent("genre").addPathComponent(page).setQueryItem("e", excluded).build();
```

`resolveUrl(href, base)` absolutises a link: protocol-relative `//host`, root-relative
`/path`, plain relative, and the `\/`-escaped URLs that come out of inline JSON.
`hostOf(target)` gives a URL's host, lowercased and without a port, and copes with a
protocol-relative `//host`. `mana-dev` prepends a minimal `URL` polyfill, but `bun run check`
holds sources to these so one reads like the next.

## `src/common/network.ts` — the network client

```ts
buildClient({ baseUrl, requests, interval, accept, headers, resolutionUrl, originFor, json, maxRetries, timeout, sendOrigin, statusValidator })
```

Applies rate limiting, sets `origin`/`referer`/`accept`/`accept-language`, and installs a
response interceptor that throws `CloudflareError` naming the challenged URL when
`isApiChallenge` finds a challenge the SDK let through: a markup body carrying an
interstitial fingerprint (`<title>Just a moment`, `cf-browser-verification`,
`_cf_chl_opt`, the `challenge-error-*` ids, a proof-of-work marker), whatever its status.
The SDK has already thrown for `cf-mitigated: challenge` and for a Cloudflare 403/503 with
challenge markup. A bare 403 or 503 is the site refusing, not a challenge. The user agent
is left to the host so it matches the WebView the clearance cookie was minted in.

- `originFor: (url) => string` — per-request origin, for sites whose images or API live on
  a different host than their pages.
- `json: true` — sets a JSON `accept` and turns a `>= 400` response into an `Error`
  carrying the server's own `error.message` when it sends one.
- `sendOrigin: false` — for hosts that reject a cross-origin `origin` header on plain GETs.

A site needing more than this — a per-URL user agent, an injected cookie — gets its own
`client.ts` built on `HttpClient` directly. Defaults go in through `withDefaults`, so a
call site's own `headers` always win over them.

`imageClient(headers)` is the client a source hands back from `getCoverTransport` and
`getPageTransport` when its images only need a referer: it adds the headers to the app's
image requests and leaves the source's own calls alone.

### Statuses: every one reaches the caller

The host no longer refuses anything — a 401, a 404 or a 429 comes back as a response like
any other. `buildClient` keeps the old contract for its callers and throws an
`HttpStatusError` outside 200–299; pass `statusValidator` to let the statuses a source
reacts to through. A client built on `HttpClient` directly sees them all, and checks
`status` itself at the point that cares, or calls `requireOk()`.

`isCloudflareChallenge(response)` reads Cloudflare's own `cf-mitigated` header, and
`isApiChallenge(response)` adds the test a JSON API needs on top of it: a 403 or 503 that
is not JSON was written at the edge rather than by the API.

### Bodies are chosen, not inferred

```ts
await http.post(url, Body.json({ page: 0 }));
await http.post(url, Body.form({ action: "chapters", manga: "123" }), { headers });
```

Each factory sets its own content type, so a `content-type` header beside it is noise. A
POST with no body passes `undefined`.

### Cloudflare detection on a JSON API

`buildClient`'s blanket "403 or 503 means challenge" is right for an HTML site, where a
403 usually *is* Cloudflare. It is wrong for a JSON API, which answers 403 or 503 for an
expired token, a rate limit or an outage — none of which a WebView can resolve, so
reporting them as a challenge puts an unanswerable prompt in front of every row.

For an API client, require a real challenge fingerprint: the `cf-mitigated: challenge`
header, or an HTML body carrying Cloudflare's markers. A response whose `content-type` is
`application/json` is never a challenge.

**Do not set a hand-written `user-agent` on a client fronting Cloudflare.** The app sends
one matching the connection it actually makes; overriding it with a string of your own
makes the request's fingerprint inconsistent, which is what gets it challenged in the
first place. If a reference implementation sends no user agent, send none.

Rate limit: **3 requests per second is the default worth starting from.** The home page
fans out to one request per enabled section through this one client, so a 1/s budget makes
it visibly crawl.

## `src/common/cloudflare.ts` — challenges

The app's own handler passes a challenge; a source only makes sure one is met where that
happens, under an address that can be solved:

- `createClearanceProbe(siteRoot)` returns `ensureClearance`, awaited in `getSectionsForPage`
  before any row is handed over. It is one GET of the front page, remembered for ten minutes
  once passed. A source that already reads the front page there meets the challenge with that
  read, and needs the probe only when no row does (Webnex).
- `challengeAtRoot(error, siteRoot)` rewrites a challenge met on an API call or a POST to name
  the front page. Throw what it returns; any other error comes back unchanged.
- `fallbackUnlessCloudflare(error, fallback)` lets optional data go missing without hiding a
  challenge.

What the other Mana repositories do, and why this is shaped the way it is:

- **Neither reference source treats a WebView as a way to beat Cloudflare.** One
  throws `CloudflareError(resolutionUrl)` on 403/503 and leaves it to the app.
  The other opens a WebView for its own reasons and *aborts* the moment it sees a
  challenge. The app's own handler is what solves them.
- **Judge success by the site loading, never by markers going away.** A blank page, a
  network failure and a solved challenge all have no challenge markers. The second waits for
  the site's own bundle — `script[type=module][src*="/dist/main-"]` — and our probe looks
  for `/_next/`, `/dist/` or `/static/` scripts. Absence of evidence is not the signal.
- **Split the markers by whether a person is needed.** `#challenge-error-title`,
  `#challenge-error-text`, `input[name="cf-turnstile-response"]`, `.cf-turnstile` and
  `#cf-chl-widget` mean the challenge is waiting for a human — hand over at once rather
  than making the reader sit through the budget. A title of `Just a moment…`, a
  `script[src*="/cdn-cgi/challenge-platform/"]` or a defined `globalThis._cf_chl_opt` may
  still finish on its own, so those are worth waiting for.
- **A cold challenge measures fifteen to twenty seconds.** A budget under that abandons the
  attempt while it is still working, which reads as the bypass doing nothing. `goto`
  resolving is not the signal either — it fires when the *challenge* page loads.
- **Any successful request clears the cooldown.** Without that, one failed attempt on the
  home page sends every later screen straight to the manual prompt for the whole cooldown.

For a JSON API, a 403 or 503 is usually an expired token or a rate limit rather than a
challenge. Require a real fingerprint before reporting one, or every row prompts for a
WebView that cannot help.

## Sharing requests in flight

A refresh fires every home row at once and a retry repeats them. Key a request on its URL
plus its body, keep the promise in a `Map` while it runs, and hand the same promise to any
identical call that arrives meanwhile — three concurrent loads of one section then cost a
single request. Delete the key in `finally` so the next refresh fetches afresh.

## `src/common/html.ts` — parsing helpers

| Helper | Why it is not just cheerio |
| :--- | :--- |
| `text(node)` / `clean(str)` | `.text()` plus whitespace collapsing |
| `imageSrc(node)` | comic sites lazy-load: tries `data-src`, `data-original`, `data-lazy-src`, `data-cfsrc`, `srcset`, `src`, then a `background-image` URL |
| `absoluteImage(node, base)` | `imageSrc` resolved against the site root |
| `summaryOf(node)` | turns a `<div>`/`<br>`-heavy synopsis into plain paragraphs |
| `parseStatus(raw)` | maps a site's wording onto the app's status enum, `undefined` when it does not say |
| `slugify(value)` | tag and genre ids |
| `decodeEntities(value)` | entities left in JSON-in-HTML payloads |
| `hasNextPage($, ...sel)` | the common "next page" link shapes |

## `src/common/dates.ts` — dates and chapter numbers

`parseDate(raw)` handles relative phrases ("3 days ago", "an hour ago"), keywords
("today", "yesterday"), unix timestamps, named months, and numeric dates in either order.
It returns `undefined` rather than guessing, so the call site can `?? new Date(0)`.

`parseChapterNumber(title, fallback)` pulls a number out of a chapter title.

Never hand back an invalid `Date` — it fails the contract test and renders broken.

## `src/common/books.ts` — novel chapters

`htmlChapter(response, html)` returns a novel chapter as `ChapterData.document`: the response
the prose came in with its body replaced, so the app keeps its status and URL and no second
request is made. `chapterDocument(title, bodyHtml, language)` wraps the prose in a standalone
document, marking right-to-left languages with `dir`. `escapeHtml` escapes text for element
content and quoted attributes; `textToHtml` turns plain text into one paragraph per line. None
of it imports cheerio — cleaning a site's markup stays in that source's parsers.

## `src/common/novels.ts` - telling a novel from its comic

A site with novels beside comics often has both of one story, under one name. Label Novels,
on by default, writes (Novel) after a novel's title on its tiles, its page and a pasted link,
so the two are never taken for each other. `novelTitle(title, novel, label)` writes it once,
replacing a `[Novel]` or `(Novel)` the site put in front or after; `labelNovels(items,
isNovel, label)` does a list whose ids say which are novels. `LABEL_NOVELS` is the key and
`LABEL_NOVELS_SECTION` the settings section. On a template, `labelsNovels = true` in the
source's `Target` turns all of it on, and a card that is a novel without its type saying so
sets `novel: true`. `scripts/test-novels.mjs` names every source that has to offer it.

## `src/common/aes.ts` — hashing

The host decrypts natively but does not hash, so this file carries `sha256(data)` on
`crypto-js` — MangaDex derives its sign-in challenge with it.

Decryption belongs to the host's ciphers (`Cipher`, `Crypto.decrypt`, `response.decrypt`;
see `platform.md`). The `aesCbcDecrypt(ciphertext, key, iv, padding)` here predates them,
no source uses it, and `Cipher.aesCbc` replaces it. It was verified against the FIPS-197
and SP 800-38A vectors and differentially against Node's AES-CBC and `crypto-js`.

The byte helpers that go with any of this — `decodeHex`, `base64ToBytes`, `bytesToUtf8`,
`utf8ToBytes`, `bytesToBase64Url` — are in `src/common/bytes.ts`, through the barrel.

### What is bundled, and what it weighs

Three libraries are dependencies here, and each is compiled *into* every source that imports
it — a `.mana` file has no shared runtime to load them from, so the cost is paid per source.
Measured against a source that imports none, which is about 176 KB:

| Library | Cost | For |
| :------ | ---: | :-- |
| `cheerio` | ~460 KB | Parsing a site that serves HTML. Reach for `src/common/html.ts` first |
| `crypto-js` | ~92 KB | The AES in `src/common/aes.ts`, and any primitive it does not carry |
| `fflate` | — | A site that serves a chapter zipped. Nothing imports it yet |

All are proven in the app: four sources here ship cheerio, Mangago ships crypto-js, and the
reference sources for this app ship it too. Nothing else is worth adding — no `moment`, no
`html-entities`, no `TextEncoder` polyfill — because `src/common/` already answers each in a
few lines against a runtime that has none of them, and ninety kilobytes per source is a real
price for a date format.

**A side-effecting library must not be re-exported from `src/common/index.ts`.** crypto-js's
modules work by mutating a shared object, so esbuild cannot tree-shake them: for one build
here, `export * from "./aes.ts"` in the barrel put the whole cipher into all eleven sources —
including the eight that never decrypt anything — at ninety kilobytes each. `aes.ts` is
therefore imported directly by the one source that needs it, and only the byte helpers beside
it, which import nothing, go through the barrel.

### `crypto-js`, when a hand-rolled primitive is not worth writing

`crypto-js` is a dependency of this repo and **bundles and runs in the source runtime** —
verified in a bare V8 context with no `Buffer`, `process`, `require` or `crypto` present:
AES-CBC round-trips and `MD5("abc")`/`SHA256("abc")` give their known answers. It is the
right answer for a primitive neither the host nor `aes.ts` carries — MD5, SHA-1,
SHA-512, RC4, AES-ECB — rather than writing one by hand. SHA-256 and HMAC-SHA256 are
already in `aes.ts`; PBKDF2 and the CryptoJS passphrase derivation are native (`Key`).

```ts
import CryptoJS from "crypto-js";
const plain = CryptoJS.AES.decrypt(blob, CryptoJS.enc.Hex.parse(keyHex), {
  iv: CryptoJS.enc.Hex.parse(ivHex),
  mode: CryptoJS.mode.CBC,
  padding: CryptoJS.pad.NoPadding,
}).toString(CryptoJS.enc.Utf8);
```

Two things to weigh. It costs about **63 KB** in the bundle (a plain source is ~176 KB, the
same source with `crypto-js` ~240 KB), and the default import pulls the whole library —
esbuild does not tree-shake it, so a source wanting only AES pays for the hashes too. And it
replaces a *primitive*, never a site's own code: Mangago derives its descrambling key by
running a slice of the site's `chapter.js` in a WebView, and no crypto library substitutes
for that.
