# AEO Pipeline — Premortem

> **Premise.** It is November 2026. The AEO Pipeline shipped on schedule in May, ran for six months, and is now being quietly shelved. This document is the retrospective written *before* it happens, while we still have the build week to spend.
>
> Every failure below is stated in the past tense, as if it already happened. That's deliberate. The job of a premortem is to make near-term failure modes concrete enough that we cannot un-see them.

---

## The five most likely ways it died

1. **The generators were untested and broke on first contact with real sites.** Only `robots-txt` had a unit test. `jsonld`, `llms-txt`, and `remediation` were wired together end-to-end for the first time on Day 4, against three real SMB sites. Three different failure modes surfaced in the first hour. We patched through Day 5 and shipped a brittle demo on Saturday.

2. **The headline finding could not be trusted.** Cloudflare and DataDome block headless Chromium on roughly one in five SMB sites. Empty rendered HTML is indistinguishable from "genuinely JS-only." The 35-point `js-render` check — our differentiated signal — fired false-positive on two of the five demo sites. The Firecrawl fallback had been deferred to Phase 2.

3. **The CLI was the wrong product for the user.** Field-sales agency operators live in spreadsheets and CRM, not terminals. Onboarding (Node 22, pnpm, Playwright install, two API keys, Airtable base schema) consumed half a day of partner time per operator. A web UI was the actual MVP; the CLI was Day 0 of a longer journey nobody funded.

4. **Generated assets were not trustworthy enough to drop in.** The generated `robots.txt` conflicted with the SMB's CDN-level AI-block toggle. The JSON-LD listed services scraped from a year-old page the client had retired. Every artifact needed manual review, killing the per-customer time budget. "Audit + generation + deployment at SMB price" collapsed into "audit + manual rewrite."

5. **Google ate the wedge.** In Q3 2026, a "Make your business visible to AI search" toggle landed in the Google Business Profile free tier. Fixing `robots.txt` and JSON-LD for SMBs became commoditized. The $49–$99/mo Phase 3 retainer model lost its floor before it had a chance to stand on one.

---

## Technical execution failures (the 5-day ship)

### T1. Untested generators broke on first contact

Three of the four generators (`jsonld`, `llms-txt`, `remediation`) had no unit tests. When Task 4.2 wired them together against real sites: `schema-dts` typed objects rejected scraped phone numbers in non-E.164 format; long service lists overflowed the per-call LLM context; Handlebars templates referenced fields the crawler didn't always populate (e.g., a sitemap-less site has no `Sitemap:` URL to inject).

- **Warning signals during build week.** Day 3 ends without `generate-demo.ts` running cleanly against a fixture. Day 3 commits include "WIP" or skip-marker tests. End-of-Day-3 demo is "I'll show it tomorrow."
- **Pre-mortem action.** Add unit tests to Task 3.3, 3.4, 3.5 acceptance criteria — each generator must round-trip through its own audit check on at least one fixture (the `llms-txt` generator already plans this; copy the pattern to `jsonld` via `ajv` validation and to `remediation` via a Markdown lint).

### T2. Claude Agent SDK orchestrators were thin shells

`packages/agents/audit-orchestrator.ts` and `generator-orchestrator.ts` were scaffolded on Day 0 but never validated against the SDK's real tool-use loop. First end-to-end run diverged: the model issued redundant tool calls, looped on a stale finding, or returned no result before the budget guard tripped. Logs were unreadable because we hadn't wired pino → SDK callbacks.

- **Warning signals.** No test file alongside the two orchestrators by end of Day 2. No `query()` invocation in any test. The audit pipeline still callable as pure functions without the agent layer — meaning the agent layer is decorative.
- **Pre-mortem action.** Either commit to the agentic orchestration with a Day-2 integration test against a recorded transcript, or rip the SDK out of the v1 critical path and treat audit + generation as deterministic pipelines that *optionally* delegate to an LLM. Don't ship a vestigial agent layer.

### T3. Playwright bot-detection ate the demo

