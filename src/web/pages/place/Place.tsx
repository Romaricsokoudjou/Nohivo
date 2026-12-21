import { useEffect, useMemo, useState, type ReactNode } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router";
import {
  ArrowLeft, BadgeCheck, CalendarDays, ChevronLeft, ChevronRight, Grid3x3, List, LocateFixed, Map as MapIcon, MapPin, Minus, Phone, Plus,
  Search, SlidersHorizontal, Star, Users, X,
} from "lucide-react";
import { Alert, Spinner, Stars } from "../../components/ui";
import { PlaceMap } from "../../components/PlaceMap";
import { api, fileUrl, formatMoney, qs } from "../../lib/api";
import { useAuth } from "../../lib/auth";
import { useI18n } from "../../lib/i18n";
import { useCities, useCountries, useSearchCountry, flag } from "../../lib/ref";
import { photo } from "../../lib/photos";
import { PayChoice, payReady, useMomoPay, usePayState, useWalletInfo } from "../../components/PayChoice";
import { recordClick } from "../../lib/smartSearch";
import { KnownHotels } from "./KnownHotels";
import {
  AMENITIES, LODGING_TYPES, POLICIES, SCORE_KEYS, STAY_STATES, UNIT_KINDS, addDays, stayUnit, formatDay, nightsBetween, today, tx, usePlaceAction,
  type PlaceBooking, type PlacePage, type PlaceResult, type PlaceUnit,
} from "../../lib/place";

/** NOHIVO PLACE in the NOHIVO app: search, establishment page, booking and stays. */

const HERO = "photo-1566073771259-6a8506099945";

function Header({ title = "PLACE", back = "/" }: { title?: string; back?: string }) {
  const navigate = useNavigate();
  return (
    <div className="flex items-center gap-3 bg-brand-950 px-4 py-3 text-white">
      <button type="button" onClick={() => (window.history.length > 1 ? navigate(-1) : navigate(back))} aria-label="Retour"
        className="flex h-10 w-10 items-center justify-center rounded-full bg-white/10">
        <ArrowLeft className="h-5 w-5" aria-hidden="true" />
      </button>
      <span className="font-display text-lg font-extrabold tracking-wide">NOHIVO <span className="text-gold-300">{title}</span></span>
    </div>
  );
}

function Counter({ value, set, min = 1, max = 20, label }: { value: number; set: (n: number) => void; min?: number; max?: number; label: string }) {
  return (
    <div className="flex items-center justify-between rounded-xl border border-slate-300 bg-white px-3 py-2">
      <span className="flex items-center gap-2 text-sm font-semibold"><Users className="h-4 w-4 text-brand-700" aria-hidden="true" />{label}</span>
      <span className="flex items-center gap-3">
        <button type="button" className="flex h-8 w-8 items-center justify-center rounded-full border border-slate-300 disabled:opacity-40" disabled={value <= min}
          onClick={() => set(value - 1)} aria-label="-"><Minus className="h-4 w-4" aria-hidden="true" /></button>
        <span className="w-5 text-center font-bold">{value}</span>
        <button type="button" className="flex h-8 w-8 items-center justify-center rounded-full border border-slate-300 disabled:opacity-40" disabled={value >= max}
          onClick={() => set(value + 1)} aria-label="+"><Plus className="h-4 w-4" aria-hidden="true" /></button>
      </span>
    </div>
  );
}

