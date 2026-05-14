# AEO Pipeline — Open Questions

Decisions that need human input before or during the build. **Surface new questions here as you discover them.** Don't invent answers — pick the lowest-risk default, document it here, and flag for review.

---

## Blocking before Day 1

These need answers before the repo scaffold begins. Default behavior in parentheses if no answer comes back in 24 hours.

### Q1. Airtable base — new or existing?

- The CitationOS doc references existing Airtable tables (`Prospects`, etc.). Do we (a) add a new `Scans` table to the existing CitationOS base, or (b) create a dedicated AEO base?
- **Default (if no answer):** Create a dedicated base `AEO Pipeline`. Easier to delete in the v1 throwaway-prototype spirit.
- **Affects:** `.env.example` (`AIRTABLE_BASE_ID`), Day 1 Task 1.3.

### Q2. GitHub mirror — yes for v1, or defer?

- Partner asked for GitHub Issues as state machine. We've designed it as an optional mirror behind a feature flag. Question: should it be **wired and working on Day 4**, or **scaffolded but disabled** (turned on Phase 2)?
- **Default (if no answer):** Scaffolded but disabled. Wire it Day 4 only if Day 3 finishes early. The vertical slice does not need it to demo.
- **Affects:** Day 4 Task 4.4 scope.

### Q3. Default model — Sonnet 4.5 or Opus 4.7?

- Audit reasoning is straightforward; JSON-LD description generation is short-form. Sonnet is cheaper and faster. Opus is overkill for v1.
- **Default (if no answer):** `claude-sonnet-4-5` (or current Sonnet at build time). Configurable via `MODEL_DEFAULT` env var.
- **Affects:** `.env.example`, cost projections, Day 1 Task 1.1.

### Q4. Anthropic API billing — direct API key, or subscription?

- After June 15, 2026, subscription plans require the separate "Agent SDK credit" pool, which complicates per-scan cost tracking.
- **Default (if no answer):** Direct API key billing. Predictable, easy to track via `llm_calls` table, no surprise rate limits.
- **Affects:** `.env.example`, accounting logic.

---

## Resolve during build week

These don't block but need to be answered by the end of the week, with the answer captured in the relevant doc.

### Q5. How exactly do we frame the "before/after" in the report?

- The PRD says "show-and-tell ready." But we don't have a "before" baseline of actual citation rates in v1 (that's the Phase 2 simulation harness).
- Three options:
  - (a) Show only the **technical** before/after: "Before: site blocks OAI-SearchBot. After: corrected robots.txt allows it." This is what v1 actually delivers.
  - (b) Show a **mock** citation-rate gauge with a disclaimer ("estimated based on technical signals")
  - (c) Defer the citation framing entirely to Phase 2; v1 report is technical-only
- **Recommendation:** (a). Honest, defensible, and the technical fixes are tangible.
- **Affects:** Day 4 Task 4.1 (HTML report design).

### Q6. Pricing tier for the v1 deliverable (informs what the report emphasizes)?

- AEO brief mentions $500 / $1000 / $2500 flat fee tiers. CitationOS doc mentions $297 / $497 entry offers.
- v1 doesn't bill anything, but the report's "next steps" copy reads very differently for a $297 entry offer vs. a $2,500 audit.
- **Default (if no answer):** Write the report copy as if this is a $497–$997 audit. Concrete, actionable, technical. Skip aspirational ROI language.
- **Affects:** Day 4 Task 4.1.

### Q7. ~~Should we include `llms.txt` generation as a stretch goal for Day 5?~~ **RESOLVED — included in v1.**

- Resolved during build week: `llms.txt` is a v1 generator AND a v1 audit check (10 pts each).
- Implementation: deterministic skeleton (URL grouping by section) + LLM-prose per-URL glosses via `prompts/generator-llms-txt.md`.
- The generator self-tests by feeding output through the Day 2 audit check.
- See `packages/core/src/generate/llms-txt.ts` and `packages/core/src/audit/checks/llms-txt.ts`.

### Q8. Do we need to handle authentication-gated SMB sites?

- Some SMBs (especially law firms with client portals) have public marketing pages but also gated content. The audit is for the public side only.
- **Default:** v1 ignores anything behind auth. The crawler returns 401/403 statuses as findings.
- **Affects:** Day 1 Task 1.4 (just document the behavior).

### Q9. Will we hit GDPR or CCPA issues storing scan data without consent?

- The SMB authorized the scan. But we're storing data about *their site*, which may include personal data (staff names, addresses) extracted into JSON-LD.
- **Default for v1:** Treat all scan data as confidential, store locally (SQLite on the laptop) and in the agency's Airtable. Don't share, don't reuse across clients.
- **Phase 3 issue:** Multi-tenant SaaS will need a real DPA. Note in the architecture doc but don't block v1.
- **Affects:** README.md privacy note; nothing else in v1.

### Q10. What happens to a scan if the LLM call fails mid-generation?

- E.g., generating JSON-LD descriptions, Anthropic API returns 5xx.
- Options: (a) fail the whole scan, (b) generate the JSON-LD with empty descriptions, (c) retry with backoff
- **Default:** Retry 3x with exponential backoff (1s, 4s, 16s). After 3 failures, ship the JSON-LD with placeholder descriptions and a `warn` finding noting the LLM failure. Don't fail the scan.
- **Affects:** Day 3 Task 3.3, Day 1 Task 1.1 (ModelProvider implementation).

### Q11. How do we handle a site we can't reach at all (DNS failure, total timeout)?

- Default: capture the error, transition state to `error`, write a minimal "we couldn't reach your site" report, return exit code 2.
- **Affects:** Day 4 Task 4.2 (top-level error handling).

---

## Decided — Phase 2 backlog (not v1)

For reference; do not implement these in week 1.

### D1. Citation simulation harness — which platforms, which prompts?

- Resolved direction: Anthropic, OpenAI (with Search), Google AI Overviews (scrape-based), Perplexity, Bing Copilot — five for the v1 citation product.
- Per-vertical prompt templates: `best <vertical> in <city>`, `emergency <vertical> near <neighborhood>`, `<vertical> reviews <city>`.
- See `docs/PRD.md` Phase 2 section.

### D2. WordPress / GHL deployment

- Resolved direction: WordPress REST API push first (most common SMB CMS), GHL second, everyone else gets an implementation guide.
- Day-after-Phase-2 work.

### D3. Continuous monitoring schedule

- Resolved direction: re-scan every 7 days for retainer clients. Diff against prior; alert on regressions. n8n cron triggers the CLI.
- Phase 2.

### D4. Multi-tenancy

- Resolved direction: deferred to Phase 3. Postgres migration from SQLite, per-tenant API tokens, agency white-label workspaces.
- Phase 3.

---

## How to add a new question

```markdown
### Q<n>. <one-line question>

- Context (2–4 sentences)
- Options if there are several
- **Default (if no answer):** <what we do if nobody decides>
- **Affects:** <which docs / tasks>
```

When answered, move the resolution to the relevant doc (PRD, ARCHITECTURE, RUBRIC) and either delete the question or move it to "Decided."
