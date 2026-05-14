# Remediation guide — Squarespace

## Highest-impact fix
Squarespace usually serves static HTML, so AI agents can see your content. The common culprit is **Fluid Engine summary blocks** (carousels, product summaries) that render via JS — replace them with heading/text blocks for canonical content.

## Action checklist

- [ ] Drop **schema.jsonld** in Settings → Advanced → Code Injection → Header, wrapped in a `<script type="application/ld+json">` tag.
- [ ] Add **robots.txt** via Settings → Advanced → Code Injection → Footer (Squarespace doesn't expose direct robots.txt edit; use the official method).
- [ ] Audit summary blocks on key landing pages; replace with static content.
- [ ] Fix any `<title>`/`<meta description>` gaps in Pages → Page Settings → SEO.

## Pages crawled: {{pagesCrawled}}
## JS-only %: {{jsOnlyPct}}%
