import { useCallback, useEffect, useState } from "react";
import { Alert, PageTitle, Spinner } from "../../components/ui";
import { api, formatMoney } from "../../lib/api";
import { useAuth } from "../../lib/auth";
import { formatDateTime, useAction } from "../../lib/jobs";
import { useCities, useCountries, flag } from "../../lib/ref";
import { rideRoute, rideStatusColor, rideStatusLabel, serviceName, vehicleLabel, type Ride, type Service, type Vehicle } from "../../lib/mobility";

const docLabels: Record<string, string> = {
  identity: "Pièce d'identité",
  driving_license: "Permis de conduire",
  vehicle_registration: "Carte grise",
  insurance: "Assurance",
  other: "Autre",
};

interface CourierRow {
  id: string; name: string; email: string | null; phone: string | null; city: string; vehicleType: Vehicle; vehicleLabel: string; plate: string;
  offersFlash: boolean; offersGo: boolean; status: string; available: boolean; documents: number; ratingAvg: number; ratingCount: number; updatedAt: string;
  subscribedUntil: string | null; canWork: boolean;
}

type Plan = "driver_car" | "driver_moto" | "delivery";
const PLANS: { plan: Plan; label: string }[] = [
  { plan: "driver_car", label: "Chauffeur de voiture" },
  { plan: "driver_moto", label: "Conducteur de moto" },
  { plan: "delivery", label: "Livraison" },
];
const planLabel = (p: Plan) => PLANS.find((x) => x.plan === p)?.label ?? p;

interface SubscriptionInfo {
  plan: Plan; required: boolean; priceMinor: number | null; currencyCode: string | null; durationDays: number; active: boolean; paidUntil: string | null;
}

interface CourierDetail {
  courier: CourierRow & { rejectionReason: string | null };
  documents: { id: string; kind: string; fileName: string; status: string; reviewNote: string | null; createdAt: string }[];
  subscription: SubscriptionInfo;
  subscriptions: { id: string; plan: Plan; priceMinor: number; currencyCode: string; startsAt: string; endsAt: string; method: string; note: string | null; recordedBy: string | null }[];
}

/* ---------------- Riders and drivers ---------------- */

