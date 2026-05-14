# AEO Pipeline — Code Conventions

Rules are enforced via TypeScript strict mode, ESLint, and review. Where a rule is mechanical, prefer to make it a lint rule.

---

## TypeScript

### Compiler options

`tsconfig.base.json` extends to each package's `tsconfig.json`:

```json
{
  "compilerOptions": {
    "target": "ES2023",
    "module": "NodeNext",
    "moduleResolution": "NodeNext",
    "lib": ["ES2023"],
    "strict": true,
    "noUncheckedIndexedAccess": true,
    "exactOptionalPropertyTypes": true,
    "noImplicitOverride": true,
    "noFallthroughCasesInSwitch": true,
    "noPropertyAccessFromIndexSignature": true,
    "isolatedModules": true,
    "esModuleInterop": true,
    "resolveJsonModule": true,
    "skipLibCheck": true,
    "forceConsistentCasingInFileNames": true,
    "declaration": true,
    "declarationMap": true,
    "sourceMap": true,
    "composite": true
  }
}
```

### Forbidden

- **`any`** — use `unknown` and narrow, or define the type. No exceptions.
- **`as` outside parsing boundaries** — the only places `as` is allowed: zod parsers, `JSON.parse` results being immediately validated, DOM extraction where the type is known statically. `as unknown as T` is a bug 100% of the time.
- **Non-null assertions (`!`)** — use a defensive check + meaningful error. The `!` operator silently masks logic errors.
- **`Object.assign({}, ...)`** — use object spread.
- **`enum`** — use `as const` objects or zod enums. TypeScript enums have subtle codegen issues with ESM.

### Required

- **Explicit return types** on every exported function (helps with API stability)
- **Named exports** only — no default exports except for the default `AuditCheck` in `audit/checks/*.ts` (registry pattern) and the `vitest.config.ts` framework requirement
- **`readonly`** on every interface field that doesn't legitimately mutate
- **Branded types** for IDs to prevent mixing — `type ScanId = string & { readonly __brand: "ScanId" }`. **`CrawlResult.scanId`, `AuditResult.scanId`, etc. must use the brand, not plain `string`** — the brand is load-bearing, and `as ScanId` / `as never` casts are tells of a missing brand somewhere upstream.
- **JSDoc on every cross-package export** — anything declared in a `package.json` `exports` subpath gets a short docstring describing the contract (not the implementation). See `packages/core/src/types/scan.ts` for the model.
- **Public surface is subpath exports** — every `@aeo/*` package declares its public surface via `"exports": { "./subpath": "./dist/subpath.js" }`. No barrel `index.ts`, no bare-name imports (`import { x } from "@aeo/core"` is wrong; `import { x } from "@aeo/core/llm/types"` is right). See ARCHITECTURE.md ADR-004. The one exception is `audit/checks/index.ts`, which is a registry of the audit checks, not a barrel.

### Shared helpers (reach for these, don't reinvent)

When you need any of the following, use the existing helper:

- **Find the home page in a crawl** → `@aeo/core/crawl/find-home` (`findHomePage`).
- **Resolve a templates dir** → `@aeo/core/generate/templates-dir` (`templatesDir("robots-txt")` etc.).
- **Extract a business name from a crawled home page** → `@aeo/core/generate/business-name` (`extractBusinessName`).
- **Enforce per-scan LLM budget** → `@aeo/core/llm/budget` (`enforceBudget(provider, scanId, budgetUsd)`).
- **Best-effort mirror write** → the `runMirror` helper at the top of `packages/state/src/multiplex.ts`.
- **Hydration markers** → `HYDRATION_MARKERS` exported from `@aeo/core/crawl/compare`. Don't write a second list.

If you find yourself re-implementing any of these, the answer is almost always "import from the helper module instead."

---

## File and module layout

### Naming

- **Files**: kebab-case (`audit-runner.ts`, `robots-ai.ts`)
- **Directories**: kebab-case (`packages/core/src/ai-bots/`)
- **Types and classes**: PascalCase (`AuditCheck`, `AnthropicModelProvider`)
- **Functions and variables**: camelCase (`runAudit`, `staticFetch`)
- **Constants**: SCREAMING_SNAKE (`MODEL_DEFAULT`, `MAX_PAGES_PER_SCAN`)
- **zod schemas**: PascalCase with `Schema` suffix (`ScanInputSchema`)
- **Branded type aliases**: PascalCase (`ScanId`, `Url`)

### Size