function DateFields({ checkin, checkout, setCheckin, setCheckout, lang }: { checkin: string; checkout: string; setCheckin: (v: string) => void; setCheckout: (v: string) => void; lang: string }) {
  const l = (fr: string, en: string) => (lang === "en" ? en : fr);
  return (
    <div className="grid grid-cols-2 gap-2">
      <label className="rounded-xl border border-slate-300 bg-white px-3 py-1.5">
        <span className="block text-[11px] font-bold uppercase text-slate-500">{l("Arrivée", "Check-in")}</span>
        <input type="date" className="w-full bg-transparent text-sm font-semibold outline-none" min={today()} value={checkin}
          onChange={(e) => { setCheckin(e.target.value); if (checkout <= e.target.value) setCheckout(addDays(e.target.value, 1)); }} />
      </label>
      <label className="rounded-xl border border-slate-300 bg-white px-3 py-1.5">
        <span className="block text-[11px] font-bold uppercase text-slate-500">{l("Départ", "Check-out")}</span>
        <input type="date" className="w-full bg-transparent text-sm font-semibold outline-none" min={addDays(checkin, 1)} value={checkout}
          onChange={(e) => setCheckout(e.target.value)} />
      </label>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Search                                                              */
/* ------------------------------------------------------------------ */

export function PlaceSearchPage() {
  const { lang } = useI18n();
  const l = (fr: string, en: string) => (lang === "en" ? en : fr);
  const [params, setParams] = useSearchParams();
  const [savedCountry, setSavedCountry] = useSearchCountry();
  const countries = useCountries();
  const country = params.get("country") ?? savedCountry;
  const cities = useCities(country);
  const [checkin, setCheckin] = useState(params.get("checkin") ?? addDays(today(), 1));
  const [checkout, setCheckout] = useState(params.get("checkout") ?? addDays(today(), 2));
  const [guests, setGuests] = useState(Number(params.get("guests") ?? 2));
  const [city, setCity] = useState(params.get("city") ?? "");
  const [district, setDistrict] = useState(params.get("district") ?? "");
  const [q, setQ] = useState(params.get("q") ?? "");
  const [type, setType] = useState(params.get("type") ?? "");
  const [amenities, setAmenities] = useState<string[]>((params.get("amenities") ?? "").split(",").filter(Boolean));
  const [maxPrice, setMaxPrice] = useState(params.get("maxPrice") ?? "");
  const [sort, setSort] = useState(params.get("sort") ?? "recommended");
  const [near, setNear] = useState<{ lat: number; lng: number } | null>(null);
  const [view, setView] = useState<"list" | "map">("list");
  const [filters, setFilters] = useState(false);
  const [rows, setRows] = useState<PlaceResult[] | null>(null);
  const [total, setTotal] = useState(0);
  const [active, setActive] = useState<string | null>(null);
  const [geoError, setGeoError] = useState("");
  // NOHIVO SMART SEARCH: what was read from the phrase, and what the client removed.
  const [understood, setUnderstood] = useState<PlaceUnderstood | null>(null);
  const [logId, setLogId] = useState<string | null>(null);
  const [ignore, setIgnore] = useState<string[]>([]);
  useEffect(() => setIgnore([]), [q]);

  const query = useMemo(() => ({
    country: near ? undefined : country, city: near ? undefined : city, district: district || undefined, q: q || undefined, type: type || undefined,
    guests, checkin, checkout, amenities: amenities.join(",") || undefined, maxPrice: maxPrice || undefined, sort: near && sort === "recommended" ? "distance" : sort,
    lat: near?.lat, lng: near?.lng, ignore: ignore.join(",") || undefined,
  }), [country, city, district, q, type, guests, checkin, checkout, amenities, maxPrice, sort, near, ignore]);

  useEffect(() => {
    setRows(null);
    let current = true;
    const load = (live: boolean) => api.get<{ results: PlaceResult[]; total: number; understood?: PlaceUnderstood | null; logId?: string | null }>(`/place/search${qs({ ...query, live: live ? "1" : undefined })}`)
      .then((r) => { if (!current) return; setRows(r.results); setTotal(r.total); setUnderstood(r.understood ?? null); setLogId(r.logId ?? null); })
      .catch(() => current && setRows([]));
    // While typing, the phrase is read by the rules alone; once the client stops, a full reading (AI if needed).
    const t = setTimeout(() => {
      load(!!query.q);
      const keep: Record<string, string> = {};
      for (const [k, v] of Object.entries({ ...query, lat: undefined, lng: undefined, ignore: undefined })) if (v !== undefined && v !== "") keep[k] = String(v);
      setParams(keep, { replace: true });
    }, 250);
    const full = query.q ? setTimeout(() => load(false), 1200) : undefined;
    return () => { current = false; clearTimeout(t); clearTimeout(full); };
  }, [query]); // eslint-disable-line react-hooks/exhaustive-deps

  const chips: { key: string; label: string }[] = [];
  if (understood) {
    if (understood.type) chips.push({ key: "type", label: tx(lang, LODGING_TYPES[understood.type] ?? LODGING_TYPES.other) });
    if (understood.city?.name) chips.push({ key: "city", label: understood.city.name });
    if (understood.guests) chips.push({ key: "guests", label: l(`${understood.guests} personnes`, `${understood.guests} guests`) });
    if (understood.maxPrice) chips.push({ key: "maxPrice", label: `≤ ${formatMoney(understood.maxPrice, "XAF", lang)}` });
    for (const a of understood.amenities) if (AMENITIES[a]) chips.push({ key: `amenity:${a}`, label: tx(lang, AMENITIES[a].t) });
    if (understood.cheap) chips.push({ key: "cheap", label: l("Moins chers d'abord", "Cheapest first") });
  }

  const locate = () => {
    setGeoError("");
    if (!navigator.geolocation) return setGeoError(l("Position indisponible sur cet appareil.", "Location unavailable on this device."));
    navigator.geolocation.getCurrentPosition((p) => setNear({ lat: p.coords.latitude, lng: p.coords.longitude }),
      () => setGeoError(l("Autorisez la position pour chercher autour de vous.", "Allow location to search around you.")), { timeout: 10000 });
  };
  const nights = nightsBetween(checkin, checkout);
  const stayQs = qs({ checkin, checkout, guests });
  const pins = (rows ?? []).filter((r) => r.lat != null && r.lng != null)
    .map((r) => ({ id: r.code, lat: r.lat!, lng: r.lng!, label: r.fromPriceMinor != null ? formatMoney(r.fromPriceMinor, r.currency, lang) : r.name, active: active === r.code }));

  return (
    <div className="mx-auto max-w-3xl pb-10">
      <Header />
      <div className="relative">
        <img src={photo(HERO, 1200, 520)} alt="" className="h-44 w-full object-cover sm:h-56" />
        <span className="absolute inset-0 bg-gradient-to-b from-brand-950/20 to-brand-950/80" aria-hidden="true" />
        <h1 className="absolute bottom-4 left-4 right-4 font-display text-[26px] font-extrabold leading-tight text-white">
          {l("Votre séjour, partout dans le monde", "Your stay, anywhere in the world")}
        </h1>
      </div>
      <div className="relative z-10 -mt-3 space-y-2.5 rounded-t-3xl bg-ivory px-4 pt-4">
        <div className="flex gap-2">
          <label className="flex h-12 items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-2.5">
            <span aria-hidden="true">{flag(country)}</span>
            <select className="max-w-[7.5rem] bg-transparent text-sm font-semibold outline-none" value={country} aria-label={l("Pays", "Country")}
              onChange={(e) => { setSavedCountry(e.target.value); setCity(""); setNear(null); setParams({ ...Object.fromEntries(params), country: e.target.value }); }}>
              {countries.map((c) => <option key={c.code} value={c.code}>{c.name}</option>)}
            </select>
          </label>
          <label className="flex h-12 min-w-0 flex-1 items-center gap-2 rounded-xl border border-slate-300 bg-white px-3">
            <MapPin className="h-4 w-4 shrink-0 text-brand-700" aria-hidden="true" />
            <select className="min-w-0 flex-1 bg-transparent text-sm font-semibold outline-none" value={near ? "" : city} aria-label={l("Ville", "City")}
              onChange={(e) => { setNear(null); setCity(e.target.value); }}>
              <option value="">{near ? l("Autour de moi", "Around me") : l("Toutes les villes", "All cities")}</option>
              {cities.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </label>
          <button type="button" onClick={locate} aria-label={l("Autour de moi", "Around me")}
            className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border ${near ? "border-brand-700 bg-brand-700 text-white" : "border-slate-300 bg-white text-brand-700"}`}>
            <LocateFixed className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>
        {geoError && <Alert>{geoError}</Alert>}
        <DateFields checkin={checkin} checkout={checkout} setCheckin={setCheckin} setCheckout={setCheckout} lang={lang} />
        <Counter value={guests} set={setGuests} label={l("Personnes", "Guests")} />
        <div className="flex gap-2">
          <label className="flex h-11 min-w-0 flex-1 items-center gap-2 rounded-xl border border-slate-300 bg-white px-3">
            <Search className="h-4 w-4 shrink-0 text-slate-500" aria-hidden="true" />
            <input className="min-w-0 flex-1 bg-transparent text-sm outline-none" placeholder={l("Ex. : appart climatisé à Kribi, hôtel avec piscine…", "E.g. flat with AC in Kribi, hotel with pool…")} value={q} onChange={(e) => setQ(e.target.value)} />
          </label>
          <button type="button" onClick={() => setFilters(!filters)} className={`flex h-11 items-center gap-1.5 rounded-xl border px-3 text-sm font-semibold ${filters ? "border-brand-700 bg-brand-700 text-white" : "border-slate-300 bg-white"}`}>
            <SlidersHorizontal className="h-4 w-4" aria-hidden="true" />{l("Filtres", "Filters")}{amenities.length + (type ? 1 : 0) + (maxPrice ? 1 : 0) + (district ? 1 : 0) > 0 && ` (${amenities.length + (type ? 1 : 0) + (maxPrice ? 1 : 0) + (district ? 1 : 0)})`}
          </button>
        </div>
        {chips.length > 0 && (
          <div className="no-scrollbar -mx-4 flex gap-2 overflow-x-auto px-4">
            {chips.map((c) => (
              <button key={c.key} type="button" onClick={() => setIgnore([...ignore, c.key])} aria-label={`${l("Retirer", "Remove")} ${c.label}`}
                className="flex shrink-0 items-center gap-1 rounded-full border border-gold-300 bg-gold-50 px-3 py-1.5 text-sm font-semibold text-ink">
                {c.label}<X className="h-3.5 w-3.5 text-slate-500" aria-hidden="true" />
              </button>
            ))}
          </div>
        )}
        {filters && (
          <div className="space-y-3 rounded-2xl border border-slate-200 bg-white p-3">
            <input className="input" placeholder={l("Quartier", "District")} value={district} onChange={(e) => setDistrict(e.target.value)} />
            <div className="grid grid-cols-2 gap-2">
              <select className="input" value={type} onChange={(e) => setType(e.target.value)} aria-label={l("Type de logement", "Type of stay")}>
                <option value="">{l("Tous les types", "All types")}</option>
                {Object.entries(LODGING_TYPES).map(([k, t]) => <option key={k} value={k}>{tx(lang, t)}</option>)}
              </select>
              <input className="input" inputMode="numeric" placeholder={l("Prix max. par nuit", "Max price per night")} value={maxPrice}
                onChange={(e) => setMaxPrice(e.target.value.replace(/\D/g, ""))} />
            </div>
            <div className="flex flex-wrap gap-1.5">
              {Object.entries(AMENITIES).map(([k, a]) => {
                const on = amenities.includes(k);
                return (
                  <button key={k} type="button" onClick={() => setAmenities(on ? amenities.filter((x) => x !== k) : [...amenities, k])}
                    className={`flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-semibold ${on ? "border-brand-700 bg-brand-700 text-white" : "border-slate-300 bg-white"}`}>
                    <a.icon className="h-3.5 w-3.5" aria-hidden="true" />{tx(lang, a.t)}
                  </button>
                );
              })}
            </div>
            <button type="button" className="text-sm font-semibold text-brand-700" onClick={() => { setAmenities([]); setType(""); setMaxPrice(""); setDistrict(""); }}>
              {l("Effacer les filtres", "Clear filters")}
            </button>
          </div>
        )}
        <div className="flex items-center justify-between pt-1">
          <span className="text-sm text-slate-600">{rows ? l(`${total} établissement${total > 1 ? "s" : ""}`, `${total} propert${total > 1 ? "ies" : "y"}`) : ""}</span>
          <div className="flex items-center gap-2">
            <select className="h-9 rounded-lg border border-slate-300 bg-white px-2 text-sm" value={sort} onChange={(e) => setSort(e.target.value)} aria-label={l("Trier", "Sort")}>
              <option value="recommended">{l("Recommandés", "Recommended")}</option>
              <option value="price_asc">{l("Prix croissant", "Price: low to high")}</option>
              <option value="price_desc">{l("Prix décroissant", "Price: high to low")}</option>
              <option value="rating">{l("Mieux notés", "Best rated")}</option>
              {near && <option value="distance">{l("Plus proches", "Nearest")}</option>}
            </select>
            <div className="flex rounded-lg border border-slate-300 bg-white p-0.5">
              <button type="button" onClick={() => setView("list")} aria-label={l("Liste", "List")} className={`rounded-md p-1.5 ${view === "list" ? "bg-brand-700 text-white" : ""}`}><List className="h-4 w-4" aria-hidden="true" /></button>
              <button type="button" onClick={() => setView("map")} aria-label={l("Carte", "Map")} className={`rounded-md p-1.5 ${view === "map" ? "bg-brand-700 text-white" : ""}`}><MapIcon className="h-4 w-4" aria-hidden="true" /></button>
            </div>
          </div>
        </div>
      </div>
      <div className="px-4 pt-3">
        {view === "map" && (
          <div className="mb-3">
            <PlaceMap pins={pins} onSelect={(code) => { setActive(code); document.getElementById(`pl-${code}`)?.scrollIntoView({ behavior: "smooth", block: "center" }); }}
              className="h-[55vh]" center={near ?? undefined} />
          </div>
        )}
        {!rows ? <Spinner /> : rows.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center text-sm text-slate-600">
            {l("Aucun logement libre avec ces critères. Changez les dates ou la ville.", "Nothing free with these criteria. Change the dates or the city.")}
          </div>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2">
            {rows.map((r, i) => (
              <Link key={r.id} id={`pl-${r.code}`} to={`/hebergement/${r.code}${stayQs}`} onClick={() => recordClick(logId, r.id, i)}
                className={`block overflow-hidden rounded-2xl border bg-white ${active === r.code ? "border-brand-700 ring-2 ring-brand-700/30" : "border-slate-200"}`}>
                <div className="relative h-48 bg-gradient-to-br from-brand-100 to-gold-100">
                  {r.photoKey && <img src={fileUrl(r.photoKey)!} alt="" className="h-full w-full object-cover" loading="lazy" />}
                  <span className="absolute left-2.5 top-2.5 rounded-full bg-brand-950/80 px-2.5 py-1 text-xs font-bold text-white">{tx(lang, LODGING_TYPES[r.type] ?? LODGING_TYPES.other)}</span>
                </div>
                <div className="space-y-1 p-3.5">
                  <div className="flex items-start justify-between gap-2">
                    <span className="font-display font-extrabold leading-snug">{r.name} {r.stars ? <span className="text-gold-500">{"★".repeat(r.stars)}</span> : null}</span>
                    <BadgeCheck className="h-5 w-5 shrink-0 text-brand-700" aria-label={l("Vérifié par NOHIVO", "Verified by NOHIVO")} />
                  </div>
                  <div className="text-[13px] text-slate-600">{[r.district, r.city].filter(Boolean).join(", ")}{r.distanceKm != null && ` · ${r.distanceKm.toFixed(1)} km`}</div>
                  <div className="flex items-end justify-between gap-2 pt-1">
                    <span className="flex items-center gap-1 text-[13px]">
                      {r.reviews > 0 ? <><Star className="h-3.5 w-3.5 fill-gold-400 text-gold-500" aria-hidden="true" /><b>{r.rating?.toFixed(1)}</b><span className="text-slate-500">({r.reviews})</span></>
                        : <span className="text-slate-500">{l("Nouveau", "New")}</span>}
                    </span>
                    {r.fromPriceMinor != null && (
                      <span className="text-right">
                        <span className="text-xs text-slate-500">{l("dès ", "from ")}</span>
                        <span className="font-extrabold text-brand-700">{formatMoney(r.fromPriceMinor, r.currency, lang)}</span>
                        <span className="text-xs text-slate-500">{l(" /nuit", " /night")}</span>
                      </span>
                    )}
                  </div>
                </div>
              </Link>
            ))}
          </div>
        )}
        {nights > 0 && rows && rows.length > 0 && (
          <p className="mt-4 text-center text-xs text-slate-500">{l(`Prix affichés par nuit, pour ${nights} nuit${nights > 1 ? "s" : ""} du ${formatDay(checkin, lang)} au ${formatDay(checkout, lang)}.`,
            `Prices per night, for ${nights} night${nights > 1 ? "s" : ""} from ${formatDay(checkin, lang)} to ${formatDay(checkout, lang)}.`)}</p>
        )}
        {!near && <KnownHotels country={country} city={cities.find((c) => c.id === city)?.name} q={q} />}
        <div className="mt-6 text-center">
          <Link to="/hebergement/sejours" className="btn-outline inline-flex"><CalendarDays className="h-4 w-4" aria-hidden="true" />{l("Mes séjours", "My stays")}</Link>
        </div>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Establishment page                                                  */
/* ------------------------------------------------------------------ */

function Gallery({ photos, name }: { photos: { key: string; caption: string | null }[]; name: string }) {
  const { lang } = useI18n();
  const [open, setOpen] = useState<number | null>(null);
  if (!photos.length) return <div className="h-56 bg-gradient-to-br from-brand-100 to-gold-100" />;
  const main = photos.slice(0, 5);
  return (
    <>
      <div className="relative grid h-64 grid-cols-4 grid-rows-2 gap-1 overflow-hidden sm:h-80 sm:rounded-2xl">
        {main.map((p, i) => (
          <button key={p.key} type="button" onClick={() => setOpen(i)}
            className={`${i === 0 ? "col-span-4 row-span-2 sm:col-span-2" : "hidden sm:block"} relative overflow-hidden bg-slate-100`}>
            <img src={fileUrl(p.key)!} alt={p.caption ?? name} className="h-full w-full object-cover" loading={i ? "lazy" : "eager"} />
          </button>
        ))}
        <button type="button" onClick={() => setOpen(0)} className="absolute bottom-3 right-3 flex items-center gap-1.5 rounded-full bg-white/95 px-3 py-1.5 text-xs font-bold shadow">
          <Grid3x3 className="h-4 w-4" aria-hidden="true" />{lang === "en" ? `${photos.length} photos` : `${photos.length} photos`}
        </button>
      </div>
      {open !== null && (
        <div className="fixed inset-0 z-[70] flex flex-col bg-black" role="dialog" aria-modal="true">
          <div className="flex items-center justify-between p-3 text-white">
            <span className="text-sm">{open + 1} / {photos.length}</span>
            <button type="button" onClick={() => setOpen(null)} className="rounded-full p-2 hover:bg-white/10" aria-label="Fermer"><X className="h-6 w-6" aria-hidden="true" /></button>
          </div>
          <div className="relative flex flex-1 items-center justify-center">
            <img src={fileUrl(photos[open].key)!} alt={photos[open].caption ?? name} className="max-h-full max-w-full object-contain" />
            <button type="button" className="absolute left-2 rounded-full bg-white/15 p-2 text-white" onClick={() => setOpen((open - 1 + photos.length) % photos.length)} aria-label="Précédente">
              <ChevronLeft className="h-6 w-6" aria-hidden="true" />
            </button>
            <button type="button" className="absolute right-2 rounded-full bg-white/15 p-2 text-white" onClick={() => setOpen((open + 1) % photos.length)} aria-label="Suivante">
              <ChevronRight className="h-6 w-6" aria-hidden="true" />
            </button>
          </div>
          {photos[open].caption && <p className="p-3 text-center text-sm text-white/80">{photos[open].caption}</p>}
        </div>
      )}
    </>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="border-t border-slate-200 px-4 py-5">
      <h2 className="mb-3 font-display text-lg font-extrabold">{title}</h2>
      {children}
    </section>
  );
}

export function EstablishmentView({ page, preview = false }: { page: PlacePage; preview?: boolean }) {
  const { lang } = useI18n();
  const l = (fr: string, en: string) => (lang === "en" ? en : fr);
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const [checkin, setCheckin] = useState(params.get("checkin") ?? addDays(today(), 1));
  const [checkout, setCheckout] = useState(params.get("checkout") ?? addDays(today(), 2));
  const [guests, setGuests] = useState(Number(params.get("guests") ?? 2));
  const e = page.establishment;
  const units = page.units;
  const nights = nightsBetween(checkin, checkout);
  const datesChanged = checkin !== params.get("checkin") || checkout !== params.get("checkout") || String(guests) !== params.get("guests");
  const generalPhotos = page.photos.filter((p) => !p.unitId);
  const allPhotos = [...generalPhotos, ...page.photos.filter((p) => p.unitId)];
  const amenities = Array.from(new Set([...e.amenities, ...units.flatMap((u) => u.amenities)]));
  const book = (u: PlaceUnit) => navigate(`/hebergement/reserver${qs({ unit: u.id, code: e.code, checkin, checkout, guests })}`);
  return (
    <div className="mx-auto max-w-3xl pb-28">
      {!preview && <Header back="/hebergement" />}
      <Gallery photos={allPhotos} name={e.name} />
      <div className="space-y-2 px-4 py-4">
        <div className="flex flex-wrap items-center gap-2">
          <span className="rounded-full bg-brand-50 px-2.5 py-0.5 text-xs font-bold text-brand-800">{tx(lang, LODGING_TYPES[e.type] ?? LODGING_TYPES.other)}</span>
          {e.status === "verified" && <span className="flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-bold text-emerald-800">
            <BadgeCheck className="h-3.5 w-3.5" aria-hidden="true" />{l("Vérifié par NOHIVO", "Verified by NOHIVO")}</span>}
        </div>
        <h1 className="font-display text-[26px] font-extrabold leading-tight">{e.name} {e.stars ? <span className="text-gold-500 text-xl">{"★".repeat(e.stars)}</span> : null}</h1>
        <p className="flex items-start gap-1.5 text-sm text-slate-600"><MapPin className="mt-0.5 h-4 w-4 shrink-0 text-brand-700" aria-hidden="true" />
          {[e.address, e.district, e.city, lang === "en" ? e.countryEn : e.countryFr].filter(Boolean).join(", ")}</p>
        {e.reviews > 0 && <div className="flex items-center gap-2 text-sm"><Stars value={e.rating ?? 0} /><b>{e.rating?.toFixed(1)}</b>
          <span className="text-slate-500">{l(`${e.reviews} avis`, `${e.reviews} reviews`)}</span></div>}
      </div>
      {e.description && <Section title={l("Présentation", "About")}><p className="whitespace-pre-line text-[15px] leading-relaxed text-slate-700">{e.description}</p></Section>}
      {amenities.length > 0 && (
        <Section title={l("Équipements", "Amenities")}>
          <ul className="grid grid-cols-2 gap-2.5">
            {amenities.filter((a) => AMENITIES[a]).map((a) => {
              const A = AMENITIES[a];
              return <li key={a} className="flex items-center gap-2 text-sm"><A.icon className="h-5 w-5 text-brand-700" aria-hidden="true" />{tx(lang, A.t)}</li>;
            })}
          </ul>
        </Section>
      )}
      {!units.length && !preview ? (
        <Section title={l("Réservation", "Booking")}>
          <p className="text-sm text-slate-600">{l("Les chambres et les prix arrivent bientôt.", "Rooms and prices are coming soon.")}</p>
        </Section>
      ) : (
      <Section title={units.some((u) => u.kind === "conference") ? l("Chambres, suites et salles de conférence", "Rooms, suites and conference rooms") : l("Choisir un logement", "Choose a room")}>
        <div className="space-y-2.5">
          <DateFields checkin={checkin} checkout={checkout} setCheckin={setCheckin} setCheckout={setCheckout} lang={lang} />
          <Counter value={guests} set={setGuests} label={l("Personnes", "Guests")} />
          {datesChanged && !preview && (
            <button type="button" className="btn-primary w-full" onClick={() => setParams({ checkin, checkout, guests: String(guests) }, { replace: true })}>
              {l("Voir les disponibilités", "Check availability")}
            </button>
          )}
        </div>
        <div className="mt-4 space-y-3">
          {[...units].sort((a, b) => Number(a.kind === "conference") - Number(b.kind === "conference")).map((u) => {
            const photos = page.photos.filter((p) => p.unitId === u.id);
            const ok = u.stay && u.stay.available > 0 && u.stay.totalMinor != null;
            return (
              <article key={u.id} className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
                {photos[0] && <img src={fileUrl(photos[0].key)!} alt="" className="h-40 w-full object-cover" loading="lazy" />}
                <div className="space-y-1.5 p-3.5">
                  <div className="flex items-baseline justify-between gap-2">
                    <h3 className="font-display font-extrabold">{u.name}</h3>
                    <span className="whitespace-nowrap font-extrabold text-brand-700">{formatMoney(u.priceNightMinor, e.currency, lang)}<span className="text-xs font-medium text-slate-500"> /{stayUnit(u.kind, 1, lang)}</span></span>
                  </div>
                  <p className="text-[13px] text-slate-600">{[tx(lang, UNIT_KINDS[u.kind] ?? UNIT_KINDS.other), l(`${u.maxGuests} pers. max.`, `up to ${u.maxGuests}`), u.beds,
                    u.sizeM2 ? `${u.sizeM2} m²` : null, u.minNights > 1 ? `${u.minNights} ${stayUnit(u.kind, u.minNights, lang)} min.` : null].filter(Boolean).join(" · ")}</p>
                  {u.description && <p className="text-sm text-slate-700">{u.description}</p>}
                  {u.amenities.length > 0 && <p className="text-[13px] text-slate-600">{u.amenities.filter((a) => AMENITIES[a]).map((a) => tx(lang, AMENITIES[a].t)).join(" · ")}</p>}
                  {u.stayFeeMinor > 0 && <p className="text-[13px] text-slate-600">{l("Frais de séjour", "Stay fee")} : {formatMoney(u.stayFeeMinor, e.currency, lang)}</p>}
                  {!preview && u.stay && (
                    <div className="flex items-center justify-between gap-2 pt-1.5">
                      {ok ? <span className="text-sm">{`${u.stay.nights} ${stayUnit(u.kind, u.stay.nights ?? 0, lang)}${lang === "en" ? ":" : " :"} `}
                        <b>{formatMoney(u.stay.totalMinor!, e.currency, lang)}</b></span>
                        : <span className="text-sm font-semibold text-red-700">{u.stay.error === "place_too_many_guests" ? l("Trop de personnes", "Too many guests")
                          : u.stay.error === "place_min_nights" ? `${u.minNights} ${stayUnit(u.kind, u.minNights, lang)} minimum` : l("Complet à ces dates", "Full on these dates")}</span>}
                      <button type="button" className="btn-primary px-5" disabled={!ok || datesChanged || nights < 1} onClick={() => book(u)}>{l("Réserver", "Book")}</button>
                    </div>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      </Section>
      )}
      <Section title={l("Conditions", "Conditions")}>
        <dl className="space-y-2 text-sm">
          <div className="flex justify-between gap-3"><dt className="text-slate-600">{l("Arrivée", "Check-in")}</dt><dd className="font-semibold">{l("à partir de ", "from ")}{e.checkinFrom}</dd></div>
          <div className="flex justify-between gap-3"><dt className="text-slate-600">{l("Départ", "Check-out")}</dt><dd className="font-semibold">{l("jusqu'à ", "until ")}{e.checkoutUntil}</dd></div>
          <div><dt className="text-slate-600">{l("Annulation", "Cancellation")} : <b className="text-ink">{tx(lang, POLICIES[e.cancellationPolicy]?.t ?? POLICIES.moderate.t)}</b></dt>
            <dd className="text-slate-600">{tx(lang, POLICIES[e.cancellationPolicy]?.d ?? POLICIES.moderate.d)}</dd></div>
          {e.houseRules && <div><dt className="text-slate-600">{l("Règlement", "House rules")}</dt><dd className="whitespace-pre-line">{e.houseRules}</dd></div>}
        </dl>
      </Section>
      {e.lat != null && e.lng != null && (
        <Section title={l("Emplacement", "Location")}>
          <PlaceMap pins={[{ id: e.code, lat: e.lat, lng: e.lng, label: "" }]} className="h-56" />
        </Section>
      )}
      <Section title={l("Avis des clients", "Guest reviews")}>
        {page.reviews.length === 0 ? <p className="text-sm text-slate-600">{l("Pas encore d'avis. Les avis viennent de clients qui ont séjourné ici.", "No reviews yet. Reviews come from guests who stayed here.")}</p> : (
          <>
            {page.scores.length > 0 && <div className="mb-4 grid grid-cols-2 gap-x-4 gap-y-1.5 text-sm">
              {page.scores.filter((s) => SCORE_KEYS[s.key]).map((s) => (
                <div key={s.key} className="flex items-center justify-between gap-2"><span className="text-slate-600">{tx(lang, SCORE_KEYS[s.key])}</span><b>{s.avg.toFixed(1)}</b></div>
              ))}
            </div>}
            <ul className="space-y-4">
              {page.reviews.map((r) => (
                <li key={r.id} className="space-y-1">
                  <div className="flex items-center gap-2 text-sm"><b>{r.firstName}</b><Stars value={r.rating} /><span className="text-slate-500">{r.stayMonth}</span></div>
                  {r.comment && <p className="text-sm text-slate-700">{r.comment}</p>}
                  {r.ownerReply && <p className="ml-3 border-l-2 border-gold-300 pl-3 text-sm text-slate-600"><b>{l("Réponse de l'établissement", "Reply from the property")} : </b>{r.ownerReply}</p>}
                </li>
              ))}
            </ul>
          </>
        )}
      </Section>
      {e.phone && <Section title={l("Coordonnées", "Contact")}>
        <a href={`tel:${e.phone}`} className="flex items-center gap-2 text-sm font-semibold text-brand-700"><Phone className="h-4 w-4" aria-hidden="true" />{e.phone}</a>
      </Section>}
      {!preview && <Link to={`/hebergement/${e.code}/signaler`} className="block text-center text-xs font-semibold text-slate-500 underline">{l("Signaler cette annonce", "Report this listing")}</Link>}
    </div>
  );
}

export function PlaceEstablishmentPage() {
  const { code = "" } = useParams();
  const [params] = useSearchParams();
  const { lang } = useI18n();
  const [page, setPage] = useState<PlacePage | null>(null);
  const [error, setError] = useState(false);
  const key = `${code}?${params.get("checkin")}${params.get("checkout")}${params.get("guests")}`;
  useEffect(() => {
    api.get<PlacePage>(`/place/establishments/${code}${qs({ checkin: params.get("checkin") ?? addDays(today(), 1), checkout: params.get("checkout") ?? addDays(today(), 2), guests: params.get("guests") ?? 2 })}`)
      .then(setPage).catch(() => setError(true));
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  if (error) return <div className="mx-auto max-w-3xl"><Header back="/hebergement" /><div className="p-8 text-center text-slate-600">{lang === "en" ? "This property is not available." : "Cet établissement n'est pas disponible."}</div></div>;
  if (!page) return <Spinner />;
  return <EstablishmentView page={page} />;
}

/* ------------------------------------------------------------------ */
/* Booking                                                             */
/* ------------------------------------------------------------------ */

interface Quote { unitName: string; establishmentName: string; nights: number; nightly: { date: string; priceMinor: number }[]; nightsMinor: number;
  stayFeeMinor: number; totalMinor: number; currency: string; policy: string; available: number; walletMinor: number }

export function PlaceCheckoutPage() {
  const { lang } = useI18n();
  const l = (fr: string, en: string) => (lang === "en" ? en : fr);
  const { user } = useAuth();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const unit = params.get("unit") ?? "";
  const checkin = params.get("checkin") ?? "";
  const checkout = params.get("checkout") ?? "";
  const guests = Number(params.get("guests") ?? 1);
  const [quote, setQuote] = useState<Quote | null>(null);
  const [name, setName] = useState(user ? `${user.firstName} ${user.lastName ?? ""}`.trim() : "");
  const [phone, setPhone] = useState(user?.phone ?? "");
  const [note, setNote] = useState("");
  // One key per booking attempt: a second tap or a lost connection never pays twice.
  const [requestKey] = useState(() => crypto.randomUUID());
  const { msg, busy, run } = usePlaceAction();
  const load = () => api.get<Quote>(`/me/place/bookings/quote${qs({ unitId: unit, checkin, checkout, guests })}`).then(setQuote);
  useEffect(() => { run(load); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  // Mobile Money first, the wallet when it holds enough (Romaric, 2026-12-20).
  const payState = usePayState("momo");
  const { info: walletInfo } = useWalletInfo(!!user);
  const momo = useMomoPay();
  const wallet = walletInfo && quote ? { ...walletInfo, totalMinor: quote.walletMinor } : null;
  const book = async () => {
    const r = await api.post<{ id: string }>("/me/place/bookings", { unitId: unit, checkin, checkout, guests, guestName: name, guestPhone: phone || null, note: note || null, requestKey });
    navigate(`/hebergement/sejours/${r.id}?nouveau=1`, { replace: true });
  };
  const pay = () => run(async () => {
    if (payState.method === "momo" && quote) await momo.run(quote.totalMinor, payState.momo, book);
    else await book();
  });
  const enough = quote ? payReady(payState.method, payState.momo, quote.totalMinor, wallet) : false;
  return (
    <div className="mx-auto max-w-xl pb-10">
      <Header title="PLACE" />
      <div className="space-y-4 p-4">
        <h1 className="font-display text-2xl font-extrabold">{l("Votre réservation", "Your booking")}</h1>
        {!quote && !msg && <Spinner />}
        {msg && <Alert kind={msg.kind}>{msg.text}</Alert>}
        {quote && (
          <>
            <div className="rounded-2xl border border-slate-200 bg-white p-4">
              <p className="font-display text-lg font-extrabold">{quote.establishmentName}</p>
              <p className="text-sm text-slate-600">{quote.unitName} · {l(`${guests} pers.`, `${guests} guest${guests > 1 ? "s" : ""}`)}</p>
              <p className="mt-2 text-sm font-semibold">{formatDay(checkin, lang, true)} → {formatDay(checkout, lang, true)}</p>
              <ul className="mt-3 space-y-1 border-t border-slate-100 pt-3 text-sm">
                {quote.nightly.map((n) => <li key={n.date} className="flex justify-between"><span className="text-slate-600">{formatDay(n.date, lang)}</span><span>{formatMoney(n.priceMinor, quote.currency, lang)}</span></li>)}
                {quote.stayFeeMinor > 0 && <li className="flex justify-between"><span className="text-slate-600">{l("Frais de séjour", "Stay fee")}</span><span>{formatMoney(quote.stayFeeMinor, quote.currency, lang)}</span></li>}
                <li className="flex justify-between border-t border-slate-100 pt-2 text-base font-extrabold"><span>{l("Total", "Total")}</span><span>{formatMoney(quote.totalMinor, quote.currency, lang)}</span></li>
              </ul>
              <p className="mt-3 text-xs text-slate-600"><b>{tx(lang, POLICIES[quote.policy]?.t ?? POLICIES.moderate.t)}</b> · {tx(lang, POLICIES[quote.policy]?.d ?? POLICIES.moderate.d)}</p>
            </div>
            <div className="space-y-2.5 rounded-2xl border border-slate-200 bg-white p-4">
              <label className="block text-sm font-semibold">{l("Nom du client principal", "Main guest's name")}
                <input className="input mt-1" value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" /></label>
              <label className="block text-sm font-semibold">{l("Téléphone", "Phone")}
                <input className="input mt-1" value={phone} onChange={(e) => setPhone(e.target.value)} inputMode="tel" autoComplete="tel" /></label>
              <label className="block text-sm font-semibold">{l("Message à l'établissement (facultatif)", "Message to the property (optional)")}
                <textarea className="input mt-1 min-h-20" value={note} onChange={(e) => setNote(e.target.value)} maxLength={1000} /></label>
            </div>
            <div className="rounded-2xl border border-slate-200 bg-white p-4 text-sm">
              <PayChoice methods={["momo", "wallet"]} method={payState.method} onMethod={payState.setMethod} momo={payState.momo} onMomo={payState.setMomo}
                amountMinor={quote.totalMinor} wallet={wallet} />
            </div>
            {momo.element}
            <button type="button" className="btn-primary w-full py-3 text-base" disabled={busy || momo.waiting || !enough || name.trim().length < 2 || quote.available < 1} onClick={pay}>
              {busy ? "…" : l(`Payer ${formatMoney(quote.totalMinor, quote.currency, lang)}`, `Pay ${formatMoney(quote.totalMinor, quote.currency, lang)}`)}
            </button>
          </>
        )}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Stays                                                               */
/* ------------------------------------------------------------------ */

export function StayBadge({ state }: { state: string }) {
  const { lang } = useI18n();
  const s = STAY_STATES[state] ?? STAY_STATES.confirmed;
  return <span className={`rounded-full px-2.5 py-0.5 text-xs font-bold ${s.tone}`}>{tx(lang, s.t)}</span>;
}

export function StayProgress({ checkinAt, checkoutAt, state }: { checkinAt: string; checkoutAt: string; state: string }) {
  const { lang } = useI18n();
  const l = (fr: string, en: string) => (lang === "en" ? en : fr);
  const [now, setNow] = useState(Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 60000); return () => clearInterval(t); }, []);
  const start = new Date(checkinAt).getTime();
  const end = new Date(checkoutAt).getTime();
  const p = Math.max(0, Math.min(1, (now - start) / Math.max(1, end - start)));
  const left = Math.max(0, end - now);
  const spent = Math.max(0, Math.min(now, end) - start);
  const dur = (ms: number) => {
    const d = Math.floor(ms / 86400000);
    const h = Math.floor((ms % 86400000) / 3600000);
    return d > 0 ? l(`${d} j ${h} h`, `${d} d ${h} h`) : l(`${h} h`, `${h} h`);
  };
  if (["cancelled", "no_show"].includes(state)) return null;
  return (
    <div className="space-y-1">
      <div className="h-2.5 overflow-hidden rounded-full bg-slate-200" role="progressbar" aria-valuenow={Math.round(p * 100)} aria-valuemin={0} aria-valuemax={100}>
        <div className={`h-full rounded-full ${state === "departing" ? "bg-amber-500" : "bg-brand-700"}`} style={{ width: `${Math.round(p * 100)}%` }} />
      </div>
      <div className="flex justify-between text-xs text-slate-600">
        <span>{Math.round(p * 100)} % · {l("écoulé", "spent")} {dur(spent)}</span>
        <span>{p >= 1 ? l("Terminé", "Over") : `${l("reste", "left")} ${dur(left)}`}</span>
      </div>
    </div>
  );
}

export function MyStaysPage() {
  const { lang } = useI18n();
  const l = (fr: string, en: string) => (lang === "en" ? en : fr);
  const [rows, setRows] = useState<PlaceBooking[] | null>(null);
  useEffect(() => { api.get<{ bookings: PlaceBooking[] }>("/me/place/bookings").then((r) => setRows(r.bookings)).catch(() => setRows([])); }, []);
  return (
    <div className="mx-auto max-w-2xl pb-10">
      <Header back="/hebergement" />
      <div className="space-y-3 p-4">
        <h1 className="font-display text-2xl font-extrabold">{l("Mes séjours", "My stays")}</h1>
        {!rows ? <Spinner /> : rows.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center">
            <p className="text-sm text-slate-600">{l("Aucune réservation pour le moment.", "No bookings yet.")}</p>
            <Link to="/hebergement" className="btn-primary mt-4 inline-flex">{l("Trouver un logement", "Find a stay")}</Link>
          </div>
        ) : rows.map((b) => (
          <Link key={b.id} to={`/hebergement/sejours/${b.id}`} className="flex gap-3 overflow-hidden rounded-2xl border border-slate-200 bg-white p-2.5">
            <div className="h-24 w-24 shrink-0 overflow-hidden rounded-xl bg-gradient-to-br from-brand-100 to-gold-100">
              {b.photoKey && <img src={fileUrl(b.photoKey)!} alt="" className="h-full w-full object-cover" loading="lazy" />}
            </div>
            <div className="min-w-0 flex-1 space-y-1">
              <div className="flex items-start justify-between gap-2"><b className="truncate">{b.establishmentName}</b><StayBadge state={b.state} /></div>
              <p className="text-[13px] text-slate-600">{formatDay(b.checkin, lang)} → {formatDay(b.checkout, lang)} · {b.unitName}</p>
              <p className="text-xs text-slate-500">{b.reference}</p>
              {["in_stay", "departing", "arrival_expected"].includes(b.state) && <StayProgress checkinAt={b.checkinAt} checkoutAt={b.checkoutAt} state={b.state} />}
            </div>
          </Link>
        ))}
      </div>
    </div>
  );
}

export function StayPage({ extra }: { extra?: (b: PlaceBooking, reload: () => void) => ReactNode }) {
  const { id = "" } = useParams();
  const [params] = useSearchParams();
  const { lang } = useI18n();
  const l = (fr: string, en: string) => (lang === "en" ? en : fr);
  const [b, setB] = useState<PlaceBooking | null>(null);
  const [cancelOpen, setCancelOpen] = useState(false);
  const [reason, setReason] = useState("");
  const { msg, busy, run } = usePlaceAction();
  const load = () => api.get<{ booking: PlaceBooking }>(`/me/place/bookings/${id}`).then((r) => setB(r.booking));
  useEffect(() => { run(load); }, [id]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!b) return <div className="mx-auto max-w-2xl"><Header back="/hebergement/sejours" />{msg ? <div className="p-4"><Alert>{msg.text}</Alert></div> : <Spinner />}</div>;
  const cancel = () => run(async () => {
    const r = await api.post<{ refundMinor: number }>(`/me/place/bookings/${id}/cancel`, { reason });
    setCancelOpen(false);
    await load();
    return r;
  }, (r) => {
    const refund = (r as { refundMinor: number }).refundMinor;
    return refund > 0 ? l(`Annulée. ${formatMoney(refund, b.currency, lang)} remis sur votre portefeuille.`, `Cancelled. ${formatMoney(refund, b.currency, lang)} back in your wallet.`) : l("Annulée.", "Cancelled.");
  });
  return (
    <div className="mx-auto max-w-2xl pb-10">
      <Header back="/hebergement/sejours" />
      <div className="space-y-4 p-4">
        {params.get("nouveau") && <Alert kind="success">{l("Réservation confirmée et payée.", "Booking confirmed and paid.")}</Alert>}
        {msg && <Alert kind={msg.kind}>{msg.text}</Alert>}
        <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
          {b.photoKey && <img src={fileUrl(b.photoKey)!} alt="" className="h-40 w-full object-cover" />}
          <div className="space-y-2 p-4">
            <div className="flex items-start justify-between gap-2">
              <Link to={`/hebergement/${b.establishmentCode}`} className="font-display text-xl font-extrabold">{b.establishmentName}</Link>
              <StayBadge state={b.state} />
            </div>
            <p className="text-sm text-slate-600">{l("Référence", "Reference")} <b className="text-ink">{b.reference}</b></p>
            <p className="text-sm">{b.unitName} · {l(`${b.guests} pers.`, `${b.guests} guest${b.guests > 1 ? "s" : ""}`)} · {b.guestName}</p>
            <div className="grid grid-cols-2 gap-2 rounded-xl bg-slate-50 p-3 text-sm">
              <div><span className="block text-xs text-slate-500">{l("Arrivée", "Check-in")}</span><b>{formatDay(b.checkin, lang, true)}</b>{b.checkinFrom && <span className="block text-xs">{l("dès ", "from ")}{b.checkinFrom.slice(0, 5)}</span>}</div>
              <div><span className="block text-xs text-slate-500">{l("Départ", "Check-out")}</span><b>{formatDay(b.checkout, lang, true)}</b>{b.checkoutUntil && <span className="block text-xs">{l("avant ", "before ")}{b.checkoutUntil.slice(0, 5)}</span>}</div>
            </div>
            {["arrival_expected", "in_stay", "departing", "finished"].includes(b.state) && <StayProgress checkinAt={b.checkinAt} checkoutAt={b.checkoutAt} state={b.state} />}
            <p className="flex items-start gap-1.5 text-sm text-slate-600"><MapPin className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />{[b.address, b.district, b.city].filter(Boolean).join(", ")}</p>
            {b.onsiteName && <p className="text-sm text-slate-600">{l("Sur place : ", "On site: ")}{b.onsiteName}</p>}
            {b.lat != null && b.lng != null && <a className="text-sm font-semibold text-brand-700" target="_blank" rel="noreferrer"
              href={`https://www.openstreetmap.org/?mlat=${b.lat}&mlon=${b.lng}#map=17/${b.lat}/${b.lng}`}>{l("Voir sur la carte", "See on the map")}</a>}
          </div>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-4 text-sm">
          <div className="flex justify-between"><span>{l("Payé", "Paid")}</span><b>{formatMoney(b.totalMinor, b.currency, lang)}</b></div>
          {b.refundedMinor > 0 && <div className="flex justify-between text-emerald-700"><span>{l("Remboursé", "Refunded")}</span><b>{formatMoney(b.refundedMinor, b.currency, lang)}</b></div>}
          <p className="mt-2 text-xs text-slate-500">{tx(lang, POLICIES[b.cancellationPolicy]?.d ?? POLICIES.moderate.d)}</p>
          {b.cancelReason && <p className="mt-2 text-xs text-slate-600">{l("Annulation", "Cancellation")} : {b.cancelReason}</p>}
          <button type="button" className="mt-3 min-h-[44px] text-sm font-semibold text-brand-700 underline" disabled={busy}
            onClick={() => run(() => api.post(`/me/place/bookings/${id}/receipt`, {}), () => l("Reçu envoyé à votre adresse e-mail.", "Receipt sent to your e-mail address."))}>
            {l("Recevoir mon reçu par e-mail", "Get my receipt by e-mail")}
          </button>
        </div>
        {extra?.(b, () => run(load))}
        {b.status === "confirmed" && b.refundIfCancelled != null && (
          cancelOpen ? (
            <div className="space-y-2 rounded-2xl border border-red-200 bg-white p-4">
              <p className="text-sm">{l("Si vous annulez maintenant, vous récupérez", "If you cancel now, you get back")} <b>{formatMoney(b.refundIfCancelled, b.currency, lang)}</b>.</p>
              <textarea className="input min-h-16" placeholder={l("Raison", "Reason")} value={reason} onChange={(e) => setReason(e.target.value)} />
              <div className="flex gap-2">
                <button type="button" className="btn-outline flex-1" onClick={() => setCancelOpen(false)}>{l("Garder", "Keep")}</button>
                <button type="button" className="btn-danger flex-1" disabled={busy || reason.trim().length < 2} onClick={cancel}>{l("Annuler la réservation", "Cancel booking")}</button>
              </div>
            </div>
          ) : <button type="button" className="w-full text-sm font-semibold text-red-700" onClick={() => setCancelOpen(true)}>{l("Annuler la réservation", "Cancel booking")}</button>
        )}
      </div>
    </div>
  );
}

/** What NOHIVO SMART SEARCH read from the phrase (type, city, guests, budget, equipment). */
interface PlaceUnderstood {
  type?: string; city?: { id: string; name?: string }; guests?: number; maxPrice?: number; amenities: string[]; cheap?: boolean;
}
