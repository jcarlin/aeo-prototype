# Remediation guide — Wix

## Highest-impact fix
{{#if jsOnly}}
Your site runs on **Wix (classic)**, which renders content via JavaScript on the client. AI agents (ChatGPT, Claude, Perplexity) do single-fetch HTTP requests and cannot see JS-rendered content. **The single highest-impact change you can make is migrating to Wix Studio**, which renders content server-side. This typically moves AI-visible content from ~5% to ~95% overnight.
{{else}}
Your Wix site appears to render most content statically — good. Validate by viewing source on the home page (right-click → View page source) and confirming the body text is present.
{{/if}}

## Action checklist

- [ ] Paste the generated **schema.jsonld** into Wix → Site → Settings → SEO Settings → Custom Code, in the `<head>` section. Use a `<script type="application/ld+json">` wrapper.
- [ ] Drop the generated **robots.txt** at `wix.com/site/{site-id}/seo/robots-txt`. Wix supports custom robots.txt as of 2023.
- [ ] Add the generated **llms.txt** via Wix Velo or a custom code injection at the `/llms.txt` route.
- [ ] {{#if jsOnly}}Migrate to **Wix Studio** (free upgrade from classic Wix). Editor → Switch to Wix Studio.{{else}}Confirm your pages are not using Fluid summary blocks that render only client-side.{{/if}}
- [ ] Audit images for missing `alt` attributes in the Wix Editor (Image → Settings → Description).

## Pages crawled: {{pagesCrawled}}
## JS-only %: {{jsOnlyPct}}%
