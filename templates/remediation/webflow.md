# Remediation guide — Webflow

Webflow exports static HTML by default and is highly AEO-friendly. The remaining wins are structured data and llms.txt.

## Action checklist

- [ ] Add **schema.jsonld** to Project Settings → Custom Code → Head Code, wrapped in a `<script type="application/ld+json">` tag.
- [ ] Serve **robots.txt** via Project Settings → SEO → robots.txt (Webflow supports custom robots.txt).
- [ ] Serve **llms.txt** at `/llms.txt` via a Webflow redirect or a static asset.
- [ ] Run the audit's per-page semantic-HTML report and fix any missing canonicals, OG tags, or thin meta descriptions.

## Pages crawled: {{pagesCrawled}}
## JS-only %: {{jsOnlyPct}}%
