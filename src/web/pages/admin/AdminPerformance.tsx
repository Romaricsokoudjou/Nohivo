import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router";
import { Alert, PageTitle, Spinner } from "../../components/ui";
import { api, formatMoney } from "../../lib/api";
import { useAuth } from "../../lib/auth";
import { formatDateTime, useAction } from "../../lib/jobs";
import { useCountries, flag } from "../../lib/ref";

interface Row {
  courierId: string; name: string; plate: string; vehicleType: string; city: string; rides: number; passengers: number; deliveries: number;
  activeDays: number; qualifyingDays: number; bestDay: number; avgRating: number | null; ratingCount: number; confirmedComplaints: number; rank: number;
}
interface Program {
  id: string; name: string; countryCode: string | null; criteria: Record<string, number | undefined>; winners: number; rewardLabel: string | null;
  rewardMinor: number | null; currencyCode: string | null; active: boolean; awards: number;
}

const CRITERIA: [string, string][] = [
  ["minQualifyingDays", "Jours à l'objectif (min.)"], ["minPassengers", "Passagers (min.)"], ["minRides", "Courses (min.)"],
  ["minActiveDays", "Jours travaillés (min.)"], ["minRating", "Note moyenne (min.)"], ["minRatingCount", "Nombre d'avis (min.)"],
  ["maxConfirmedComplaints", "Plaintes fondées (max.)"],
];

