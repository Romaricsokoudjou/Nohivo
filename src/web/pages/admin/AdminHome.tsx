import { useEffect, useState, type ReactNode } from "react";
import { Link, Navigate } from "react-router";
import { ArrowDownRight, ArrowUpRight, BadgeCheck, ClipboardList, Clock, Coins, Flag, ShieldAlert, Wallet } from "lucide-react";
import { Alert, PageTitle, Spinner } from "../../components/ui";
import { api, formatMoney } from "../../lib/api";
import { useAuth } from "../../lib/auth";
import { TaskForm } from "./AdminTasks";

interface Overview {
  days: number;
  queue: {
    myOpenTasks: number; pendingVerifications?: number; oldestVerification?: string | null; openDisputes?: number; openReports?: number;
    commissionsDueCount?: number; commissionsDue?: { currency: string; amount: number }[]; awaitingConfirmation?: number; overdueTasks?: number;
  };
  withdrawals: { pending: number; link: string } | null;
  kpis: Record<string, number>;
  series: { day: string; signups: number; requests: number; bookings: number }[];
  countries: { code: string; name: string; users: number; pros: number; bookings: number }[];
  trades: { name: string; requests: number }[];
  revenue: { currency: string; paid: number; generated: number; paidAllTime: number }[] | null;
  recentAudit: { id: string; action: string; entityType: string; createdAt: string; actor: string | null }[] | null;
  team: { id: string; name: string; role: string; open: number; overdue: number; done: number }[] | null;
}

const auditLabel: Record<string, string> = {
  "pro.verification_decided": "Décision de vérification",
  "user.status_changed": "Statut d'un compte modifié",
  "user.admin_role_changed": "Rôle administrateur modifié",
  "admin_task.created": "Tâche confiée",
  "admin_task.status_changed": "Tâche mise à jour",
  "admin_task.reassigned": "Tâche réaffectée",
  "document.viewed": "Document consulté",
  "review.hidden": "Avis masqué",
  "review.shown": "Avis rétabli",
};
const auditArea: Record<string, string> = {
  category: "Catalogue", trade: "Catalogue", city: "Villes", country: "Pays", commission: "Commission", commission_rule: "Grille de commissions",
  dispute: "Réclamation", report: "Signalement", document: "Document", pro: "Vérification", review: "Avis", user: "Compte",
};
const describeAction = (a: string) => auditLabel[a] ?? (auditArea[a.split(".")[0]] ? `${auditArea[a.split(".")[0]]} (${a.split(".").slice(1).join(".").replace(/_/g, " ")})` : a);

