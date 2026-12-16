import { useState, type ComponentType, type SVGProps } from "react";
import { Link } from "react-router";
import { Building2, Car, ChevronRight, HandHeart, KeyRound, ShoppingBag, UtensilsCrossed, Zap } from "lucide-react";
import { Spinner } from "../components/ui";
import { WorkerIcon } from "../components/WorkerIcon";
import { useI18n } from "../lib/i18n";
import { useActivity, type ActivityKind } from "../lib/activity";

type IconCmp = ComponentType<SVGProps<SVGSVGElement> & { strokeWidth?: number }>;
const KIND: Record<ActivityKind, { icon: IconCmp; tag: string }> = {
  delivery: { icon: Zap as IconCmp, tag: "DELIVERY" },
  ride: { icon: Car as IconCmp, tag: "RIDE" },
  workers: { icon: WorkerIcon, tag: "WORKERS" },
  home: { icon: HandHeart as IconCmp, tag: "HOME SERVICES" },
  shop: { icon: ShoppingBag as IconCmp, tag: "SHOP" },
  restaurants: { icon: UtensilsCrossed as IconCmp, tag: "RESTAURANTS" },
  rental: { icon: KeyRound as IconCmp, tag: "CAR RENTAL" },
  realestate: { icon: Building2 as IconCmp, tag: "REAL ESTATE" },
};

/** Everything under way for the account, then what is finished. */
export function ActivityPage() {
  const { lang } = useI18n();
  const l = (fr: string, en: string) => (lang === "en" ? en : fr);
  const items = useActivity();
  const [tab, setTab] = useState<"now" | "done">("now");
  const shown = items?.filter((i) => (tab === "now" ? i.active : !i.active)) ?? [];

  return (
    <div className="mx-auto max-w-2xl px-4 py-6">
      <div className="flex items-center justify-between gap-3">
        <h1 className="font-display text-2xl font-bold text-ink">{l("Activité", "Activity")}</h1>
        <Link to="/mes-remboursements" className="text-sm font-semibold text-brand-700 underline">{l("Remboursements", "Refunds")}</Link>
      </div>
      <div className="mt-4 flex rounded-xl bg-slate-100 p-1" role="tablist">
        {(["now", "done"] as const).map((k) => (
          <button
            key={k}
            role="tab"
            aria-selected={tab === k}
            onClick={() => setTab(k)}
            className={`flex-1 rounded-lg py-2 text-sm transition ${tab === k ? "bg-white font-semibold text-brand-900 shadow-sm" : "text-slate-600"}`}
          >
            {k === "now" ? l("En cours", "In progress") : l("Terminées", "Finished")}
          </button>
        ))}
      </div>

      {items === null ? (
        <div className="py-10"><Spinner /></div>
      ) : shown.length === 0 ? (
        <p className="py-14 text-center text-sm text-slate-500">
          {tab === "now" ? l("Rien en cours pour le moment.", "Nothing in progress right now.") : l("Rien de terminé pour le moment.", "Nothing finished yet.")}
        </p>
      ) : (
        <ul className="mt-4 space-y-2.5">
          {shown.map((i) => {
            const k = KIND[i.kind];
            return (
              <li key={i.key}>
                <Link to={i.to} className="flex items-center gap-3 rounded-2xl border border-slate-200 bg-white p-3 transition hover:border-gold-300">
                  <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-gradient-to-b from-gold-300 to-gold-500 text-brand-950">
                    <k.icon className="h-5 w-5" strokeWidth={2.1} aria-hidden="true" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-[10.5px] font-extrabold tracking-wide text-gold-600">{k.tag === "SHOP" ? l("BOUTIQUE", "SHOP") : k.tag}</span>
                    <span className="block truncate text-sm font-semibold text-ink">{i.title}</span>
                    <span className="block truncate text-xs text-slate-600">
                      {i.active && <span className="mr-1 inline-block h-1.5 w-1.5 rounded-full bg-emerald-500 align-middle" aria-hidden="true" />}
                      {i.sub}
                    </span>
                  </span>
                  <ChevronRight className="h-4 w-4 shrink-0 text-slate-400" aria-hidden="true" />
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
