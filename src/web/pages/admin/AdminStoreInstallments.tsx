import { useCallback, useEffect, useState, type ReactNode } from "react";
import { Link, useParams, useSearchParams } from "react-router";
import { ArrowLeft, FileText } from "lucide-react";
import { Alert, Field, PageTitle, Spinner } from "../../components/ui";
import { api, formatMoney } from "../../lib/api";
import { useAuth } from "../../lib/auth";
import { formatDate, formatDateTime } from "../../lib/jobs";
import { useStoreAction } from "../../lib/store";
import { DOC_LABELS, PLAN_STATUS, type Plan, type PlanDocument, type PlanPayment, type PlanStatus } from "../../lib/storeInstallments";
import { PlanChip } from "../store/StoreInstallments";

const STATUSES: PlanStatus[] = ["pending_review", "approved", "active", "late", "completed", "rejected", "cancelled"];

interface Settings { enabled: boolean; counts: number[]; intervalDays: number; minFirstBp: number; approvalDays: number }

function Box({ title, children, right }: { title: string; children: ReactNode; right?: ReactNode }) {
  return (
    <section className="card space-y-3 p-5">
      <div className="flex items-center justify-between gap-2"><h2 className="font-display text-lg font-bold text-ink">{title}</h2>{right}</div>
      {children}
    </section>
  );
}

/** The rules NOHIVO sets: tranches offered, days between two tranches, minimum first tranche (never under 25 %). */
function SettingsBox({ canEdit }: { canEdit: boolean }) {
  const action = useStoreAction();
  const [s, setS] = useState<Settings | null>(null);
  const [counts, setCounts] = useState("");
  useEffect(() => {
    api.get<{ settings: Settings }>("/admin/store/installments/settings").then((r) => { setS(r.settings); setCounts(r.settings.counts.join(", ")); });
  }, []);
  if (!s) return <Spinner />;
  const save = () => action.run(async () => {
    const r = await api.put<{ settings: Settings }>("/admin/store/installments/settings", {
      ...s, counts: counts.split(/[^0-9]+/).filter(Boolean).map(Number),
    });
    setS(r.settings);
    setCounts(r.settings.counts.join(", "));
  }, "Réglages enregistrés.");
  return (
    <Box title="Réglages">
      <p className="text-sm text-slate-600">Seuls les iPhone neufs (confirmés neufs) garantis 12 ou 24 mois sont proposés. Sans intérêts ni frais.</p>
      <label className="flex items-center gap-2 text-sm font-semibold text-ink">
        <input type="checkbox" checked={s.enabled} disabled={!canEdit} onChange={(e) => setS({ ...s, enabled: e.target.checked })} />Paiement échelonné ouvert aux clients
      </label>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Nombres de tranches proposés" hint="Par exemple 2, 3, 4. La première tranche compte."><input className="input" value={counts} disabled={!canEdit} onChange={(e) => setCounts(e.target.value)} /></Field>
        <Field label="Jours entre deux tranches"><input className="input" type="number" min={7} max={92} value={s.intervalDays} disabled={!canEdit} onChange={(e) => setS({ ...s, intervalDays: Number(e.target.value) })} /></Field>
        <Field label="Première tranche minimum (%)" hint="Jamais moins de 25 %."><input className="input" type="number" min={25} max={90} value={s.minFirstBp / 100} disabled={!canEdit}
          onChange={(e) => setS({ ...s, minFirstBp: Math.round(Number(e.target.value) * 100) })} /></Field>
        <Field label="Jours pour payer la 1re tranche après acceptation"><input className="input" type="number" min={1} max={30} value={s.approvalDays} disabled={!canEdit} onChange={(e) => setS({ ...s, approvalDays: Number(e.target.value) })} /></Field>
      </div>
      {action.msg && <Alert kind={action.msg.kind}>{action.msg.text}</Alert>}
      {canEdit && <button className="btn-primary" disabled={action.busy} onClick={save}>Enregistrer</button>}
    </Box>
  );
}

