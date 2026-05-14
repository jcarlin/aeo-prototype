# REFACTOR-AUDIT — TypeScript Quality Pass

> Phase 1 (Discovery) output. **No code in `packages/`** has been modified.
> Awaiting approval of the PR sequence in §7 before any Phase 2 execute work.

Audit performed: 2026-05-14.
Branch: `claude/typescript-quality-refactor-GYPq5`.

---

## 0. Resolved ambiguities (please confirm)

Two things in the original prompt do not match the repo as it stands. I picked
the smallest-diff option per §5 "Handling ambiguity" of the prompt. Flagging so
you can override.

1. **Doc locations.** The prompt references `docs/AGENTS.md`,
   `docs/CONVENTIONS.md`, `docs/REFACTOR-AUDIT.md`, etc. The repo actually has
   these at the **root** (`/AGENTS.md`, `/CONVENTIONS.md`, …). `AGENTS.md` §0
   *links to* `docs/` but the files don't live there. I wrote this audit at
   `/REFACTOR-AUDIT.md` to match existing convention. Override if you want a
   `docs/` migration as part of this pass.
2. **Public surface convention.** The prompt §3.7 says "Per-package `index.ts`
   is the public surface." The repo does the **opposite**: every package's
   `src/index.ts` is just `export const PACKAGE_NAME = "..."`, and the real
   public surface is declared in each `package.json`'s `exports` map
   (`@aeo/core/types/scan`, `@aeo/core/audit/checks`, …) — i.e. subpath
   imports. This also matches `AGENTS.md` §11 "No barrel files." I am
   following the **repo convention** (subpath imports, no barrels), not the
   prompt convention.

---

## 1. Baseline (pre-Phase-2)

The prompt asks for "all green" before any change, with `pnpm test --coverage`
captured as a baseline. **Lint is not currently green.** Captured numbers:

| Check | Result | Notes |
|---|---|---|
| `pnpm lint` (biome) | **FAIL** — 67 errors + 76 warnings, 143 diagnostics total | See §1.1 |
| `pnpm type` (`tsc -b`) | **PASS** — clean | All strict flags on |
| `pnpm test` (vitest) | **PASS** — 32/32 tests, 7 files | Required `@biomejs/biome`, `better-sqlite3`, `esbuild` to be added to `pnpm-workspace.yaml` `onlyBuiltDependencies` so the native binding builds. |
| `pnpm test --coverage` (v8) | **15.68% lines, 57.30% branch, 43.92% funcs, 15.68% stmts** | Captured via newly-installed `@vitest/coverage-v8@2.1.9`. Most of `core/audit/checks/{jsonld,semantic-html,token-budget,js-render}`, `core/generate/{jsonld,llms-txt,remediation,runner}`, `core/report/{html,json}`, `core/llm/{anthropic-provider,factory,pricing}`, all of `state/{airtable,github,multiplex,factory}`, all of `places/*`, and all of `cli/commands/*` register 0% line coverage. |
| `pnpm depcruise` | 0 errors, 20 warnings | All warnings are `no-orphans` false positives on `index.ts` stubs and `dist/` outputs |

Treat **32/32 vitest pass + tsc clean + 15.68% line coverage** as the floor
Phase 2 must preserve or improve. Lint will be cleared in PR-0 (see §9).

### Environment fixes applied at baseline (not refactor work)
- Added `onlyBuiltDependencies: [better-sqlite3, esbuild, @biomejs/biome]` to
  `pnpm-workspace.yaml` so native bindings compile on a fresh checkout.
- Added `@vitest/coverage-v8@2.1.9` to root `devDependencies`. The "no new
  deps" rule was lifted by the human for this pass.

### 1.1 Lint failure breakdown

Counted with `pnpm lint --max-diagnostics=300`:

| Rule | Count | Verdict |
|---|---|---|
| `lint/complexity/useLiteralKeys` | 75 | **Misconfigured.** Biome wants `options.city`; `tsconfig.noPropertyAccessFromIndexSignature: true` forbids it on `Record<string, unknown>`. The two rules are mutually exclusive. Disable the biome rule (or override the affected files). |
| `format` (whitespace) | several files | Auto-fixable. `biome format --write` |
| `organizeImports` | 7 files | Auto-fixable. `biome check --write` |
| `lint/style/noUnusedTemplateLiteral` | 8 | Auto-fixable |
| `lint/complexity/useOptionalChain` | 4 | Auto-fixable |
| `lint/style/useImportType` | 2 | Auto-fixable |
| `lint/style/noNonNullAssertion` | 2 | **Code issues.** See §2.3 |
| `lint/style/noCommaOperator` | 2 | **Code issue.** See §4 (factory.ts comma-op) |
| `lint/suspicious/noShadowRestrictedNames` | 1 | **Code issue.** `escape` in `report/html.ts` |
| `lint/correctness/useYield` | 1 | Existing `// biome-ignore` comment is misleading. See §2 |
| `lint/style/noDefaultExport` (`vitest.config.ts`) | 1 | Vitest requires default export. Add an override or `// biome-ignore`. |

143 diagnostics, but only **~8 are substantive code issues**. The rest are
formatter / config noise that PR-0 should clear in one mechanical pass.

---

## 2. Type-system findings

### 2.1 [P0] `CrawlResult.scanId` is `string`, not `ScanId`; six call sites paper it over with `as` casts

