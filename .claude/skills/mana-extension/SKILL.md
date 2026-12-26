---
name: mana-extension
description: Create or update a Mana content source (extension) in this repo. Use when adding a comic/manga/novel site as a source, scaffolding a new extension, fixing or extending an existing one, or migrating a source to the current @mana-app/types API.
---

# Building Mana extensions

A source is a TypeScript class exported as `Target` that Mana instantiates and calls.
The app only calls methods it detects on that instance, so **which methods you define
decides what the app shows**. Get that wrong and the feature does not exist.

Work in four phases. Do not skip ahead: every phase depends on facts established by the
one before it.

## Phase 1 — Recon

Never write selectors from memory. Fetch the real pages first and confirm every
selector against actual markup.

Read `references/recon.md` and work through its five targets in order:

1. **Home sections** — what the home page offers, and its category/popular/latest routes
2. **Search + filters** — the search URL shape, the facets the site exposes, and how it paginates
3. **Title view** — title, cover, summary, status, tags
4. **Chapter list** — inline markup, an inline-script JSON blob, or an AJAX endpoint
5. **Chapter pages** — the image list, its lazy-load attributes, and any referer requirement

Write down, before coding: the exact URL for each of the five, the selector or JSON path
for every field, and the pagination signal.

### Porting from an existing source

Most sources here are ports of a working implementation for another app. Two rules:

- **Port the whole thing.** Every discover section, every filter, every setting, every
  sort — including the ones that look unimportant. A capability dropped in the port is a
  capability the reader loses, and nobody discovers it is missing until they go looking.
- **The reference tells you the endpoints; the site tells you the sections.** Home rows
  must mirror what the site itself offers, under the site's own names. Where the
  reference collapses several rows into a strip of chips, expand them back into rows —
  the app has styles for that, and a row shows what is climbing without a tap first.

Read the reference for its request shapes, its token dance and its quirks. Do not carry
over its section list unchecked against the live home page.

## Phase 2 — Scaffold

```bash
bun run new-source <Name> --id <id> --url <https://site>
```

Then drop an icon at `assets/<Name>.png`.

When the site runs software that has a template in `src/templates/`, start from a source
already on it with `--like <Source>` instead. The source is then one `main.ts`, and a fix every
such site needs goes into the template, with a version bump for each source built on it.
[docs/CONVERSION.md](../../../docs/CONVERSION.md) lists the templates and how to recognise them.

A source directory holds only what is specific to that site:

```
assets/<Name>.png   the icon — project root, NOT inside src/
src/<Name>/
  client.ts     the site's network client — headers, cookies, rate limit
  model.ts      site constants, filter/sort definitions, section list, API types
  parsers.ts    HTML/JSON parsing
  main.ts       the source class
```

The toolchain packages **only the project-root `assets/` folder**. An icon left
in `src/<Name>/assets/` is never copied into `dist/`, and the app quietly draws
a placeholder instead — so `info.thumbnail` is a bare filename in that folder,
never a path.

Everything reusable lives in `src/common/` and is **imported, not copied**:

| Module | What it gives you |
| :--- | :--- |
| `network.ts` | `buildClient`, `getText`, Cloudflare fingerprinting |
| `filters.ts` | `FilterReader` |
| `search.ts` | `buildSearchForm`, `resolveSortId` |
| `sections.ts` | `SectionSpec`, `toPageSections`, `listResults`, `pageOf` |
| `highlights.ts` | `tileText` for a tile's pill and the line under it, `subtitleOf` for a heading a row words itself, `compactCount`, `titleCase`, `isMigration` for the origin |
| `preferences.ts` | `PreferenceStore`, `buildPreferenceMenu` |
| `query.ts` | `withQuery` |
| `dates.ts` | `parseDate`, `parseChapterNumber`, `relativeTime` |
| `urls.ts` | `UrlBuilder`, `resolveUrl`, `hostOf` |
| `html.ts` | `text`, `clean`, `imageSrc`, `summaryOf`, `parseStatus`, `hasNextPage` |
| `aes.ts` | `aesCbcDecrypt`, on `crypto-js`. Import it directly — it is not in the barrel |
| `bytes.ts` | `base64ToBytes`, `bytesToUtf8`, `utf8ToBytes`, `decodeHex`, `bytesToBase64Url` |
| `books.ts` | `htmlChapter`, `chapterDocument`, `escapeHtml`, `textToHtml` for novel chapters |
| `novels.ts` | `novelTitle`, `labelNovels` and the Label Novels setting, which tell a novel from its comic |

A directory becomes a source when one of its files exports `class Target`. That is why
`src/common/` is shared code and not an extension of its own — never put a `Target` in it.

## Phase 3 — Implement

Read `references/api.md` for the type surface and the intent rules,
`references/platform.md` for what the app actually calls and what each choice costs, and
`references/toolkit.md` for what `src/common/` already does. Search forms, filter reading,
home sections, preferences and query strings are all there — do not hand-roll them.

