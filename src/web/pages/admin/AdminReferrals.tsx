import { isSuperAdmin } from "../../lib/perms";
import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router";
import { Download } from "lucide-react";
import { Alert, Field, PageTitle, Spinner } from "../../components/ui";
import { api, formatMoney, qs, toMinor } from "../../lib/api";
import { useAuth } from "../../lib/auth";
import { formatDateTime, useAction } from "../../lib/jobs";
import { categoryLabel, moneyStatus } from "../Wallet";

type Tab = "overview" | "referrals" | "rewards" | "ledger" | "alerts" | "settings";

const KIND_LABEL: Record<string, string> = {
  ride_bonus: "Bonus course (5 %)",
  delivery_bonus: "Bonus livraison (5 %)",
  driver_referral: "Parrainage chauffeur (5 %)",
  user_referral: "Parrainage utilisateur (3 %)",
};
const FLAG_LABEL: Record<string, string> = {
  same_ip: "Même adresse réseau que le parrain",
  referral_same_ip: "Lien signalé : même adresse réseau",
  too_fast: "Course terminée trop vite",
  repeat_pair: "Même client et même chauffeur à répétition",
  referrer_is_partner: "Le parrain a lui-même fait la course",
};
const flagText = (f: string) => FLAG_LABEL[f] ?? f;

/** Ledger kinds, in the words of the history categories. */
const LEDGER_KINDS: [string, string][] = [
  ["topup", "topup"], ["ride_bonus", "ride_bonus"], ["delivery_bonus", "delivery_bonus"], ["ride_payment", "ride_payment"],
  ["delivery_payment", "delivery_payment"], ["expedition_payment", "expedition_payment"], ["driver_referral", "driver_referral"],
  ["user_referral", "user_referral"], ["withdrawal", "withdrawal_request"], ["withdrawal_reversal", "refund"], ["ride_refund", "refund"],
  ["booking_refund", "refund"], ["adjustment", "adjustment"], ["reward_reversal", "adjustment"], ["ride_earning", "earning"],
  ["booking_earning", "earning"], ["booking_payment", "job_payment"], ["subscription", "subscription"], ["commission", "nohivo_commission"],
];
const kindLabel = (k: string) => {
  const found = LEDGER_KINDS.find(([kind]) => kind === k);
  if (k === "withdrawal_reversal") return "Retrait annulé, recrédité";
  if (k === "reward_reversal") return "Bonus ou commission repris";
  return found ? categoryLabel(found[1], "fr") : k;
};

export function AdminReferrals() {
  const { user } = useAuth();
  // The overview and the financial journal show the company account: the super administrator alone (2026-12-22).
  const own = isSuperAdmin(user);
  const [tab, setTab] = useState<Tab>(own ? "overview" : "referrals");
  const canManage = !!user?.permissions.includes("finance.manage");
  return (
    <>
      <PageTitle sub="Codes de parrainage, parrains et filleuls directs, bonus et commissions, journal financier, fraude et rapports.">Parrainage et contrôle financier</PageTitle>
      <div className="mb-4 flex flex-wrap gap-2">
        {([["overview", "Vue d'ensemble"], ["referrals", "Parrains et filleuls"], ["rewards", "Bonus et commissions"], ["ledger", "Journal financier"], ["alerts", "Alertes fraude"], ["settings", "Frais de retrait"]] as const).filter(([k]) => own || (k !== "overview" && k !== "ledger")).map(([k, label]) => (
          <button key={k} className={`badge px-3 py-1.5 ${tab === k ? "bg-brand-700 text-white" : "bg-white ring-1 ring-slate-200"}`} onClick={() => setTab(k)}>{label}</button>
        ))}
      </div>
      {tab === "overview" && own && <Overview go={setTab} />}
      {tab === "referrals" && <Referrals canManage={canManage} />}
      {tab === "rewards" && <Rewards canManage={canManage} />}
      {tab === "ledger" && own && <Ledger canManage={canManage} />}
      {tab === "alerts" && <Alerts />}
      {tab === "settings" && <Fees canManage={canManage} />}
    </>
  );
}

