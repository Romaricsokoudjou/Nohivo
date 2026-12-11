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
 * Results of the map provider. No provider is configured yet: the choice (and its key, kept as a
 * Cloudflare secret) belongs to the owner. Until then only NOHIVO's own places are searched.
 */
export async function searchProvider(_env: Env, _query: { q: string; country: string; near?: { lat: number; lng: number } }): Promise<PlaceResult[]> {
  return [];
}
