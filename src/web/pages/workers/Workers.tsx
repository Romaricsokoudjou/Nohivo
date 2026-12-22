import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { ArrowLeft, ChevronRight, FilePen, House, MapPin, Search, Wallet, Wrench, X } from "lucide-react";
import { Alert, Spinner } from "../../components/ui";
import { api, ApiRequestError, formatMoney } from "../../lib/api";
import { useI18n } from "../../lib/i18n";

/**
 * NOHIVO WORKERS for clients (Romaric, 2026-12-22): a search bar with the services below; a service, then « à domicile »
 * or « à l'atelier »; one price with the Workers' travel; the nearest Workers are called and the first who accepts takes
 * the mission. Then the job page (/demandes/:id) opens: writing, calling and the route in NOHIVO.
 */
type Trade = { id: string; slug: string; name: string };
type Category = { id: string; slug: string; name: string; trades: Trade[] };
type Mode = "at_home" | "at_workshop";

const fold = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

function useCatalog() {
  const { lang } = useI18n();
  const [cats, setCats] = useState<Category[] | null>(null);
  useEffect(() => {
    api.get<{ categories: Category[] }>(`/ref/catalog?lang=${lang}&module=workers`).then((r) => setCats(r.categories.filter((c) => c.trades.length))).catch(() => setCats([]));
  }, [lang]);
  return cats;
}

export function WorkersHomePage() {
  const { lang } = useI18n();
  const l = (fr: string, en: string) => (lang === "en" ? en : fr);
  const cats = useCatalog();
  const [query, setQuery] = useState("");
  const q = fold(query.trim());
  const matches = useMemo(() => (q && cats ? cats.flatMap((c) => c.trades).filter((t) => fold(t.name).includes(q)) : []), [q, cats]);

  return (
    <div className="mx-auto max-w-3xl px-4 py-5 sm:py-8">
      <label className="relative block">
        <Search className="pointer-events-none absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-slate-400" aria-hidden="true" />
        <input className="input rounded-full py-3.5 pl-12 pr-11 text-base shadow-sm" value={query} onChange={(e) => setQuery(e.target.value)}
          placeholder={l("Rechercher un service", "Search a service")} aria-label={l("Rechercher un service", "Search a service")} />
        {query && (
          <button type="button" className="absolute right-3 top-1/2 -translate-y-1/2 rounded-full p-1 text-slate-400 hover:text-slate-700" onClick={() => setQuery("")} aria-label={l("Effacer", "Clear")}>
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        )}
      </label>

      {!cats ? <Spinner /> : q ? (
        <ul className="mt-5 divide-y divide-slate-100 rounded-2xl border border-slate-200 bg-white">
          {matches.length ? matches.map((t) => <TradeRow key={t.id} trade={t} />)
            : <li className="px-4 py-6 text-center text-sm text-slate-500">{l("Aucun service trouvé.", "No service found.")}</li>}
        </ul>
      ) : (
        <div className="mt-6 space-y-6">
          {cats.map((c) => (
            <section key={c.id}>
              <h2 className="mb-2 px-1 text-xs font-bold uppercase tracking-wider text-slate-500">{c.name}</h2>
              <ul className="divide-y divide-slate-100 rounded-2xl border border-slate-200 bg-white">
                {c.trades.map((t) => <TradeRow key={t.id} trade={t} />)}
              </ul>
            </section>
          ))}
        </div>
      )}
    </div>
  );
}

function TradeRow({ trade }: { trade: Trade }) {
  return (
    <li>
      <Link to={`/workers/${trade.slug}`} className="flex items-center justify-between gap-3 px-4 py-3.5 text-[15px] font-medium text-ink hover:bg-slate-50">
        {trade.name}<ChevronRight className="h-4 w-4 shrink-0 text-slate-400" aria-hidden="true" />
      </Link>
    </li>
  );
}

interface Quote {
  tradeId: string; tradeName: string; mode: Mode; cityName: string; currency: string;
  baseMinor: number | null; travelMinor: number; travelKm: number | null; priceMinor: number | null; available: number;
}

/** The phone's position, asked for as soon as the page opens. */
function usePosition() {
  const [point, setPoint] = useState<{ lat: number; lng: number } | null>(null);
  const [done, setDone] = useState(false);
  useEffect(() => {
    if (!("geolocation" in navigator)) return setDone(true);
    navigator.geolocation.getCurrentPosition(
      (p) => { setPoint({ lat: p.coords.latitude, lng: p.coords.longitude }); setDone(true); },
      () => setDone(true),
      { enableHighAccuracy: true, timeout: 12000, maximumAge: 60000 },
    );
  }, []);
  return { point, done };
}

