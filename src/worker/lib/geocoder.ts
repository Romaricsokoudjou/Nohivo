import type { Env } from "../env";

/** A place found by the search, from NOHIVO's own places or from the map provider. */
export interface PlaceResult {
  /** "nohivo:<uuid>" for NOHIVO's places, "geoapify:<id>" for the provider. */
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

/* eslint-disable @typescript-eslint/no-explicit-any */
const KIND: Record<string, string> = { amenity: "etablissement", street: "rue", suburb: "quartier", district: "quartier", city: "quartier", building: "etablissement" };

/** Geoapify autocomplete answer (json or geojson) to places; entries without a name or position are dropped. */
export function mapGeoapify(data: any): PlaceResult[] {
  const rows: any[] = data?.results ?? data?.features?.map((f: any) => f.properties) ?? [];
  const out: PlaceResult[] = [];
  for (const r of rows) {
    const name = r.name ?? r.address_line1;
    const lat = Number(r.lat);
    const lng = Number(r.lon);
    if (!name || !Number.isFinite(lat) || !Number.isFinite(lng)) continue;
    const district = r.suburb ?? r.district ?? r.neighbourhood ?? r.quarter ?? null;
    const area = r.municipality ?? r.county ?? null;
    out.push({
      id: `geoapify:${r.place_id ?? `${lat.toFixed(6)},${lng.toFixed(6)}`}`,
      source: "provider",
      name: String(name),
      district: district && district !== name ? String(district) : null,
      area: area && area !== r.city ? String(area) : null,
      city: r.city ? String(r.city) : null,
      kind: KIND[r.result_type] ?? "autre",
      lat,
      lng,
    });
  }
  return out;
}

/** Recent answers, to spare the free daily credits when people type the same thing. */
const cache = new Map<string, { at: number; results: PlaceResult[] }>();
const CACHE_MS = 10 * 60_000;

/**
 * Results of the map provider: Geoapify (OpenStreetMap data) when the GEOAPIFY_API_KEY secret is set.
 * When the site uses Google Maps (GOOGLE_MAPS_BROWSER_KEY), the browser asks Google Places instead.
 */
export async function searchProvider(env: Env, query: { q: string; country: string; near?: { lat: number; lng: number } }): Promise<PlaceResult[]> {
  const key = env.GEOAPIFY_API_KEY?.trim();
  if (!key || env.GOOGLE_MAPS_BROWSER_KEY?.trim()) return [];
  const near = query.near ? `${query.near.lng.toFixed(3)},${query.near.lat.toFixed(3)}` : "";
  const cacheKey = `${query.country}|${near}|${query.q.toLowerCase()}`;
  const hit = cache.get(cacheKey);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.results;

  const p = new URLSearchParams({ text: query.q, lang: "fr", limit: "8", format: "json", filter: `countrycode:${query.country.toLowerCase()}`, apiKey: key });
  if (near) p.set("bias", `proximity:${near}`);
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 3000);
  try {
    const res = await fetch(`https://api.geoapify.com/v1/geocode/autocomplete?${p}`, { signal: ctrl.signal });
    if (!res.ok) return [];
    const results = mapGeoapify(await res.json());
    if (cache.size > 500) cache.clear();
    cache.set(cacheKey, { at: Date.now(), results });
    return results;
  } finally {
    clearTimeout(timer);
  }
}
