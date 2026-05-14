# AEO Pipeline — Architecture

This document captures the **technical decisions and their rationale** so future contributors (including Claude Code) don't relitigate them. New significant decisions go at the bottom as ADRs.

---

## Stack decisions

### Language: TypeScript on Node 22

**Decision:** TypeScript 5.5+, Node 22 LTS, ESM only.

**Why:** The team prefers TS/JS. The eventual Phase 3 dashboard will be Next.js. Keeping the crawler, the audit logic, the agent orchestrator, and the future dashboard in one runtime is worth more than the marginal benefits Python crawling libraries offer. Node 22 LTS gives us native `fetch`, `--watch`, ESM-first behavior, and a long support window.

**Rejected:** Python (would have given us Crawl4AI but split the runtime), Bun (Playwright support is rough, native sqlite bindings less mature), Deno (smaller agent SDK ecosystem).

### Orchestration: Claude Agent SDK

**Decision:** `@anthropic-ai/claude-agent-sdk` is the orchestration layer for any step that benefits from tool-use (the audit subagent reading findings, the generator subagent writing files).

**Why:** The "read → audit → generate" pattern is the shape Claude Agent SDK was built for. Built-in tools (`Read`, `Write`, `Edit`, `Bash`, `WebFetch`) are exactly what we need. Sub-agents are first-class. MCP integration is best-in-class. The SDK bundles a Claude Code binary so we get a battle-tested runtime, not a hand-rolled tool loop.

**Rejected:**
- **Mastra**: genuinely good TypeScript framework; revisit at Phase 3 if the workflow shape stabilizes into a deterministic DAG. For v1, Claude Agent SDK is closer to the work.
- **LangGraph.js**: overkill for a CLI MVP. Graduate to it at Phase 3 if we need durable multi-tenant workflows.
- **OpenAI Agents SDK**: handoff-centric model is wrong shape; OpenAI tooling bias.
- **CrewAI / AutoGen**: Python; AutoGen is in maintenance mode.
- **Hermes Agent / OpenClaw**: category error — these are *personal-assistant runtimes*, not workflow frameworks.

**Trade-offs accepted:**
- Claude-model lock-in. Mitigated by routing all LLM calls through `packages/core/src/llm/provider.ts` so we can swap providers in Phase 2.
- June 15, 2026 Agent SDK credit split on subscription plans. Mitigated by using direct API key billing.
- Observability less polished than LangSmith out-of-box. Mitigated by piping SDK events to LangSmith via OpenTelemetry.

### Crawler: raw Playwright + `undici`, not Crawl4AI

**Decision:** Static fetch with `undici`, render fallback with `playwright` (Chromium only), with stealth and cookie auto-accept plugins.

**Why:** Crawl4AI is excellent but requires a Python runtime; running it via subprocess from Node means cross-runtime serialization, two dependency trees, two CI environments, and harder debugging. Playwright (in Node) hits the same Chromium engine doing the same work. The "fit-markdown" feature Crawl4AI ships is ~50 lines of `@mozilla/readability` + heuristics — write it ourselves.

**Static-first strategy:** Always try `undici` first. Only render with Playwright when (a) static body has fewer than 5 text nodes after stripping, (b) static-vs-rendered visible-text ratio is under 0.20, (c) hydration markers are present (`__NEXT_DATA__`, `data-reactroot`, `ng-version`, Wix `viewer-model`, etc.). The diff itself is the JS-render audit finding.

**Trade-offs accepted:**
- We write ~400 lines of crawler helpers Crawl4AI would have given us free.
- Bot detection on ~1% of sites (Cloudflare, Akamai, DataDome) will block raw Playwright. Escape hatch: Firecrawl hosted API ($16/mo for 3k pages, runs on residential IPs) — add behind a feature flag in Phase 2 if/when we hit it.

### State: SQLite + Airtable (+ optional GitHub Issues mirror)

**Decision:** Two state stores behind a single `StateStore` interface (in `packages/state/`).