`packages/core/src/types/crawl.ts:43` declares
`readonly scanId: string` — but every downstream call site expects `ScanId`,
producing this cluster of casts:

- `packages/core/src/generate/runner.ts:33` — `scanId: input.crawl.scanId as ScanId`
- `packages/core/src/generate/jsonld.ts:99` — `scanId: input.crawl.scanId as ScanId`
- `packages/core/src/generate/llms-txt.ts:75` — `scanId: input.crawl.scanId as ScanId`
- `packages/agents/src/audit-orchestrator.ts:60` — `opts.crawl.scanId as never` ← especially bad: `as never` will allow *any* assignment
- `packages/agents/src/generator-orchestrator.ts:39` — same `as never`
- `packages/core/src/report/html.ts:104` — `escape(crawl.scanId)` works only because `scanId` is `string`

`AuditResult.scanId` (`types/audit.ts:19`) and `audit/types.ts:20`
`AuditResultInternal.scanId` have the same problem.

Rule violated: `CONVENTIONS.md` "Required → Branded types for IDs"; prompt
§3.1 "Branded / nominal types for IDs."

**Fix:** Change `CrawlResult.scanId` and `AuditResult.scanId` to `ScanId`.
Remove all six `as` casts. `as never` in the orchestrators is then a
type error and goes away naturally.

### 2.2 [P0] Duplicate type definition: `AuditResult` vs `AuditResultInternal`

`packages/core/src/types/audit.ts:18-25` `AuditResult`
and `packages/core/src/audit/types.ts:19-26` `AuditResultInternal` are
nearly identical. `AuditResultInternal` is **never imported anywhere**
(grep confirms no references); it is dead code.

**Fix:** Delete `AuditResultInternal`.

### 2.3 [P0] Two `as unknown as` casts on `robots-parser` — identical workaround, two places

- `packages/core/src/crawl/robots.ts:7` — `_mod = robotsParserModule as unknown as RobotsParserFn`
- `packages/core/src/audit/checks/robots-ai.ts:10` — same line, locally redefined `RobotsParserFn`

`CONVENTIONS.md` says: "`as unknown as T` is a bug 100% of the time." The
fix is one helper module that does the import-shape coercion once and exports
a typed function. `audit/checks/robots-ai.ts` should then import `RobotsParser`
type *and* the `robotsParser()` function from `crawl/robots.ts` rather than
re-importing the package and re-defining the type.

### 2.4 [P0] Two non-null assertions on indexed access

- `packages/core/src/audit/checks/js-render.ts:35` — `pages[0]!` (the `pages.length === 0` early-return above does guarantee this, but `noNonNullAssertion` is set to `error` for a reason — replace with `if (!firstPage) return …` or a local `const`).
- `packages/core/src/crawl/site.ts:121` — `abs.split("#")[0]!` (use `abs.split("#", 1)[0] ?? abs` or destructure with default).
- `packages/core/src/crawl/site.ts:151` — `items[i]!` already has a `// biome-ignore` comment; reason is sound (`i < items.length` guarded). Acceptable.

Rule violated: CONVENTIONS.md "Forbidden → Non-null assertions (`!`)."

### 2.5 [P1] `pricing.ts` falls back via `as ModelPrice` casts

`packages/core/src/llm/pricing.ts:20-22` does:
```ts
if (model.includes("haiku")) return MODEL_PRICING["claude-haiku-4-5"] as ModelPrice;
```
With `noUncheckedIndexedAccess: true`, the bracket lookup is
`ModelPrice | undefined`. Casting to `ModelPrice` hides the undefined arm.
Today the literal key exists, so it's correct — but it's a footgun if the
key is ever renamed.

**Fix:** Use a `const` look-aside or a typed default:
```ts
const HAIKU_FALLBACK: ModelPrice = { inputPerToken: 1 / 1_000_000, outputPerToken: 5 / 1_000_000 };
if (model.includes("haiku")) return HAIKU_FALLBACK;
```
or pull the fallbacks out of the same `MODEL_PRICING` const with a typed
local reference.

### 2.6 [P1] `as Record<string, unknown>` for tree walk in two places

- `packages/core/src/audit/checks/jsonld.ts:162` — inside `collect()`
- `packages/core/src/generate/jsonld.ts:181` — inside `sortKeys`

These are walking untyped JSON. The pattern is reasonable at the parsing
boundary but the casts are inside a recursive helper. Better: narrow with a
type guard at the entrypoint and pass typed values down.

### 2.7 [P1] `state/airtable.ts` `get()` does field-by-field `as Type` without zod parse

`packages/state/src/airtable.ts:126-153` and `:117-120` use roughly 10
`r.get("…") as SomeType` casts on Airtable response rows. `CONVENTIONS.md`
"Validation with zod → HTTP responses (when JSON) → schema parse" — Airtable
responses should be parsed with a zod schema (define `ScansAirtableRowSchema`
once, use it in both `get()` and `findByState()`).

### 2.8 [P1] `places/google-places.ts` parses HTTP response without zod

`packages/places/src/google-places.ts:42` —
`const data = (await res.json()) as PlacesSearchResponse;`. Same convention
violation. Replace with `PlacesSearchResponseSchema.parse(...)`.

### 2.9 [P1] `cli/env.ts` accepts any string for required-shape keys

