import { useEffect, useRef, useState } from "react";
import { ArrowLeft, Building2, ClipboardPaste, Cross, GraduationCap, LocateFixed, Map as MapIcon, MapPin, Search, ShoppingBasket, Signpost, X, type LucideIcon } from "lucide-react";
import { api } from "../lib/api";
import { googleResolve, googleSessionToken, googleSuggest, loadGoogleMaps, type GoogleNs, type GoogleSuggestion } from "../lib/googleMaps";
import { L } from "../lib/jobs";
import type { Point } from "../lib/mobility";
import { readAddress } from "../../shared/addressQuery";

export interface FoundPlace {
  /** "nohivo:<uuid>" or "google:<place id>". */
  id: string;
  source: "nohivo" | "provider" | "google";
  name: string;
  district: string | null;
  area: string | null;
  city: string | null;
  kind: string;
  lat: number;
  lng: number;
  /** How the client placed themselves from this place (« En face de »), when they wrote it. */
  relation?: string | null;
}

/** « En face de Pharmacie du Centre »: the place's name with the way the client placed themselves, if any. */
export const placeWithRelation = (name: string, relation?: string | null) =>
  relation ? `${relation} ${/^[A-ZÀ-Ý]/.test(name) && !/^[A-Z]{2,}/.test(name) ? name.charAt(0).toLowerCase() + name.slice(1) : name}` : name;

const kindIcons: Record<string, LucideIcon> = {
  carrefour: Signpost, marche: ShoppingBasket, sante: Cross, ecole: GraduationCap, etablissement: Building2,
};

/** "Akwa, Douala 1er, Douala": the place's district, area and city. */
export const placeLine = (p: Pick<FoundPlace, "district" | "area" | "city">) => [p.district, p.area, p.city].filter(Boolean).join(", ");

/** A row of the results: a NOHIVO place, or a Google suggestion whose position is read when it is chosen. */
type Row = { key: string; name: string; line: string; kind: string; own?: FoundPlace; google?: GoogleSuggestion };

/**
 * Reads a position shared as text: a map link (Google Maps, WhatsApp, OpenStreetMap), a geo: link
 * or plain coordinates such as "4.0511, 9.7008".
 */
