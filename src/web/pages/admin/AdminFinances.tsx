import { useEffect, useState } from "react";
import { PageTitle, Spinner } from "../../components/ui";
import { api, formatMoney } from "../../lib/api";

interface Row {
  id: string; createdAt: string; kind: string; bucket: string | null; amountMinor: number; balanceAfterMinor: number; currency: string;
  note: string | null; platform: boolean; memberId: string | null; name: string; counterpartyMemberId: string | null;
}
interface Stat { currency: string; period: "day" | "week" | "month"; topupsMinor: number; withdrawalsMinor: number; paymentsMinor: number; nohivoMinor: number; refundsMinor: number; movements: number }
interface Data { rows: Row[]; more: boolean; stats: Stat[]; unknownMember?: boolean }

export const FAMILY_LABELS: Record<string, string> = {
  topup: "Recharges", withdrawal: "Retraits", payment: "Paiements", earning: "Gains des pros", refund: "Remboursements",
  commission: "Commissions et parrainage", adjustment: "Corrections",
};
const KIND_LABELS: Record<string, string> = {
  topup: "Recharge", withdrawal: "Retrait", withdrawal_reversal: "Retrait annulé", adjustment: "Correction", subscription: "Abonnement",
  booking_payment: "Paiement WORKERS", booking_earning: "Gain WORKERS", booking_refund: "Remboursement WORKERS",
  ride_payment: "Paiement GO", ride_earning: "Gain chauffeur", ride_refund: "Remboursement GO", delivery_payment: "Paiement FLASH",
  expedition_payment: "Paiement expédition", food_payment: "Paiement restaurant", food_earning: "Gain restaurant", food_refund: "Remboursement restaurant",
  store_payment: "Paiement STORE", store_earning: "Gain fournisseur", store_refund: "Remboursement STORE", store_commission: "Commission STORE",
  place_payment: "Paiement PLACE", place_earning: "Gain propriétaire", place_refund: "Remboursement PLACE", place_commission: "Commission PLACE", place_reversal: "Annulation PLACE",
  ad_payment: "Paiement publicité", ad_refund: "Remboursement publicité", claim_refund: "Remboursement réclamation",
  commission: "Commission", platform_share: "Part NOHIVO", user_referral: "Parrainage", driver_referral: "Parrainage chauffeur",
  ride_bonus: "Prime course", delivery_bonus: "Prime livraison", performance_reward: "Prime performance", reward_reversal: "Prime annulée",
};
const PERIODS: { key: Stat["period"]; label: string }[] = [{ key: "day", label: "Aujourd'hui" }, { key: "week", label: "7 jours" }, { key: "month", label: "30 jours" }];

