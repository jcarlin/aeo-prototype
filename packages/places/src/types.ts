import { z } from "zod";

/**
 * One SMB returned by `PlacesClient.search`. `domain` is the bare hostname
 * (no scheme) extracted from `website`; the seed CLI feeds it directly to
 * `StateStore.createScan({domain, vertical, city})`.
 */
export const PlaceSchema = z.object({
  name: z.string(),
  domain: z.string().regex(/^[a-z0-9-]+(\.[a-z0-9-]+)+$/),
  website: z.string().url(),
  city: z.string(),
  vertical: z.string().optional(),
  placeId: z.string().optional(),
});
export type Place = z.infer<typeof PlaceSchema>;

/** Search input. `vertical` is the AEO `Vertical` enum stringified. */
export interface PlacesQuery {
  readonly city: string;
  readonly vertical: string;
  readonly limit?: number;
}

/**
 * Source of SMB candidates for the `aeo seed` command. Two
 * implementations: `GooglePlacesClient` (real) and
 * `InMemoryPlacesClient` (fixtures for tests / offline runs).
 */
export interface PlacesClient {
  readonly name: string;
  readonly isReal: boolean;
  search(query: PlacesQuery): Promise<readonly Place[]>;
}
