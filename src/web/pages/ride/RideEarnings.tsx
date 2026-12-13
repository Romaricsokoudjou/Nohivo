import { useEffect, useState } from "react";
import { Wallet } from "lucide-react";
import { api, formatMoney } from "../../lib/api";
import { useI18n } from "../../lib/i18n";
import { L } from "../../lib/jobs";
import { formatKm } from "../../lib/mobility";

interface Period { rides: number; earnedMinor: number; distanceM: number }
interface Earnings { currencyCode: string | null; today: Period; week: Period; month: Period; days: { day: string; earnedMinor: number; rides: number }[] }

/**
 * NOHIVO RIDE dashboard: what the driver earned today, this week and this month (computed by the server, in the time zone
 * of their city), and the last 7 days.
 */
export function EarningsCard({ refreshKey }: { refreshKey?: unknown }) {
  const { lang } = useI18n();
  const l = L(lang);
  const [data, setData] = useState<Earnings | null>(null);
  useEffect(() => {
    api.get<Earnings>("/mobility/courier/earnings").then(setData).catch(() => setData(null));
  }, [refreshKey]);
  if (!data) return null;
  const cur = data.currencyCode ?? "XAF";
  const money = (v: number) => formatMoney(v, cur, lang);
  const max = Math.max(1, ...data.days.map((d) => d.earnedMinor));
  const periods: [string, Period][] = [
    [l("Aujourd'hui", "Today"), data.today],
    [l("Cette semaine", "This week"), data.week],
    [l("Ce mois", "This month"), data.month],
  ];
  return (
    <section className="card p-5">
      <h2 className="flex items-center gap-2 font-display text-lg font-bold"><Wallet className="h-5 w-5 text-ride-500" aria-hidden="true" />{l("Mes revenus", "My earnings")}</h2>
      <div className="mt-4 grid gap-3 sm:grid-cols-3">
        {periods.map(([label, p]) => (
          <div key={label} className="rounded-2xl bg-anthracite p-4 text-white">
            <p className="text-xs uppercase tracking-wide text-white/60">{label}</p>
            <p className="mt-1 font-display text-2xl font-bold text-ride-300">{money(p.earnedMinor)}</p>
            <p className="mt-1 text-xs text-white/70">{p.rides} {l("mission(s)", "mission(s)")} · {formatKm(p.distanceM, lang)}</p>
          </div>
        ))}
      </div>
      <div className="mt-5">
        <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">{l("7 derniers jours", "Last 7 days")}</p>
        <ul className="mt-2 grid h-32 grid-cols-7 items-end gap-2" aria-label={l("Revenus des 7 derniers jours", "Earnings of the last 7 days")}>
          {data.days.map((d) => (
            <li key={d.day} className="flex h-full flex-col items-center justify-end gap-1" title={`${money(d.earnedMinor)} · ${d.rides}`}>
              <span className="w-full rounded-t-md bg-ride-500" style={{ height: `${Math.max(3, (d.earnedMinor / max) * 100)}%`, opacity: d.earnedMinor ? 1 : 0.25 }} />
              <span className="text-[11px] text-slate-500">{new Date(`${d.day}T12:00:00`).toLocaleDateString(lang === "en" ? "en-GB" : "fr-FR", { weekday: "short" })}</span>
            </li>
          ))}
        </ul>
      </div>
      <p className="mt-3 text-xs text-slate-500">{l("Montants calculés par NOHIVO : votre part des paiements par portefeuille, et le prix des courses payées en espèces.", "Amounts computed by NOHIVO: your share of wallet payments, and the price of rides paid in cash.")}</p>
    </section>
  );
}