Cloudflare, DataDome, and Akamai return either a JS challenge or a stripped page to headless Chromium. The PRD says "stealth mode" but `playwright-extra` + `puppeteer-extra-plugin-stealth` is not in the lockfile, and even with it, sophisticated CDNs still detect. Two of the five Day-5 demo sites returned empty rendered HTML; we mis-reported them as "100% invisible to AI."

- **Warning signals.** Day 1 fixture set lacks a Cloudflare-protected site. `renderedFetch` has no detection for "this is a challenge page" (e.g., `<title>Just a moment...</title>`, presence of `cf-browser-verification` cookie).
- **Pre-mortem action.** Add a 4th fixture in `test/fixtures/` for a known CF-protected page. Add a "challenge-page detector" pass in `renderedFetch` that returns a distinct `challenged` status instead of "empty rendered HTML." Pull a Firecrawl fallback ticket from Phase 2 into a Day-5 conditional: if the Day-5 demo sees ≥1 challenged site, ship the fallback.

### T4. Anthropic tool-use returned out-of-schema JSON

`ModelProvider.generate<T>()` uses tool-use mode with a zod-derived JSON Schema. Claude is mostly disciplined, but occasionally returns descriptions just over the 160-char limit, drops required fields when the input is unusually long, or emits stray whitespace in URIs. We had zod throwing on validation failure with no retry, so scans aborted mid-generation with `ZodError` stack traces.

- **Warning signals.** `anthropic-provider.ts` doesn't wrap `generate` in a retry-on-validation-fail. No test exercises the "model returned slightly-wrong JSON" case.
- **Pre-mortem action.** Wrap `generate<T>()` in 1 retry-on-zod-fail with the validation error fed back as a corrective `user` turn. Add a test that uses a mock provider returning out-of-schema output on the first call, valid on the second.

### T5. Re-scan was not byte-stable

PRD success criterion #7 demands byte-for-byte identical artifacts on re-scan. At `temperature: 0`, Claude is *close to* deterministic but not deterministic — outputs drift across model snapshot versions, with prompt-cache state, and with unrelated platform-side changes. The Phase-2 diff-monitoring premise depends on byte-stable re-scans. By month 3, we had to disable the diff alerts because they fired on every re-scan.

- **Warning signals.** No re-scan-equivalence test in Day 4 acceptance. Nobody has actually run `aeo scan` twice on the same domain and `diff`ed the artifact directories.
- **Pre-mortem action.** Reframe criterion #7: "identical findings + identical structured artifacts (`robots.txt`, machine-readable `audit.json`); LLM-generated prose (descriptions, glosses) may drift within zod constraints." Add a test asserting only the structural invariants.

### T6. Fresh-clone install failed

`pnpm install` failed on a partner's MacBook because the lockfile resolved a transitive that didn't ship a darwin-arm64 prebuild. `better-sqlite3` triggered a Node-gyp build that needed Xcode CLT. Playwright Chromium download (~150MB) timed out behind a corporate proxy. The Day-5 demo took 90 minutes to get past `aeo doctor` on the demo machine.

- **Warning signals.** Nobody has done a fresh clone install on a non-author machine. `.nvmrc` not committed. No engines field pinning pnpm major. `aeo doctor` doesn't check disk space or proxy reachability for the Chromium CDN.
- **Pre-mortem action.** Add `.nvmrc` + `packageManager` field in root `package.json`. Add a fresh-clone install test on a clean container (no global node, no pnpm cache) to the Day-5 acceptance. Expand `aeo doctor` to print actionable error messages for the three install gotchas (Node version, native build toolchain, Chromium download).

### T7. The 4-hour Day-5 buffer was 4× too small

Task 5.2 reserves 4 hours for "fix-the-broken-thing." Real broken things took 16. The smoke test suite (5.3) and seed script (5.1) both slipped. We shipped without a per-vertical fixture test, which is what would have caught T1 in the first place.

