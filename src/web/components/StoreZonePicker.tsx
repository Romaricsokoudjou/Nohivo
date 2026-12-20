import { useState } from "react";
import { MapPin } from "lucide-react";
import { useI18n } from "../lib/i18n";
import { useAuth } from "../lib/auth";
import { locate, saveZone, useStoreZone, type StoreZone } from "../lib/storeZone";

/** Chips to choose where to look in the Boutique: Tout, Mon pays, 10 km, 25 km, 50 km. */
export function StoreZonePicker({ dark = false }: { dark?: boolean }) {
  const { lang } = useI18n();
  const { user } = useAuth();
  const l = (fr: string, en: string) => (lang === "en" ? en : fr);
  const zone = useStoreZone();
  const [busy, setBusy] = useState<number | null>(null);
  const [error, setError] = useState(false);
  const chip = (on: boolean) => `inline-flex h-9 shrink-0 items-center gap-1 rounded-full px-3.5 text-sm font-semibold transition ${on
    ? "bg-gold-300 text-brand-950"
    : dark ? "bg-white/10 text-white hover:bg-white/20" : "border border-slate-200 bg-white text-slate-700 hover:border-brand-300"}`;
  const pickNear = async (km: 10 | 25 | 50) => {
    setBusy(km);
    setError(false);
    try {
      const p = await locate();
      saveZone({ kind: "near", km, lat: p.lat, lng: p.lng } satisfies StoreZone);
    } catch {
      setError(true);
    } finally {
      setBusy(null);
    }
  };
  return (
    <div>
      <div className="no-scrollbar flex gap-2 overflow-x-auto" role="group" aria-label={l("Zone", "Area")}>
        <button type="button" className={chip(zone.kind === "all")} onClick={() => saveZone({ kind: "all" })}>{l("Tout", "All")}</button>
        {user?.countryCode && (
          <button type="button" className={chip(zone.kind === "country")} onClick={() => saveZone({ kind: "country" })}>{l("Mon pays", "My country")}</button>
        )}
        {([10, 25, 50] as const).map((km) => (
          <button key={km} type="button" className={chip(zone.kind === "near" && zone.km === km)} onClick={() => void pickNear(km)} disabled={busy !== null}>
            <MapPin className="h-3.5 w-3.5" aria-hidden="true" />{busy === km ? "…" : `${km} km`}
          </button>
        ))}
      </div>
      {error && <p className={`mt-1.5 text-xs ${dark ? "text-gold-200" : "text-red-700"}`}>{l("Autorisez la position du téléphone pour choisir un rayon.", "Allow the phone's location to choose a radius.")}</p>}
    </div>
  );
}
