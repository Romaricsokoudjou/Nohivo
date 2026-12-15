import { useCallback, useEffect, useState } from "react";
import { Alert, PageTitle, Spinner } from "../../components/ui";
import { api } from "../../lib/api";
import { formatDateTime, useAction } from "../../lib/jobs";

type Subject = "pro" | "care";
const APP: Record<Subject, string> = { pro: "NOHIVO WORKERS", care: "HOME SERVICES" };
const STATE: Record<string, string> = {
  active: "Actif", approved: "Actif", validated: "Validé", suspended: "Suspendu", disabled: "Hors service", rejected: "Refusé",
  candidate: "Candidat", verifying: "Vérification", training: "Formation", awaiting_validation: "À valider",
};
const SOURCE: Record<string, string> = { report: "Signalement du profil", dispute: "Réclamation sur une intervention", care: "Signalement HOME SERVICES" };
const REASON: Record<string, string> = {
  fake_profile: "Faux profil", fraud: "Arnaque ou fraude", inappropriate: "Comportement inapproprié", spam: "Spam", dangerous: "Dangereux", other: "Autre",
  no_show: "Absent au rendez-vous", quality: "Travail mal fait", price: "Prix non respecté", damage: "Dégâts", behaviour: "Mauvais comportement",
  complaint: "Plainte", incident: "Incident", safety: "Sécurité",
};
const STATUS: Record<string, string> = {
  open: "Ouvert", investigating: "En cours d'examen", reviewed: "Examiné", resolved: "Fondé, traité", dismissed: "Non fondé", rejected: "Non fondé",
};
const ACTION: Record<string, string> = {
  case_explain: "Explication demandée", case_warn_call: "Averti par téléphone", case_suspend: "Suspendu 30 jours", case_disable: "Mis hors service",
  case_police: "Dossier transmis à la police", case_close: "Alerte classée sans mesure", case_reactivate: "Compte réactivé",
};

interface Row { id: string; subject: Subject; name: string; memberId: string; phone: string | null; city: string; state: string; reports: number; awaitingExplanation: boolean }
interface Detail {
  account: { id: string; name: string; memberId: string; phone: string | null; email: string | null; city: string; state: string; reportsInAlert: number; threshold: number;
    suspendedUntil: string | null; explanationRequest: string | null; explanationRequestedAt: string | null; explanationReply: string | null; explanationRepliedAt: string | null };
  reports: { id: string; source: string; reason: string; description: string | null; status: string; createdAt: string; inAlert: boolean }[];
  history: { action: string; createdAt: string; details: { reason?: string | null } | null; actor: string }[];
}

/**
 * Professionals (NOHIVO PRO) and home staff (NOHIVO HOME SERVICES) reported at least twice by clients: their account is
 * in red until the administrator decides. Drivers and riders have the same alert in their own page.
 */
