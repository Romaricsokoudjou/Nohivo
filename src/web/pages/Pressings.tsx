import { useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router";
import { ChevronLeft, Shirt } from "lucide-react";
import { api, formatMoney, qs } from "../lib/api";
import { useI18n } from "../lib/i18n";
import { useAuth } from "../lib/auth";
import { flag } from "../lib/ref";
import { Alert, BlueCheck, Spinner } from "../components/ui";

export interface KgRate { countryCode: string; currencyCode: string; washFold: number | null; washIron: number | null; ironOnly: number | null }
export interface KnownCity { countryCode: string; countryFr: string; countryEn: string; city: string; count: number }
export interface KnownBusiness {
  id: string; name: string; countryCode: string; city: string; districts: string | null; services: string[];
  branchesCount: number | null; photoUrl: string | null; photoCredit: string | null; photoLicense: string | null;
  onNohivo: boolean; proSlug: string | null; verified: boolean;
}

/**
 * Well-known pressings by country and city (Romaric, 2026-12-21). Real businesses found with public sources:
 * "Pas encore sur NOHIVO" until their manager claims them in NOHIVO WORKERS, then a normal page to order.
 */
export function PressingsPage() {
  const { lang, errorText } = useI18n();
  const { user } = useAuth();
  const l = (fr: string, en: string) => (lang === "en" ? en : fr);
  const [params, setParams] = useSearchParams();
  const [cities, setCities] = useState<KnownCity[] | null>(null);
  const [items, setItems] = useState<KnownBusiness[] | null>(null);
  const [error, setError] = useState("");
  const [rate, setRate] = useState<KgRate | null>(null);

  useEffect(() => {
    api.get<{ cities: KnownCity[] }>("/known/pressing/cities").then((r) => setCities(r.cities)).catch((e) => setError(errorText(e.code)));
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const countries = useMemo(() => {
    const seen = new Map<string, { code: string; name: string }>();
    for (const c of cities ?? []) if (!seen.has(c.countryCode)) seen.set(c.countryCode, { code: c.countryCode, name: lang === "en" ? c.countryEn : c.countryFr });
    return [...seen.values()];
  }, [cities, lang]);

  // The client's own country first when it holds pressings, else Cameroon, else the first one listed.
  const country = params.get("pays")
    ?? (countries.some((c) => c.code === user?.countryCode) ? user!.countryCode : countries.some((c) => c.code === "CM") ? "CM" : countries[0]?.code);
  const countryCities = (cities ?? []).filter((c) => c.countryCode === country);
  const city = params.get("ville") ?? countryCities[0]?.city;

  useEffect(() => {
    if (!country || !city) return;
    setItems(null);
    api.get<{ items: KnownBusiness[] }>(`/known/pressing${qs({ country, city })}`).then((r) => setItems(r.items)).catch((e) => setError(errorText(e.code)));
  }, [country, city]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    setRate(null);
    if (country) api.get<{ rate: KgRate | null }>(`/pressing-rates/${country}`).then((r) => setRate(r.rate)).catch(() => setRate(null));
  }, [country]);

  const prices = rate ? ([
    [l("Lavage et pliage", "Wash and fold"), rate.washFold],
    [l("Lavage et repassage", "Wash and iron"), rate.washIron],
    [l("Repassage", "Ironing"), rate.ironOnly],
  ] as const).filter(([, v]) => v != null) : [];

  const pick = (patch: { pays?: string; ville?: string }) => {
    const next = new URLSearchParams(params);
    if (patch.pays) { next.set("pays", patch.pays); next.delete("ville"); }
    if (patch.ville) next.set("ville", patch.ville);
    setParams(next, { replace: true });
  };

  return (
    <div className="bg-ivory pb-8">
      <div className="bg-brand-700 px-4 pb-4 pt-4 text-white">
        <div className="flex items-center gap-1">
          <Link to="/services" aria-label={l("Retour", "Back")} className="-ml-2 flex h-11 w-11 items-center justify-center"><ChevronLeft className="h-6 w-6" aria-hidden="true" /></Link>
          <h1 className="font-display text-[24px] font-extrabold">{l("Pressings", "Dry cleaners")}</h1>
        </div>
        {countries.length > 0 && (
          <select
            aria-label={l("Pays", "Country")}
            className="mt-2 h-11 w-full rounded-xl border-0 bg-white/10 px-3 text-[15px] font-semibold text-white"
            value={country}
            onChange={(e) => pick({ pays: e.target.value })}
          >
            {countries.map((c) => <option key={c.code} value={c.code} className="text-ink">{flag(c.code)} {c.name}</option>)}
          </select>
        )}
        {countryCities.length > 0 && (
          <div className="mt-3 flex gap-2 overflow-x-auto pb-1">
            {countryCities.map((c) => (
              <button
                key={c.city}
                type="button"
                onClick={() => pick({ ville: c.city })}
                aria-pressed={c.city === city}
                className={`h-9 shrink-0 rounded-full px-4 text-sm font-semibold ${c.city === city ? "bg-gold-400 text-brand-950" : "border border-white/40 text-white"}`}
              >
                {c.city}
              </button>
            ))}
          </div>
        )}
      </div>

      <div className="space-y-3 px-4 pt-4">
        {prices.length > 0 && (
          <div className="rounded-2xl bg-white p-3.5 shadow-sm ring-1 ring-slate-200/70">
            <h2 className="text-[13px] font-bold uppercase tracking-wide text-slate-500">{l("Prix au kilo", "Price per kilo")}</h2>
            <dl className="mt-2 grid grid-cols-3 gap-2 text-center">
              {prices.map(([label, v]) => (
                <div key={label} className="rounded-xl bg-brand-50 px-2 py-2">
                  <dt className="text-[12px] leading-tight text-slate-600">{label}</dt>
                  <dd className="mt-1 text-[15px] font-extrabold text-brand-800">{formatMoney(v, rate!.currencyCode, lang)}</dd>
                </div>
              ))}
            </dl>
          </div>
        )}
        {error && <Alert>{error}</Alert>}
        {!error && (!cities || (city && !items)) && <Spinner />}
        {items?.map((p) => <PressingCard key={p.id} pressing={p} />)}
      </div>
    </div>
  );
}

export function PressingCard({ pressing: p }: { pressing: KnownBusiness }) {
  const { lang } = useI18n();
  const l = (fr: string, en: string) => (lang === "en" ? en : fr);
  const body = (
    <div className="flex items-start gap-3 rounded-2xl bg-white p-3.5 shadow-sm ring-1 ring-slate-200/70">
      {p.photoUrl ? (
        <img src={p.photoUrl} alt="" loading="lazy" className="h-16 w-16 shrink-0 rounded-xl object-cover" title={[p.photoCredit, p.photoLicense].filter(Boolean).join(" · ")} />
      ) : (
        <span className="flex h-16 w-16 shrink-0 items-center justify-center rounded-xl bg-brand-50 text-brand-700"><Shirt className="h-7 w-7" aria-hidden="true" /></span>
      )}
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-1.5 text-[16px] font-bold text-ink">
          <span className="truncate">{p.name}</span>
          {p.verified && <BlueCheck className="h-4 w-4 shrink-0" />}
        </div>
        {p.districts && <div className="mt-0.5 line-clamp-2 text-[13px] text-slate-600">{p.districts}</div>}
        {p.services.length > 0 && <div className="mt-0.5 line-clamp-1 text-[13px] text-slate-600">{p.services.slice(0, 4).join(" · ")}</div>}
        {p.onNohivo ? (
          <span className="mt-2 inline-flex h-9 items-center rounded-full bg-brand-700 px-4 text-sm font-semibold text-white">{l("Commander", "Order")}</span>
        ) : (
          <span className="mt-2 inline-block rounded-full bg-gold-100 px-2.5 py-0.5 text-xs font-semibold text-gold-700">{l("Pas encore sur NOHIVO", "Not on NOHIVO yet")}</span>
        )}
      </div>
    </div>
  );
  return p.onNohivo && p.proSlug ? <Link to={`/p/${p.proSlug}`} className="block">{body}</Link> : body;
}
