import { useEffect, useState } from "react";
import { BadgeCheck, Bike, Briefcase, Store } from "lucide-react";
import { api, formatMoney } from "../lib/api";
import { useI18n } from "../lib/i18n";
import { Spinner } from "./ui";

export interface Referee {
  id: string; name: string; program: "user" | "driver"; joinedAt: string; active: boolean; verified: boolean;
  pro: boolean; driver: boolean; supplier: boolean; earnedMinor: number; pendingMinor: number; currency: string | null;
}

/** The people this account referred, what each brought in and what is still on its way (Romaric, 2026-12-20). */
export function MyReferrals() {
  const { lang } = useI18n();
  const l = (fr: string, en: string) => (lang === "en" ? en : fr);
  const [list, setList] = useState<Referee[] | null>(null);
  useEffect(() => { api.get<{ referees: Referee[] }>("/me/referrals").then((r) => setList(r.referees)).catch(() => setList([])); }, []);
  if (!list) return <Spinner />;
  const byCur = new Map<string, { earned: number; pending: number }>();
  for (const r of list) {
    if (!r.currency) continue;
    const t = byCur.get(r.currency) ?? { earned: 0, pending: 0 };
    t.earned += r.earnedMinor; t.pending += r.pendingMinor; byCur.set(r.currency, t);
  }
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3">
        <div className="rounded-2xl bg-ivory p-4"><p className="text-xs text-slate-500">{l("Filleuls", "Referees")}</p><p className="font-display text-2xl font-bold text-ink">{list.length}</p></div>
        <div className="rounded-2xl bg-ivory p-4">
          <p className="text-xs text-slate-500">{l("Gagné", "Earned")}</p>
          {byCur.size === 0 ? <p className="font-display text-2xl font-bold text-ink">0</p>
            : [...byCur].map(([cur, t]) => (
              <p key={cur} className="font-display text-lg font-bold text-ink">{formatMoney(t.earned, cur, lang)}
                {t.pending > 0 && <span className="block text-xs font-normal text-slate-500">+ {formatMoney(t.pending, cur, lang)} {l("à venir", "on the way")}</span>}</p>
            ))}
        </div>
      </div>
      {list.length === 0 ? <p className="text-sm text-slate-500">{l("Aucun filleul pour l'instant.", "No referees yet.")}</p> : (
        <ul className="divide-y divide-slate-100">
          {list.map((r) => (
            <li key={r.id} className="flex items-center justify-between gap-3 py-3">
              <div className="min-w-0">
                <p className="flex items-center gap-1 font-semibold text-ink">{r.name}{r.verified && <BadgeCheck className="h-4 w-4 text-brand-600" aria-label={l("Vérifié", "Verified")} />}</p>
                <p className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                  <span>{new Date(r.joinedAt).toLocaleDateString(lang === "en" ? "en-GB" : "fr-FR")}</span>
                  {r.pro && <span className="inline-flex items-center gap-0.5"><Briefcase className="h-3 w-3" aria-hidden="true" />WORKERS</span>}
                  {r.driver && <span className="inline-flex items-center gap-0.5"><Bike className="h-3 w-3" aria-hidden="true" />RIDE</span>}
                  {r.supplier && <span className="inline-flex items-center gap-0.5"><Store className="h-3 w-3" aria-hidden="true" />STORE</span>}
                  {!r.active && <span className="text-red-600">{l("Suspendu", "Suspended")}</span>}
                </p>
              </div>
              <div className="shrink-0 text-right text-sm">
                <p className="font-semibold text-ink">{r.currency ? formatMoney(r.earnedMinor, r.currency, lang) : "–"}</p>
                {r.pendingMinor > 0 && r.currency && <p className="text-xs text-slate-500">+ {formatMoney(r.pendingMinor, r.currency, lang)}</p>}
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
