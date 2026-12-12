import { useEffect, useState, type ReactNode } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { ArrowLeft, Bath, BedDouble, Calendar, Car, Fuel, KeyRound, MapPin, MessageCircle, Ruler, Search, Settings2, Snowflake, Sofa, Star, Users } from "lucide-react";
import { Alert, BlueCheck, Spinner } from "../../components/ui";
import { api, fileUrl, formatMoney, qs } from "../../lib/api";
import { useAuth } from "../../lib/auth";
import { useI18n } from "../../lib/i18n";
import { L, useAction } from "../../lib/jobs";
import { useCities, useSearchCountry } from "../../lib/ref";
import {
  fuels, labelOf, periodLabel, propertyOffers, propertyTypes, requestStatusLabel, vehicleCategories, whatsappLink,
  type ListingRequest, type Property, type Vehicle,
} from "../../lib/business";

type Kind = "vehicle" | "property";
const PATH: Record<Kind, string> = { vehicle: "/location", property: "/immobilier" };
const API: Record<Kind, string> = { vehicle: "vehicles", property: "properties" };

/** Dark band at the top of each section: back button and "NOHIVO CAR RENTAL". */
export function SectionHeader({ title, back = "/" }: { title: string; back?: string }) {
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

function Chips({ items, value, onChange }: { items: readonly (readonly [string, string])[]; value: string; onChange: (v: string) => void }) {
  return (
    <div className="no-scrollbar -mx-4 flex gap-2 overflow-x-auto px-4 pb-1">
      {items.map(([k, label]) => (
        <button key={k} type="button" onClick={() => onChange(k)}
          className={`h-9 shrink-0 rounded-full border px-4 text-sm font-semibold ${value === k ? "border-brand-700 bg-brand-700 text-white" : "border-slate-300 bg-white text-ink"}`}>
          {label}
        </button>
      ))}
    </div>
  );
}

export function Segmented({ items, value, onChange }: { items: readonly (readonly [string, string])[]; value: string; onChange: (v: string) => void }) {
  return (
    <div className="flex gap-1 rounded-xl bg-slate-100 p-1" role="tablist">
      {items.map(([k, label]) => (
        <button key={k} type="button" role="tab" aria-selected={value === k} onClick={() => onChange(k)}
          className={`h-10 flex-1 rounded-lg text-sm font-bold ${value === k ? "bg-white text-brand-950 shadow-sm" : "text-slate-600"}`}>
          {label}
        </button>
      ))}
    </div>
  );
}

function Company({ name, verified, rating, count }: { name?: string; verified?: boolean; rating?: number; count?: number }) {
  return (
    <span className="flex items-center gap-1.5 text-[13px] text-slate-600">
      <span className="font-semibold text-ink">{name}</span>
      {verified && <BlueCheck className="h-4 w-4" />}
      {!!count && <><Star className="h-3.5 w-3.5 fill-gold-400 text-gold-500" aria-hidden="true" />{rating?.toFixed(1)} ({count})</>}
    </span>
  );
}

function Cover({ photoKey, kind, badge, h = "h-40" }: { photoKey?: string | null; kind: Kind; badge?: string; h?: string }) {
  const Icon = kind === "vehicle" ? Car : KeyRound;
  return (
    <div className={`relative ${h} overflow-hidden bg-gradient-to-br from-brand-100 to-gold-100`}>
      {photoKey ? <img src={fileUrl(photoKey)!} alt="" className="h-full w-full object-cover" loading="lazy" />
        : <div className="flex h-full items-center justify-center text-brand-700/40"><Icon className="h-14 w-14" aria-hidden="true" /></div>}
      {badge && <span className="absolute left-2.5 top-2.5 rounded-full bg-brand-950/80 px-2.5 py-1 text-xs font-bold text-white">{badge}</span>}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Lists                                                               */
/* ------------------------------------------------------------------ */

function useCityChoice() {
  const [country] = useSearchCountry();
  const cities = useCities(country);
  const [city, setCity] = useState(() => localStorage.getItem("nohivo.city") ?? "");
  return { country, cities, city, setCity: (v: string) => { localStorage.setItem("nohivo.city", v); setCity(v); } };
}

function CitySelect({ cities, city, setCity, lang }: { cities: { id: string; name: string }[]; city: string; setCity: (v: string) => void; lang: string }) {
  return (
    <label className="flex h-12 flex-1 items-center gap-2 rounded-xl border border-slate-300 bg-white px-3">
      <MapPin className="h-4 w-4 shrink-0 text-brand-700" aria-hidden="true" />
      <select className="min-w-0 flex-1 bg-transparent text-sm font-semibold outline-none" value={city} onChange={(e) => setCity(e.target.value)} aria-label={L(lang)("Ville", "City")}>
        <option value="">{L(lang)("Toutes les villes", "All cities")}</option>
        {cities.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
      </select>
    </label>
  );
}

export function RentalListPage() {
  const { lang } = useI18n();
  const l = L(lang);
  const { country, cities, city, setCity } = useCityChoice();
  const [category, setCategory] = useState("");
  const [withDriver, setWithDriver] = useState(false);
  const [rows, setRows] = useState<Vehicle[] | null>(null);
  useEffect(() => {
    setRows(null);
    api.get<{ results: Vehicle[] }>(`/listings/vehicles${qs({ country, city, category, withDriver: withDriver ? "1" : undefined })}`)
      .then((r) => setRows(r.results)).catch(() => setRows([]));
  }, [country, city, category, withDriver]);
  const cats = [["", l("Tous", "All")] as const, ...vehicleCategories(lang)];
  return (
    <div className="mx-auto max-w-2xl pb-8">
      <SectionHeader title="CAR RENTAL" />
      <div className="space-y-3 px-4 pt-4">
        <div className="flex gap-2">
          <CitySelect cities={cities} city={city} setCity={setCity} lang={lang} />
          <button type="button" onClick={() => setWithDriver(!withDriver)}
            className={`h-12 shrink-0 rounded-xl border px-3 text-sm font-semibold ${withDriver ? "border-brand-700 bg-brand-700 text-white" : "border-slate-300 bg-white"}`}>
            {l("Avec chauffeur", "With driver")}
          </button>
        </div>
        <Chips items={cats} value={category} onChange={setCategory} />
      </div>
      <List rows={rows} empty={l("Aucun véhicule pour le moment.", "No vehicles yet.")}>
        {rows?.map((v) => (
          <Link key={v.id} to={`/location/${v.id}`} className="block overflow-hidden rounded-2xl border border-slate-200 bg-white">
            <Cover photoKey={v.photoKey} kind="vehicle" badge={v.withDriver ? l("Avec ou sans chauffeur", "With or without driver") : undefined} />
            <div className="space-y-1.5 p-3.5">
              <div className="flex items-baseline justify-between gap-2">
                <span className="font-display font-extrabold">{v.brand} {v.model} {v.year}</span>
                <span className="whitespace-nowrap font-extrabold text-brand-700">{formatMoney(v.priceDayMinor, v.currency, lang)}<span className="text-xs font-medium text-slate-500">{l("/jour", "/day")}</span></span>
              </div>
              <div className="text-[13px] text-slate-600">
                {[v.transmission === "automatic" ? l("Automatique", "Automatic") : l("Manuelle", "Manual"), l(`${v.seats} places`, `${v.seats} seats`), v.airConditioning ? l("Clim", "A/C") : null, v.city].filter(Boolean).join(" · ")}
              </div>
              <Company name={v.companyName} verified={v.companyVerified} rating={v.ratingAvg} count={v.ratingCount} />
            </div>
          </Link>
        ))}
      </List>
    </div>
  );
}

export function RealEstateListPage() {
  const { lang } = useI18n();
  const l = L(lang);
  const { country, cities, city, setCity } = useCityChoice();
  const [offer, setOffer] = useState<"rent" | "sale" | "short_stay">("rent");
  const [type, setType] = useState("");
  const [q, setQ] = useState("");
  const [query, setQuery] = useState("");
  const [rows, setRows] = useState<Property[] | null>(null);
  useEffect(() => {
    const t = setTimeout(() => setQuery(q.trim()), 350);
    return () => clearTimeout(t);
  }, [q]);
  useEffect(() => {
    setRows(null);
    api.get<{ results: Property[] }>(`/listings/properties${qs({ country, city, offer, type, q: query })}`)
      .then((r) => setRows(r.results)).catch(() => setRows([]));
  }, [country, city, offer, type, query]);
  const offers = [["rent", l("Louer", "Rent")], ["sale", l("Acheter", "Buy")], ["short_stay", l("Courte durée", "Short stay")]] as const;
  return (
    <div className="mx-auto max-w-2xl pb-8">
      <SectionHeader title="REAL ESTATE" />
      <div className="space-y-3 px-4 pt-4">
        <Segmented items={offers} value={offer} onChange={(v) => setOffer(v as typeof offer)} />
        <div className="flex gap-2">
          <CitySelect cities={cities} city={city} setCity={setCity} lang={lang} />
        </div>
        <label className="flex h-12 items-center gap-2 rounded-xl border border-slate-300 bg-white px-3">
          <Search className="h-4 w-4 text-slate-500" aria-hidden="true" />
          <input className="min-w-0 flex-1 bg-transparent text-base outline-none" value={q} onChange={(e) => setQ(e.target.value)} placeholder={l("Quartier", "District")} />
        </label>
        <Chips items={[["", l("Tout", "All")] as const, ...propertyTypes(lang)]} value={type} onChange={setType} />
      </div>
      <List rows={rows} empty={l("Aucun bien pour le moment.", "No properties yet.")}>
        {rows?.map((p) => (
          <Link key={p.id} to={`/immobilier/${p.id}`} className="block overflow-hidden rounded-2xl border border-slate-200 bg-white">
            <Cover photoKey={p.photoKey} kind="property" badge={labelOf(propertyOffers(lang), p.offer)} />
            <div className="space-y-1.5 p-3.5">
              <div className="flex items-baseline justify-between gap-2">
                <span className="font-display font-extrabold">{p.title}</span>
                <span className="whitespace-nowrap font-extrabold text-brand-700">{formatMoney(p.priceMinor, p.currency, lang)}<span className="text-xs font-medium text-slate-500">{periodLabel(p.period, lang)}</span></span>
              </div>
              <div className="flex items-center gap-1 text-[13px] text-slate-600">
                <MapPin className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                {[`${p.district}, ${p.city}`, p.bedrooms ? l(`${p.bedrooms} ch.`, `${p.bedrooms} bd`) : null, p.surfaceM2 ? `${p.surfaceM2} m²` : null].filter(Boolean).join(" · ")}
              </div>
              <Company name={p.companyName} verified={p.companyVerified} rating={p.ratingAvg} count={p.ratingCount} />
            </div>
          </Link>
        ))}
      </List>
    </div>
  );
}

function List({ rows, empty, children }: { rows: unknown[] | null; empty: string; children: ReactNode }) {
  if (rows === null) return <div className="py-10"><Spinner /></div>;
  if (!rows.length) return <p className="px-4 py-14 text-center text-sm text-slate-500">{empty}</p>;
  return <div className="space-y-3.5 px-4 pt-4">{children}</div>;
}

/* ------------------------------------------------------------------ */
/* Detail                                                              */
/* ------------------------------------------------------------------ */

function Gallery({ photos, kind }: { photos: { id: string; objectKey: string }[]; kind: Kind }) {
  if (!photos.length) return <Cover kind={kind} h="h-60" />;
  return (
    <div className="no-scrollbar flex snap-x snap-mandatory overflow-x-auto">
      {photos.map((p, i) => (
        <div key={p.id} className="relative h-64 w-full shrink-0 snap-center bg-slate-100">
          <img src={fileUrl(p.objectKey)!} alt="" className="h-full w-full object-cover" loading={i ? "lazy" : "eager"} />
          <span className="absolute bottom-3 right-3 rounded-full bg-brand-950/80 px-2.5 py-1 text-xs font-bold text-white">{i + 1} / {photos.length}</span>
        </div>
      ))}
    </div>
  );
}

const Fact = ({ icon: Icon, children }: { icon: typeof Car; children: ReactNode }) => (
  <div className="flex flex-col items-center gap-1 rounded-xl border border-slate-200 bg-white px-1 py-2.5 text-center text-xs font-semibold text-slate-600">
    <Icon className="h-5 w-5 text-brand-700" aria-hidden="true" />{children}
  </div>
);
const Row = ({ a, b, strong }: { a: string; b: ReactNode; strong?: boolean }) => (
  <div className="flex justify-between border-b border-slate-100 py-2.5 last:border-0">
    <span className="text-slate-600">{a}</span><span className={strong ? "font-extrabold" : "font-semibold"}>{b}</span>
  </div>
);

function CompanyCard({ name, verified, rating, count, phone }: { name?: string; verified?: boolean; rating?: number; count?: number; phone?: string | null }) {
  const { lang } = useI18n();
  const wa = whatsappLink(phone);
  return (
    <div className="flex items-center gap-3 rounded-2xl border border-slate-200 bg-white p-3.5">
      <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-brand-700 font-display font-extrabold text-gold-300">
        {(name ?? "?").split(/\s+/).map((w) => w[0]).slice(0, 2).join("").toUpperCase()}
      </div>
      <div className="min-w-0 flex-1"><Company name={name} verified={verified} rating={rating} count={count} /></div>
      {wa && <a href={wa} target="_blank" rel="noreferrer" aria-label="WhatsApp" className="flex h-11 w-11 items-center justify-center rounded-xl bg-brand-700 text-white"><MessageCircle className="h-5 w-5" aria-hidden="true" /></a>}
      <span className="sr-only">{L(lang)("Entreprise", "Company")}</span>
    </div>
  );
}

const today = () => new Date().toISOString().slice(0, 10);
const plusDays = (d: string, n: number) => new Date(Date.parse(d + "T00:00:00Z") + n * 86_400_000).toISOString().slice(0, 10);
/** Same rule as the server: whole months, then weeks, then days. */
function estimate(v: Vehicle, days: number, driver: boolean) {
  let left = days, total = 0;
  if (v.priceMonthMinor) { total += Math.floor(left / 30) * v.priceMonthMinor; left %= 30; }
  if (v.priceWeekMinor) { total += Math.floor(left / 7) * v.priceWeekMinor; left %= 7; }
  total += left * v.priceDayMinor;
  if (driver) total += days * (v.driverDayMinor ?? 0);
  return total;
}

export function VehiclePage() {
  const { id } = useParams();
  const { lang } = useI18n();
  const l = L(lang);
  const { user } = useAuth();
  const navigate = useNavigate();
  const [v, setV] = useState<Vehicle | null | undefined>(undefined);
  const [start, setStart] = useState(today());
  const [end, setEnd] = useState(plusDays(today(), 3));
  const [driver, setDriver] = useState(false);
  const [sent, setSent] = useState(false);
  const { msg, busy, run } = useAction();
  useEffect(() => { api.get<{ listing: Vehicle }>(`/listings/vehicles/${id}`).then((r) => setV(r.listing)).catch(() => setV(null)); }, [id]);
  if (v === undefined) return <Spinner />;
  if (v === null) return <div className="mx-auto max-w-2xl"><SectionHeader title="CAR RENTAL" back="/location" /><p className="p-6 text-center text-sm text-slate-500">{l("Cette annonce n'est plus disponible.", "This listing is no longer available.")}</p></div>;
  const days = Math.max(1, Math.round((Date.parse(end) - Date.parse(start)) / 86_400_000));
  const total = estimate(v, days, driver);
  const send = () => {
    if (!user) return navigate(`/connexion?next=${encodeURIComponent(`/location/${v.id}`)}`);
    run(() => api.post(`/listings/vehicles/${v.id}/requests`, { startDate: start, endDate: end, withDriver: driver }).then(() => setSent(true)));
  };
  return (
    <div className="mx-auto max-w-2xl pb-48">
      <SectionHeader title="CAR RENTAL" back="/location" />
      <Gallery photos={v.photos ?? []} kind="vehicle" />
      <div className="space-y-4 p-4">
        <div>
          <h1 className="font-display text-2xl font-extrabold">{v.brand} {v.model} {v.year}</h1>
          <Company name={v.companyName} verified={v.companyVerified} rating={v.ratingAvg} count={v.ratingCount} />
        </div>
        <div className="grid grid-cols-4 gap-2">
          <Fact icon={Settings2}>{v.transmission === "automatic" ? l("Automatique", "Automatic") : l("Manuelle", "Manual")}</Fact>
          <Fact icon={Users}>{l(`${v.seats} places`, `${v.seats} seats`)}</Fact>
          <Fact icon={Fuel}>{labelOf(fuels(lang), v.fuel)}</Fact>
          <Fact icon={Snowflake}>{v.airConditioning ? l("Clim", "A/C") : l("Sans clim", "No A/C")}</Fact>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white px-3.5 py-1">
          <Row a={l("Jour", "Day")} b={formatMoney(v.priceDayMinor, v.currency, lang)} strong />
          {v.priceWeekMinor && <Row a={l("Semaine", "Week")} b={formatMoney(v.priceWeekMinor, v.currency, lang)} />}
          {v.priceMonthMinor && <Row a={l("Mois", "Month")} b={formatMoney(v.priceMonthMinor, v.currency, lang)} />}
          {v.withDriver && <Row a={l("Chauffeur", "Driver")} b={`+ ${formatMoney(v.driverDayMinor ?? 0, v.currency, lang)} ${l("/ jour", "/ day")}`} />}
          {v.depositMinor != null && <Row a={l("Caution", "Deposit")} b={formatMoney(v.depositMinor, v.currency, lang)} />}
          <Row a={l("Kilométrage", "Mileage")} b={v.kmPerDay ? l(`${v.kmPerDay} km / jour`, `${v.kmPerDay} km / day`) : l("Illimité", "Unlimited")} />
        </div>
        {v.conditions && <div className="rounded-2xl border border-slate-200 bg-white p-3.5 text-sm text-slate-700">{v.conditions}</div>}
        <div className="flex items-center gap-1 text-sm text-slate-600"><MapPin className="h-4 w-4" aria-hidden="true" />{v.city}</div>
        <CompanyCard name={v.companyName} verified={v.companyVerified} rating={v.ratingAvg} count={v.ratingCount} phone={v.companyPhone} />
      </div>
      <div className="fixed inset-x-0 bottom-0 z-30 border-t border-slate-200 bg-white px-4 pb-[calc(env(safe-area-inset-bottom)+12px)] pt-3 md:static md:mx-4 md:rounded-2xl md:border">
        <div className="mx-auto max-w-2xl space-y-2.5">
          {sent ? <Alert kind="success">{l("Demande envoyée. Vous serez prévenu de la réponse.", "Request sent. You will be told the answer.")}</Alert> : (
            <>
              <div className="grid grid-cols-2 gap-2">
                <label className="flex h-11 items-center gap-2 rounded-xl border border-slate-300 px-2.5 text-sm"><Calendar className="h-4 w-4 text-brand-700" aria-hidden="true" />
                  <input type="date" className="min-w-0 flex-1 bg-transparent text-base outline-none" value={start} min={today()} onChange={(e) => { setStart(e.target.value); if (e.target.value >= end) setEnd(plusDays(e.target.value, 1)); }} aria-label={l("Début", "Start")} /></label>
                <label className="flex h-11 items-center gap-2 rounded-xl border border-slate-300 px-2.5 text-sm"><Calendar className="h-4 w-4 text-brand-700" aria-hidden="true" />
                  <input type="date" className="min-w-0 flex-1 bg-transparent text-base outline-none" value={end} min={plusDays(start, 1)} onChange={(e) => setEnd(e.target.value)} aria-label={l("Fin", "End")} /></label>
              </div>
              {v.withDriver && (
                <label className="flex items-center gap-2 text-sm font-semibold"><input type="checkbox" checked={driver} onChange={(e) => setDriver(e.target.checked)} className="h-5 w-5 accent-brand-700" />{l("Avec chauffeur", "With driver")}</label>
              )}
              <div className="flex justify-between text-sm"><span className="text-slate-600">{l(`${days} jour(s)`, `${days} day(s)`)}</span><span className="font-extrabold">{formatMoney(total, v.currency, lang)}</span></div>
              {msg && <Alert kind={msg.kind}>{msg.text}</Alert>}
              <button type="button" className="btn-gold h-12 w-full" disabled={busy} onClick={send}>{l("Demander la réservation", "Request booking")}</button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

export function PropertyPage() {
  const { id } = useParams();
  const { lang } = useI18n();
  const l = L(lang);
  const { user } = useAuth();
  const navigate = useNavigate();
  const [p, setP] = useState<Property | null | undefined>(undefined);
  const [when, setWhen] = useState("");
  const [message, setMessage] = useState("");
  const [open, setOpen] = useState(false);
  const [sent, setSent] = useState(false);
  const { msg, busy, run } = useAction();
  useEffect(() => { api.get<{ listing: Property }>(`/listings/properties/${id}`).then((r) => setP(r.listing)).catch(() => setP(null)); }, [id]);
  if (p === undefined) return <Spinner />;
  if (p === null) return <div className="mx-auto max-w-2xl"><SectionHeader title="REAL ESTATE" back="/immobilier" /><p className="p-6 text-center text-sm text-slate-500">{l("Cette annonce n'est plus disponible.", "This listing is no longer available.")}</p></div>;
  const send = () => {
    if (!user) return navigate(`/connexion?next=${encodeURIComponent(`/immobilier/${p.id}`)}`);
    run(() => api.post(`/listings/properties/${p.id}/requests`, { visitAt: when ? new Date(when).toISOString() : undefined, message: message || undefined }).then(() => setSent(true)));
  };
  return (
    <div className="mx-auto max-w-2xl pb-40">
      <SectionHeader title="REAL ESTATE" back="/immobilier" />
      <Gallery photos={p.photos ?? []} kind="property" />
      <div className="space-y-4 p-4">
        <div>
          <span className="text-xs font-extrabold tracking-wide text-gold-600">{labelOf(propertyOffers(lang), p.offer).toUpperCase()} · {labelOf(propertyTypes(lang), p.type)}</span>
          <h1 className="font-display text-2xl font-extrabold">{p.title}</h1>
          <div className="flex items-center gap-1 text-sm text-slate-600"><MapPin className="h-4 w-4" aria-hidden="true" />{p.district}, {p.city}</div>
          <div className="mt-1.5 font-display text-xl font-extrabold text-brand-700">{formatMoney(p.priceMinor, p.currency, lang)} <span className="text-sm font-medium text-slate-500">{periodLabel(p.period, lang)}</span></div>
        </div>
        <div className="grid grid-cols-4 gap-2">
          {p.bedrooms != null && <Fact icon={BedDouble}>{l(`${p.bedrooms} chambres`, `${p.bedrooms} bedrooms`)}</Fact>}
          {p.bathrooms != null && <Fact icon={Bath}>{l(`${p.bathrooms} sdb`, `${p.bathrooms} baths`)}</Fact>}
          {p.surfaceM2 != null && <Fact icon={Ruler}>{p.surfaceM2} m²</Fact>}
          {p.type !== "land" && <Fact icon={Sofa}>{p.furnished ? l("Meublé", "Furnished") : l("Non meublé", "Unfurnished")}</Fact>}
        </div>
        {(p.deposit || p.agencyFee) && (
          <div className="rounded-2xl border border-slate-200 bg-white px-3.5 py-1">
            {p.deposit && <Row a={l("Caution", "Deposit")} b={p.deposit} />}
            {p.agencyFee && <Row a={l("Frais d'agence", "Agency fee")} b={p.agencyFee} />}
          </div>
        )}
        <p className="whitespace-pre-line rounded-2xl border border-slate-200 bg-white p-3.5 text-sm text-slate-700">{p.description}</p>
        {p.videoUrl && <a href={p.videoUrl} target="_blank" rel="noreferrer" className="btn-outline w-full">{l("Voir la vidéo de visite", "Watch the video tour")}</a>}
        <CompanyCard name={p.companyName} verified={p.companyVerified} rating={p.ratingAvg} count={p.ratingCount} phone={p.companyPhone} />
      </div>
      <div className="fixed inset-x-0 bottom-0 z-30 border-t border-slate-200 bg-white px-4 pb-[calc(env(safe-area-inset-bottom)+12px)] pt-3 md:static md:mx-4 md:rounded-2xl md:border">
        <div className="mx-auto max-w-2xl space-y-2.5">
          {sent ? <Alert kind="success">{l("Demande envoyée. L'agence vous contactera.", "Request sent. The agency will contact you.")}</Alert> : (
            <>
              {open && (
                <>
                  <input type="datetime-local" className="input" value={when} onChange={(e) => setWhen(e.target.value)} aria-label={l("Date souhaitée", "Preferred date")} />
                  <textarea className="input" rows={2} value={message} onChange={(e) => setMessage(e.target.value)} placeholder={l("Message (facultatif)", "Message (optional)")} />
                </>
              )}
              {msg && <Alert kind={msg.kind}>{msg.text}</Alert>}
              <button type="button" className="btn-gold h-12 w-full" disabled={busy} onClick={() => (open ? send() : setOpen(true))}>{l("Demander une visite", "Request a visit")}</button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Client's requests                                                   */
/* ------------------------------------------------------------------ */

export function MyListingRequestsPage() {
  const { lang } = useI18n();
  const l = L(lang);
  const [rows, setRows] = useState<ListingRequest[] | null>(null);
  const { msg, run } = useAction();
  const load = () => api.get<{ requests: ListingRequest[] }>("/me/listing-requests").then((r) => setRows(r.requests)).catch(() => setRows([]));
  useEffect(() => { load(); }, []);
  return (
    <div className="mx-auto max-w-2xl px-4 py-6">
      <h1 className="font-display text-2xl font-bold">{l("Mes réservations et visites", "My bookings and visits")}</h1>
      {msg && <div className="mt-3"><Alert kind={msg.kind}>{msg.text}</Alert></div>}
      {rows === null ? <Spinner /> : !rows.length ? <p className="py-14 text-center text-sm text-slate-500">{l("Aucune demande.", "No requests.")}</p> : (
        <ul className="mt-4 space-y-2.5">
          {rows.map((r) => {
            const wa = r.status === "accepted" ? whatsappLink(r.companyPhone) : null;
            return (
              <li key={r.id} className="space-y-2 rounded-2xl border border-slate-200 bg-white p-3.5">
                <div className="flex items-center gap-3">
                  <div className="h-12 w-14 shrink-0 overflow-hidden rounded-lg bg-slate-100">{r.photoKey && <img src={fileUrl(r.photoKey)!} alt="" className="h-full w-full object-cover" />}</div>
                  <div className="min-w-0 flex-1">
                    <Link to={r.kind === "vehicle" ? `${PATH.vehicle}/${r.vehicleId}` : `${PATH.property}/${r.propertyId}`} className="block truncate font-semibold">{r.listingName}</Link>
                    <span className="block text-xs text-slate-600">{r.companyName} · {r.kind === "vehicle" ? `${r.startDate} → ${r.endDate}` : r.visitAt ? new Date(r.visitAt).toLocaleString(lang === "en" ? "en-GB" : "fr-FR") : l("Visite", "Visit")}</span>
                  </div>
                  <span className="shrink-0 rounded-full bg-slate-100 px-2.5 py-1 text-xs font-bold">{requestStatusLabel(r.status, lang)}</span>
                </div>
                {r.declineReason && <p className="text-sm text-slate-600">{r.declineReason}</p>}
                <div className="flex gap-2">
                  {wa && <a href={wa} target="_blank" rel="noreferrer" className="btn-primary flex-1">WhatsApp</a>}
                  {(r.status === "pending" || r.status === "accepted") && (
                    <button type="button" className="btn-outline flex-1" onClick={() => run(() => api.post(`/me/listing-requests/${r.id}/cancel`).then(load))}>{l("Annuler", "Cancel")}</button>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

export { API as LISTING_API, PATH as LISTING_PATH };