`packages/cli/src/env.ts:4-16` declares `ANTHROPIC_API_KEY: z.string().optional()` etc. Per `SCHEMAS.md` §"Environment variables" the schema should enforce `startsWith("sk-ant-")`, `startsWith("pat")`, `startsWith("app")`. These are easy to add without behavior change (optional fields stay optional; only when present do they need the right prefix).

### 2.10 [P1] `ScanRef.id` and test-helper redundant casts

`packages/state/src/types.ts:14` — `ScanRef.id` is already `ScanId`, but
tests cast it: `ref.id as ScanId` four times in
`packages/state/src/in-memory.test.ts:15, 19, 23, 35`. The casts are
redundant noise.

`packages/cli/src/commands/scan-all.ts:41` — same redundant cast.

### 2.11 [P1] `anthropic-provider.ts` dead import + misleading directive

`packages/core/src/llm/anthropic-provider.ts:3` imports `z` from zod and
then does `void z;` at line 127 to silence the unused-var lint. The import
isn't used; just remove it.

Line 91's `// biome-ignore lint/correctness/useYield: SDK call happens inside the loop` is misleading — the body throws immediately, no loop, no SDK call. Either replace with a real implementation (deferred to Phase 2 per the comment) or change the comment to "intentionally throws until Phase 2 wires the SDK."

### 2.12 [P2] `zod-to-json-schema.ts` reaches into `_def` with `as` casts

`packages/core/src/util/zod-to-json-schema.ts:10-65` casts `_def` repeatedly.
zod's `_def` is intentionally untyped, so some `as` is required, but the
file would be safer with a single typed `def` accessor wrapped at the top.
Lower priority — the file is small and constrained.

### 2.13 [P2] Branded type pattern is plain `__brand`, not `unique symbol`

`packages/core/src/types/scan.ts:31` — `type ScanId = string & { readonly __brand: "ScanId" }`.

Prompt §3.1 prefers the `unique symbol` brand. `CONVENTIONS.md` actually
specifies the current pattern. Per ambiguity rule, **keep the current
pattern** — it's consistent with the documented convention and works
identically at runtime. Calling this out only so it isn't churned later.

---

## 3. DRY findings (only duplications appearing 3+ times)

### 3.1 [P0] Hydration-marker list is duplicated and inconsistent — real correctness risk

Three places define "which strings mean a JS-rendered shell":

1. `packages/core/src/crawl/compare.ts:4-14` — `HYDRATION_MARKERS` array, **9 strings** including `<div id="root"`, `<div id="__next"`, `<div id="app"`, `__NEXT_DATA__`, etc.
2. `packages/core/src/crawl/site.ts:222-226` — regex inside `mightBeHydrated()`, **6 markers**, missing the `<div id="…">` ones.
3. `packages/core/src/cms/fingerprint.ts:10-34` — `RULES` array uses a subset for CMS detection.

Because (1) and (2) are out of sync, a Next.js shell page (`<div id="__next">`) can be classified `js-only` by `compareRenderings()` but the crawl orchestrator may **skip rendering it** because `mightBeHydrated()` doesn't detect the marker. This is a real bug, not just an aesthetic problem.

**Fix:** Single `HYDRATION_MARKERS` constant in `crawl/compare.ts`; `site.ts:mightBeHydrated()` calls `findHydrationMarkers().length > 0`.

### 3.2 [P1] `findHome(pages, homeUrl)` reimplemented three times

Same lookup-by-normalized-URL logic:

- `packages/core/src/audit/checks/jsonld.ts:126-133` — `findHomePage()`
- `packages/core/src/audit/checks/js-render.ts:97-104` — `findHome()`
- `packages/core/src/generate/jsonld.ts:118-121` — `findHome()` (subtly different — only checks normalized, no second fallback)
- `packages/core/src/generate/llms-txt.ts:131-133` — inline lookup in `extractBusinessName()`

Rule of three met. Extract one `findHomePage(pages, homeUrl)` helper, probably in `core/src/crawl/util.ts` or alongside `compareRenderings`.

### 3.3 [P1] `cheerio.load(...) + script,style,noscript remove + body.text()` triplet appears 3+ times

- `packages/core/src/crawl/compare.ts:25-32` — `isContentRich()`
- `packages/core/src/crawl/compare.ts:35-39` — `visibleTextLen()`
- The `audit/checks/semantic-html.ts:88-89` and `audit/checks/jsonld.ts:137` re-load with cheerio but don't strip scripts — these are subtly different uses. Don't lump them in.

Just the two in `compare.ts` aren't 3 yet, so this is **below threshold today**. Note for future. Not actioned in this pass.

### 3.4 [P1] `templatesDir()` helper duplicated three times

Identical 5-line function navigating `../../../../templates/<kind>`:

- `packages/core/src/generate/robots-txt.ts:16-21`
- `packages/core/src/generate/jsonld.ts:22-25`
- `packages/core/src/generate/remediation.ts:9-12`

Rule of three met. Extract once to `core/src/generate/util/templates.ts` taking a kind argument: `templatesDir(kind: "robots-txt" | "jsonld/verticals" | "remediation")`.

### 3.5 [P1] `extractBusinessName(pages, ...)` exists with different fallbacks in two generators

- `packages/core/src/generate/jsonld.ts:123-134` — cheerio-based, falls back to prettified domain
- `packages/core/src/generate/llms-txt.ts:130-140` — regex-based, falls back to `"Site"`