export function AdminCases() {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const load = useCallback(() => { api.get<{ accounts: Row[] }>("/admin/cases").then((r) => setRows(r.accounts)); }, []);
  useEffect(load, [load]);
  return (
    <>
      <PageTitle sub="Professionnels et personnel HOME SERVICES signalés au moins deux fois par des clients (les signalements non fondés ne comptent pas). Rien ne se fait sans vous. Les chauffeurs et livreurs signalés sont dans « Livreurs et chauffeurs ».">Comptes signalés</PageTitle>
      {!rows ? <Spinner /> : rows.length === 0 ? <div className="card p-6 text-slate-500">Aucun compte signalé.</div> : (
        <ul className="space-y-3">
          {rows.map((r) => (
            <li key={`${r.subject}-${r.id}`} className="card border-2 border-red-500 bg-red-50 p-4">
              <button className="flex w-full flex-wrap items-center justify-between gap-2 text-left" onClick={() => setOpen(open === r.id ? null : r.id)}>
                <span>
                  <span className="mr-2 rounded-full bg-red-600 px-2 py-0.5 text-xs font-semibold text-white">Signalé {r.reports} fois</span>
                  <b>{r.name}</b> <span className="font-mono text-xs text-slate-500">{r.memberId}</span> · {APP[r.subject]} · {r.city} · {STATE[r.state] ?? r.state}
                  {r.awaitingExplanation && <span className="badge ml-2 bg-amber-100 text-amber-900">Explication attendue</span>}
                </span>
                <span className="text-sm text-brand-700 underline">{open === r.id ? "Fermer" : "Examiner"}</span>
              </button>
              {open === r.id && <CaseFile subject={r.subject} id={r.id} onChange={load} />}
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

function CaseFile({ subject, id, onChange }: { subject: Subject; id: string; onChange: () => void }) {
  const [data, setData] = useState<Detail | null>(null);
  const [note, setNote] = useState("");
  const action = useAction();
  const load = useCallback(() => { api.get<Detail>(`/admin/cases/${subject}/${id}`).then(setData); }, [subject, id]);
  useEffect(load, [load]);
  if (!data) return <Spinner />;
  const { account: a } = data;
  const blocked = a.state === "suspended" || a.state === "disabled";
  const run = (kind: string, ok: string) => action.run(() => api.post(`/admin/cases/${subject}/${id}`, { action: kind, note: note.trim() || undefined }), ok)
    .then((r) => { if (r) { setNote(""); load(); onChange(); } });
  const needNote = !note.trim();
  return (
    <div className="mt-3 space-y-3 border-t border-red-200 pt-3 text-sm">
      <p>Téléphone : <b>{a.phone ?? "-"}</b>{a.email ? ` · ${a.email}` : ""}{a.suspendedUntil ? ` · suspendu jusqu'au ${formatDateTime(a.suspendedUntil, "fr")}` : ""}</p>
      <ul className="divide-y divide-red-100">
        {data.reports.map((r) => (
          <li key={r.id} className={`py-1.5 ${r.inAlert ? "" : "text-slate-400"}`}>
            {SOURCE[r.source] ?? r.source} · {REASON[r.reason] ?? r.reason} · {STATUS[r.status] ?? r.status} · {formatDateTime(r.createdAt, "fr")}
            {r.description && <span className="block text-xs text-slate-600">{r.description}</span>}
          </li>
        ))}
      </ul>
      {a.explanationRequest && (
        <div className="rounded-xl bg-white p-3">
          <p className="font-semibold">Demande d'explication{a.explanationRequestedAt ? ` du ${formatDateTime(a.explanationRequestedAt, "fr")}` : ""}</p>
          <p className="text-slate-600">{a.explanationRequest}</p>
          {a.explanationReply
            ? <p className="mt-1 text-slate-700">Réponse{a.explanationRepliedAt ? ` du ${formatDateTime(a.explanationRepliedAt, "fr")}` : ""} : {a.explanationReply}</p>
            : <p className="mt-1 text-slate-500">Pas encore de réponse.</p>}
        </div>
      )}
      <textarea className="input min-h-[70px]" maxLength={2000} value={note} onChange={(e) => setNote(e.target.value)}
        placeholder="Message à la personne (demande d'explication, motif de suspension) ou note interne (appel, police)" />
      <div className="flex flex-wrap gap-2">
        <button className="btn-outline" disabled={action.busy || needNote} onClick={() => run("explain", "Explication demandée.")}>Demander une explication</button>
        <button className="btn-outline" disabled={action.busy || needNote} onClick={() => run("warn_call", "Avertissement par téléphone noté au dossier.")}>Averti par téléphone</button>
        {!blocked && <button className="btn-outline border-orange-300 text-orange-800" disabled={action.busy || needNote} onClick={() => run("suspend", "Compte suspendu 30 jours, explication demandée.")}>Suspendre 30 jours</button>}
        {a.state !== "disabled" && (
          <button className="btn-outline border-red-300 text-red-800" disabled={action.busy || needNote}
            onClick={() => { if (window.confirm("Mettre ce compte hors service ?")) run("disable", "Compte mis hors service, explication demandée."); }}>Mettre hors service</button>
        )}
        <button className="btn-outline border-slate-400" disabled={action.busy || needNote}
          onClick={() => { if (window.confirm("Noter au dossier que vous le transmettez à la police ? Rien n'est envoyé automatiquement.")) run("police", "Transmission à la police notée au dossier."); }}>Transmis à la police</button>
        <button className="btn-outline" disabled={action.busy} onClick={() => run("close", "Alerte classée.")}>Ne rien faire et classer</button>
        {blocked && <button className="btn-primary" disabled={action.busy} onClick={() => run("reactivate", "Compte réactivé.")}>Réactiver</button>}
      </div>
      <p className="text-xs text-slate-500">« Averti par téléphone » et « Transmis à la police » sont seulement notés au dossier, et le compte reste en rouge. Suspendre, mettre hors service ou classer retire l'alerte.</p>
      {action.msg && <Alert kind={action.msg.kind}>{action.msg.text}</Alert>}
      {data.history.length > 0 && (
        <ul className="text-xs text-slate-600">
          {data.history.map((h, i) => (
            <li key={i}>{formatDateTime(h.createdAt, "fr")} · {ACTION[h.action.split(".")[1]] ?? h.action}{h.actor ? ` · ${h.actor}` : ""}{h.details?.reason ? ` · ${h.details.reason}` : ""}</li>
          ))}
        </ul>
      )}
    </div>
  );
}