- **Warning signals.** Day 4 ends with any of: a known failing test, a TODO in a generator, a manual workaround in the demo script.
- **Pre-mortem action.** Promote Task 5.2 from 4 hours to a full day. Cut Task 5.1 (seed script) to a stretch goal — it is not on the demo critical path. Re-order Day 5: smoke tests in the morning, real-site demo at noon, buffer in the afternoon.

---

## Product fit & adoption failures

### P1. The HTML report assumed AI-search literacy

A salesperson handed the report to a plumber. The plumber read "Your site is 87% invisible to AI agents" and asked, "Invisible how? My customers find me on Google fine." The "What this means in plain language" section described the symptom — bots see an empty page — but did not connect to leads, revenue, or competitive position. We had picked OPEN-QUESTIONS Q5a (technical-only framing), which was honest but unsold.

- **Warning signals.** The report template ships without a single dollar figure, customer-count, or before/after image of an actual AI answer.
- **Pre-mortem action.** Resolve Q5 *now*, not "during build week." Stay at Q5a, but require the report to include one estimated dollar number — even a placeholder — converting "87% invisible" into "the average plumber in Austin gets ~3 inbound leads/month from AI-search citations; this site is currently invisible to that channel." Cite the source as "internal estimate based on PRD pricing tier" and update with real data in Phase 2.

### P2. Generated assets weren't trusted enough to drop in

Two failure modes hit on the first three real customers:

1. The generated `robots.txt` allowed `OAI-SearchBot`, but the client's Cloudflare "block AI scrapers" toggle was on. Two layers of contradictory policy; the client's site stayed blocked even after dropping in the file.
2. The JSON-LD listed services extracted from a year-old `/services` page. The client had retired one service six months ago; it now appeared in structured data, served to AI search, and surfaced in citations as a service the business no longer offered.

- **Warning signals.** No CDN-detection step in the crawler. No "extracted facts confirmation" prompt or report section that lists what we found and asks the operator to verify before publishing.
- **Pre-mortem action.** Add a "Verify before publishing" section to the HTML report: every extracted fact (business name, address, phone, hours, services) printed with a checkbox and "If wrong, edit `schema.jsonld` before pasting." Add a `cdn-detect` check to the audit that flags Cloudflare/Akamai/Fastly and tells the operator to check CDN-level bot rules manually. Document the failure mode in `remediation.md`.

### P3. CLI was a non-starter for the agency operator

Target user is "a solo operator or two-person team running a field-sales AEO agency." Real operators in that segment do not have Node 22 installed. They do not have `pnpm`. They have a laptop, a CRM, and a phone. Even with `aeo doctor` guiding setup, the gap between "I want to audit a site" and "the first scan succeeds" was a 4-hour onboarding session per operator.

- **Warning signals.** The five operators we plan to demo to in Day 5 — has any of them actually used a CLI in the last year? We don't know.
- **Pre-mortem action.** Find out *now*: ask one prospective operator to install and run `aeo scan` on a real site, screen-share, time it. If onboarding exceeds 30 minutes, escalate the Phase 3 web UI from "deferred" to "next milestone after v1 demo." This does not change the build week — it changes what we tell partners about what v1 is.

### P4. Technical-only before/after didn't sell

Without a citation-rate baseline, the value proposition was abstract. We told the SMB "after the fix, AI agents can crawl you"; the SMB heard "after the fix, nothing will be observably different to me." Phase 2's citation simulation harness was supposed to fill this gap. We didn't have it for the first three months of customer conversations.

- **Warning signals.** The PRD already names this risk in OPEN-QUESTIONS Q5. The decision is overdue.
- **Pre-mortem action.** Build a 4-hour version of the citation simulation harness on Day 5 if time allows: pick one prompt template per vertical (`"best <vertical> in <city>"`), run it against one of {Anthropic, Perplexity}, capture whether the SMB is mentioned. Even a single query as a baseline is enough to put "this is where you stand today" in the report.

---

## Market & business model failures

### M1. Google bundled AEO into Google Business Profile

