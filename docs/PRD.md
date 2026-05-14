# AEO Pipeline — Product Requirements (v1)

## Problem

Small-and-medium businesses (SMBs) — plumbers, dentists, lawyers, contractors, chiropractors, restaurants — are increasingly **invisible** in AI-mediated search. When a consumer asks ChatGPT, Claude, Perplexity, Google AI Overviews, or Bing Copilot for "best plumber in Austin," the AI surfaces a handful of competitors, usually omitting the SMB entirely. The SMB doesn't know it's happening. They don't see it in their analytics. They have no playbook to fix it.

The technical causes are knowable and fixable:

- AI crawlers (`GPTBot`, `ClaudeBot`, `PerplexityBot`, `OAI-SearchBot`, `Google-Extended`, etc.) are silently blocked by stock `robots.txt` files or by CDN-level "block AI scrapers" toggles
- Sites are JS-rendered single-page apps; AI agents see an empty shell because they do single-fetch HTTP without executing JavaScript
- No structured data (JSON-LD: `LocalBusiness`, `Service`, `FAQPage`) — AI cannot extract entity facts
- No `llms.txt` index, no agent-readable summary at the domain root
- Bloated pages exceed the context window of common agent queries
- Heading hierarchy is broken; semantic landmarks missing

These are technical, quantifiable, and remediable. The market is fragmented between expensive **output-side citation trackers** (Profound, AthenaHQ, Otterly — $300–$2,000+/mo) and free **input-side technical auditors** (CrawlProof, AIO Checker, agentic-seo CLI). **No one is doing audit + generation + deployment at the SMB price point ($49–$99/mo).** That is our wedge.

## Target user (v1)

A solo operator or two-person team running a field-sales AEO agency. They visit an SMB, demo a before/after, and close on a flat-fee audit + remediation deal. They use this CLI internally — not the SMB themselves.

- **Primary user**: the founder, running scans from their laptop
- **Secondary user**: a sales rep, receiving a generated HTML report to leave with the SMB
- **Not a user (v1)**: the SMB itself, the office manager, end consumers

## Vertical slice scope (5 days)

The CLI accepts a URL, a vertical (`plumber`, `dentist`, `lawyer`, `contractor`, `restaurant`, `other`), and a city. It produces:

### What the v1 CLI does

1. **Crawls up to 25 pages** of the target domain (sitemap-seeded, BFS-bounded)
2. **Detects JS-only rendering** via static-vs-rendered DOM diff
3. **Fingerprints the CMS** (WordPress, Wix, Squarespace, Webflow, Shopify, GoHighLevel, custom — best-effort)
4. **Runs 6 audit checks** (subset of the full 10-check rubric; canonical list in `AGENTS.md` §8):
   - `robots-ai` (10 pts): AI crawler allow/block analysis (`OAI-SearchBot`, `Claude-SearchBot`, `PerplexityBot`, `Googlebot`, `GPTBot`, `ClaudeBot`, `Google-Extended`, `Applebot-Extended`, …)
   - `llms-txt` (10 pts): `/llms.txt` presence and spec validation
   - `jsonld` (15 pts): JSON-LD structured data detection and basic validation
   - `semantic-html` (15 pts): heading hierarchy, landmarks, alt text, canonical, title, meta description, OG tags (the `meta-basics` rules are folded in)
   - `token-budget` (15 pts): per-page tokens via `js-tiktoken` (`o200k_base`)
   - `js-render` (35 pts): percentage of content invisible to single-fetch agents — **headline finding**

   Total: 100 points (no score renormalization).
5. **Generates four assets**:
   - A corrected `robots.txt` (Handlebars template; three policies: `allow-citations`, `allow-citations-block-training`, `block-all`)
   - A `LocalBusiness` + `WebSite` (+ `Service` nodes) JSON-LD `@graph`, typed via `schema-dts` and validated via `ajv`
   - An `llms.txt` index with per-URL glosses (deterministic skeleton + LLM-prose holes)
   - A CMS-specific `remediation.md` with copy-paste instructions
6. **Writes a client-facing HTML report** (single self-contained file)
7. **Persists the run** to Airtable (one row per scan) with state = `audited`
8. **Optional**: mirrors to a GitHub issue with YAML frontmatter

### What the v1 CLI does NOT do

