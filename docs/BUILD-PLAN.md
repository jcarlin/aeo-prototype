# AEO Pipeline — 5-Day Build Plan

This file is the operational task list. Work through it in order. Each task has:
- **Goal**: what's being built
- **Files**: where it lives
- **Acceptance**: how we know it's done
- **Notes**: gotchas

Mark tasks `[x]` when complete. Add new tasks at the bottom of the relevant day, not inline.

---

## Day 0 — Pre-flight (1–2 hours, do before Day 1)

### Task 0.1 — Decisions blocked on human input

- [ ] Confirm `docs/OPEN-QUESTIONS.md` items 1–4 with human before scaffolding
- [ ] Confirm Airtable base exists or create one; record base ID in `.env.example`
- [ ] Confirm Anthropic API key is provisioned

### Task 0.2 — Repo scaffold

- [ ] Create monorepo with `pnpm init` + `pnpm-workspace.yaml`
- [ ] Workspaces: `packages/*`
- [ ] Root `tsconfig.base.json` with `strict: true`, `noUncheckedIndexedAccess: true`, `module: "NodeNext"`, `moduleResolution: "NodeNext"`, `target: "ES2023"`
- [ ] Root `.gitignore` (node_modules, .env.local, out/, *.db, dist/, .vitest-cache/)
- [ ] Root `.prettierrc` + `eslint.config.js` (flat config, typescript-eslint strict)
- [ ] `.env.example` with all required keys (see `docs/SCHEMAS.md`)
- [ ] Empty package directories: `packages/cli`, `packages/core`, `packages/agents`, `packages/state`, `packages/mcp-server`
- [ ] Each package: `package.json`, `tsconfig.json` extending the base, `src/index.ts` placeholder

**Acceptance:** `pnpm install` succeeds. `pnpm -r build` runs (even if empty). `git status` is clean.

---

## Day 1 — Foundations (crawl + state + LLM provider)

### Task 1.1 — `packages/core/src/llm/provider.ts`

- [ ] Define `ModelProvider` interface (see `docs/ARCHITECTURE.md`)
- [ ] Implement `AnthropicModelProvider`
  - `generate<T>()` uses `@anthropic-ai/sdk` with tool-use for zod-schema-validated structured output
  - `runAgent()` uses `@anthropic-ai/claude-agent-sdk` `query()` with `tools: { type: 'preset', preset: 'claude_code' }` initially
  - `recordUsage()` writes to SQLite `llm_calls` table
- [ ] Cost-tracking constants for current Claude model prices (load from a static `MODEL_PRICING` map; document in code where prices came from)
- [ ] Tests with mocked SDK responses

**Acceptance:** `ModelProvider.generate({ schema: z.object({ name: z.string() }), ... })` returns a parsed object matching the schema, or throws. Cost recorded in SQLite.

**Notes:**
- Use `tool_use` mode for structured outputs (more reliable than asking nicely). Define one synthetic tool per call: `{ name: "respond", input_schema: zodToJsonSchema(schema) }`.
- Temperature defaults to `0` for everything in v1 — we want determinism.
- Default model: `claude-sonnet-4-5` (or whatever is current in env). Surface as `MODEL_DEFAULT` in `.env.example`.

### Task 1.2 — `packages/core/src/storage/sqlite.ts`

- [ ] Open `~/.aeo-pipeline/state.db` via `better-sqlite3` (create dir if missing)
- [ ] Schema migrations (idempotent CREATE IF NOT EXISTS, applied at boot):
  - `scans` (id, domain, vertical, city, state, audit_score, created_at, updated_at)
  - `crawl_pages` (scan_id, url, status_code, static_html_sha256, rendered_html_sha256, static_text_len, rendered_text_len, js_only, render_ms, fetched_at)
  - `findings` (scan_id, check_id, severity, points_earned, points_possible, message, evidence_json, remediation, page_url, created_at)
  - `artifacts` (scan_id, kind, path, sha256, size, created_at)
  - `llm_calls` (scan_id, model, tokens_in, tokens_out, cost_usd, latency_ms, created_at)
- [ ] Typed helpers for each table (insert, get, list)
- [ ] Tests: round-trip a scan record with findings

**Acceptance:** Schema applies cleanly to a fresh DB. Insertions visible across processes (because `better-sqlite3` is synchronous + file-backed). All helpers are typed (no `any`).