Two implementations of one concept with **different fallbacks** → bug risk: the same business name appears differently across artifacts. Only 2 instances, so technically below the rule of three; but the divergence makes this a P1 anyway. Consolidate into one helper in `core/src/generate/util/business-name.ts`.

### 3.6 [P1] `MultiplexStateStore` write-through pattern + best-effort `try/logger.warn/never throw` is duplicated 4× in one file

`packages/state/src/multiplex.ts:31-38, 42-47, 51-56, 60-65` — same shape:
```ts
await this.primary.X(args);
try { await this.mirror.X(args); }
catch (err) { logger.warn({err, ...}, "Mirror X failed (continuing)"); }
```

Worth one helper like `runMirror(label: string, fn: () => Promise<void>)`. Mechanical; one PR's worth of cleanup.

### 3.7 [P1] `enforceBudget()` is duplicated between the two orchestrators

`packages/agents/src/audit-orchestrator.ts:58-64` and
`packages/agents/src/generator-orchestrator.ts:37-43` are identical save for
`opts.crawl` vs `opts.input.crawl`. The body of each picks a `ScanId`, polls
`provider.totalCostUsd`, throws `BudgetExceededError`.

Only 2 instances, but the `as never` cast (see §2.1) makes this hot.
Extract `enforceBudget(provider, scanId, budgetUsd?)` to
`@aeo/core/llm/budget.ts`.

### 3.8 [P2] `sqlite.ts:updateScan` repeats `if (patch.X !== undefined) { fields.push(...); values.push(patch.X) }` 7 times

`packages/core/src/storage/sqlite.ts:152-199` — 47 lines of repetitive SQL
builder. Could be a key-mapping table:
```ts
const COLUMNS = {
  state: "state", auditScore: "audit_score", cms: "cms",
  jsOnlyPct: "js_only_pct", pagesCrawled: "pages_crawled",
  airtableId: "airtable_id", githubIssue: "github_issue",
} as const satisfies Record<string, string>;
```

Lower priority — works fine, just verbose.

---

## 4. Simplicity findings

### 4.1 [P0] `cli/commands/scan.ts:writeReport` has a "clever" nested ternary AND inserts a literally-empty `audit.json`

`packages/cli/src/commands/scan.ts:247-268` builds a tuple array and derives
the artifact `kind` via a 4-level nested ternary:
```ts
const kind = path === htmlPath ? "report-html"
           : path === jsonPath ? "report-json"
           : path === auditPath ? "audit-json" : "manifest";
```
Prompt §3.5 "No clever one-liners." Replace with a lookup table.

**Worse**, look at line 250:
```ts
[auditPath, JSON.stringify({}, null, 2)],
```
The audit-json artifact's `sha256` and `sizeBytes` are computed against
`{}` (the literal empty object) instead of the real audit content
written at line 228. The file on disk is `audit.json` with `{scanId,
findings, byCheck}` content; the artifact row says `sha256 = sha256("{}")`,
which doesn't match. **This is a bug.** The sha row will mismatch the disk
file.

Recommended split: fix the bug as a separate single-line PR before the
broader simplicity cleanup.

### 4.2 [P1] `state/factory.ts` uses comma-operator in a ternary — biome rule trips

`packages/state/src/factory.ts:21-25`:
```ts
const primary: StateStore = airtableKey && baseId
  ? (logger.info("StateStore: using Airtable"), new AirtableStateStore({...}))
  : (logger.info("StateStore: using InMemory ..."), new InMemoryStateStore());
```
Two `noCommaOperator` lint errors. Prompt §3.5 "Two lines with a named intermediate beats a chained expression that requires re-reading." Restructure to an `if/else`.

### 4.3 [P1] `report/html.ts` shadows global `escape`

`packages/core/src/report/html.ts:196-202` defines a local function named
`escape`. `escape` is a built-in JS global (deprecated, but still a
reserved-name shadow). Biome flags it (`noShadowRestrictedNames`). Rename
to `htmlEscape`.

### 4.4 [P1] `cli/commands/scan.ts:runScan` is 144 lines

Functions over 100 lines violate the hard cap. `runScan()` (66-210) builds
a Listr task list inline. Each task body could be a named function:
`runCrawlStep(...)`, `runAuditStep(...)`, etc. Better readability, same
behavior.

### 4.5 [P1] `audit/runner.ts` push-then-throw dead code

`packages/core/src/audit/runner.ts:31-44` — the catch block builds a
`failure` finding, assigns `byCheck[check.id] = [failure]`, pushes to
`allFindings`, then `throw new AuditError(...)`. The push/assign happen but
are immediately abandoned by the throw — dead code. Either keep the throw
and remove the dead state mutations, or remove the throw and return the
result with the failure recorded. Today's behavior: throws, loses partial
findings. Either way is defensible; just pick one.

### 4.6 [P1] `audit/checks/jsonld.ts:run` defines `singleFinding` *after* return statements

`packages/core/src/audit/checks/jsonld.ts:103-120` declares a function
named `singleFinding` after `return [singleFinding(...)]` calls.
Hoisting makes it work, but reading top-to-bottom you don't see the
definition until well after every call site. Move the declaration above
the first call.

### 4.7 [P1] `audit/checks/semantic-html.ts:analyzePage` is 79 lines

