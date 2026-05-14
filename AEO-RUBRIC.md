# AEO Pipeline — Audit Rubric

The 10-check rubric ported from Addy Osmani's `agentic-seo` (https://github.com/addyosmani/agentic-seo, MIT licensed), adapted for marketing-site SMB targets. **v1 implements checks 1–6; checks 7–10 are Phase 2.**

Total possible: 100 points. Each check has a fixed weight. A check produces one or more `Finding` records (see `docs/SCHEMAS.md`).

---

## Scoring philosophy

- **Pass** = full points earned
- **Info** = full points earned (signal noted, no remediation needed)
- **Warn** = partial points (rule of thumb: 50–70% of possible)
- **Fail** = minimal points (0–30% of possible, depending on severity)

Severity of a finding is computed from the check's rules; points earned are computed from severity. Both are persisted so the client report can show "warn" vs. "fail" badges directly.

The site-level audit score is a simple sum of `pointsEarned` across all checks, clamped to 100.

---

## The 10 checks

### 1. `robots-ai` — AI crawler allow/block analysis (weight: 10) — **v1**

**Goal:** Detect whether the site is silently invisible to AI search bots, and identify which.

**Inputs:** Parsed `robots.txt` from the domain root.

**Categories of bots (from `packages/core/src/ai-bots/registry.ts`):**

| Category | Bots | Audit behavior |
|---|---|---|
| **Search** (must be allowed) | `OAI-SearchBot`, `Claude-SearchBot`, `PerplexityBot`, `Googlebot`, `Bingbot`, `Applebot`, `DuckAssistBot`, `Meta-ExternalAgent`, `YouBot`, `Amazonbot` | Fail if disallowed |
| **User fetchers** (should be allowed) | `ChatGPT-User`, `Claude-User`, `Perplexity-User`, `MistralAI-User` | Warn if disallowed (note: some ignore robots.txt anyway) |
| **Training** (policy choice) | `GPTBot`, `ClaudeBot`, `CCBot`, `Bytespider`, `Anthropic-AI` (legacy), `cohere-ai`, `Diffbot`, `AI2Bot`, `DeepSeekBot` | Info either way (block or allow — both are valid choices) |
| **Opt-out tokens** | `Google-Extended`, `Applebot-Extended` | Info — note presence/absence |

**Findings logic:**
- `fail` (point value: 2/10): `Googlebot` disallowed from `/` — also removes site from Google AI Overviews
- `fail` (point value: 3/10): Any search bot from the **Search** category disallowed
- `warn` (point value: 6/10): User fetcher bots disallowed
- `info` (point value: 10/10): All search bots allowed, training opt-out tokens explicit either way
- `pass` (point value: 10/10): Search bots allowed AND training opt-out explicit

**Canonical source for bot list:** https://github.com/ai-robots-txt/ai.robots.txt (sync via `scripts/refresh-ai-bots.ts` in Phase 2)

**Gotchas:**
- `Google-Extended` is NOT a crawler — it's an opt-out signal honored by Gemini training. Never appears in server logs.
- `Applebot-Extended` same — opt-out for Apple Intelligence training.
- Blocking `Googlebot` kills AI Overviews; there is no separate opt-out.
- `anthropic-ai` and `Claude-Web` are deprecated; current Anthropic UAs are `ClaudeBot`, `Claude-User`, `Claude-SearchBot`.

---

### 2. `llms-txt` — `/llms.txt` presence and validity (weight: 10) — **Phase 2**

**Goal:** Note whether the site ships an `llms.txt` index file at the root.

**v1 behavior:** Skip the generator but include the check as an `info`-level finding ("no llms.txt detected — consider for Phase 2"). Do not award/dock points based on it for v1 scoring — see PRD.

**Phase 2 generation:** hybrid deterministic crawl + LLM-glossed per-URL descriptions.

**Spec:** https://llmstxt.org/ (Jeremy Howard / Answer.AI, September 2024). Not ratified. ~10% adoption by November 2025 (SERanking). No major LLM confirmed reading at inference time, but IDE agents (Cursor, Continue, Aider) demonstrably fetch it.

---

### 3. `agents-md` — `AGENTS.md` repository file (weight: 5) — **Conditional / mostly N/A for SMB**

**Goal:** Note whether the site's source repo (if discoverable) ships an `AGENTS.md`.

**v1 behavior:** For an SMB marketing site, this is structurally not applicable. Award N/A automatically and document why in the report. Do not generate `AGENTS.md` as part of the v1 client deliverable.

**Why N/A:** AGENTS.md is a code-repo file consumed by IDE agents (Claude Code, Cursor, Codex, Aider). ChatGPT and Claude don't fetch `/AGENTS.md` on a plumber's website to decide whether to cite it.

**Phase 2 exception:** Sites that are also developer-facing (SaaS docs, OSS project pages) get scored on this check normally.

