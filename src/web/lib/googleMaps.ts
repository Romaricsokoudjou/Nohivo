import { api } from "./api";
import type { Point } from "./mobility";

/* eslint-disable @typescript-eslint/no-explicit-any */
/** The Google Maps JavaScript API (loaded at run time, so typed loosely). */
export type GoogleNs = any;

declare global {
  interface Window { google?: GoogleNs; __nohivoGmapsReady?: () => void }
}

let configPromise: Promise<string | null> | null = null;
let loadPromise: Promise<GoogleNs | null> | null = null;

/** The site's Google Maps key, or null when none is set (OpenStreetMap is used then). */
export function googleMapsKey(): Promise<string | null> {
  configPromise ??= api.get<{ googleMapsKey: string | null }>("/ref/maps").then((r) => r.googleMapsKey).catch(() => null);
  return configPromise;
}

/** Loads Google Maps once; resolves to null when there is no key or the script cannot load. */
export function loadGoogleMaps(lang: string): Promise<GoogleNs | null> {
  loadPromise ??= googleMapsKey().then((key) => {
    if (!key) return null;
    if (window.google?.maps?.importLibrary) return window.google;
    return new Promise<GoogleNs | null>((resolve) => {
      window.__nohivoGmapsReady = () => resolve(window.google ?? null);
      const s = document.createElement("script");
      const p = new URLSearchParams({ key, v: "weekly", loading: "async", callback: "__nohivoGmapsReady", language: lang === "en" ? "en" : "fr", region: "CM" });
      s.src = `https://maps.googleapis.com/maps/api/js?${p}`;
      s.async = true;
      s.onerror = () => resolve(null);
      document.head.appendChild(s);
    });
  });
  return loadPromise;
}

/** A Google suggestion: shown at once, its position is read only when it is chosen (one billed call per choice). */
export interface GoogleSuggestion {
  id: string;
  name: string;
  line: string;
  prediction: any;
}

/** Suggestions from Google Places for the text, in the country, near the point unless the search is widened. */
export async function googleSuggest(g: GoogleNs, input: string, opts: { country: string; near: Point | null; wide: boolean; token: any; lang: string }): Promise<GoogleSuggestion[]> {
  const { AutocompleteSuggestion } = await g.maps.importLibrary("places");
  const req: Record<string, unknown> = {
    input,
    includedRegionCodes: [opts.country.toLowerCase()],
    language: opts.lang === "en" ? "en" : "fr",
    sessionToken: opts.token,
  };
  if (opts.near && !opts.wide) req.locationBias = { center: opts.near, radius: 30_000 };
  const { suggestions } = await AutocompleteSuggestion.fetchAutocompleteSuggestions(req);
  return (suggestions as any[])
    .map((s) => s.placePrediction)
    .filter(Boolean)
    .map((p) => ({ id: `google:${p.placeId}`, name: p.mainText?.text ?? p.text.text, line: p.secondaryText?.text ?? "", prediction: p }));
}

/** A new billing session for a series of keystrokes ending with one choice. */
export async function googleSessionToken(g: GoogleNs) {
  const { AutocompleteSessionToken } = await g.maps.importLibrary("places");
  return new AutocompleteSessionToken();
}

/** Position, district, area and city of a chosen suggestion (Place Details Essentials fields only). */
export async function googleResolve(s: GoogleSuggestion) {
  const place = s.prediction.toPlace();
  await place.fetchFields({ fields: ["location", "addressComponents"] });
  const comp = (type: string) => (place.addressComponents as any[] | undefined)?.find((c) => c.types?.includes(type))?.longText ?? null;
  return {
    lat: place.location.lat() as number,
    lng: place.location.lng() as number,
    district: comp("neighborhood") ?? comp("sublocality_level_1") ?? comp("sublocality"),
    area: comp("administrative_area_level_3") ?? comp("administrative_area_level_2"),
    city: comp("locality"),
  };
}