export function parseSharedLocation(text: string): Point | null {
  const t = decodeURIComponent(text.trim());
  const patterns = [
    /@(-?\d{1,2}\.\d+),\s*(-?\d{1,3}\.\d+)/,
    /[?&#](?:q|ll|query|destination|center|daddr|mlat)=(-?\d{1,2}\.\d+)[,\s]+(-?\d{1,3}\.\d+)/i,
    /^geo:(-?\d{1,2}\.\d+),(-?\d{1,3}\.\d+)/i,
    /^(-?\d{1,2}\.\d+)\s*[,;\s]\s*(-?\d{1,3}\.\d+)$/,
  ];
  for (const re of patterns) {
    const m = t.match(re);
    if (m) {
      const lat = Number(m[1]);
      const lng = Number(m[2]);
      if (Math.abs(lat) <= 90 && Math.abs(lng) <= 180) return { lat, lng };
    }
  }
  const osm = t.match(/mlat=(-?\d+\.\d+).*mlon=(-?\d+\.\d+)/);
  return osm ? { lat: Number(osm[1]), lng: Number(osm[2]) } : null;
}

interface Props {
  lang: string;
  which: "pickup" | "dropoff";
  initial: string;
  country: string;
  near: Point | null;
  onPick: (p: FoundPlace) => void;
  onShared: (p: Point) => void;
  onMap: () => void;
  onMyPosition: () => void;
  onClose: () => void;
}

/** Full-height search for a pickup or destination: results as you type, with the other ways to set the point. */
/**
 * Places for a typed address: NOHIVO's places and the map provider (server), plus Google suggestions when the
 * site has a key. Shared by the full-screen search of GO and the address fields of DELIVERY.
 */
export function usePlaceSuggestions({ q, country, near, wide, lang, enabled = true, delay = 250 }: {
  q: string; country: string; near: Point | null; wide: boolean; lang: string; enabled?: boolean; delay?: number;
}) {
  const [results, setResults] = useState<Row[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [opening, setOpening] = useState(false);
  const [g, setG] = useState<GoogleNs | null>(null);
  const token = useRef<unknown>(null);
  // NOHIVO SMART SEARCH: « face à la pharma du centre, akwa » is looked for as « pharmacie du centre akwa ».
  const reading = readAddress(q, lang === "en" ? "en" : "fr");

  // Google Places, when the site has a key: one billing session per search, ended by the choice.
  useEffect(() => {
    loadGoogleMaps(lang).then(async (gm) => {
      if (!gm) return;
      token.current = await googleSessionToken(gm).catch(() => null);
      setG(gm);
    });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    setResults(null);
    const term = q.trim();
    if (term.length < 2 || !enabled) return;
    setBusy(true);
    let live = true;
    const t = setTimeout(async () => {
      const p = new URLSearchParams({ q: term, country, wide: wide ? "1" : "0" });
      if (near) { p.set("lat", String(near.lat)); p.set("lng", String(near.lng)); }
      const [own, fromGoogle] = await Promise.all([
        api.get<{ results: FoundPlace[] }>(`/places/search?${p}`).then((r) => r.results).catch(() => [] as FoundPlace[]),
        g ? googleSuggest(g, reading.core.length >= 2 ? reading.core : term, { country, near, wide, token: token.current, lang }).catch(() => [] as GoogleSuggestion[]) : Promise.resolve([] as GoogleSuggestion[]),
      ]);
      if (!live) return;
      const names = new Set(own.map((o) => o.name.toLowerCase()));
      setResults([
        ...own.map((o) => ({ key: o.id, name: o.name, line: placeLine(o), kind: o.kind, own: o })),
        ...fromGoogle.filter((s) => !names.has(s.name.toLowerCase())).map((s) => ({ key: s.id, name: s.name, line: s.line, kind: "autre", google: s })),
      ]);
      setBusy(false);
    }, delay);
    return () => { live = false; clearTimeout(t); setBusy(false); };
  }, [q, wide, country, near?.lat, near?.lng, g, enabled]); // eslint-disable-line react-hooks/exhaustive-deps

  /** The chosen row as a place with its position (a Google suggestion is read only now), or null. */
  const resolve = async (r: Row): Promise<FoundPlace | null> => {
    if (r.own) return { ...r.own, relation: reading.relation };
    if (!r.google || opening) return null;
    setOpening(true);
    try {
      const d = await googleResolve(r.google);
      return { id: r.google.id, source: "google", name: r.name, district: d.district, area: d.area, city: d.city, kind: "autre", lat: d.lat, lng: d.lng, relation: reading.relation };
    } catch {
      return null;
    } finally {
      setOpening(false);
    }
  };
  return { results, busy, opening, reading, resolve };
}

export function PlaceSearch({ lang, which, initial, country, near, onPick, onShared, onMap, onMyPosition, onClose }: Props) {
  const l = L(lang);
  const [q, setQ] = useState(initial);
  const [wide, setWide] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const shared = parseSharedLocation(q);
  const { results, busy, opening, reading, resolve } = usePlaceSuggestions({ q, country, near, wide, lang, enabled: !shared });

  useEffect(() => { input.current?.focus(); input.current?.select(); }, []);

  const choose = async (r: Row) => {
    const place = await resolve(r);
    if (place) onPick(place);
  };

  const paste = async () => {
    try {
      const text = await navigator.clipboard.readText();
      setQ(text);
    } catch {
      input.current?.focus();
    }
  };

  const Row = ({ icon: Icon, label, onClick }: { icon: LucideIcon; label: string; onClick: () => void }) => (
    <button type="button" onClick={onClick} className="flex w-full items-center gap-3 px-5 py-3 text-left text-sm font-medium text-ink hover:bg-brand-50">
      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-slate-100 text-brand-700"><Icon className="h-4 w-4" aria-hidden="true" /></span>
      {label}
    </button>
  );

  return (
    <div className="absolute inset-0 z-30 flex flex-col bg-white md:inset-auto md:bottom-4 md:left-4 md:top-4 md:w-[400px] md:rounded-2xl md:shadow-xl"
      style={{ paddingTop: "env(safe-area-inset-top)" }}>
      <div className="flex items-center gap-2 border-b border-slate-100 px-3 py-3">
        <button type="button" onClick={onClose} aria-label={l("Retour", "Back")} className="rounded-full p-2 text-ink hover:bg-slate-100">
          <ArrowLeft className="h-5 w-5" aria-hidden="true" />
        </button>
        <label className="flex flex-1 items-center gap-2 rounded-xl bg-slate-100 px-3 py-2.5">
          <Search className="h-4 w-4 shrink-0 text-slate-500" aria-hidden="true" />
          <input ref={input} value={q} onChange={(e) => setQ(e.target.value)} maxLength={200} enterKeyHint="search"
            aria-label={which === "pickup" ? l("Lieu de départ", "Pickup place") : l("Destination", "Destination")}
            placeholder={which === "pickup" ? l("D'où partez-vous ?", "Where are you?") : l("Où allez-vous ?", "Where to?")}
            className="w-full bg-transparent text-base text-ink outline-none placeholder:text-slate-400" />
          {q && <button type="button" onClick={() => setQ("")} aria-label={l("Effacer", "Clear")} className="text-slate-400"><X className="h-4 w-4" aria-hidden="true" /></button>}
        </label>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain pb-[env(safe-area-inset-bottom)]">
        {shared && (
          <button type="button" onClick={() => onShared(shared)} className="flex w-full items-center gap-3 border-b border-slate-100 px-5 py-3 text-left hover:bg-brand-50">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-gold-100 text-gold-700"><MapPin className="h-4 w-4" aria-hidden="true" /></span>
            <span>
              <span className="block text-sm font-semibold text-ink">{l("Position partagée", "Shared location")}</span>
              <span className="block text-xs text-slate-500">{shared.lat.toFixed(5)}, {shared.lng.toFixed(5)}</span>
            </span>
          </button>
        )}

        {q.trim().length >= 2 && !shared && (reading.changed || reading.relation) && (
          <p className="border-b border-slate-100 px-5 py-2 text-xs text-slate-500">
            {l("Nous cherchons", "Looking for")} « <span className="font-semibold text-ink">{reading.core}</span> »
            {reading.relation && <> · « {reading.relation} … » {l("gardé dans l'adresse", "kept in the address")}</>}
          </p>
        )}
        {results?.map((r) => {
          const Icon = kindIcons[r.kind] ?? MapPin;
          return (
            <button key={r.key} type="button" onClick={() => choose(r)} disabled={opening}
              className="flex w-full items-center gap-3 border-b border-slate-100 px-5 py-3 text-left hover:bg-brand-50 disabled:opacity-60">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-brand-50 text-brand-700"><Icon className="h-4 w-4" aria-hidden="true" /></span>
              <span className="min-w-0">
                <span className="block truncate text-sm font-semibold text-ink">{r.name}</span>
                {r.line && <span className="block truncate text-xs text-slate-500">{r.line}</span>}
              </span>
            </button>
          );
        })}
        {results?.some((r) => r.google) && <p className="px-5 pt-2 text-right text-[11px] text-slate-400">Google Maps</p>}
        {results?.some((r) => r.own?.source === "provider") && (
          <p className="px-5 pt-2 text-right text-[11px] text-slate-400">
            Powered by <a className="underline" href="https://www.geoapify.com/" target="_blank" rel="noopener noreferrer">Geoapify</a>
            {" · © "}<a className="underline" href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap</a>
          </p>
        )}

        {busy && <p className="px-5 py-3 text-sm text-slate-400">{l("Recherche…", "Searching…")}</p>}
        {results && results.length === 0 && !busy && (
          <div className="px-5 py-4 text-sm text-slate-600">
            <p>{l("Aucun lieu trouvé.", "No place found.")}</p>
            {!wide && <button type="button" onClick={() => setWide(true)} className="mt-2 font-semibold text-brand-700 underline">{l("Chercher plus loin", "Search further")}</button>}
          </div>
        )}

        <div className="py-2">
          <Row icon={LocateFixed} label={l("Ma position actuelle", "My current location")} onClick={onMyPosition} />
          <Row icon={MapIcon} label={l("Choisir sur la carte", "Choose on the map")} onClick={onMap} />
          <Row icon={ClipboardPaste} label={l("Coller une position partagée", "Paste a shared location")} onClick={paste} />
        </div>
      </div>
    </div>
  );
}
