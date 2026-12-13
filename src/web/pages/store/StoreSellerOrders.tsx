import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Link, useParams } from "react-router";
import { ArrowLeft, FileText } from "lucide-react";
import { Alert, Field, Spinner } from "../../components/ui";
import { api, formatMoney, toMinor } from "../../lib/api";
import { useI18n } from "../../lib/i18n";
import { formatDate, formatDateTime } from "../../lib/jobs";
import { percent, useStoreAction } from "../../lib/store";
import { ORDER_STATUS, orderStatusLabel, type StoreOrderStatus } from "../../lib/storeOrders";
import { OrderChip } from "./StoreOrders";

interface SellerOrder {
  id: string; number: string; status: StoreOrderStatus; productId: string; productName: string; variantLabel: string; variantId: string; quantity: number;
  itemsMinor: number; commissionBp: number; commissionMinor: number; sellerMinor: number; currency: string; deliveryCity: string; carrierKind: string | null;
  carrierName: string | null; trackingRef: string | null; sellerInvoiceNumber: string | null; refusalReason: string | null; cancelReason: string | null;
  createdAt: string; receivedAt: string | null; payoutDueAt: string | null; closedAt: string | null;
}

interface Dashboard {
  byStatus: { status: StoreOrderStatus; n: number }[];
  money: { currency: string; revenueMinor: number; sales: number; commissionMinor: number; netMinor: number; pendingMinor: number; paidMinor: number }[];
  stock: { inStock: number; outOfStock: number; low: number };
}

/** Seller dashboard: revenue, sales, orders by status, NOHIVO commission, net revenue, payouts and stock. */
export function SellerDashboard() {
  const { lang } = useI18n();
  const l = (fr: string, en: string) => (lang === "en" ? en : fr);
  const [d, setD] = useState<Dashboard | null>(null);
  useEffect(() => { api.get<Dashboard>("/me/store/orders/dashboard").then(setD).catch(() => setD(null)); }, []);
  if (!d) return null;
  const count = (s: StoreOrderStatus[]) => d.byStatus.filter((x) => s.includes(x.status)).reduce((a, b) => a + b.n, 0);
  const m = d.money[0];
  const cur = m?.currency ?? "XAF";
  const tile = (label: string, value: string | number, tone = "text-ink") => (
    <div className="rounded-2xl border border-slate-200 bg-white p-3"><p className={`font-display text-lg font-bold ${tone}`}>{value}</p><p className="text-xs text-slate-500">{label}</p></div>
  );
  return (
    <section className="card space-y-3 p-5">
      <div className="flex items-center justify-between gap-2">
        <h2 className="font-display text-lg font-bold text-ink">{l("Tableau de bord", "Dashboard")}</h2>
        <Link to="/store/vendeur/commandes" className="text-sm font-semibold text-brand-700">{l("Commandes", "Orders")}</Link>
      </div>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {tile(l("Chiffre d'affaires", "Revenue"), formatMoney(m?.revenueMinor ?? 0, cur, lang))}
        {tile(l("Ventes", "Sales"), m?.sales ?? 0)}
        {tile(l("Commission NOHIVO", "NOHIVO commission"), formatMoney(m?.commissionMinor ?? 0, cur, lang))}
        {tile(l("Revenus nets", "Net revenue"), formatMoney(m?.netMinor ?? 0, cur, lang), "text-emerald-700")}
        {tile(l("Paiements en attente", "Pending payouts"), formatMoney(m?.pendingMinor ?? 0, cur, lang))}
        {tile(l("Paiements effectués", "Payouts made"), formatMoney(m?.paidMinor ?? 0, cur, lang))}
        {tile(l("Produits en stock", "In stock"), d.stock?.inStock ?? 0)}
        {tile(l("En rupture", "Out of stock"), d.stock?.outOfStock ?? 0, (d.stock?.outOfStock ?? 0) > 0 ? "text-red-700" : "text-ink")}
      </div>
      <div className="flex flex-wrap gap-2 text-xs">
        {(["paid", "confirmed", "prepared", "shipping", "received", "cancelled"] as StoreOrderStatus[]).map((s) => (
          <span key={s} className={`rounded-full px-2.5 py-1 font-semibold ${ORDER_STATUS[s].tone}`}>{orderStatusLabel(s, lang)} · {count(s === "shipping" ? ["invoiced", "shipping"] : s === "received" ? ["delivered", "received", "closed"] : [s])}</span>
        ))}
      </div>
    </section>
  );
}

