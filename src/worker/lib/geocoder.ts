import type { Env } from "../env";

/** A place found by the search, from NOHIVO's own places or from the map provider. */
export interface PlaceResult {
  /** "nohivo:<uuid>" for NOHIVO's places, "<provider>:<id>" otherwise. */
  id: string;
  source: "nohivo" | "provider";
  name: string;
  /** Quartier. */
  district: string | null;
  /** Arrondissement. */
  area: string | null;
  city: string | null;
  kind: string;
  lat: number;
  lng: number;
}

/**
 * Results of a server-side map provider. Google Places is called from the browser instead (Maps JavaScript API,
 * key restricted to the site: see src/web/lib/googleMaps.ts), so the server only searches NOHIVO's own places.
 */
export async function searchProvider(_env: Env, _query: { q: string; country: string; near?: { lat: number; lng: number } }): Promise<PlaceResult[]> {
  return [];
}
