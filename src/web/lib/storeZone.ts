import { useEffect, useState } from "react";

/**
 * Where the client looks in the Boutique (Romaric, 2026-12-20): everything, their country, or 10, 25 or 50 km around them.
 * Kept on this device; a radius keeps the position taken when it was chosen.
 */
export type ZoneKind = "all" | "country" | "near";
export interface StoreZone { kind: ZoneKind; km?: 10 | 25 | 50; lat?: number; lng?: number }

const KEY = "nohivo.store.zone";
const EVENT = "nohivo:store-zone";

export function readZone(): StoreZone {
  try {
    const z = JSON.parse(localStorage.getItem(KEY) ?? "null") as StoreZone | null;
    if (z && (z.kind === "all" || z.kind === "country" || (z.kind === "near" && z.km && z.lat != null && z.lng != null))) return z;
  } catch { /* ignore */ }
  return { kind: "all" };
}

export function saveZone(z: StoreZone) {
  try { localStorage.setItem(KEY, JSON.stringify(z)); } catch { /* ignore */ }
  window.dispatchEvent(new Event(EVENT));
}

export function useStoreZone(): StoreZone {
  const [zone, setZone] = useState(readZone);
  useEffect(() => {
    const on = () => setZone(readZone());
    window.addEventListener(EVENT, on);
    window.addEventListener("storage", on);
    return () => { window.removeEventListener(EVENT, on); window.removeEventListener("storage", on); };
  }, []);
  return zone;
}

/** Query parameters for the catalogue and the search. `country` is the client's country (the account's). */
export function zoneParams(z: StoreZone, country: string | null | undefined): Record<string, string | undefined> {
  if (z.kind === "country" && country) return { zone: "country", zoneCountry: country };
  if (z.kind === "near" && z.km && z.lat != null && z.lng != null) return { zone: "near", km: String(z.km), lat: z.lat.toFixed(5), lng: z.lng.toFixed(5) };
  return {};
}

/** The zone sent with an order, so that only the suppliers there are called. */
export function zoneForOrder(z: StoreZone, country: string | null | undefined) {
  if (z.kind === "country" && country) return { country };
  if (z.kind === "near" && z.km && z.lat != null && z.lng != null) return { country: country ?? null, km: z.km, lat: z.lat, lng: z.lng };
  return null;
}

/** Asks the phone where the client is, for a radius. */
export function locate(): Promise<{ lat: number; lng: number }> {
  return new Promise((resolve, reject) => {
    if (!("geolocation" in navigator)) return reject(new Error("no_geolocation"));
    navigator.geolocation.getCurrentPosition((p) => resolve({ lat: p.coords.latitude, lng: p.coords.longitude }), reject,
      { enableHighAccuracy: false, timeout: 15_000, maximumAge: 5 * 60_000 });
  });
}
