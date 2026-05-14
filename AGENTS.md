# AGENTS.md — AEO Pipeline

> **You are a coding agent working on the AEO Pipeline.** Read this file end-to-end before writing any code. It is the canonical entry point. Deeper material lives in `docs/` — links throughout — but everything you need to scaffold the v1 vertical slice is in this file.

---

## 0. Repo-doc map

This file is intentionally short. The detail lives alongside in `docs/`:

| Doc | Purpose | When to read it |
|---|---|---|
| `AGENTS.md` *(this file)* | Canonical entry point. Decisions, conventions, contract. | First, always. |
| `docs/PRD.md` | Problem, target user, success criteria. | Before designing user-facing surfaces. |
| `docs/ARCHITECTURE.md` | Stack decisions and their rationale (ADR-style). | Before changing or questioning a stack pick. |
| `docs/BUILD-PLAN.md` | 5-day vertical slice task list. | Daily, while building. |
| `docs/AEO-RUBRIC.md` | 10-check audit rubric, weights, severity rules. | Before touching `packages/core/src/audit/`. |
| `docs/SCHEMAS.md` | Concrete TypeScript types and env-var shapes. | Before writing types — copy from here, don't invent. |
| `docs/CONVENTIONS.md` | Code conventions enforced by lint + review. | Before opening a PR. |
| `docs/OPEN-QUESTIONS.md` | Decisions awaiting human input. | When you hit ambiguity, check here first. |

