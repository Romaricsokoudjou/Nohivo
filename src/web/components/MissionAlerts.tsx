import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { ArrowLeft, BellRing, House, MapPin, Wrench } from "lucide-react";
import { Alert, Spinner } from "./ui";
import { api, ApiRequestError, formatMoney } from "../lib/api";
import { startOfferRing } from "../lib/calls";
import { useI18n } from "../lib/i18n";

/**
 * NOHIVO WORKERS: the missions this Workers was called for (Romaric, 2026-12-22: « les Workers les plus proche peu importe
 * leurs distance doivent recevoir un appel, le premier qui accepte la mission »). A new one rings loudly; the first
 * Workers who accepts takes it at the price shown, then the job page opens with writing, calling and the route.
 */
interface Offer {
  id: string; trade: string; mode: "at_home" | "at_workshop"; priceMinor: number; currency: string; createdAt: string;
  distanceKm: number | null; city: string; state: "open" | "mine" | "taken" | "closed"; description?: string;
}

function useAccept() {
  const { errorText } = useI18n();
  const navigate = useNavigate();
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const accept = async (id: string) => {
    setBusy(id);
    setError("");
    try {
      const r = await api.post<{ requestId: string }>(`/missions-offers/${id}/accept`);
      navigate(`/demandes/${r.requestId}`);
    } catch (e) {
      setError(errorText((e as ApiRequestError).code));
    } finally {
      setBusy("");
    }
  };
  return { accept, busy, error };
}

function Facts({ o }: { o: Offer }) {
  const { lang } = useI18n();
  const l = (fr: string, en: string) => (lang === "en" ? en : fr);
  const Icon = o.mode === "at_home" ? House : Wrench;
  return (
    <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-slate-600">
      <span className="inline-flex items-center gap-1"><Icon className="h-4 w-4 text-gold-600" aria-hidden="true" />{o.mode === "at_home" ? l("À domicile", "At home") : l("À l'atelier", "At the workshop")}</span>
      <span className="inline-flex items-center gap-1"><MapPin className="h-4 w-4 text-gold-600" aria-hidden="true" />{o.city}{o.distanceKm != null && ` · ${o.distanceKm.toLocaleString(lang === "en" ? "en-US" : "fr-FR")} km`}</span>
    </p>
  );
}

/** On the WORKERS home screen: the missions waiting for an answer, ringing when a new one arrives. */
export function MissionAlerts() {
  const { lang } = useI18n();
  const l = (fr: string, en: string) => (lang === "en" ? en : fr);
  const [offers, setOffers] = useState<Offer[]>([]);
  const seen = useRef<Set<string> | null>(null);
  const stopRing = useRef<(() => void) | null>(null);
  const { accept, busy, error } = useAccept();
  const silence = useCallback(() => { stopRing.current?.(); stopRing.current = null; }, []);
  const load = useCallback(() => {
    api.get<{ offers: Offer[] }>("/missions-offers").then((r) => {
      const fresh = seen.current ? r.offers.filter((o) => !seen.current!.has(o.id)) : r.offers;
      seen.current = new Set(r.offers.map((o) => o.id));
      setOffers(r.offers);
      if (!r.offers.length) silence();
      else if (fresh.length && !stopRing.current) {
        const stop = startOfferRing(30);
        stopRing.current = stop;
        setTimeout(() => { if (stopRing.current === stop) silence(); }, 30_000);
      }
    }).catch(() => setOffers([]));
  }, [silence]);
  useEffect(() => {
    load();
    const t = setInterval(load, 8000);
    return () => { clearInterval(t); silence(); };
  }, [load, silence]);

  if (!offers.length) return null;
  return (
    <section className="space-y-3 rounded-3xl border-2 border-gold-400 bg-gold-50 p-4" aria-live="polite">
      <p className="flex items-center gap-2 font-display text-lg font-bold text-brand-900">
        <BellRing className="h-5 w-5 animate-pulse text-gold-600" aria-hidden="true" />{l("Nouvelles missions", "New jobs")}
      </p>
      {offers.map((o) => (
        <article key={o.id} className="space-y-2 rounded-2xl bg-white p-4 shadow-sm" onClick={silence}>
          <div className="flex items-start justify-between gap-3">
            <Link to={`/pro/missions/${o.id}`} className="font-semibold text-ink hover:underline">{o.trade}</Link>
            <span className="font-display text-lg font-extrabold text-brand-800">{formatMoney(o.priceMinor, o.currency, lang)}</span>
          </div>
          <Facts o={o} />
          <button type="button" className="btn-gold w-full" disabled={busy === o.id} onClick={() => accept(o.id)}>{l("Accepter la mission", "Accept the job")}</button>
        </article>
      ))}
      {error && <Alert>{error}</Alert>}
    </section>
  );
}

/** One mission, opened from the ringing notification. */
export function MissionOfferPage() {
  const { id } = useParams();
  const { lang, errorText } = useI18n();
  const l = (fr: string, en: string) => (lang === "en" ? en : fr);
  const navigate = useNavigate();
  const [o, setO] = useState<Offer | null>(null);
  const [loadError, setLoadError] = useState("");
  const { accept, busy, error } = useAccept();
  useEffect(() => {
    api.get<{ offer: Offer }>(`/missions-offers/${id}`).then((r) => {
      if (r.offer.state === "mine") return navigate(`/demandes/${id}`, { replace: true });
      setO(r.offer);
    }).catch((e) => setLoadError(errorText((e as ApiRequestError).code)));
  }, [id]); // eslint-disable-line react-hooks/exhaustive-deps

  if (loadError) return <div className="mx-auto max-w-xl px-4 py-10"><Alert>{loadError}</Alert></div>;
  if (!o) return <Spinner />;
  return (
    <div className="mx-auto max-w-xl space-y-5 px-4 py-6">
      <Link to="/pro" className="inline-flex items-center gap-1 text-sm text-slate-600"><ArrowLeft className="h-4 w-4" aria-hidden="true" />{l("Accueil", "Home")}</Link>
      <section className="card space-y-3 p-5">
        <h1 className="font-display text-2xl font-extrabold text-ink">{o.trade}</h1>
        <p className="font-display text-3xl font-extrabold text-brand-800">{formatMoney(o.priceMinor, o.currency, lang)}</p>
        <Facts o={o} />
        {o.description && o.description !== o.trade && <p className="whitespace-pre-line rounded-xl bg-slate-50 p-3 text-sm text-slate-700">{o.description}</p>}
      </section>
      {o.state === "open"
        ? <button type="button" className="btn-gold w-full py-3.5 text-base" disabled={busy === o.id} onClick={() => accept(o.id)}>{l("Accepter la mission", "Accept the job")}</button>
        : <Alert kind="info">{errorText(o.state === "closed" ? "mission_not_open" : "mission_taken")}</Alert>}
      {error && <Alert>{error}</Alert>}
    </div>
  );
}
