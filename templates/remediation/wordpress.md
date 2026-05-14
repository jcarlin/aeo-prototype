# Remediation guide — WordPress

## Highest-impact fix
{{#if jsOnly}}
WordPress is server-rendered by default, so a JS-only diagnosis usually means a **page builder** (Elementor, Divi, Beaver Builder) is rendering content client-side. Switch the affected widgets to static-HTML mode, or use the builder's "Render in HTML" option.
{{else}}
Your WordPress site is largely AI-visible. The remaining wins are structured data and metadata polish.
{{/if}}

## Action checklist

- [ ] Drop **robots.txt** at the site root via FTP / SFTP, or use a plugin like Yoast SEO → Tools → File editor.
- [ ] Add **schema.jsonld** via a JSON-LD plugin (Yoast SEO, RankMath, or Schema Pro) — paste the generated graph into the LocalBusiness section.
- [ ] Serve **llms.txt** at `/llms.txt` via a `.htaccess` rule or a code snippet plugin.
- [ ] If using a page builder, audit dynamic widgets and convert canonical content to static blocks.
- [ ] Install Yoast SEO or RankMath to fix `<title>` and `<meta description>` gaps surfaced in the audit.

## Pages crawled: {{pagesCrawled}}
## JS-only %: {{jsOnlyPct}}%