- Generate `AGENTS.md` (structurally wrong for marketing sites — see gotcha in `AGENTS.md`)
- Generate `agent-permissions.json` (spec too immature — defer)
- Generate `llms-full.txt` (Phase 2; the spec's full-content variant is a separate effort)
- Deploy assets to WordPress / GHL / etc. (Phase 2)
- Run buyer-persona queries against Claude/GPT/Perplexity to measure citation rate (Phase 2 — the agent simulation layer)
- Continuous monitoring or re-scanning (Phase 2)
- Multi-tenancy, auth, billing, agency white-label (Phase 3)
- A web UI (Phase 3)

## Success criteria

The v1 is **done** when all of the following are true on a clean clone:

1. `pnpm install && pnpm exec playwright install chromium && cp .env.example .env.local` followed by filling in keys results in `pnpm exec aeo doctor` returning green for: env vars present, Chromium installed, Anthropic API reachable, Airtable base reachable.

2. `pnpm exec aeo scan https://acme-plumbing.com --vertical plumber --city "Austin, TX"` runs end-to-end in **under 3 minutes** on a representative SMB site (25 pages, mixed static/rendered).

3. The scan produces:
   - `out/acme-plumbing.com/<runId>/report.html` — single self-contained HTML (inline CSS), opens in any browser, shows audit findings + generated artifacts + remediation guidance
   - `out/acme-plumbing.com/<runId>/report.json` — machine-readable mirror of the report
   - `out/acme-plumbing.com/<runId>/audit.json` — structured audit findings (canonical machine-readable record)
   - `out/acme-plumbing.com/<runId>/manifest.json` — sha256 + size for every generated artifact
   - `out/acme-plumbing.com/<runId>/artifacts/robots.txt` — corrected robots.txt the SMB can drop in at their domain root
   - `out/acme-plumbing.com/<runId>/artifacts/schema.jsonld` — JSON-LD `@graph` (LocalBusiness + WebSite + Service nodes), schema-dts-typed
   - `out/acme-plumbing.com/<runId>/artifacts/llms.txt` — AI-readable site index (llmstxt.org spec)
   - `out/acme-plumbing.com/<runId>/artifacts/remediation.md` — CMS-specific copy-paste instructions

   `<runId>` is a ULID, naturally sortable. Re-scanning produces a fresh run directory; prior runs are preserved.

4. The Airtable `Scans` table contains a new row with `domain`, `vertical`, `city`, `state=audited`, `audit_score`, `js_only` (bool), `cms`, `last_scan` (ISO), and a URL link to the HTML report.

5. The 6 audit checks produce findings that are **independently verifiable** against a known fixture site (`test/fixtures/`). Each check has at least one test asserting expected pass/warn/fail on a known input.

6. The HTML report is **show-and-tell ready**: a salesperson can hand it to an SMB owner and the owner understands (a) what's wrong, (b) what the impact is, (c) what comes in the fix.

7. Running the same scan twice produces identical artifacts byte-for-byte (modulo timestamp directory), enabling diff-based monitoring in Phase 2.

8. The `StateStore` and `ModelProvider` interfaces are in place and the only entry points to their respective external systems. Each ships an `InMemory*` impl (default when env keys are absent) and a real impl (gated on env presence). `aeo doctor` reports the active impl per adapter.

## Anti-goals (things we will be tempted to do — DON'T)

- **Don't build a generic web crawler.** Build a crawler that solves the AEO audit. 25-page cap is a feature.
- **Don't try to fix every AEO signal.** 6 checks beats 10 broken checks. Defer.
- **Don't auto-deploy assets.** Customer relationships hinge on the implementation conversation. v1 hands them files; v2 deploys.
- **Don't gold-plate the HTML report.** Use a single design pass with one CSS file. Tailwind is overkill. Inline styles are fine.
- **Don't ship a UI.** The CLI + HTML report + Airtable row is the entire surface area.

## Phase 2 preview (do not implement, but design for)

- **Agent simulation layer**: scripted prompts against Anthropic/OpenAI/Google/Perplexity APIs, measuring citation rate and competitor mentions per scan. Stored in the same SQLite schema, keyed on `scan_id`.
- **Continuous monitoring**: re-scan every 7 days, diff against prior, alert on regression (e.g., site flipped to JS-only after a redesign).
- **Asset deployment**: WordPress REST API push, GHL API push, manual implementation guide for everything else.
- **`llms.txt` and `llms-full.txt` generation**: hybrid (deterministic structure + LLM glosses).
- **More audit checks**: `agent-permissions`, `markdown-availability`, capability signaling, `skill.md` for dev-facing sites.

The architecture must support all of these without refactoring the v1 modules. See `docs/ARCHITECTURE.md`.

## Phase 3 preview (do not implement, do not design for)

- Multi-tenant SaaS (Postgres, per-tenant API tokens, auth)
- Agency white-label (per-agency workspaces, branded reports)
- Customer-facing self-serve portal
- Pricing: $49–$99/mo monitoring retainer, one-time audits at $299–$999, agency tier at $499+/mo

Mentioned here only so v1 doesn't paint itself into a corner. Specifically: anything that touches user identity, billing, or hosted infrastructure is **out of scope** until Phase 3.