export function AdminCouriers() {
  const [status, setStatus] = useState("pending");
  const [rows, setRows] = useState<CourierRow[] | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const load = useCallback(() => {
    setRows(null);
    api.get<{ couriers: CourierRow[] }>(`/admin/mobility/couriers?status=${status}`).then((r) => setRows(r.couriers));
  }, [status]);
  useEffect(load, [load]);

  return (
    <>
      <PageTitle sub="Livreurs NOHIVO DELIVERY et chauffeurs NOHIVO GO. Aucun partenaire ne reçoit de course avant la validation de sa pièce d'identité et de son permis.">Livreurs et chauffeurs</PageTitle>
      <div className="mb-4 inline-flex rounded-xl border border-slate-200 bg-white p-1 text-sm">
        {[["pending", "À vérifier"], ["approved", "Vérifiés"], ["rejected", "Refusés"], ["draft", "Dossiers incomplets"]].map(([k, label]) => (
          <button key={k} className={`rounded-lg px-3 py-1.5 ${status === k ? "bg-brand-700 text-white" : ""}`} onClick={() => { setStatus(k); setOpen(null); }}>{label}</button>
        ))}
      </div>
      {!rows ? <Spinner /> : rows.length === 0 ? <div className="card p-6 text-slate-500">Aucun dossier.</div> : (
        <ul className="space-y-3">
          {rows.map((c) => (
            <li key={c.id} className="card p-4">
              <button className="flex w-full flex-wrap items-center justify-between gap-2 text-left" onClick={() => setOpen(open === c.id ? null : c.id)}>
                <span>
                  <b>{c.name}</b> · {c.city} · {vehicleLabel(c.vehicleType, "fr")} {c.vehicleLabel} · <b>{c.plate}</b>
                  <span className="block text-xs text-slate-500">
                    {[c.offersFlash && "DELIVERY", c.offersGo && "GO"].filter(Boolean).join(" + ")} · {c.documents} document(s) · {c.phone ?? c.email}
                    {c.ratingCount > 0 && ` · ${c.ratingAvg.toFixed(1)}/5 (${c.ratingCount})`}{c.status === "approved" && (c.available ? " · en ligne" : " · hors ligne")}
                    {c.status === "approved" && (c.canWork
                      ? (c.subscribedUntil && new Date(c.subscribedUntil) > new Date() ? ` · 🟢 actif jusqu'au ${formatDateTime(c.subscribedUntil, "fr")}` : " · 🟢 sans abonnement requis")
                      : c.subscribedUntil ? ` · 🔴 expiré le ${formatDateTime(c.subscribedUntil, "fr")}` : " · 🔴 abonnement à régler")}
                  </span>
                </span>
                <span className="text-sm text-brand-700 underline">{open === c.id ? "Fermer" : "Examiner"}</span>
              </button>
              {open === c.id && <CourierReview id={c.id} onDone={load} />}
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

function CourierReview({ id, onDone }: { id: string; onDone: () => void }) {
  const [data, setData] = useState<CourierDetail | null>(null);
  const [reason, setReason] = useState("");
  const action = useAction();
  const load = useCallback(() => { api.get<CourierDetail>(`/admin/mobility/couriers/${id}`).then(setData); }, [id]);
  useEffect(load, [load]);
  if (!data) return <Spinner />;
  const { courier, documents, subscription: sub, subscriptions } = data;
  const act = (fn: () => Promise<unknown>, ok: string, done = false) => action.run(fn, ok).then((r) => { if (r) { load(); if (done) onDone(); } });

  return (
    <div className="mt-4 space-y-4 border-t border-slate-100 pt-4">
      {courier.rejectionReason && <Alert kind="info">Motif du dernier refus : {courier.rejectionReason}</Alert>}
      <table className="w-full text-sm">
        <tbody>
          {documents.length === 0 && <tr><td className="text-slate-500">Aucun document.</td></tr>}
          {documents.map((d) => (
            <tr key={d.id} className="border-t border-slate-100">
              <td className="py-2">{docLabels[d.kind] ?? d.kind}</td>
              <td className="py-2"><a className="text-brand-700 underline" href={`/api/v1/admin/mobility/documents/${d.id}/file`} target="_blank" rel="noopener noreferrer">{d.fileName}</a></td>
              <td className="py-2">{d.status === "approved" ? "Validé" : d.status === "rejected" ? "Refusé" : "En attente"}</td>
              <td className="space-x-2 whitespace-nowrap py-2 text-right">
                <button className="text-brand-700 underline" onClick={() => act(() => api.post(`/admin/mobility/documents/${d.id}/review`, { status: "approved" }), "Document validé.")}>Valider</button>
                <button className="text-red-700 underline" onClick={() => { const note = window.prompt("Motif du refus du document"); if (note) act(() => api.post(`/admin/mobility/documents/${d.id}/review`, { status: "rejected", note }), "Document refusé."); }}>Refuser</button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {courier.status === "approved" && <CourierSubscription id={id} sub={sub} history={subscriptions} act={act} busy={action.busy} />}
      {action.msg && <Alert kind={action.msg.kind}>{action.msg.text}</Alert>}
      <div className="flex flex-wrap items-center gap-2">
        {courier.status === "pending" && (
          <button className="btn-primary" disabled={action.busy} onClick={() => act(() => api.post(`/admin/mobility/couriers/${id}/decision`, { decision: "approved" }), "Partenaire vérifié.", true)}>Vérifier le partenaire</button>
        )}
        {(courier.status === "pending" || courier.status === "approved") && (
          <>
            <input className="input w-72" placeholder="Motif (obligatoire pour refuser)" value={reason} onChange={(e) => setReason(e.target.value)} />
            <button className="btn-danger" disabled={action.busy || !reason.trim()} onClick={() => act(() => api.post(`/admin/mobility/couriers/${id}/decision`, { decision: "rejected", reason }), courier.status === "approved" ? "Vérification retirée." : "Dossier refusé.", true)}>
              {courier.status === "approved" ? "Retirer la vérification" : "Refuser"}
            </button>
          </>
        )}
      </div>
    </div>
  );
}

function CourierSubscription({ id, sub, history, act, busy }: {
  id: string; sub: SubscriptionInfo; history: CourierDetail["subscriptions"]; busy: boolean;
  act: (fn: () => Promise<unknown>, ok: string) => Promise<void>;
}) {
  const { user } = useAuth();
  const [note, setNote] = useState("");
  const canRecord = user?.permissions.includes("finance.manage");
  const price = sub.priceMinor != null && sub.currencyCode ? formatMoney(sub.priceMinor, sub.currencyCode, "fr") : null;
  return (
    <div className="rounded-xl border border-slate-200 p-4 text-sm">
      <p className="font-semibold">Abonnement · {planLabel(sub.plan)}{price && ` · ${price} pour ${sub.durationDays} jours`}</p>
      <p className="mt-1 text-slate-600">
        {!sub.required ? "Gratuit dans ce pays : il travaille sans abonnement."
          : sub.active && sub.paidUntil ? `Actif jusqu'au ${formatDateTime(sub.paidUntil, "fr")}.`
          : "Non actif : le partenaire ne peut pas passer en ligne."}
      </p>
      {sub.required && canRecord && (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <input className="input w-72" placeholder="Note (reçu, lieu du paiement...)" maxLength={255} value={note} onChange={(e) => setNote(e.target.value)} />
          <button className="btn-primary" disabled={busy}
            onClick={() => { if (window.confirm(`Enregistrer un paiement en espèces de ${price} ?`)) act(() => api.post(`/admin/mobility/couriers/${id}/subscription`, { note: note.trim() || undefined }), "Paiement enregistré, abonnement prolongé."); }}>
            Enregistrer un paiement en espèces
          </button>
        </div>
      )}
      {history.length > 0 && (
        <ul className="mt-3 divide-y divide-slate-100 text-xs text-slate-600">
          {history.map((h) => (
            <li key={h.id} className="flex flex-wrap justify-between gap-2 py-1.5">
              <span>{formatDateTime(h.startsAt, "fr")} → {formatDateTime(h.endsAt, "fr")} · {planLabel(h.plan)}</span>
              <span>{formatMoney(h.priceMinor, h.currencyCode, "fr")} · {h.method === "cash" ? `espèces${h.recordedBy ? ` (${h.recordedBy})` : ""}` : "portefeuille"}{h.note ? ` · ${h.note}` : ""}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/* ---------------- Partner subscriptions ---------------- */

interface PriceRow { plan: Plan; priceMinor: number; currencyCode: string; durationDays: number; updatedAt: string }
interface AppliedPrice { plan: Plan; priceMinor: number | null; currencyCode: string; durationDays: number; source: "country" | "base"; rate: number | null }
interface SubscriptionsData {
  base: PriceRow[];
  fixed: PriceRow[];
  prices: AppliedPrice[];
  recent: { id: string; plan: Plan; priceMinor: number; currencyCode: string; startsAt: string; endsAt: string; method: string; createdAt: string; name: string; plate: string; city: string; renewal: boolean }[];
  totals: { currencyCode: string; last30Minor: number; totalMinor: number; activePartners: number }[];
  partners: { plan: Plan; active: number; toRenew: number; expired: number; neverPaid: number }[];
}
interface RateRow { code: string; name: string; rate: number | null; source: string | null; manual: boolean | null; updatedAt: string | null; usdPerUnit: number | null }

const zeroDecimals = (cur: string) => ["XAF", "XOF", "GNF", "RWF", "BIF", "KMF", "DJF", "JPY"].includes(cur);
const toMinor = (v: string, cur: string) => Math.round(Number(v) * (zeroDecimals(cur) ? 1 : 100));
const fromMinor = (m: number, cur: string) => String(m / (zeroDecimals(cur) ? 1 : 100));

export function AdminPartnerSubscriptions() {
  const { user } = useAuth();
  const countries = useCountries();
  const [country, setCountry] = useState("CM");
  const [data, setData] = useState<SubscriptionsData | null>(null);
  const [rates, setRates] = useState<RateRow[]>([]);
  const [reminders, setReminders] = useState("");
  const [base, setBase] = useState<Record<string, { price: string; currency: string; days: string }>>({});
  const [fixed, setFixed] = useState<Record<string, string>>({});
  const [rateDraft, setRateDraft] = useState("");
  const action = useAction();
  const canEdit = user?.permissions.includes("finance.manage");
  const currency = countries.find((c) => c.code === country)?.currencyCode ?? "XAF";

  const load = useCallback(() => {
    setData(null);
    Promise.all([
      api.get<SubscriptionsData>(`/admin/mobility/subscriptions?country=${country}`),
      api.get<{ rates: RateRow[] }>("/admin/finance/exchange-rates"),
      api.get<{ settings: Record<string, { value: unknown }> }>("/admin/finance/settings"),
    ]).then(([r, x, s]) => {
      setData(r);
      setRates(x.rates);
      setReminders(((s.settings.subscription_reminder_hours?.value as number[]) ?? []).join(", "));
      setBase(Object.fromEntries(PLANS.map(({ plan }) => {
        const p = r.base.find((b) => b.plan === plan);
        return [plan, { price: p ? fromMinor(p.priceMinor, p.currencyCode) : "", currency: p?.currencyCode ?? "USD", days: String(p?.durationDays ?? 30) }];
      })));
      setFixed(Object.fromEntries(PLANS.map(({ plan }) => {
        const p = r.fixed.find((b) => b.plan === plan);
        return [plan, p ? fromMinor(p.priceMinor, p.currencyCode) : ""];
      })));
      setRateDraft(String(x.rates.find((y) => y.code === currency)?.rate ?? ""));
    });
  }, [country, currency]);
  useEffect(load, [load]);

  const run = (fn: () => Promise<unknown>, ok: string) => action.run(fn, ok).then((done) => { if (done) load(); });
  const saveBase = (plan: Plan) => {
    const b = base[plan];
    if (!b?.price || Number(b.price) < 0) return;
    run(() => api.put("/admin/mobility/subscriptions/base-prices", { plan, priceMinor: toMinor(b.price, b.currency), currencyCode: b.currency, durationDays: Number(b.days) }), "Prix de base enregistré.");
  };
  const saveFixed = (plan: Plan) => {
    const v = fixed[plan]?.trim();
    run(() => api.put("/admin/mobility/subscriptions/prices", { countryCode: country, plan, priceMinor: v ? toMinor(v, currency) : null }), "Prix du pays enregistré.");
  };
  const saveRate = (manual: boolean) => {
    const rate = manual ? Number(rateDraft) : null;
    if (manual && !(rate! > 0)) return;
    run(() => api.put(`/admin/finance/exchange-rates/${currency}`, { rate }), manual ? "Taux fixé." : "Taux rendu à la mise à jour quotidienne.");
  };
  const saveReminders = () => {
    const value = reminders.split(/[,; ]+/).filter(Boolean).map(Number);
    run(() => api.put("/admin/finance/settings/subscription_reminder_hours", { value }), "Rappels enregistrés.");
  };
  const rate = rates.find((r) => r.code === currency);
  const usd = rates.find((r) => r.code === "USD");

  return (
    <>
      <PageTitle sub="30 jours à partir de la minute du paiement. À l'échéance, le partenaire ne reçoit plus de commandes et passe au rouge ; il garde son compte, ses avis et son portefeuille.">
        Abonnements des professionnels
      </PageTitle>
      {action.msg && <div className="mb-4"><Alert kind={action.msg.kind}>{action.msg.text}</Alert></div>}
      {!data ? <Spinner /> : (
        <div className="space-y-6">
          <div className="card overflow-x-auto">
            <h2 className="px-3 pt-3 font-semibold">Prix de base (tous les pays)</h2>
            <table className="w-full text-sm">
              <thead className="bg-ivory text-left text-xs uppercase tracking-wide text-slate-500">
                <tr><th className="px-3 py-2">Formule</th><th className="px-3 py-2">Prix</th><th className="px-3 py-2">Devise</th><th className="px-3 py-2">Jours</th>{canEdit && <th />}</tr>
              </thead>
              <tbody>
                {PLANS.map(({ plan, label }) => (
                  <tr key={plan} className="border-t border-slate-100">
                    <td className="px-3 py-2 font-medium">{label}</td>
                    <td className="px-3 py-2"><input className="input w-28" type="number" min={0} step="any" disabled={!canEdit} value={base[plan]?.price ?? ""} onChange={(e) => setBase({ ...base, [plan]: { ...base[plan], price: e.target.value } })} /></td>
                    <td className="px-3 py-2"><input className="input w-20 uppercase" maxLength={3} disabled={!canEdit} value={base[plan]?.currency ?? ""} onChange={(e) => setBase({ ...base, [plan]: { ...base[plan], currency: e.target.value.toUpperCase() } })} /></td>
                    <td className="px-3 py-2"><input className="input w-20" type="number" min={1} max={366} disabled={!canEdit} value={base[plan]?.days ?? ""} onChange={(e) => setBase({ ...base, [plan]: { ...base[plan], days: e.target.value } })} /></td>
                    {canEdit && <td className="px-3 py-2 text-right"><button className="btn-outline" disabled={action.busy} onClick={() => saveBase(plan)}>Enregistrer</button></td>}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <select className="input w-64" value={country} onChange={(e) => setCountry(e.target.value)}>
            {countries.map((c) => <option key={c.code} value={c.code}>{flag(c.code)} {c.name}</option>)}
          </select>

          <div className="card overflow-x-auto">
            <h2 className="px-3 pt-3 font-semibold">Prix dans ce pays ({currency})</h2>
            <table className="w-full text-sm">
              <thead className="bg-ivory text-left text-xs uppercase tracking-wide text-slate-500">
                <tr><th className="px-3 py-2">Formule</th><th className="px-3 py-2">Prix appliqué</th><th className="px-3 py-2">Prix propre au pays</th>{canEdit && <th />}</tr>
              </thead>
              <tbody>
                {PLANS.map(({ plan, label }) => {
                  const p = data.prices.find((x) => x.plan === plan);
                  return (
                    <tr key={plan} className="border-t border-slate-100">
                      <td className="px-3 py-2 font-medium">{label}</td>
                      <td className="px-3 py-2">
                        {!p || p.priceMinor == null ? <span className="text-red-700">Taux de change manquant</span>
                          : p.priceMinor === 0 ? "Gratuit" : formatMoney(p.priceMinor, p.currencyCode, "fr")}
                        <span className="block text-xs text-slate-500">{p?.source === "country" ? "prix du pays" : "prix de base converti"} · {p?.durationDays ?? 30} jours</span>
                      </td>
                      <td className="px-3 py-2"><input className="input w-32" type="number" min={0} step="any" placeholder="Prix de base" disabled={!canEdit} value={fixed[plan] ?? ""} onChange={(e) => setFixed({ ...fixed, [plan]: e.target.value })} /></td>
                      {canEdit && <td className="px-3 py-2 text-right"><button className="btn-outline" disabled={action.busy} onClick={() => saveFixed(plan)}>Enregistrer</button></td>}
                    </tr>
                  );
                })}
              </tbody>
            </table>
            <p className="px-3 pb-3 text-xs text-slate-500">Vide : prix de base converti. 0 : gratuit dans ce pays.</p>
          </div>

          {currency !== "EUR" && (
            <div className="card space-y-2 p-4 text-sm">
              <h2 className="font-semibold">Taux de change</h2>
              <p>
                1 EUR = <b>{rate?.rate ?? "?"} {currency}</b>
                {usd?.rate && rate?.rate ? <> · 1 USD = <b>{(rate.rate / usd.rate).toFixed(2)} {currency}</b></> : null}
                <span className="text-slate-500"> · {rate?.manual ? "fixé à la main" : "mis à jour chaque jour"}</span>
              </p>
              {canEdit && (
                <div className="flex flex-wrap items-center gap-2">
                  <input className="input w-40" type="number" min={0} step="any" value={rateDraft} onChange={(e) => setRateDraft(e.target.value)} />
                  <button className="btn-outline" disabled={action.busy} onClick={() => saveRate(true)}>Fixer ce taux</button>
                  {rate?.manual && <button className="btn-outline" disabled={action.busy} onClick={() => saveRate(false)}>Revenir au taux du jour</button>}
                </div>
              )}
            </div>
          )}

          <div className="card overflow-x-auto">
            <h2 className="px-3 pt-3 font-semibold">Professionnels vérifiés</h2>
            <table className="w-full text-sm">
              <thead className="bg-ivory text-left text-xs uppercase tracking-wide text-slate-500">
                <tr><th className="px-3 py-2">Formule</th><th className="px-3 py-2 text-emerald-700">Actifs</th><th className="px-3 py-2">À renouveler (3 j)</th><th className="px-3 py-2 text-red-700">Expirés</th><th className="px-3 py-2">Jamais payé</th></tr>
              </thead>
              <tbody>
                {PLANS.map(({ plan, label }) => {
                  const p = data.partners.find((x) => x.plan === plan);
                  return (
                    <tr key={plan} className="border-t border-slate-100">
                      <td className="px-3 py-2 font-medium">{label}</td>
                      <td className="px-3 py-2">{p?.active ?? 0}</td><td className="px-3 py-2">{p?.toRenew ?? 0}</td>
                      <td className="px-3 py-2">{p?.expired ?? 0}</td><td className="px-3 py-2">{p?.neverPaid ?? 0}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <div className="grid gap-4 sm:grid-cols-3">
            {data.totals.length === 0 && <div className="card p-4 text-sm text-slate-500 sm:col-span-3">Aucun abonnement payé dans ce pays pour le moment.</div>}
            {data.totals.map((t) => (
              <div key={t.currencyCode} className="contents">
                <div className="card p-4"><p className="text-xs uppercase text-slate-500">Abonnés</p><p className="mt-1 font-display text-2xl font-bold">{t.activePartners}</p></div>
                <div className="card p-4"><p className="text-xs uppercase text-slate-500">Revenus sur 30 jours</p><p className="mt-1 font-display text-2xl font-bold">{formatMoney(t.last30Minor, t.currencyCode, "fr")}</p></div>
                <div className="card p-4"><p className="text-xs uppercase text-slate-500">Revenus au total</p><p className="mt-1 font-display text-2xl font-bold">{formatMoney(t.totalMinor, t.currencyCode, "fr")}</p></div>
              </div>
            ))}
          </div>

          <div className="card flex flex-wrap items-center gap-2 p-4 text-sm">
            <span className="font-semibold">Rappels avant l'échéance (heures)</span>
            <input className="input w-40" disabled={!canEdit} value={reminders} onChange={(e) => setReminders(e.target.value)} placeholder="48, 24" />
            {canEdit && <button className="btn-outline" disabled={action.busy} onClick={saveReminders}>Enregistrer</button>}
          </div>

          {data.recent.length > 0 && (
            <div className="card overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-ivory text-left text-xs uppercase tracking-wide text-slate-500">
                  <tr><th className="px-3 py-2">Payé le</th><th className="px-3 py-2">Professionnel</th><th className="px-3 py-2">Formule</th><th className="px-3 py-2">Période</th><th className="px-3 py-2">Montant</th><th className="px-3 py-2">Moyen</th></tr>
                </thead>
                <tbody>
                  {data.recent.map((r) => (
                    <tr key={r.id} className="border-t border-slate-100">
                      <td className="px-3 py-2">{formatDateTime(r.createdAt, "fr")}{r.renewal && <span className="block text-xs text-slate-500">renouvellement</span>}</td>
                      <td className="px-3 py-2">{r.name} · {r.plate} · {r.city}</td>
                      <td className="px-3 py-2">{planLabel(r.plan)}</td>
                      <td className="px-3 py-2">{formatDateTime(r.startsAt, "fr")} → {formatDateTime(r.endsAt, "fr")}</td>
                      <td className="px-3 py-2">{formatMoney(r.priceMinor, r.currencyCode, "fr")}</td>
                      <td className="px-3 py-2">{r.method === "cash" ? "Espèces" : "Portefeuille"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </>
  );
}

/* ---------------- Price grid ---------------- */

interface TariffRow {
  id: string; cityId: string | null; cityName: string | null; service: Service; vehicleType: Vehicle;
  baseMinor: number; perKmMinor: number; minMinor: number; feeBp: number; currencyCode: string; active: boolean;
  perHourMinor: number | null; minDistanceM: number;
}

/** Shortest ride "à la distance", in km, editable in place. Empty or 0: no minimum. */
function MinDistance({ t, canEdit, onSave }: { t: TariffRow; canEdit: boolean; onSave: (metres: number) => void }) {
  const [edit, setEdit] = useState(false);
  const [value, setValue] = useState(t.minDistanceM ? String(t.minDistanceM / 1000) : "");
  if (!edit) {
    return (
      <span className="whitespace-nowrap">
        {t.minDistanceM ? `${(t.minDistanceM / 1000).toLocaleString("fr", { maximumFractionDigits: 2 })} km` : <span className="text-slate-400">Aucune</span>}
        {canEdit && t.active && <button type="button" className="ml-2 text-brand-700 underline" onClick={() => setEdit(true)}>Modifier</button>}
      </span>
    );
  }
  return (
    <form className="flex items-center gap-1" onSubmit={(e) => { e.preventDefault(); onSave(Math.round(Number(value || 0) * 1000)); setEdit(false); }}>
      <input className="input w-20 py-1" type="number" min={0} max={50} step="0.1" value={value} onChange={(e) => setValue(e.target.value)} autoFocus />
      <span>km</span>
      <button className="text-brand-700 underline">OK</button>
    </form>
  );
}

/** Hourly price of a GO tariff ("à la durée"), editable in place. Empty or 0 removes it. */
function HourPrice({ t, factor, canEdit, onSave }: { t: TariffRow; factor: number; canEdit: boolean; onSave: (minor: number | null) => void }) {
  const [edit, setEdit] = useState(false);
  const [value, setValue] = useState(t.perHourMinor ? String(t.perHourMinor / factor) : "");
  if (t.service !== "go") return <span className="text-slate-400">—</span>;
  if (!edit) {
    return (
      <span className="whitespace-nowrap">
        {t.perHourMinor ? formatMoney(t.perHourMinor, t.currencyCode, "fr") : <span className="text-slate-400">Non proposé</span>}
        {canEdit && t.active && <button type="button" className="ml-2 text-brand-700 underline" onClick={() => setEdit(true)}>Modifier</button>}
      </span>
    );
  }
  return (
    <form className="flex items-center gap-1" onSubmit={(e) => { e.preventDefault(); const n = Number(value || 0); onSave(n > 0 ? Math.round(n * factor) : null); setEdit(false); }}>
      <input className="input w-24 py-1" type="number" min={0} step="any" value={value} onChange={(e) => setValue(e.target.value)} autoFocus />
      <button className="text-brand-700 underline">OK</button>
    </form>
  );
}

export function AdminMobilityTariffs() {
  const { user } = useAuth();
  const countries = useCountries();
  const [country, setCountry] = useState("CM");
  const cities = useCities(country);
  const [rows, setRows] = useState<TariffRow[] | null>(null);
  const [form, setForm] = useState({ cityId: "", service: "flash" as Service, vehicleType: "moto" as Vehicle, base: "", perKm: "", min: "", perHour: "", minKm: "", fee: "0" });
  const action = useAction();
  const canEdit = user?.permissions.includes("finance.manage");
  const currency = countries.find((c) => c.code === country)?.currencyCode ?? "XAF";
  const factor = ["XAF", "XOF", "GNF", "RWF"].includes(currency) ? 1 : 100;

  const load = useCallback(() => { setRows(null); api.get<{ tariffs: TariffRow[] }>(`/admin/mobility/tariffs?country=${country}`).then((r) => setRows(r.tariffs)); }, [country]);
  useEffect(load, [load]);
  const act = (fn: () => Promise<unknown>, ok: string) => action.run(fn, ok).then((r) => { if (r) load(); return r; });

  return (
    <>
      <PageTitle sub="Prix = prise en charge + prix au kilomètre, jamais en dessous du prix minimum. Une course plus courte que la distance minimale est refusée. GO à la durée : heures × prix par heure ; l'option s'active dès qu'un prix par heure est saisi. Un tarif propre à une ville remplace le tarif national.">Tarifs DELIVERY et GO</PageTitle>
      <select className="input mb-4 w-64" value={country} onChange={(e) => setCountry(e.target.value)}>
        {countries.map((c) => <option key={c.code} value={c.code}>{flag(c.code)} {c.name}</option>)}
      </select>
      {action.msg && <div className="mb-4"><Alert kind={action.msg.kind}>{action.msg.text}</Alert></div>}
      {!rows ? <Spinner /> : (
        <div className="card overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-ivory text-left text-xs uppercase tracking-wide text-slate-500">
              <tr><th className="px-3 py-2">Service</th><th className="px-3 py-2">Véhicule</th><th className="px-3 py-2">Zone</th><th className="px-3 py-2">Prise en charge</th><th className="px-3 py-2">Par km</th><th className="px-3 py-2">Prix minimum</th><th className="px-3 py-2">Distance min.</th><th className="px-3 py-2">Par heure (GO)</th><th className="px-3 py-2">Part NOHIVO</th><th className="px-3 py-2">Statut</th>{canEdit && <th />}</tr>
            </thead>
            <tbody>
              {rows.length === 0 && <tr><td colSpan={11} className="px-3 py-3 text-slate-500">Aucun tarif : le service n'est pas proposé dans ce pays.</td></tr>}
              {rows.map((t) => (
                <tr key={t.id} className={`border-t border-slate-100 ${t.active ? "" : "text-slate-400"}`}>
                  <td className="px-3 py-2 font-medium">{serviceName(t.service)}</td>
                  <td className="px-3 py-2">{vehicleLabel(t.vehicleType, "fr")}</td>
                  <td className="px-3 py-2">{t.cityName ?? "Tout le pays"}</td>
                  <td className="px-3 py-2">{formatMoney(t.baseMinor, t.currencyCode, "fr")}</td>
                  <td className="px-3 py-2">{formatMoney(t.perKmMinor, t.currencyCode, "fr")}</td>
                  <td className="px-3 py-2">{formatMoney(t.minMinor, t.currencyCode, "fr")}</td>
                  <td className="px-3 py-2"><MinDistance t={t} canEdit={!!canEdit} onSave={(minDistanceM) => act(() => api.patch(`/admin/mobility/tariffs/${t.id}`, { minDistanceM }), "Distance minimale enregistrée.")} /></td>
                  <td className="px-3 py-2"><HourPrice t={t} factor={factor} canEdit={!!canEdit} onSave={(perHourMinor) => act(() => api.patch(`/admin/mobility/tariffs/${t.id}`, { perHourMinor }), "Prix par heure enregistré.")} /></td>
                  <td className="px-3 py-2">{(t.feeBp / 100).toFixed(1)} %</td>
                  <td className="px-3 py-2">{t.active ? "Actif" : "Inactif"}</td>
                  {canEdit && <td className="px-3 py-2 text-right"><button className="text-brand-700 underline" onClick={() => act(() => api.patch(`/admin/mobility/tariffs/${t.id}`, { active: !t.active }), "Tarif mis à jour.")}>{t.active ? "Désactiver" : "Activer"}</button></td>}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {canEdit && (
        <form className="card mt-6 grid gap-2 p-4 md:grid-cols-4"
          onSubmit={async (e) => {
            e.preventDefault();
            const ok = await act(() => api.post("/admin/mobility/tariffs", {
              countryCode: country, cityId: form.cityId || null, service: form.service, vehicleType: form.vehicleType,
              baseMinor: Math.round(Number(form.base || 0) * factor), perKmMinor: Math.round(Number(form.perKm || 0) * factor),
              minMinor: Math.round(Number(form.min || 0) * factor), feeBp: Math.round(Number(form.fee || 0) * 100),
              perHourMinor: form.service === "go" && Number(form.perHour) > 0 ? Math.round(Number(form.perHour) * factor) : null,
              minDistanceM: Math.round(Number(form.minKm || 0) * 1000),
            }), "Tarif enregistré. Il remplace l'ancien tarif de la même zone.");
            if (ok) setForm({ ...form, base: "", perKm: "", min: "", perHour: "", minKm: "" });
          }}>
          <h2 className="font-display text-lg font-bold text-ink md:col-span-4">Nouveau tarif ({currency})</h2>
          <select className="input" value={form.service} onChange={(e) => setForm({ ...form, service: e.target.value as Service })}>
            <option value="flash">NOHIVO DELIVERY</option><option value="go">NOHIVO GO</option>
          </select>
          <select className="input" value={form.vehicleType} onChange={(e) => setForm({ ...form, vehicleType: e.target.value as Vehicle })}>
            {(["moto", "car", "tricycle", "van"] as const).map((v) => <option key={v} value={v}>{vehicleLabel(v, "fr")}</option>)}
          </select>
          <select className="input md:col-span-2" value={form.cityId} onChange={(e) => setForm({ ...form, cityId: e.target.value })}>
            <option value="">Tout le pays</option>{cities.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
          <input className="input" type="number" min={0} step="any" required placeholder="Prise en charge" value={form.base} onChange={(e) => setForm({ ...form, base: e.target.value })} />
          <input className="input" type="number" min={0} step="any" required placeholder="Prix par km" value={form.perKm} onChange={(e) => setForm({ ...form, perKm: e.target.value })} />
          <input className="input" type="number" min={0} step="any" required placeholder="Prix minimum" value={form.min} onChange={(e) => setForm({ ...form, min: e.target.value })} />
          <input className="input" type="number" min={0} max={50} step="0.1" required placeholder="Part NOHIVO (%)" value={form.fee} onChange={(e) => setForm({ ...form, fee: e.target.value })} />
          <input className="input md:col-span-2" type="number" min={0} max={50} step="0.1" placeholder="Distance minimale en km (facultatif)" value={form.minKm} onChange={(e) => setForm({ ...form, minKm: e.target.value })} />
          {form.service === "go" && <input className="input md:col-span-2" type="number" min={0} step="any" placeholder="Prix par heure, course à la durée (facultatif)" value={form.perHour} onChange={(e) => setForm({ ...form, perHour: e.target.value })} />}
          <button className="btn-primary md:col-span-4">Enregistrer le tarif</button>
        </form>
      )}
    </>
  );
}

/* ---------------- Rides ---------------- */

interface AdminRide extends Ride { clientName: string; courierName: string | null; plate: string | null }
interface Totals { currencyCode: string; completed: number; volumeMinor: number; feesDueMinor: number; feesPaidMinor: number }

export function AdminRides() {
  const { user } = useAuth();
  const [status, setStatus] = useState("");
  const [service, setService] = useState("");
  const [data, setData] = useState<{ rides: AdminRide[]; totals: Totals[] } | null>(null);
  const action = useAction();
  const canManage = user?.permissions.includes("finance.manage");
  const load = useCallback(() => {
    setData(null);
    const q = new URLSearchParams();
    if (status) q.set("status", status);
    if (service) q.set("service", service);
    api.get<{ rides: AdminRide[]; totals: Totals[] }>(`/admin/mobility/rides?${q}`).then(setData);
  }, [status, service]);
  useEffect(load, [load]);

  return (
    <>
      <PageTitle sub="Suivi des livraisons et des trajets, et encaissement de la part NOHIVO due par les partenaires.">Courses DELIVERY et GO</PageTitle>
      {data && data.totals.length > 0 && (
        <div className="mb-4 grid gap-3 sm:grid-cols-4">
          {data.totals.map((t) => (
            <div key={t.currencyCode} className="contents">
              <div className="card p-4"><p className="text-xs text-slate-500">Courses terminées</p><p className="text-xl font-bold">{t.completed}</p></div>
              <div className="card p-4"><p className="text-xs text-slate-500">Volume</p><p className="text-xl font-bold">{formatMoney(t.volumeMinor, t.currencyCode, "fr")}</p></div>
              <div className="card p-4"><p className="text-xs text-slate-500">Part NOHIVO due</p><p className="text-xl font-bold text-gold-700">{formatMoney(t.feesDueMinor, t.currencyCode, "fr")}</p></div>
              <div className="card p-4"><p className="text-xs text-slate-500">Part NOHIVO encaissée</p><p className="text-xl font-bold text-brand-700">{formatMoney(t.feesPaidMinor, t.currencyCode, "fr")}</p></div>
            </div>
          ))}
        </div>
      )}
      <div className="mb-4 flex flex-wrap gap-2">
        <select className="input w-56" value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="">Tous les statuts</option>
          <option value="requested">En attente d'un partenaire</option>
          <option value="accepted">Acceptées</option>
          <option value="in_progress">En cours</option>
          <option value="completed">Terminées</option>
          <option value="cancelled">Annulées</option>
          <option value="fee_due">Part NOHIVO à encaisser</option>
        </select>
        <select className="input w-48" value={service} onChange={(e) => setService(e.target.value)}>
          <option value="">DELIVERY et GO</option><option value="flash">NOHIVO DELIVERY</option><option value="go">NOHIVO GO</option>
        </select>
      </div>
      {action.msg && <div className="mb-4"><Alert kind={action.msg.kind}>{action.msg.text}</Alert></div>}
      {!data ? <Spinner /> : (
        <div className="card overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-ivory text-left text-xs uppercase tracking-wide text-slate-500">
              <tr><th className="px-3 py-2">Date</th><th className="px-3 py-2">Service</th><th className="px-3 py-2">Trajet</th><th className="px-3 py-2">Client</th><th className="px-3 py-2">Partenaire</th><th className="px-3 py-2">Prix</th><th className="px-3 py-2">Statut</th><th className="px-3 py-2">Part NOHIVO</th></tr>
            </thead>
            <tbody>
              {data.rides.length === 0 && <tr><td colSpan={8} className="px-3 py-3 text-slate-500">Aucune course.</td></tr>}
              {data.rides.map((r) => (
                <tr key={r.id} className="border-t border-slate-100 align-top">
                  <td className="whitespace-nowrap px-3 py-2">{formatDateTime(r.createdAt, "fr")}</td>
                  <td className="px-3 py-2">{r.service === "flash" ? "DELIVERY" : "GO"} · {vehicleLabel(r.vehicleType, "fr")}</td>
                  <td className="px-3 py-2">{r.cityName} : {rideRoute(r)}</td>
                  <td className="px-3 py-2">{r.clientName}</td>
                  <td className="px-3 py-2">{r.courierName ? `${r.courierName} (${r.plate})` : "-"}</td>
                  <td className="whitespace-nowrap px-3 py-2">{formatMoney(r.priceMinor, r.currencyCode, "fr")}
                    <span className="block text-xs text-slate-500">{r.paymentMethod === "wallet" ? `Portefeuille${r.paymentState === "refunded" ? " · remboursé" : r.paymentState === "held" ? " · conservé" : ""}` : "Espèces"}</span>
                    {canManage && r.paymentMethod === "wallet" && (r.paymentState === "held" || r.paymentState === "paid") && (
                      <button className="text-xs text-red-700 underline" onClick={() => {
                        const reason = window.prompt("Motif du remboursement (le bonus et la commission de la commande seront annulés ou repris)");
                        if (reason) action.run(() => api.post(`/admin/mobility/rides/${r.id}/refund`, { reason }), "Commande remboursée sur le portefeuille du client.").then((ok) => ok && load());
                      }}>Rembourser</button>
                    )}
                  </td>
                  <td className="px-3 py-2"><span className={`badge ${rideStatusColor(r.status)}`}>{rideStatusLabel(r.status, r.service, "fr")}</span></td>
                  <td className="whitespace-nowrap px-3 py-2">
                    {r.feeStatus ? <>{formatMoney(r.feeMinor ?? 0, r.currencyCode, "fr")} · {r.feeStatus === "due" ? "due" : r.feeStatus === "paid" ? "encaissée" : "offerte"}</> : "-"}
                    {canManage && r.feeStatus === "due" && (
                      <span className="mt-1 block space-x-2">
                        <button className="text-brand-700 underline" onClick={() => action.run(() => api.post(`/admin/mobility/rides/${r.id}/fee`, { status: "paid" }), "Part NOHIVO encaissée.").then((ok) => ok && load())}>Encaissée</button>
                        <button className="text-slate-600 underline" onClick={() => action.run(() => api.post(`/admin/mobility/rides/${r.id}/fee`, { status: "waived" }), "Part NOHIVO offerte.").then((ok) => ok && load())}>Offrir</button>
                      </span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