- **SQLite (better-sqlite3)**: the local technical truth — every scan, every crawled page, every LLM call, every artifact path. Single file, lives at `~/.aeo-pipeline/state.db`. This is the canonical record.
- **Airtable**: the workflow truth — one row per scan in the `Scans` table, holds the state machine value (`queued → crawling → audited → assets-generated → delivered → monitoring`). Plus typed custom fields (`citation_rate`, `js_only`, `cms`, etc.) and a link to the HTML report. Already in CitationOS stack.
- **GitHub Issues (optional)**: a write-through mirror, useful if the partner wants a visual Kanban board. Issues hold a YAML frontmatter block (the canonical data, parsed by code) plus a human-readable summary below. Labels mirror the state value. **Airtable is authoritative**; GitHub is a read-mostly mirror.

**Why two:** SQLite alone doesn't give a non-engineer a view into the pipeline. Airtable alone is the wrong substrate for fast queries against per-page audit findings (50+ findings per scan × 25 pages × 100 SMBs = 125k rows; Airtable's per-base record limits are real). Splitting them by concern — technical record vs. workflow record — is the right boundary.

**Trade-offs accepted:**
- Two states of truth requires discipline. The `StateStore` interface enforces a single write path. Reads come from SQLite for technical data, from Airtable for workflow state. Never duplicate.
- Airtable API rate limits (5 req/sec per base) — fine at SMB scale, will need batching at agency scale.

**Migration path:** When we outgrow Airtable (~500 active scans, multi-tenant), the same `StateStore` interface gets a Postgres impl. Drop-in replacement. The SQLite local cache stays — it's now per-worker scratch, not the only record.

### LLM client: thin wrapper over Anthropic SDK + Agent SDK

**Decision:** `packages/core/src/llm/provider.ts` is the only file in the codebase that imports `@anthropic-ai/sdk` or `@anthropic-ai/claude-agent-sdk`. Everything else takes a `ModelProvider` instance.

```ts
// packages/core/src/llm/provider.ts
export interface ModelProvider {
  // Direct, non-agentic call — for structured generation (JSON-LD, etc.)
  generate<T>(opts: { schema: z.ZodSchema<T>; system: string; user: string; temperature?: number }): Promise<T>;
  // Agentic call — runs the Claude Agent SDK loop with tools
  runAgent(opts: AgentRunOptions): AsyncIterable<AgentEvent>;
  // Token + cost accounting
  recordUsage(scanId: string, model: string, tokensIn: number, tokensOut: number, costUsd: number): Promise<void>;
}
```

**Why:** Phase 2 needs to route the same calls through OpenAI / Gemini / Perplexity for the citation-simulation harness. Without this abstraction, retrofitting will be a multi-week refactor.

### Validation: zod everywhere

**Decision:** `zod` schemas at every external input boundary. CLI args, file reads, HTTP responses, LLM structured outputs, config files, environment variables.

**Why:** TypeScript types are erased at runtime; zod gives us runtime guarantees. The same schema gives us the TypeScript type (`z.infer<typeof S>`). The same schema can validate LLM structured output via the Anthropic SDK's tool-use mode. One source of truth.

### CLI framework: commander

**Decision:** `commander` over `yargs`, `oclif`, or `ink`.

