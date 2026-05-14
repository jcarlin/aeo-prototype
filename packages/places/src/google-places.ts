import type { Place, PlacesClient, PlacesQuery } from "./types.js";

export interface GooglePlacesClientOptions {
  readonly apiKey: string;
}

interface PlaceApiResult {
  readonly displayName?: { text?: string };
  readonly websiteUri?: string;
  readonly formattedAddress?: string;
  readonly id?: string;
}

interface PlacesSearchResponse {
  readonly places?: readonly PlaceApiResult[];
}

/**
 * Google Places API v1 (the New, recommended over the legacy Places API).
 * Endpoint: https://places.googleapis.com/v1/places:searchText
 */
export class GooglePlacesClient implements PlacesClient {
  readonly name = "google-places";
  readonly isReal = true;

  constructor(private readonly opts: GooglePlacesClientOptions) {}

  async search(query: PlacesQuery): Promise<readonly Place[]> {
    const text = `${query.vertical} in ${query.city}`;
    const res = await fetch("https://places.googleapis.com/v1/places:searchText", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Goog-Api-Key": this.opts.apiKey,
        "X-Goog-FieldMask":
          "places.displayName,places.websiteUri,places.formattedAddress,places.id",
      },
      body: JSON.stringify({ textQuery: text, pageSize: query.limit ?? 10 }),
    });
    if (!res.ok) {
      throw new Error(`Google Places search failed: ${res.status} ${res.statusText}`);
    }
    const data = (await res.json()) as PlacesSearchResponse;
    const places = data.places ?? [];
    const out: Place[] = [];
    for (const p of places) {
      const website = p.websiteUri;
      const name = p.displayName?.text;
      if (!website || !name) continue;
      let domain: string;
      try {
        domain = new URL(website).hostname.toLowerCase().replace(/^www\./, "");
      } catch {
        continue;
      }
      out.push({
        name,
        domain,
        website,
        city: query.city,
        vertical: query.vertical,
        ...(p.id ? { placeId: p.id } : {}),
      });
    }
    return out;
  }
}
