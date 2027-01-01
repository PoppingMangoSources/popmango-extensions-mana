# Testing a source

Start with `bun run tools && bun run validate`. The same validator runs locally, in CI and
before publication. [ENFORCEMENT.md](ENFORCEMENT.md) lists automatic checks and review limits.

Three layers, each catching what the one before cannot. None of them replaces opening the
source in the app; together they say how far a change has been proven, and a report should
say which layers it passed.

## 1. The gates — offline, every change

```bash
bun run lint && bun run format:check && bun run typecheck && bun run build && bun run check
```

`bun run hooks` installs a pre-push hook that runs the full validator, including all tests, and the Test workflow
runs them on every push and pull request.

Commit metadata has a separate gate: `bun run check:commits` checks HEAD, and
`bun run check:commits --range <base>..HEAD` checks a series. Only the PoppingMangoSources
identity is allowed as author and committer; signatures, attribution trailers and session
links fail. `bun run test:commits` tests these guards using temporary repositories.
The commit-message hook checks before a commit, pre-push checks every outgoing commit,
and CI checks the push or pull-request range. Both deployment workflows run the same gate
before publishing. A local hook can be bypassed; CI still rejects the resulting commits.

`bun run hooks` configures the local identity, disables commit signing and enables the
hooks. It also runs during dependency installation and at project session start.

- **`typecheck`** is the one that matters. `mana-dev` strips types without checking them, so
  a source written against a removed API bundles cleanly and only fails on a device.
- **`build`** writes `dist/sources/<Name>.mana` and `dist/sources.json`, then renders the
  repository page. `<Name>` is the source's folder, whatever name the app shows: a dot in it, as
  in "yaoi.me", would make the app ask for the wrong file. `bun run dev` skips that step, so a
  source with a dot in its shown name opens only from a published build.
- **`check`** holds every source to the rules that can be read from the code: the icon is in
  `assets/`, a probe exists, the intents match the methods, the CHANGELOG agrees with
  `info.version`, the bump was a patch, and nothing reaches for a global the runtime lacks.
  The rules in `scripts/source-rules.mjs` read the code itself. Add one there with an example
  that breaks it and one that does not in `scripts/test-source-rules.mjs`.

What the app will offer comes from the intents the build detected:

```bash
node -e "const d=require('./dist/sources.json');for(const s of d.sources)console.log(s.name,s.intents.toString(2).padStart(27,'0'))"
```

## 2. The contract — live, through the built bundle

```bash
bun run verify <Name>          # one source
bun run verify <Name> -v       # with every request and result
bun run verify --all
```

`scripts/verify-source.mjs` loads the built bundle into a V8 context with the host shims in
`scripts/harness/runtime.mjs` and calls what the app calls: the home sections and each
row, search, the filter form, a title, its chapters, a chapter's pages and one image through
the page transport. It checks the shape of each answer, not just that one came back, and that
the site has not moved to another address. Lines marked `note:` are about how a row will look
in the app and fail nothing.

`scripts/probes/<Name>.json` names what to drive it with:

| Key | What it does |
| :-- | :----------- |
| `query` | A search that returns results |
| `contentId` | A real title — without it a title is selected from search |
| `chapterId` | A representative chapter, when the first one is not |
| `settings` | Seeds `ObjectStore`, to drive the source under non-default settings |
| `pagesNeedWebView` | Pages come through a WebView, which the harness does not have — SKIP with a reason |

**SKIP is not a pass.** A Cloudflare block or a WebView-only reader reports SKIP so the run
stays useful on protected sites, but nothing behind it was tested.

**A sandbox without network proves nothing here.** When every host answers `Forbidden`,
say so rather than calling the change verified. The **Contract** workflow runs the same
command after every deploy, daily at 06:00 UTC, and on request for one source; its log is
where a source meets its site.

### What the harness cannot model

- No WebView, so `evaluate` traps are found by reading the code.
- No redraw, so `redrawImageWithSize` is unchecked.
- The app's per-source concurrency is not reproduced; the client's own limiter is. The app
  runs up to twenty of a source's operations at once by default (Build 56), so a source
  that is only fast because calls arrive one at a time here can still crawl on a device.
- The reader's prefetch is not reproduced either: the app asks a few pages ahead of the
  reader, which `drive-images.mjs --count` stands in for.
- Decryption runs through Node's ciphers in place of the host's, so a pass proves the
  parameters, not the app.

## 3. The device

```bash
bun run dev
```

serves `dist/` with a rebuild on every save. Add the printed address in Mana as a
repository and the source's `console` output streams back to the terminal. This is the only
layer that sees the real reader, the real image cache, section styles as drawn and the
settings gear.

Test the screens the change touched: the home rows in order, a "view more", one filter of
each kind, a title with and without chapters, the first and last page of a chapter, a
download, and each changed setting after reopening the source.

A source with sign-in: sign in from the app's own screen, reopen the source, then sign out
and confirm a signed-in request now fails. A book (`ContentType.NOVEL`): a chapter opens in
the book reader, and reads offline once downloaded. A source that serves novels beside comics
is verified twice — once with its comic probe, once with `--probe` naming a novel's
`contentId` and a free `chapterId` — and the reader check must say `document, HTTP 200`.

## Sources with their own tests

| Command | What it covers |
| :------ | :------------- |
| `bun run test:toonkotsu` | Toonkotsu's old-id redirects, page counts, hidden uploads, and sliced pages painted into one image |
| `bun run test:xcomic` | XCOMIC's merged chapter list — one team's repeated imports, Editions To Include, grouping — and which edition a link opens |

`bun scripts/test-tiles.mjs` checks what a tile says and in which place, and the order of the rows
on every built source's home page.

A source whose reader carries crypto or a token dance earns a test like it: fixed inputs,
known outputs, no network.

## Cloudflare transport checks

`bun scripts/test-cloudflare.mjs` exercises the installed SDK bridge and built sources.
It checks native challenge detection, positive HTTP 200 interstitials, ordinary 403/503
errors, normal Turnstile widgets, optional-data fallbacks and native image transport.
Real challenges must reach Mana unchanged; a source-owned bypass loop delays the host.
The shared client leaves the browser identity to Mana. Site-specific MangaDex and
Mangago user agents remain because their response contracts depend on them.

These simulated checks do not verify cookie transfer or completion of the app’s bypass
UI. Test those on a device separately.

## Reporting

Say which layers ran and what each said. "Gates green, contract not run — no network" is a
complete report; "verified" without the contract or a device is not.