**Why:** v1 is ~5 commands (`scan`, `report`, `doctor`, `generate`, `seed`). Commander is the boring, well-tested choice. `oclif` is over-engineered for an internal binary. `ink` is the wrong shape (we don't need a TUI).

### Logging: pino

**Decision:** `pino` for structured JSON logs in library code; `pino-pretty` for human-readable dev output. `console.log` permitted only in `packages/cli/` for direct user-facing output.

**Why:** pino is the fastest Node logger, plays well with OpenTelemetry, and the structured JSON output is what we want for production aggregation. `pino-opentelemetry-transport` is a drop-in upgrade when we add OTel.

### Observability: OpenTelemetry → LangSmith (optional)

**Decision:** Defer to end of week 1, but wire OTel SDK with a no-op exporter from day 1 so the spans exist. Production sink is LangSmith (free tier, 5k traces/month, designed for LLM apps).

**Why:** We need per-scan cost tracking (Anthropic tokens × price) and per-step latency from day 1. LangSmith gives us this without committing to LangChain.

---

## Module boundaries

The packages are split by **change axis**, not by layer. Each package owns one type of change.

### `packages/cli/`
The thin entrypoint. Parses CLI args, validates them via zod, calls into `packages/core/` and `packages/agents/`. **Owns**: argument parsing, exit codes, top-level error handling, user-facing output formatting. **Knows nothing about**: how a scan actually works, how state is stored, what AEO checks exist.

### `packages/core/`
Framework-agnostic domain logic. **Owns**: the crawler, the audit checks, the asset generators, the report renderer, the LLM provider abstraction, the SQLite schema. **Knows nothing about**: the Claude Agent SDK, Airtable, GitHub. **Importable from any future surface** (CLI, MCP server, future dashboard).

### `packages/agents/`
The Claude Agent SDK glue. **Owns**: the orchestrator subagent definitions, the in-process MCP tool wrappers around `core/` functions, hooks for cost tracking and OTel spans. **Calls into**: `core/` for crawl/audit/generate primitives, `state/` for workflow state.

### `packages/state/`
The state store abstraction. **Owns**: the `StateStore` interface, the `AirtableStateStore` impl, the optional `GitHubStateStore` mirror impl, the schema definitions for both. **Knows nothing about**: crawl, audit, generation logic.

### `packages/mcp-server/`
Exposes the pipeline as an MCP server. **Owns**: tool definitions visible to external agents (n8n, Claude Desktop). **Wraps**: `cli/` entry points and `core/` functions. **Not in v1 critical path** but scaffolded for Phase 2.

### `scripts/`
One-off utilities. **Owns**: `refresh-ai-bots.ts` (syncs `ai.robots.txt` registry), `seed-from-places.ts` (bootstraps a batch of SMB scans from Google Places).

### `prompts/`
Versioned LLM system prompts as Markdown files. Loaded by `packages/agents/` at startup. Prompts are content, not code — putting them here keeps git diffs reviewable.

### `templates/`
Deterministic asset templates. Handlebars files for `robots.txt`, vertical-specific JSON-LD seeds, CMS-specific remediation copy. Loaded by `packages/core/src/generate/`.

---

## Data flow

```
                    ┌──────────────────────────────────────────┐
                    │  aeo scan https://acme-plumbing.com      │
                    │       --vertical plumber                 │
                    │       --city "Austin, TX"                │
                    └────────────────────┬─────────────────────┘
                                         │
                                         ▼
                ┌────────────────────────────────────────────────┐
                │ packages/cli — parse, validate, dispatch       │
                └────────────────────────┬───────────────────────┘
                                         │
                                         ▼
                ┌────────────────────────────────────────────────┐
                │ StateStore.createScan() → returns scanId       │
                │   Airtable row created in state=queued         │
                │   SQLite row created in `scans` table          │
                └────────────────────────┬───────────────────────┘
                                         │
                                         ▼
                ┌────────────────────────────────────────────────┐
                │ packages/core/crawl                            │
                │   sitemap.xml → URL list (cap 25)              │
                │   for each URL: static fetch with undici       │
                │     if empty/stripped → Playwright render      │
                │     compute static-vs-rendered diff            │
                │   persist each page to SQLite `crawl_pages`    │
                │   transition Airtable state → crawling         │
                └────────────────────────┬───────────────────────┘
                                         │
                                         ▼
                ┌────────────────────────────────────────────────┐
                │ packages/core/audit — 6 checks (v1)            │
                │   pure functions: page or site → Finding[]     │
                │   persist findings to SQLite `findings`        │
                │   compute audit score (0–100)                  │
                │   transition Airtable state → audited          │
                └────────────────────────┬───────────────────────┘
                                         │
                                         ▼
                ┌────────────────────────────────────────────────┐
                │ packages/core/generate — 2 assets (v1)         │
                │   robots.txt: deterministic template           │
                │   schema.jsonld: schema-dts builder + LLM      │
                │     descriptions (via ModelProvider)           │
                │   write files to out/<domain>/<ts>/artifacts/  │
                │   transition Airtable state → assets-generated │
                └────────────────────────┬───────────────────────┘
                                         │
                                         ▼
                ┌────────────────────────────────────────────────┐
                │ packages/core/report                           │
                │   render HTML report from findings + artifacts │
                │   write out/<domain>/<ts>/report.html          │
                │   write out/<domain>/<ts>/audit.json           │
                │   update Airtable row with report URL          │
                └────────────────────────────────────────────────┘
```

The Claude Agent SDK (in `packages/agents/`) is used for the **audit** and **generate** steps when they benefit from tool-use (e.g., generating JSON-LD descriptions from page content). The **crawl** step is pure deterministic code — no agent needed.

---

## Key interfaces

### `StateStore` — the only path to workflow state

```ts
export interface StateStore {
  createScan(input: ScanInput): Promise<ScanRef>;
  transition(ref: ScanRef, to: ScanState, meta?: Record<string, unknown>): Promise<void>;
  attachArtifact(ref: ScanRef, kind: ArtifactKind, location: string): Promise<void>;
  recordFinding(ref: ScanRef, finding: AuditFinding): Promise<void>;
  findByState(state: ScanState): Promise<ScanRef[]>;
  get(scanId: string): Promise<ScanRecord | null>;
}

export type ScanState =
  | "queued" | "crawling" | "audited"
  | "assets-generated" | "delivered" | "monitoring" | "error";
```

Two implementations: `AirtableStateStore` (primary), `GitHubStateStore` (optional mirror — writes-through after Airtable). Reads always come from Airtable.

### `ModelProvider` — the only path to LLM calls

```ts
export interface ModelProvider {
  generate<T>(opts: GenerateOptions<T>): Promise<T>;
  runAgent(opts: AgentRunOptions): AsyncIterable<AgentEvent>;
  recordUsage(scanId: string, usage: LlmUsage): Promise<void>;
}

export interface GenerateOptions<T> {
  schema: z.ZodSchema<T>;
  system: string;
  user: string;
  model?: string;          // default: claude-sonnet from env
  temperature?: number;    // default: 0
  scanId?: string;         // for cost attribution
}
```

One implementation in v1: `AnthropicModelProvider`. Phase 2 adds `OpenAIModelProvider`, `GoogleModelProvider`, `PerplexityModelProvider` for citation simulation.

### `AuditCheck` — the audit rubric is a list of these

```ts
export interface AuditCheck {
  readonly id: string;                     // e.g. "robots-ai"
  readonly name: string;                   // human-readable
  readonly weight: number;                 // points out of 100
  readonly run: (input: AuditInput) => Promise<AuditFinding[]>;
}

export interface AuditInput {
  domain: string;
  pages: CrawledPage[];
  robotsTxt: string | null;
  sitemap: SitemapEntry[] | null;
  cms: CmsFingerprint | null;
}

export interface AuditFinding {
  checkId: string;
  severity: "pass" | "info" | "warn" | "fail";
  pointsEarned: number;
  pointsPossible: number;
  message: string;
  evidence?: Record<string, unknown>;      // structured backup data
  remediation?: string;                    // markdown
  pageUrl?: string;                        // null = site-level finding
}
```

Pure functions. Easy to unit test against fixtures. Each check lives in `packages/core/src/audit/checks/<id>.ts`.

### `AssetGenerator` — same shape for generators

```ts
export interface AssetGenerator {
  readonly id: string;
  readonly outputPath: string;             // relative to artifacts dir, e.g. "robots.txt"
  readonly generate: (input: GenerateInput) => Promise<GeneratedAsset>;
}

export interface GeneratedAsset {
  content: string | Buffer;
  contentType: string;
  metadata?: Record<string, unknown>;
}
```

---

## External dependencies and version pinning

Pin major versions in `package.json` but allow patch updates. Run `pnpm outdated` weekly during the build week.

| Package | Why | Pin |
|---|---|---|
| `@anthropic-ai/claude-agent-sdk` | Orchestration | `^0.2.x` |
| `@anthropic-ai/sdk` | Direct LLM calls | `^0.81.x` |
| `playwright` | Render | `^1.50.x` |
| `undici` | Static fetch | `^7.x` |
| `cheerio` | HTML parsing | `^1.1.x` |
| `@mozilla/readability` | Main-content extraction | `^0.6.x` |
| `turndown` | HTML→Markdown | `^7.x` |
| `js-tiktoken` | Tokenize | `^1.x` |
| `schema-dts` | JSON-LD types | `^1.x` |
| `better-sqlite3` | Local state | `^11.x` |
| `airtable` | Airtable client | `^0.12.x` |
| `@octokit/rest` | GitHub mirror | `^21.x` |
| `zod` | Validation | `^3.x` |
| `commander` | CLI | `^12.x` |
| `pino` | Logging | `^9.x` |
| `vitest` | Testing | `^2.x` |

---

## Architectural Decision Records (ADRs)

New significant decisions get a short ADR here. Format: date, decision, rationale, alternatives.

### ADR-001 — 2026-05-14 — TypeScript over Python

**Decision:** Build in TypeScript on Node 22.

**Rationale:** Team preference + future dashboard alignment + single-runtime simplicity outweighs Crawl4AI's marginal advantage over raw Playwright.

**Alternatives considered:** Python (rejected — would split runtime), Bun (rejected — Playwright maturity), Deno (rejected — smaller agent ecosystem).

### ADR-002 — 2026-05-14 — Claude Agent SDK over Mastra for v1

**Decision:** Orchestrate the audit and generation steps with the Claude Agent SDK.

**Rationale:** "Read site → write findings to files → spawn generation subagents" is exactly the shape Claude Agent SDK is built around. Mastra is a strong alternative if the workflow shape stabilizes into a deterministic DAG — revisit at Phase 3.

**Alternatives considered:** Mastra (deferred to Phase 3 revisit), LangGraph.js (overkill), OpenAI Agents SDK (wrong shape), plain `@anthropic-ai/sdk` with hand-rolled tool loop (rejected — reinventing the wheel).

### ADR-003 — 2026-05-14 — Airtable primary, SQLite local, GitHub optional

**Decision:** Two state stores behind `StateStore` interface; Airtable is authoritative workflow state, SQLite is authoritative technical record.

**Rationale:** Airtable already in CitationOS stack. SQLite needed for fast local queries on findings/crawls/llm-calls. GitHub Issues nice-to-have for visual board but not authoritative.

**Alternatives considered:** Airtable only (rejected — record limits, slow per-page queries), SQLite only (rejected — no UI for non-engineers), Postgres (deferred to Phase 3).

### ADR-004 — 2026-05-14 — Public surface is subpath exports; no bare-name imports

**Decision:** Every `@aeo/*` package publishes its public API through `"exports": { "./subpath": "./dist/subpath.js" }` entries in `package.json`. There is **no** `index.ts` barrel and **no** `"."`/`main` entry. Consumers always write `import { x } from "@aeo/core/llm/types"`, never `import { x } from "@aeo/core"`.

**Rationale:** This is what `AGENTS.md` §11 ("no barrel files") and `CONVENTIONS.md` ("Direct imports. Tree-shaking matters for the future bundled MCP server.") already mandate. The five `src/index.ts` stubs that existed at the start of the refactor pass (one per package, each just `export const PACKAGE_NAME = "@aeo/..."`) were unused, no consumer imported from them, and they confused depcruise into flagging real cross-package imports as orphans. Drop them.

The codebase already has the helper-pattern alternative for situations where multiple modules want a single import: see `audit/checks/index.ts`, which exports `V1_CHECKS` as a registry array. That is the only legitimate use of an `index.ts` in this tree.

**Alternatives considered:**
  - Keep the stubs and add a real "."-entry barrel: rejected. Direct subpath imports are the documented convention, tree-shake better, and avoid the depcruise orphan-detection noise. Reverting would also reverse PR-13.
  - Keep stubs without "." exports: rejected. The stubs aren't imported anywhere; "unused but compiled" is dead code.

### Conventions reinforced by the May 2026 quality pass

The refactor pass (`docs/REFACTOR-AUDIT.md`) crystallized a few tacit rules into hard ones, all already aligned with `CONVENTIONS.md`:

- **`scanId` must be `ScanId`, never plain `string`.** The branding is load-bearing — `audit-orchestrator` formerly used `as never` to paper over the type mismatch. Six `as` casts came out when `CrawlResult.scanId` and `AuditResult.scanId` were promoted to `ScanId`.
- **No `as unknown as`.** The robots-parser CJS-shape coercion is the cleanest counterexample of what to do instead (union narrow with `typeof`).
- **HTTP responses are zod-parsed at the boundary** (Airtable rows, Google Places responses). Type-assertion-on-raw-JSON is forbidden.
- **`templatesDir`, `findHomePage`, `extractBusinessName`, `enforceBudget`** are the canonical shared helpers; new code reaches for them rather than re-implementing.
- **Hydration markers are owned by `crawl/compare.ts:HYDRATION_MARKERS`.** Any new marker goes there; `crawl/site.ts:mightBeHydrated` delegates.