In Q3 2026, Google shipped a free "Make your business visible to AI search" toggle in GBP. It rewrote `robots.txt` server-side for GBP-verified businesses, generated basic LocalBusiness JSON-LD from the GBP record, and surfaced it for `Google-Extended` and AI Overviews. The audit fee model lost its floor for the cheapest verticals. SMBs who paid us $497 in May said "Google did this for free in October."

- **Warning signals.** GBP product announcements between now and demo day. Google I/O is usually mid-May; the timing is unfortunate.
- **Pre-mortem action.** Position v1 as the **multi-engine** audit: Google is *one* of five surfaces (Anthropic, OpenAI, Perplexity, Bing, Google). GBP solves one. Lean the report into the four GBP doesn't touch. Add this framing to the PRD positioning section now, before customer conversations begin.

### M2. AEO market didn't materialize at SMB price points

SMBs hire one marketing person, not a stack of tools. The $497–$997 audit had no shelf in the SMB budget — it competed with three months of Google Ads spend. Profound and AthenaHQ moved upmarket to agencies and enterprises; we were stranded in a tier nobody serves because nobody is buying. The agency tier ($499+/mo, Phase 3) had buyers but required SaaS infrastructure we didn't have.

- **Warning signals.** None of the five Day-5 demo prospects converts to a paid audit within 30 days.
- **Pre-mortem action.** Out of scope for the build week, but: write a one-page customer-development plan to run during Phase 2. "Sell five $497 audits before writing the first line of Phase 2 code." If the audits don't sell, the prototype is the deliverable and we save the engineering investment.

### M3. AI-search citation traffic stayed under 1%

The whole thesis depends on "AI search will be a meaningful channel for SMBs." If it stays at 0.5% of organic traffic, no SMB will pay to optimize for it. Six months of customer data showed AI-referred sessions in single digits per month for plumbers; the audit was correct but irrelevant.

- **Warning signals.** Public data on AI-search traffic share. We're not tracking this.
- **Pre-mortem action.** Add a "market signal" review to the OPEN-QUESTIONS doc: monthly check on public AI-search traffic data (SparkToro, SimilarWeb, Ahrefs surveys). If the metric is flat or shrinking three months in, the v1 prototype stays a prototype.

### M4. Bigger players ate the audit tier

Ahrefs, SEMrush, and Screaming Frog shipped AEO modules in 2026. A vertical SMB tool couldn't compete on breadth, brand trust, or sales reach. By Q4, every agency had Screaming Frog and ran an AEO audit as a free upsell.

- **Warning signals.** Competitor announcements. Watch Screaming Frog release notes specifically — they ship fast.
- **Pre-mortem action.** Out of scope for the build week. Note the risk in PRD §"Phase 3" and revisit at Phase 2 kickoff.

---

## Operations & cost failures

### O1. Real cost per scan exceeded the $0.50 budget

A plumber with 17 services triggered 17 service-description LLM calls plus 25 `llms.txt` per-URL glosses plus the JSON-LD wrapper call plus a retry on each that hit a zod-validation fail. Real cost on the median scan: $1.20. At an operator's expected volume (50 scans/week), the API margin disappeared and the per-scan budget exception fired more often than not.

- **Warning signals.** Cost-tracking constants in `pricing.ts` are stale or guessed. Nobody has run the budget guard against a service-heavy fixture.
- **Pre-mortem action.** Batch service-description generation into one LLM call returning an array, not one call per service. Cap the llms.txt prose call at 10 URLs per request and batch across multiple calls only if the page count justifies it. Add a budget-guard test that runs a synthetic 30-service scan and asserts cost stays under $0.50.

### O2. Airtable schema drifted

The agency operator added two columns ("client status," "next contact date") to the `Scans` table by hand. Our typed reads expected the v1 shape and threw on the extra fields' interaction with `selectAll()` pagination — specifically, the Airtable SDK returns extras silently but our zod parse on read failed. Half the bulk-scan runs failed with cryptic errors that pointed at our code, not at the schema drift.