Porting from another app? Load the `mana-port` skill. Images that need headers, keys or
descrambling? Load `mana-images`.

Three rules that are not obvious and cause silent breakage:

- **Method presence is the feature flag.** `getSearchForm` is what makes filters appear;
  `getSortOptions` is what makes sorting appear; `getSectionsForPage` *and*
  `resolvePageSection` are both required for a home page. Do not define a method you
  cannot back with real data — an empty sort list is worse than no sort list.
- **Read filters through `FilterReader`.** A picker sends an option **id**, a multi-picker
  an array of them, and an excludable picker `{ included, excluded }`. A cast such as
  `filters[id] as string` gets the last two wrong and the filter silently does nothing;
  `FilterReader` reads all of them.
- **Never assign the network client in `onEnvironmentLoaded`.** It is not awaited before
  the first method call. Use a lazy `private get http()` getter.

House style: comments explain *why*, never *what*. A comment earns its place when it
records a non-obvious constraint someone would otherwise "fix" — a site quirk, a runtime
limitation, an ordering requirement. Prefer a helper over duplication.

## Phase 4 — Verify

Run the complete gate before calling work done: `bun run tools && bun run validate`.
See [the enforcement inventory](../../../docs/ENFORCEMENT.md) for the automatic rules and
what still needs live or device evidence. These individual commands are useful while developing:

```bash
bun run lint && bun run format:check && bun run typecheck && bun run build
```

Then confirm the app will actually see the intents you intended:

```bash
node -e "const d=require('./dist/sources.json');for(const s of d.sources)console.log(s.name,s.intents.toString(2).padStart(27,'0'))"
```

Then run the contract test against the live site:

```bash
bun run verify <Name>
```

It drives the built `.mana` bundle through the methods the app calls and checks the shape
of what comes back. Put a useful query in `scripts/probes/<Name>.json`; a fixed `contentId`
and `chapterId` select a representative record, otherwise search and the returned chapters
select them. Missing coverage is reported explicitly. A
Cloudflare block reports SKIP, not FAIL — that is expected for protected sites and **is
not a pass**.

When the network cannot reach the site at all — a sandboxed run, a proxy answering
`Forbidden` for every host — the contract test proves nothing. Say so plainly rather than
reporting the change as verified; a fix reasoned from a type signature is not a fix
observed against the server. **CI is where a source meets its site**, so read the Contract
run's log rather than the local build.

### What the harness models, and what it cannot

`scripts/harness/runtime.mjs` stands in for the app, so a difference between the two reads
as the source's bug. Each of these was one:

- **A POST body is an object**, and the host encodes it by the request's content type — a
  form where the header says form, JSON otherwise. Node's `fetch` does neither and
  stringifies it to `[object Object]`, which every API answers with 400. Three sources were
  reported broken against live sites for months because of it.
- **`Chapter.index` is a place in the run, not in the array.** A list served newest-first
  still numbers from its oldest chapter, so the indices are checked as a set — 0 to n-1,
  each used once — rather than against their position.
- **An image proxy may answer 200 with no content type.** That is a served cover, not a
  broken one; only a non-2xx or an explicitly non-image type is a failure.
- **Rows are not compared against each other.** Two whose titles match today are the site
  agreeing with itself — `period=week` against `period=month` — not one query wearing two
  names, and what a row *asks* is not visible from what came back.
- **There is no WebView here.** A source that reads its pages through one marks
  `pagesNeedWebView` in its probe so the check reports SKIP with a reason rather than a
  failure that says nothing. That also means the `evaluate`/`evaluateScript` trap above
  cannot be caught by `verify` — check it by reading the code.

Finish with `references/release.md`: version bump, CHANGELOG entry, README row.

## Before calling it done

The failures this repo has actually shipped, each silent:

- [ ] Icon at `assets/<Name>.png`, `thumbnail` a bare filename — not under `src/`
- [ ] `supportedLanguages` lists every language the site serves — the app shows a source only
      to readers who allow one of them, and a source listing none only to those who allow all
- [ ] POST bodies sent through `Body.json` / `Body.form`, never `JSON.stringify`-ed by hand
- [ ] Every status reaches the caller now — code that reads a body checks `status` or `ok`
      first, rather than trusting that a refusal would have thrown
- [ ] `CloudflareError`, `HttpClient` and `Body` imported from `@mana-app/types` — none of
      them is a global any more
- [ ] No hand-written `user-agent` on a client fronting Cloudflare — but one of the source's
      own where the host refuses browsers, as MangaDex does, since the app's default is one
- [ ] A JSON API's 403/503 not reported as a challenge without a real fingerprint
- [ ] Unnumbered chapters renumbered above the main run, not left at `0` — unless the site
      gives a reading order, in which case each is numbered where it sits in it (Kagane)
- [ ] Chapter `title` carries the whole label — the app prints it verbatim and never
      joins `volume`/`number` onto it
