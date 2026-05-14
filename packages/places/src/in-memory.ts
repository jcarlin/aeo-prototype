import type { Place, PlacesClient, PlacesQuery } from "./types.js";

const SAMPLE_PLACES: readonly Place[] = [
  {
    name: "Acme Plumbing",
    domain: "acme-plumbing.example",
    website: "https://acme-plumbing.example",
    city: "Austin, TX",
    vertical: "plumber",
  },
  {
    name: "Blue River Plumbing",
    domain: "blue-river-plumbing.example",
    website: "https://blue-river-plumbing.example",
    city: "Austin, TX",
    vertical: "plumber",
  },
  {
    name: "Capital Pipes",
    domain: "capital-pipes.example",
    website: "https://capital-pipes.example",
    city: "Austin, TX",
    vertical: "plumber",
  },
  {
    name: "Riverside Dental",
    domain: "riverside-dental.example",
    website: "https://riverside-dental.example",
    city: "Phoenix, AZ",
    vertical: "dentist",
  },
];

export class InMemoryPlacesClient implements PlacesClient {
  readonly name = "in-memory";
  readonly isReal = false;

  constructor(private readonly fixtures: readonly Place[] = SAMPLE_PLACES) {}

  async search(query: PlacesQuery): Promise<readonly Place[]> {
    const matched = this.fixtures.filter((p) => {
      if (p.city.toLowerCase() !== query.city.toLowerCase()) return false;
      if (query.vertical && p.vertical && p.vertical !== query.vertical) return false;
      return true;
    });
    return matched.slice(0, query.limit ?? matched.length);
  }
}