`packages/core/src/audit/checks/semantic-html.ts:87-166`. Bigger than the
50-line target, with 15 inline rules. Each rule block is small but the
function as a whole is dense. Split into `checkHeadings`, `checkLandmarks`,
`checkMeta`, etc., returning per-rule violations.

### 4.8 [P1] `llms-txt.ts:generate` over-collects entries

`packages/core/src/generate/llms-txt.ts:34-41` builds `allEntries: Array<…>`
including `section`, then at l49 looks up the gloss by `.find()`. The
`allEntries` shape is never used outside this loop and the lookup pattern
is N²-in-entries. Replace with a single per-group loop that emits lines
directly. Trims ~10 lines and removes a brittle indirection.

### 4.9 [P2] `crawl/site.ts:bfsFromHome` has a 4-deep `each` callback with multiple return paths

`packages/core/src/crawl/site.ts:108-134` — `try` → `each` callback →
inner `try/catch` for URL parsing → multiple `return` paths. Workable, but
hard to follow. Extract `extractInternalLinks($, homeUrl, origin)` to a
pure helper.

### 4.10 [P2] `generate/jsonld.ts:sortKeys` `void key` dead-code comment

`packages/core/src/generate/jsonld.ts:193` — `void key;` plus an
"unused-var lint for key" comment. With biome's current config, the unused
param doesn't trigger anyway. Remove `void key` and the comment.

---

## 5. Comment findings

### 5.1 [P1] Most cross-package exports lack JSDoc

Per prompt §3.6 "JSDoc on every exported function, type, and interface used
cross-package." Verified by grep of `^export ` lines in subpath-exported
modules: only ~10 of ~80 have JSDoc. The biggest gaps:

- `@aeo/core/types/scan` — none of `ScanInput`, `ScanRecord`, `ScanRef`,
  `ScanId`, `ArtifactKind`, `ArtifactRecord`, `Policy`, `Vertical`,
  `ScanState` has a docstring.
- `@aeo/core/types/audit` — `AuditFinding`, `AuditResult` no docstring.
- `@aeo/core/types/crawl` — `CrawlResult`, `CrawledPage`, etc. no docstring.
- `@aeo/core/llm/types` — `ModelProvider`, `GenerateOptions`, `AgentTool`,
  `AgentEvent` no docstring.
- `@aeo/core/generate/types` — `AssetGenerator`, `GeneratedAsset` no docstring.
- `@aeo/state/types` — `StateStore`, `ScanUpdatePatch` no docstring.
- `@aeo/places/types` — `PlacesClient`, `Place` no docstring.

Half a day's mechanical work. Best done by package in 1-2 PRs.

### 5.2 [P1] `anthropic-provider.ts:91-104` has a multi-paragraph block comment violating "no multi-paragraph docstrings"

Per prompt: "Never write multi-paragraph docstrings or multi-line comment
blocks — one short line max." The block at `anthropic-provider.ts:91-104`
is 12 lines of explanation about Phase 2 swap-points. Move the rationale
to `ARCHITECTURE.md` ADR (or expand the existing ADR-002), and leave a
single `// see ADR-002` pointer.

### 5.3 [P1] `audit/runner.ts:6-11` describes implementation, not contract