function RankingTable({ rows, goal, extra }: { rows: (Row & { eligible?: boolean; failed?: string[]; awarded?: boolean })[]; goal: number; extra?: (r: Row & { eligible?: boolean; awarded?: boolean }) => React.ReactNode }) {
  if (rows.length === 0) return <p className="p-4 text-sm text-slate-500">Aucune course comptée sur la période.</p>;
  return (
    <table className="w-full text-sm">
      <thead className="bg-ivory text-left text-xs uppercase tracking-wide text-slate-500">
        <tr><th className="px-3 py-2">#</th><th className="px-3 py-2">Professionnel</th><th className="px-3 py-2">Passagers</th><th className="px-3 py-2">Courses</th>
          <th className="px-3 py-2">Jours ≥ {goal}</th><th className="px-3 py-2">Note</th><th className="px-3 py-2">Plaintes fondées</th>{extra && <th />}</tr>
      </thead>
      <tbody>
        {rows.map((r) => (
          <tr key={r.courierId} className={`border-t border-slate-100 ${r.eligible === false ? "text-slate-400" : ""}`}>
            <td className="px-3 py-2 font-semibold">{r.rank}</td>
            <td className="px-3 py-2">{r.name}<span className="block text-xs text-slate-500">{r.plate} · {r.city}</span></td>
            <td className="px-3 py-2">{r.passengers}</td><td className="px-3 py-2">{r.rides}{r.deliveries ? ` (${r.deliveries} livr.)` : ""}</td>
            <td className="px-3 py-2">{r.qualifyingDays} / {r.activeDays}</td>
            <td className="px-3 py-2">{r.avgRating != null ? `${r.avgRating.toFixed(1)} (${r.ratingCount})` : "-"}</td>
            <td className="px-3 py-2">{r.confirmedComplaints}</td>
            {extra && <td className="px-3 py-2">{extra(r)}</td>}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export function AdminPerformance() {
  const { user } = useAuth();
  const canEdit = user?.permissions.includes("finance.manage");
  const countries = useCountries();
  const [country, setCountry] = useState("CM");
  const [period, setPeriod] = useState<"day" | "week" | "month">("day");
  const [data, setData] = useState<{ from: string; to: string; goal: number; ranking: Row[] } | null>(null);
  const [programs, setPrograms] = useState<Program[] | null>(null);
  const [goalDraft, setGoalDraft] = useState("");
  const [edit, setEdit] = useState<Partial<Program> | null>(null);
  const [selected, setSelected] = useState<Program | null>(null);
  const action = useAction();

  const load = useCallback(() => {
    setData(null);
    api.get<{ from: string; to: string; goal: number; ranking: Row[] }>(`/admin/performance/rankings?country=${country}&period=${period}`).then((r) => { setData(r); setGoalDraft(String(r.goal)); });
    api.get<{ programs: Program[] }>("/admin/performance/programs").then((r) => setPrograms(r.programs));
  }, [country, period]);
  useEffect(load, [load]);

  const saveProgram = () => {
    if (!edit) return;
    const body = {
      name: edit.name ?? "", countryCode: edit.countryCode || null, winners: Number(edit.winners ?? 3), rewardLabel: edit.rewardLabel || null,
      rewardMinor: edit.rewardMinor ? Number(edit.rewardMinor) : null, currencyCode: edit.currencyCode || null, active: edit.active ?? true,
      criteria: Object.fromEntries(Object.entries(edit.criteria ?? {}).filter(([, v]) => v !== undefined && v !== null && String(v) !== "").map(([k, v]) => [k, Number(v)])),
    };
    action.run(() => (edit.id ? api.put(`/admin/performance/programs/${edit.id}`, body) : api.post("/admin/performance/programs", body)), "Programme enregistré.")
      .then((ok) => { if (ok) { setEdit(null); load(); } });
  };

  return (
    <>
      <PageTitle sub="Seules comptent les courses terminées payées en espèces ou dont le client a confirmé le paiement par portefeuille.">Performances et récompenses</PageTitle>
      {action.msg && <div className="mb-4"><Alert kind={action.msg.kind}>{action.msg.text}</Alert></div>}
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <select className="input w-56" value={country} onChange={(e) => setCountry(e.target.value)}>{countries.map((c) => <option key={c.code} value={c.code}>{flag(c.code)} {c.name}</option>)}</select>
        <div className="inline-flex rounded-xl border border-slate-200 bg-white p-1 text-sm">
          {([["day", "Jour"], ["week", "Semaine"], ["month", "Mois"]] as const).map(([k, label]) => (
            <button key={k} className={`rounded-lg px-3 py-1.5 ${period === k ? "bg-brand-700 text-white" : ""}`} onClick={() => setPeriod(k)}>{label}</button>
          ))}
        </div>
        <label className="flex items-center gap-2 text-sm">Objectif passagers / jour
          <input className="input w-20" type="number" min={1} disabled={!canEdit} value={goalDraft} onChange={(e) => setGoalDraft(e.target.value)} />
          {canEdit && <button className="btn-outline" onClick={() => action.run(() => api.put("/admin/performance/settings", { dailyPassengerGoal: Number(goalDraft) }), "Objectif enregistré.").then((ok) => { if (ok) load(); })}>OK</button>}
        </label>
      </div>
      <div className="card mb-6 overflow-x-auto">
        {!data ? <Spinner /> : <><p className="px-3 pt-3 text-xs text-slate-500">Du {data.from} au {data.to}</p><RankingTable rows={data.ranking} goal={data.goal} /></>}
      </div>

      <div className="mb-3 flex items-center justify-between">
        <h2 className="font-display text-lg font-bold">Programmes de récompenses mensuelles</h2>
        {canEdit && <button className="btn-primary" onClick={() => setEdit({ winners: 3, criteria: { minQualifyingDays: 20, maxConfirmedComplaints: 0 }, active: true, countryCode: country })}>Nouveau programme</button>}
      </div>
      {edit && (
        <div className="card mb-4 space-y-3 p-4 text-sm">
          <input className="input" placeholder="Nom du programme" value={edit.name ?? ""} onChange={(e) => setEdit({ ...edit, name: e.target.value })} />
          <div className="grid gap-2 sm:grid-cols-3">
            {CRITERIA.map(([k, label]) => (
              <label key={k}><span className="block text-xs text-slate-500">{label}</span>
                <input className="input" type="number" step="any" value={edit.criteria?.[k] ?? ""} onChange={(e) => setEdit({ ...edit, criteria: { ...edit.criteria, [k]: e.target.value === "" ? undefined : Number(e.target.value) } })} /></label>
            ))}
            <label><span className="block text-xs text-slate-500">Nombre de gagnants</span><input className="input" type="number" min={1} value={edit.winners ?? 3} onChange={(e) => setEdit({ ...edit, winners: Number(e.target.value) })} /></label>
            <label><span className="block text-xs text-slate-500">Récompense (texte)</span><input className="input" value={edit.rewardLabel ?? ""} onChange={(e) => setEdit({ ...edit, rewardLabel: e.target.value })} /></label>
            <label><span className="block text-xs text-slate-500">Montant (unités, facultatif)</span><input className="input" type="number" min={0} value={edit.rewardMinor ?? ""} onChange={(e) => setEdit({ ...edit, rewardMinor: e.target.value ? Number(e.target.value) : null })} /></label>
            <label><span className="block text-xs text-slate-500">Devise du montant</span><input className="input uppercase" maxLength={3} value={edit.currencyCode ?? ""} onChange={(e) => setEdit({ ...edit, currencyCode: e.target.value.toUpperCase() })} /></label>
          </div>
          <label className="flex items-center gap-2"><input type="checkbox" checked={edit.active ?? true} onChange={(e) => setEdit({ ...edit, active: e.target.checked })} />Actif</label>
          <div className="flex gap-2"><button className="btn-primary" disabled={action.busy || !(edit.name ?? "").trim()} onClick={saveProgram}>Enregistrer</button><button className="btn-outline" onClick={() => setEdit(null)}>Annuler</button></div>
        </div>
      )}
      {!programs ? <Spinner /> : programs.length === 0 ? <div className="card p-4 text-sm text-slate-500">Aucun programme. Les montants et conditions sont à définir ici.</div> : (
        <ul className="space-y-3">
          {programs.map((p) => (
            <li key={p.id} className="card p-4 text-sm">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span><b>{p.name}</b>{!p.active && " (inactif)"} · {p.winners} gagnant(s){p.rewardLabel ? ` · ${p.rewardLabel}` : ""}{p.rewardMinor && p.currencyCode ? ` · ${formatMoney(p.rewardMinor, p.currencyCode, "fr")}` : ""}
                  <span className="block text-xs text-slate-500">{CRITERIA.filter(([k]) => p.criteria[k] != null).map(([k, label]) => `${label} ${p.criteria[k]}`).join(" · ") || "Sans condition"}</span></span>
                <span className="flex gap-2">
                  {canEdit && <button className="btn-outline" onClick={() => setEdit(p)}>Modifier</button>}
                  <button className="btn-outline" onClick={() => setSelected(selected?.id === p.id ? null : p)}>Désigner les gagnants</button>
                </span>
              </div>
              {selected?.id === p.id && <Candidates program={p} canEdit={!!canEdit} />}
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

function Candidates({ program, canEdit }: { program: Program; canEdit: boolean }) {
  const lastMonth = new Date(new Date().getFullYear(), new Date().getMonth() - 1, 15).toISOString().slice(0, 7);
  const [month, setMonth] = useState(lastMonth);
  const [data, setData] = useState<{ goal: number; candidates: (Row & { eligible: boolean; failed: string[]; awarded: boolean })[] } | null>(null);
  const [picked, setPicked] = useState<string[]>([]);
  const [pay, setPay] = useState(false);
  const action = useAction();
  const load = useCallback(() => {
    setData(null);
    api.get<NonNullable<typeof data>>(`/admin/performance/programs/${program.id}/candidates?month=${month}`).then((r) => {
      setData(r);
      setPicked(r.candidates.filter((c) => c.eligible && !c.awarded).slice(0, program.winners).map((c) => c.courierId));
    });
  }, [program.id, program.winners, month]);
  useEffect(load, [load]);
  return (
    <div className="mt-3 space-y-3 border-t border-slate-100 pt-3">
      <input className="input w-40" type="month" value={month} onChange={(e) => setMonth(e.target.value)} />
      {!data ? <Spinner /> : (
        <div className="overflow-x-auto">
          <RankingTable rows={data.candidates} goal={data.goal} extra={(r) => r.awarded ? "Attribuée" : r.eligible && canEdit
            ? <input type="checkbox" checked={picked.includes(r.courierId)} onChange={(e) => setPicked(e.target.checked ? [...picked, r.courierId] : picked.filter((x) => x !== r.courierId))} />
            : r.eligible ? "Éligible" : "Non éligible"} />
        </div>
      )}
      {action.msg && <Alert kind={action.msg.kind}>{action.msg.text}</Alert>}
      {canEdit && data && picked.length > 0 && (
        <div className="flex flex-wrap items-center gap-3 text-sm">
          {program.rewardMinor && program.currencyCode && (
            <label className="flex items-center gap-2"><input type="checkbox" checked={pay} onChange={(e) => setPay(e.target.checked)} />
              Verser {formatMoney(program.rewardMinor, program.currencyCode, "fr")} à chacun depuis le portefeuille NOHIVO</label>
          )}
          <button className="btn-primary" disabled={action.busy || picked.length > program.winners}
            onClick={() => { if (window.confirm(`Enregistrer ${picked.length} récompense(s) pour ${month}${pay ? " et verser les montants" : ""} ?`)) action.run(() => api.post(`/admin/performance/programs/${program.id}/awards`, { month, courierIds: picked, pay }), "Récompenses enregistrées.").then((ok) => { if (ok) load(); }); }}>
            Enregistrer les récompenses
          </button>
        </div>
      )}
    </div>
  );
}

/* ---------------- Business model dashboard ---------------- */

interface Overview {
  from: string; to: string;
  subscriptions: { carActive: number; motoActive: number; deliveryActive: number; expired: number; toRenew: number; renewals: number; revenueMinor: number };
  money: { currency: string; payments: number; electronicMinor: number; bonusMinor: number; referralMinor: number; platformMinor: number; proMinor: number }[];
  cash: { currency: string; rides: number; cashMinor: number }[];
  withdrawals: { currency: string; status: string; count: number; amountMinor: number }[];
  pros: { id: string; name: string; memberId: string; plate: string; city: string; active: boolean; available: boolean; subscribedUntil: string | null; rides: number;
    passengers30d: number; ratingAvg: number; ratingCount: number; complaints: number; confirmedComplaints: number; earnedMinor: number }[];
}

export function AdminModelDashboard() {
  const countries = useCountries();
  const [country, setCountry] = useState("CM");
  const [data, setData] = useState<Overview | null>(null);
  useEffect(() => { setData(null); api.get<Overview>(`/admin/performance/overview?country=${country}`).then(setData); }, [country]);
  const currency = countries.find((c) => c.code === country)?.currencyCode ?? "XAF";
  const m = (v: number, cur = currency) => formatMoney(v, cur, "fr");
  const tile = (label: string, value: string | number, to?: string) => (
    <div className="card p-4"><p className="text-xs uppercase text-slate-500">{label}</p><p className="mt-1 font-display text-2xl font-bold">{to ? <Link to={to}>{value}</Link> : value}</p></div>
  );
  return (
    <>
      <PageTitle sub="Abonnements, flux d'argent et professionnels sur les 30 derniers jours.">Tableau de bord du modèle</PageTitle>
      <select className="input mb-4 w-56" value={country} onChange={(e) => setCountry(e.target.value)}>{countries.map((c) => <option key={c.code} value={c.code}>{flag(c.code)} {c.name}</option>)}</select>
      {!data ? <Spinner /> : (
        <div className="space-y-6">
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            {tile("Voitures actives", data.subscriptions.carActive, "/admin/abonnements-partenaires")}
            {tile("Motos actives", data.subscriptions.motoActive, "/admin/abonnements-partenaires")}
            {tile("Livraison actives", data.subscriptions.deliveryActive, "/admin/abonnements-partenaires")}
            {tile("Expirés", data.subscriptions.expired)}
            {tile("À renouveler (3 j)", data.subscriptions.toRenew)}
            {tile("Renouvellements", data.subscriptions.renewals)}
            {tile("Revenus abonnements", m(data.subscriptions.revenueMinor))}
          </div>
          {[...new Set([...data.money.map((x) => x.currency), ...data.cash.map((x) => x.currency)])].map((cur) => {
            const e = data.money.find((x) => x.currency === cur);
            const c = data.cash.find((x) => x.currency === cur);
            const w = (s: string) => data.withdrawals.find((x) => x.currency === cur && x.status === s);
            return (
              <div key={cur} className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                {tile("Paiements électroniques", m(e?.electronicMinor ?? 0, cur), "/admin/repartition")}
                {tile("Paiements en espèces", m(c?.cashMinor ?? 0, cur))}
                {tile("Bonus clients", m(e?.bonusMinor ?? 0, cur))}
                {tile("Commissions de parrainage", m(e?.referralMinor ?? 0, cur))}
                {tile("Revenus NOHIVO", m(e?.platformMinor ?? 0, cur))}
                {tile("Versé aux professionnels", m(e?.proMinor ?? 0, cur))}
                {tile("Retraits en attente", `${w("pending")?.count ?? 0} · ${m(w("pending")?.amountMinor ?? 0, cur)}`, "/admin/portefeuilles")}
                {tile("Retraits envoyés", m(w("paid")?.amountMinor ?? 0, cur), "/admin/portefeuilles")}
              </div>
            );
          })}
          <div className="card overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-ivory text-left text-xs uppercase tracking-wide text-slate-500">
                <tr><th className="px-3 py-2">Professionnel</th><th className="px-3 py-2">Abonnement</th><th className="px-3 py-2">Dispo</th><th className="px-3 py-2">Courses</th>
                  <th className="px-3 py-2">Passagers 30 j</th><th className="px-3 py-2">Note</th><th className="px-3 py-2">Plaintes</th><th className="px-3 py-2">Gains</th></tr>
              </thead>
              <tbody>
                {data.pros.map((p) => (
                  <tr key={p.id} className="border-t border-slate-100">
                    <td className="px-3 py-2">{p.name}<span className="block text-xs text-slate-500">{p.memberId} · {p.plate} · {p.city}</span></td>
                    <td className="px-3 py-2"><span className={`badge ${p.active ? "bg-emerald-50 text-emerald-700" : "bg-red-50 text-red-700"}`}>{p.active ? "VERT" : "ROUGE"}</span>
                      {p.subscribedUntil && <span className="block text-xs text-slate-500">{formatDateTime(p.subscribedUntil, "fr")}</span>}</td>
                    <td className="px-3 py-2">{p.available ? "En ligne" : "Hors ligne"}</td>
                    <td className="px-3 py-2">{p.rides}</td><td className="px-3 py-2">{p.passengers30d}</td>
                    <td className="px-3 py-2">{p.ratingCount ? `${p.ratingAvg.toFixed(1)} (${p.ratingCount})` : "-"}</td>
                    <td className="px-3 py-2">{p.complaints}{p.confirmedComplaints ? ` (${p.confirmedComplaints} fondées)` : ""}</td>
                    <td className="px-3 py-2">{m(p.earnedMinor)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </>
  );
}