**Workflow rule:** if you discover a decision worth recording, write an ADR in `ARCHITECTURE.md` (don't bury it in code comments). If you hit ambiguity, add to `OPEN-QUESTIONS.md` with your proposed default and proceed.

---

## 1. What we are building

A CLI that audits an SMB website (plumber, dentist, contractor, lawyer) for AI-search readiness — whether ChatGPT, Claude, Perplexity, Google AI Overviews can crawl, parse, and cite it — and generates the missing assets (corrected `robots.txt`, `llms.txt`, JSON-LD schema, CMS-specific remediation guidance).

### The headline command — this is the entire product

```bash
pnpm exec aeo scan <url> --vertical <vertical> --city "<city>"
```

Concrete example:

```bash
pnpm exec aeo scan https://acme-plumbing.com \
  --vertical plumber \
  --city "Austin, TX"
```

This single command is **95% of how the product is used.** Every other command exists to support it. An agency operator opens a terminal, runs this against a prospect's URL, and walks into the meeting with `report.html` + corrected assets in hand. That is the workflow we are optimizing for. Everything in this codebase — the crawler, the audit checks, the generators, the state store — exists so this one command produces a great result in under 3 minutes.

### What `aeo scan <url>` does, step by step

The command pipeline is wired in `packages/cli/src/commands/scan.ts` (`BUILD-PLAN.md` Day 4 Task 4.2). When you run it against a URL:

1. **State creation** — `StateStore.createScan({domain, vertical, city})` creates an Airtable row in `state:queued` with a fresh ULID. Optionally creates a GitHub Issue mirror.
2. **Crawl** — transitions to `state:crawling`. Discovers URLs via `/sitemap.xml` (fallback: BFS from home page, capped at `--max-pages`, default 25). For each URL: static fetch via `undici` first, render via Playwright only if static is empty. Caches everything to SQLite.
3. **Audit** — transitions to `state:audited`. Runs the 6 checks (`robots-ai`, `llms-txt`, `jsonld`, `semantic-html`, `token-budget`, `js-render`) against the crawl. Each check produces `AuditFinding[]` with severity, score impact, and remediation pointer.
4. **Generate** — transitions to `state:assets-generated`. Writes corrected `robots.txt`, `schema.jsonld`, `llms.txt`, and `remediation.md` to `out/<domain>/<runId>/artifacts/`. Mostly deterministic templates; LLM only for `llms.txt` URL glosses and JSON-LD service descriptions.
5. **Report** — renders single-file `report.html` with everything inline (CSS, no external assets). Renders machine-readable `report.json` for n8n. Attaches all artifact URLs to the Airtable row.
6. **Done** — exits 0. On any failure, transitions to `state:error` and exits 1.

### What you get on disk after one successful run

```
out/acme-plumbing.com/01HXZ4QF.../
├── report.html              ← single-file client-facing report (this is what you hand the prospect)
├── report.json              ← machine-readable, n8n consumes this
├── crawl/                   ← raw crawled HTML per URL (cache + evidence)
└── artifacts/
    ├── robots.txt           ← corrected robots.txt allowing AI search bots
    ├── schema.jsonld        ← JSON-LD LocalBusiness + Service graph
    ├── llms.txt             ← AI-readable site index
    └── remediation.md       ← CMS-specific paste-this-here instructions
```

Plus one Airtable row tracking `queued → crawling → audited → assets-generated → delivered`, and optionally one GitHub Issue with the same state via labels.

### Important flags

| Flag | Purpose |
|---|---|
| `--vertical <name>` | Required. Drives JSON-LD template selection (`plumber`, `dentist`, `lawyer`, ...). |
| `--city "<city, ST>"` | Required. Populates `LocalBusiness.address` and Airtable. |
| `--max-pages <n>` | Optional, default 25. Cap on URLs crawled. |
| `--no-render` | Optional. Skip Playwright entirely. Use for speed-debugging the audit logic against fixtures. |
| `--dry-run` | Optional. Skip LLM calls. Use for cost-free testing of the deterministic path. |
| `--output-dir <path>` | Optional, default `./out`. Override artifact destination. |
| `--policy <name>` | Optional, default `allow-citations-block-training`. Picks robots.txt template. |

### The other commands exist only to support this one

| Command | Role | Frequency of use |
|---|---|---|
| **`aeo scan <url>`** | **The product.** | **Every customer engagement.** |
| `aeo doctor` | Verify env, browsers, API keys. | Once after install + when debugging. |
| `aeo audit <run-id>` | Re-run audit against cached crawl without re-fetching. | Debug only. |
| `aeo generate <run-id>` | Re-run asset generation against cached audit. | Debug + iteration. |
| `aeo report <run-id>` | Re-render `report.html` against existing audit + artifacts. | Iteration on report styling. |
| `aeo seed --city <c> --vertical <v> --n <n>` | Batch-create N queued scans from Google Places. | Power user only. Still run `scan` per row afterward, or use `scan-all`. |
| `aeo scan-all --state queued` | Run `scan` against every Airtable row in a given state. | Batch processing. |
| `aeo state list/show/transition` | Query and mutate Airtable rows from CLI. | Operations / debugging. |

**v1 is single-machine CLI.** No dashboard. No SaaS. No multi-tenant. Phase 2 adds LLM citation simulation. Phase 3 is SaaS. See `docs/PRD.md`.

---

## 2. Non-negotiable architectural decisions

These were debated and resolved across multiple research rounds. Do not change them without surfacing the trade explicitly in a new ADR in `ARCHITECTURE.md`:

1. **TypeScript + Node 22 LTS, ESM.** Not Python. One runtime for crawler, audit, generator, future dashboard. Crawl4AI's capability advantage doesn't justify a Python subprocess split. See `ARCHITECTURE.md` §1.
2. **Playwright (Chromium) + `undici` static fetch.** Static-first, render only when content-richness check fails. **Never render every page by default** — 10× slower, blows the budget.
3. **`ModelProvider` interface is mandatory.** All LLM calls go through `packages/core/src/llm/types.ts`. v1 has one implementation (Anthropic). Phase 2 adds OpenAI/LiteLLM in a day because the interface is right.
4. **Prompts are plain Markdown in `prompts/*.md`.** No Claude-specific XML. No GPT-specific JSON examples. Loaded with Handlebars variable substitution. Any frontier model can follow them.
5. **Tool schemas are JSON Schema objects in `packages/core/src/llm/tools/schemas/`.** Same object works for Claude Agent SDK *and* Vercel AI SDK *and* OpenAI's function-calling API.
6. **`AGENTS.md` is the canonical agent-definition format.** `CLAUDE.md` symlinks to it. Per-subagent personas live in `agents/*.md` (LLM-agnostic Markdown with frontmatter), loaded by our adapter — **not** in `.claude/agents/`.
7. **Airtable is the authoritative state store; GitHub Issues is a mirror.** Both accessed via `StateStore` interface. Single source of truth: Airtable. GitHub Projects v2 board gives free visual workflow. See §6.
8. **SQLite for crawl cache + audit findings. JSON artifacts on disk.** Not Postgres. Not Airtable. Airtable holds pointers and human-readable summaries; the substance is on disk + SQLite.
9. **Deterministic generation by default; LLM only where prose matters.** LLM writes per-URL glosses for `llms.txt` and prose descriptions in JSON-LD. Everything else is Handlebars templates against typed inputs.
10. **Six audit checks for v1, not ten.** robots-ai, llms-txt, jsonld, semantic-html, token-budget, js-render. Defer the rest. See `docs/AEO-RUBRIC.md`.

**Frameworks explicitly rejected for v1:** LangChain, LangGraph, Mastra, CrewAI, AutoGen, Pydantic AI. Revisit at Phase 3 SaaS migration only.

**Claude Agent SDK status:** **adopted for v1** (per `ARCHITECTURE.md` ADR-002). The SDK is touched only inside `packages/agents/` and `packages/core/src/llm/anthropic-provider.ts` — every other package goes through the `ModelProvider` boundary. The audit and generate steps run via `AuditOrchestrator` / `GeneratorOrchestrator` in `packages/agents/`; the crawl remains deterministic. v1's `runAgent` implementation is intentionally thin (single-pass, mock-friendly) so the boundary is fixed before Phase 2 elaborates the full SDK loop with MCP tool wrappers. **Note:** an earlier draft of this section said the SDK was *not* adopted; that was reconciled in favor of ADR-002 during the build week.

---

## 3. Stack (pinned)

| Layer | Choice | Reason |
|---|---|---|
| Runtime | Node 22 LTS, ESM | Native fetch, --watch, long LTS |
| Language | TypeScript 5.5+ | strict + noUncheckedIndexedAccess |
| Package manager | pnpm 9+ workspaces | |
| CLI framework | commander 12+ | Lightweight |
| LLM client | Anthropic SDK behind `ModelProvider` | v1 only |
| Browser | playwright 1.50+ (Chromium only) | bundle reduction |
| Stealth | playwright-extra + stealth plugin | Cookie banners, bot detection |
| Static fetch | undici (bundled) | Faster than node-fetch |
| HTML parsing | cheerio 1.0+ | jQuery-like, deterministic |
| Readability | @mozilla/readability + jsdom | Main-content extraction |
| HTML → Markdown | turndown 7+ | For llms-full.txt |
| Tokenization | js-tiktoken (o200k_base) | Standard |
| CMS fingerprint | wappalyzer-next via pipx subprocess | Most accurate |
| Schema typing | schema-dts | Google's TS Schema.org types |
| JSON validation | ajv 8+ with ajv-formats | |
| Input validation | zod 3+ | CLI args, env, API responses |
| Airtable | airtable.js | |
| GitHub | @octokit/rest | |
| SQL | better-sqlite3 + drizzle-orm | Synchronous, typed, no codegen |
| Templating | handlebars 4+ | |
| Logging | pino + pino-pretty | Structured, fast |
| Observability | @opentelemetry/* + LangSmith OTel exporter | Free tier |
| Robots/sitemap | robots-parser, sitemap | |
| Testing | vitest | ESM-native |
| Linting | biome | Single tool |

Full version pins live in `package.json` after install. **Pin everything before first commit.**

---

## 4. Directory structure

```
aeo-cli/
├── packages/
│   ├── cli/              # commander entrypoint: `aeo scan/scan-all/seed/doctor`
│   ├── core/             # crawl, audit, generate, report, storage, llm, ai-bots, cms, observability
│   │   └── src/llm/      # ModelProvider, InMemory + Anthropic impls, factory, tool schemas
│   ├── state/            # StateStore interface + InMemory + Airtable + GitHub mirror + multiplex
│   ├── agents/           # Claude Agent SDK glue: AuditOrchestrator + GeneratorOrchestrator
│   ├── places/           # Google Places API + InMemory fixtures for `aeo seed`
│   └── mcp-server/       # Phase-2 stub
├── prompts/              # LLM-agnostic Markdown
│   ├── generator-llms-txt.md
│   └── generator-jsonld-service.md
├── agents/               # subagent personas (Markdown + frontmatter, NOT `.claude/agents/`)
│   ├── audit-orchestrator.md
│   └── generator-orchestrator.md
├── templates/
│   ├── robots-txt/       # allow-citations.hbs, allow-citations-block-training.hbs, block-all.hbs
│   ├── jsonld/verticals/ # plumber.json, dentist.json, lawyer.json, ...
│   └── remediation/      # wix.md, squarespace.md, webflow.md, wordpress.md, ...
├── scripts/              # refresh-ai-bots.ts, seed-from-places.ts
├── test/fixtures/        # captured site HTML for regression
├── out/                  # generated artifacts (gitignored)
├── data/                 # SQLite DB (gitignored)
├── docs/                 # PRD, ARCHITECTURE, BUILD-PLAN, AEO-RUBRIC, SCHEMAS, CONVENTIONS, OPEN-QUESTIONS
├── AGENTS.md             # this file
├── CLAUDE.md             # symlink → AGENTS.md
├── .cursorrules          # symlink → AGENTS.md
└── README.md             # public-facing
```

**Note:** the LLM module lives at `packages/core/src/llm/`, not a top-level `packages/llm/`. ARCHITECTURE.md is canonical on this and BUILD-PLAN.md Task 1.1 agrees.

Full layout with every file listed in `docs/ARCHITECTURE.md` §3.

---

## 5. The LLM-agnostic boundary

This is the single most important architectural rule. **Every LLM-coupled decision passes through these abstractions.**

### 5.1 `ModelProvider` interface

```ts
// packages/core/src/llm/types.ts
export interface ModelProvider {
  readonly name: string;
  generate(input: {
    system: string;
    messages: Message[];
    tools?: ToolSchema[];
    temperature?: number;
    maxTokens?: number;
  }): Promise<ModelResponse>;
}
```

Full type details in `docs/SCHEMAS.md` §"ModelProvider". v1 ships one implementation (`AnthropicProvider`); the interface anticipates LiteLLM/OpenAI/Gemini swaps.

### 5.2 Prompts are plain Markdown

Live in `prompts/*.md`. Loaded by `packages/core/src/llm/prompt-loader.ts`. Handlebars-substituted at runtime. No model-specific syntax. Example shape:

```markdown
# Generator: llms.txt URL glosses

## Role
Write one-line glosses for site URLs grouped by section.

## Inputs
- Domain: {{domain}}
- Section: {{section}}
- URLs: {{urlsJson}}

## Output
Return a JSON array of `{url, gloss}` objects. Glosses ≤ 80 chars.
No prose. No markdown.
```

### 5.3 Tool schemas are JSON Schema

```ts
// packages/core/src/llm/tools/schemas/run-audit-check.ts
export const runAuditCheckSchema: ToolSchema = {
  name: 'run_audit_check',
  description: 'Run one named audit check.',
  inputSchema: {
    type: 'object',
    properties: {
      checkName: { type: 'string', enum: ['robots-ai', 'llms-txt', 'jsonld', 'semantic-html', 'token-budget', 'js-render'] },
      pageUrl: { type: 'string', format: 'uri' },
    },
    required: ['checkName'],
    additionalProperties: false,
  },
};
```

### 5.4 `AGENTS.md` has two distinct uses — do not confuse them

- **Repo-root `AGENTS.md`** (this file): for coding agents working on this codebase. Project conventions, file map, how to run tests.
- **`agents/*.md`**: per-subagent persona files (Phase 2). LLM-agnostic Markdown with frontmatter declaring `name`, `description`, `allowed_tools`.

Same format, different file location, different audience.

---

## 6. State store contract

`packages/state/src/types.ts` defines the `StateStore` interface. Two implementations:

**Airtable (authoritative).** Single base `AEO Pipeline`, table `Scans`. All reads come from here. Full schema in `docs/SCHEMAS.md` §"Airtable Scans table". Key fields: `scan_id` (ULID), `domain`, `vertical`, `city`, `state`, `audit_score`, `js_only`, `cms`, `artifacts_*_url`.

**GitHub Issues (mirror, feature-flagged).** One private repo, one issue per scan. Issue body opens with YAML frontmatter that is the machine-readable view:

```markdown
---
scan_id: 01HXZ4QF...
domain: acme-plumbing.com
state: audited
audit_score: 32
js_only: true
cms: wix
artifacts:
  audit_report: https://your-storage/.../report.html
---

## Summary
Plumbing company in Austin. JS-only Wix site. 95% of content invisible to AI agents.
```

State labels (one `state:*` at a time): `state:queued`, `state:crawling`, `state:audited`, `state:assets-generated`, `state:delivered`, `state:monitoring`, `state:churned`, `state:error`. Orthogonal labels: `vertical:*`, `city:*`, `priority:*`, `js-only`, `cms:*`. GitHub Projects v2 board groups by state label = free visual workflow.

**Multiplex pattern:** Airtable write first (authoritative). On success, fire GitHub mirror best-effort. Log mirror failure but never throw. Reads always go to Airtable.

**GitHub mirror is opt-in via `GITHUB_MIRROR_ENABLED=true`.** Default off for v1. See `docs/OPEN-QUESTIONS.md` Q2.

---

## 7. Crawl strategy in 30 lines

```ts
async function crawl(url: string): Promise<CrawlResult> {
  const staticResult = await fetchStatic(url);  // undici
  if (isContentRich(staticResult)) {
    return { mode: 'static', static: staticResult, rendered: null };
  }
  const renderedResult = await fetchRendered(url);  // Playwright + stealth + cookie auto-accept
  return {
    mode: 'rendered',
    static: staticResult,
    rendered: renderedResult,
    jsOnly: computeJsOnlyMetrics(staticResult, renderedResult),
  };
}

function isContentRich(r: StaticFetchResult): boolean {
  if (r.status !== 200) return false;
  const $ = cheerio.load(r.body);
  const text = $('body').text().trim();
  const nodes = $('body *').filter((_, el) => $(el).text().trim().length > 20).length;
  return text.length > 1000 && nodes > 10;
}
```

**JS-only detection** (the differentiated finding): rendered/static text ratio < 0.20, OR static body has < 5 text nodes, OR presence of hydration markers (`__NEXT_DATA__`, `data-reactroot`, `ng-version`, `window.Wix`, `Static.SQUARESPACE_CONTEXT`, `data-wf-page`). The client-facing report leads with this when true:

> When ChatGPT fetches `https://yoursite.com/services`, it receives **412 characters** of content. Your rendered page contains **8,914 characters**. **95.4% of your content is invisible to AI agents.**

**Playwright config:** `domcontentloaded` + selector wait + 2s settle. **Never `networkidle`** on tracker-heavy sites — it never fires. Concurrency 5–10 per browser context. Render timeout 30s (failure to render in 30s is itself a finding). Custom UA: `AEOAuditor/1.0 (+https://your-site/bot)`.

**Fallback:** Firecrawl hosted API ($16/mo for 3k pages, residential IPs) when Playwright fails twice on a domain. Set behind `FIRECRAWL_API_KEY`. Don't reinvent residential proxies.

---

## 8. Audit checks (v1)

Six checks. Full rubric, weights, severity rules, evidence shapes in `docs/AEO-RUBRIC.md`. Brief:

| Check | Pts | Notes |
|---|---|---|
| `robots-ai` | 10 | Critical if blanket `Disallow: /` (silent lockout). High if any AI search bot disallowed. |
| `llms-txt` | 10 | Presence + spec validation (H1, optional summary, H2 sections). |
| `jsonld` | 15 | Score by Organization/LocalBusiness with @id, WebSite+SearchAction, Breadcrumb, Service/Article, @graph linkage. |
| `semantic-html` | 15 | 15 rules: one h1, no skipped levels, landmarks, alt text, button-not-div, title+meta+canonical+OG. |
| `token-budget` | 15 | Per-page Readability + tiktoken. Flag >8k tokens or <200 tokens. |
| `js-render` | 35 | Headline finding. See §7. Weighted heaviest because it's the most differentiated finding. |

Each check is a pure function returning `AuditFinding[]`. Signature in `docs/SCHEMAS.md` §"AuditFinding". No I/O outside the `CheckContext`.

---

## 9. Generators (v1)

Four generators in `packages/core/src/generate/`:

- **`robots-txt`** — deterministic. Three templates (`allow-citations`, `allow-citations-block-training`, `block-all`). Default: `allow-citations-block-training` for B2C SMBs.
- **`jsonld`** — deterministic for v1. Read `templates/jsonld/verticals/{vertical}.json`, populate from crawl data (NAP from contact page, hours from regex, services from sitemap), build `@graph`, validate every node with `ajv`. One optional LLM call: generate prose `description` per Service.
- **`llms-txt`** — hybrid. Deterministic URL grouping by section; LLM gloss per URL. `temperature: 0`.
- **`remediation`** — picks `templates/remediation/{cms}.md` based on detected CMS, renders with Handlebars against findings. Wix template knows to mention "Wix Studio migration" if `js_only`.

All generators write to `out/<domain>/<runId>/artifacts/` with a manifest.

---

## 10. Five-day build plan (summary)

Full task breakdown in `docs/BUILD-PLAN.md`. Per-day target:

- **Day 1** — Skeleton + crawl. `aeo doctor` and `aeo scan <url> --no-audit --no-generate` work. 5 site fixtures captured.
- **Day 2** — Audit checks. 6 checks implemented and unit-tested against fixtures. `js-render` is the priority — get it right before the others.
- **Day 3** — Generators. `robots-txt` + `jsonld` (deterministic). Defer `llms-txt` and `remediation` if time-pressed.
- **Day 4** — State store + HTML report. Airtable (and optionally GitHub) wired. Single-file `report.html` with inline CSS.
- **Day 5** — Seed + demo. `aeo seed --city austin --vertical plumber --n 10` + `aeo scan-all --state queued`. End state: 10 scans through the pipeline.

**Definition of done (Day 5):** a new developer clones, installs, runs `aeo doctor` clean, seeds 10 plumbers in Austin, runs scan-all, and ends with 10 Airtable rows in `state:assets-generated` + 10 `out/<domain>/<runId>/` directories with `report.html` + `report.json` + artifacts.

---

## 11. Coding conventions (canonical rules)

Full rules in `docs/CONVENTIONS.md`. The non-negotiables:

- **Strict TypeScript.** `strict: true`, `noUncheckedIndexedAccess: true`, `exactOptionalPropertyTypes: true`. No `any` without a `// biome-ignore` comment and a reason.
- **Pure functions everywhere possible.** I/O at the edges (CLI commands, storage modules). Audit checks, generators, formatters are pure.
- **No `console.log`.** Always `logger.info()` / `logger.error()`.
- **Zod-validate every external input.** CLI args, env, API responses, file contents.
- **ULIDs for run IDs**, not UUIDs.
- **Tests next to code.** `crawl/static.test.ts` next to `crawl/static.ts`.
- **Every commit clean:** `pnpm check` runs biome + tsc --noEmit + vitest --run.
- **Conventional commits:** `feat:`, `fix:`, `chore:`, `refactor:`, `test:`, `docs:`.
- **No barrel files.** Direct imports. Tree-shaking matters for the future bundled MCP server.

---

## 12. Environment variables

Defined and validated with zod at boot in `packages/cli/src/env.ts`. Full list in `docs/SCHEMAS.md` §"Environment variables". The required minimum:

```bash
ANTHROPIC_API_KEY=          # Anthropic console
MODEL_DEFAULT=claude-sonnet-4-5
AIRTABLE_API_KEY=           # airtable.com/create/tokens
AIRTABLE_BASE_ID=           # appXXXXXXXXXXXXXX
GOOGLE_PLACES_API_KEY=      # required for `aeo seed`
LOG_LEVEL=info
OUTPUT_DIR=./out
DATA_DIR=./data
BUDGET_USD_PER_SCAN=0.50    # hard cap; abort scan if exceeded
GITHUB_MIRROR_ENABLED=false # opt-in; if true, also set GITHUB_TOKEN/OWNER/REPO
```

---

## 13. Doctor command — must verify

`aeo doctor` exits non-zero if any of these fail. Provide a remediation hint per failure:

1. Node version ≥ 22.
2. pnpm version ≥ 9.
3. Playwright Chromium installed (`pnpm exec playwright install chromium`).
4. Python 3.11+ and `wappalyzer` available via pipx.
5. SQLite DB writable at `$DATA_DIR/aeo.db`.
6. `$OUTPUT_DIR` writable.
7. Anthropic API key valid (ping `/v1/messages` with 1-token request).
8. Airtable credentials valid (list bases).
9. Google Places API key valid (test query for "coffee in Austin").
10. (If `GITHUB_MIRROR_ENABLED`) GitHub token has `issues:write` on the configured repo.

---

## 14. Pitfalls — explicitly avoid

These will bite you. They have bitten others. Don't relearn:

- **Don't put structured data in GitHub issue body prose.** YAML frontmatter is the machine-readable surface. Body Markdown is for humans.
- **Don't render every page with Playwright.** Static-first. You will blow the budget and the wall-clock time otherwise.
- **Don't use `networkidle`** on tracker-heavy sites — it never fires. `domcontentloaded` + selector wait + 2s settle.
- **Don't write your own JSON Schema for JSON-LD.** Use `schema-dts` types for authoring; `ajv` with official schema.org JSON Schemas for validation.
- **Don't generate `AGENTS.md` for SMB websites.** It's a repo file for coding agents. ChatGPT does not fetch it on a plumber's marketing site. Generating it for *this* repo is correct — different use case.
- **Don't put Anthropic-specific tool definitions in code.** Use JSON Schema. Even if Claude is the only consumer in v1.
- **Don't skip the `ModelProvider` interface.** "I'll add it later" turns into a week of refactor when the OpenAI day comes.
- **Don't write code without a fixture.** Every audit check and generator must have at least one captured-real-site test fixture in `test/fixtures/`.
- **Don't add LangChain, LangGraph, or any agent framework.** They were rejected for reasons. Phase 3 conversation, not a v1 patch.
- **Don't put per-subagent personas in `.claude/agents/`.** Use `agents/*.md`. Locks us out of swapping orchestrators.

---

## 15. References (read once, then bookmark)

- llms.txt spec: https://llmstxt.org
- AGENTS.md spec: https://agents.md
- AI bot UA registry: https://github.com/ai-robots-txt/ai.robots.txt
- Schema.org TS types: https://github.com/google/schema-dts
- Reference rubric: https://github.com/addyosmani/agentic-seo
- Anthropic SDK: https://docs.anthropic.com
- Airtable Web API: https://airtable.com/developers/web/api/introduction
- GitHub Issues API: https://docs.github.com/en/rest/issues

---

## 16. When in doubt

1. Check `docs/OPEN-QUESTIONS.md` for a documented default.
2. If still ambiguous: pick the lowest-risk default, add an entry to `OPEN-QUESTIONS.md` with rationale, proceed.
3. If a decision is significant enough to lock in: add an ADR to `docs/ARCHITECTURE.md`.
4. **Never silently relitigate a §2 decision.** If you think one is wrong, surface it explicitly before changing it.