export function WorkersOrderPage() {
  const { slug } = useParams();
  const { lang, errorText } = useI18n();
  const l = (fr: string, en: string) => (lang === "en" ? en : fr);
  const navigate = useNavigate();
  const cats = useCatalog();
  const trade = cats?.flatMap((c) => c.trades).find((t) => t.slug === slug) ?? null;
  const { point, done } = usePosition();
  const [mode, setMode] = useState<Mode | null>(null);
  const [quote, setQuote] = useState<Quote | null>(null);
  const [loading, setLoading] = useState(false);
  const [address, setAddress] = useState("");
  const [details, setDetails] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const money = (v: number | null) => formatMoney(v, quote?.currency ?? "XAF", lang);

  const loadQuote = useCallback((m: Mode) => {
    if (!trade) return;
    setLoading(true);
    setError("");
    api.post<{ quote: Quote }>("/missions/quote", { tradeId: trade.id, mode: m, ...(point ?? {}) })
      .then((r) => setQuote(r.quote))
      .catch((e) => { setQuote(null); setError(errorText((e as ApiRequestError).code)); })
      .finally(() => setLoading(false));
  }, [trade, point]); // eslint-disable-line react-hooks/exhaustive-deps
  // The price follows the position once it is known.
  useEffect(() => { if (mode && done) loadQuote(mode); }, [mode, done, loadQuote]);

  const order = async () => {
    if (!trade || !mode || !quote?.priceMinor) return;
    if (mode === "at_home" && !address.trim()) return setError(errorText("address_required"));
    setBusy(true);
    setError("");
    try {
      const r = await api.post<{ mission: { id: string } }>("/missions", {
        tradeId: trade.id, mode, ...(point ?? {}), priceMinor: quote.priceMinor,
        address: mode === "at_home" ? address.trim() : undefined, description: details.trim() || undefined,
      });
      navigate(`/workers/mission/${r.mission.id}`, { replace: true });
    } catch (e) {
      const err = e as ApiRequestError & { data?: { quote?: Quote } };
      if (err.code === "price_changed" && err.data?.quote) setQuote(err.data.quote);
      setError(errorText(err.code));
    } finally {
      setBusy(false);
    }
  };

  if (!cats) return <Spinner />;
  if (!trade) return <div className="mx-auto max-w-xl px-4 py-10"><Alert>{errorText("trade_not_found")}</Alert></div>;

  return (
    <div className="mx-auto max-w-xl space-y-5 px-4 py-5 sm:py-8">
      <div className="flex items-center gap-3">
        <Link to="/workers" className="rounded-full p-2 text-slate-600 hover:bg-slate-100" aria-label={l("Retour", "Back")}><ArrowLeft className="h-5 w-5" aria-hidden="true" /></Link>
        <h1 className="font-display text-2xl font-extrabold text-ink">{trade.name}</h1>
      </div>

      <div className="grid grid-cols-2 gap-3">
        {([["at_home", House, l("À domicile", "At home")], ["at_workshop", Wrench, l("À l'atelier", "At the workshop")]] as const).map(([m, Icon, label]) => (
          <button key={m} type="button" onClick={() => setMode(m)} aria-pressed={mode === m}
            className={`flex flex-col items-center gap-2 rounded-2xl border-2 px-3 py-5 text-base font-bold transition ${mode === m ? "border-gold-500 bg-gold-50 text-brand-900" : "border-slate-200 bg-white text-ink hover:border-gold-300"}`}>
            <Icon className="h-7 w-7 text-brand-700" aria-hidden="true" />{label}
          </button>
        ))}
      </div>

      {mode && (loading || !done ? <Spinner /> : quote && (
        <>
          <section className="rounded-3xl bg-gradient-to-br from-[#0b1d17] to-[#070a09] p-5 text-white ring-1 ring-gold-500/30">
            {quote.priceMinor == null ? (
              <p className="text-sm text-white/80">{errorText("mission_price_not_set")}</p>
            ) : (
              <>
                <p className="font-display text-4xl font-extrabold text-gold-300">{money(quote.priceMinor)}</p>
                <p className="mt-2 text-sm text-white/75">
                  {l("Service", "Service")} {money(quote.baseMinor)}
                  {mode === "at_home" && <> · {l("Déplacement", "Travel")} {money(quote.travelMinor)}{quote.travelKm != null && ` (${quote.travelKm.toLocaleString(lang === "en" ? "en-US" : "fr-FR")} km)`}</>}
                </p>
                <p className="mt-3 flex items-center gap-2 text-xs text-white/60"><Wallet className="h-4 w-4" aria-hidden="true" />{l("Payé à la fin : Mobile Money ou portefeuille", "Paid at the end: Mobile Money or wallet")}</p>
                <p className="mt-1 flex items-center gap-2 text-xs text-white/60"><FilePen className="h-4 w-4 shrink-0" aria-hidden="true" />{l("Le Workers peut refaire le devis sur place : le nouveau prix s'applique seulement si vous l'acceptez tous les deux.", "The Workers may redo the quote on site: a new price applies only if you both agree.")}</p>
              </>
            )}
          </section>

          {quote.priceMinor != null && quote.available === 0 && <Alert kind="info">{errorText("no_workers_available")}</Alert>}

          {quote.priceMinor != null && quote.available > 0 && (
            <div className="space-y-3">
              {mode === "at_home" && (
                <label className="relative block">
                  <MapPin className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gold-600" aria-hidden="true" />
                  <input className="input pl-9" value={address} onChange={(e) => setAddress(e.target.value)} maxLength={255}
                    placeholder={l("Adresse ou quartier", "Address or area")} aria-label={l("Adresse ou quartier", "Address or area")} />
                </label>
              )}
              <textarea className="input min-h-20" value={details} onChange={(e) => setDetails(e.target.value)} maxLength={2000}
                placeholder={l("Votre besoin (facultatif)", "What you need (optional)")} aria-label={l("Votre besoin", "What you need")} />
              <button type="button" className="btn-gold w-full py-3.5 text-base" disabled={busy} onClick={order}>
                {l("Commander", "Order")} · {money(quote.priceMinor)}
              </button>
            </div>
          )}
        </>
      ))}
      {error && <Alert>{error}</Alert>}
    </div>
  );
}

