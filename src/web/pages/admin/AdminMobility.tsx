import { hasAny } from "../../lib/perms";
import { useCallback, useEffect, useState } from "react";
import { Alert, PageTitle, Spinner } from "../../components/ui";
import { api, formatMoney } from "../../lib/api";
import { useAuth } from "../../lib/auth";
import { formatDateTime, useAction } from "../../lib/jobs";
import { useCities, useCountries, flag } from "../../lib/ref";
import {
  RIDE_ACCOUNT_STATUSES, RIDE_DOC_KINDS, rideAccountLabel, rideAccountTone, rideDocLabel, vehicleStatusLabel, vehicleStatusTone,
  type RideAccountStatus, type VehicleStatus,
} from "../../lib/rideAccount";
import { reportLabel, urgencyLabel } from "../../lib/reportCatalog";
import { rideRoute, rideStatusColor, rideStatusLabel, serviceName, vehicleHint, vehicleLabel, VEHICLES, type Ride, type Service, type Vehicle } from "../../lib/mobility";
import { ProPanel } from "./ProPanel";

interface CourierRow {
  id: string; name: string; email: string | null; phone: string | null; city: string; vehicleType: Vehicle; vehicleLabel: string; plate: string;
  offersFlash: boolean; offersGo: boolean; status: RideAccountStatus; available: boolean; documents: number; ratingAvg: number; ratingCount: number; updatedAt: string;
  subscribedUntil: string | null; canWork: boolean; memberId: string; submittedAt: string | null; nextExpiry: string | null;
  vehicles: number; vehiclesPending: number; reportsInAlert: number;
}

interface AdminVehicle {
  id: string; category: Vehicle; brand: string | null; model: string | null; color: string | null; year: number | null; label: string; plate: string;
  seats: number | null; capacityKg: number | null; status: VehicleStatus; reviewNote: string | null; submittedAt: string | null; active: boolean;
}

type Plan = "driver_car" | "driver_moto" | "delivery";
const PLANS: { plan: Plan; label: string }[] = [
  { plan: "driver_car", label: "Chauffeur de voiture" },
  { plan: "driver_moto", label: "Conducteur de moto" },
  { plan: "delivery", label: "Livraison" },
];
const planLabel = (p: Plan) => PLANS.find((x) => x.plan === p)?.label ?? p;

interface SubscriptionInfo {
  plan: Plan; required: boolean; priceMinor: number | null; currencyCode: string | null; durationDays: number; active: boolean; paidUntil: string | null;
}

interface CourierDetail {
  courier: CourierRow & {
    rejectionReason: string | null; rideStatus: string; statusReason: string | null; statusChangedAt: string | null; verifiedAt: string | null;
    infoRequest: string | null; infoRequestedAt: string | null; residenceArea: string | null; deviceImei?: string | null; deviceSerial?: string | null; recommendedById: string | null; recommendedByName: string | null;
    phoneVerified: boolean; userStatus: string; verificationStatus: string;
    suspendedUntil: string | null; explanationRequest: string | null; explanationRequestedAt: string | null;
    explanationReply: string | null; explanationRepliedAt: string | null; alertThreshold: number;
  };
  reports: { id: string; reference: string; reason: string; category: string | null; motif: string | null; urgency: string; status: string;
    description: string | null; createdAt: string; inAlert: boolean }[];
  documents: AdminDocument[];
  vehicles: AdminVehicle[];
  requiredVehicleDocuments: string[];
  history: { action: string; createdAt: string; details: { reason?: string } | null; actor: string }[];
  expiredDocuments: string[];
  subscription: SubscriptionInfo;
  subscriptions: { id: string; plan: Plan; priceMinor: number; currencyCode: string; startsAt: string; endsAt: string; method: string; note: string | null; recordedBy: string | null }[];
}

type AdminDocument = {
  id: string; kind: string; fileName: string; status: string; reviewNote: string | null; createdAt: string; expiresAt: string | null; expired: boolean | null;
  vehicleId: string | null;
};

/* ---------------- Riders and drivers ---------------- */

const DECISION_LABELS: Record<string, string> = {
  "courier.submitted": "Dossier envoyé par le chauffeur",
  "courier.approved": "Compte approuvé",
  "courier.rejected": "Vérification refusée",
  "courier.request_info": "Documents demandés",
  "courier.suspend": "Compte suspendu",
  "courier.disable": "Compte désactivé",
  "courier.reactivate": "Compte réactivé",
  "courier.vehicle_added": "Véhicule ajouté",
  "courier.vehicle_submitted": "Véhicule envoyé en contrôle",
  "courier.vehicle_approved": "Véhicule validé",
  "courier.vehicle_rejected": "Véhicule refusé",
  "courier.vehicle_used": "Véhicule mis en service",
  "courier.vehicle_withdrawn": "Véhicule retiré",
  "courier.case_explain": "Explication demandée après signalements",
  "courier.case_warn_call": "Averti par téléphone",
  "courier.case_suspend": "Suspendu 30 jours après signalements",
  "courier.case_disable": "Mis hors service après signalements",
  "courier.case_police": "Dossier transmis à la police",
  "courier.case_close": "Alerte classée sans mesure",
  "courier.suspended_after_complaints": "Suspendu après deux signalements",
};

const REPORT_STATUS: Record<string, string> = { received: "Reçu", in_review: "En cours d'examen", resolved: "Fondé", unfounded: "Non fondé" };

