import { z } from "zod";

export const PlaceSchema = z.object({
  name: z.string(),
  domain: z.string().regex(/^[a-z0-9-]+(\.[a-z0-9-]+)+$/),
  website: z.string().url(),
  city: z.string(),
  vertical: z.string().optional(),
  placeId: z.string().optional(),
});
export type Place = z.infer<typeof PlaceSchema>;

export interface PlacesQuery {
  readonly city: string;
  readonly vertical: string;
  readonly limit?: number;
}

export interface PlacesClient {
  readonly name: string;
  readonly isReal: boolean;
  search(query: PlacesQuery): Promise<readonly Place[]>;
}