export function StoreSellerOrdersPage() {
  const { lang } = useI18n();
  const l = (fr: string, en: string) => (lang === "en" ? en : fr);
  const [orders, setOrders] = useState<SellerOrder[] | null>(null);
  useEffect(() => { api.get<{ orders: SellerOrder[] }>("/me/store/orders").then((r) => setOrders(r.orders)).catch(() => setOrders([])); }, []);
  if (!orders) return <Spinner />;
  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <Link to="/store/boutique-vendeur" className="inline-flex items-center gap-1 text-sm font-semibold text-brand-700"><ArrowLeft className="h-4 w-4" aria-hidden="true" />{l("Espace vendeur", "Seller space")}</Link>
      <h1 className="font-display text-2xl font-bold text-ink">{l("Commandes", "Orders")}</h1>
      {orders.length === 0 ? <p className="card p-8 text-center text-slate-600">{l("Aucune commande pour l'instant.", "No order yet.")}</p> : (
        <ul className="space-y-2">
          {orders.map((o) => (
            <li key={o.id}>
              <Link to={`/store/vendeur/commandes/${o.id}`} className="card flex items-center justify-between gap-3 p-3">
                <span className="min-w-0">
                  <span className="block truncate font-semibold text-ink">{o.productName}{o.quantity > 1 ? ` × ${o.quantity}` : ""}</span>
                  <span className="block text-xs text-slate-500">{o.number} · {o.variantLabel} · {formatDate(o.createdAt, lang)} · {l("vous recevez", "you receive")} {formatMoney(o.sellerMinor, o.currency, lang)}</span>
                </span>
                <OrderChip status={o.status} />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function StoreSellerOrderPage() {
  const { id } = useParams();
  const { lang } = useI18n();
  const l = (fr: string, en: string) => (lang === "en" ? en : fr);
  const action = useStoreAction();
  const [d, setD] = useState<{ order: SellerOrder; events: { status: StoreOrderStatus; note: string | null; createdAt: string }[];
    serials: { id: string; kind: string; value: string; status: string }[]; availableSerials: { id: string; kind: string; value: string }[] } | null>(null);
  const load = useCallback(() => api.get<NonNullable<typeof d>>(`/me/store/orders/${id}`).then(setD), [id]);
  useEffect(() => { load(); }, [load]);
  const [reason, setReason] = useState("");
  const [inv, setInv] = useState({ number: "", date: new Date().toISOString().slice(0, 10), amount: "" });
  const [file, setFile] = useState<File | null>(null);
  const [picked, setPicked] = useState<string[]>([]);
  if (!d) return <Spinner />;
  const o = d.order;
  const prepare = (e: FormEvent) => {
    e.preventDefault();
    if (!file) return;
    const form = new FormData();
    form.set("file", file);
    form.set("number", inv.number);
    form.set("date", inv.date);
    form.set("amountMinor", String(toMinor(Number(inv.amount.replace(",", ".")), o.currency)));
    form.set("serialIds", picked.join(","));
    action.run(() => api.post(`/me/store/orders/${o.id}/prepare`, form).then(load));
  };
  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <Link to="/store/vendeur/commandes" className="inline-flex items-center gap-1 text-sm font-semibold text-brand-700"><ArrowLeft className="h-4 w-4" aria-hidden="true" />{l("Commandes", "Orders")}</Link>
      <div className="card space-y-2 p-5">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <p className="text-xs text-slate-500">{o.number} · {formatDateTime(o.createdAt, lang)} · {l("livraison à", "delivery to")} {o.deliveryCity}</p>
            <h1 className="font-display text-xl font-bold text-ink">{o.productName}</h1>
            <p className="text-sm text-slate-600">{o.variantLabel} × {o.quantity}</p>
          </div>
          <OrderChip status={o.status} />
        </div>
        <div className="space-y-1 border-t border-slate-100 pt-2 text-sm">
          <div className="flex justify-between"><span className="text-slate-600">{l("Prix de vente", "Sale price")}</span><span>{formatMoney(o.itemsMinor, o.currency, lang)}</span></div>
          <div className="flex justify-between"><span className="text-slate-600">{l("Commission NOHIVO", "NOHIVO commission")} ({percent(o.commissionBp)} %)</span><span>− {formatMoney(o.commissionMinor, o.currency, lang)}</span></div>
          <div className="flex justify-between font-semibold"><span>{l("Vous recevez", "You receive")}</span><span>{formatMoney(o.sellerMinor, o.currency, lang)}</span></div>
          {o.payoutDueAt && o.status === "received" && <p className="text-xs text-slate-500">{l("Paiement prévu après le délai de retour, le", "Payout planned after the return period, on")} {formatDate(o.payoutDueAt, lang)}</p>}
        </div>
      </div>
      {action.msg && <Alert kind={action.msg.kind}>{action.msg.text}</Alert>}
      {o.status === "paid" && (
        <div className="card space-y-3 p-5">
          <button className="btn-primary w-full" disabled={action.busy} onClick={() => action.run(() => api.post(`/me/store/orders/${o.id}/confirm`).then(load))}>{l("Confirmer la disponibilité", "Confirm availability")}</button>
          <Field label={l("Raison du refus", "Reason for refusing")}><input className="input" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} /></Field>
          <button className="btn-outline w-full text-red-700" disabled={action.busy || reason.trim().length < 3}
            onClick={() => action.run(() => api.post(`/me/store/orders/${o.id}/refuse`, { reason: reason.trim() }).then(load))}>{l("Refuser (le client est remboursé)", "Refuse (the client is refunded)")}</button>
        </div>
      )}
      {o.status === "confirmed" && (
        <form onSubmit={prepare} className="card space-y-3 p-5">
          <h2 className="font-display text-lg font-bold text-ink">{l("Produit préparé : votre facture à NOHIVO", "Product prepared: your invoice to NOHIVO")}</h2>
          {d.availableSerials.length > 0 && (
            <div className="space-y-1">
              <p className="text-sm font-semibold text-ink">{l(`Choisissez ${o.quantity} numéro(s) de l'appareil remis`, `Pick ${o.quantity} number(s) of the device handed over`)}</p>
              <div className="flex flex-wrap gap-1.5">
                {d.availableSerials.map((s) => (
                  <label key={s.id} className={`cursor-pointer rounded-full border px-2.5 py-1 font-mono text-xs ${picked.includes(s.id) ? "border-ink bg-ink text-white" : "border-slate-200"}`}>
                    <input type="checkbox" className="hidden" checked={picked.includes(s.id)} onChange={(e) => setPicked((p) => e.target.checked ? [...p, s.id] : p.filter((x) => x !== s.id))} />
                    {s.value}
                  </label>
                ))}
              </div>
            </div>
          )}
          <div className="grid gap-3 sm:grid-cols-3">
            <Field label={l("N° de facture", "Invoice no.")}><input className="input" required value={inv.number} onChange={(e) => setInv({ ...inv, number: e.target.value })} maxLength={60} /></Field>
            <Field label={l("Date", "Date")}><input className="input" type="date" required value={inv.date} onChange={(e) => setInv({ ...inv, date: e.target.value })} /></Field>
            <Field label={l("Montant", "Amount")}><input className="input" inputMode="decimal" required value={inv.amount} onChange={(e) => setInv({ ...inv, amount: e.target.value })} /></Field>
          </div>
          <Field label={l("Facture (PDF ou photo)", "Invoice (PDF or photo)")}><input type="file" accept="application/pdf,image/jpeg,image/png" required onChange={(e) => setFile(e.target.files?.[0] ?? null)} /></Field>
          <button className="btn-primary w-full" disabled={action.busy || !file}>{l("Envoyer à NOHIVO", "Send to NOHIVO")}</button>
        </form>
      )}
      {o.sellerInvoiceNumber && (
        <a href={`/api/v1/me/store/orders/${o.id}/seller-invoice`} target="_blank" rel="noreferrer" className="btn-outline"><FileText className="h-4 w-4" aria-hidden="true" />{l("Ma facture", "My invoice")} {o.sellerInvoiceNumber}</a>
      )}
      {d.serials.length > 0 && <p className="card p-4 font-mono text-xs text-slate-600">{d.serials.map((s) => `${s.kind.toUpperCase()} ${s.value} (${s.status})`).join(" · ")}</p>}
      {o.carrierName && <p className="card p-4 text-sm">{l("Livraison", "Delivery")} : {o.carrierName}{o.trackingRef ? ` · ${o.trackingRef}` : ""}</p>}
      {(o.refusalReason || o.cancelReason) && <Alert kind="info">{o.refusalReason || o.cancelReason}</Alert>}
      <ol className="card space-y-2 p-5 text-sm">
        {d.events.map((e, i) => (
          <li key={i} className="flex flex-wrap gap-2"><span className="text-xs text-slate-500">{formatDateTime(e.createdAt, lang)}</span>
            <span className="font-semibold text-ink">{orderStatusLabel(e.status, lang)}</span>{e.note && <span className="text-slate-600">{e.note}</span>}</li>
        ))}
      </ol>
    </div>
  );
}