export function AdminHome() {
  const { user } = useAuth();
  const [days, setDays] = useState(30);
  const [data, setData] = useState<Overview | null>(null);
  const [error, setError] = useState("");
  const [delegate, setDelegate] = useState<{ category: string; link: string; title: string } | null>(null);
  const canStats = user?.permissions.includes("stats.read");
  const canAssign = user?.permissions.includes("tasks.assign");

  useEffect(() => {
    if (!canStats) return;
    setData(null);
    api.get<Overview>(`/admin/overview?days=${days}`).then(setData).catch((e) => setError(e.code));
  }, [days, canStats]);

  if (!canStats) return <Navigate to="/admin/taches" replace />;
  if (error) return <Alert>Accès refusé ou erreur ({error}).</Alert>;
  if (!data) return <Spinner />;
  const q = data.queue;
  const k = data.kpis;

  const queueItems: { key: string; label: string; value: number; to: string; icon: ReactNode; hint?: string; category?: string }[] = [];
  queueItems.push({ key: "tasks", label: "Mes tâches en cours", value: q.myOpenTasks, to: "/admin/taches", icon: <ClipboardList className="h-5 w-5" /> });
  if (q.pendingVerifications !== undefined) queueItems.push({
    key: "verif", label: "Professionnels à vérifier", value: q.pendingVerifications, to: "/admin/verifications", icon: <BadgeCheck className="h-5 w-5" />, category: "verification",
    hint: q.oldestVerification ? `Plus ancien : ${new Date(q.oldestVerification).toLocaleDateString("fr-FR")}` : undefined,
  });
  if (q.openDisputes !== undefined) queueItems.push({ key: "disp", label: "Réclamations ouvertes", value: q.openDisputes, to: "/admin/reclamations", icon: <ShieldAlert className="h-5 w-5" />, category: "dispute" });
  if (q.openReports !== undefined) queueItems.push({ key: "rep", label: "Signalements ouverts", value: q.openReports, to: "/admin/signalements", icon: <Flag className="h-5 w-5" />, category: "report" });
  if (q.commissionsDueCount !== undefined) queueItems.push({
    key: "comm", label: "Commissions à encaisser", value: q.commissionsDueCount, to: "/admin/encaissements", icon: <Coins className="h-5 w-5" />, category: "finance",
    hint: (q.commissionsDue ?? []).map((c) => formatMoney(Number(c.amount), c.currency, "fr")).join(" + ") || undefined,
  });
  if (q.awaitingConfirmation !== undefined) queueItems.push({ key: "conf", label: "Interventions terminées non confirmées (+3 j)", value: q.awaitingConfirmation, to: "/admin/interventions", icon: <Clock className="h-5 w-5" />, category: "support" });
  if (q.overdueTasks !== undefined) queueItems.push({ key: "late", label: "Tâches de l'équipe en retard", value: q.overdueTasks, to: "/admin/taches?vue=equipe", icon: <Clock className="h-5 w-5" /> });

  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <PageTitle sub={`Bonjour ${user?.firstName}, voici l'état de la plateforme.`}>Tableau de bord général</PageTitle>
        <div className="mb-6 inline-flex rounded-lg border border-slate-200 bg-white p-1 text-sm" role="group" aria-label="Période">
          {[7, 30, 90].map((d) => (
            <button key={d} onClick={() => setDays(d)} aria-pressed={days === d}
              className={`rounded-md px-3 py-1.5 font-medium ${days === d ? "bg-brand-800 text-gold-100" : "text-slate-600 hover:bg-brand-50"}`}>{d} jours</button>
          ))}
        </div>
      </div>

      <h2 className="font-display font-bold text-xl text-ink">À traiter</h2>
      <div className="mt-3 grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {queueItems.map((i) => (
          <div key={i.key} className={`card flex items-start gap-3 p-4 ${i.value > 0 ? "border-gold-300" : ""}`}>
            <span className={`mt-0.5 rounded-lg p-2 ${i.value > 0 ? "bg-gold-50 text-gold-700" : "bg-brand-50 text-brand-600"}`} aria-hidden="true">{i.icon}</span>
            <div className="min-w-0 flex-1">
              <Link to={i.to} className="text-sm text-slate-600 hover:underline">{i.label}</Link>
              <p className="font-display font-bold text-2xl text-brand-800">{i.value}</p>
              {i.hint && <p className="truncate text-xs text-slate-500">{i.hint}</p>}
            </div>
            {canAssign && i.category && i.value > 0 && (
              <button className="text-xs font-medium text-brand-700 underline" onClick={() => setDelegate({ category: i.category!, link: i.to, title: i.label })}>Confier</button>
            )}
          </div>
        ))}
        <div className="card flex items-start gap-3 border-dashed p-4">
          <span className="mt-0.5 rounded-lg bg-slate-100 p-2 text-slate-500" aria-hidden="true"><Wallet className="h-5 w-5" /></span>
          <div className="min-w-0 flex-1">
            <p className="text-sm text-slate-600">Retraits en attente de validation</p>
            {data.withdrawals ? (
              <Link to={data.withdrawals.link} className="font-display font-bold text-2xl text-brand-800 hover:underline">{data.withdrawals.pending}</Link>
            ) : (
              <p className="text-xs text-slate-500">S'affichera ici dès la mise en service du portefeuille.</p>
            )}
          </div>
        </div>
      </div>

      {delegate && (
        <div className="card mt-4 p-5">
          <h3 className="font-display font-bold text-lg text-ink">Confier : {delegate.title}</h3>
          <TaskForm initial={{ category: delegate.category, link: delegate.link }} onDone={() => setDelegate(null)} onCancel={() => setDelegate(null)} />
        </div>
      )}

      <h2 className="mt-8 font-display font-bold text-xl text-ink">Activité sur {data.days} jours</h2>
      <div className="mt-3 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Kpi label="Nouveaux inscrits" value={k.newUsers} prev={k.newUsersPrev} />
        <Kpi label="Nouveaux professionnels" value={k.newPros} prev={k.newProsPrev} />
        <Kpi label="Demandes d'intervention" value={k.requests} prev={k.requestsPrev} />
        <Kpi label="Réservations" value={k.bookings} prev={k.bookingsPrev} />
        <Kpi label="Interventions confirmées" value={k.confirmed} prev={k.confirmedPrev} />
        <Kpi label="Taux demande vers réservation" value={k.requests ? Math.round((k.bookings / k.requests) * 100) : 0} suffix=" %" />
        <Kpi label="Réservations annulées" value={k.cancelled} />
        <Kpi label="Pros vérifiés (total)" value={k.verifiedPros} sub={`${k.totalUsers} comptes, ${k.companies} entreprises`} />
      </div>

      <ActivityChart series={data.series} />

      <div className="mt-6 grid gap-6 xl:grid-cols-2">
        {data.revenue && (
          <section className="card overflow-x-auto">
            <h3 className="px-4 pt-4 font-display font-bold text-lg text-ink">Revenus de la plateforme</h3>
            <table className="mt-2 w-full text-sm">
              <thead className="bg-ivory text-left text-xs uppercase tracking-wide text-slate-500">
                <tr><th className="px-4 py-2">Devise</th><th className="px-4 py-2">Générées ({data.days} j)</th><th className="px-4 py-2">Encaissées ({data.days} j)</th><th className="px-4 py-2">Encaissées (total)</th></tr>
              </thead>
              <tbody>
                {data.revenue.length === 0 && <tr><td colSpan={4} className="px-4 py-3 text-slate-500">Aucune commission enregistrée pour le moment.</td></tr>}
                {data.revenue.map((r) => (
                  <tr key={r.currency} className="border-t border-slate-100">
                    <td className="px-4 py-2 font-medium">{r.currency}</td>
                    <td className="px-4 py-2">{formatMoney(Number(r.generated), r.currency, "fr")}</td>
                    <td className="px-4 py-2">{formatMoney(Number(r.paid), r.currency, "fr")}</td>
                    <td className="px-4 py-2">{formatMoney(Number(r.paidAllTime), r.currency, "fr")}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        )}

        <section className="card overflow-x-auto">
          <h3 className="px-4 pt-4 font-display font-bold text-lg text-ink">Par pays</h3>
          <table className="mt-2 w-full text-sm">
            <thead className="bg-ivory text-left text-xs uppercase tracking-wide text-slate-500">
              <tr><th className="px-4 py-2">Pays</th><th className="px-4 py-2">Comptes</th><th className="px-4 py-2">Pros vérifiés</th><th className="px-4 py-2">Réservations ({data.days} j)</th></tr>
            </thead>
            <tbody>
              {data.countries.length === 0 && <tr><td colSpan={4} className="px-4 py-3 text-slate-500">Aucun compte pour le moment.</td></tr>}
              {data.countries.map((c) => (
                <tr key={c.code} className="border-t border-slate-100">
                  <td className="px-4 py-2 font-medium">{c.name}</td><td className="px-4 py-2">{c.users}</td><td className="px-4 py-2">{c.pros}</td><td className="px-4 py-2">{c.bookings}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>

        <section className="card p-4">
          <h3 className="font-display font-bold text-lg text-ink">Métiers les plus demandés</h3>
          {data.trades.length === 0 ? <p className="mt-2 text-sm text-slate-500">Aucune demande sur la période.</p> : (
            <ul className="mt-3 space-y-2">
              {data.trades.map((t) => (
                <li key={t.name} className="text-sm">
                  <div className="flex justify-between"><span>{t.name}</span><span className="font-semibold">{t.requests}</span></div>
                  <div className="mt-1 h-2 rounded-full bg-brand-50"><div className="h-2 rounded-full bg-brand-600" style={{ width: `${(t.requests / data.trades[0].requests) * 100}%` }} /></div>
                </li>
              ))}
            </ul>
          )}
        </section>

        {data.team && (
          <section className="card overflow-x-auto">
            <div className="flex items-center justify-between px-4 pt-4">
              <h3 className="font-display font-bold text-lg text-ink">Équipe d'administration</h3>
              <Link to="/admin/taches?vue=equipe" className="text-sm font-medium text-brand-700 underline">Toutes les tâches</Link>
            </div>
            <table className="mt-2 w-full text-sm">
              <thead className="bg-ivory text-left text-xs uppercase tracking-wide text-slate-500">
                <tr><th className="px-4 py-2">Membre</th><th className="px-4 py-2">Rôle</th><th className="px-4 py-2">En cours</th><th className="px-4 py-2">En retard</th><th className="px-4 py-2">Terminées ({data.days} j)</th></tr>
              </thead>
              <tbody>
                {data.team.map((m) => (
                  <tr key={m.id} className="border-t border-slate-100">
                    <td className="px-4 py-2 font-medium">{m.name}</td><td className="px-4 py-2">{m.role}</td><td className="px-4 py-2">{m.open}</td>
                    <td className={`px-4 py-2 ${m.overdue ? "font-semibold text-red-700" : ""}`}>{m.overdue}</td><td className="px-4 py-2">{m.done}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        )}

        {data.recentAudit && (
          <section className="card p-4">
            <div className="flex items-center justify-between">
              <h3 className="font-display font-bold text-lg text-ink">Dernières actions administratives</h3>
              <Link to="/admin/journal" className="text-sm font-medium text-brand-700 underline">Journal complet</Link>
            </div>
            {data.recentAudit.length === 0 ? <p className="mt-2 text-sm text-slate-500">Aucune action enregistrée.</p> : (
              <ul className="mt-3 divide-y divide-slate-100 text-sm">
                {data.recentAudit.map((a) => (
                  <li key={a.id} className="flex justify-between gap-3 py-2">
                    <span><span className="font-medium">{a.actor ?? "Système"}</span> : {describeAction(a.action)}</span>
                    <span className="whitespace-nowrap text-xs text-slate-500">{new Date(a.createdAt).toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" })}</span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        )}
      </div>
    </>
  );
}

function Kpi({ label, value, prev, suffix = "", sub }: { label: string; value: number; prev?: number; suffix?: string; sub?: string }) {
  const diff = prev === undefined ? null : value - prev;
  return (
    <div className="card p-4">
      <p className="text-sm text-slate-500">{label}</p>
      <p className="mt-1 font-display font-bold text-3xl text-brand-800">{value}{suffix}</p>
      {diff !== null && (
        <p className="mt-1 inline-flex items-center gap-1 text-xs text-slate-500">
          {diff > 0 && <ArrowUpRight className="h-3.5 w-3.5 text-brand-600" aria-hidden="true" />}
          {diff < 0 && <ArrowDownRight className="h-3.5 w-3.5 text-red-600" aria-hidden="true" />}
          {diff === 0 ? "Stable" : `${diff > 0 ? "+" : ""}${diff}`} par rapport à la période précédente
        </p>
      )}
      {sub && <p className="mt-1 text-xs text-slate-500">{sub}</p>}
    </div>
  );
}

const seriesLabels = { requests: "Demandes", bookings: "Réservations", signups: "Inscriptions" } as const;

function ActivityChart({ series }: { series: Overview["series"] }) {
  const [metric, setMetric] = useState<keyof typeof seriesLabels>("requests");
  const [hover, setHover] = useState<number | null>(null);
  const values = series.map((s) => s[metric]);
  const max = Math.max(1, ...values);
  const total = values.reduce((a, b) => a + b, 0);
  const W = 720, H = 180, top = 10, bottom = 22;
  const step = W / series.length;
  const barW = Math.max(2, step - 2);
  const y = (v: number) => H - bottom - (v / max) * (H - top - bottom);
  const h = hover !== null ? series[hover] : null;
  return (
    <section className="card mt-6 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-display font-bold text-lg text-ink">{seriesLabels[metric]} par jour <span className="text-sm font-normal text-slate-500">({total} au total)</span></h3>
        <div className="inline-flex rounded-lg border border-slate-200 p-1 text-xs" role="group" aria-label="Indicateur">
          {(Object.keys(seriesLabels) as (keyof typeof seriesLabels)[]).map((m) => (
            <button key={m} onClick={() => setMetric(m)} aria-pressed={metric === m}
              className={`rounded-md px-2.5 py-1 font-medium ${metric === m ? "bg-brand-50 text-brand-800" : "text-slate-600"}`}>{seriesLabels[m]}</button>
          ))}
        </div>
      </div>
      <p className="mt-1 h-5 text-sm text-slate-600" aria-live="polite">
        {h ? `${new Date(h.day).toLocaleDateString("fr-FR", { weekday: "short", day: "numeric", month: "short" })} : ${h[metric]} ${seriesLabels[metric].toLowerCase()}` : ""}
      </p>
      <svg viewBox={`0 0 ${W} ${H}`} className="mt-1 w-full" role="img" aria-label={`${seriesLabels[metric]} par jour, maximum ${max}`} onMouseLeave={() => setHover(null)}>
        <line x1={0} x2={W} y1={H - bottom} y2={H - bottom} stroke="#e2e8f0" />
        <text x={0} y={top + 4} fontSize="11" fill="#64748b">{max}</text>
        {series.map((s, i) => {
          const v = s[metric];
          const bh = Math.max(v > 0 ? 2 : 0, H - bottom - y(v));
          return (
            <g key={s.day} onMouseEnter={() => setHover(i)}>
              <rect x={i * step} y={top} width={step} height={H - top - bottom} fill="transparent" />
              <rect x={i * step + 1} y={H - bottom - bh} width={barW} height={bh} rx={Math.min(4, barW / 2)} fill={hover === i ? "#0f362a" : "#1c5641"} />
            </g>
          );
        })}
        <text x={0} y={H - 6} fontSize="11" fill="#64748b">{new Date(series[0].day).toLocaleDateString("fr-FR", { day: "numeric", month: "short" })}</text>
        <text x={W} y={H - 6} fontSize="11" fill="#64748b" textAnchor="end">Aujourd'hui</text>
      </svg>
    </section>
  );
}
