# AEO Pipeline

CLI that audits an SMB website for AI search visibility and generates the assets to fix what's missing.

**Status:** v1 build (week of 2026-05-14). See `docs/BUILD-PLAN.md` for the 5-day vertical slice.

---

## What it does

```
aeo scan https://acme-plumbing.com --vertical plumber --city "Austin, TX"
```

Produces, in under 3 minutes:

- `out/acme-plumbing.com/<runId>/report.html` — single-file HTML audit you can hand to the SMB
- `out/acme-plumbing.com/<runId>/report.json` + `audit.json` + `manifest.json` — machine-readable mirrors
- `out/acme-plumbing.com/<runId>/artifacts/robots.txt` — corrected robots.txt that allows AI search bots
- `out/acme-plumbing.com/<runId>/artifacts/schema.jsonld` — JSON-LD `@graph` (LocalBusiness + WebSite + Service nodes)
- `out/acme-plumbing.com/<runId>/artifacts/llms.txt` — AI-readable site index (llmstxt.org spec)
- `out/acme-plumbing.com/<runId>/artifacts/remediation.md` — CMS-specific copy-paste instructions
- An Airtable row tracking the scan through `queued → audited → assets-generated → delivered`

It detects six categories of AEO problems (100-point rubric, canonical list in `AGENTS.md` §8):

1. **AI crawlers blocked** in `robots.txt` (10 pts) — silent invisibility
2. **Missing `llms.txt`** (10 pts) — no AI-readable site index at the root
3. **No structured data** (15 pts) — JSON-LD missing or incomplete
4. **Broken semantic HTML / metadata** (15 pts) — heading hierarchy, landmarks, alt text, title, meta description, canonical, OG tags
5. **Bloated or thin pages** (15 pts) — exceeding or undershooting agent context windows
6. **JS-only content** (35 pts) — most SMB sites are invisible to single-fetch AI agents (headline finding)

---

## Quick start

Prerequisites: Node 22 LTS, pnpm 9, an Anthropic API key, an Airtable base.

```bash
git clone <this-repo> aeo-pipeline
cd aeo-pipeline
pnpm install
pnpm exec playwright install chromium
cp .env.example .env.local      # then fill in keys
pnpm build
pnpm exec aeo doctor             # verify environment
pnpm exec aeo scan https://acme-plumbing.com --vertical plumber --city "Austin, TX"
```

Open `out/acme-plumbing.com/<timestamp>/report.html` in any browser.

---

## How it's built

- **TypeScript / Node 22**, ESM, pnpm workspaces
- **Claude Agent SDK** for the orchestrator + audit/generator subagents
- **Playwright** (Chromium) + `undici` for crawl (static-first, render fallback)
- **`cheerio`** + **`@mozilla/readability`** for HTML parsing
- **`js-tiktoken`** for token counting
- **`schema-dts`** for typed JSON-LD authoring
- **`better-sqlite3`** for local state, **Airtable** for workflow state, **GitHub Issues** (optional) for visual board
- **`zod`** for validation everywhere

See `docs/ARCHITECTURE.md` for the rationale on every stack pick.

---

## For Claude Code / AI agents working on this codebase

Read `AGENTS.md` first. It points to the rest of `docs/`.

---

## What's in scope (v1) vs. out (Phase 2+)

| Feature | v1 | Phase 2 | Phase 3 |
|---|:-:|:-:|:-:|
| Single-domain scan | ✓ | | |
| 6 audit checks (100-point rubric) | ✓ | | |
| robots.txt + JSON-LD + llms.txt + remediation generation | ✓ | | |
| HTML report (single-file, inline CSS) | ✓ | | |
| Airtable state (with InMemory fallback) | ✓ | | |
| GitHub Issues mirror (optional, feature-flagged) | ✓ | | |
| Claude Agent SDK orchestrators (thin v1; expanded loop in P2) | scaffolded | ✓ | |
| `llms-full.txt` | | ✓ | |
| Citation simulation (Claude/GPT/Perplexity queries) | | ✓ | |
| Continuous monitoring (weekly re-scan + diff) | | ✓ | |
| Auto-deploy to WordPress / GHL | | ✓ | |
| MCP server | scaffolded | ✓ | |
| Web UI / dashboard | | | ✓ |
| Multi-tenant SaaS | | | ✓ |
| Agency white-label | | | ✓ |
| Billing & auth | | | ✓ |

---

## Privacy

Scan data is stored locally (`~/.aeo-pipeline/state.db`) and in the agency's Airtable base. Generated artifacts go to `./out/`. No client data leaves the agency's infrastructure in v1.

LLM calls (Anthropic API) include page content extracted from the target site, used to generate JSON-LD descriptions and other prose. This is governed by Anthropic's API terms.

---

## License

TBD. Internal use only until decided.