- **Files**: soft limit 300 lines including imports. Files at 250+ are a refactor candidate.
- **Functions**: soft limit 50 lines. Functions at 40+ are a refactor candidate.
- **Cyclomatic complexity**: lint rule cap at 10.

### Imports

- ESM only. Relative imports include `.js` extension (TypeScript ESM convention) — yes, even when importing a `.ts` file:
  ```ts
  import { runAudit } from "./audit/runner.js";  // ← .js, not .ts
  ```
- No barrel exports (`index.ts` re-exporting everything). Import from the specific file. Exception: registry-pattern `audit/checks/index.ts` because the registry needs all-checks-as-list.
- Third-party imports come first, then absolute internal, then relative. Blank line between groups.

---

## Error handling

### Throw, don't return

```ts
// ✅ Good
function parseScanInput(raw: unknown): ScanInput {
  return ScanInputSchema.parse(raw);   // throws ZodError on failure
}

// ❌ Bad
function parseScanInput(raw: unknown): ScanInput | null {
  const result = ScanInputSchema.safeParse(raw);
  return result.success ? result.data : null;
}
```

The exception is when failure is part of normal control flow (e.g., `findByState` returning empty array), in which case **return the empty/null case explicitly typed**.

### Error classes for known failure modes

```ts
// packages/core/src/errors.ts
export class CrawlError extends Error {
  constructor(message: string, public readonly url: string, public readonly cause?: unknown) {
    super(message);
    this.name = "CrawlError";
  }
}

export class AuditError extends Error { /* ... */ }
export class GenerationError extends Error { /* ... */ }
export class StateStoreError extends Error { /* ... */ }
export class LlmError extends Error {
  constructor(message: string, public readonly model: string, public readonly cause?: unknown) {
    super(message);
    this.name = "LlmError";
  }
}
```

Wrap third-party errors at the boundary so callers can `instanceof CrawlError` rather than introspect Playwright/undici internals.

### CLI is the catch boundary

`packages/cli/src/index.ts` has a top-level try/catch. Library code never catches and silently continues. Library code never calls `process.exit`.

---

## Logging

### Logger setup

```ts
// packages/core/src/observability/logger.ts
import pino from "pino";

export const logger = pino({
  level: process.env["LOG_LEVEL"] ?? "info",
  transport: process.env["NODE_ENV"] !== "production"
    ? { target: "pino-pretty", options: { colorize: true } }
    : undefined,
  base: { service: "aeo-pipeline" },
});
```

### Usage

```ts
// ✅ Structured, child loggers per scan
const log = logger.child({ scanId, domain });
log.info({ pagesCount: 25 }, "starting crawl");
log.warn({ url, statusCode }, "page returned non-200");
log.error({ err }, "crawl failed");

// ❌ String concatenation, untyped
logger.info(`Starting crawl of ${domain} with 25 pages`);
```

### Levels

- `trace`: per-request HTTP details — only when debugging
- `debug`: step boundaries, decisions ("static fetch sufficient, skipping render")
- `info`: scan-level milestones ("audit complete, score 32")
- `warn`: unexpected but recoverable (page returned 404, retrying)
- `error`: unrecoverable failure
- `fatal`: process can't continue

`console.log` is banned in library code. In `packages/cli/`, use it freely for human-facing output (progress, results) — that's the CLI's job.

---

## Validation with zod

### At every external boundary