export function AdminFinances() {
  const [f, setF] = useState({ from: "", to: "", family: "", member: "", currency: "", min: "", max: "" });
  const [applied, setApplied] = useState(f);
  const [page, setPage] = useState(1);
  const [data, setData] = useState<Data | null>(null);
  useEffect(() => {
    setData(null);
    const q = new URLSearchParams({ page: String(page) });
    for (const [k, v] of Object.entries(applied)) if (v.trim()) q.set(k, k === "min" || k === "max" ? String(Math.round(Number(v) * 100)) : v.trim());
    api.get<Data>(`/admin/finances?${q}`).then(setData).catch(() => setData({ rows: [], more: false, stats: [] }));
  }, [applied, page]);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  const currencies = [...new Set(data?.stats.map((s) => s.currency) ?? [])];
  return (
    <>
      <PageTitle>Tableau des finances</PageTitle>
      {data && currencies.map((cur) => (
        <div key={cur} className="mb-5 grid gap-3 sm:grid-cols-3">
          {PERIODS.map((p) => {
            const s = data.stats.find((x) => x.currency === cur && x.period === p.key);
            return (
              <div key={p.key} className="card p-4 text-sm">
                <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">{p.label} · {cur}</p>
                <dl className="space-y-1">
                  <div className="flex justify-between"><dt>Recharges</dt><dd className="font-semibold text-brand-700">{formatMoney(s?.topupsMinor ?? 0, cur, "fr")}</dd></div>
                  <div className="flex justify-between"><dt>Retraits</dt><dd className="font-semibold text-red-700">{formatMoney(s?.withdrawalsMinor ?? 0, cur, "fr")}</dd></div>
                  <div className="flex justify-between"><dt>Paiements</dt><dd className="font-semibold">{formatMoney(s?.paymentsMinor ?? 0, cur, "fr")}</dd></div>
                  <div className="flex justify-between"><dt>Remboursements</dt><dd className="font-semibold">{formatMoney(s?.refundsMinor ?? 0, cur, "fr")}</dd></div>
                  <div className="flex justify-between border-t border-slate-100 pt-1"><dt>Part NOHIVO</dt><dd className="font-bold text-ink">{formatMoney(s?.nohivoMinor ?? 0, cur, "fr")}</dd></div>
                  <div className="flex justify-between text-xs text-slate-500"><dt>Mouvements</dt><dd>{s?.movements ?? 0}</dd></div>
                </dl>
              </div>
            );
          })}
        </div>
      ))}
      <form className="card mb-4 grid gap-2 p-4 sm:grid-cols-4 lg:grid-cols-8" onSubmit={(e) => { e.preventDefault(); setPage(1); setApplied(f); }}>
        <input className="input" type="date" aria-label="Du" value={f.from} onChange={set("from")} />
        <input className="input" type="date" aria-label="Au" value={f.to} onChange={set("to")} />
        <select className="input" aria-label="Type" value={f.family} onChange={set("family")}>
          <option value="">Tous les types</option>
          {Object.entries(FAMILY_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
        <input className="input" placeholder="Identifiant, e-mail ou téléphone" value={f.member} onChange={set("member")} />
        <input className="input" placeholder="Devise (XAF)" maxLength={3} value={f.currency} onChange={set("currency")} />
        <input className="input" type="number" min={0} placeholder="Montant min" value={f.min} onChange={set("min")} />
        <input className="input" type="number" min={0} placeholder="Montant max" value={f.max} onChange={set("max")} />
        <button className="btn-primary">Filtrer</button>
      </form>
      {!data ? <Spinner /> : data.unknownMember ? <p className="text-sm text-slate-500">Aucun compte avec cet identifiant.</p> : (
        <div className="card overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-ivory text-left text-xs uppercase tracking-wide text-slate-500">
              <tr><th className="px-3 py-2">Date</th><th className="px-3 py-2">Compte</th><th className="px-3 py-2">Mouvement</th><th className="px-3 py-2 text-right">Montant</th><th className="px-3 py-2 text-right">Solde après</th><th className="px-3 py-2">Note</th></tr>
            </thead>
            <tbody>
              {data.rows.length === 0 && <tr><td colSpan={6} className="px-3 py-3 text-slate-500">Aucun mouvement.</td></tr>}
              {data.rows.map((r) => (
                <tr key={r.id} className="border-t border-slate-100 align-top">
                  <td className="whitespace-nowrap px-3 py-2">{new Date(r.createdAt).toLocaleString("fr-FR")}</td>
                  <td className="px-3 py-2">{r.platform ? <b>NOHIVO</b> : <>{r.name || "-"}<span className="block font-mono text-xs text-slate-500">{r.memberId}</span></>}</td>
                  <td className="px-3 py-2">{KIND_LABELS[r.kind] ?? r.kind}{r.counterpartyMemberId && <span className="block font-mono text-xs text-slate-500">↔ {r.counterpartyMemberId}</span>}</td>
                  <td className={`whitespace-nowrap px-3 py-2 text-right font-semibold ${r.amountMinor < 0 ? "text-red-700" : "text-brand-700"}`}>{formatMoney(r.amountMinor, r.currency, "fr")}</td>
                  <td className="whitespace-nowrap px-3 py-2 text-right text-slate-500">{formatMoney(r.balanceAfterMinor, r.currency, "fr")}</td>
                  <td className="max-w-xs truncate px-3 py-2 text-xs text-slate-500" title={r.note ?? ""}>{r.note}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <div className="mt-4 flex gap-2">
        <button className="btn-outline" disabled={page <= 1} onClick={() => setPage(page - 1)}>Précédent</button>
        <button className="btn-outline" disabled={!data?.more} onClick={() => setPage(page + 1)}>Suivant</button>
      </div>
    </>
  );
}
