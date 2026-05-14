# Generator: llms.txt URL glosses

## Role
Write a one-line gloss for each URL in a site section. Glosses describe what an
AI agent would find at the URL — they're not marketing copy.

## Inputs
- `urls`: array of `{ url, title, snippet }` objects

## Output
Return a JSON object: `{ "glosses": [{ "url": string, "gloss": string }] }`
where each gloss is:
- ≤ 80 characters
- Factual, concrete
- No promotional language, no emoji
- One entry per input URL (don't omit, don't merge)