- **Warning signals.** `airtable.ts` validates schema only in `doctor`, not on every read. `.passthrough()` is missing from the relevant zod schemas.
- **Pre-mortem action.** Use `.passthrough()` on Airtable record schemas so unknown fields are ignored, not rejected. Document the v1 required-fields list in `SCHEMAS.md`. Keep schema validation in `doctor` to *advise* operators if they've removed required fields, but don't block reads on extra fields.

### O3. State diverged between SQLite and Airtable

An Airtable write hit the 5-req/sec rate limit during a bulk scan and returned a 429. SQLite was already at `audited`. Retry logic was on the design board but not in Day 1's `airtable.ts`. A subsequent re-run of the same scan saw a missing Airtable row, created a new one, and produced duplicate Airtable records for what was logically one scan. "Does this scan exist?" became ambiguous.

- **Warning signals.** `airtable.ts` does not implement the per-base write queue described in Task 1.3. No 429 handling. No idempotency key.
- **Pre-mortem action.** Implement the 5-req/sec write queue with exponential backoff for 429s. Use the SQLite `scan_id` as an idempotency key — `createScan` checks Airtable for an existing row with that `scan_id` field before creating. Add a test that simulates 429 and asserts the queue retries.

### O4. API key leaked via a customer screenshare

The operator demoed `aeo doctor` on a customer's machine. The doctor output printed "Anthropic API key: `sk-ant-...abc` ✓" with a half-redacted key — enough prefix and suffix that the key could be reassembled with a few guesses. The customer's screen recording was uploaded to YouTube. Two days of unattributed API charges fired before we noticed.

- **Warning signals.** `doctor` prints any portion of the API key to stdout. No documented rotation procedure.
- **Pre-mortem action.** `doctor` prints `Anthropic API key: present ✓` or `missing ✗` — never any portion of the key itself. Add a `README.md` paragraph on rotation: where to revoke, how to update `.env.local`, what `aeo doctor` should report afterward.

### O5. SQLite corruption took out a week of state

`~/.aeo-pipeline/state.db` was truncated when the operator's laptop hard-crashed mid-write during a bulk scan. Airtable still had scan rows but the technical detail — `findings`, `llm_calls` rows, artifact hashes — was gone. The local `out/` artifact directories survived, but the index linking them to scans did not.

- **Warning signals.** No backup strategy documented. `better-sqlite3` opens the DB without WAL mode (which is more crash-resistant than the default rollback journal).
- **Pre-mortem action.** Open SQLite in WAL mode (`db.pragma('journal_mode = WAL')`). Document a one-line `cp ~/.aeo-pipeline/state.db ~/.aeo-pipeline/state.db.bak` backup pattern in the README and consider adding `aeo backup` as a trivial command. Treat artifacts on disk as the source of truth; treat SQLite as a rebuildable index.

---

## Early warning checklist

Watch for these during the remaining build days. Each is a leading indicator that one of the failures above is incubating.

