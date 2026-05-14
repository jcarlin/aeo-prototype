# AEO Pipeline

CLI that audits an SMB website for AI search visibility and generates the assets to fix what's missing.

**Status:** v1 build (week of 2026-05-14). See `docs/BUILD-PLAN.md` for the 5-day vertical slice.

---

## What it does

```
aeo scan https://acme-plumbing.com --vertical plumber --city "Austin, TX"
```

Produces, in under 3 minutes:

- `out/acme-plumbing.com/<timestamp>/report.html` — a single-file HTML audit you can hand to the SMB
- `out/acme-plumbing.com/<timestamp>/artifacts/robots.txt` — a corrected robots.txt that allows AI search bots
- `out/acme-plumbing.com/<timestamp>/artifacts/schema.jsonld` — JSON-LD structured data for the home page
- An Airtable row tracking the scan through `queued → audited → assets-generated → delivered`

It detects six categories of AEO problems:

1. **AI crawlers blocked** in `robots.txt` (silent invisibility)
2. **JS-only content** (most SMB sites are invisible to single-fetch AI agents)
3. **No structured data** (JSON-LD missing or incomplete)
4. **Broken semantic HTML** (heading hierarchy, landmarks, alt text)
5. **Bloated pages** (exceeding agent context windows)
6. **Missing metadata** (title, description, canonical, OG tags)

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
| 6 audit checks | ✓ | | |
| robots.txt + JSON-LD generation | ✓ | | |
| HTML report | ✓ | | |
| Airtable state | ✓ | | |
| GitHub Issues mirror (optional) | ✓ | | |
| llms.txt / llms-full.txt | | ✓ | |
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
