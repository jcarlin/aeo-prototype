# Remediation guide — Shopify

Shopify Liquid is server-rendered by default. If you've migrated to a **Hydrogen** storefront, ensure SSR is enabled on every route — Hydrogen ships SSR but custom deployments sometimes ship SSG/CSR by mistake.

## Action checklist

- [ ] Add **schema.jsonld** via theme.liquid `<head>` section.
- [ ] Edit **robots.txt** via robots.txt.liquid (Shopify supports custom robots.txt as of 2021).
- [ ] Serve **llms.txt** via a Shopify Page.
- [ ] Audit the `<title>` and `<meta description>` templates in your theme.

## Pages crawled: {{pagesCrawled}}
## JS-only %: {{jsOnlyPct}}%