**Spec:** https://agents.md/ (formalized August 2025, now stewarded by Agentic AI Foundation under Linux Foundation; backed by OpenAI, Google, Anthropic, Cursor).

---

### 4. `jsonld-presence` — JSON-LD structured data (weight: 15) — **v1**

**Goal:** Detect presence, types, and basic validity of JSON-LD on every crawled page.

**Logic:**
- Extract every `<script type="application/ld+json">` block per page
- JSON.parse each; capture parse errors
- Identify `@type` values (handle `@graph` wrappers)
- Map types to expected coverage:
  - **Home page MUST have:** appropriate `LocalBusiness` subtype for the vertical, `WebSite` with `SearchAction`
  - **Non-home pages SHOULD have:** `BreadcrumbList`
  - **Blog posts SHOULD have:** `Article` or `BlogPosting`
  - **Service pages SHOULD have:** `Service`
  - **FAQ sections SHOULD have:** `FAQPage` (but only if visible on the rendered page — Google penalizes invisible FAQ schema)

**Findings:**
- `fail` (points: 3/15): home page has no JSON-LD at all
- `warn` (points: 7/15): JSON-LD present but missing vertical-appropriate `LocalBusiness` subtype
- `warn` (points: 10/15): JSON-LD types present but missing recommended properties (e.g., `LocalBusiness` lacks `address` or `telephone`)
- `info` (points: 13/15): types present, properties valid, but no `@graph` cross-linking
- `pass` (points: 15/15): full coverage with `@graph` + consistent `@id` URIs

**Critical:** The single highest-leverage JSON-LD improvement is **wiring entities together via `@graph` with consistent `@id` URIs** (e.g., `https://example.com/#organization`, `https://example.com/#website`, `https://example.com/#service-emergency-plumbing`) so AI builds one entity graph for the site rather than dozens of disconnected fragments.

---

### 5. `js-render-diff` — JavaScript-only content detection (weight: 15) — **v1**

**Goal:** This is the **headline finding** for most SMB sites. Detect how much of the page content is invisible to single-fetch AI agents that don't run JavaScript.

**Logic:**
- For each page, capture both `staticHtml` (undici fetch) and `renderedHtml` (Playwright)
- Compute visible text length on each via `cheerio` `.text()` after stripping `<script>`, `<style>`, `<noscript>`
- Classify per page:
  - `static-sufficient`: `staticTextLen / renderedTextLen >= 0.80` (or rendered not done)
  - `js-enhanced`: 0.40–0.80 (rendered shows more, but static has substance)
  - `js-only`: < 0.40 (most content is JS-rendered)
- Detect hydration markers in static HTML: `__NEXT_DATA__`, `data-reactroot`, `ng-version`, Wix `viewer-model`, Squarespace `Static.SQUARESPACE_CONTEXT`, Webflow `data-wf-page`, root-only divs (`id="root"`, `id="__next"`, `id="app"`)

**Site-level rollup:**
- `jsOnlyPct = (jsOnlyPageCount / totalPagesAnalyzed) * 100`

**Findings:**
- `fail` (points: 3/15): home page is `js-only`
- `fail` (points: 4/15): `jsOnlyPct >= 80`
- `warn` (points: 8/15): `jsOnlyPct >= 30 and < 80`
- `info` (points: 12/15): `jsOnlyPct >= 5 and < 30`
- `pass` (points: 15/15): `jsOnlyPct < 5`

**Report framing (use exact language):**
> "When ChatGPT fetches `<example-url>`, it receives **X characters** of content. Your site contains **Y characters** of content. **Z%** of your content is invisible to AI agents."

**Per-CMS remediation guidance** (loaded from `templates/remediation/<cms>.md`):
- **WordPress**: already SSR; problem is likely Elementor/Divi dynamic widgets — enable static HTML output mode
- **Wix (classic)**: migrate to Wix Studio (hybrid SSR since 2024)
- **Squarespace**: usually OK; problem blocks are Fluid Engine summary carousels — use heading/text blocks for canonical content
- **Webflow**: static export; already AEO-friendly — no action needed
- **Shopify**: Liquid is SSR by default; Hydrogen storefronts need explicit SSR config
- **GoHighLevel**: funnel pages are SSR; member areas need auth
- **Custom React/Vue/Angular SPA**: ladder — (1) migrate to Next.js/Astro/Nuxt/SvelteKit, (2) prerendering service (DataJelly $25–100/mo, Prerender.io $99+/mo), (3) DIY Puppeteer prerender

---

### 6. `semantic-html` — heading hierarchy and landmarks (weight: 10) — **v1**

**Goal:** Detect basic semantic structure that helps agents parse content.