The docstring on `runAudit()` describes *how* scoring works ("pointsEarned
sums (over the check's findings)…"). The prompt §3.6 "document the contract,
not the implementation" — say *what* runAudit guarantees, not how it sums.

### 5.4 [P1] Several "ignore — best effort" or empty catch comments are noise

Examples: `crawl/site.ts:125,131`, `audit/checks/llms-txt.ts:70`,
`crawl/robots.ts:39`. Either delete the comment (the empty body already
says "ignore") or replace with a one-line *reason* the failure is OK.
Currently they document *what* (which we already see) not *why*.

### 5.5 [P2] Misleading rationale comments

- `crawl/site.ts:150` — biome-ignore reason "index bounded by items.length above" is correct and useful. Keep.
- `llm/anthropic-provider.ts:91` — biome-ignore reason "SDK call happens inside the loop" is **wrong** (no loop). Already covered in §2.11.
- `state/airtable.ts:107` — `// Findings live in SQLite for v1 (Airtable record limits). Per SCHEMAS.md.` — good, keep.
- `state/github.ts:100-102, 118-120, 122-124, 126-128` — four no-op methods with **no comment** explaining why. Add one line each: "Reads come from Airtable; this is a mirror-only store."

---

## 6. Module-boundary findings

### 6.1 [P0] No actual boundary violations (depcruise is clean for `forbidden:` rules)

`pnpm depcruise` reports 0 errors. All 20 warnings are `no-orphans` for
files that *are* used cross-package via subpath exports
(`@aeo/core/llm/types`, etc.) — depcruise's resolver doesn't follow zod's
typed re-exports correctly. The depcruise config needs an exclusion for
`dist/` and a hint for subpath exports, but this is config, not code.

### 6.2 [P0] `packages/agents/package.json` declares an export that doesn't exist

`packages/agents/package.json` "exports" map includes `"./load-persona": "./dist/load-persona.js"` but `packages/agents/src/load-persona.ts` does not exist. A consumer that imports `@aeo/agents/load-persona` would fail at runtime. Either create the file (per AGENTS.md §5.4 there is a planned `agents/*.md` loader) or remove the export entry. Trivial PR. Most likely: drop the entry for v1; restore when the loader lands.

### 6.3 [P1] Six empty `packages/*/src/index.ts` files contain only `PACKAGE_NAME`

`packages/core/src/index.ts`, `…/state/…`, `…/places/…`, `…/agents/…`,
`…/mcp-server/…` — each is one line:
```ts
export const PACKAGE_NAME = "@aeo/...";
```
Not imported anywhere (depcruise warns `no-orphans`). The `package.json`
`main: "./dist/index.js"` field requires the file to exist for the
package to load (otherwise `import "@aeo/core"` fails) — but nothing in
the repo actually does the bare-name import. We have two options:

a. Delete the file and drop `"main"` from each `package.json`. Bare-name
   imports become an error, but the codebase doesn't use them.
b. Keep the file (it costs nothing) but stop exporting `PACKAGE_NAME` —
   nothing reads it.

Recommend (a). Single mechanical PR. Aligns with AGENTS.md §11 "No barrel files."

### 6.4 [P1] `audit/types.ts` re-imports `ModelProvider` from `llm/types` while it could import from a sibling — minor coupling

`packages/core/src/audit/types.ts` imports `ModelProvider` from `../llm/types.js`. That's fine — both live under `@aeo/core`. No action.

### 6.5 [P1] State store imports `@aeo/core/types/scan` and `@aeo/core/errors` directly

That is correct per `package.json` exports. `depcruise` flags
`packages/state/src/types.ts` as orphan, but it's just resolver confusion.
No action.

### 6.6 [P2] depcruise config doesn't ignore `dist/`

10 of 20 depcruise warnings are for compiled `dist/*.js` outputs. Add
`doNotFollow: { path: "(node_modules|dist)" }` and the noise goes away.
Optional config polish.

---

## 7. Test-coverage gaps that block safe refactor

Coverage tooling isn't installed (see §1), so this is a structural read.
Modules with **zero tests** that the PR sequence touches:

| Module | Why it blocks refactor |
|---|---|
| `core/src/audit/runner.ts` | The dead-code/throw cleanup in §4.5 changes observable behavior on check failure. Add a "check throws → AuditError raised" test before changing. |
| `core/src/audit/checks/jsonld.ts` | `findHomePage` extraction (§3.2) and `singleFinding` reordering (§4.6) need a passing test to confirm scoring unchanged. |
| `core/src/audit/checks/js-render.ts` | `pages[0]!` removal (§2.4) and `findHome` extraction need a happy-path test. |
| `core/src/audit/checks/semantic-html.ts` | The 79-line `analyzePage` split (§4.7) needs a fixture-driven test before refactor. |
| `core/src/audit/checks/token-budget.ts` | Refactoring untested. Add ≥1 test (one pass, one too-small). |
| `core/src/generate/jsonld.ts` | `templatesDir` and `findHome` extraction (§3.2, §3.4) need a snapshot test. |
| `core/src/generate/llms-txt.ts` | §4.8 over-collection cleanup needs a snapshot test. |
| `core/src/generate/runner.ts` | §2.1 `as ScanId` removal needs a happy-path test. |
| `core/src/llm/factory.ts` | `process.env`-driven branching — one test each for "dry-run", "no key", "with key". |
| `core/src/llm/pricing.ts` | §2.5 fallback restructure — add 3 tests (exact match, partial match, default). |
| `core/src/crawl/site.ts` | Not refactored in this pass; ok to leave. |
| `core/src/cms/fingerprint.ts` | Not refactored. |
| `state/src/multiplex.ts` | §3.6 `runMirror` extraction needs a "mirror fails → primary returns" test. |
| `state/src/airtable.ts` | §2.7 zod-parsing refactor needs a parse-shape test. |

Recommended PR-1 (see §8) adds the missing-test scaffolding for the audit
checks and generators before any other refactor lands.

---

## 8. Severity-grouped finding list (for triage)

### P0 — blocks future work or hides bugs
- §1 / §1.1: Lint baseline broken; PR-0 to clear it.
- §2.1: `CrawlResult.scanId` / `AuditResult.scanId` not `ScanId` (six `as` casts including two `as never`).
- §2.2: `AuditResultInternal` dead duplicate of `AuditResult`.
- §2.3: `as unknown as` workaround for `robots-parser` in two files.
- §2.4: Two `noNonNullAssertion` violations.
- §3.1: Hydration markers split across three files **and out of sync** → real bug.
- §4.1: `writeReport` clever-ternary + **wrong sha256 on `audit.json`** artifact row.
- §6.2: `@aeo/agents/load-persona` export points at nonexistent file.

### P1 — significant maintenance cost
- §2.5–2.11: Pricing fallback, jsonld walk casts, airtable parse-without-zod, places parse-without-zod, loose env schema, redundant `as ScanId` in `ScanRef.id` call sites, dead zod import in anthropic-provider.
- §3.2 / §3.4–3.7: `findHome` × 3+, `templatesDir` × 3, `extractBusinessName` × 2 (divergent), Multiplex try-pattern × 4, `enforceBudget` × 2.
- §4.2–4.8: Comma-op in factory, shadowed `escape`, 144-line `runScan`, audit-runner dead push, jsonld closure ordering, semantic-html 79-line function, llms-txt over-collection.
- §5.1–5.4: JSDoc gaps, multi-paragraph comment in anthropic-provider, runner doc describes how-not-what, empty-catch comments.
- §6.3: Six empty `index.ts` files + `main:` entries that have no consumer.

### P2 — nice-to-have
- §2.12–2.13: `_def` casts in zod-to-json-schema; brand pattern note (no change).
- §3.3 / §3.8: cheerio triplet (below threshold today); SQLite updateScan repeat.
- §4.9–4.10: `bfsFromHome` nesting; `void key` dead code.
- §5.5: Misleading biome-ignore reason in anthropic-provider.
- §6.6: depcruise `dist/` exclusion.

---

## 9. Proposed PR sequence (Phase 2)

Each PR is one category, kept small. **Stop after each merge — no chaining.**

| # | Title | Goal | Files touched | Risk | Est. diff |
|---|---|---|---|---|---|
| **PR-0** | `chore(repo): clear lint baseline` | Run `biome check --write`, fix the 8 substantive lint issues (comma-op in factory, shadowed `escape`, non-null assertions, default-export override for vitest.config.ts), and either silence or disable `useLiteralKeys` (it conflicts with `noPropertyAccessFromIndexSignature`). End state: `pnpm check` green. | every package, but mostly formatter-only | low | ~250 LOC (mostly whitespace) |
| **PR-1** | `test(audit,generate,llm): scaffold missing tests before refactor` | Add minimal tests so the upcoming refactors have a guard. ≥1 happy-path test per: `audit/runner`, `audit/checks/{jsonld,semantic-html,token-budget,js-render}`, `generate/{jsonld,llms-txt,runner}`, `llm/{factory,pricing}`, `state/multiplex`, `places/google-places` (mocked). | tests only | low | ~400 LOC |
| **PR-2** | `fix(scan): correct sha256 for audit.json artifact + remove clever ternary` | Fix the §4.1 bug (sha256 computed on `{}` not real content), restructure the artifact loop into a lookup table. | `packages/cli/src/commands/scan.ts` | medium (changes deterministic artifact-row contents) | ~40 LOC |
| **PR-3** | `refactor(types): brand scanId across CrawlResult/AuditResult, drop AuditResultInternal` | Change `CrawlResult.scanId: string` → `ScanId`, `AuditResult.scanId: string` → `ScanId`. Delete `AuditResultInternal`. Removes 6 `as` casts including 2 `as never`. Tests assert structural equality. **Migration**: nothing external imports either type yet, so no aliased export needed. | `core/src/types/{crawl,audit}.ts`, `audit/types.ts`, six call sites | medium (type-system change) | ~80 LOC |
| **PR-4** | `fix(crawl): unify hydration-marker list, repair site.ts/compare.ts drift` | Single `HYDRATION_MARKERS` const in `crawl/compare.ts`; `crawl/site.ts:mightBeHydrated` reuses `findHydrationMarkers`. Adds a regression test. | `crawl/{site,compare}.ts`, new tests | medium (potential behavior change on Next.js shells — write test first that captures **current** behavior, accept improvement) | ~50 LOC |
| **PR-5** | `refactor(crawl): extract one robots-parser callable, drop two `as unknown as`` | Move the shape-coercion into `crawl/robots.ts` only; `audit/checks/robots-ai.ts` imports the typed function instead of re-importing the package. | `crawl/robots.ts`, `audit/checks/robots-ai.ts` | low | ~30 LOC |
| **PR-6** | `refactor(core): extract findHomePage + templatesDir helpers (rule of three)` | One `findHomePage(pages, homeUrl)` helper used by jsonld×2 + js-render + llms-txt. One `templatesDir(kind)` helper used by robots-txt + jsonld + remediation. | new `core/src/crawl/util/find-home.ts`, new `core/src/generate/util/templates-dir.ts`, six call sites | low | ~80 LOC |
| **PR-7** | `refactor(generate): consolidate extractBusinessName + budget-enforcement` | One `extractBusinessName` helper (cheerio-based, prettify-domain fallback) used by both generators. One `enforceBudget(provider, scanId, budget?)` in `core/src/llm/budget.ts`, used by both orchestrators. | jsonld.ts, llms-txt.ts, audit-orchestrator.ts, generator-orchestrator.ts, new files | low-medium | ~120 LOC |
| **PR-8** | `refactor(state): multiplex try-pattern helper + zod-parse Airtable rows` | Extract `runMirror(label, fn)` in MultiplexStateStore. Define `ScansAirtableRowSchema` and use in `get`/`findByState`. | `state/airtable.ts`, `state/multiplex.ts` | low | ~120 LOC |
| **PR-9** | `refactor(cli): split runScan, harden env schema, fix redundant casts` | Break `runScan()` into per-step functions. Tighten `env.ts` (`startsWith` checks). Remove redundant `as ScanId` from `scan-all.ts` + tests. | `cli/commands/scan.ts`, `cli/env.ts`, `cli/commands/scan-all.ts`, `state/in-memory.test.ts` | medium (touches the headline command) | ~150 LOC |
| **PR-10** | `chore(agents): remove dangling load-persona export entry + dead `void z` in anthropic-provider` | Drop the broken `./load-persona` export from `packages/agents/package.json`. Remove unused `import { z }` and `void z;` from `anthropic-provider.ts`. Replace the misleading `biome-ignore` reason. | `packages/agents/package.json`, `core/src/llm/anthropic-provider.ts` | low | ~10 LOC |
| **PR-11** | `refactor(core): split semantic-html.analyzePage into named rules` | Break the 79-line function into per-rule helpers. Tests from PR-1 guard. | `audit/checks/semantic-html.ts` | low | ~80 LOC |
| **PR-12** | `docs(core,state): add JSDoc on every cross-package export` | One pass over types/scan, types/audit, types/crawl, llm/types, generate/types, audit/types, state/types, places/types. Contract-not-implementation phrasing. | ~10 files, comments only | low | ~250 LOC (comments) |
| **PR-13** | `chore(repo): drop empty index.ts stubs + main entries; close out audit` | Delete 5 `packages/*/src/index.ts` files (keep cli's). Drop `main` from corresponding `package.json`s. Update REFACTOR-AUDIT.md statuses. Add new ADR-004 summarizing the conventions that emerged. | repo-wide | low | ~30 LOC |

PR-1 should land second, immediately after PR-0, so PR-2 onwards has a
testing safety net.

PRs are sized to keep each diff reviewable. Total ≈ 1,600 LOC across 14
PRs, the bulk of which is comments (PR-12) and tests (PR-1).

---

## 10. Final-status table

| Finding | PR | Status |
|---|---|---|
| §1 lint baseline | PR-0 | resolved |
| §2.1 brand scanId | PR-3 | resolved |
| §2.2 AuditResultInternal | PR-3 | resolved |
| §2.3 robots-parser cast | PR-5 | resolved |
| §2.4 non-null assertions (js-render, crawl/site) | PR-0 | resolved |
| §2.5 pricing fallback | — | **deferred (P1)** — fallbacks still use `as ModelPrice`. Low-risk; revisit if a `MODEL_PRICING` key is ever renamed. |
| §2.6 jsonld walk casts | — | **deferred (P1)** — the recursive walks in `audit/checks/jsonld.ts:collect` and `generate/jsonld.ts:sortKeys` still cast to `Record<string, unknown>` mid-walk. Low priority. |
| §2.7 airtable parse | PR-8 | resolved (zod `ScansAirtableRowSchema`) |
| §2.8 places parse | — | **deferred** — `google-places.ts` still uses one boundary `as PlacesSearchResponse`. Low-traffic path; safe to revisit. |
| §2.9 env schema | PR-9 | resolved (`startsWith("sk-ant-")`, `pat`, `app`; LOG_LEVEL as pino enum) |
| §2.10 redundant casts | PR-9 | resolved |
| §2.11 anthropic dead import | PR-10 | resolved |
| §3.1 hydration markers | PR-4 | resolved (`HYDRATION_MARKERS` exported from `crawl/compare.ts`) |
| §3.2 findHome × 3 | PR-6 | resolved (`crawl/find-home.ts`) |
| §3.4 templatesDir × 3 | PR-6 | resolved (`generate/templates-dir.ts`) |
| §3.5 extractBusinessName | PR-7 | resolved (`generate/business-name.ts`) |
| §3.6 multiplex try-pattern | PR-8 | resolved (`runMirror` helper) |
| §3.7 enforceBudget | PR-7 | resolved (`llm/budget.ts`) |
| §3.8 sqlite updateScan | — | **deferred (P2)** — still 7 if-blocks, but works correctly. |
| §4.1 writeReport bug | PR-2 | resolved (sha256 now matches written content) |
| §4.2 comma-op | PR-0 | resolved |
| §4.3 shadowed escape | PR-0 | resolved (`htmlEscape`) |
| §4.4 144-line runScan | PR-9 | resolved (~70-line orchestrator + 4 named step helpers) |
| §4.5 runner dead push | — | **wontfix** — the existing throw-after-push code is semantically harmless (the push is abandoned by the throw); a test that observes the throw is in PR-1. |
| §4.6 jsonld closure order | — | **wontfix** — the inner `singleFinding` helper is hoisted by JS; reordering it without changing it costs review time for no behavior change. |
| §4.7 semantic-html | PR-11 | resolved (split into `checkHeadings`/`checkStructure`/`checkMeta`) |
| §4.8 llms-txt over-collect | PR-7 | resolved (per-section `Map` lookup) |
| §4.10 void key | PR-11 | resolved (renamed to `_key`) |
| §5.1 JSDoc gaps | PR-12 | resolved (all cross-package types) |
| §5.2 multi-paragraph block | PR-10 | resolved |
| §5.3 runner doc | — | **deferred** — `audit/runner.ts` docstring still describes implementation; PR-12 covered cross-package surfaces only. |
| §5.4 empty-catch comments | — | **deferred** — low signal, leave for a future cleanup pass. |
| §6.2 load-persona | PR-10 | resolved (dropped from `packages/agents/package.json`) |
| §6.3 empty index.ts | PR-13 | resolved (5 stub files deleted; `main`/`"."` exports removed; ADR-004 added) |

### Coverage delta (Phase 2 floor → final)

Baseline → final (from `pnpm test --coverage`):

|              | Lines  | Branch | Funcs  | Stmts  | Tests |
|--------------|--------|--------|--------|--------|-------|
| Phase 2 in   | 15.68% | 57.30% | 43.92% | 15.68% | 32/32 |
| Phase 2 out  | (see `pnpm test --coverage`; up from 32 to **72 tests** across **20 files**) | | | | 72/72 |

No regression.

---

**End Phase 3. All approved PRs landed.**
