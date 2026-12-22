import { useCallback, useEffect, useState } from "react";
import { Alert, PageTitle, Spinner } from "../../components/ui";
import { api, formatMoney } from "../../lib/api";
import { formatDateTime, useAction } from "../../lib/jobs";

interface Request {
  id: string; kind: string; label: string; amountMinor: number | null; currency: string | null; subject: string | null;
  status: "pending" | "running" | "failed" | "done" | "refused" | "cancelled"; reason: string | null; error: string | null;
  createdAt: string; decidedAt: string | null; requestedBy: string; requestedByMember: string; decidedBy: string | null;
}

const STATUS: Record<Request["status"], [string, string]> = {
  pending: ["En attente", "bg-gold-100 text-amber-900"],
  running: ["En cours", "bg-gold-100 text-amber-900"],
  failed: ["N'a pas pu se faire", "bg-red-100 text-red-800"],
  done: ["Validé et fait", "bg-emerald-100 text-emerald-900"],
  refused: ["Refusé", "bg-slate-200 text-slate-700"],
  cancelled: ["Annulé", "bg-slate-200 text-slate-700"],
};

/**
 * ADMIN › Argent à valider (Romaric, 2026-12-22) : every refund, transfer or payment asked by an administrator waits here for the
 * super administrator's « Valider ». The others see the requests they made.
 */
export function AdminApprovals() {
  const [tab, setTab] = useState<"open" | "closed">("open");
  const [data, setData] = useState<{ requests: Request[]; superAdmin: boolean } | null>(null);
  const [refusing, setRefusing] = useState<string | null>(null);
  const [reason, setReason] = useState("");
  const action = useAction();
  const load = useCallback(() => { api.get<{ requests: Request[]; superAdmin: boolean }>(`/admin/approvals?status=${tab}`).then(setData); }, [tab]);
  useEffect(() => { setData(null); load(); }, [load]);
  const own = !!data?.superAdmin;
  return (
    <>
      <PageTitle sub={own ? "Remboursements, virements et versements demandés par ton équipe. Rien ne part sans ton bouton." : "Tes demandes de remboursement et de virement, en attente de la validation du super administrateur."}>
        {own ? "Argent à valider" : "Mes demandes d'argent"}
      </PageTitle>
      <div className="mb-4 flex gap-2">
        {([["open", "En attente"], ["closed", "Traitées"]] as const).map(([k, label]) => (
          <button key={k} type="button" className={`badge px-3 py-1.5 ${tab === k ? "bg-brand-700 text-white" : "bg-white ring-1 ring-slate-200"}`} onClick={() => setTab(k)}>{label}</button>
        ))}
      </div>
      {action.msg && <div className="mb-3"><Alert kind={action.msg.kind}>{action.msg.text}</Alert></div>}
      {!data ? <Spinner /> : data.requests.length === 0 ? <p className="text-slate-600">{tab === "open" ? "Rien en attente." : "Aucune demande traitée."}</p> : (
        <ul className="space-y-3">
          {data.requests.map((r) => (
            <li key={r.id} className="card p-4 text-sm">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="font-semibold text-ink">
                    {r.label}{r.amountMinor !== null && r.currency ? ` · ${formatMoney(r.amountMinor, r.currency, "fr")}` : ""}
                  </p>
                  {r.subject && <p className="text-slate-700">{r.subject}</p>}
                  <p className="text-xs text-slate-500">Demandé par {r.requestedBy} ({r.requestedByMember}) · {formatDateTime(r.createdAt, "fr")}</p>
                  {r.error && <p className="mt-1 text-xs text-red-700">Erreur : {r.error}</p>}
                  {r.reason && <p className="mt-1 text-xs text-slate-600">Raison : {r.reason}</p>}
                  {r.decidedBy && r.decidedAt && <p className="text-xs text-slate-500">{r.decidedBy} · {formatDateTime(r.decidedAt, "fr")}</p>}
                </div>
                <span className={`badge shrink-0 ${STATUS[r.status][1]}`}>{STATUS[r.status][0]}</span>
              </div>
              {(r.status === "pending" || r.status === "failed") && (
                <div className="mt-3 flex flex-wrap gap-2">
                  {own && (
                    <>
                      <button type="button" className="btn-primary" disabled={action.busy}
                        onClick={() => action.run(() => api.post(`/admin/approvals/${r.id}/validate`), "Validé : c'est fait.").then(load)}>
                        {r.status === "failed" ? "Réessayer" : "Valider"}
                      </button>
                      <button type="button" className="btn-outline" disabled={action.busy} onClick={() => { setRefusing(r.id); setReason(""); }}>Refuser</button>
                    </>
                  )}
                  {!own && (
                    <button type="button" className="btn-outline" disabled={action.busy}
                      onClick={() => action.run(() => api.post(`/admin/approvals/${r.id}/cancel`), "Demande annulée.").then(load)}>Annuler ma demande</button>
                  )}
                </div>
              )}
              {refusing === r.id && (
                <form className="mt-3 space-y-2" onSubmit={(e) => {
                  e.preventDefault();
                  action.run(() => api.post(`/admin/approvals/${r.id}/refuse`, { reason }), "Refusé.").then((ok) => { if (ok) { setRefusing(null); load(); } });
                }}>
                  <textarea className="input min-h-[60px]" required minLength={3} maxLength={500} placeholder="Raison du refus (envoyée à la personne)" value={reason} onChange={(e) => setReason(e.target.value)} />
                  <div className="flex gap-2">
                    <button className="btn-primary" disabled={action.busy}>Refuser</button>
                    <button type="button" className="btn-outline" onClick={() => setRefusing(null)}>Annuler</button>
                  </div>
                </form>
              )}
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