/** NOHIVO ADMIN > NOHIVO STORE > Paiement échelonné. */
export function AdminStoreInstallments() {
  const { user } = useAuth();
  const [params, setParams] = useSearchParams();
  const status = params.get("statut") ?? "";
  const [d, setD] = useState<{ plans: Plan[]; counts: { status: PlanStatus; n: number }[] } | null>(null);
  useEffect(() => {
    setD(null);
    api.get<NonNullable<typeof d>>(`/admin/store/installments${status ? `?status=${status}` : ""}`).then(setD).catch(() => setD({ plans: [], counts: [] }));
  }, [status]);
  const n = (s: string) => d?.counts.find((c) => c.status === s)?.n ?? 0;
  return (
    <div className="space-y-4">
      <PageTitle sub="iPhone neufs payés en plusieurs fois, avec un garant vérifié par NOHIVO.">NOHIVO STORE · Paiement échelonné</PageTitle>
      <div className="flex flex-wrap gap-1.5">
        <button className={`rounded-full px-3 py-1.5 text-sm font-semibold ${!status ? "bg-ink text-white" : "bg-slate-100 text-slate-700"}`} onClick={() => setParams({})}>Tous</button>
        {STATUSES.map((s) => (
          <button key={s} className={`rounded-full px-3 py-1.5 text-sm font-semibold ${status === s ? "bg-ink text-white" : "bg-slate-100 text-slate-700"}`} onClick={() => setParams({ statut: s })}>
            {PLAN_STATUS[s].fr} · {n(s)}
          </button>
        ))}
      </div>
      {!d ? <Spinner /> : d.plans.length === 0 ? <p className="card p-6 text-center text-slate-600">Aucune demande.</p> : (
        <ul className="space-y-2">
          {d.plans.map((p) => (
            <li key={p.id}>
              <Link to={`/admin/store/echelonne/${p.id}`} className="card flex flex-wrap items-center gap-3 p-3">
                <span className="min-w-0 flex-1">
                  <span className="block font-semibold text-ink">{p.number} · {p.productName}</span>
                  <span className="block text-xs text-slate-500">{p.clientName} · {p.count} tranches · payé {formatMoney(p.paidMinor, p.currency, "fr")} / {formatMoney(p.priceMinor, p.currency, "fr")}
                    {p.nextDueOn ? ` · prochaine le ${formatDate(p.nextDueOn, "fr")}` : ""}{p.lateCount ? ` · ${p.lateCount} en retard` : ""}</span>
                  <span className="block text-xs text-slate-500">Garant : {p.guarantorName} ({p.guarantorType === "company" ? "entreprise" : "salarié"})</span>
                </span>
                <PlanChip status={p.status} />
              </Link>
            </li>
          ))}
        </ul>
      )}
      <SettingsBox canEdit={(user?.permissions ?? []).includes("store.finance")} />
    </div>
  );
}

type Detail = {
  plan: Plan; payments: PlanPayment[]; documents: PlanDocument[];
  client: { id: string; firstName: string; lastName: string; phone: string | null; email: string; createdAt: string; ordersReceived: number; plansCompleted: number };
};

