import { useState } from "react";
import { ChevronDown, EyeOff, Plus, Trash2 } from "lucide-react";
import { formatMoney, toMinor } from "../lib/api";
import { useI18n } from "../lib/i18n";

/** Ways a professional can price a service (same keys as the API). */
export const PRICE_UNITS = ["fixed", "from", "hourly", "daily", "per_job", "on_quote"] as const;

export interface ServicePrice {
  id: string; tradeId?: string | null; label: string; unit: string; amountMinor: number | null; currency: string;
  description?: string | null; conditions?: string | null; hidden?: boolean; hiddenReason?: string | null;
}

interface Row {
  id?: string; tradeId: string; label: string; unit: string; amount: string; description: string; conditions: string;
  hidden?: boolean; hiddenReason?: string | null; open: boolean;
}

const zeroDecimals = (currency: string) => ["XAF", "XOF", "GNF", "RWF"].includes(currency);

const toRow = (p: ServicePrice): Row => ({
  id: p.id,
  tradeId: p.tradeId ?? "",
  label: p.label,
  unit: p.unit,
  amount: p.amountMinor == null ? "" : String(zeroDecimals(p.currency) ? p.amountMinor : p.amountMinor / 100),
  description: p.description ?? "",
  conditions: p.conditions ?? "",
  hidden: p.hidden,
  hiddenReason: p.hiddenReason,
  open: false,
});

const blank = (): Row => ({ tradeId: "", label: "", unit: "from", amount: "", description: "", conditions: "", open: true });

/** Rows of services being edited, and the payload for PUT /me/pro/prices (ids kept, so masking by NOHIVO survives edits). */
export function useServiceRows(initial: ServicePrice[], currency: string, startWithOne = false) {
  const { lang } = useI18n();
  const l = (fr: string, en: string) => (lang === "en" ? en : fr);
  const [rows, setRows] = useState<Row[]>(() => (initial.length ? initial.map(toRow) : startWithOne ? [blank()] : []));
  const check = (): string | null => {
    const filled = rows.filter((r) => r.label.trim());
    if (filled.some((r) => r.label.trim().length < 2)) return l("Chaque prestation doit avoir un nom.", "Each service needs a name.");
    if (filled.some((r) => r.unit !== "on_quote" && r.amount === "")) return l("Indiquez un montant, ou choisissez « Sur devis ».", "Enter an amount, or choose \"On quote\".");
    return null;
  };
  const payload = () =>
    rows.filter((r) => r.label.trim()).map((r) => ({
      id: r.id ?? null,
      tradeId: r.tradeId || null,
      label: r.label.trim(),
      unit: r.unit,
      amountMinor: r.unit === "on_quote" || r.amount === "" ? null : toMinor(Number(r.amount), currency),
      description: r.description.trim() || null,
      conditions: r.conditions.trim() || null,
    }));
  return { rows, setRows, check, payload };
}

/** Editor of the professional's services: one card per service, with its price, description and conditions. */
export function ServiceRows({ state, currency, trades }: {
  state: ReturnType<typeof useServiceRows>;
  currency: string;
  trades?: { id: string; name: string }[];
}) {
  const { t, lang } = useI18n();
  const l = (fr: string, en: string) => (lang === "en" ? en : fr);
  const { rows, setRows } = state;
  const update = (i: number, patch: Partial<Row>) => setRows(rows.map((x, j) => (j === i ? { ...x, ...patch } : x)));
  return (
    <div className="space-y-3">
      {rows.map((r, i) => (
        <div key={r.id ?? `new-${i}`} className={`rounded-2xl border p-3 ${r.hidden ? "border-red-300 bg-red-50/40" : "border-slate-200"}`}>
          {r.hidden && (
            <p className="mb-2 flex items-start gap-2 text-sm text-red-700">
              <EyeOff className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{l("Masquée par NOHIVO, invisible des clients", "Hidden by NOHIVO, clients cannot see it")}{r.hiddenReason ? ` : ${r.hiddenReason}` : ""}</span>
            </p>
          )}
          <div className="grid gap-2 sm:grid-cols-[1fr_170px_140px_auto]">
            <input className="input" aria-label={l("Nom de la prestation", "Service name")} placeholder={l("Prestation, ex. Installation d'un climatiseur", "Service, e.g. Air conditioner installation")} value={r.label} onChange={(e) => update(i, { label: e.target.value })} />
            <select className="input" aria-label={l("Type de prix", "Price type")} value={r.unit} onChange={(e) => update(i, { unit: e.target.value })}>
              {PRICE_UNITS.map((u) => <option key={u} value={u}>{t(`unit.${u}`)}</option>)}
            </select>
            <input className="input" type="number" min={0} inputMode="decimal" aria-label={l("Montant", "Amount")} disabled={r.unit === "on_quote"} value={r.amount} placeholder={currency} onChange={(e) => update(i, { amount: e.target.value })} />
            <div className="flex gap-2">
              <button type="button" className="btn-outline px-3" aria-expanded={r.open} aria-label={l("Détails", "Details")} onClick={() => update(i, { open: !r.open })}>
                <ChevronDown className={`h-4 w-4 transition ${r.open ? "rotate-180" : ""}`} aria-hidden="true" />
              </button>
              <button type="button" className="btn-outline px-3" onClick={() => setRows(rows.filter((_, j) => j !== i))} aria-label={t("common.remove")}><Trash2 className="h-4 w-4" /></button>
            </div>
          </div>
          {r.open && (
            <div className="mt-3 grid gap-2">
              {!!trades?.length && (
                <select className="input" aria-label={l("Métier concerné", "Trade")} value={r.tradeId} onChange={(e) => update(i, { tradeId: e.target.value })}>
                  <option value="">{l("Métier concerné (facultatif)", "Trade (optional)")}</option>
                  {trades.map((tr) => <option key={tr.id} value={tr.id}>{tr.name}</option>)}
                </select>
              )}
              <textarea className="input min-h-20" maxLength={1000} placeholder={l("Ce que comprend la prestation", "What the service includes")} value={r.description} onChange={(e) => update(i, { description: e.target.value })} />
              <textarea className="input min-h-16" maxLength={1000} placeholder={l("Conditions : déplacement, pièces non comprises, acompte, garantie...", "Conditions: travel, parts not included, deposit, guarantee...")} value={r.conditions} onChange={(e) => update(i, { conditions: e.target.value })} />
            </div>
          )}
          {r.unit !== "on_quote" && r.amount !== "" && (
            <p className="mt-2 text-xs text-slate-500">{t(`unit.${r.unit as (typeof PRICE_UNITS)[number]}`)} : {formatMoney(toMinor(Number(r.amount), currency), currency, lang)}</p>
          )}
        </div>
      ))}
      <button type="button" className="btn-outline" onClick={() => setRows([...rows, blank()])}><Plus className="h-4 w-4" />{l("Ajouter une prestation", "Add a service")}</button>
    </div>
  );
}
