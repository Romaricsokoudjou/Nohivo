import { useEffect, useState } from "react";
import { Link } from "react-router";
import { Alert, PageTitle, Spinner } from "../../components/ui";
import { api, formatMoney } from "../../lib/api";
import { useI18n } from "../../lib/i18n";
import { formatDate, L, statusLabel } from "../../lib/jobs";

interface Period { revenueMinor: number; commissionMinor: number; jobs: number }
interface Point { period: string; revenueMinor: number; jobs: number }
interface Earnings {
  currency: string;
  walletBalanceMinor: number;
  summary: {
    today: Period; week: Period; month: Period; total: Period;
    walletMinor: number; cashMinor: number; awaitingConfirmationMinor: number; awaitingConfirmationJobs: number; heldMinor: number; disputedMinor: number;
  };
  daily: Point[];
  monthly: Point[];
  recent: { id: string; requestId: string; title: string; status: string; paymentState: string; date: string; priceMinor: number | null; currency: string; commissionMinor: number }[];
  commissions: { id: string; amountMinor: number; currency: string; status: string; paidAt: string | null; createdAt: string; requestId: string; title: string }[];
}

/** NOHIVO PRO earnings: day, week, month and total, where the money is, a revenue chart and the latest jobs. */
export function EarningsPage() {
  const { lang, errorText } = useI18n();
  const l = L(lang);
  const [data, setData] = useState<Earnings | null>(null);
  const [error, setError] = useState("");
  const [range, setRange] = useState<"daily" | "monthly">("daily");
  useEffect(() => {
    api.get<Earnings>("/pro/earnings").then(setData).catch((e) => setError(errorText(e.code)));
  }, [errorText]);

  if (error) return <div className="mx-auto max-w-3xl px-4 py-16"><Alert>{error}</Alert></div>;
  if (!data) return <Spinner />;

  const cur = data.currency;
  const money = (v: number | null) => formatMoney(v ?? 0, cur, lang);
  const s = data.summary;
  const periods = [
    [l("Aujourd'hui", "Today"), s.today],
    [l("Cette semaine", "This week"), s.week],
    [l("Ce mois-ci", "This month"), s.month],
    [l("Total", "Total"), s.total],
  ] as const;
  const due = data.commissions.filter((c) => c.status === "due").reduce((n, c) => n + c.amountMinor, 0);

  return (
    <div className="mx-auto max-w-5xl px-4 py-10">
      <PageTitle sub={l("Interventions confirmées par vos clients. Le net est le montant après la commission NOHIVO.", "Jobs confirmed by your clients. Net is the amount after the NOHIVO commission.")}>
        {l("Revenus", "Earnings")}
      </PageTitle>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {periods.map(([label, p]) => (
          <div key={label} className="card p-4">
            <p className="text-sm text-slate-500">{label}</p>
            <p className="mt-1 text-2xl font-bold text-brand-700">{money(p.revenueMinor)}</p>
            <p className="mt-1 text-sm text-slate-600">{l("Net : ", "Net: ")}<span className="font-semibold">{money(p.revenueMinor - p.commissionMinor)}</span></p>
            <p className="text-xs text-slate-500">{l(`${p.jobs} intervention(s)`, `${p.jobs} job(s)`)}</p>
          </div>
        ))}
      </div>

      <div className="mt-6 grid items-start gap-6 lg:grid-cols-[1fr_320px]">
        <section className="card p-5">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-display text-lg font-bold text-ink">{l("Chiffre d'affaires", "Revenue")}</h2>
            <div className="inline-flex rounded-xl border border-slate-200 p-1 text-sm">
              {([["daily", l("30 jours", "30 days")], ["monthly", l("12 mois", "12 months")]] as const).map(([k, label]) => (
                <button key={k} type="button" onClick={() => setRange(k)} className={`rounded-lg px-3 py-1 ${range === k ? "bg-brand-700 text-white" : ""}`}>{label}</button>
              ))}
            </div>
          </div>
          <RevenueBars points={data[range]} monthly={range === "monthly"} money={money} lang={lang} />
        </section>

        <section className="card space-y-3 p-5 text-sm">
          <h2 className="font-display text-lg font-bold text-ink">{l("Où en est votre argent", "Where your money is")}</h2>
          <Row label={l("Disponible sur le portefeuille", "Available in your wallet")} value={money(data.walletBalanceMinor)} strong />
          <Link to="/portefeuille" className="btn-gold w-full justify-center">{l("Retirer mes gains", "Withdraw my earnings")}</Link>
          <hr className="border-slate-100" />
          <Row label={l("Payé par NOHIVO (portefeuille)", "Paid through NOHIVO (wallet)")} value={money(s.walletMinor)} />
          <Row label={l("Encaissé directement (espèces, Mobile Money)", "Collected directly (cash, Mobile Money)")} value={money(s.cashMinor)} />
          <Row label={l(`En attente de confirmation du client (${s.awaitingConfirmationJobs})`, `Awaiting client confirmation (${s.awaitingConfirmationJobs})`)} value={money(s.awaitingConfirmationMinor)} />
          <Row label={l("Payé d'avance, conservé par NOHIVO jusqu'à la fin", "Paid in advance, held by NOHIVO until the end")} value={money(s.heldMinor)} />
          {s.disputedMinor > 0 && <Row label={l("En litige", "Disputed")} value={money(s.disputedMinor)} />}
          <hr className="border-slate-100" />
          <Row label={l("Commissions NOHIVO (total)", "NOHIVO commissions (total)")} value={money(s.total.commissionMinor)} />
          {due > 0 && <p className="rounded-lg bg-amber-50 p-2 text-xs text-amber-900">{l(`${money(due)} de commissions restent à régler auprès de NOHIVO.`, `${money(due)} of commissions remain to be paid to NOHIVO.`)}</p>}
        </section>
      </div>

      <h2 className="mb-3 mt-8 font-display text-xl font-bold text-ink">{l("Dernières interventions", "Latest jobs")}</h2>
      {data.recent.length === 0 ? (
        <p className="card p-6 text-sm text-slate-600">{l("Aucune intervention terminée pour le moment.", "No finished job yet.")}</p>
      ) : (
        <div className="card overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-ivory text-left text-xs uppercase tracking-wide text-slate-500">
              <tr>
                <th className="p-3">{l("Intervention", "Job")}</th><th className="p-3">{l("Date", "Date")}</th><th className="p-3">{l("Statut", "Status")}</th>
                <th className="p-3 text-right">{l("Prix", "Price")}</th><th className="p-3 text-right">{l("Commission", "Commission")}</th><th className="p-3 text-right">{l("Net", "Net")}</th>
                <th className="p-3">{l("Paiement", "Payment")}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {data.recent.map((j) => (
                <tr key={j.id}>
                  <td className="p-3"><Link className="text-brand-700 underline" to={`/demandes/${j.requestId}`}>{j.title}</Link></td>
                  <td className="whitespace-nowrap p-3">{formatDate(j.date, lang)}</td>
                  <td className="p-3">{statusLabel(j.status, lang)}</td>
                  <td className="whitespace-nowrap p-3 text-right">{formatMoney(j.priceMinor, j.currency, lang)}</td>
                  <td className="whitespace-nowrap p-3 text-right">{formatMoney(j.commissionMinor, j.currency, lang)}</td>
                  <td className="whitespace-nowrap p-3 text-right font-semibold">{formatMoney((j.priceMinor ?? 0) - j.commissionMinor, j.currency, lang)}</td>
                  <td className="p-3 text-xs">{{ released: l("Portefeuille", "Wallet"), held: l("Conservé par NOHIVO", "Held by NOHIVO"), refunded: l("Remboursé", "Refunded") }[j.paymentState] ?? l("Direct", "Direct")}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function Row({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <span className="text-slate-600">{label}</span>
      <span className={`whitespace-nowrap ${strong ? "text-lg font-bold text-brand-700" : "font-semibold text-ink"}`}>{value}</span>
    </div>
  );
}

/** One series of bars (revenue per day or month), with a tooltip on hover or tap and a recessive baseline. */
function RevenueBars({ points, monthly, money, lang }: { points: Point[]; monthly: boolean; money: (v: number) => string; lang: string }) {
  const [hover, setHover] = useState<number | null>(null);
  const max = Math.max(...points.map((p) => p.revenueMinor), 0);
  const label = (p: Point) => {
    const d = new Date(monthly ? `${p.period}-01T12:00:00` : `${p.period}T12:00:00`);
    return new Intl.DateTimeFormat(lang === "en" ? "en-GB" : "fr-FR", monthly ? { month: "short", year: "2-digit" } : { day: "numeric", month: "short" }).format(d);
  };
  const W = 600, H = 180, gap = 2;
  const bw = W / points.length - gap;
  const active = hover != null ? points[hover] : null;
  return (
    <div className="relative">
      <p className="mb-2 h-5 text-sm text-slate-600" aria-live="polite">
        {active ? <><span className="font-semibold text-ink">{label(active)}</span> · {money(active.revenueMinor)} · {active.jobs} {lang === "en" ? "job(s)" : "intervention(s)"}</>
          : max === 0 ? (lang === "en" ? "No confirmed revenue over this period yet." : "Pas encore de chiffre d'affaires confirmé sur cette période.") : ""}
      </p>
      <svg viewBox={`0 0 ${W} ${H + 20}`} className="h-52 w-full" role="img" aria-label={lang === "en" ? "Revenue chart" : "Graphique du chiffre d'affaires"} onMouseLeave={() => setHover(null)}>
        <line x1="0" x2={W} y1={H} y2={H} stroke="currentColor" className="text-slate-200" strokeWidth="1" />
        {points.map((p, i) => {
          const h = max ? Math.max((p.revenueMinor / max) * (H - 8), p.revenueMinor ? 3 : 0) : 0;
          const x = i * (bw + gap);
          return (
            <g key={p.period} onMouseEnter={() => setHover(i)} onClick={() => setHover(i)}>
              <rect x={x} y={0} width={bw + gap} height={H} fill="transparent" />
              {h > 0 && <path d={roundedTop(x, H - h, bw, h, Math.min(4, bw / 2))} className={hover === i ? "fill-gold-500" : "fill-brand-600"} />}
              {(monthly || i % 5 === 4) && <text x={i === points.length - 1 ? x + bw : x + bw / 2} y={H + 14} textAnchor={i === points.length - 1 ? "end" : "middle"} className="fill-slate-500" fontSize="10">{label(p)}</text>}
            </g>
          );
        })}
      </svg>
    </div>
  );
}

/** A bar anchored to the baseline with rounded top corners only. */
function roundedTop(x: number, y: number, w: number, h: number, r: number) {
  const rr = Math.min(r, h);
  return `M${x},${y + h}V${y + rr}Q${x},${y} ${x + rr},${y}H${x + w - rr}Q${x + w},${y} ${x + w},${y + rr}V${y + h}Z`;
}