interface OverviewData {
  rates: Record<string, number>;
  rewards: { currency: string; kind: string; status: string; count: number; amountMinor: number }[];
  referrals: { program: string; total: number; blocked: number; flagged: number; sponsors: number }[];
  alerts: { rewardsToReview: number; flaggedReferrals: number; pendingWithdrawals: number };
}

function Overview({ go }: { go: (t: Tab) => void }) {
  const [d, setD] = useState<OverviewData | null>(null);
  useEffect(() => { api.get<OverviewData>("/admin/finance/overview").then(setD); }, []);
  if (!d) return <Spinner />;
  const currencies = [...new Set(d.rewards.map((r) => r.currency))];
  const sum = (cur: string, kinds: string[], statuses: string[]) =>
    d.rewards.filter((r) => r.currency === cur && kinds.includes(r.kind) && statuses.includes(r.status)).reduce((s, r) => s + r.amountMinor, 0);
  const prog = (p: string) => d.referrals.find((r) => r.program === p);
  return (
    <div className="space-y-6">
      <div className="grid gap-4 sm:grid-cols-3">
        <button className="card p-4 text-left hover:ring-2 hover:ring-brand-200" onClick={() => go("rewards")}>
          <p className="text-xs text-slate-500">Primes à vérifier</p>
          <p className="mt-1 text-2xl font-bold text-gold-700">{d.alerts.rewardsToReview}</p>
        </button>
        <button className="card p-4 text-left hover:ring-2 hover:ring-brand-200" onClick={() => go("alerts")}>
          <p className="text-xs text-slate-500">Liens de parrainage signalés</p>
          <p className="mt-1 text-2xl font-bold text-gold-700">{d.alerts.flaggedReferrals}</p>
        </button>
        <Link className="card p-4 hover:ring-2 hover:ring-brand-200" to="/admin/portefeuilles">
          <p className="text-xs text-slate-500">Retraits à traiter</p>
          <p className="mt-1 text-2xl font-bold text-gold-700">{d.alerts.pendingWithdrawals}</p>
        </Link>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        {(["driver", "user"] as const).map((p) => (
          <div key={p} className="card p-4">
            <p className="font-semibold text-ink">{p === "driver" ? `Parrainage chauffeurs · ${d.rates.driver_referral / 100} %` : `Parrainage utilisateurs · ${d.rates.user_referral / 100} %`}</p>
            <p className="mt-1 text-sm text-slate-600">{prog(p)?.total ?? 0} filleul(s) · {prog(p)?.sponsors ?? 0} parrain(s) · {prog(p)?.flagged ?? 0} signalé(s) · {prog(p)?.blocked ?? 0} bloqué(s)</p>
          </div>
        ))}
      </div>
      {currencies.length === 0 ? <p className="card p-6 text-sm text-slate-500">Aucun bonus ni commission pour le moment.</p> : (
        <div className="card overflow-x-auto p-4">
          <table className="w-full min-w-[640px] text-left text-sm">
            <thead className="text-xs uppercase text-slate-500">
              <tr><th className="py-2">Devise</th><th>Bonus crédités</th><th>Commissions chauffeurs</th><th>Commissions utilisateurs</th><th>En attente ou en revue</th><th>Annulés ou repris</th></tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {currencies.map((c) => (
                <tr key={c}>
                  <td className="py-2 font-semibold">{c}</td>
                  <td>{formatMoney(sum(c, ["ride_bonus", "delivery_bonus"], ["available"]), c, "fr")}</td>
                  <td>{formatMoney(sum(c, ["driver_referral"], ["available"]), c, "fr")}</td>
                  <td>{formatMoney(sum(c, ["user_referral"], ["available"]), c, "fr")}</td>
                  <td>{formatMoney(sum(c, Object.keys(KIND_LABEL), ["pending", "review"]), c, "fr")}</td>
                  <td>{formatMoney(sum(c, Object.keys(KIND_LABEL), ["cancelled", "reversed"]), c, "fr")}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="text-xs text-slate-500">Règles automatiques : parrainage direct d'un chauffeur 5 %, parrainage d'un utilisateur 3 %, bonus course 5 %, bonus livraison 5 %, expédition 0 %, recharge 0 %. Un seul niveau de parrainage.</p>
    </div>
  );
}

interface ReferralRow {
  id: string; program: string; code: string; status: string; flags: string[]; blockedReason: string | null; createdAt: string; signupIp: string | null;
  referrerId: string; referrerName: string; referrerCode: string; referrerStatus: string;
  refereeId: string; refereeName: string; refereeCode: string; refereeStatus: string; refereeVerification: string | null;
  paidMinor: number; pendingMinor: number; currency: string | null;
}

function Referrals({ canManage }: { canManage: boolean }) {
  const [program, setProgram] = useState("");
  const [q, setQ] = useState("");
  const [flagged, setFlagged] = useState(false);
  const [rows, setRows] = useState<ReferralRow[] | null>(null);
  const action = useAction();
  const load = useCallback(() => {
    api.get<{ referrals: ReferralRow[] }>(`/admin/finance/referrals${qs({ program, q, flagged: flagged ? "1" : "" })}`).then((d) => setRows(d.referrals));
  }, [program, q, flagged]);
  useEffect(load, [load]);
  const toggle = (r: ReferralRow) => {
    const reason = window.prompt(r.status === "blocked" ? "Motif du rétablissement" : "Motif du blocage (les primes en attente seront annulées)");
    if (!reason) return;
    action.run(() => api.post(`/admin/finance/referrals/${r.id}`, { action: r.status === "blocked" ? "unblock" : "block", reason }), "Enregistré.").then(load);
  };
  return (
    <>
      <form className="card mb-3 grid gap-3 p-4 sm:grid-cols-[1fr_auto_auto]" onSubmit={(e) => { e.preventDefault(); load(); }}>
        <input className="input" placeholder="Code, nom ou e-mail du parrain ou du filleul" value={q} onChange={(e) => setQ(e.target.value)} />
        <select className="input" value={program} onChange={(e) => setProgram(e.target.value)}>
          <option value="">Tous les programmes</option><option value="driver">Chauffeurs (5 %)</option><option value="user">Utilisateurs (3 %)</option>
        </select>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={flagged} onChange={(e) => setFlagged(e.target.checked)} /> Signalés seulement</label>
      </form>
      {action.msg && <div className="mb-3"><Alert kind={action.msg.kind}>{action.msg.text}</Alert></div>}
      {!rows ? <Spinner /> : rows.length === 0 ? <p className="card p-6 text-sm text-slate-500">Aucun lien de parrainage.</p> : (
        <div className="card overflow-x-auto">
          <table className="w-full min-w-[860px] text-left text-sm">
            <thead className="bg-slate-50 text-xs uppercase text-slate-500">
              <tr><th className="p-3">Parrain</th><th>Filleul direct</th><th>Programme</th><th>Date</th><th>Commissions</th><th>Contrôle</th><th /></tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {rows.map((r) => (
                <tr key={r.id} className={r.status === "blocked" ? "bg-red-50/40" : ""}>
                  <td className="p-3"><b>{r.referrerName}</b><span className="block font-mono text-xs text-slate-500">{r.referrerCode}{r.referrerStatus !== "active" ? " · suspendu" : ""}</span></td>
                  <td><b>{r.refereeName}</b><span className="block font-mono text-xs text-slate-500">{r.refereeCode}{r.refereeVerification ? ` · ${r.refereeVerification === "approved" ? "vérifié" : "non vérifié"}` : ""}{r.refereeStatus !== "active" ? " · suspendu" : ""}</span></td>
                  <td>{r.program === "driver" ? "Chauffeur" : "Utilisateur"}</td>
                  <td className="text-xs">{formatDateTime(r.createdAt, "fr")}</td>
                  <td>{r.currency ? formatMoney(r.paidMinor, r.currency, "fr") : "-"}{r.pendingMinor > 0 && r.currency && <span className="block text-xs text-amber-700">+ {formatMoney(r.pendingMinor, r.currency, "fr")} en attente</span>}</td>
                  <td className="text-xs">
                    {r.flags.map((f) => <span key={f} className="badge mb-1 mr-1 bg-amber-50 text-amber-800">{flagText(f)}</span>)}
                    {r.status === "blocked" && <span className="badge bg-red-50 text-red-700">Bloqué : {r.blockedReason}</span>}
                    {r.signupIp && <span className="block text-slate-400">IP {r.signupIp}</span>}
                  </td>
                  <td className="pr-3 text-right">{canManage && <button className="text-xs text-brand-700 underline" disabled={action.busy} onClick={() => toggle(r)}>{r.status === "blocked" ? "Rétablir" : "Bloquer"}</button>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}

interface RewardRow {
  id: string; kind: string; status: string; flags: string[]; amountMinor: number; baseMinor: number; rateBp: number; currency: string;
  sourceType: string; sourceId: string; availableAt: string; creditedAt: string | null; cancelReason: string | null; createdAt: string;
  beneficiaryId: string; beneficiaryName: string; beneficiaryStatus: string; sourceUserName: string;
}

function Rewards({ canManage }: { canManage: boolean }) {
  const [status, setStatus] = useState("review");
  const [kind, setKind] = useState("");
  const [rows, setRows] = useState<RewardRow[] | null>(null);
  const action = useAction();
  const load = useCallback(() => { api.get<{ rewards: RewardRow[] }>(`/admin/finance/rewards${qs({ status, kind })}`).then((d) => setRows(d.rewards)); }, [status, kind]);
  useEffect(load, [load]);
  const decide = (r: RewardRow, act: "approve" | "cancel") => {
    const reason = window.prompt(act === "approve" ? "Ce qui a été vérifié" : "Motif de l'annulation");
    if (!reason) return;
    action.run(() => api.post(`/admin/finance/rewards/${r.id}`, { action: act, reason }), act === "approve" ? "Prime validée." : "Prime annulée.").then(load);
  };
  const statusLabel: Record<string, string> = { review: "À vérifier", pending: "En attente (48 h)", available: "Créditées", cancelled: "Annulées", reversed: "Reprises" };
  return (
    <>
      <div className="mb-3 flex flex-wrap items-center gap-2 text-sm">
        {Object.entries(statusLabel).map(([k, label]) => (
          <button key={k} className={`rounded-full px-3 py-1 ${status === k ? "bg-gold-100 font-semibold text-brand-900" : "text-slate-600 hover:bg-slate-100"}`} onClick={() => setStatus(k)}>{label}</button>
        ))}
        <select className="input ml-auto w-auto py-1.5" value={kind} onChange={(e) => setKind(e.target.value)}>
          <option value="">Tous les types</option>
          {Object.entries(KIND_LABEL).map(([k, label]) => <option key={k} value={k}>{label}</option>)}
        </select>
      </div>
      {action.msg && <div className="mb-3"><Alert kind={action.msg.kind}>{action.msg.text}</Alert></div>}
      {!rows ? <Spinner /> : rows.length === 0 ? <p className="card p-6 text-sm text-slate-500">Rien dans cette liste.</p> : (
        <ul className="space-y-3">
          {rows.map((r) => (
            <li key={r.id} className="card flex flex-wrap items-start justify-between gap-3 p-4 text-sm">
              <div>
                <p className="font-semibold text-ink">{KIND_LABEL[r.kind]} · {formatMoney(r.amountMinor, r.currency, "fr")}</p>
                <p className="text-slate-600">Pour <b>{r.beneficiaryName}</b>{r.beneficiaryStatus !== "active" ? " (suspendu)" : ""} · payé par {r.sourceUserName} · {r.rateBp / 100} % de {formatMoney(r.baseMinor, r.currency, "fr")}</p>
                <p className="text-xs text-slate-500">{r.sourceType === "ride" ? "Course ou livraison" : r.sourceType === "subscription" ? "Abonnement" : r.sourceType} {r.sourceId.slice(0, 8)} · {formatDateTime(r.createdAt, "fr")}{r.creditedAt ? ` · crédité le ${formatDateTime(r.creditedAt, "fr")}` : r.status === "pending" ? ` · crédit prévu le ${formatDateTime(r.availableAt, "fr")}` : ""}{r.cancelReason ? ` · ${r.cancelReason}` : ""}</p>
                <div className="mt-1">{r.flags.map((f) => <span key={f} className="badge mr-1 bg-amber-50 text-amber-800">{flagText(f)}</span>)}</div>
              </div>
              {canManage && (r.status === "review" || r.status === "pending") && (
                <div className="flex gap-2">
                  {r.status === "review" && <button className="btn-primary py-1.5" disabled={action.busy} onClick={() => decide(r, "approve")}>Valider</button>}
                  <button className="btn-outline py-1.5" disabled={action.busy} onClick={() => decide(r, "cancel")}>Annuler</button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

interface LedgerRow {
  id: string; createdAt: string; kind: string; bucket: string; amountMinor: number; currency: string; balanceBeforeMinor: number | null; balanceAfterMinor: number;
  userId: string; userName: string; email: string | null; phone: string | null; counterparty: string | null; originType: string | null; originId: string | null;
  status: string; actor: string | null; note: string | null;
}

function Ledger({ canManage }: { canManage: boolean }) {
  const [f, setF] = useState({ from: "", to: "", kind: "", q: "" });
  const [rows, setRows] = useState<LedgerRow[] | null>(null);
  const [adjustFor, setAdjustFor] = useState<LedgerRow | null>(null);
  const load = useCallback(() => { api.get<{ entries: LedgerRow[] }>(`/admin/finance/ledger${qs(f)}`).then((d) => setRows(d.entries)); }, [f]);
  useEffect(load, [load]);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  return (
    <>
      <div className="card mb-3 grid gap-3 p-4 sm:grid-cols-2 lg:grid-cols-5">
        <Field label="Du"><input className="input" type="date" value={f.from} onChange={set("from")} /></Field>
        <Field label="Au"><input className="input" type="date" value={f.to} onChange={set("to")} /></Field>
        <Field label="Type">
          <select className="input" value={f.kind} onChange={set("kind")}>
            <option value="">Tous</option>
            {LEDGER_KINDS.map(([k]) => <option key={k} value={k}>{kindLabel(k)}</option>)}
          </select>
        </Field>
        <Field label="Compte ou transaction"><input className="input" value={f.q} onChange={set("q")} placeholder="Nom, e-mail, identifiant" /></Field>
        <div className="flex items-end">
          <a className="btn-outline w-full" href={`/api/v1/admin/finance/ledger.csv${qs(f)}`}><Download className="mr-1 h-4 w-4" aria-hidden="true" />Exporter (CSV)</a>
        </div>
      </div>
      <p className="mb-3 text-xs text-slate-500">Les lignes du journal ne peuvent être ni modifiées ni supprimées. Une correction se fait par un ajustement, qui ajoute une ligne et reste tracé dans le journal d'audit.</p>
      {adjustFor && <Adjustment row={adjustFor} onDone={() => { setAdjustFor(null); load(); }} />}
      {!rows ? <Spinner /> : rows.length === 0 ? <p className="card p-6 text-sm text-slate-500">Aucune opération.</p> : (
        <div className="card overflow-x-auto">
          <table className="w-full min-w-[980px] text-left text-xs">
            <thead className="bg-slate-50 uppercase text-slate-500">
              <tr><th className="p-2">Transaction</th><th>Date</th><th>Compte</th><th>Type</th><th className="text-right">Montant</th><th className="text-right">Avant</th><th className="text-right">Après</th><th>Contrepartie</th><th>Statut</th><th /></tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {rows.map((r) => (
                <tr key={r.id}>
                  <td className="p-2 font-mono" title={r.id}>{r.id.slice(0, 8)}</td>
                  <td>{formatDateTime(r.createdAt, "fr")}</td>
                  <td><b>{r.userName}</b><span className="block text-slate-500">{r.phone ?? r.email}</span></td>
                  <td>{kindLabel(r.kind)}<span className="block text-slate-500">{r.bucket === "main" ? "Solde" : r.bucket === "bonus" ? "Bonus" : "Commissions"}{r.note ? ` · ${r.note}` : ""}</span></td>
                  <td className={`text-right font-semibold ${r.amountMinor > 0 ? "text-brand-700" : ""}`}>{formatMoney(r.amountMinor, r.currency, "fr")}</td>
                  <td className="text-right">{r.balanceBeforeMinor == null ? "" : formatMoney(r.balanceBeforeMinor, r.currency, "fr")}</td>
                  <td className="text-right">{formatMoney(r.balanceAfterMinor, r.currency, "fr")}</td>
                  <td>{r.counterparty ?? (r.actor ? `par ${r.actor}` : "NOHIVO")}</td>
                  <td>{moneyStatus(r.status, "fr")}</td>
                  <td className="pr-2">{canManage && <button className="text-brand-700 underline" onClick={() => setAdjustFor(r)}>Ajuster</button>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}

function Adjustment({ row, onDone }: { row: LedgerRow; onDone: () => void }) {
  const action = useAction();
  const [bucket, setBucket] = useState(row.bucket);
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");
  return (
    <form className="card mb-3 grid gap-3 border-gold-300 p-4 sm:grid-cols-4" onSubmit={(e) => {
      e.preventDefault();
      action.run(() => api.post("/admin/finance/adjustments", { userId: row.userId, currency: row.currency, bucket, amountMinor: toMinor(Number(amount), row.currency), note }), "Ajustement enregistré.")
        .then((ok) => ok && onDone());
    }}>
      <p className="text-sm font-semibold sm:col-span-4">Ajustement pour {row.userName} ({row.currency})</p>
      <Field label="Compartiment">
        <select className="input" value={bucket} onChange={(e) => setBucket(e.target.value)}>
          <option value="main">Solde</option><option value="bonus">Bonus</option><option value="commission">Commissions</option>
        </select>
      </Field>
      <Field label="Montant (négatif pour retirer)"><input className="input" type="number" step="any" required value={amount} onChange={(e) => setAmount(e.target.value)} /></Field>
      <Field label="Motif"><input className="input" required minLength={3} value={note} onChange={(e) => setNote(e.target.value)} /></Field>
      <div className="flex items-end gap-2"><button className="btn-primary" disabled={action.busy}>Enregistrer</button><button type="button" className="btn-outline" onClick={onDone}>Fermer</button></div>
      {action.msg && <div className="sm:col-span-4"><Alert kind={action.msg.kind}>{action.msg.text}</Alert></div>}
    </form>
  );
}

interface AlertsData {
  bursts: { userId: string; name: string; status: string; program: string; day: string; count: number }[];
  sharedIp: { userId: string; name: string; status: string; ip: string; count: number }[];
  selfRides: { userId: string; name: string; status: string; count: number }[];
}

function Alerts() {
  const [d, setD] = useState<AlertsData | null>(null);
  const action = useAction();
  const load = useCallback(() => { api.get<AlertsData>("/admin/finance/alerts").then(setD); }, []);
  useEffect(load, [load]);
  const suspend = (userId: string, name: string) => {
    const reason = window.prompt(`Motif de la suspension de ${name}`);
    if (!reason) return;
    action.run(() => api.post(`/admin/users/${userId}/status`, { status: "suspended", reason }), "Compte suspendu.").then(load);
  };
  if (!d) return <Spinner />;
  const block = (title: string, hint: string, rows: { userId: string; name: string; status: string }[], detail: (r: never) => string) => (
    <section className="card p-4">
      <h3 className="font-semibold text-ink">{title}</h3>
      <p className="mb-2 text-xs text-slate-500">{hint}</p>
      {rows.length === 0 ? <p className="text-sm text-slate-500">Rien à signaler.</p> : (
        <ul className="divide-y divide-slate-100 text-sm">
          {rows.map((r, i) => (
            <li key={r.userId + i} className="flex flex-wrap items-center justify-between gap-2 py-2">
              <span><b>{r.name}</b> · {detail(r as never)}</span>
              {r.status === "active" ? <button className="text-xs text-red-700 underline" disabled={action.busy} onClick={() => suspend(r.userId, r.name)}>Suspendre le compte</button> : <span className="badge bg-red-50 text-red-700">Suspendu</span>}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
  return (
    <div className="space-y-4">
      {action.msg && <Alert kind={action.msg.kind}>{action.msg.text}</Alert>}
      {block("Inscriptions en rafale", "Au moins 5 filleuls inscrits le même jour par un même parrain.", d.bursts,
        (r: AlertsData["bursts"][number]) => `${r.count} filleuls le ${new Date(r.day).toLocaleDateString("fr-FR")} (${r.program === "driver" ? "chauffeurs" : "utilisateurs"})`)}
      {block("Filleuls depuis une même adresse réseau", "Au moins 3 filleuls d'un parrain inscrits depuis la même adresse : comptes possiblement créés par une seule personne.", d.sharedIp,
        (r: AlertsData["sharedIp"][number]) => `${r.count} filleuls depuis ${r.ip}`)}
      {block("Parrain qui fait les courses de ses filleuls", "Commissions de parrainage sur des courses réalisées par le parrain lui-même.", d.selfRides,
        (r: AlertsData["selfRides"][number]) => `${r.count} prime(s) concernée(s)`)}
      <p className="text-xs text-slate-500">Les primes signalées restent « À vérifier » dans l'onglet Bonus et commissions jusqu'à votre décision. La suspension d'un compte bloque aussi le versement de ses primes.</p>
    </div>
  );
}

interface FeeRow { code: string; nameFr: string; currency: string; launched: boolean; feeBp: number; feeFixedMinor: number }

function Fees({ canManage }: { canManage: boolean }) {
  const [rows, setRows] = useState<FeeRow[] | null>(null);
  const load = useCallback(() => { api.get<{ countries: FeeRow[] }>("/admin/finance/withdrawal-fees").then((d) => setRows(d.countries)); }, []);
  useEffect(load, [load]);
  if (!rows) return <Spinner />;
  return (
    <div className="card overflow-x-auto">
      <p className="p-4 text-sm text-slate-600">Frais retenus sur chaque retrait, par pays : un pourcentage et un montant fixe. Le montant net est affiché à l'utilisateur avant sa demande.</p>
      <table className="w-full min-w-[560px] text-left text-sm">
        <thead className="bg-slate-50 text-xs uppercase text-slate-500"><tr><th className="p-3">Pays</th><th>Devise</th><th>Pourcentage</th><th>Montant fixe</th><th /></tr></thead>
        <tbody className="divide-y divide-slate-100">{rows.map((r) => <FeeLine key={r.code} row={r} canManage={canManage} onSaved={load} />)}</tbody>
      </table>
    </div>
  );
}

function FeeLine({ row, canManage, onSaved }: { row: FeeRow; canManage: boolean; onSaved: () => void }) {
  const units = ["XAF", "XOF", "GNF", "RWF"].includes(row.currency) ? 1 : 100;
  const [pct, setPct] = useState(String(row.feeBp / 100));
  const [fixed, setFixed] = useState(String(row.feeFixedMinor / units));
  const action = useAction();
  return (
    <tr>
      <td className="p-3">{row.nameFr}{row.launched && <span className="badge ml-2 bg-brand-50 text-brand-700">Lancé</span>}</td>
      <td>{row.currency}</td>
      <td><input className="input w-24 py-1" type="number" min={0} max={20} step="0.1" value={pct} disabled={!canManage} onChange={(e) => setPct(e.target.value)} /> %</td>
      <td><input className="input w-28 py-1" type="number" min={0} step="any" value={fixed} disabled={!canManage} onChange={(e) => setFixed(e.target.value)} /></td>
      <td className="pr-3 text-right">
        {canManage && <button className="btn-outline py-1" disabled={action.busy}
          onClick={() => action.run(() => api.put(`/admin/finance/withdrawal-fees/${row.code}`, { feeBp: Math.round(Number(pct) * 100), feeFixedMinor: Math.round(Number(fixed) * units) }), "Enregistré").then((ok) => ok && onSaved())}>
          {action.msg?.kind === "success" ? "Enregistré" : "Enregistrer"}</button>}
        {action.msg?.kind === "error" && <span className="block text-xs text-red-700">{action.msg.text}</span>}
      </td>
    </tr>
  );
}
