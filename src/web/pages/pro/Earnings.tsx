import { useEffect, useState } from "react";
import { Link } from "react-router";
import { Alert, PageTitle, Spinner } from "../../components/ui";
import { api, formatMoney } from "../../lib/api";
import { useI18n } from "../../lib/i18n";
import { formatDate, L } from "../../lib/jobs";

interface Earnings {
  totals: { currency: string; revenueMinor: number; confirmedJobs: number; upcomingJobs: number }[];
  commissions: { id: string; amountMinor: number; currency: string; status: string; paidAt: string | null; createdAt: string; requestId: string; title: string }[];
}

export function EarningsPage() {
  const { lang, errorText } = useI18n();
  const l = L(lang);
  const [data, setData] = useState<Earnings | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    api.get<Earnings>("/pro/earnings").then(setData).catch((e) => setError(errorText(e.code)));
  }, [errorText]);

  if (error) return <div className="mx-auto max-w-3xl px-4 py-16"><Alert>{error}</Alert></div>;
  if (!data) return <Spinner />;

  const due = new Map<string, number>();
  for (const c of data.commissions) if (c.status === "due") due.set(c.currency, (due.get(c.currency) ?? 0) + c.amountMinor);

  return (
    <div className="mx-auto max-w-4xl px-4 py-10">
      <PageTitle sub={l("Chiffre d'affaires des interventions confirmées par vos clients et commissions NOHIVO.", "Revenue from jobs confirmed by your clients and NOHIVO commissions.")}>
        {l("Revenus et commissions", "Earnings and commissions")}
      </PageTitle>
      <div className="grid gap-4 sm:grid-cols-3">
        {(data.totals.length ? data.totals : [{ currency: "XAF", revenueMinor: 0, confirmedJobs: 0, upcomingJobs: 0 }]).map((t) => (
          <div key={t.currency} className="card p-5 sm:col-span-2">
            <p className="text-sm text-slate-500">{l("Chiffre d'affaires confirmé", "Confirmed revenue")}</p>
            <p className="mt-1 text-2xl font-bold text-brand-700">{formatMoney(t.revenueMinor, t.currency, lang)}</p>
            <p className="mt-2 text-sm text-slate-600">{l(`${t.confirmedJobs} intervention(s) confirmée(s), ${t.upcomingJobs} à venir`, `${t.confirmedJobs} confirmed job(s), ${t.upcomingJobs} upcoming`)}</p>
          </div>
        ))}
        <div className="card border-gold-300 p-5">
          <p className="text-sm text-slate-500">{l("Commissions à régler", "Commissions due")}</p>
          {due.size === 0 ? <p className="mt-1 text-2xl font-bold text-brand-700">0</p> : [...due].map(([cur, v]) => (
            <p key={cur} className="mt-1 text-2xl font-bold text-gold-700">{formatMoney(v, cur, lang)}</p>
          ))}
          <p className="mt-2 text-xs text-slate-500">{l("Réglez-les auprès de NOHIVO (Mobile Money ou espèces). L'équipe les marque ensuite comme payées.", "Pay them to NOHIVO (Mobile Money or cash). The team then marks them as paid.")}</p>
        </div>
      </div>

      <h2 className="mb-3 mt-8 font-display text-xl font-medium text-ink">{l("Détail des commissions", "Commission details")}</h2>
      {data.commissions.length === 0 ? (
        <p className="card p-6 text-sm text-slate-600">{l("Aucune commission pour le moment : elles sont calculées quand un client confirme une intervention.", "No commissions yet: they are calculated when a client confirms a job.")}</p>
      ) : (
        <div className="card overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-ivory text-left text-xs uppercase tracking-wide text-slate-500">
              <tr><th className="p-3">{l("Intervention", "Job")}</th><th className="p-3">{l("Date", "Date")}</th><th className="p-3">{l("Montant", "Amount")}</th><th className="p-3">{l("Statut", "Status")}</th></tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {data.commissions.map((c) => (
                <tr key={c.id}>
                  <td className="p-3"><Link className="text-brand-700 underline" to={`/demandes/${c.requestId}`}>{c.title}</Link></td>
                  <td className="p-3">{formatDate(c.createdAt, lang)}</td>
                  <td className="p-3 font-semibold">{formatMoney(c.amountMinor, c.currency, lang)}</td>
                  <td className="p-3">
                    <span className={`badge ${c.status === "paid" ? "bg-brand-50 text-brand-700" : c.status === "waived" ? "bg-slate-100 text-slate-600" : "bg-amber-50 text-amber-800"}`}>
                      {c.status === "paid" ? l("Réglée", "Paid") : c.status === "waived" ? l("Offerte", "Waived") : l("À régler", "Due")}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
