import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router";
import { Alert, PageTitle, Spinner, Stars } from "../../components/ui";
import { api } from "../../lib/api";
import { useI18n } from "../../lib/i18n";
import { formatDate, L, useAction } from "../../lib/jobs";

export interface Reputation {
  periodMonths: number;
  rating: { avg: number; count: number; distribution: Record<"1" | "2" | "3" | "4" | "5", number> };
  requests: { received: number; answered: number; accepted: number; declined: number; medianResponseMinutes: number | null };
  jobs: { total: number; completed: number; cancelledByPro: number; cancelledByClient: number; withArrival: number; onTime: number };
  disputes: { total: number; open: number };
  rates: { response: number | null; acceptance: number | null; cancellation: number | null; completion: number | null; punctuality: number | null };
  reliability: number | null;
}
interface Review { id: string; rating: number; comment: string | null; proReply: string | null; createdAt: string; requestId: string | null; title: string | null; author: string }

export function formatDelay(minutes: number | null, lang: string) {
  if (minutes == null) return "-";
  if (minutes < 60) return `${minutes} min`;
  if (minutes < 48 * 60) return `${Math.round(minutes / 6) / 10} h`.replace(".", lang === "en" ? "." : ",");
  return lang === "en" ? `${Math.round(minutes / 1440)} days` : `${Math.round(minutes / 1440)} jours`;
}

const pct = (v: number | null) => (v == null ? "-" : `${v.toLocaleString("fr-FR")} %`);

/** The indicators of a reputation, shared by NOHIVO PRO and the administration. */
export function ReputationFigures({ rep, lang }: { rep: Reputation; lang: string }) {
  const l = L(lang);
  const items: [string, string, string][] = [
    [l("Taux de réponse", "Response rate"), pct(rep.rates.response), l(`${rep.requests.answered} demande(s) traitée(s) sur ${rep.requests.received}`, `${rep.requests.answered} of ${rep.requests.received} request(s) answered`)],
    [l("Délai de réponse habituel", "Usual response time"), formatDelay(rep.requests.medianResponseMinutes, lang), l("Temps médian avant devis, acceptation ou refus", "Median time before a quote, acceptance or refusal")],
    [l("Taux d'acceptation", "Acceptance rate"), pct(rep.rates.acceptance), l(`${rep.requests.accepted} acceptée(s), ${rep.requests.declined} refusée(s)`, `${rep.requests.accepted} accepted, ${rep.requests.declined} declined`)],
    [l("Taux d'annulation", "Cancellation rate"), pct(rep.rates.cancellation), l(`${rep.jobs.cancelledByPro} rendez-vous annulé(s) côté professionnel sur ${rep.jobs.total}`, `${rep.jobs.cancelledByPro} appointment(s) cancelled by the professional out of ${rep.jobs.total}`)],
    [l("Interventions menées à bien", "Jobs carried out"), pct(rep.rates.completion), l(`${rep.jobs.completed} terminée(s)`, `${rep.jobs.completed} finished`)],
    [l("Ponctualité", "Punctuality"), pct(rep.rates.punctuality), l(`${rep.jobs.onTime} arrivée(s) à l'heure sur ${rep.jobs.withArrival} signalée(s), 15 min de marge`, `${rep.jobs.onTime} on-time arrival(s) out of ${rep.jobs.withArrival} reported, 15 min margin`)],
    [l("Litiges", "Disputes"), String(rep.disputes.total), l(`${rep.disputes.open} en cours d'examen`, `${rep.disputes.open} under review`)],
  ];
  return (
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
      {items.map(([label, value, hint]) => (
        <div key={label} className="card p-4">
          <p className="text-sm text-slate-500">{label}</p>
          <p className="mt-1 font-display text-2xl font-extrabold text-ink">{value}</p>
          <p className="mt-1 text-xs text-slate-500">{hint}</p>
        </div>
      ))}
    </div>
  );
}

export function ReliabilityScore({ rep, lang }: { rep: Reputation; lang: string }) {
  const l = L(lang);
  return (
    <div className="flex flex-wrap items-center gap-5">
      <div className="flex h-24 w-24 shrink-0 flex-col items-center justify-center rounded-full border-4 border-gold-400 bg-brand-900 text-white">
        <span className="font-display text-3xl font-extrabold">{rep.reliability ?? "-"}</span>
        <span className="text-xs text-gold-200">/ 100</span>
      </div>
      <div className="min-w-0 flex-1 text-sm text-slate-600">
        <p className="font-display text-lg font-bold text-ink">{l("Indice de fiabilité", "Reliability score")}</p>
        {rep.reliability == null
          ? <p>{l("Il sera calculé à partir de 3 rendez-vous.", "It is calculated from 3 appointments.")}</p>
          : <p>{l("Calculé sur les 12 derniers mois : rendez-vous tenus, notes des clients, réponses aux demandes et ponctualité.", "Over the last 12 months: appointments kept, client ratings, answers to requests and punctuality.")}</p>}
      </div>
    </div>
  );
}

