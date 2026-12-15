import { useEffect, useRef, useState } from "react";
import { MapPin } from "lucide-react";
import { L } from "../lib/jobs";
import type { Point } from "../lib/mobility";
import { placeLine, placeWithRelation, usePlaceSuggestions, type FoundPlace } from "./PlaceSearch";

/**
 * An address typed freely (« Akwa, face à la pharmacie du Centre ») with places proposed under it.
 * Choosing one places the point on the map and keeps the way the client placed themselves (« En face de … »).
 * The client can also ignore the proposals and keep their own words.
 */
export function AddressField({ value, onChange, onPick, country, near, lang, placeholder, required }: {
  value: string;
  onChange: (text: string) => void;
  onPick: (place: FoundPlace, address: string) => void;
  country: string;
  near: Point | null;
  lang: string;
  placeholder?: string;
  required?: boolean;
}) {
  const l = L(lang);
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const { results, busy, opening, reading, resolve } = usePlaceSuggestions({ q: value, country, near, wide: false, lang, enabled: open && value.trim().length >= 3, delay: 350 });

  useEffect(() => {
    const close = (e: MouseEvent) => { if (box.current && !box.current.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, []);

  const shown = open && value.trim().length >= 3 && (busy || (results?.length ?? 0) > 0);
  return (
    <div ref={box} className="relative">
      <input className="input" required={required} minLength={3} maxLength={255} value={value} placeholder={placeholder}
        onChange={(e) => { onChange(e.target.value); setOpen(true); }} onFocus={() => setOpen(true)} autoComplete="off" />
      {shown && (
        <div className="absolute inset-x-0 top-full z-20 mt-1 max-h-72 overflow-y-auto rounded-xl border border-slate-200 bg-white shadow-lg">
          {reading.changed && <p className="px-3 pt-2 text-xs text-slate-500">{l("Nous cherchons", "Looking for")} « {reading.core} »</p>}
          {busy && !results && <p className="px-3 py-2 text-sm text-slate-400">{l("Recherche…", "Searching…")}</p>}
          {results?.slice(0, 6).map((r) => (
            <button key={r.key} type="button" disabled={opening} className="flex w-full items-center gap-2 px-3 py-2 text-left hover:bg-brand-50 disabled:opacity-60"
              onClick={async () => {
                const place = await resolve(r);
                if (!place) return;
                setOpen(false);
                const line = placeLine(place);
                onPick(place, [placeWithRelation(place.name, place.relation), line].filter(Boolean).join(", ").slice(0, 255));
              }}>
              <MapPin className="h-4 w-4 shrink-0 text-brand-700" aria-hidden="true" />
              <span className="min-w-0">
                <span className="block truncate text-sm font-semibold text-ink">{r.name}</span>
                {r.line && <span className="block truncate text-xs text-slate-500">{r.line}</span>}
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