export function AdminCouriers() {
  const [status, setStatus] = useState<RideAccountStatus | "vehicles" | "flagged" | "all">("pending");
  const [q, setQ] = useState("");
  const [rows, setRows] = useState<CourierRow[] | null>(null);
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [open, setOpen] = useState<string | null>(null);
  const load = useCallback(() => {
    setRows(null);
    const query = new URLSearchParams({ status, ...(q.trim() ? { q: q.trim() } : {}) });
    api.get<{ couriers: CourierRow[]; counts: { status: string; n: number }[] }>(`/admin/mobility/couriers?${query}`).then((r) => {
      setRows(r.couriers);
      setCounts(Object.fromEntries(r.counts.map((x) => [x.status, x.n])));
    });
  }, [status, q]);
  useEffect(load, [load]);

  return (
    <>
      <PageTitle sub="Chauffeurs NOHIVO GO et livreurs NOHIVO DELIVERY, inscrits depuis NOHIVO RIDE. Aucun ne reçoit de mission avant l'approbation de son identité, de son permis et de sa photo, ni avec un véhicule non validé, ni pendant une suspension ou avec un document expiré.">Chauffeurs et livreurs</PageTitle>
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <div className="inline-flex flex-wrap rounded-xl border border-slate-200 bg-white p-1 text-sm">
          {(["flagged", ...RIDE_ACCOUNT_STATUSES, "vehicles", "all"] as const).map((k) => (
            <button key={k} className={`rounded-lg px-3 py-1.5 ${status === k ? (k === "flagged" ? "bg-red-700 text-white" : "bg-brand-700 text-white") : k === "flagged" && counts[k] ? "font-semibold text-red-700" : ""}`} onClick={() => { setStatus(k); setOpen(null); }}>
              {k === "all" ? "Tous" : k === "vehicles" ? "Véhicules à contrôler" : k === "flagged" ? "Signalés" : rideAccountLabel(k, "fr")}{k !== "all" && counts[k] ? ` (${counts[k]})` : ""}
            </button>
          ))}
        </div>
        <input className="input w-72" placeholder="Nom, identifiant PR, téléphone, plaque" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      {!rows ? <Spinner /> : rows.length === 0 ? <div className="card p-6 text-slate-500">Aucun dossier.</div> : (
        <ul className="space-y-3">
          {rows.map((c) => (
            <li key={c.id} className={`card p-4 ${c.reportsInAlert >= 2 ? "border-2 border-red-500 bg-red-50" : ""}`}>
              <button className="flex w-full flex-wrap items-center justify-between gap-2 text-left" onClick={() => setOpen(open === c.id ? null : c.id)}>
                <span>
                  {c.reportsInAlert >= 2 && <span className="mr-2 rounded-full bg-red-600 px-2 py-0.5 text-xs font-semibold text-white">Signalé {c.reportsInAlert} fois</span>}
                  <b>{c.name}</b> <span className="font-mono text-xs text-slate-500">{c.memberId}</span> · {c.city} · {vehicleLabel(c.vehicleType, "fr")} {c.vehicleLabel} · <b>{c.plate}</b>
                  <span className={`ml-2 rounded-full px-2 py-0.5 text-xs font-semibold ring-1 ${rideAccountTone(c.status)}`}>{rideAccountLabel(c.status, "fr")}</span>
                  <span className="block text-xs text-slate-500">
                    {[c.offersFlash && "DELIVERY", c.offersGo && "GO"].filter(Boolean).join(" + ")} · {c.vehicles} véhicule(s)
                    {c.vehiclesPending > 0 && <b className="text-amber-800"> dont {c.vehiclesPending} à contrôler</b>} · {c.documents} document(s) · {c.phone ?? c.email}
                    {c.submittedAt && ` · envoyé le ${formatDateTime(c.submittedAt, "fr")}`}
                    {c.nextExpiry && ` · prochaine expiration ${new Date(c.nextExpiry).toLocaleDateString("fr-FR")}`}
                    {c.ratingCount > 0 && ` · ${c.ratingAvg.toFixed(1)}/5 (${c.ratingCount})`}{c.status === "active" && (c.available ? " · en ligne" : " · hors ligne")}
                    {c.status === "active" && (c.canWork
                      ? (c.subscribedUntil && new Date(c.subscribedUntil) > new Date() ? ` · abonnement actif jusqu'au ${formatDateTime(c.subscribedUntil, "fr")}` : " · sans abonnement requis")
                      : c.subscribedUntil ? ` · abonnement expiré le ${formatDateTime(c.subscribedUntil, "fr")}` : " · abonnement à régler")}
                  </span>
                </span>
                <span className="text-sm text-brand-700 underline">{open === c.id ? "Fermer" : "Examiner"}</span>
              </button>
              {open === c.id && (
                <>
                  <div className="mt-3 overflow-hidden rounded-xl border border-slate-100">
                    <ProPanel kind="courier" id={c.id} pending={c.status === "pending"} onChanged={load}
                      onApprove={() => api.post(`/admin/mobility/couriers/${c.id}/decision`, { decision: "approved" })}
                      onReject={(reason) => api.post(`/admin/mobility/couriers/${c.id}/decision`, { decision: "rejected", reason })} />
                  </div>
                  <CourierReview id={c.id} onDone={load} />
                </>
              )}
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

function CourierReview({ id, onDone }: { id: string; onDone: () => void }) {
  const [data, setData] = useState<CourierDetail | null>(null);
  const [reason, setReason] = useState("");
  const [asked, setAsked] = useState<string[]>([]);
  const action = useAction();
  const load = useCallback(() => { api.get<CourierDetail>(`/admin/mobility/couriers/${id}`).then(setData); }, [id]);
  useEffect(load, [load]);
  if (!data) return <Spinner />;
  const { courier, documents, subscription: sub, subscriptions, history, expiredDocuments } = data;
  const act = (fn: () => Promise<unknown>, ok: string, done = false) => action.run(fn, ok).then((r) => { if (r) { load(); setReason(""); setAsked([]); if (done) onDone(); } });
  const decide = (decision: string, ok: string) => act(() => api.post(`/admin/mobility/couriers/${id}/decision`, {
    decision, reason: reason.trim() || undefined, ...(decision === "request_info" ? { documents: asked } : {}),
  }), ok, true);
  const status = courier.status;
  const reviewable = status === "pending";
  const blocked = status === "suspended" || status === "disabled";
  const needReason = !reason.trim();

  return (
    <div className="mt-4 space-y-4 border-t border-slate-100 pt-4">
      <dl className="grid gap-x-6 gap-y-1 text-sm sm:grid-cols-2">
        <div><dt className="inline text-slate-500">Identifiant : </dt><dd className="inline font-mono">{courier.memberId}</dd></div>
        <div><dt className="inline text-slate-500">Téléphone : </dt><dd className="inline">{courier.phone ?? "-"}</dd></div>
        <div><dt className="inline text-slate-500">Zone de résidence : </dt><dd className="inline">{courier.residenceArea ?? "-"}</dd></div>
        <div><dt className="inline text-slate-500">Téléphone RIDE : </dt><dd className="inline font-mono">{courier.deviceImei ? `IMEI ${courier.deviceImei} · série ${courier.deviceSerial ?? "-"}` : "-"}</dd></div>
        <div><dt className="inline text-slate-500">Recommandé par : </dt><dd className="inline">{courier.recommendedByName ? `${courier.recommendedByName} (${courier.recommendedById})` : "-"}</dd></div>
      </dl>
      {courier.rejectionReason && status === "rejected" && <Alert kind="info">Motif du refus : {courier.rejectionReason}</Alert>}
      {courier.infoRequest && status === "documents_incomplete" && <Alert kind="info">Documents demandés : {courier.infoRequest}</Alert>}
      {courier.statusReason && blocked && <Alert>{rideAccountLabel(status, "fr")} : {courier.statusReason}{courier.suspendedUntil ? ` · jusqu'au ${formatDateTime(courier.suspendedUntil, "fr")}` : ""}</Alert>}
      {courier.explanationRequest && (
        <div className="rounded-xl bg-ivory p-3 text-sm">
          <p className="font-semibold">Demande d'explication{courier.explanationRequestedAt ? ` du ${formatDateTime(courier.explanationRequestedAt, "fr")}` : ""}</p>
          {courier.explanationReply
            ? <p className="mt-1 text-slate-700">Réponse{courier.explanationRepliedAt ? ` du ${formatDateTime(courier.explanationRepliedAt, "fr")}` : ""} : {courier.explanationReply}</p>
            : <p className="mt-1 text-slate-500">Pas encore de réponse.</p>}
        </div>
      )}
      <ReportsCase id={id} courier={courier} reports={data.reports} reload={load} />
      {expiredDocuments.length > 0 && <Alert>Document(s) expiré(s) : {expiredDocuments.map((k) => rideDocLabel(k, "fr")).join(", ")}. Le chauffeur ne peut plus recevoir de missions.</Alert>}
      <p className="font-semibold">Documents du chauffeur</p>
      <DocumentTable documents={documents.filter((d) => !d.vehicleId)} act={act} />
      <div className="space-y-3">
        <p className="font-semibold">Véhicules</p>
        {data.vehicles.length === 0 && <p className="text-sm text-slate-500">Aucun véhicule.</p>}
        {data.vehicles.map((v) => (
          <VehicleReview key={v.id} vehicle={v} documents={documents.filter((d) => d.vehicleId === v.id)} required={data.requiredVehicleDocuments}
            accountPending={reviewable} act={act} busy={action.busy} />
        ))}
      </div>
      {status === "active" && <CourierSubscription id={id} sub={sub} history={subscriptions} act={act} busy={action.busy} />}
      {action.msg && <Alert kind={action.msg.kind}>{action.msg.text}</Alert>}

      <div className="space-y-3 rounded-xl border border-slate-200 p-4">
        <p className="font-semibold">Décision</p>
        <textarea className="input min-h-[70px]" placeholder="Motif ou message au chauffeur (obligatoire sauf pour approuver ou réactiver)" maxLength={1000} value={reason} onChange={(e) => setReason(e.target.value)} />
        {(reviewable || status === "active") && (
          <fieldset className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
            <legend className="mb-1 text-xs text-slate-500">Documents à demander</legend>
            {RIDE_DOC_KINDS.map((k) => (
              <label key={k} className="flex items-center gap-1.5">
                <input type="checkbox" checked={asked.includes(k)} onChange={(e) => setAsked((a) => (e.target.checked ? [...a, k] : a.filter((x) => x !== k)))} />{rideDocLabel(k, "fr")}
              </label>
            ))}
          </fieldset>
        )}
        <div className="flex flex-wrap gap-2">
          {reviewable && <button className="btn-primary" disabled={action.busy} onClick={() => decide("approved", "Compte approuvé.")}>Approuver</button>}
          {(reviewable || status === "active") && (
            <button className="btn-outline" disabled={action.busy || needReason} onClick={() => decide("request_info", "Documents demandés au chauffeur.")}>Demander des documents</button>
          )}
          {(reviewable || status === "active") && (
            <button className="btn-danger" disabled={action.busy || needReason} onClick={() => decide("rejected", status === "active" ? "Vérification retirée." : "Dossier refusé.")}>
              {status === "active" ? "Retirer la vérification" : "Refuser"}
            </button>
          )}
          {courier.rideStatus !== "suspended" && courier.rideStatus !== "disabled" && (
            <button className="btn-outline border-orange-300 text-orange-800" disabled={action.busy || needReason} onClick={() => decide("suspend", "Compte suspendu.")}>Suspendre</button>
          )}
          {courier.rideStatus !== "disabled" && (
            <button className="btn-outline border-red-300 text-red-800" disabled={action.busy || needReason}
              onClick={() => { if (window.confirm("Désactiver ce compte chauffeur ?")) decide("disable", "Compte désactivé."); }}>Désactiver</button>
          )}
          {courier.rideStatus !== "active" && <button className="btn-primary" disabled={action.busy} onClick={() => decide("reactivate", "Compte réactivé.")}>Réactiver</button>}
        </div>
      </div>

      {history.length > 0 && (
        <div className="text-sm">
          <p className="font-semibold">Historique du dossier</p>
          <ul className="mt-1 divide-y divide-slate-100 text-xs text-slate-600">
            {history.map((h, i) => (
              <li key={i} className="py-1.5">
                {formatDateTime(h.createdAt, "fr")} · {DECISION_LABELS[h.action] ?? h.action}{h.actor ? ` · ${h.actor}` : ""}{h.details?.reason ? ` · ${h.details.reason}` : ""}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

/**
 * Reports against the driver. From the second report (unfounded ones aside) the account is in red and the administrator
 * decides: nothing is applied automatically. A phone warning and a referral to the police are only recorded in the file.
 */
function ReportsCase({ id, courier, reports, reload }: {
  id: string; courier: CourierDetail["courier"]; reports: CourierDetail["reports"]; reload: () => void;
}) {
  const [note, setNote] = useState("");
  const action = useAction();
  if (reports.length === 0) return null;
  const flagged = courier.reportsInAlert >= courier.alertThreshold;
  const active = courier.rideStatus === "active";
  const run = (kind: string, ok: string) => action.run(() => api.post(`/admin/mobility/couriers/${id}/case`, { action: kind, note: note.trim() || undefined }), ok)
    .then((r) => { if (r) { setNote(""); reload(); } });
  const needNote = !note.trim();
  return (
    <div className={`space-y-3 rounded-xl p-4 text-sm ${flagged ? "border-2 border-red-500 bg-red-50" : "border border-slate-200"}`}>
      <p className={`font-semibold ${flagged ? "text-red-800" : ""}`}>
        {flagged ? `Compte signalé ${courier.reportsInAlert} fois : à examiner` : `Signalements (${reports.length})`}
      </p>
      <ul className="divide-y divide-red-100">
        {reports.map((r) => (
          <li key={r.id} className={`py-1.5 ${r.inAlert ? "" : "text-slate-400"}`}>
            <b>{r.reference}</b> · {urgencyLabel(r.urgency, "fr")} · {(r.category && reportLabel(r.category, r.motif, "fr")) || r.reason} · {REPORT_STATUS[r.status] ?? r.status} · {formatDateTime(r.createdAt, "fr")}
            {r.description && <span className="block text-xs text-slate-600">{r.description}</span>}
          </li>
        ))}
      </ul>
      {flagged && (
        <>
          <textarea className="input min-h-[70px]" maxLength={2000} value={note} onChange={(e) => setNote(e.target.value)}
            placeholder="Message au chauffeur (demande d'explication, motif de suspension) ou note interne (appel, police)" />
          <div className="flex flex-wrap gap-2">
            <button className="btn-outline" disabled={action.busy || needNote} onClick={() => run("explain", "Explication demandée au chauffeur.")}>Demander une explication</button>
            <button className="btn-outline" disabled={action.busy || needNote} onClick={() => run("warn_call", "Avertissement par téléphone noté au dossier.")}>Averti par téléphone</button>
            {active && <button className="btn-outline border-orange-300 text-orange-800" disabled={action.busy || needNote} onClick={() => run("suspend", "Compte suspendu 30 jours, explication demandée.")}>Suspendre 30 jours</button>}
            {courier.rideStatus !== "disabled" && (
              <button className="btn-outline border-red-300 text-red-800" disabled={action.busy || needNote}
                onClick={() => { if (window.confirm("Mettre ce chauffeur hors service ?")) run("disable", "Compte mis hors service, explication demandée."); }}>Mettre hors service</button>
            )}
            <button className="btn-outline border-slate-400" disabled={action.busy || needNote}
              onClick={() => { if (window.confirm("Noter au dossier que vous le transmettez à la police ? Rien n'est envoyé automatiquement.")) run("police", "Transmission à la police notée au dossier."); }}>Transmis à la police</button>
            <button className="btn-outline" disabled={action.busy} onClick={() => run("close", "Alerte classée.")}>Ne rien faire et classer</button>
          </div>
          <p className="text-xs text-slate-500">
            Rien ne se fait sans vous. « Averti par téléphone » et « Transmis à la police » ne sont que notés au dossier (le compte reste en rouge) ; suspendre, mettre hors service ou classer retire l'alerte.
            {courier.phone ? ` Téléphone du chauffeur : ${courier.phone}.` : ""}
          </p>
        </>
      )}
      {action.msg && <Alert kind={action.msg.kind}>{action.msg.text}</Alert>}
    </div>
  );
}

function DocumentTable({ documents, act }: { documents: AdminDocument[]; act: (fn: () => Promise<unknown>, ok: string) => Promise<void> }) {
  return (
    <table className="w-full text-sm">
      <tbody>
        {documents.length === 0 && <tr><td className="text-slate-500">Aucun document.</td></tr>}
        {documents.map((d) => (
          <tr key={d.id} className="border-t border-slate-100">
            <td className="py-2">{rideDocLabel(d.kind, "fr")}</td>
            <td className="py-2"><a className="text-brand-700 underline" href={`/api/v1/admin/mobility/documents/${d.id}/file`} target="_blank" rel="noopener noreferrer">{d.fileName}</a></td>
            <td className={`py-2 ${d.expired ? "font-semibold text-red-700" : ""}`}>{d.expiresAt ? `${d.expired ? "Expiré le" : "Expire le"} ${new Date(d.expiresAt).toLocaleDateString("fr-FR")}` : ""}</td>
            <td className="py-2">{d.status === "approved" ? "Validé" : d.status === "rejected" ? "Refusé" : "En attente"}</td>
            <td className="space-x-2 whitespace-nowrap py-2 text-right">
              <button className="text-brand-700 underline" onClick={() => act(() => api.post(`/admin/mobility/documents/${d.id}/review`, { status: "approved" }), "Document validé.")}>Valider</button>
              <button className="text-red-700 underline" onClick={() => { const note = window.prompt("Motif du refus du document"); if (note) act(() => api.post(`/admin/mobility/documents/${d.id}/review`, { status: "rejected", note }), "Document refusé."); }}>Refuser</button>
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/**
 * One vehicle of the driver, its papers and the decision. The vehicle given with the file is validated with the account;
 * the others are validated here once their registration, insurance and photo are approved.
 */
function VehicleReview({ vehicle: v, documents, required, accountPending, act, busy }: {
  vehicle: AdminVehicle; documents: AdminDocument[]; required: string[]; accountPending: boolean; busy: boolean;
  act: (fn: () => Promise<unknown>, ok: string) => Promise<void>;
}) {
  const [note, setNote] = useState("");
  const approved = new Set(documents.filter((d) => d.status === "approved" && !d.expired).map((d) => d.kind));
  const missing = required.filter((k) => !approved.has(k));
  const withFile = v.active && accountPending;
  const decide = (decision: "approved" | "rejected", ok: string) =>
    act(() => api.post(`/admin/mobility/vehicles/${v.id}/decision`, { decision, reason: note.trim() || undefined }), ok).then(() => setNote(""));
  return (
    <div className={`rounded-xl border p-4 text-sm ${v.status === "withdrawn" ? "border-slate-100 opacity-60" : "border-slate-200"}`}>
      <p className="flex flex-wrap items-center gap-2">
        <b>{vehicleLabel(v.category, "fr")}</b> {v.label} · <b>{v.plate}</b>
        {v.year && <span className="text-slate-500">· {v.year}</span>}
        {v.seats && <span className="text-slate-500">· {v.seats} place(s)</span>}
        {v.capacityKg && <span className="text-slate-500">· {v.capacityKg} kg</span>}
        <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${vehicleStatusTone(v.status)}`}>{vehicleStatusLabel(v.status, "fr")}</span>
        {v.active && <span className="rounded-full bg-anthracite px-2 py-0.5 text-xs font-semibold text-white">En service</span>}
      </p>
      {v.reviewNote && v.status === "rejected" && <p className="mt-1 text-xs text-red-700">Motif : {v.reviewNote}</p>}
      <div className="mt-2"><DocumentTable documents={documents} act={act} /></div>
      {withFile && <p className="mt-2 text-xs text-slate-500">Véhicule envoyé avec le dossier : il est validé en même temps que le compte.</p>}
      {!withFile && v.status !== "withdrawn" && (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          {v.status !== "approved" && (
            <button className="btn-primary" disabled={busy || missing.length > 0} title={missing.length ? `À valider d'abord : ${missing.map((k) => rideDocLabel(k, "fr")).join(", ")}` : undefined}
              onClick={() => decide("approved", "Véhicule validé.")}>Valider le véhicule</button>
          )}
          {v.status !== "rejected" && (
            <>
              <input className="input w-64" placeholder="Motif du refus" maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} />
              <button className="btn-danger" disabled={busy || !note.trim()} onClick={() => decide("rejected", "Véhicule refusé.")}>Refuser le véhicule</button>
            </>
          )}
          {v.status !== "approved" && missing.length > 0 && <span className="text-xs text-slate-500">À valider d'abord : {missing.map((k) => rideDocLabel(k, "fr")).join(", ")}.</span>}
        </div>
      )}
    </div>
  );
}

function CourierSubscription({ id, sub, history, act, busy }: {
  id: string; sub: SubscriptionInfo; history: CourierDetail["subscriptions"]; busy: boolean;
  act: (fn: () => Promise<unknown>, ok: string) => Promise<void>;
}) {
  const { user } = useAuth();
  const [note, setNote] = useState("");
  const canRecord = hasAny(user, "finance.manage", "cash.manage");
  const price = sub.priceMinor != null && sub.currencyCode ? formatMoney(sub.priceMinor, sub.currencyCode, "fr") : null;
  return (
    <div className="rounded-xl border border-slate-200 p-4 text-sm">
      <p className="font-semibold">Abonnement · {planLabel(sub.plan)}{price && ` · ${price} pour ${sub.durationDays} jours`}</p>
      <p className="mt-1 text-slate-600">
        {!sub.required ? "Gratuit dans ce pays : il travaille sans abonnement."
          : sub.active && sub.paidUntil ? `Actif jusqu'au ${formatDateTime(sub.paidUntil, "fr")}.`
          : "Non actif : le partenaire ne peut pas passer en ligne."}
      </p>
      {sub.required && canRecord && (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <input className="input w-72" placeholder="Note (reçu, lieu du paiement...)" maxLength={255} value={note} onChange={(e) => setNote(e.target.value)} />
          <button className="btn-primary" disabled={busy}
            onClick={() => { if (window.confirm(`Enregistrer un paiement en espèces de ${price} ?`)) act(() => api.post(`/admin/mobility/couriers/${id}/subscription`, { note: note.trim() || undefined }), "Paiement enregistré, abonnement prolongé."); }}>
            Enregistrer un paiement en espèces
          </button>
        </div>
      )}
      {history.length > 0 && (
        <ul className="mt-3 divide-y divide-slate-100 text-xs text-slate-600">
          {history.map((h) => (
            <li key={h.id} className="flex flex-wrap justify-between gap-2 py-1.5">
              <span>{formatDateTime(h.startsAt, "fr")} → {formatDateTime(h.endsAt, "fr")} · {planLabel(h.plan)}</span>
              <span>{h.method === "trial" ? (h.note ?? "Essai gratuit") : <>{formatMoney(h.priceMinor, h.currencyCode, "fr")} · {h.method === "cash" ? `espèces${h.recordedBy ? ` (${h.recordedBy})` : ""}` : "portefeuille"}{h.note ? ` · ${h.note}` : ""}</>}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/* ---------------- Partner subscriptions ---------------- */

interface PriceRow { plan: Plan; priceMinor: number; currencyCode: string; durationDays: number; updatedAt: string }
interface AppliedPrice { plan: Plan; priceMinor: number | null; currencyCode: string; durationDays: number; source: "country" | "base"; rate: number | null }
interface SubscriptionsData {
  base: PriceRow[];
  fixed: PriceRow[];
  prices: AppliedPrice[];
  recent: { id: string; plan: Plan; priceMinor: number; currencyCode: string; startsAt: string; endsAt: string; method: string; createdAt: string; name: string; plate: string; city: string; renewal: boolean }[];
  totals: { currencyCode: string; last30Minor: number; totalMinor: number; activePartners: number }[];
  partners: { plan: Plan; active: number; toRenew: number; expired: number; neverPaid: number }[];
}
interface RateRow { code: string; name: string; rate: number | null; source: string | null; manual: boolean | null; updatedAt: string | null; usdPerUnit: number | null }

const zeroDecimals = (cur: string) => ["XAF", "XOF", "GNF", "RWF", "BIF", "KMF", "DJF", "JPY"].includes(cur);
const toMinor = (v: string, cur: string) => Math.round(Number(v) * (zeroDecimals(cur) ? 1 : 100));
const fromMinor = (m: number, cur: string) => String(m / (zeroDecimals(cur) ? 1 : 100));

export function AdminPartnerSubscriptions() {
  const { user } = useAuth();
  const countries = useCountries();
  const [country, setCountry] = useState("CM");
  const [data, setData] = useState<SubscriptionsData | null>(null);
  const [rates, setRates] = useState<RateRow[]>([]);
  const [reminders, setReminders] = useState("");
  const [trialDays, setTrialDays] = useState("");
  const [base, setBase] = useState<Record<string, { price: string; currency: string; days: string }>>({});
  const [fixed, setFixed] = useState<Record<string, string>>({});
  const [rateDraft, setRateDraft] = useState("");
  const action = useAction();
  const canEdit = hasAny(user, "finance.manage", "rates.manage");
  const currency = countries.find((c) => c.code === country)?.currencyCode ?? "XAF";

  const load = useCallback(() => {
    setData(null);
    Promise.all([
      api.get<SubscriptionsData>(`/admin/mobility/subscriptions?country=${country}`),
      api.get<{ rates: RateRow[] }>("/admin/finance/exchange-rates"),
      api.get<{ settings: Record<string, { value: unknown }> }>("/admin/finance/settings"),
    ]).then(([r, x, s]) => {
      setData(r);
      setRates(x.rates);
      setReminders(((s.settings.subscription_reminder_hours?.value as number[]) ?? []).join(", "));
      setTrialDays(String((s.settings.courier_trial_days?.value as number | undefined) ?? 10));
      setBase(Object.fromEntries(PLANS.map(({ plan }) => {
        const p = r.base.find((b) => b.plan === plan);
        return [plan, { price: p ? fromMinor(p.priceMinor, p.currencyCode) : "", currency: p?.currencyCode ?? "USD", days: String(p?.durationDays ?? 30) }];
      })));
      setFixed(Object.fromEntries(PLANS.map(({ plan }) => {
        const p = r.fixed.find((b) => b.plan === plan);
        return [plan, p ? fromMinor(p.priceMinor, p.currencyCode) : ""];
      })));
      setRateDraft(String(x.rates.find((y) => y.code === currency)?.rate ?? ""));
    });
  }, [country, currency]);
  useEffect(load, [load]);

  const run = (fn: () => Promise<unknown>, ok: string) => action.run(fn, ok).then((done) => { if (done) load(); });
  const saveBase = (plan: Plan) => {
    const b = base[plan];
    if (!b?.price || Number(b.price) < 0) return;
    run(() => api.put("/admin/mobility/subscriptions/base-prices", { plan, priceMinor: toMinor(b.price, b.currency), currencyCode: b.currency, durationDays: Number(b.days) }), "Prix de base enregistré.");
  };
  const saveFixed = (plan: Plan) => {
    const v = fixed[plan]?.trim();
    run(() => api.put("/admin/mobility/subscriptions/prices", { countryCode: country, plan, priceMinor: v ? toMinor(v, currency) : null }), "Prix du pays enregistré.");
  };
  const saveRate = (manual: boolean) => {
    const rate = manual ? Number(rateDraft) : null;
    if (manual && !(rate! > 0)) return;
    run(() => api.put(`/admin/finance/exchange-rates/${currency}`, { rate }), manual ? "Taux fixé." : "Taux rendu à la mise à jour quotidienne.");
  };
  const saveTrial = () => {
    const value = Number(trialDays);
    if (!Number.isInteger(value) || value < 0 || value > 90) return;
    run(() => api.put("/admin/finance/settings/courier_trial_days", { value }), "Essai gratuit enregistré.");
  };
  const saveReminders = () => {
    const value = reminders.split(/[,; ]+/).filter(Boolean).map(Number);
    run(() => api.put("/admin/finance/settings/subscription_reminder_hours", { value }), "Rappels enregistrés.");
  };
  const rate = rates.find((r) => r.code === currency);
  const usd = rates.find((r) => r.code === "USD");

  return (
    <>
      <PageTitle sub="30 jours à partir de la minute du paiement. À l'échéance, le partenaire ne reçoit plus de commandes et passe au rouge ; il garde son compte, ses avis et son portefeuille.">
        Abonnements des professionnels
      </PageTitle>
      {action.msg && <div className="mb-4"><Alert kind={action.msg.kind}>{action.msg.text}</Alert></div>}
      {!data ? <Spinner /> : (
        <div className="space-y-6">
          <div className="card overflow-x-auto">
            <h2 className="px-3 pt-3 font-semibold">Prix de base (tous les pays)</h2>
            <table className="w-full text-sm">
              <thead className="bg-ivory text-left text-xs uppercase tracking-wide text-slate-500">
                <tr><th className="px-3 py-2">Formule</th><th className="px-3 py-2">Prix</th><th className="px-3 py-2">Devise</th><th className="px-3 py-2">Jours</th>{canEdit && <th />}</tr>
              </thead>
              <tbody>
                {PLANS.map(({ plan, label }) => (
                  <tr key={plan} className="border-t border-slate-100">
                    <td className="px-3 py-2 font-medium">{label}</td>
                    <td className="px-3 py-2"><input className="input w-28" type="number" min={0} step="any" disabled={!canEdit} value={base[plan]?.price ?? ""} onChange={(e) => setBase({ ...base, [plan]: { ...base[plan], price: e.target.value } })} /></td>
                    <td className="px-3 py-2"><input className="input w-20 uppercase" maxLength={3} disabled={!canEdit} value={base[plan]?.currency ?? ""} onChange={(e) => setBase({ ...base, [plan]: { ...base[plan], currency: e.target.value.toUpperCase() } })} /></td>
                    <td className="px-3 py-2"><input className="input w-20" type="number" min={1} max={366} disabled={!canEdit} value={base[plan]?.days ?? ""} onChange={(e) => setBase({ ...base, [plan]: { ...base[plan], days: e.target.value } })} /></td>
                    {canEdit && <td className="px-3 py-2 text-right"><button className="btn-outline" disabled={action.busy} onClick={() => saveBase(plan)}>Enregistrer</button></td>}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <select className="input w-64" value={country} onChange={(e) => setCountry(e.target.value)}>
            {countries.map((c) => <option key={c.code} value={c.code}>{flag(c.code)} {c.name}</option>)}
          </select>

          <div className="card overflow-x-auto">
            <h2 className="px-3 pt-3 font-semibold">Prix dans ce pays ({currency})</h2>
            <table className="w-full text-sm">
              <thead className="bg-ivory text-left text-xs uppercase tracking-wide text-slate-500">
                <tr><th className="px-3 py-2">Formule</th><th className="px-3 py-2">Prix appliqué</th><th className="px-3 py-2">Prix propre au pays</th>{canEdit && <th />}</tr>
              </thead>
              <tbody>
                {PLANS.map(({ plan, label }) => {
                  const p = data.prices.find((x) => x.plan === plan);
                  return (
                    <tr key={plan} className="border-t border-slate-100">
                      <td className="px-3 py-2 font-medium">{label}</td>
                      <td className="px-3 py-2">
                        {!p || p.priceMinor == null ? <span className="text-red-700">Taux de change manquant</span>
                          : p.priceMinor === 0 ? "Gratuit" : formatMoney(p.priceMinor, p.currencyCode, "fr")}
                        <span className="block text-xs text-slate-500">{p?.source === "country" ? "prix du pays" : "prix de base converti"} · {p?.durationDays ?? 30} jours</span>
                      </td>
                      <td className="px-3 py-2"><input className="input w-32" type="number" min={0} step="any" placeholder="Prix de base" disabled={!canEdit} value={fixed[plan] ?? ""} onChange={(e) => setFixed({ ...fixed, [plan]: e.target.value })} /></td>
                      {canEdit && <td className="px-3 py-2 text-right"><button className="btn-outline" disabled={action.busy} onClick={() => saveFixed(plan)}>Enregistrer</button></td>}
                    </tr>
                  );
                })}
              </tbody>
            </table>
            <p className="px-3 pb-3 text-xs text-slate-500">Vide : prix de base converti. 0 : gratuit dans ce pays.</p>
          </div>

          {currency !== "EUR" && (
            <div className="card space-y-2 p-4 text-sm">
              <h2 className="font-semibold">Taux de change</h2>
              <p>
                1 EUR = <b>{rate?.rate ?? "?"} {currency}</b>
                {usd?.rate && rate?.rate ? <> · 1 USD = <b>{(rate.rate / usd.rate).toFixed(2)} {currency}</b></> : null}
                <span className="text-slate-500"> · {rate?.manual ? "fixé à la main" : "mis à jour chaque jour"}</span>
              </p>
              {canEdit && (
                <div className="flex flex-wrap items-center gap-2">
                  <input className="input w-40" type="number" min={0} step="any" value={rateDraft} onChange={(e) => setRateDraft(e.target.value)} />
                  <button className="btn-outline" disabled={action.busy} onClick={() => saveRate(true)}>Fixer ce taux</button>
                  {rate?.manual && <button className="btn-outline" disabled={action.busy} onClick={() => saveRate(false)}>Revenir au taux du jour</button>}
                </div>
              )}
            </div>
          )}

          <div className="card overflow-x-auto">
            <h2 className="px-3 pt-3 font-semibold">Professionnels vérifiés</h2>
            <table className="w-full text-sm">
              <thead className="bg-ivory text-left text-xs uppercase tracking-wide text-slate-500">
                <tr><th className="px-3 py-2">Formule</th><th className="px-3 py-2 text-emerald-700">Actifs</th><th className="px-3 py-2">À renouveler (3 j)</th><th className="px-3 py-2 text-red-700">Expirés</th><th className="px-3 py-2">Jamais payé</th></tr>
              </thead>
              <tbody>
                {PLANS.map(({ plan, label }) => {
                  const p = data.partners.find((x) => x.plan === plan);
                  return (
                    <tr key={plan} className="border-t border-slate-100">
                      <td className="px-3 py-2 font-medium">{label}</td>
                      <td className="px-3 py-2">{p?.active ?? 0}</td><td className="px-3 py-2">{p?.toRenew ?? 0}</td>
                      <td className="px-3 py-2">{p?.expired ?? 0}</td><td className="px-3 py-2">{p?.neverPaid ?? 0}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <div className="grid gap-4 sm:grid-cols-3">
            {data.totals.length === 0 && <div className="card p-4 text-sm text-slate-500 sm:col-span-3">Aucun abonnement payé dans ce pays pour le moment.</div>}
            {data.totals.map((t) => (
              <div key={t.currencyCode} className="contents">
                <div className="card p-4"><p className="text-xs uppercase text-slate-500">Abonnés</p><p className="mt-1 font-display text-2xl font-bold">{t.activePartners}</p></div>
                <div className="card p-4"><p className="text-xs uppercase text-slate-500">Revenus sur 30 jours</p><p className="mt-1 font-display text-2xl font-bold">{formatMoney(t.last30Minor, t.currencyCode, "fr")}</p></div>
                <div className="card p-4"><p className="text-xs uppercase text-slate-500">Revenus au total</p><p className="mt-1 font-display text-2xl font-bold">{formatMoney(t.totalMinor, t.currencyCode, "fr")}</p></div>
              </div>
            ))}
          </div>

          <div className="card flex flex-wrap items-center gap-2 p-4 text-sm">
            <span className="font-semibold">Essai gratuit des nouveaux chauffeurs et livreurs (jours)</span>
            <input className="input w-24" type="number" min={0} max={90} disabled={!canEdit} value={trialDays} onChange={(e) => setTrialDays(e.target.value)} />
            {canEdit && <button className="btn-outline" disabled={action.busy} onClick={saveTrial}>Enregistrer</button>}
          </div>

          <div className="card flex flex-wrap items-center gap-2 p-4 text-sm">
            <span className="font-semibold">Rappels avant l'échéance (heures)</span>
            <input className="input w-40" disabled={!canEdit} value={reminders} onChange={(e) => setReminders(e.target.value)} placeholder="48, 24" />
            {canEdit && <button className="btn-outline" disabled={action.busy} onClick={saveReminders}>Enregistrer</button>}
          </div>

          {data.recent.length > 0 && (
            <div className="card overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-ivory text-left text-xs uppercase tracking-wide text-slate-500">
                  <tr><th className="px-3 py-2">Payé le</th><th className="px-3 py-2">Professionnel</th><th className="px-3 py-2">Formule</th><th className="px-3 py-2">Période</th><th className="px-3 py-2">Montant</th><th className="px-3 py-2">Moyen</th></tr>
                </thead>
                <tbody>
                  {data.recent.map((r) => (
                    <tr key={r.id} className="border-t border-slate-100">
                      <td className="px-3 py-2">{formatDateTime(r.createdAt, "fr")}{r.renewal && <span className="block text-xs text-slate-500">renouvellement</span>}</td>
                      <td className="px-3 py-2">{r.name} · {r.plate} · {r.city}</td>
                      <td className="px-3 py-2">{planLabel(r.plan)}</td>
                      <td className="px-3 py-2">{formatDateTime(r.startsAt, "fr")} → {formatDateTime(r.endsAt, "fr")}</td>
                      <td className="px-3 py-2">{formatMoney(r.priceMinor, r.currencyCode, "fr")}</td>
                      <td className="px-3 py-2">{r.method === "trial" ? "Essai gratuit" : r.method === "cash" ? "Espèces" : "Portefeuille"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </>
  );
}

/* ---------------- Price grid ---------------- */

interface TariffRow {
  id: string; cityId: string | null; cityName: string | null; service: Service; vehicleType: Vehicle;
  baseMinor: number; perKmMinor: number; minMinor: number; feeBp: number; currencyCode: string; active: boolean;
  perHourMinor: number | null; minDistanceM: number; pausePerMinuteMinor: number | null;
}

/** Price of a minute of pause in a GO ride: 200 FCFA by default in Central Africa (XAF), else nothing until set. */
const DEFAULT_PAUSE_RATE: Record<string, number> = { XAF: 200 };

/** Price of a minute of pause of a GO tariff, editable in place. Empty goes back to the default; 0 removes pauses. */
function PausePrice({ t, factor, canEdit, onSave }: { t: TariffRow; factor: number; canEdit: boolean; onSave: (minor: number | null) => void }) {
  const [edit, setEdit] = useState(false);
  const [value, setValue] = useState(t.pausePerMinuteMinor != null ? String(t.pausePerMinuteMinor / factor) : "");
  if (t.service !== "go") return <span className="text-slate-400">—</span>;
  const fallback = DEFAULT_PAUSE_RATE[t.currencyCode];
  const shown = t.pausePerMinuteMinor ?? fallback ?? 0;
  if (!edit) {
    return (
      <span className="whitespace-nowrap">
        {shown > 0 ? <>{formatMoney(shown, t.currencyCode, "fr")} / min{t.pausePerMinuteMinor == null && <span className="text-slate-400"> (par défaut)</span>}</>
          : <span className="text-slate-400">Pas de pause</span>}
        {canEdit && t.active && <button type="button" className="ml-2 text-brand-700 underline" onClick={() => setEdit(true)}>Modifier</button>}
      </span>
    );
  }
  return (
    <form className="flex items-center gap-1" onSubmit={(e) => { e.preventDefault(); onSave(value.trim() === "" ? null : Math.round(Number(value) * factor)); setEdit(false); }}>
      <input className="input w-24 py-1" type="number" min={0} step="any" value={value} placeholder={fallback ? String(fallback / factor) : ""} onChange={(e) => setValue(e.target.value)} autoFocus />
      <span>/ min</span>
      <button className="text-brand-700 underline">OK</button>
    </form>
  );
}

/** Shortest ride "à la distance", in km, editable in place. Empty or 0: no minimum. */
function MinDistance({ t, canEdit, onSave }: { t: TariffRow; canEdit: boolean; onSave: (metres: number) => void }) {
  const [edit, setEdit] = useState(false);
  const [value, setValue] = useState(t.minDistanceM ? String(t.minDistanceM / 1000) : "");
  if (!edit) {
    return (
      <span className="whitespace-nowrap">
        {t.minDistanceM ? `${(t.minDistanceM / 1000).toLocaleString("fr", { maximumFractionDigits: 2 })} km` : <span className="text-slate-400">Aucune</span>}
        {canEdit && t.active && <button type="button" className="ml-2 text-brand-700 underline" onClick={() => setEdit(true)}>Modifier</button>}
      </span>
    );
  }
  return (
    <form className="flex items-center gap-1" onSubmit={(e) => { e.preventDefault(); onSave(Math.round(Number(value || 0) * 1000)); setEdit(false); }}>
      <input className="input w-20 py-1" type="number" min={0} max={50} step="0.1" value={value} onChange={(e) => setValue(e.target.value)} autoFocus />
      <span>km</span>
      <button className="text-brand-700 underline">OK</button>
    </form>
  );
}

/** Hourly price of a GO tariff ("à la durée"), editable in place. Empty or 0 removes it. */
function HourPrice({ t, factor, canEdit, onSave }: { t: TariffRow; factor: number; canEdit: boolean; onSave: (minor: number | null) => void }) {
  const [edit, setEdit] = useState(false);
  const [value, setValue] = useState(t.perHourMinor ? String(t.perHourMinor / factor) : "");
  if (t.service !== "go") return <span className="text-slate-400">—</span>;
  if (!edit) {
    return (
      <span className="whitespace-nowrap">
        {t.perHourMinor ? formatMoney(t.perHourMinor, t.currencyCode, "fr") : <span className="text-slate-400">Non proposé</span>}
        {canEdit && t.active && <button type="button" className="ml-2 text-brand-700 underline" onClick={() => setEdit(true)}>Modifier</button>}
      </span>
    );
  }
  return (
    <form className="flex items-center gap-1" onSubmit={(e) => { e.preventDefault(); const n = Number(value || 0); onSave(n > 0 ? Math.round(n * factor) : null); setEdit(false); }}>
      <input className="input w-24 py-1" type="number" min={0} step="any" value={value} onChange={(e) => setValue(e.target.value)} autoFocus />
      <button className="text-brand-700 underline">OK</button>
    </form>
  );
}

export function AdminMobilityTariffs() {
  const { user } = useAuth();
  const countries = useCountries();
  const [country, setCountry] = useState("CM");
  const cities = useCities(country);
  const [rows, setRows] = useState<TariffRow[] | null>(null);
  const [form, setForm] = useState({ cityId: "", service: "flash" as Service, vehicleType: "moto" as Vehicle, base: "", perKm: "", min: "", perHour: "", pause: "", minKm: "", fee: "0" });
  const action = useAction();
  const canEdit = hasAny(user, "finance.manage", "rates.manage");
  const currency = countries.find((c) => c.code === country)?.currencyCode ?? "XAF";
  const factor = ["XAF", "XOF", "GNF", "RWF"].includes(currency) ? 1 : 100;

  const load = useCallback(() => { setRows(null); api.get<{ tariffs: TariffRow[] }>(`/admin/mobility/tariffs?country=${country}`).then((r) => setRows(r.tariffs)); }, [country]);
  useEffect(load, [load]);
  const act = (fn: () => Promise<unknown>, ok: string) => action.run(fn, ok).then((r) => { if (r) load(); return r; });

  return (
    <>
      <PageTitle sub="Prix = prise en charge + prix au kilomètre, jamais en dessous du prix minimum. Une course plus courte que la distance minimale est refusée. GO à la durée : heures × prix par heure ; l'option s'active dès qu'un prix par heure est saisi. Pause (GO) : prix d'une minute de pause demandée par le client pendant la course (200 FCFA par défaut en FCFA d'Afrique centrale ; 0 = pas de pause). Un tarif propre à une ville remplace le tarif national.">Tarifs DELIVERY et GO</PageTitle>
      <select className="input mb-4 w-64" value={country} onChange={(e) => setCountry(e.target.value)}>
        {countries.map((c) => <option key={c.code} value={c.code}>{flag(c.code)} {c.name}</option>)}
      </select>
      {action.msg && <div className="mb-4"><Alert kind={action.msg.kind}>{action.msg.text}</Alert></div>}
      {!rows ? <Spinner /> : (
        <div className="card overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-ivory text-left text-xs uppercase tracking-wide text-slate-500">
              <tr><th className="px-3 py-2">Service</th><th className="px-3 py-2">Véhicule</th><th className="px-3 py-2">Zone</th><th className="px-3 py-2">Prise en charge</th><th className="px-3 py-2">Par km</th><th className="px-3 py-2">Prix minimum</th><th className="px-3 py-2">Distance min.</th><th className="px-3 py-2">Par heure (GO)</th><th className="px-3 py-2">Pause (GO)</th><th className="px-3 py-2">Part NOHIVO</th><th className="px-3 py-2">Statut</th>{canEdit && <th />}</tr>
            </thead>
            <tbody>
              {rows.length === 0 && <tr><td colSpan={12} className="px-3 py-3 text-slate-500">Aucun tarif : le service n'est pas proposé dans ce pays.</td></tr>}
              {rows.map((t) => (
                <tr key={t.id} className={`border-t border-slate-100 ${t.active ? "" : "text-slate-400"}`}>
                  <td className="px-3 py-2 font-medium">{serviceName(t.service)}</td>
                  <td className="px-3 py-2">{vehicleLabel(t.vehicleType, "fr")}</td>
                  <td className="px-3 py-2">{t.cityName ?? "Tout le pays"}</td>
                  <td className="px-3 py-2">{formatMoney(t.baseMinor, t.currencyCode, "fr")}</td>
                  <td className="px-3 py-2">{formatMoney(t.perKmMinor, t.currencyCode, "fr")}</td>
                  <td className="px-3 py-2">{formatMoney(t.minMinor, t.currencyCode, "fr")}</td>
                  <td className="px-3 py-2"><MinDistance t={t} canEdit={!!canEdit} onSave={(minDistanceM) => act(() => api.patch(`/admin/mobility/tariffs/${t.id}`, { minDistanceM }), "Distance minimale enregistrée.")} /></td>
                  <td className="px-3 py-2"><HourPrice t={t} factor={factor} canEdit={!!canEdit} onSave={(perHourMinor) => act(() => api.patch(`/admin/mobility/tariffs/${t.id}`, { perHourMinor }), "Prix par heure enregistré.")} /></td>
                  <td className="px-3 py-2"><PausePrice t={t} factor={factor} canEdit={!!canEdit} onSave={(pausePerMinuteMinor) => act(() => api.patch(`/admin/mobility/tariffs/${t.id}`, { pausePerMinuteMinor }), "Prix de la minute de pause enregistré.")} /></td>
                  <td className="px-3 py-2">{(t.feeBp / 100).toFixed(1)} %</td>
                  <td className="px-3 py-2">{t.active ? "Actif" : "Inactif"}</td>
                  {canEdit && <td className="px-3 py-2 text-right"><button className="text-brand-700 underline" onClick={() => act(() => api.patch(`/admin/mobility/tariffs/${t.id}`, { active: !t.active }), "Tarif mis à jour.")}>{t.active ? "Désactiver" : "Activer"}</button></td>}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {canEdit && (
        <form className="card mt-6 grid gap-2 p-4 md:grid-cols-4"
          onSubmit={async (e) => {
            e.preventDefault();
            const ok = await act(() => api.post("/admin/mobility/tariffs", {
              countryCode: country, cityId: form.cityId || null, service: form.service, vehicleType: form.vehicleType,
              baseMinor: Math.round(Number(form.base || 0) * factor), perKmMinor: Math.round(Number(form.perKm || 0) * factor),
              minMinor: Math.round(Number(form.min || 0) * factor), feeBp: Math.round(Number(form.fee || 0) * 100),
              perHourMinor: form.service === "go" && Number(form.perHour) > 0 ? Math.round(Number(form.perHour) * factor) : null,
              minDistanceM: Math.round(Number(form.minKm || 0) * 1000),
              pausePerMinuteMinor: form.service === "go" && form.pause.trim() !== "" ? Math.round(Number(form.pause) * factor) : null,
            }), "Tarif enregistré. Il remplace l'ancien tarif de la même zone.");
            if (ok) setForm({ ...form, base: "", perKm: "", min: "", perHour: "", pause: "", minKm: "" });
          }}>
          <h2 className="font-display text-lg font-bold text-ink md:col-span-4">Nouveau tarif ({currency})</h2>
          <select className="input" value={form.service} onChange={(e) => setForm({ ...form, service: e.target.value as Service })}>
            <option value="flash">NOHIVO DELIVERY</option><option value="go">NOHIVO GO</option>
          </select>
          <select className="input" value={form.vehicleType} onChange={(e) => setForm({ ...form, vehicleType: e.target.value as Vehicle })}>
            {VEHICLES.map((v) => <option key={v} value={v}>{vehicleLabel(v, "fr")}{vehicleHint(v, "fr") ? ` (${vehicleHint(v, "fr").toLowerCase()})` : ""}</option>)}
          </select>
          <select className="input md:col-span-2" value={form.cityId} onChange={(e) => setForm({ ...form, cityId: e.target.value })}>
            <option value="">Tout le pays</option>{cities.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
          <input className="input" type="number" min={0} step="any" required placeholder="Prise en charge" value={form.base} onChange={(e) => setForm({ ...form, base: e.target.value })} />
          <input className="input" type="number" min={0} step="any" required placeholder="Prix par km" value={form.perKm} onChange={(e) => setForm({ ...form, perKm: e.target.value })} />
          <input className="input" type="number" min={0} step="any" required placeholder="Prix minimum" value={form.min} onChange={(e) => setForm({ ...form, min: e.target.value })} />
          <input className="input" type="number" min={0} max={50} step="0.1" required placeholder="Part NOHIVO (%)" value={form.fee} onChange={(e) => setForm({ ...form, fee: e.target.value })} />
          <input className="input md:col-span-2" type="number" min={0} max={50} step="0.1" placeholder="Distance minimale en km (facultatif)" value={form.minKm} onChange={(e) => setForm({ ...form, minKm: e.target.value })} />
          {form.service === "go" && <input className="input md:col-span-2" type="number" min={0} step="any" placeholder="Prix par heure, course à la durée (facultatif)" value={form.perHour} onChange={(e) => setForm({ ...form, perHour: e.target.value })} />}
          {form.service === "go" && <input className="input md:col-span-2" type="number" min={0} step="any" placeholder={`Prix d'une minute de pause (vide : ${DEFAULT_PAUSE_RATE[currency] ? `${DEFAULT_PAUSE_RATE[currency]} par défaut` : "pas de pause"})`} value={form.pause} onChange={(e) => setForm({ ...form, pause: e.target.value })} />}
          <button className="btn-primary md:col-span-4">Enregistrer le tarif</button>
        </form>
      )}
    </>
  );
}

/* ---------------- Rides ---------------- */

interface AdminRide extends Ride { clientName: string; courierName: string | null; plate: string | null }
interface Totals { currencyCode: string; completed: number; volumeMinor: number; feesDueMinor: number; feesPaidMinor: number }

export function AdminRides() {
  const { user } = useAuth();
  const [status, setStatus] = useState("");
  const [service, setService] = useState("");
  const [data, setData] = useState<{ rides: AdminRide[]; totals: Totals[] } | null>(null);
  const action = useAction();
  const canManage = hasAny(user, "finance.manage", "cash.manage", "refunds.manage");
  const load = useCallback(() => {
    setData(null);
    const q = new URLSearchParams();
    if (status) q.set("status", status);
    if (service) q.set("service", service);
    api.get<{ rides: AdminRide[]; totals: Totals[] }>(`/admin/mobility/rides?${q}`).then(setData);
  }, [status, service]);
  useEffect(load, [load]);

  return (
    <>
      <PageTitle sub="Suivi des livraisons et des trajets, et encaissement de la part NOHIVO due par les partenaires.">Courses DELIVERY et GO</PageTitle>
      {data && data.totals.length > 0 && (
        <div className="mb-4 grid gap-3 sm:grid-cols-4">
          {data.totals.map((t) => (
            <div key={t.currencyCode} className="contents">
              <div className="card p-4"><p className="text-xs text-slate-500">Courses terminées</p><p className="text-xl font-bold">{t.completed}</p></div>
              <div className="card p-4"><p className="text-xs text-slate-500">Volume</p><p className="text-xl font-bold">{formatMoney(t.volumeMinor, t.currencyCode, "fr")}</p></div>
              <div className="card p-4"><p className="text-xs text-slate-500">Part NOHIVO due</p><p className="text-xl font-bold text-gold-700">{formatMoney(t.feesDueMinor, t.currencyCode, "fr")}</p></div>
              <div className="card p-4"><p className="text-xs text-slate-500">Part NOHIVO encaissée</p><p className="text-xl font-bold text-brand-700">{formatMoney(t.feesPaidMinor, t.currencyCode, "fr")}</p></div>
            </div>
          ))}
        </div>
      )}
      <div className="mb-4 flex flex-wrap gap-2">
        <select className="input w-56" value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="">Tous les statuts</option>
          <option value="requested">En attente d'un partenaire</option>
          <option value="accepted">Acceptées</option>
          <option value="in_progress">En cours</option>
          <option value="completed">Terminées</option>
          <option value="cancelled">Annulées</option>
          <option value="fee_due">Part NOHIVO à encaisser</option>
        </select>
        <select className="input w-48" value={service} onChange={(e) => setService(e.target.value)}>
          <option value="">DELIVERY et GO</option><option value="flash">NOHIVO DELIVERY</option><option value="go">NOHIVO GO</option>
        </select>
      </div>
      {action.msg && <div className="mb-4"><Alert kind={action.msg.kind}>{action.msg.text}</Alert></div>}
      {!data ? <Spinner /> : (
        <div className="card overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-ivory text-left text-xs uppercase tracking-wide text-slate-500">
              <tr><th className="px-3 py-2">Date</th><th className="px-3 py-2">Service</th><th className="px-3 py-2">Trajet</th><th className="px-3 py-2">Client</th><th className="px-3 py-2">Partenaire</th><th className="px-3 py-2">Prix</th><th className="px-3 py-2">Statut</th><th className="px-3 py-2">Part NOHIVO</th></tr>
            </thead>
            <tbody>
              {data.rides.length === 0 && <tr><td colSpan={8} className="px-3 py-3 text-slate-500">Aucune course.</td></tr>}
              {data.rides.map((r) => (
                <tr key={r.id} className="border-t border-slate-100 align-top">
                  <td className="whitespace-nowrap px-3 py-2">{formatDateTime(r.createdAt, "fr")}</td>
                  <td className="px-3 py-2">{r.service === "flash" ? "DELIVERY" : "GO"} · {vehicleLabel(r.vehicleType, "fr")}</td>
                  <td className="px-3 py-2">{r.cityName} : {rideRoute(r)}</td>
                  <td className="px-3 py-2">{r.clientName}</td>
                  <td className="px-3 py-2">{r.courierName ? `${r.courierName} (${r.plate})` : "-"}</td>
                  <td className="whitespace-nowrap px-3 py-2">{formatMoney(r.priceMinor, r.currencyCode, "fr")}
                    <span className="block text-xs text-slate-500">{r.paymentMethod === "wallet" ? `Portefeuille${r.paymentState === "refunded" ? " · remboursé" : r.paymentState === "held" ? " · conservé" : ""}` : "Espèces"}</span>
                    {canManage && r.paymentMethod === "wallet" && (r.paymentState === "held" || r.paymentState === "paid") && (
                      <button className="text-xs text-red-700 underline" onClick={() => {
                        const reason = window.prompt("Motif du remboursement (le bonus et la commission de la commande seront annulés ou repris)");
                        if (reason) action.run(() => api.post(`/admin/mobility/rides/${r.id}/refund`, { reason }), "Commande remboursée sur le portefeuille du client.").then((ok) => ok && load());
                      }}>Rembourser</button>
                    )}
                  </td>
                  <td className="px-3 py-2"><span className={`badge ${rideStatusColor(r.status)}`}>{rideStatusLabel(r.status, r.service, "fr")}</span></td>
                  <td className="whitespace-nowrap px-3 py-2">
                    {r.feeStatus ? <>{formatMoney(r.feeMinor ?? 0, r.currencyCode, "fr")} · {r.feeStatus === "due" ? "due" : r.feeStatus === "paid" ? "encaissée" : "offerte"}</> : "-"}
                    {canManage && r.feeStatus === "due" && (
                      <span className="mt-1 block space-x-2">
                        <button className="text-brand-700 underline" onClick={() => action.run(() => api.post(`/admin/mobility/rides/${r.id}/fee`, { status: "paid" }), "Part NOHIVO encaissée.").then((ok) => ok && load())}>Encaissée</button>
                        <button className="text-slate-600 underline" onClick={() => action.run(() => api.post(`/admin/mobility/rides/${r.id}/fee`, { status: "waived" }), "Part NOHIVO offerte.").then((ok) => ok && load())}>Offrir</button>
                      </span>
                    )}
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
