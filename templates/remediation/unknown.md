# Remediation guide

The audit couldn't identify your CMS with high confidence. Apply the generic checklist below.

## Action checklist

- [ ] Drop **robots.txt** at the site root.
- [ ] Add **schema.jsonld** to the home page `<head>`.
- [ ] Serve **llms.txt** at `/llms.txt`.
- [ ] Fix the semantic-HTML and metadata gaps the audit surfaced.
- [ ] If your pages are JS-rendered, evaluate SSR/SSG migration or prerendering.

## Pages crawled: {{pagesCrawled}}
## JS-only %: {{jsOnlyPct}}%
