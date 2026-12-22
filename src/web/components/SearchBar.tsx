import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router";
import { ChevronDown, LocateFixed, MapPin, Search } from "lucide-react";
import { api, qs } from "../lib/api";
import { useI18n } from "../lib/i18n";
import { flag, useCities, useCountries, useSearchCountry } from "../lib/ref";

interface Suggestion { id: string; slug: string; name: string; module?: "workers" | "home" }

export function SearchBar({ compact = false, initial }: { compact?: boolean; initial?: { trade?: string; tradeLabel?: string; city?: string } }) {
  const { t, lang, errorText } = useI18n();
  const navigate = useNavigate();
  const countries = useCountries();
  const [country, setCountry] = useSearchCountry();
  const cities = useCities(country);
  const [text, setText] = useState(initial?.tradeLabel ?? "");
  const [trade, setTrade] = useState<Suggestion | null>(initial?.trade ? { id: "", slug: initial.trade, name: initial.tradeLabel ?? "" } : null);
  const [cityId, setCityId] = useState(initial?.city ?? "");
  const [suggestions, setSuggestions] = useState<Suggestion[]>([]);
  const [showSuggest, setShowSuggest] = useState(false);
  const [coords, setCoords] = useState<{ lat: number; lng: number } | null>(null);
  const [locating, setLocating] = useState(false);
  const [geoError, setGeoError] = useState("");
  const timer = useRef<number | undefined>(undefined);

  useEffect(() => {
    if (!cityId && cities.length) {
      const douala = cities.find((c) => c.slug === "douala");
      setCityId((douala ?? cities[0]).id);
    }
  }, [cities, cityId]);

  const onText = (v: string) => {
    setText(v);
    setTrade(null);
    window.clearTimeout(timer.current);
    if (v.trim().length < 2) return setSuggestions([]);
    timer.current = window.setTimeout(async () => {
      const r = await api.get<{ trades: Suggestion[] }>(`/ref/trades/suggest${qs({ q: v.trim(), lang })}`).catch(() => ({ trades: [] }));
      setSuggestions(r.trades);
      setShowSuggest(true);
    }, 200);
  };

  const locate = () => {
    if (!navigator.geolocation) return setGeoError(errorText("geolocation"));
    setLocating(true);
    setGeoError("");
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        const p = { lat: pos.coords.latitude, lng: pos.coords.longitude };
        setCoords(p);
        const r = await api.get<{ city: { id: string; countryCode: string } | null }>(`/ref/cities/nearest${qs(p)}`).catch(() => ({ city: null }));
        if (r.city) {
          setCountry(r.city.countryCode);
          setCityId(r.city.id);
        }
        setLocating(false);
      },
      () => {
        setLocating(false);
        setGeoError(lang === "en" ? "Location unavailable. Pick your city." : "Position indisponible. Choisissez votre ville.");
      },
      { timeout: 10000 },
    );
  };

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const params: Record<string, string | number | undefined> = { city: cityId || undefined };
    // A HOME SERVICES trade (ménage, nounou…) is found in HOME SERVICES, not among the WORKERS.
    if (trade?.module === "home") return navigate(`/care${qs({ metier: trade.slug })}`);
    if (trade) {
      params.trade = trade.slug;
      params.label = trade.name;
    } else if (text.trim()) params.q = text.trim();
    if (coords) {
      params.lat = coords.lat.toFixed(5);
      params.lng = coords.lng.toFixed(5);
    }
    navigate(`/recherche${qs(params)}`);
  };

  return (
    <form onSubmit={submit} className={`grid gap-2 rounded-2xl bg-white p-2 shadow-[0_20px_50px_-20px_rgba(0,0,0,0.45)] ring-1 ring-black/5 ${compact ? "md:grid-cols-[1.3fr_minmax(260px,1fr)_auto]" : "md:grid-cols-[1.3fr_minmax(260px,1fr)_auto]"}`}>
      <div className="relative">
        <label className="sr-only" htmlFor="q">{t("search.trade")}</label>
        <Search className="pointer-events-none absolute left-3 top-1/2 h-5 w-5 -translate-y-1/2 text-slate-400" aria-hidden="true" />
        <input
          id="q"
          className="input border-0 pl-10 text-base focus:ring-0"
          placeholder={t("search.tradePh")}
          value={text}
          autoComplete="off"
          onChange={(e) => onText(e.target.value)}
          onFocus={() => suggestions.length && setShowSuggest(true)}
          onBlur={() => setTimeout(() => setShowSuggest(false), 150)}
        />
        {showSuggest && suggestions.length > 0 && (
          <ul className="absolute left-0 right-0 top-full z-20 mt-1 overflow-hidden rounded-xl border border-slate-200 bg-white text-left shadow-lg">
            {suggestions.map((s) => (
              <li key={s.id}>
                <button
                  type="button"
                  className="block w-full px-4 py-2.5 text-left text-sm hover:bg-brand-50"
                  onMouseDown={() => { setTrade(s); setText(s.name); setShowSuggest(false); }}
                >
                  {s.name}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
      <div className="flex items-center gap-1 rounded-xl md:border-l md:border-slate-200 md:pl-2">
        <MapPin className="h-5 w-5 shrink-0 text-gold-500" aria-hidden="true" />
        <span className="relative inline-flex h-11 shrink-0 items-center gap-1 rounded-lg px-1.5 text-2xl leading-none">
          <span aria-hidden="true">{flag(country)}</span>
          <ChevronDown className="h-4 w-4 text-slate-400" aria-hidden="true" />
          <select aria-label={t("auth.country")} className="absolute inset-0 h-full w-full cursor-pointer opacity-0" value={country} onChange={(e) => { setCountry(e.target.value); setCityId(""); setCoords(null); }}>
            {countries.map((c) => <option key={c.code} value={c.code}>{flag(c.code)} {c.name}</option>)}
          </select>
        </span>
        <select aria-label={t("search.city")} className="input border-0 px-1 focus:ring-0" value={cityId} onChange={(e) => { setCityId(e.target.value); setCoords(null); }}>
          {cities.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
        <button type="button" onClick={locate} className="rounded-lg p-2 text-brand-700 hover:bg-brand-50" title={t("search.locate")} aria-label={t("search.locate")}>
          <LocateFixed className={`h-5 w-5 ${locating ? "animate-pulse" : ""}`} aria-hidden="true" />
        </button>
      </div>
      <button type="submit" className="btn-primary rounded-xl px-7 py-3 text-base">
        <Search className="h-5 w-5" aria-hidden="true" />
        {t("search.submit")}
      </button>
      {geoError && <p className="px-2 text-xs text-red-600 md:col-span-3">{geoError}</p>}
      {coords && <p className="px-2 text-xs text-brand-700 md:col-span-3">{locating ? t("search.locating") : `${coords.lat.toFixed(3)}, ${coords.lng.toFixed(3)}`}</p>}
    </form>
  );
}
