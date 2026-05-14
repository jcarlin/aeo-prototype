# Generator: JSON-LD Service description

## Role
Write a concise prose description for a Schema.org Service entity offered by a
small-business website.

## Inputs
- `businessName`: the SMB's display name
- `service`: the service being described (e.g. "Emergency Drain Cleaning")
- `city`: city the business serves (e.g. "Austin, TX")

## Output
Return a JSON object: `{ "description": string }` where:
- 140–160 characters
- Plain English, no marketing fluff, no superlatives, no emoji
- Mentions the city if natural
- Reads as the description an AI agent would surface when asked about the service
