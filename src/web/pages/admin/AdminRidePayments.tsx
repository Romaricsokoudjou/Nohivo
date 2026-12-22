import { isSuperAdmin, hasAny } from "../../lib/perms";
import { useCallback, useEffect, useState } from "react";
import { Alert, PageTitle, Spinner } from "../../components/ui";
import { api, formatMoney } from "../../lib/api";
import { useAuth } from "../../lib/auth";
import { formatDateTime, useAction } from "../../lib/jobs";
import { reportLabel, urgencyLabel } from "../../lib/reportCatalog";

/* ---------------- Split of wallet payments ---------------- */

interface Split { clientBp: number; referrerBp: number; platformBp: number; proBp: number; noReferrer: "platform" | "pro" }
interface Minimums { earnings: { amountMinor: number; currency: string }; commission: { amountMinor: number; currency: string } }
interface SettlementRow {
  reference: string; rideId: string; currency: string; totalMinor: number; clientMinor: number; referrerMinor: number; platformMinor: number;
  proMinor: number; referrerRule: string; createdAt: string; clientName: string; proName: string; referrerName: string | null;
}

const pct = (bp: number) => String(bp / 100);
const toBp = (v: string) => Math.round(Number(v.replace(",", ".")) * 100);

export function AdminRepartition() {
  const { user } = useAuth();
  const canEdit = hasAny(user, "finance.manage", "rates.manage");
  const [split, setSplit] = useState<Record<keyof Split, string> | null>(null);
  const [mins, setMins] = useState<{ earnings: string; commission: string; currency: string } | null>(null);
  const [platform, setPlatform] = useState<{ wallets: { currency: string; balanceMinor: number }[] } | null>(null);
  const [rows, setRows] = useState<SettlementRow[] | null>(null);
  const [q, setQ] = useState("");
  const action = useAction();

  const load = useCallback(() => {
    api.get<{ settings: Record<string, { value: unknown }> }>("/admin/finance/settings").then((r) => {
      const s = r.settings.payment_split.value as Split;
      setSplit({ clientBp: pct(s.clientBp), referrerBp: pct(s.referrerBp), platformBp: pct(s.platformBp), proBp: pct(s.proBp), noReferrer: s.noReferrer });
      const m = r.settings.withdrawal_minimums.value as Minimums;
      setMins({ earnings: String(m.earnings.amountMinor / 100), commission: String(m.commission.amountMinor / 100), currency: m.earnings.currency });
    });
    if (isSuperAdmin(user)) api.get<{ wallets: { currency: string; balanceMinor: number }[] }>("/admin/finance/platform-wallet").then(setPlatform).catch(() => setPlatform(null));
  }, [user]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(load, [load]);
  useEffect(() => {
    if (!isSuperAdmin(user)) { setRows([]); return; }
    const t = setTimeout(() => api.get<{ settlements: SettlementRow[] }>(`/admin/finance/settlements${q ? `?q=${encodeURIComponent(q)}` : ""}`).then((r) => setRows(r.settlements)).catch(() => setRows([])), 250);
    return () => clearTimeout(t);
  }, [q]);

  if (!split || !mins) return <Spinner />;
  const total = (["clientBp", "referrerBp", "platformBp", "proBp"] as const).reduce((a, k) => a + toBp(split[k]), 0);
  const saveSplit = () => action.run(() => api.put("/admin/finance/settings/payment_split", { value: {
    clientBp: toBp(split.clientBp), referrerBp: toBp(split.referrerBp), platformBp: toBp(split.platformBp), proBp: toBp(split.proBp), noReferrer: split.noReferrer,
  } }), "Répartition enregistrée.").then((ok) => { if (ok) load(); });
  const saveMins = () => action.run(() => api.put("/admin/finance/settings/withdrawal_minimums", { value: {
    earnings: { amountMinor: Math.round(Number(mins.earnings) * 100), currency: mins.currency },
    commission: { amountMinor: Math.round(Number(mins.commission) * 100), currency: mins.currency },
  } }), "Minimums enregistrés.").then((ok) => { if (ok) load(); });
  const field = (k: "clientBp" | "referrerBp" | "platformBp" | "proBp", label: string) => (
    <label className="text-sm">
      <span className="block text-xs text-slate-500">{label} (%)</span>
      <input className="input w-24" inputMode="decimal" disabled={!canEdit} value={split[k]} onChange={(e) => setSplit({ ...split, [k]: e.target.value })} />
    </label>
  );

  return (
    <>
      <PageTitle sub="Chaque course payée par portefeuille et confirmée par le client est partagée automatiquement, une seule fois, avec une référence unique.">
        Répartition des paiements
      </PageTitle>
      {action.msg && <div className="mb-4"><Alert kind={action.msg.kind}>{action.msg.text}</Alert></div>}
      <div className="space-y-6">
        <div className="card space-y-3 p-4">
          <div className="flex flex-wrap items-end gap-3">
            {field("clientBp", "Client (bonus)")}
            {field("referrerBp", "Parrain du pro")}
            {field("platformBp", "NOHIVO")}
            {field("proBp", "Professionnel")}
            <span className={`pb-2 text-sm font-semibold ${total === 10000 ? "text-emerald-700" : "text-red-700"}`}>Total {total / 100} %</span>
          </div>
          <label className="block text-sm">
            <span className="block text-xs text-slate-500">Sans parrain éligible, sa part va à</span>
            <select className="input w-56" disabled={!canEdit} value={split.noReferrer} onChange={(e) => setSplit({ ...split, noReferrer: e.target.value as "platform" | "pro" })}>
              <option value="platform">NOHIVO</option>
              <option value="pro">Le professionnel</option>
            </select>
          </label>
          {canEdit && <button className="btn-primary" disabled={action.busy || total !== 10000} onClick={saveSplit}>Enregistrer</button>}
        </div>

        <div className="card flex flex-wrap items-end gap-3 p-4 text-sm">
          <label><span className="block text-xs text-slate-500">Retrait minimum des gains ({mins.currency})</span>
            <input className="input w-28" inputMode="decimal" disabled={!canEdit} value={mins.earnings} onChange={(e) => setMins({ ...mins, earnings: e.target.value })} /></label>
          <label><span className="block text-xs text-slate-500">Retrait minimum des commissions ({mins.currency})</span>
            <input className="input w-28" inputMode="decimal" disabled={!canEdit} value={mins.commission} onChange={(e) => setMins({ ...mins, commission: e.target.value })} /></label>
          {canEdit && <button className="btn-outline" disabled={action.busy} onClick={saveMins}>Enregistrer</button>}
        </div>

        <div className="grid gap-4 sm:grid-cols-3">
          {(platform?.wallets ?? []).map((w) => (
            <div key={w.currency} className="card p-4"><p className="text-xs uppercase text-slate-500">Portefeuille NOHIVO</p>
              <p className="mt-1 font-display text-2xl font-bold">{formatMoney(w.balanceMinor, w.currency, "fr")}</p></div>
          ))}
        </div>

        <div className="card overflow-x-auto">
          <div className="p-3"><input className="input w-72" placeholder="Référence, client ou professionnel" value={q} onChange={(e) => setQ(e.target.value)} /></div>
          {!rows ? <Spinner /> : rows.length === 0 ? <p className="p-4 text-sm text-slate-500">Aucune répartition.</p> : (
            <table className="w-full text-sm">
              <thead className="bg-ivory text-left text-xs uppercase tracking-wide text-slate-500">
                <tr><th className="px-3 py-2">Référence</th><th className="px-3 py-2">Total</th><th className="px-3 py-2">Client</th><th className="px-3 py-2">Parrain</th><th className="px-3 py-2">NOHIVO</th><th className="px-3 py-2">Pro</th></tr>
              </thead>
              <tbody>
                {rows.map((s) => {
                  const m = (v: number) => formatMoney(v, s.currency, "fr");
                  return (
                    <tr key={s.reference} className="border-t border-slate-100">
                      <td className="px-3 py-2"><b>{s.reference}</b><span className="block text-xs text-slate-500">{formatDateTime(s.createdAt, "fr")}</span></td>
                      <td className="px-3 py-2">{m(s.totalMinor)}</td>
                      <td className="px-3 py-2">{m(s.clientMinor)}<span className="block text-xs text-slate-500">{s.clientName}</span></td>
                      <td className="px-3 py-2">{s.referrerName ? <>{m(s.referrerMinor)}<span className="block text-xs text-slate-500">{s.referrerName}</span></> : <span className="text-xs text-slate-500">{s.referrerRule === "pro" ? "au pro" : "à NOHIVO"}</span>}</td>
                      <td className="px-3 py-2">{m(s.platformMinor)}</td>
                      <td className="px-3 py-2">{m(s.proMinor)}<span className="block text-xs text-slate-500">{s.proName}</span></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </>
  );
}

/* ---------------- Payment disputes on rides ---------------- */

interface DisputeRow {
  id: string; reference: string; status: string; resolution: string | null; openerRole: "client" | "courier"; reason: string; createdAt: string;
  rideId: string; service: string; priceMinor: number; currencyCode: string; paymentMethod: "cash" | "wallet"; paymentState: string; clientName: string; proName: string | null;
}
interface DisputeDetail {
  dispute: { id: string; reference: string; status: string; reason: string; opener_role: string; openedByName: string; resolution: string | null; decision_note: string | null; created_at: string };
  ride: Record<string, unknown> & { priceMinor: number; currencyCode: string; paymentMethod: string; paymentState: string; clientName: string; clientMemberId: string; clientPhone: string | null; proName: string | null; proMemberId: string | null; proPhone: string | null; plate: string | null; pickupAddress: string; dropoffAddress: string; completedAt: string | null; paymentRequestCount: number; paymentDeclinedAt: string | null };
  settlement: { reference: string } | null;
  ledger: { id: string; kind: string; amountMinor: number; holder: string; note: string | null; createdAt: string }[];
  files: { id: string; fileName: string }[];
}

const RESOLUTIONS: Record<string, string> = {
  release: "Paiement confirmé et réparti", refund: "Client remboursé", cash_paid: "Espèces payées", cash_unpaid: "Espèces non payées", dismissed: "Classé sans suite",
};

export function AdminRideDisputes() {
  const [status, setStatus] = useState<"open" | "resolved">("open");
  const [rows, setRows] = useState<DisputeRow[] | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const load = useCallback(() => {
    setRows(null);
    api.get<{ disputes: DisputeRow[] }>(`/admin/mobility/disputes?status=${status}`).then((r) => setRows(r.disputes));
  }, [status]);
  useEffect(load, [load]);
  return (
    <>
      <PageTitle sub="Désaccords sur le paiement d'une course (le client dit avoir payé, le professionnel le conteste, ou l'inverse).">Litiges de paiement</PageTitle>
      <div className="mb-4 inline-flex rounded-xl border border-slate-200 bg-white p-1 text-sm">
        {([["open", "En cours"], ["resolved", "Traités"]] as const).map(([k, label]) => (
          <button key={k} className={`rounded-lg px-3 py-1.5 ${status === k ? "bg-brand-700 text-white" : ""}`} onClick={() => { setStatus(k); setOpen(null); }}>{label}</button>
        ))}
      </div>
      {!rows ? <Spinner /> : rows.length === 0 ? <div className="card p-6 text-slate-500">Aucun litige.</div> : (
        <ul className="space-y-3">
          {rows.map((d) => (
            <li key={d.id} className="card p-4">
              <button className="flex w-full flex-wrap items-center justify-between gap-2 text-left" onClick={() => setOpen(open === d.id ? null : d.id)}>
                <span>
                  <b>{d.reference}</b> · {formatMoney(d.priceMinor, d.currencyCode, "fr")} · {d.paymentMethod === "cash" ? "espèces" : "portefeuille"} · {d.clientName} / {d.proName ?? "?"}
                  <span className="block text-xs text-slate-500">{d.openerRole === "client" ? "Ouvert par le client" : "Ouvert par le professionnel"} · {formatDateTime(d.createdAt, "fr")}{d.resolution ? ` · ${RESOLUTIONS[d.resolution]}` : ""}</span>
                </span>
                <span className="text-sm text-brand-700 underline">{open === d.id ? "Fermer" : "Examiner"}</span>
              </button>
              {open === d.id && <DisputeReview id={d.id} onDone={load} />}
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

function DisputeReview({ id, onDone }: { id: string; onDone: () => void }) {
  const { user } = useAuth();
  const [data, setData] = useState<DisputeDetail | null>(null);
  const [note, setNote] = useState("");
  const action = useAction();
  useEffect(() => { api.get<DisputeDetail>(`/admin/mobility/disputes/${id}`).then(setData); }, [id]);
  if (!data) return <Spinner />;
  const { dispute, ride } = data;
  const m = (v: number) => formatMoney(v, ride.currencyCode, "fr");
  const decide = (action_: string) => action.run(() => api.post(`/admin/mobility/disputes/${id}`, { action: action_, note: note.trim() }), "Décision enregistrée.").then((ok) => { if (ok) onDone(); });
  const wallet = ride.paymentMethod === "wallet";
  const canDecide = dispute.status === "open" && hasAny(user, "finance.manage", "refunds.manage");
  return (
    <div className="mt-3 space-y-3 border-t border-slate-100 pt-3 text-sm">
      <p className="rounded-lg bg-ivory p-3">{dispute.reason}<span className="block text-xs text-slate-500">{dispute.openedByName}</span></p>
      <p>Client : <b>{ride.clientName}</b> ({ride.clientMemberId}{ride.clientPhone ? `, ${ride.clientPhone}` : ""}) · Professionnel : <b>{ride.proName ?? "?"}</b> ({ride.proMemberId ?? "?"}{ride.proPhone ? `, ${ride.proPhone}` : ""}{ride.plate ? `, ${ride.plate}` : ""})</p>
      <p className="text-slate-600">{ride.pickupAddress} → {ride.dropoffAddress} · {m(ride.priceMinor)} · terminée le {ride.completedAt ? formatDateTime(ride.completedAt, "fr") : "?"}
        {wallet && ` · paiement ${ride.paymentState === "held" ? "en attente" : ride.paymentState === "paid" ? "confirmé" : ride.paymentState}, demandé ${ride.paymentRequestCount} fois`}{data.settlement ? ` · ${data.settlement.reference}` : ""}</p>
      {data.ledger.length > 0 && (
        <ul className="text-xs text-slate-600">{data.ledger.map((t) => <li key={t.id}>{formatDateTime(t.createdAt, "fr")} · {t.holder} · {t.kind} · {m(t.amountMinor)}{t.note ? ` · ${t.note}` : ""}</li>)}</ul>
      )}
      {data.files.length > 0 && (
        <p className="flex flex-wrap gap-2">{data.files.map((f) => <a key={f.id} className="text-brand-700 underline" href={`/api/v1/admin/mobility/dispute-files/${f.id}`} target="_blank" rel="noreferrer">{f.fileName}</a>)}</p>
      )}
      {dispute.decision_note && <Alert kind="info">{dispute.decision_note}</Alert>}
      {action.msg && <Alert kind={action.msg.kind}>{action.msg.text}</Alert>}
      {canDecide && (
        <div className="space-y-2">
          <textarea className="input" rows={2} placeholder="Décision motivée (envoyée aux deux parties)" value={note} onChange={(e) => setNote(e.target.value)} />
          <div className="flex flex-wrap gap-2">
            {wallet && ride.paymentState === "held" && <button className="btn-primary" disabled={action.busy || note.trim().length < 3} onClick={() => decide("release")}>Confirmer le paiement</button>}
            {wallet && ride.paymentState === "held" && <button className="btn-outline" disabled={action.busy || note.trim().length < 3} onClick={() => decide("refund")}>Rembourser le client</button>}
            {!wallet && <button className="btn-primary" disabled={action.busy || note.trim().length < 3} onClick={() => decide("cash_paid")}>Espèces payées</button>}
            {!wallet && <button className="btn-outline" disabled={action.busy || note.trim().length < 3} onClick={() => decide("cash_unpaid")}>Espèces non payées</button>}
            <button className="btn-outline" disabled={action.busy || note.trim().length < 3} onClick={() => decide("dismissed")}>Classer sans suite</button>
          </div>
        </div>
      )}
    </div>
  );
}

/* ---------------- Complaints against professionals ---------------- */

const REASONS: Record<string, string> = {
  behaviour: "Mauvais comportement", fraud: "Arnaque ou tentative de fraude", price: "Non-respect du prix", driving: "Mauvaise conduite",
  harassment: "Harcèlement", safety: "Problème de sécurité", refusal: "Refus injustifié de prestation", other: "Autre problème",
};
const STATUSES: Record<string, string> = { received: "Reçue", in_review: "En cours d'examen", resolved: "Fondée, traitée", unfounded: "Non fondée" };

interface ComplaintRow {
  id: string; reference: string; reason: string; status: string; createdAt: string; clientName: string; proName: string; plate: string; proConfirmedComplaints: number; reportsInAlert: number;
  category: string | null; motif: string | null; urgency: string; anonymous: boolean; contactRequested: boolean;
}
const URGENCY_TONE: Record<string, string> = { urgent: "bg-red-100 text-red-800", important: "bg-amber-100 text-amber-900", normal: "bg-slate-100 text-slate-700" };
interface ComplaintDetail {
  complaint: { reference: string; reason: string; description: string; status: string; response: string | null; measures: string | null; created_at: string;
    clientName: string; clientMemberId: string; clientPhone: string | null; clientEmail: string | null; proName: string; proMemberId: string; proPhone: string | null;
    plate: string; vehicleLabel: string; proRating: number; proRatingCount: number };
  ride: { id: string; service: string; pickupAddress: string; dropoffAddress: string; priceMinor: number; currencyCode: string; paymentMethod: string; status: string; completedAt: string | null; rating: number | null; ratingComment: string | null } | null;
  files: { id: string; fileName: string }[];
  events: { status: string; note: string | null; measures: string | null; createdAt: string; actor: string | null }[];
  history: { reference: string; reason: string; status: string; createdAt: string }[];
}

export function AdminProComplaints() {
  const [status, setStatus] = useState("open");
  const [rows, setRows] = useState<ComplaintRow[] | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const load = useCallback(() => {
    setRows(null);
    api.get<{ complaints: ComplaintRow[] }>(`/admin/mobility/complaints?status=${status}`).then((r) => setRows(r.complaints));
  }, [status]);
  useEffect(load, [load]);
  return (
    <>
      <PageTitle sub="Chaque signalement est vérifié avant toute décision. Dès le deuxième signalement, le compte du chauffeur passe en rouge dans « Chauffeurs et livreurs » et c'est vous qui décidez : explication, avertissement par téléphone, suspension, hors service ou transmission à la police.">Signalements des chauffeurs et livreurs</PageTitle>
      <div className="mb-4 inline-flex rounded-xl border border-slate-200 bg-white p-1 text-sm">
        {[["open", "À traiter"], ["resolved", "Fondées"], ["unfounded", "Non fondées"]].map(([k, label]) => (
          <button key={k} className={`rounded-lg px-3 py-1.5 ${status === k ? "bg-brand-700 text-white" : ""}`} onClick={() => { setStatus(k); setOpen(null); }}>{label}</button>
        ))}
      </div>
      {!rows ? <Spinner /> : rows.length === 0 ? <div className="card p-6 text-slate-500">Aucune plainte.</div> : (
        <ul className="space-y-3">
          {rows.map((p) => (
            <li key={p.id} className="card p-4">
              <button className="flex w-full flex-wrap items-center justify-between gap-2 text-left" onClick={() => setOpen(open === p.id ? null : p.id)}>
                <span><span className={`badge mr-2 ${URGENCY_TONE[p.urgency] ?? URGENCY_TONE.normal}`}>{urgencyLabel(p.urgency, "fr")}</span>
                  <b>{p.reference}</b> · {(p.category && reportLabel(p.category, p.motif, "fr")) || REASONS[p.reason]} · {p.proName} ({p.plate})
                  {p.anonymous && <span className="badge ml-2 bg-slate-100 text-slate-700">Anonyme pour le chauffeur</span>}
                  {p.contactRequested && <span className="badge ml-2 bg-gold-100 text-brand-900">Veut être contacté</span>}
                  {p.reportsInAlert >= 2 && <span className="badge ml-2 bg-red-600 text-white">Chauffeur signalé {p.reportsInAlert} fois</span>}
                  <span className="block text-xs text-slate-500">{p.clientName} · {formatDateTime(p.createdAt, "fr")} · {STATUSES[p.status]}{p.proConfirmedComplaints > 0 ? ` · ${p.proConfirmedComplaints} plainte(s) fondée(s) contre ce professionnel` : ""}</span></span>
                <span className="text-sm text-brand-700 underline">{open === p.id ? "Fermer" : "Examiner"}</span>
              </button>
              {open === p.id && <ComplaintReview id={p.id} onDone={load} />}
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

function ComplaintReview({ id, onDone }: { id: string; onDone: () => void }) {
  const [data, setData] = useState<ComplaintDetail | null>(null);
  const [response, setResponse] = useState("");
  const [measures, setMeasures] = useState("");
  const [warn, setWarn] = useState(false);
  const action = useAction();
  useEffect(() => { api.get<ComplaintDetail>(`/admin/mobility/complaints/${id}`).then(setData); }, [id]);
  if (!data) return <Spinner />;
  const { complaint: p, ride } = data;
  const decide = (status: string) => action.run(
    () => api.post(`/admin/mobility/complaints/${id}`, { status, response: response.trim(), measures: measures.trim() || undefined, warnPro: status === "resolved" && warn }),
    "Décision enregistrée.",
  ).then((ok) => { if (ok) onDone(); });
  const closed = p.status === "resolved" || p.status === "unfounded";
  return (
    <div className="mt-3 space-y-3 border-t border-slate-100 pt-3 text-sm">
      {p.description && <p className="rounded-lg bg-ivory p-3">{p.description}</p>}
      <p>Client : <b>{p.clientName}</b> ({p.clientMemberId}{p.clientPhone ? `, ${p.clientPhone}` : ""}{p.clientEmail ? `, ${p.clientEmail}` : ""})</p>
      <p>Professionnel : <b>{p.proName}</b> ({p.proMemberId}{p.proPhone ? `, ${p.proPhone}` : ""}) · {p.vehicleLabel} {p.plate} · {p.proRatingCount > 0 ? `${p.proRating.toFixed(1)}/5 (${p.proRatingCount})` : "pas encore noté"}</p>
      {ride && <p className="text-slate-600">Commande : {ride.pickupAddress} → {ride.dropoffAddress} · {formatMoney(ride.priceMinor, ride.currencyCode, "fr")} · {ride.paymentMethod === "cash" ? "espèces" : "portefeuille"} · {ride.status}{ride.rating ? ` · note du client ${ride.rating}/5` : ""}</p>}
      {data.files.length > 0 && <p className="flex flex-wrap gap-2">{data.files.map((f) => <a key={f.id} className="text-brand-700 underline" href={`/api/v1/admin/mobility/complaint-files/${f.id}`} target="_blank" rel="noreferrer">{f.fileName}</a>)}</p>}
      {data.history.length > 0 && <p className="text-xs text-slate-500">Autres plaintes : {data.history.map((h) => `${h.reference} (${STATUSES[h.status]})`).join(", ")}</p>}
      <ul className="text-xs text-slate-600">{data.events.map((e, i) => <li key={i}>{formatDateTime(e.createdAt, "fr")} · {STATUSES[e.status]}{e.actor ? ` · ${e.actor}` : ""}{e.note ? ` · ${e.note}` : ""}{e.measures ? ` · mesures : ${e.measures}` : ""}</li>)}</ul>
      {action.msg && <Alert kind={action.msg.kind}>{action.msg.text}</Alert>}
      {!closed && (
        <div className="space-y-2">
          <textarea className="input" rows={2} placeholder="Réponse au client" value={response} onChange={(e) => setResponse(e.target.value)} />
          <textarea className="input" rows={2} placeholder="Mesures prises (facultatif)" value={measures} onChange={(e) => setMeasures(e.target.value)} />
          <label className="flex items-center gap-2"><input type="checkbox" checked={warn} onChange={(e) => setWarn(e.target.checked)} />Envoyer un avertissement au professionnel si la plainte est fondée</label>
          <div className="flex flex-wrap gap-2">
            {p.status === "received" && <button className="btn-outline" disabled={action.busy || response.trim().length < 3} onClick={() => decide("in_review")}>Mettre en examen</button>}
            <button className="btn-primary" disabled={action.busy || response.trim().length < 3} onClick={() => decide("resolved")}>Fondée, traitée</button>
            <button className="btn-outline" disabled={action.busy || response.trim().length < 3} onClick={() => decide("unfounded")}>Non fondée</button>
          </div>
        </div>
      )}
    </div>
  );
}

/* ---------------- Surprise bonus of the month ---------------- */

interface BonusRow { courierId: string; name: string; memberId: string; plate: string; city: string; currency: string; positive: number; paidMinor: number | null; paidCurrency: string | null; paidAt: string | null }

/** Drivers with at least the threshold of 4 or 5 star ratings in a month, and the surprise bonus paid to each from the NOHIVO wallet. */
type BonusTab = "ride" | "pro" | "care";
const BONUS_TABS: [BonusTab, string, string][] = [
  ["ride", "Chauffeurs et livreurs", "chauffeur"], ["pro", "Professionnels", "professionnel"], ["care", "HOME SERVICES", "membre du personnel"],
];

export function AdminBonuses() {
  const { user } = useAuth();
  const canPay = !!user?.permissions.includes("finance.manage");
  const [tab, setTab] = useState<BonusTab>("ride");
  const [month, setMonth] = useState(() => new Date().toISOString().slice(0, 7));
  const [data, setData] = useState<{ threshold: number; rows: BonusRow[] } | null>(null);
  const [threshold, setThreshold] = useState("");
  const [amounts, setAmounts] = useState<Record<string, string>>({});
  const action = useAction();
  const load = useCallback(() => {
    setData(null);
    if (tab === "ride") {
      api.get<{ threshold: number; drivers: BonusRow[] }>(`/admin/mobility/bonuses?month=${month}`).then((r) => { setData({ threshold: r.threshold, rows: r.drivers }); setThreshold(String(r.threshold)); });
    } else {
      api.get<{ threshold: number; accounts: (Omit<BonusRow, "courierId" | "plate"> & { id: string })[] }>(`/admin/cases/bonuses/${tab}?month=${month}`).then((r) => {
        setData({ threshold: r.threshold, rows: r.accounts.map((a) => ({ ...a, courierId: a.id, plate: "" })) });
        setThreshold(String(r.threshold));
      });
    }
  }, [month, tab]);
  useEffect(load, [load]);
  const who = BONUS_TABS.find((t) => t[0] === tab)![2];
  const pay = (d: BonusRow) => {
    const amountMinor = Math.round(Number((amounts[d.courierId] ?? "").replace(",", ".")) * 100);
    return action.run(() => tab === "ride"
      ? api.post("/admin/mobility/bonuses", { courierId: d.courierId, month, currency: d.currency, amountMinor })
      : api.post(`/admin/cases/bonuses/${tab}`, { id: d.courierId, month, currency: d.currency, amountMinor }),
    `Prime versée à ${d.name}.`).then((ok) => { if (ok) load(); });
  };
  return (
    <>
      <PageTitle sub="Notes positives : 4 ou 5 étoiles. Le seuil est le même pour tous. La prime est prise sur le portefeuille NOHIVO et la personne reçoit une notification.">Primes du mois</PageTitle>
      {action.msg && <div className="mb-4"><Alert kind={action.msg.kind}>{action.msg.text}</Alert></div>}
      <div className="mb-4 inline-flex rounded-xl border border-slate-200 bg-white p-1 text-sm">
        {BONUS_TABS.map(([k, label]) => (
          <button key={k} className={`rounded-lg px-3 py-1.5 ${tab === k ? "bg-brand-700 text-white" : ""}`} onClick={() => setTab(k)}>{label}</button>
        ))}
      </div>
      <div className="card mb-4 flex flex-wrap items-end gap-3 p-4 text-sm">
        <label><span className="block text-xs text-slate-500">Mois</span><input type="month" className="input w-44" value={month} onChange={(e) => setMonth(e.target.value)} /></label>
        <label><span className="block text-xs text-slate-500">Notes positives nécessaires</span>
          <input className="input w-28" inputMode="numeric" disabled={!canPay} value={threshold} onChange={(e) => setThreshold(e.target.value)} /></label>
        {canPay && <button className="btn-outline" disabled={action.busy} onClick={() => action.run(() => api.put("/admin/mobility/bonuses/threshold", { threshold: Number(threshold) }), "Seuil enregistré.").then((ok) => { if (ok) load(); })}>Enregistrer</button>}
      </div>
      {!data ? <Spinner /> : data.rows.length === 0 ? <p className="card p-6 text-sm text-slate-500">Aucun {who} n'a atteint {data.threshold} notes positives ce mois-ci.</p> : (
        <ul className="space-y-3">
          {data.rows.map((d) => (
            <li key={d.courierId} className="card flex flex-wrap items-center justify-between gap-3 p-4 text-sm">
              <span><b>{d.name}</b> ({d.memberId}){d.plate ? ` · ${d.plate}` : ""} · {d.city}<span className="block text-xs text-slate-500">{d.positive} notes positives</span></span>
              {d.paidAt ? <span className="badge bg-emerald-50 text-emerald-700">Prime versée : {formatMoney(d.paidMinor ?? 0, d.paidCurrency ?? d.currency, "fr")}</span>
                : canPay && (
                  <span className="flex items-center gap-2">
                    <input className="input w-32" inputMode="decimal" placeholder={`Montant (${d.currency})`} value={amounts[d.courierId] ?? ""} onChange={(e) => setAmounts({ ...amounts, [d.courierId]: e.target.value })} />
                    <button className="btn-primary" disabled={action.busy || !Number(amounts[d.courierId])} onClick={() => pay(d)}>Verser la prime</button>
                  </span>
                )}
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
