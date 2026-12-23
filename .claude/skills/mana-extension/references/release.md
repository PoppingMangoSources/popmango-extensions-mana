# Releasing a source

## Gates

Run `bun run tools && bun run validate` before publishing. Nothing ships on a red gate.
The same validator runs in pre-push, CI and deployment; the commands below are its core build gates.

```bash
bun run lint
bun run format:check
bun run typecheck
bun run build
```

`typecheck` is the one that matters most: `mana-dev build` bundles without checking types,
so a source written against a removed API builds cleanly and fails silently in the app. CI
runs all four.

Then the contract test against the live site:

```bash
bun run verify <Name>      # one source
bun run verify --all    # every source
```

SKIP is not PASS. A Cloudflare SKIP means the source is unverified, not working.

## Confirm the intents

The bitmask in `dist/sources.json` is what the app actually reads. After any change to
which methods a source defines, confirm the result:

```bash
node -e "const d=require('./dist/sources.json');for(const s of d.sources)console.log(s.name,s.intents)"
```

Bit 11 (`providesSearchForm`, value 2048) set means filters will appear. If you added
`getSearchForm` and the bit is not set, the method is not on the instance — check that the
class really declares it and that `Target` extends the class you edited.

## Version

**A new source starts at `1.0.0`** and counts up from there.

**Every push that changes a source bumps its patch digit: `1.0.0` → `1.0.1` → `1.0.2`.**
Never `2.0.0`. Pushing `main` publishes, so each push is a release whether or not it feels
like one — batching several under one number leaves two different builds answering to it,
and a reader reporting a bug against the earlier one. That includes a source's own first
days: once `1.0.0` is pushed, the next fix to it is `1.0.1`, not more of `1.0.0`.

The digit is the same size whatever the push contains — a selector fix, a new section, a
new preference, a reworked home page. Mixed bump sizes make the history confusing and messy
to read, and nothing in the app treats a minor bump differently, so how big a change feels
is never a reason to move a bigger digit.

The minor digit — `1.0.4` → `1.1.0` — moves only when it is asked for by name. Never decide
one alone.

The sources already in the repository were set to `1.1.0` in one go once they stopped being
a moving target — the counts had spread from `1.0.5` to `1.0.38` while each was still
learning its site. That was a one-off renumbering, and it is not where a new source starts.

The single exception, which needs asking about first rather than deciding alone: content
ids or chapter ids changing shape invalidates every reader's library. Raise it before
shipping it; do not express it by inventing a major bump.

## CHANGELOG

```markdown
## <Name> (current: v<X.Y.Z>)

### Added / Changed / Fixed
- What changed, in one sentence per bullet.
```

Newest source first, newest entry first within a source. `info.version` and the
`(current: v...)` value must agree — the source check enforces it.

## README

```bash
bun run build && bun run readme
```

That regenerates the source table between the `<!-- sources:start -->` markers and updates
the count on the README badge from `dist/sources.json`. Do not hand-edit that table.

## Assets

`info.thumbnail` is a **bare filename inside the project-root `assets/` folder** —
`"Kagane.png"`, not `"assets/icon.png"` and not a path. The toolchain copies only that
folder into `dist/`; an icon under `src/<Name>/assets/` is never packaged, and the app
falls back to a placeholder without reporting anything. A full URL also works.

`bun run verify <Name>` fails when `dist/assets/<thumbnail>` is missing, which is the
check that catches this.

For the README row, drop a second copy at `media/sources/<name-lowercased>.png` —
`scripts/update-readme.mjs` looks for exactly that path and omits the image if it is absent.

## Publishing

Pushing `main` runs the build and publishes `dist/` to the `gh-pages` branch under `/main`,
plus a redirect at the site root. The address people paste into Mana is:

```
https://poppingmangosources.github.io/popmango-extensions-mana/main
```

GitHub Pages must be set to **deploy from the `gh-pages` branch, `/ (root)` folder**. That
branch only exists after the first successful workflow run.

## Checklist

- [ ] `bun run lint && bun run format:check && bun run typecheck && bun run build` clean
- [ ] `bun run verify <Name>` — PASS, with SKIPs understood
- [ ] intent bitmask has the bits the source intends
- [ ] `info.version` bumped
- [ ] CHANGELOG entry, heading version matching `info.version`
- [ ] `bun run readme` run, table and badge current
- [ ] `assets/<Name>.png` exists and matches `info.thumbnail`
- [ ] `media/sources/<name>.png` exists for the README row
- [ ] `scripts/probes/<Name>.json` has a useful query and optionally a fixed representative title/chapter

The contract uses a fixed probe title when provided, otherwise a result from search. An
empty chapter id selects a returned chapter rather than suppressing the reader test.
Missing records and blocked readers are reported explicitly. Use `--strict` to require no
skipped checks. Two flags explain limitations of the harness:

| Key | Effect |
| :-- | :----- |
| `contentId` | Optional fixed title; when absent, use a result from the live search |
| `chapterId` | Optional; without it the newest chapter from `getChapters` is used |
| `pagesNeedWebView` | `getChapterData` reports SKIP — no browser here can be the site's page |
| `pagesDependOnUpstream` | `getChapterData` reports SKIP when the third party has no pages |
| `rowsCanBeEmpty` | ids of rows the site can have nothing in, such as a week without reviews, reported as SKIP |
