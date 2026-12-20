import { hasAny } from "../../lib/perms";
import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router";
import { Alert, Field, PageTitle, Spinner } from "../../components/ui";
import { api, formatMoney, qs } from "../../lib/api";
import { useAuth } from "../../lib/auth";
import { formatDate, formatDateTime, statusColor, statusLabel, useAction } from "../../lib/jobs";

/* ---------------- Interventions ---------------- */

interface BookingRow {
  id: string; status: string; scheduledAt: string; priceMinor: number | null; currency: string; createdAt: string; title: string;
  proName: string; proSlug: string; clientName: string; city: string; countryCode: string; commissionMinor: number | null; commissionStatus: string | null;
}
const bookingStatuses = ["accepted", "on_the_way", "arrived", "in_progress", "completed", "confirmed", "cancelled", "disputed"];

export function AdminBookings() {
  const [status, setStatus] = useState("");
  const [page, setPage] = useState(1);
  const [data, setData] = useState<{ bookings: BookingRow[]; total: number } | null>(null);
  useEffect(() => {
    setData(null);
    api.get<{ bookings: BookingRow[]; total: number }>(`/admin/bookings${qs({ status, page })}`).then(setData);
  }, [status, page]);
  return (
    <>
      <PageTitle sub="Toutes les réservations de la plateforme et leur statut.">Interventions</PageTitle>
      <div className="mb-4 flex flex-wrap gap-2">
        {["", ...bookingStatuses].map((s) => (
          <button key={s} onClick={() => { setStatus(s); setPage(1); }} className={`badge px-3 py-1.5 ${status === s ? "bg-brand-700 text-white" : "bg-white text-slate-700 ring-1 ring-slate-200"}`}>
            {s ? statusLabel(s, "fr") : "Toutes"}
          </button>
        ))}
      </div>
      {!data ? <Spinner /> : (
        <div className="card overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-ivory text-left text-xs uppercase tracking-wide text-slate-500">
              <tr><th className="p-3">Intervention</th><th className="p-3">Client / Pro</th><th className="p-3">Rendez-vous</th><th className="p-3">Prix</th><th className="p-3">Commission</th><th className="p-3">Statut</th></tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {data.bookings.length === 0 && <tr><td colSpan={6} className="p-4 text-slate-500">Aucune intervention.</td></tr>}
              {data.bookings.map((b) => (
                <tr key={b.id}>
                  <td className="p-3"><span className="font-medium">{b.title}</span><span className="block text-xs text-slate-500">{b.city} ({b.countryCode})</span></td>
                  <td className="p-3">{b.clientName}<span className="block text-xs"><Link className="text-brand-700 underline" to={`/p/${b.proSlug}`}>{b.proName}</Link></span></td>
                  <td className="p-3">{formatDateTime(b.scheduledAt, "fr")}</td>
                  <td className="p-3">{b.priceMinor != null ? formatMoney(b.priceMinor, b.currency, "fr") : "-"}</td>
                  <td className="p-3">{b.commissionMinor != null ? `${formatMoney(b.commissionMinor, b.currency, "fr")} (${b.commissionStatus === "paid" ? "réglée" : b.commissionStatus === "waived" ? "offerte" : "due"})` : "-"}</td>
                  <td className="p-3"><span className={`badge ${statusColor(b.status)}`}>{statusLabel(b.status, "fr")}</span></td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="flex items-center justify-between p-3 text-sm text-slate-600">
            <span>{data.total} intervention(s)</span>
            <div className="flex gap-2">
              <button className="btn-outline px-3 py-1" disabled={page === 1} onClick={() => setPage(page - 1)}>Précédent</button>
              <button className="btn-outline px-3 py-1" disabled={page * 50 >= data.total} onClick={() => setPage(page + 1)}>Suivant</button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

/* ---------------- Disputes ---------------- */

interface DisputeRow {
  id: string; reason: string; description: string; status: string; resolution: string | null; createdAt: string;
  bookingId: string; bookingStatus: string; priceMinor: number | null; currency: string; title: string; proName: string; proSlug: string;
  clientName: string; clientEmail: string | null; clientPhone: string | null; openedByName: string; openedByClient: boolean; previousStatus: string | null;
}
const reasons: Record<string, string> = { no_show: "Absence", quality: "Qualité", price: "Prix ou paiement", damage: "Dégâts", behaviour: "Comportement", other: "Autre" };

function DisputeCard({ d, onDone }: { d: DisputeRow; onDone: () => void }) {
  const { msg, busy, run } = useAction();
  const [resolution, setResolution] = useState("");
  const [outcome, setOutcome] = useState("restore");
  const submit = (status: string) => run(() => api.post(`/admin/disputes/${d.id}`, { status, resolution: resolution || undefined, bookingOutcome: status === "investigating" ? undefined : outcome }), "Enregistré.").then((ok) => ok && onDone());
  return (
    <li className="card space-y-3 p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="font-semibold text-brand-800">{d.title}</span>
        <span className="badge bg-red-50 text-red-700">{reasons[d.reason] ?? d.reason} · {d.status === "investigating" ? "en examen" : d.status === "open" ? "ouverte" : d.status}</span>
      </div>
      <p className="text-sm text-slate-600">
        Ouverte par <strong>{d.openedByName}</strong> ({d.openedByClient ? "client" : "professionnel"}) le {formatDate(d.createdAt, "fr")} ·
        Client : {d.clientName} {d.clientPhone ?? ""} {d.clientEmail ?? ""} · Pro : <Link className="text-brand-700 underline" to={`/p/${d.proSlug}`}>{d.proName}</Link>
        {d.priceMinor != null && <> · Prix : {formatMoney(d.priceMinor, d.currency, "fr")}</>}
      </p>
      <p className="whitespace-pre-line rounded-lg bg-slate-50 p-3 text-sm">{d.description}</p>
      {d.resolution && <p className="text-sm text-brand-800">Décision : {d.resolution}</p>}
      {["open", "investigating"].includes(d.status) && (
        <div className="space-y-3">
          {msg && <Alert kind={msg.kind}>{msg.text}</Alert>}
          <Field label="Décision (visible par le client et le professionnel)">
            <textarea className="input min-h-20" maxLength={2000} value={resolution} onChange={(e) => setResolution(e.target.value)} />
          </Field>
          <Field label="Suite donnée à l'intervention">
            <select className="input" value={outcome} onChange={(e) => setOutcome(e.target.value)}>
              <option value="restore">Reprendre au statut précédent ({d.previousStatus ? statusLabel(d.previousStatus, "fr") : "-"})</option>
              <option value="cancelled">Annuler l'intervention</option>
              <option value="confirmed">Considérer l'intervention comme confirmée</option>
            </select>
          </Field>
          <div className="flex flex-wrap gap-2">
            {d.status === "open" && <button className="btn-outline" disabled={busy} onClick={() => submit("investigating")}>Passer en examen</button>}
            <button className="btn-primary" disabled={busy || !resolution} onClick={() => submit("resolved")}>Clore : réclamation fondée</button>
            <button className="btn-outline" disabled={busy || !resolution} onClick={() => submit("rejected")}>Clore : réclamation rejetée</button>
          </div>
        </div>
      )}
    </li>
  );
}

export function AdminDisputes() {
  const [closed, setClosed] = useState(false);
  const [rows, setRows] = useState<DisputeRow[] | null>(null);
  const load = useCallback(() => {
    setRows(null);
    api.get<{ disputes: DisputeRow[] }>(`/admin/disputes${closed ? "?status=closed" : ""}`).then((r) => setRows(r.disputes));
  }, [closed]);
  useEffect(load, [load]);
  return (
    <>
      <PageTitle sub="Litiges ouverts par les clients ou les professionnels.">Réclamations</PageTitle>
      <div className="mb-4 flex gap-2">
        <button className={`badge px-3 py-1.5 ${!closed ? "bg-brand-700 text-white" : "bg-white ring-1 ring-slate-200"}`} onClick={() => setClosed(false)}>En cours</button>
        <button className={`badge px-3 py-1.5 ${closed ? "bg-brand-700 text-white" : "bg-white ring-1 ring-slate-200"}`} onClick={() => setClosed(true)}>Closes</button>
      </div>
      {!rows ? <Spinner /> : rows.length === 0 ? <p className="card p-6 text-sm text-slate-600">Aucune réclamation.</p> : (
        <ul className="space-y-4">{rows.map((d) => <DisputeCard key={d.id} d={d} onDone={load} />)}</ul>
      )}
    </>
  );
}

/* ---------------- Reports ---------------- */

interface ReportRow {
  id: string; entityType: string; entityId: string; reason: string; details: string | null; status: string; createdAt: string;
  reporterName: string; entityLabel: string | null; proSlug: string | null; reviewHidden: boolean | null;
}
const reportReasons: Record<string, string> = { fake_profile: "Faux profil", fraud: "Fraude", inappropriate: "Contenu inapproprié", spam: "Spam", dangerous: "Comportement dangereux", other: "Autre" };
const entityLabels: Record<string, string> = { pro: "Professionnel", review: "Avis", message: "Message", user: "Utilisateur" };

export function AdminReports() {
  const [closed, setClosed] = useState(false);
  const [rows, setRows] = useState<ReportRow[] | null>(null);
  const { msg, busy, run } = useAction();
  const load = useCallback(() => {
    api.get<{ reports: ReportRow[] }>(`/admin/reports${closed ? "?status=closed" : ""}`).then((r) => setRows(r.reports));
  }, [closed]);
  useEffect(load, [load]);
  const act = (fn: () => Promise<unknown>) => run(fn, "Enregistré.").then((ok) => ok && load());
  return (
    <>
      <PageTitle sub="Comportements suspects et contenus signalés par les utilisateurs.">Signalements</PageTitle>
      <div className="mb-4 flex gap-2">
        <button className={`badge px-3 py-1.5 ${!closed ? "bg-brand-700 text-white" : "bg-white ring-1 ring-slate-200"}`} onClick={() => setClosed(false)}>À traiter</button>
        <button className={`badge px-3 py-1.5 ${closed ? "bg-brand-700 text-white" : "bg-white ring-1 ring-slate-200"}`} onClick={() => setClosed(true)}>Traités</button>
      </div>
      {msg && <div className="mb-4"><Alert kind={msg.kind}>{msg.text}</Alert></div>}
      {!rows ? <Spinner /> : rows.length === 0 ? <p className="card p-6 text-sm text-slate-600">Aucun signalement.</p> : (
        <ul className="space-y-3">
          {rows.map((r) => (
            <li key={r.id} className="card space-y-2 p-5 text-sm">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-semibold">{entityLabels[r.entityType]} : {r.proSlug ? <Link className="text-brand-700 underline" to={`/p/${r.proSlug}`}>{r.entityLabel}</Link> : r.entityLabel ?? "-"}</span>
                <span className="badge bg-amber-50 text-amber-800">{reportReasons[r.reason] ?? r.reason}</span>
              </div>
              <p className="text-slate-600">Signalé par {r.reporterName} le {formatDate(r.createdAt, "fr")}</p>
              {r.details && <p className="rounded-lg bg-slate-50 p-3">{r.details}</p>}
              <div className="flex flex-wrap gap-2">
                {r.entityType === "review" && (
                  <button className="btn-outline" disabled={busy} onClick={() => act(() => api.post(`/admin/reviews/${r.entityId}/visibility`, { hidden: !r.reviewHidden }))}>
                    {r.reviewHidden ? "Rendre l'avis visible" : "Masquer l'avis"}
                  </button>
                )}
                {r.status === "open" && (
                  <>
                    <button className="btn-primary" disabled={busy} onClick={() => act(() => api.post(`/admin/reports/${r.id}`, { status: "reviewed" }))}>Marquer comme traité</button>
                    <button className="btn-outline" disabled={busy} onClick={() => act(() => api.post(`/admin/reports/${r.id}`, { status: "dismissed" }))}>Classer sans suite</button>
                  </>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

/* ---------------- Commission payments ---------------- */

interface CommissionRow {
  id: string; amountMinor: number; currency: string; status: string; paidAt: string | null; createdAt: string;
  proName: string; proSlug: string; title: string; priceMinor: number | null; method: string | null; reference: string | null;
}
const methods: Record<string, string> = { mtn_momo: "MTN Mobile Money", orange_money: "Orange Money", cash: "Espèces", bank_transfer: "Virement", card: "Carte", other: "Autre", wallet: "Portefeuille NOHIVO" };

function SettleForm({ row, onDone }: { row: CommissionRow; onDone: () => void }) {
  const { msg, busy, run } = useAction();
  const [method, setMethod] = useState("mtn_momo");
  const [reference, setReference] = useState("");
  return (
    <div className="space-y-2">
      {msg?.kind === "error" && <Alert>{msg.text}</Alert>}
      <div className="flex flex-wrap items-center gap-2">
        <select className="input w-auto py-1.5" value={method} onChange={(e) => setMethod(e.target.value)} aria-label="Moyen de paiement">
          {Object.entries(methods).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
        <input className="input w-36 py-1.5" placeholder="Référence" maxLength={120} value={reference} onChange={(e) => setReference(e.target.value)} />
        <button className="btn-primary px-3 py-1.5" disabled={busy} onClick={() => run(() => api.post(`/admin/commissions/${row.id}/settle`, { action: "paid", method, reference: reference || undefined })).then((ok) => ok && onDone())}>Encaissée</button>
        <button className="btn-outline px-3 py-1.5" disabled={busy} onClick={() => run(() => api.post(`/admin/commissions/${row.id}/settle`, { action: "waived" })).then((ok) => ok && onDone())}>Offrir</button>
      </div>
    </div>
  );
}

export function AdminPayments() {
  const { user } = useAuth();
  const canManage = hasAny(user, "finance.manage", "cash.manage");
  const [status, setStatus] = useState<"due" | "paid" | "waived">("due");
  const [q, setQ] = useState("");
  const [data, setData] = useState<{ commissions: CommissionRow[]; duePerPro: { proName: string; proSlug: string; currency: string; dueMinor: number; count: number }[] } | null>(null);
  const load = useCallback(() => {
    api.get<NonNullable<typeof data>>(`/admin/commissions${qs({ status, q })}`).then(setData);
  }, [status, q]);
  useEffect(load, [load]);
  return (
    <>
      <PageTitle sub="Commissions dues par les professionnels sur les interventions confirmées, et leur encaissement.">Encaissements</PageTitle>
      {status === "due" && data && data.duePerPro.length > 0 && (
        <div className="card mb-6 p-5">
          <h2 className="mb-2 font-display font-bold text-lg text-ink">Soldes dus par professionnel</h2>
          <ul className="grid gap-2 text-sm sm:grid-cols-2">
            {data.duePerPro.map((p) => (
              <li key={p.proSlug + p.currency} className="flex justify-between rounded-lg bg-slate-50 px-3 py-2">
                <button className="text-left text-brand-700 underline" onClick={() => setQ(p.proName)}>{p.proName}</button>
                <span className="font-semibold">{formatMoney(p.dueMinor, p.currency, "fr")} ({p.count})</span>
              </li>
            ))}
          </ul>
        </div>
      )}
      <div className="mb-4 flex flex-wrap items-center gap-2">
        {(["due", "paid", "waived"] as const).map((s) => (
          <button key={s} className={`badge px-3 py-1.5 ${status === s ? "bg-brand-700 text-white" : "bg-white ring-1 ring-slate-200"}`} onClick={() => setStatus(s)}>
            {s === "due" ? "À encaisser" : s === "paid" ? "Encaissées" : "Offertes"}
          </button>
        ))}
        <input className="input w-56 py-1.5" placeholder="Rechercher un professionnel" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      {!data ? <Spinner /> : (
        <div className="card overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-ivory text-left text-xs uppercase tracking-wide text-slate-500">
              <tr><th className="p-3">Professionnel</th><th className="p-3">Intervention</th><th className="p-3">Date</th><th className="p-3">Commission</th><th className="p-3">{status === "due" ? "Action" : "Paiement"}</th></tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {data.commissions.length === 0 && <tr><td colSpan={5} className="p-4 text-slate-500">Aucune commission.</td></tr>}
              {data.commissions.map((c) => (
                <tr key={c.id}>
                  <td className="p-3"><Link className="text-brand-700 underline" to={`/p/${c.proSlug}`}>{c.proName}</Link></td>
                  <td className="p-3">{c.title}{c.priceMinor != null && <span className="block text-xs text-slate-500">Prix : {formatMoney(c.priceMinor, c.currency, "fr")}</span>}</td>
                  <td className="p-3">{formatDate(c.createdAt, "fr")}</td>
                  <td className="p-3 font-semibold">{formatMoney(c.amountMinor, c.currency, "fr")}</td>
                  <td className="p-3">
                    {c.status === "due" ? (canManage ? <SettleForm row={c} onDone={load} /> : "-")
                      : c.status === "paid" ? <>{methods[c.method ?? ""] ?? c.method}{c.reference ? ` · ${c.reference}` : ""}{c.paidAt ? ` · ${formatDate(c.paidAt, "fr")}` : ""}</> : "Offerte"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