export function AdminStoreInstallmentDetail() {
  const { planId } = useParams();
  const { user } = useAuth();
  const canDecide = (user?.permissions ?? []).includes("store.finance");
  const action = useStoreAction();
  const [d, setD] = useState<Detail | null | false>(null);
  const [note, setNote] = useState("");
  const load = useCallback(() => api.get<Detail>(`/admin/store/installments/${planId}`).then(setD).catch(() => setD(false)), [planId]);
  useEffect(() => { load(); }, [load]);
  if (d === null) return <Spinner />;
  if (d === false) return <p className="card p-6 text-center text-slate-600">Demande introuvable.</p>;
  const p = d.plan;
  const cur = p.currency;
  const today = new Date().toISOString().slice(0, 10);
  const row = (k: string, v: ReactNode) => <div className="flex justify-between gap-3 py-1"><span className="text-slate-500">{k}</span><span className="text-right font-semibold text-ink">{v}</span></div>;
  return (
    <div className="space-y-4">
      <Link to="/admin/store/echelonne" className="inline-flex items-center gap-1 text-sm font-semibold text-brand-700"><ArrowLeft className="h-4 w-4" aria-hidden="true" />Paiement échelonné</Link>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <PageTitle sub={`${p.productName} · ${p.variantLabel}`}>{p.number}</PageTitle>
        <PlanChip status={p.status} />
      </div>
      {p.status === "pending_review" && (
        <Alert kind="info">
          À vérifier avant d'accepter : appeler le garant au numéro donné et lui faire confirmer son engagement et le montant ; comparer sa pièce d'identité au nom donné ;
          {p.guarantorType === "company" ? " vérifier le RCCM de l'entreprise ;" : " vérifier l'attestation de travail auprès de l'employeur et que l'engagement signé autorise bien la retenue sur salaire ;"}
          {" "}vérifier la pièce d'identité du client. NOHIVO ne peut rien vérifier de tout cela automatiquement.
        </Alert>
      )}
      <div className="grid gap-4 lg:grid-cols-2">
        <Box title="Montants">
          <div className="divide-y divide-slate-100 text-sm">
            {row("Prix (sans frais)", formatMoney(p.priceMinor, cur, "fr"))}
            {row("Payé", formatMoney(p.paidMinor, cur, "fr"))}
            {row("Reste", formatMoney(p.priceMinor - p.paidMinor, cur, "fr"))}
            {row("Tranches", `${p.count}, tous les ${p.intervalDays} jours`)}
            {row("Première tranche", formatMoney(p.firstMinor, cur, "fr"))}
            {p.approvedUntil && p.status === "approved" && row("1re tranche à payer avant le", formatDateTime(p.approvedUntil, "fr"))}
            {p.orderId && row("Commande", <Link className="text-brand-700" to={`/admin/store/commandes/${p.orderId}`}>Voir</Link>)}
          </div>
          {d.payments.length > 0 && (
            <ol className="divide-y divide-slate-100 border-t border-slate-100 pt-2 text-sm">
              {d.payments.map((x) => (
                <li key={x.seq} className="flex justify-between py-1">
                  <span className="text-slate-600">Tranche {x.seq} · {formatDate(x.dueOn, "fr")}</span>
                  <span className={`font-semibold ${x.paidAt ? "text-emerald-700" : x.dueOn < today ? "text-red-700" : ""}`}>
                    {formatMoney(x.amountMinor, cur, "fr")} {x.paidAt ? `· payée le ${formatDate(x.paidAt, "fr")}` : x.dueOn < today ? "· en retard" : ""}
                  </span>
                </li>
              ))}
            </ol>
          )}
        </Box>
        <Box title="Client">
          <div className="divide-y divide-slate-100 text-sm">
            {row("Nom", `${d.client.firstName} ${d.client.lastName}`)}
            {row("Téléphone", d.client.phone ?? "—")}
            {row("E-mail", d.client.email)}
            {row("Inscrit le", formatDate(d.client.createdAt, "fr"))}
            {row("Commandes STORE reçues", d.client.ordersReceived)}
            {row("Paiements échelonnés terminés", d.client.plansCompleted)}
            {row("Livraison", `${p.delivery.deliveryAddress}, ${p.delivery.deliveryCity}`)}
          </div>
        </Box>
        <Box title="Garant">
          <div className="divide-y divide-slate-100 text-sm">
            {row("Type", p.guarantorType === "company" ? "Chef d'entreprise" : "Salarié (retenue sur salaire)")}
            {row("Nom", p.guarantorName)}
            {row("Téléphone", p.guarantorPhone)}
            {p.guarantorEmail && row("E-mail", p.guarantorEmail)}
            {p.guarantorType === "company" ? <>
              {row("Entreprise", p.guarantorCompany)}
              {row("RCCM", p.guarantorRccm)}
              {p.guarantorTaxId && row("NIU / NIF", p.guarantorTaxId)}
              {p.guarantorPosition && row("Fonction", p.guarantorPosition)}
            </> : <>
              {row("Employeur", p.guarantorEmployer)}
              {row("Poste", p.guarantorPosition)}
              {row("Retenue sur salaire", p.salaryDeduction ? "Déclarée par le client, à vérifier sur l'engagement signé" : "Non")}
            </>}
          </div>
        </Box>
        <Box title="Documents">
          <ul className="space-y-1 text-sm">
            {d.documents.map((doc) => (
              <li key={doc.id}><a href={`/api/v1/admin/store/installments/${p.id}/documents/${doc.id}`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-brand-700">
                <FileText className="h-4 w-4" aria-hidden="true" />{DOC_LABELS[doc.kind].fr} · {doc.fileName}</a></li>
            ))}
          </ul>
        </Box>
      </div>
      {p.reviewNote && <Alert kind="info">{p.reviewNote}</Alert>}
      {canDecide && (p.status === "pending_review" || p.status === "approved") && (
        <Box title="Décision">
          <Field label="Note (obligatoire pour un refus, visible par le client)"><textarea className="input" rows={2} value={note} onChange={(e) => setNote(e.target.value)} maxLength={1000} /></Field>
          {action.msg && <Alert kind={action.msg.kind}>{action.msg.text}</Alert>}
          <div className="flex flex-wrap gap-2">
            {p.status === "pending_review" && (
              <button className="btn-primary" disabled={action.busy} onClick={() => action.run(() => api.post(`/admin/store/installments/${p.id}/approve`, { note: note || undefined }).then(load), "Demande acceptée. Le client peut payer la première tranche.")}>
                Garant vérifié, accepter
              </button>
            )}
            <button className="btn-outline text-red-700" disabled={action.busy || note.trim().length < 3} onClick={() => action.run(() => api.post(`/admin/store/installments/${p.id}/reject`, { reason: note }).then(load), "Demande refusée.")}>
              Refuser
            </button>
          </div>
        </Box>
      )}
    </div>
  );
}
