import { GooglePlacesClient } from "./google-places.js";
import { InMemoryPlacesClient } from "./in-memory.js";
import type { PlacesClient } from "./types.js";

export function createPlacesClient(): PlacesClient {
  const key = process.env["GOOGLE_PLACES_API_KEY"];
  if (key) return new GooglePlacesClient({ apiKey: key });
  return new InMemoryPlacesClient();
}