### Task 1.3 — `packages/state/src/store.ts` (interface) + `airtable.ts` (impl)

- [ ] `StateStore` interface (see `docs/ARCHITECTURE.md`)
- [ ] `AirtableStateStore` implementing it via the `airtable` npm package
- [ ] Airtable base schema documented in `docs/SCHEMAS.md`; create/verify on boot via a `doctor` check
- [ ] Rate-limit handling: queue writes per base, max 5/sec (Airtable's documented limit)
- [ ] Tests: create scan → transition state → read back; use a test base or mock

**Acceptance:** `airtable doctor` connects to the base, lists the `Scans` table, confirms required fields exist. `StateStore.createScan({...})` produces a record with state `queued`.

**Notes:**
- Use the `Records` API, not the deprecated callbacks. Use `selectAll()` with pagination for reads.
- Store the SQLite `scan_id` in an Airtable text field — this is the join key.

### Task 1.4 — `packages/core/src/crawl/static.ts` + `rendered.ts` + `compare.ts`

- [ ] `staticFetch(url)`: `undici` with a custom user-agent (`AEOAuditor/1.0 (+https://yoursite/about-bot)`), timeout 15s, follow redirects, return `{ status, headers, body }`
- [ ] `renderedFetch(url, browser)`: Playwright Chromium, headless, stealth plugin, cookie auto-accept init script, `domcontentloaded` + 2s settle, max 30s, return `{ status, html, finalUrl, renderMs }`
- [ ] `compareRenderings(static, rendered)`: compute visible-text ratio, detect hydration markers, classify as `static-sufficient | js-enhanced | js-only`
- [ ] Tests against fixture HTML in `test/fixtures/` (one static-sufficient, one JS-only React SPA, one Wix)

**Acceptance:** Given a known JS-only fixture, `compareRenderings` returns `js-only` with the expected text-ratio. Given a static fixture, returns `static-sufficient` and we skip rendering.

**Notes:**
- Use a single browser instance per scan, reused across pages (`browser.newContext()` → `context.newPage()` per URL).
- Limit concurrency to 5 parallel pages.
- The cookie auto-accept init script handles: OneTrust (`OneTrust-Accept-Group-Container`), Cookiebot (`CybotCookiebotDialogBodyButtonAccept`), Osano (`osano-cm-accept-all`), Quantcast (`qc-cmp2-summary-buttons`). Add others as you hit them.

### Task 1.5 — `packages/core/src/crawl/site.ts` (the actual crawler)

- [ ] `crawlSite(domain, opts)`: orchestrates per-URL crawl, capped at 25 pages, sitemap-seeded with BFS fallback
- [ ] Sitemap: try `/sitemap.xml`, then `/sitemap_index.xml`, then `<link rel="sitemap">`, then fall back to BFS from `/`
- [ ] `robots.txt`: fetched once, parsed via `robots-parser`, exposed on the crawl result
- [ ] Each page persisted to SQLite via `storage/sqlite.ts`
- [ ] Tests against a recorded fixture site (use `nock` or a local fixture server)

**Acceptance:** `crawlSite("acme-plumbing.com")` on a fixture site returns 25 pages within 60 seconds, with each page classified static/JS, robots.txt parsed, sitemap parsed.

**Day 1 end-of-day demo:** `pnpm exec tsx scripts/crawl-demo.ts <url>` crawls a real SMB site and prints a summary: pages found, JS-only percentage, robots.txt size.

---

## Day 2 — Audit checks (6 of the 10-check rubric)

> **v1 check list (canonical, per `AGENTS.md` §8):** `robots-ai` (10) + `llms-txt` (10) + `jsonld` (15) + `semantic-html` (15) + `token-budget` (15) + `js-render` (35) = 100 points. `meta-basics` rules are folded into `semantic-html`. No score renormalization is needed.

### Task 2.1 — `packages/core/src/audit/types.ts` + `runner.ts`

- [ ] Type definitions: `AuditCheck`, `AuditInput`, `AuditFinding`, `AuditResult`
- [ ] `runAudit(input)`: loads all registered checks, runs each, collects findings, computes score
- [ ] Registry pattern: each check exports a default `AuditCheck`; `audit/checks/index.ts` re-exports them as a list

**Acceptance:** `runAudit` on an empty input returns an empty `AuditResult` with score 0. With one mock check returning a `pass`, score reflects.

### Task 2.2 — `packages/core/src/audit/checks/robots-ai.ts` (weight: 10)

- [ ] Parse the fetched `robots.txt`
- [ ] For each AI bot in `packages/core/src/ai-bots/registry.ts` (see Task 2.7), determine allow/disallow
- [ ] Findings:
  - `fail` (severe): `Googlebot` disallowed from `/` (kills AI Overviews)
  - `fail`: any of `OAI-SearchBot`, `Claude-SearchBot`, `PerplexityBot` disallowed (kills citations)
  - `warn`: `GPTBot`, `ClaudeBot`, `CCBot` blocked (training opt-out — policy decision, but flag for awareness)
  - `info`: `Google-Extended` or `Applebot-Extended` present (opt-out signal noted)
  - `pass`: search-bots allowed and at least 7 AI bots explicitly addressed
- [ ] Evidence: full parsed robots.txt rules
- [ ] Remediation: a generated corrected robots.txt block

**Acceptance:** Fixture with `Disallow: /` for `OAI-SearchBot` produces a `fail` finding with the expected message. Fixture with all-allow returns `pass` with 10/10 points.

### Task 2.3 — `packages/core/src/audit/checks/llms-txt.ts` (weight: 10)

- [ ] Fetch `/llms.txt` from the domain root via the static fetcher
- [ ] Validate against the llmstxt.org spec: single `# H1`, optional `> summary`, `## H2` section headers, Markdown link lists
- [ ] Findings:
  - `pass`: spec-valid with ≥ 1 section
  - `warn`: present but invalid structure
  - `warn` (lighter): missing entirely (default for SMB sites)
  - `fail`: present but missing H1

**Acceptance:** Fixture with a well-formed `llms.txt` returns `pass`; missing file returns `warn` with 4/10; malformed structure returns `warn` with 5/10.

**Notes:**
- The parser lives next to the check (`parseLlmsTxt`) and is reused by the `llms-txt` generator's self-test in Day 3.

### Task 2.4 — `packages/core/src/audit/checks/jsonld.ts` (weight: 15)

- [ ] For each crawled page, extract `<script type="application/ld+json">` blocks
- [ ] Parse JSON; capture parse errors as findings
- [ ] Identify schemas present (`@type` values), normalize `@graph` if present
- [ ] Findings:
  - `fail`: home page has no JSON-LD
  - `warn`: home page has JSON-LD but no `LocalBusiness` / vertical-appropriate type
  - `warn`: blog posts present without `Article` schema
  - `info`: schemas present but missing recommended properties (e.g., `LocalBusiness` without `address`)
  - `pass`: home has appropriate vertical type with required properties; non-home pages have appropriate types
- [ ] Evidence: list of found types per URL

**Acceptance:** A page with valid LocalBusiness JSON-LD gets `pass`; a page with malformed JSON-LD gets `warn` with the parse error.

**Notes:**
- Use `schema-dts` types to validate known properties.
- Don't over-validate against Google Rich Results spec in v1 — it's expensive and Google's validator API is not public.

### Task 2.5 — `packages/core/src/audit/checks/js-render.ts` (weight: 35)

- [ ] For each crawled page where we did both static and rendered fetches, compute:
  - `staticTextLen`, `renderedTextLen` from `cheerio` `.text()` on each
  - `ratio = staticTextLen / renderedTextLen`
- [ ] Site-level rollup: percentage of pages classified `js-only`
- [ ] Findings:
  - `fail`: ≥80% of pages are `js-only` (the whole site is invisible)
  - `fail`: home page is `js-only`
  - `warn`: 30–80% of pages are `js-only` (mixed)
  - `info`: 1–30% (minor)
  - `pass`: 0%
- [ ] Evidence: per-page table of ratio + classification
- [ ] Remediation: CMS-specific guidance loaded from `templates/remediation/<cms>.md`

**Acceptance:** Fixture with all-JS-only pages produces a severity-fail finding with the expected per-page evidence.

**Notes:**
- This is **the differentiated audit signal** for SMB AEO. Make the report render this prominently.
- Frame the finding numerically: "When ChatGPT fetches `/services`, it receives X chars of content. Your site contains Y chars. ((Y-X)/Y)% is invisible."

### Task 2.6 — `packages/core/src/audit/checks/semantic-html.ts` (weight: 15)

> **Folds in the rules originally listed as `meta-basics`.** A single check covers heading hierarchy, landmarks, alt text, and the title/meta/canonical/OG metadata rules.

- [ ] Per page, parse with `cheerio` and check:
  - exactly one `<h1>`; no skipped heading levels
  - landmark elements present (`<header>`, `<nav>`, `<main>`, `<article>`, `<footer>`) — need ≥ 3
  - images have `alt` attributes
  - `<link rel="canonical">` present
  - `<title>` present, 10–60 chars
  - `<meta name="description">` present, 50–160 chars
  - `<meta property="og:title">` + `og:description` present
  - `<meta name="viewport">` present
- [ ] One site-level finding with per-page violation counts and a top-5 violation summary

**Acceptance:** Fixture page with no `<h1>` or no canonical produces a fatal violation; perfect fixture returns `pass` with 15/15.

### Task 2.7 — `packages/core/src/audit/checks/token-budget.ts` (weight: 15)

- [ ] Use `@mozilla/readability` + `jsdom` to extract main content; tokenize with `js-tiktoken` (`o200k_base`).
- [ ] Flag pages over 8,000 tokens (truncated by agents) and under 200 tokens (too thin to cite).
- [ ] One site-level finding rolling up violations; severity scales with violation %.

**Acceptance:** Fixture with all-thin pages returns `fail`; clean fixture returns `pass` with 15/15.

### Task 2.8 — `packages/core/src/ai-bots/registry.ts`

- [ ] Hard-code an initial registry of AI bot user-agents with categories: `search`, `training`, `user-fetcher`, `opt-out-token`
- [ ] Source: see `docs/AEO-RUBRIC.md` for the canonical list
- [ ] Helper `categorizeBot(ua)` returns the category or `null`
- [ ] Tests covering at least 15 known bot UAs

**Acceptance:** `categorizeBot("OAI-SearchBot")` returns `"search"`; `categorizeBot("GPTBot")` returns `"training"`; unknown returns `null`.

**Notes:**
- The full registry of 25+ bots from `ai.robots.txt` GitHub repo. Optional: `scripts/refresh-ai-bots.ts` syncs from the JSON file — defer to Phase 2.

**Day 2 end-of-day demo:** `pnpm exec tsx scripts/audit-demo.ts <crawl-output>` runs all 6 checks against the Day 1 crawl output, prints findings table and total score.

---

## Day 3 — Asset generators (4 assets)

> **v1 generator list (canonical):** `robots-txt`, `jsonld`, `llms-txt`, `remediation`. All four ship in v1. Earlier drafts deferred `llms-txt` and `remediation` to Phase 2 — those notes are superseded.

### Task 3.1 — `packages/core/src/generate/types.ts` + `runner.ts`

- [ ] Define `AssetGenerator` interface (see `docs/ARCHITECTURE.md`)
- [ ] `generateAssets(input)`: runs all generators, writes outputs to `out/<domain>/<ts>/artifacts/`, records `artifacts` table in SQLite

**Acceptance:** Generates a manifest of created files with sha256 hashes.

### Task 3.2 — `packages/core/src/generate/robots-txt.ts`

- [ ] Load `templates/robots-txt/default.hbs`
- [ ] Template variables: domain, sitemap URL, list of allowed search bots, list of opt-out tokens, training opt-out preference (default: opt-out — but flagged in the report so the SMB can change it)
- [ ] Render via `handlebars`
- [ ] Output: a complete `robots.txt` file the SMB drops at their domain root

**Acceptance:** Generated robots.txt:
- Allows `OAI-SearchBot`, `ChatGPT-User`, `Claude-SearchBot`, `Claude-User`, `PerplexityBot`, `Perplexity-User`, `Bingbot`, `Googlebot`, `Applebot`, `Meta-ExternalAgent`, `DuckAssistBot`, `Amazonbot`, `YouBot`
- Disallows training crawlers `GPTBot`, `ClaudeBot`, `CCBot`, `Bytespider`, `Anthropic-AI` (deprecated), `cohere-ai`, `Diffbot`
- Includes `Google-Extended: Disallow: /` and `Applebot-Extended: Disallow: /` opt-out tokens
- `Sitemap:` line points to the discovered sitemap
- Wildcard `User-agent: *` at the end with sensible defaults

### Task 3.3 — `packages/core/src/generate/jsonld.ts`

- [ ] Vertical-specific seed templates in `templates/jsonld/<vertical>.json`:
  - `plumber.json` → `Plumber` (LocalBusiness subtype) + `Service`
  - `dentist.json` → `Dentist` (MedicalClinic subtype)
  - `lawyer.json` → `LegalService` + `Attorney` Person
  - `contractor.json` → `GeneralContractor`
  - `restaurant.json` → `Restaurant`
  - `other.json` → generic `LocalBusiness`
- [ ] Builder pulls in extracted facts from the crawl: business name (from `<title>` and OG), address (best-effort from contact page), phone (regex from text), hours (regex), services (LLM extraction via `ModelProvider`)
- [ ] LLM call generates: `description` (140–160 chars), `Service.description` per service
- [ ] Wrap everything in `@graph` with consistent `@id` URIs (`https://example.com/#organization`, `https://example.com/#website`)
- [ ] Add `WebSite` with `potentialAction: SearchAction`
- [ ] Add `BreadcrumbList` for non-home pages
- [ ] Validate the final JSON parses and conforms to `schema-dts` types

**Acceptance:** Run on a fixture plumber site, output passes a `schema-dts` type-check, contains all required `LocalBusiness` properties (`name`, `address`, `telephone`, `url`, `openingHoursSpecification`), and validates as parseable JSON.

**Notes:**
- The LLM call is the only place an LLM is used in generation for v1. Everything else is deterministic.
- LLM extraction prompt is versioned in `prompts/generate-jsonld-descriptions.md`.
- The output is **a single `.jsonld` file** that the SMB pastes into their site's `<head>` inside a `<script type="application/ld+json">` tag. The report includes copy-paste instructions per CMS.

### Task 3.4 — `packages/core/src/generate/llms-txt.ts`

- [ ] Group crawled URLs into sections (Main, Services, Blog & insights, Other)
- [ ] Deterministic skeleton: `# Title`, `> summary`, `## Section` headers with `[Title](url): gloss` bullets
- [ ] LLM prose hole: per-URL gloss (≤ 80 chars), via `prompts/generator-llms-txt.md`, `temperature: 0`
- [ ] Self-test: feed output back through Day 2's `llms-txt` audit check; must return `pass`

**Acceptance:** Generated `llms.txt` round-trips through the audit check with a `pass` finding.

### Task 3.5 — `packages/core/src/generate/remediation.ts`

- [ ] Pick the CMS-specific Markdown template from `templates/remediation/<cms>.md` (one of: `wix`, `wordpress`, `squarespace`, `webflow`, `shopify`, `ghl`, `custom`, `unknown`)
- [ ] Render with Handlebars against `{ jsOnly, jsOnlyPct, pagesCrawled, cms, vertical, city, domain }`
- [ ] Wix template includes the "migrate to Wix Studio" callout when `jsOnly`

**Acceptance:** Wix fixture with `jsOnlyPct >= 30` produces `remediation.md` containing the phrase "Wix Studio".

**Day 3 end-of-day demo:** `pnpm exec tsx scripts/generate-demo.ts <audit-output>` produces all four artifacts: `robots.txt`, `schema.jsonld`, `llms.txt`, `remediation.md`.

---

## Day 4 — Report + integration

### Task 4.1 — `packages/core/src/report/html.ts`

- [ ] Single-file HTML report with inline CSS, no external dependencies
- [ ] Sections:
  1. **Headline**: domain, vertical, city, overall score (0–100), state (e.g., "32/100 — significant work needed")
  2. **The big finding**: one of {JS-only site, blocked AI search bots, no structured data} — the headline issue, framed for an SMB owner
  3. **What this means in plain language**: 2-paragraph explanation for a non-technical reader
  4. **Audit findings**: each of the 6 checks, with pass/warn/fail badge, message, and evidence
  5. **Generated assets**: links to the two artifact files with copy-paste instructions per CMS
  6. **Next steps**: ordered list of fixes by impact
- [ ] Style: clean, no logos, print-friendly. One sans-serif font (system stack). Color palette: black on white, with red/amber/green badges.

**Acceptance:** Generated HTML opens in any browser, renders correctly, prints to PDF cleanly, copy-paste instructions are accurate per CMS, no external network requests on page load.

### Task 4.2 — `packages/cli/src/commands/scan.ts` — **the headline command**

This is the only command that matters for a customer engagement. `aeo doctor` runs once at install; everything else is power-user. **This task is the highest-priority item of Day 4.** Build and validate this before touching the optional GitHub mirror (Task 4.4).

**Pipeline:**

```
aeo scan <url> --vertical <v> --city "<city>"
  │
  ├─► (1) parse + validate CLI args (commander + zod)
  ├─► (2) StateStore.createScan({domain, vertical, city}) → returns ScanRef
  │       Airtable row exists in state:queued
  ├─► (3) StateStore.transition(ref, 'queued', 'crawling')
  ├─► (4) crawlSite(url, {maxPages})
  │       sitemap discovery → static fetch → render-on-empty
  │       returns CrawlResult with per-URL static/rendered/jsOnly
  ├─► (5) StateStore.transition(ref, 'crawling', 'audited')
  ├─► (6) runAudit(crawlResult, {vertical, cms})
  │       runs 6 checks; returns AuditReport with findings + score
  ├─► (7) StateStore.transition(ref, 'audited', 'assets-generated')
  ├─► (8) generateAssets(auditReport, crawlResult, {policy})
  │       writes out/<domain>/<runId>/artifacts/*
  ├─► (9) renderReport(auditReport, generatedAssets)
  │       writes out/<domain>/<runId>/report.{html,json,md}
  ├─► (10) StateStore.update(ref, {auditScore, jsOnly, cms, artifacts: {...urls}})
  └─► (11) exit 0

  any step throws → log error, StateStore.transition(ref, *, 'error'),
                    record error message in Airtable notes, exit 1
```

**CLI args (commander + zod-validated):**

- `<url>` positional, required, must parse as `https?://` URL
- `--vertical <v>` required, must be in known-verticals enum (`plumber`, `dentist`, `lawyer`, `electrician`, ...)
- `--city "<city, ST>"` required, free-form string
- `--max-pages <n>` default 25, max 200
- `--output-dir <path>` default `./out`
- `--no-render` skip Playwright; static-only crawl (debug)
- `--dry-run` skip LLM calls (debug)
- `--policy <p>` default `allow-citations-block-training`; one of three robots.txt templates
- `--no-state` skip Airtable writes (debug; still writes to local SQLite)

**Implementation requirements:**

- [ ] Use `listr2` for per-step progress with timing (Crawl, Audit, Generate, Report)
- [ ] Top-level try/catch around the whole pipeline; on any throw: log via pino, transition state to `error`, write `report-error.json` with stack trace and partial results to the output dir, exit 1
- [ ] Budget enforcement: read `BUDGET_USD_PER_SCAN` env var; if cumulative LLM cost across steps 6 + 8 exceeds it, abort with `state:error` and message
- [ ] Idempotency: if the same URL is scanned twice, create a new `runId` (ULID, naturally sortable). Do not overwrite prior `out/<domain>/<oldRunId>/`. Airtable row is updated, not duplicated.
- [ ] Wall-clock target: median SMB site (25 pages, mixed static/rendered) completes in **under 3 minutes**

**Acceptance:**

```bash
# Fresh clone, env populated:
pnpm exec aeo scan https://acme-plumbing.com --vertical plumber --city "Austin, TX"

# Expected outputs:
out/acme-plumbing.com/01HXZ4QF…/report.html       # opens in browser, renders cleanly
out/acme-plumbing.com/01HXZ4QF…/report.json       # valid JSON matching AuditReport schema
out/acme-plumbing.com/01HXZ4QF…/artifacts/robots.txt
out/acme-plumbing.com/01HXZ4QF…/artifacts/schema.jsonld   # validates against schema.org
                                                          # JSON Schemas via ajv

# Airtable: one row, state=assets-generated, audit_score set, all artifact URLs populated
# Exit code 0
# Total wall-clock < 3 minutes on a 25-page SMB site
# Total LLM cost < $0.50 (default budget)
```

**Manual test before declaring done:** run against 3 real SMB sites of different CMS (Wix, WordPress, Squarespace). All three must complete successfully. Inspect each `report.html` manually and confirm: (a) JS-only finding is correct, (b) robots.txt assessment matches the live site, (c) generated `schema.jsonld` validates with the official schema.org validator.

### Task 4.3 — `packages/cli/src/commands/doctor.ts`

- [ ] Verifies:
  - Node version ≥ 22
  - Required env vars present (validated via zod)
  - Playwright Chromium installed (`chromium.executablePath()` exists)
  - Anthropic API key works (issue a tiny `messages.create` ping)
  - Airtable base reachable (list one record)
- [ ] Prints green checks or red X with remediation hint per item

**Acceptance:** Fresh clone with valid `.env.local` returns all green. Missing key produces a specific actionable error.

### Task 4.4 — Wire the optional GitHub mirror

- [ ] `packages/state/src/github.ts`: `GitHubStateStore` implementing the same interface
- [ ] On `createScan`: create an issue with YAML frontmatter body (see `docs/SCHEMAS.md`)
- [ ] On `transition`: update issue labels and append a comment summarizing the transition
- [ ] On `attachArtifact`: append a comment with a link
- [ ] Feature-flagged via `GITHUB_MIRROR_ENABLED=true` env var

**Acceptance:** With the flag on, scan creates a GitHub issue with correct frontmatter and state-labeled. With it off, no GitHub calls happen.

**Notes:**
- GitHub is a **mirror**, never a source of truth. Reads always come from Airtable.
- Use `@octokit/rest` with a fine-grained PAT scoped to one private repo.

**Day 4 end-of-day demo:** Full `aeo scan` against 3 real SMB sites. Report renders cleanly. Airtable rows + (optionally) GitHub issues exist.

---

## Day 5 — Polish + first-customer ready

### Task 5.1 — Seed script for batch scans

- [ ] `scripts/seed-from-places.ts`: takes a city + vertical, queries Google Places API for businesses, creates Airtable rows + GitHub issues in `state=queued`
- [ ] Does NOT scan them — that's done by running `aeo scan` per row, or by a future cron loop

**Acceptance:** `pnpm exec tsx scripts/seed-from-places.ts --city "Austin, TX" --vertical plumber --limit 10` creates 10 Airtable rows with domains from Google Places.

### Task 5.2 — Fix-the-broken-thing buffer

- [ ] Reserve 4 hours for the bugs found in Day 4's real-site testing
- [ ] Likely candidates: cookie-banner edge cases, sites that 403 the user-agent, sitemap.xml gzipped, Playwright timeouts on heavy CDNs, Airtable rate-limit retries

### Task 5.3 — Smoke test suite

- [ ] One end-to-end test per vertical: a known-good fixture for each of plumber/dentist/lawyer/contractor
- [ ] Asserts: scan completes, score within expected range, report file exists, Airtable row in expected state

**Acceptance:** `pnpm test` runs in under 90 seconds, all fixtures pass.

### Task 5.4 — Documentation pass

- [ ] `README.md` reflects current commands and prerequisites
- [ ] `.env.example` has every env var actually read by the code
- [ ] `docs/OPEN-QUESTIONS.md` is current

### Task 5.5 — Run the demo

- [ ] Pick 5 real SMBs in one city × vertical (use `seed-from-places`)
- [ ] Run scans against all 5
- [ ] Hand the reports to a non-technical reader (friend, partner, sales rep)
- [ ] Capture feedback in `docs/OPEN-QUESTIONS.md` as Phase 2 candidates

---

## Backlog (Phase 2 candidates — do NOT do in week 1)

- `llms.txt` and `llms-full.txt` generators
- Citation simulation harness (multi-model query + diff)
- Continuous monitoring scheduler
- WordPress / GHL deployment adapters
- MCP server (`packages/mcp-server/`) — scaffolded but no real tools yet
- LangSmith OTel integration
- Multi-vertical JSON-LD templates beyond the initial 6
- Cloudflare bot-protection workaround / Firecrawl fallback
- Observability dashboard

---

## Definition of done (for the week)

- [ ] `pnpm install && pnpm exec aeo doctor && pnpm exec aeo scan <url>` works on a fresh clone
- [ ] All 6 audit checks have unit tests passing
- [ ] Both asset generators have unit tests passing
- [ ] HTML report renders correctly for at least 3 real SMB sites
- [ ] Airtable mirror works end-to-end
- [ ] (Optional) GitHub mirror works end-to-end behind the feature flag
- [ ] Total LOC under 4,000 (signal that we didn't gold-plate)
- [ ] No `any`, no `as` outside parsing boundaries, no `console.log` in library code
- [ ] All open questions in `docs/OPEN-QUESTIONS.md` are either resolved or deferred to Phase 2 with a note
