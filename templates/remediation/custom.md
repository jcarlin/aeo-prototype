# Remediation guide — Custom site

Your site doesn't match a known CMS fingerprint, so this guide is generic. {{#if jsOnly}}Most custom-stack visibility problems come from React/Vue/Angular SPAs that don't render server-side.{{else}}Your site renders content statically — good.{{/if}}

## If your site is JS-only (SPA)
- **Best**: migrate to an SSR/SSG framework (Next.js, Astro, Nuxt, SvelteKit).
- **Medium**: add a prerendering service (Prerender.io, DataJelly) — $25–$100/mo, no code changes.
- **Worst**: DIY Puppeteer prerender pipeline.

## Action checklist

- [ ] Drop **robots.txt** at the site root.
- [ ] Add **schema.jsonld** to the `<head>` of every page (or at least the home + service pages).
- [ ] Serve **llms.txt** at `/llms.txt`.
- [ ] Fix the semantic-HTML and metadata issues the audit surfaced.

## Pages crawled: {{pagesCrawled}}
## JS-only %: {{jsOnlyPct}}%