- [ ] **End of Day 2.** All six audit checks have at least one test asserting `pass`, `warn`, and `fail` on real fixture inputs. If any check has only a stub test, T1's relatives are coming.
- [ ] **End of Day 3.** Each of the four generators has a unit test that round-trips through the corresponding audit check (or `ajv`/Markdown lint where no check exists). `generate-demo.ts` runs cleanly against a fixture audit output.
- [ ] **End of Day 3.** The two agent orchestrators either have an integration test or are explicitly excised from the v1 critical path. Decide; don't carry a vestigial layer.
- [ ] **Mid-Day 4.** `aeo scan` runs end-to-end on at least one fixture site producing all eight required output files (PRD §"Success criteria" #3). If this slips past mid-day, Day 5 buffer is already too short.
- [ ] **End of Day 4.** Three real SMB sites tested, including at least one on a CDN known to challenge headless browsers. Bot-detection misclassification surfaced.
- [ ] **End of Day 4.** Fresh-clone install verified on a non-author machine. Lockfile, `.nvmrc`, native deps, Playwright Chromium all clean.
- [ ] **Day 5 morning.** One prospective operator does the install + first scan with screenshare. Time it. If it takes more than 30 minutes, the CLI-vs-UI question is urgent.
- [ ] **Day 5 morning.** Re-scan an already-scanned site. Diff the artifacts directories. Identify which files genuinely drift (LLM prose) versus which should be byte-stable (structured artifacts). Adjust PRD criterion #7 to match reality.
- [ ] **Day 5 afternoon.** All five demo sites complete. If any return mis-classified empty rendered HTML, decide whether to pull Firecrawl fallback in or ship with a known-bad signal.

---

## Pre-mortem actions (prioritized)

These are the concrete moves recommended by this premortem, ranked by leverage. Each maps to a specific edit in an existing file — no floating recommendations.

1. **Add an integration-test acceptance to `BUILD-PLAN.md` Task 4.2.** End-to-end run against three recorded fixture sites (static WordPress, JS-only Wix, CDN-challenged) producing all eight required output files. Must pass before Task 4.4 (GitHub mirror) starts.
2. **Add `passthrough()` + zod retry wrapper to `BUILD-PLAN.md` Task 1.1.** `generate<T>()` retries once on zod-validation failure, feeding the validation error back as a corrective `user` turn. Test with a mock returning out-of-schema output on the first call.
3. **Expand `aeo doctor` (Task 4.3) with three checks.** (a) Chromium download reachability (HEAD against the CDN). (b) End-to-end smoke against a built-in fixture (catches T1/T2 without consuming real API quota). (c) Native-build toolchain present on first install (gcc/clang/MSVC).
4. **Resolve OPEN-QUESTIONS Q5 explicitly now**, with a one-line dollar-figure requirement added to the HTML report template. Stay at Q5a, but require the report to convert "X% invisible" into "estimated $/leads context" using PRD pricing tier as a placeholder until Phase 2 data arrives.
5. **Add unit tests to BUILD-PLAN.md Tasks 3.3, 3.4, 3.5.** Each generator round-trips through its audit check (or `ajv` for JSON-LD, Markdown lint for remediation). Promote from "Notes" to "Acceptance."
6. **Reframe PRD success criterion #7.** "Identical findings + identical structured artifacts (`robots.txt`, machine-readable `audit.json`, manifest hashes for structured assets); LLM-generated prose may drift within zod constraints." Add a test asserting only the structural invariants.
7. **Implement the per-base Airtable write queue and 429 retry** (already in Task 1.3 notes; promote to acceptance, not "rate-limit handling"). Use SQLite `scan_id` as idempotency key on `createScan`.
8. **Open SQLite in WAL mode and add a "verify before publishing" section to the HTML report** with checkbox-style fact verification for each extracted entity.
9. **Add `.nvmrc` and `packageManager` to root `package.json`.** Add a fresh-clone install test to Day 5 acceptance. Expand Task 5.2 buffer from 4 hours to a full day; cut Task 5.1 (seed script) to a stretch goal.
10. **Redact API keys in `doctor` output.** Print presence, not prefix. Add a `README.md` rotation paragraph.
11. **One conditional Phase-2 pull: Firecrawl fallback.** If the Day-5 demo sees ≥1 challenged site, the fallback ticket is the highest-priority Phase-2 item. Otherwise, defer.
12. **One conditional Phase-2 pull: 4-hour citation-simulation harness.** If Day 5 finishes ahead of schedule, ship a single-query baseline against one engine per vertical. Even one data point closes the M3 narrative.

The first nine are buildable inside the remaining week without expanding scope. The last three are decision points for the end of the week.

---

## Closing question

If we read this document on Friday afternoon and changed nothing about the next four days, would the November retrospective still surprise us?

The honest answer is no. We have written down the failures we can see. The remaining job is to spend each day's first hour on the warning signals above, and make sure none of these become past tense.