/** NOHIVO PRO: the professional's reputation, with the reviews clients left and the replies. */
export function ReputationPage() {
  const { lang, errorText } = useI18n();
  const l = L(lang);
  const [data, setData] = useState<{ reputation: Reputation; reviews: Review[] } | null>(null);
  const [error, setError] = useState("");
  const [replies, setReplies] = useState<Record<string, string>>({});
  const [editing, setEditing] = useState<string | null>(null);
  const { msg, busy, run } = useAction();
  const load = useCallback(() => {
    api.get<{ reputation: Reputation; reviews: Review[] }>("/me/pro/reputation").then(setData).catch((e) => setError(errorText(e.code)));
  }, [errorText]);
  useEffect(load, [load]);

  if (error) return <div className="mx-auto max-w-3xl px-4 py-16"><Alert>{error}</Alert></div>;
  if (!data) return <Spinner />;
  const rep = data.reputation;
  const max = Math.max(...Object.values(rep.rating.distribution), 1);
  const reply = (id: string) => run(() => api.post(`/reviews/${id}/reply`, { reply: replies[id] }).then(() => { setEditing(null); load(); }), l("Réponse publiée.", "Reply published."));

  return (
    <div className="mx-auto max-w-5xl space-y-6 px-4 py-10">
      <PageTitle sub={l("Ce que vos clients voient de votre sérieux, calculé sur les 12 derniers mois.", "How reliable clients see you, over the last 12 months.")}>
        {l("Réputation", "Reputation")}
      </PageTitle>

      <div className="grid items-start gap-4 lg:grid-cols-2">
        <section className="card p-5"><ReliabilityScore rep={rep} lang={lang} /></section>
        <section className="card p-5">
          <div className="flex items-center gap-3">
            <span className="font-display text-3xl font-extrabold text-ink">{rep.rating.count ? rep.rating.avg.toLocaleString(lang === "en" ? "en-GB" : "fr-FR") : "-"}</span>
            <div>
              <Stars value={Math.round(rep.rating.avg)} />
              <p className="text-xs text-slate-500">{l(`${rep.rating.count} avis`, `${rep.rating.count} review(s)`)}</p>
            </div>
          </div>
          <ul className="mt-3 space-y-1 text-xs text-slate-600">
            {(["5", "4", "3", "2", "1"] as const).map((k) => (
              <li key={k} className="flex items-center gap-2">
                <span className="w-3 text-right">{k}</span>
                <span className="h-2 flex-1 overflow-hidden rounded-full bg-slate-100">
                  <span className="block h-full rounded-full bg-gold-500" style={{ width: `${(rep.rating.distribution[k] / max) * 100}%` }} />
                </span>
                <span className="w-6 text-right">{rep.rating.distribution[k]}</span>
              </li>
            ))}
          </ul>
        </section>
      </div>

      <ReputationFigures rep={rep} lang={lang} />

      <section className="space-y-3">
        <h2 className="font-display text-xl font-bold text-ink">{l("Avis des clients", "Client reviews")}</h2>
        <p className="text-sm text-slate-600">{l("Les avis sont publiés tels que vos clients les ont écrits. Vous pouvez y répondre publiquement, pas les modifier ni les supprimer. Un avis abusif se signale à NOHIVO.", "Reviews are published as your clients wrote them. You can reply publicly, not edit or delete them. Report an abusive review to NOHIVO.")}</p>
        {msg && <Alert kind={msg.kind}>{msg.text}</Alert>}
        {data.reviews.length === 0 ? <p className="card p-6 text-sm text-slate-600">{l("Pas encore d'avis : ils arrivent quand vos clients confirment une intervention.", "No reviews yet: they come once clients confirm a job.")}</p> : (
          <ul className="space-y-3">
            {data.reviews.map((r) => (
              <li key={r.id} className="card space-y-2 p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2"><Stars value={r.rating} /><span className="text-sm font-semibold text-ink">{r.author}</span></div>
                  <span className="text-xs text-slate-500">{formatDate(r.createdAt, lang)}{r.requestId && r.title ? <> · <Link className="underline" to={`/demandes/${r.requestId}`}>{r.title}</Link></> : null}</span>
                </div>
                {r.comment && <p className="whitespace-pre-line text-sm text-slate-800">{r.comment}</p>}
                {r.proReply && editing !== r.id ? (
                  <div className="rounded-lg bg-ivory p-3 text-sm">
                    <p className="text-xs font-semibold text-brand-800">{l("Votre réponse", "Your reply")}</p>
                    <p className="whitespace-pre-line text-slate-700">{r.proReply}</p>
                    <button type="button" className="mt-1 text-xs text-brand-700 underline" onClick={() => { setEditing(r.id); setReplies({ ...replies, [r.id]: r.proReply ?? "" }); }}>{l("Modifier ma réponse", "Edit my reply")}</button>
                  </div>
                ) : (
                  <form className="flex flex-wrap gap-2" onSubmit={(e) => { e.preventDefault(); reply(r.id); }}>
                    <input className="input min-w-0 flex-1" maxLength={2000} value={replies[r.id] ?? ""} onChange={(e) => setReplies({ ...replies, [r.id]: e.target.value })}
                      placeholder={l("Répondre publiquement à ce client", "Reply publicly to this client")} />
                    <button className="btn-primary" disabled={busy || (replies[r.id] ?? "").trim().length < 2}>{l("Publier", "Publish")}</button>
                  </form>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