- CLI args → `ScanInputSchema.parse(argv)`
- Env vars → `EnvSchema.parse(process.env)` at boot
- File reads → `z.parse(JSON.parse(fileContents))`
- HTTP responses (when JSON) → schema parse
- LLM tool outputs → schema parse (the Anthropic SDK's `tool_use` mode supports this directly)

### Patterns

```ts
// Define once, infer the type
export const ScanInputSchema = z.object({
  domain: z.string().regex(/^[a-z0-9-]+(\.[a-z0-9-]+)+$/),
  vertical: VerticalSchema,
  city: z.string().min(1),
});
export type ScanInput = z.infer<typeof ScanInputSchema>;

// Compose, don't duplicate
export const ScanRecordSchema = ScanInputSchema.extend({
  id: z.string(),
  state: ScanStateSchema,
  // ...
});
```

### Env var schema

```ts
// packages/cli/src/env.ts
import { z } from "zod";

const EnvSchema = z.object({
  ANTHROPIC_API_KEY: z.string().startsWith("sk-ant-"),
  MODEL_DEFAULT: z.string().default("claude-sonnet-4-5"),
  AIRTABLE_API_KEY: z.string().startsWith("pat"),
  AIRTABLE_BASE_ID: z.string().startsWith("app"),
  GITHUB_MIRROR_ENABLED: z.enum(["true", "false"]).default("false").transform((s) => s === "true"),
  // ... etc
});

export const env = EnvSchema.parse(process.env);
```

Validates at boot. Bad env → process exits with a clear error before any work starts.

---

## Testing with vitest

### Layout

- Unit tests colocated as `*.test.ts` next to the file they test
- Integration tests in `test/integration/` at the workspace root
- Fixtures in `test/fixtures/` — real captured SMB HTML files (sanitized)

### What to test

- **Every audit check**: at least 2 fixtures (one pass, one fail) per check
- **Every asset generator**: snapshot tests against canonical inputs
- **Crawl strategy**: mock undici and Playwright; assert decision logic, not network calls
- **State store**: against a test Airtable base, with cleanup hooks
- **LLM provider**: mock the SDK; assert the schema validation, the cost recording, the error wrapping

### What NOT to test

- Third-party libraries (assume Playwright works)
- Trivial getters
- Glue code that just wires functions together (covered by integration tests)

### Snapshot tests

Use sparingly. Snapshots are great for generated artifacts (robots.txt, JSON-LD output) where any change is intentional and worth reviewing. Avoid for prose text.

```ts
import { describe, it, expect } from "vitest";
import { generateRobotsTxt } from "./robots-txt.js";

describe("generateRobotsTxt", () => {
  it("matches snapshot for default plumber input", () => {
    const result = generateRobotsTxt({ domain: "acme-plumbing.com", trainingOptOut: true });
    expect(result.content).toMatchInlineSnapshot();
  });
});
```

### No network in tests

Tests must not hit live external services. Mock at the boundary. Use `nock` or a local Express stub for HTTP. Use a recorded Playwright trace for browser tests if absolutely needed (otherwise mock the page object).

---

## Git workflow

### Branches

- `main` is always green (CI passes)
- Feature branches: `feat/<short-description>` or `fix/<short-description>`
- Squash merge to `main`

### Commits

Conventional Commits format:

```
<type>(<scope>): <subject>

<body — optional>

<footer — optional>
```

Types: `feat`, `fix`, `chore`, `docs`, `refactor`, `test`, `perf`, `style`.

Scopes mirror packages: `core`, `cli`, `agents`, `state`, `mcp-server`, or cross-cutting `repo`.

Examples:
- `feat(core): add robots-ai audit check`
- `fix(crawl): handle gzipped sitemap responses`
- `docs(rubric): document jsonld scoring`
- `refactor(state): extract Airtable rate-limit queue`

One concern per commit. If the diff has two unrelated changes, split it.

### Pull requests

For solo work: not required. Just push to `main` after CI passes locally.

For two-person work: open a PR. Reviewer focuses on:
1. Does it match the spec in `docs/`?
2. Are the types honest?
3. Are there tests for the new behavior?
4. Is `docs/OPEN-QUESTIONS.md` updated if relevant?

---

## Security & secrets

- `.env.local` is git-ignored. Never commit secrets.
- API keys come from `process.env`, validated by zod.
- The Anthropic SDK respects `ANTHROPIC_API_KEY` by default; do not pass it explicitly.
- The Airtable client takes the API key in its constructor; pass via env, not config files.
- Generated artifacts (`out/`) are git-ignored — they contain client data.
- The SQLite file (`~/.aeo-pipeline/state.db`) lives outside the repo — it contains client data.
- If a client logo or asset is captured during a crawl, treat it as **client confidential**. Don't commit fixtures with real client data unless you have explicit permission.

---

## Performance budgets

These are soft targets; failing them is a discussion, not an outage.

- **`aeo doctor`**: < 5 seconds wall clock
- **`aeo scan`** for 25 pages: < 3 minutes wall clock
- **Single audit check**: < 1 second per page (most are pure functions; should be < 100ms)
- **Robots.txt fetch**: < 5 seconds
- **Playwright render**: < 30 seconds per page; failure is itself a finding
- **HTML report render**: < 1 second
- **Token consumption per scan (LLM)**: < $0.10 in v1 (one JSON-LD description call; verify with `llm_calls` table)

If a scan exceeds budget, investigate before scaling. Token budgets matter — citation simulation in Phase 2 will be the cost driver, not v1 audits.