interface MissionState {
  id: string; status: "open" | "booked" | "cancelled" | "expired"; mode: Mode; address: string | null; trade: string;
  priceMinor: number; currency: string; called: number; proName: string | null;
}

/** The client waits for the first Workers to accept; then the job page opens. */
export function MissionStatusPage() {
  const { id } = useParams();
  const { lang, errorText } = useI18n();
  const l = (fr: string, en: string) => (lang === "en" ? en : fr);
  const navigate = useNavigate();
  const [m, setM] = useState<MissionState | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const timer = useRef<ReturnType<typeof setInterval> | undefined>(undefined);

  const load = useCallback(() => {
    api.get<{ mission: MissionState }>(`/missions/${id}`).then((r) => {
      if (r.mission.status === "booked") return navigate(`/demandes/${id}`, { replace: true });
      setM(r.mission);
      if (r.mission.status !== "open") clearInterval(timer.current);
    }).catch((e) => setError(errorText((e as ApiRequestError).code)));
  }, [id]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    load();
    timer.current = setInterval(load, 4000);
    return () => clearInterval(timer.current);
  }, [load]);

  const cancel = async () => {
    setBusy(true);
    try {
      await api.post(`/missions/${id}/cancel`);
      load();
    } catch (e) {
      setError(errorText((e as ApiRequestError).code));
    } finally {
      setBusy(false);
    }
  };

  if (error && !m) return <div className="mx-auto max-w-xl px-4 py-10"><Alert>{error}</Alert></div>;
  if (!m) return <Spinner />;
  const money = formatMoney(m.priceMinor, m.currency, lang);

  return (
    <div className="mx-auto max-w-xl space-y-5 px-4 py-8 text-center">
      <p className="font-display text-xl font-bold text-ink">{m.trade}</p>
      <p className="text-sm text-slate-600">{m.mode === "at_home" ? l("À domicile", "At home") : l("À l'atelier", "At the workshop")}{m.address && ` · ${m.address}`} · <strong>{money}</strong></p>

      {m.status === "open" ? (
        <>
          <div className="relative mx-auto my-6 flex h-36 w-36 items-center justify-center">
            <span className="absolute inset-0 animate-ping rounded-full bg-gold-400/30" />
            <span className="absolute inset-4 rounded-full bg-gold-400/20" />
            <span className="relative flex h-20 w-20 items-center justify-center rounded-full bg-[#0b1d17] text-gold-300 ring-2 ring-gold-400">
              <Wrench className="h-9 w-9" aria-hidden="true" />
            </span>
          </div>
          <p className="font-semibold text-ink">{l("Appel des Workers les plus proches…", "Calling the nearest Workers…")}</p>
          <p className="text-sm text-slate-500">{l(`${m.called} Workers appelés`, `${m.called} Workers called`)}</p>
          <button type="button" className="btn-outline w-full" disabled={busy} onClick={cancel}>{l("Annuler la mission", "Cancel the job")}</button>
        </>
      ) : (
        <>
          <Alert kind="info">{m.status === "expired" ? l("Aucun Workers n'a pris la mission.", "No Workers took the job.") : l("Mission annulée.", "Job cancelled.")}</Alert>
          <Link to="/workers" className="btn-gold w-full">{l("Commander à nouveau", "Order again")}</Link>
        </>
      )}
      {error && <Alert>{error}</Alert>}
    </div>
  );
}