**Per-page rules:**
- Exactly one `<h1>` (warn if 0 or >1)
- No skipped heading levels (e.g., h1 → h3 without h2)
- Landmark elements present: at least 3 of {`<header>`, `<nav>`, `<main>`, `<article>`, `<footer>`}
- Every `<img>` has an `alt` attribute (can be empty for decorative)
- `<link rel="canonical">` present and resolves
- `<title>` present, 10–60 chars
- `<meta name="description">` present, 50–160 chars

**Note:** `meta-basics` is conceptually overlapping with this. v1 splits them by check ID for cleaner reporting; underlying logic shares `cheerio` parsing.

**Findings:**
- One finding per page summarizing all violations
- Severity at page level: `fail` if missing h1 or canonical or title; `warn` for one or two issues; `pass` for clean

---

### 7. `markdown-availability` — content parsable without JS (weight: 10) — **Phase 2**

**Goal:** Score how cleanly the page extracts to readable Markdown without JS.

**Approach:** Run `@mozilla/readability` + `turndown` on the static HTML. Compute extraction yield vs. rendered HTML.

**Why Phase 2:** Overlaps heavily with `js-render-diff` for v1 SMB sites; the extra signal isn't worth the implementation cost in week 1.

---

### 8. `token-budget` — per-page token efficiency (weight: 10) — **v1** (simplified)

**Goal:** Flag pages that are too bloated for agent context windows.

**Logic:**
- Extract main content with `@mozilla/readability`
- Tokenize with `js-tiktoken` (`o200k_base` encoding, covers GPT-4o/4.1/o-series; close enough to Claude/Llama for our purposes)
- Per-page targets:
  - SMB home page: 400–1,500 tokens (warn if > 2,500)
  - Service landing page: 800–2,500 (warn if > 4,000)
  - Blog post: 1,500–4,000 (warn if > 8,000)
- Flag any page over 8,000 tokens regardless of type

**Findings:**
- One site-level finding summarizing token-budget violations
- Per-page evidence: token count vs. type-appropriate target

**Why this matters:** Bloated pages get truncated mid-content by AI agents. Cisco's FMC docs are the canonical example — 193k tokens, AI agents see only the first ~10% before hitting context window limits.

---

### 9. `meta-basics` — basic metadata (weight: 10) — **v1**

**Goal:** Verify the table-stakes SEO/AEO metadata.

**Per-page checks:**
- `<title>`: present, 10–60 chars, unique across crawled pages
- `<meta name="description">`: present, 50–160 chars, unique
- `<link rel="canonical">`: present, resolves, points to a canonical URL
- `<meta property="og:title">`: present
- `<meta property="og:description">`: present
- `<meta property="og:image">`: present, image resolves
- `<meta name="viewport">`: present

**Findings:**
- One site-level finding rolling up violations
- Per-page evidence: which fields missing per URL

---

### 10. `agent-permissions` — emerging permissions spec (weight: 5) — **Phase 2 (experimental)**

**Goal:** Note presence of `agent-permissions.json` at the root (or `.well-known/agent-permissions.json`).

**v1 behavior:** Skip entirely.

**Status:** Spec is one-repo draft (https://github.com/las-wg/agent-permissions.json). No W3C/IETF process. No vendor commitments. Generate behind experimental flag only.

---

## Total v1 weighting

| Check | Weight | Status |
|---|---|---|
| `robots-ai` | 10 | v1 ✓ |
| `llms-txt` | 10 | Phase 2 (skip check or run as info-only in v1; redistribute weight or leave score capped) |
| `agents-md` | 5 | Conditional (N/A for SMB marketing) |
| `jsonld-presence` | 15 | v1 ✓ |
| `js-render-diff` | 15 | v1 ✓ |
| `semantic-html` | 10 | v1 ✓ |
| `markdown-availability` | 10 | Phase 2 |
| `token-budget` | 10 | v1 ✓ |
| `meta-basics` | 10 | v1 ✓ |
| `agent-permissions` | 5 | Phase 2 |

**v1 active checks total**: 70 points (out of 100 theoretical). Either (a) display scores as `X/70` and a separate "completeness" indicator, or (b) renormalize to `X/100` and document the rebasing in the report. **Recommendation: renormalize.** The score is a marketing signal; a 70-point ceiling looks broken to clients.

```ts
// Renormalized score
const score = Math.round((pointsEarned / v1PointsPossible) * 100);
```

---

## Adding a new check

1. Create `packages/core/src/audit/checks/<id>.ts` exporting a default `AuditCheck`
2. Add the check to the registry in `packages/core/src/audit/checks/index.ts`
3. Document it here (extend this table)
4. Write fixtures and unit tests
5. Update `templates/remediation/` if the check has remediation copy

Checks must be **pure functions** of their `AuditInput`. No network calls, no shared state, no LLM calls inside the check itself. If LLM-driven analysis is needed, run it during the **generate** phase, not the audit.