- [ ] `WebViewPage` navigated before `evaluate`, bounded by a timer, closed in `finally` — or,
      for one page doing the same work again and again, kept open with its actions queued one
      at a time and reopened once after it closes itself when idle (Toonkotsu's tall pages);
      a source gets one WebView at a time, so a page opened per image makes each wait
- [ ] `evaluate(fn, …)` everywhere, never `evaluateScript` — the host declares `args` in the
      page's own scope and it outlives the call, so a second `evaluateScript` on one page
      throws, and a polling loop that catches that waits out its budget having done nothing
- [ ] A function sent to `evaluate` returns a JSON value — a string, a number, a plain
      object — and references nothing outside its own body. It may be `async`; the host
      awaits it
- [ ] A WebView opened only to borrow the site's origin loads a **script-free document**
      there (`/robots.txt`), not the site's own page — the application buys nothing and
      brings its bundle, its ads and whatever its scripts do to defend themselves
- [ ] The ordinary client is tried first, and a 200 carrying a GraphQL `errors` array is
      read as the refusal it is before the WebView is opened at all
- [ ] A WebView asks the site's own endpoint from inside its page rather than hooking the
      page's parser and polling for what it happens to fetch
- [ ] Redraw state serialised per image, not held in a bare field
- [ ] Every home row costs one request — check the hero row especially
- [ ] A server-filled option list uses a `*Sheet` builder — the host stopped promoting long
      lists to sheets on its own, and `SearchTagsSection` is always inline
- [ ] `context.allowedContentRatings` honoured through the site's own filtering, not by
      dropping rows after the fact
- [ ] The pill and the subtitle come from `tileText` or `toHighlight`, with every fact the
      answer already carries passed in: a rating, a count, a type, a status, genres, a chapter
- [ ] Search results name the newest chapter, `Ch. 12`, wherever the answer has it
- [ ] No description on a tile, and none fetched for one
- [ ] The home page goes hero, detailed rows, plain rows, latest row, with no detailed row right
      above the latest
- [ ] The hero row is made of covers, not of banners, which the app crops to a square
- [ ] No tile opens a list of titles: rows of shelves or collections stay out
- [ ] A site with novels has them in its rows and in a search with no type picked
- [ ] Info rows carry the site's whole read, the pill's pick included — `Detailed*` tiles
      draw no pill, so a row left out for the pill's sake is a row nobody sees
- [ ] Every type and status passes through `titleCase`, so no tile shows one site's
      `ONGOING` beside another's `ongoing`
- [ ] A `Detailed*` section carries no `badge` at all — the pill is for rows of covers
- [ ] Anything `getContent` fetches beyond the details themselves is skipped when
      `isMigration(context)`, or a migration buys it once per title and throws it away
- [ ] A challenge judged cleared by the site's own scripts appearing, never by markers
      being absent — and one wanting a person handed over at once
- [ ] Identical requests in flight share one promise, so a refresh does not ask twice
- [ ] No cap on a section that already matches the default page size
- [ ] No new method the app does not call yet (`references/platform.md`) unless the
      source's own code calls it — and no existing one removed without finding its caller
- [ ] `getCoverTransport` only when covers fail without it — with it, every cover in the
      library starts the source
- [ ] Decryption through `response.decrypt` / `Crypto.decrypt`, not bytes read into
      JavaScript, wherever a native cipher fits
- [ ] A form field's `optional` is `true` or left out — nothing else counts
- [ ] A novel title sets `ContentType.NOVEL`, and its chapters return
      `htmlChapter(response, chapterDocument(...))` — never an error saying text cannot be shown
- [ ] A source with novels beside comics offers Label Novels, on by default, and keeps a novel
      and a comic of one name under different ids (`src/common/novels.ts`)
- [ ] A source behind Cloudflare awaits `createClearanceProbe` in `getSectionsForPage` — the
      app does not bypass a challenge first met by a lazily resolved row
- [ ] Settings never raise a Cloudflare challenge; a list they cannot read falls back
- [ ] A challenged API or POST request is rethrown naming the host's front page
- [ ] A new source starts at `1.0.0`; **every** push that changes one bumps its **patch**
      digit, whatever changed — never batch pushes under a number, and move the minor digit
      only when it is asked for by name

## Performance

The home page fans out to one request per enabled section, all through one rate-limited
client. Two rules keep it from crawling:

- **A section costs one request.** Never enrich tiles from their detail pages — eight
  detail fetches in front of the first row is what makes a source feel broken.
- **Batch preference reads.** `Promise.all` over the section switches, not a loop of
  awaits, because nothing renders until that method returns.

## Updating an existing source

Site markup changes constantly. When a source breaks, re-run Phase 1 for the specific
broken target — do not guess at a selector fix. `bun run verify <Name>` tells you which of
the five targets broke.

If a source still calls `getSearchFilters`, sets `Content.isNSFW`, or sets
`SourceConfig.disableTagNavigation`, it is written against a removed API and its filters
are dead. `references/api.md` has the migration recipe.
