import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router";
import { FileText, KeyRound, ShieldCheck, Truck } from "lucide-react";
import { Alert, Field, Spinner } from "../../components/ui";
import { PhoneInput } from "../../components/PhoneInput";
import { api, fileUrl, formatMoney } from "../../lib/api";
import { useAuth } from "../../lib/auth";
import { useI18n } from "../../lib/i18n";
import { formatDate, formatDateTime } from "../../lib/jobs";
import { flag, useCountries } from "../../lib/ref";
import { useStoreAction } from "../../lib/store";
import { OrderAfterSales } from "./StoreAfterSales";
import { OrderBasketDelivery } from "../lingerie/Basket";
import { ORDER_STATUS, orderStatusLabel, type ClientOrder, type StoreOrderStatus } from "../../lib/storeOrders";
import { readZone, zoneForOrder } from "../../lib/storeZone";
import { PayChoice, payReady, useMomoPay, usePayState, useWalletInfo } from "../../components/PayChoice";

interface Quote {
  currency: string; unitPriceMinor: number; itemsMinor: number; deliveryMinor: number | null; totalMinor: number | null; available: number; sameCountry?: boolean; needsDeliveryQuote?: boolean;
  walletMinor: number; variantLabel: string; productName: string;
}

interface DeliveryQuote {
  id: string; state: "pending" | "quoted" | "expired" | "ordered" | "cancelled"; quantity: number; feeMinor: number | null; currency: string;
  adminNote: string | null; productName: string; unitPriceMinor: number; photoKey: string | null;
}

export function OrderChip({ status }: { status: StoreOrderStatus }) {
  const { lang } = useI18n();
  const s = ORDER_STATUS[status];
  return <span className={`inline-flex rounded-full px-2.5 py-1 text-xs font-bold ${s.tone}`}>{lang === "en" ? s.en : s.fr}</span>;
}

/** Checkout: delivery address, amounts (price, delivery fee, total) and payment with the NOHIVO wallet. */
export function StoreCheckoutPage() {
  const { lang } = useI18n();
  const l = (fr: string, en: string) => (lang === "en" ? en : fr);
  const { user, loading } = useAuth();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const variantId = params.get("variante") ?? "";
  const countries = useCountries();
  const action = useStoreAction();
  const [qty, setQty] = useState(1);
  const [f, setF] = useState({ name: "", phone: "", country: "", city: "", address: "", note: "" });
  const [quote, setQuote] = useState<Quote | null>(null);
  // Mobile Money first, the wallet when it holds enough (Romaric, 2026-12-20).
  const pay = usePayState("momo");
  const { info: walletInfo } = useWalletInfo(!!user);
  const momo = useMomoPay();
  useEffect(() => {
    if (user) setF((p) => ({ ...p, name: p.name || `${user.firstName} ${user.lastName}`.trim(), phone: p.phone || user.phone || "", country: p.country || user.countryCode }));
  }, [user]);
  useEffect(() => {
    if (!user || !variantId || !f.country || f.city.trim().length < 2) return;
    const t = setTimeout(() => api.get<Quote>(`/store/orders/quote?variantId=${variantId}&quantity=${qty}&country=${f.country}&city=${encodeURIComponent(f.city.trim())}`)
      .then(setQuote).catch(() => setQuote(null)), 300);
    return () => clearTimeout(t);
  }, [user, variantId, qty, f.country, f.city]);
  if (loading) return <Spinner />;
  if (!user) return <div className="card p-6 text-center"><Link to={`/connexion?next=${encodeURIComponent(`/boutique/commande?variante=${variantId}`)}`} className="btn-primary inline-flex">{l("Se connecter pour commander", "Sign in to order")}</Link></div>;
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF((p) => ({ ...p, [k]: e.target.value }));
  const enough = !!quote && quote.totalMinor !== null && payReady(pay.method, pay.momo, quote.totalMinor,
    walletInfo ? { ...walletInfo, totalMinor: quote.walletMinor } : null);
  const askPrice = !!quote?.needsDeliveryQuote;
  const submit = (e: FormEvent) => {
    e.preventDefault();
    // From another country the administration sets the delivery price first; nothing is paid yet.
    if (askPrice) {
      action.run(() => api.post("/store/orders/delivery-quotes", {
        variantId, quantity: qty, deliveryName: f.name, deliveryPhone: f.phone, deliveryCountry: f.country, deliveryCity: f.city,
        deliveryAddress: f.address, deliveryNote: f.note || undefined, zone: zoneForOrder(readZone(), user.countryCode),
      }).then(() => navigate("/boutique/commandes", { replace: true })));
      return;
    }
    const order = () => api.post<{ id: string }>("/store/orders", {
      variantId, quantity: qty, deliveryName: f.name, deliveryPhone: f.phone, deliveryCountry: f.country, deliveryCity: f.city,
      deliveryAddress: f.address, deliveryNote: f.note || undefined,
      // The zone chosen in the Boutique: only the suppliers there are called.
      zone: zoneForOrder(readZone(), user.countryCode),
    }).then((r) => navigate(`/boutique/commandes/${r.id}`, { replace: true }));
    // Mobile Money: the amount arrives on the wallet, then the order is paid from it at once.
    action.run(() => (pay.method === "momo" && quote?.totalMinor ? momo.run(quote.totalMinor, pay.momo, order) : order()));
  };
  return (
    <form onSubmit={submit} className="mx-auto max-w-xl space-y-5">
      <h1 className="font-display text-2xl font-bold text-ink">{l("Commander", "Checkout")}</h1>
      {quote && (
        <div className="card p-4">
          <p className="font-semibold text-ink">{quote.productName}</p>
          <p className="text-sm text-slate-600">{quote.variantLabel}</p>
          <div className="mt-3 flex items-center gap-3">
            <span className="text-sm text-slate-600">{l("Quantité", "Quantity")}</span>
            <select className="input w-20 py-1.5" value={qty} onChange={(e) => setQty(Number(e.target.value))}>
              {Array.from({ length: Math.min(10, Math.max(1, quote.available)) }, (_, i) => i + 1).map((n) => <option key={n} value={n}>{n}</option>)}
            </select>
          </div>
        </div>
      )}
      <section className="card space-y-3 p-5">
        <h2 className="font-display text-lg font-bold text-ink">{l("Livraison", "Delivery")}</h2>
        <Field label={l("Nom du destinataire", "Recipient's name")}><input className="input" required value={f.name} onChange={set("name")} maxLength={160} /></Field>
        <Field label={l("Téléphone", "Phone")}><PhoneInput value={f.phone} onChange={(v) => setF((p) => ({ ...p, phone: v }))} country={f.country || undefined} required /></Field>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label={l("Pays", "Country")}>
            <select className="input" required value={f.country} onChange={set("country")}>
              <option value="">—</option>
              {countries.map((c) => <option key={c.code} value={c.code}>{flag(c.code)} {c.name}</option>)}
            </select>
          </Field>
          <Field label={l("Ville", "City")}><input className="input" required value={f.city} onChange={set("city")} maxLength={120} /></Field>
        </div>
        <Field label={l("Adresse précise", "Exact address")}><input className="input" required value={f.address} onChange={set("address")} maxLength={255} /></Field>
        <Field label={l("Indications pour le livreur", "Notes for the courier")}><input className="input" value={f.note} onChange={set("note")} maxLength={500} /></Field>
      </section>
      {quote && (
        <section className="card space-y-2 p-5 text-sm">
          <div className="flex justify-between"><span className="text-slate-600">{l("Produit", "Product")}</span><span className="font-semibold">{formatMoney(quote.itemsMinor, quote.currency, lang)}</span></div>
          <div className="flex justify-between"><span className="text-slate-600">{l("Livraison", "Delivery")}</span>
            {quote.needsDeliveryQuote
              ? <span className="font-semibold text-gold-700">{l("Prix fixé par NOHIVO", "Price set by NOHIVO")}</span>
              : <span className="font-semibold text-emerald-700">{!quote.deliveryMinor ? (quote.sameCountry ? l("Gratuite", "Free") : l("Offerte par NOHIVO", "Free, paid by NOHIVO")) : formatMoney(quote.deliveryMinor, quote.currency, lang)}</span>}</div>
          <div className="flex justify-between border-t border-slate-100 pt-2 text-base"><span className="font-semibold">{l("Total", "Total")}</span>
            <span className="font-display font-bold">{quote.totalMinor === null ? "—" : formatMoney(quote.totalMinor, quote.currency, lang)}</span></div>
        </section>
      )}
      {quote && !quote.needsDeliveryQuote && (
        <section className="card p-5">
          <PayChoice methods={["momo", "wallet"]} method={pay.method} onMethod={pay.setMethod} momo={pay.momo} onMomo={pay.setMomo}
            amountMinor={quote.totalMinor} wallet={walletInfo ? { ...walletInfo, totalMinor: quote.walletMinor } : null} />
        </section>
      )}
      {momo.element}
      {action.msg && <Alert kind={action.msg.kind}>{action.msg.text}</Alert>}
      <button className="btn-primary w-full py-3 text-base" disabled={action.busy || momo.waiting || (!askPrice && !enough) || !quote}>
        {askPrice ? l("Demander le prix de livraison", "Ask for the delivery price") : quote?.totalMinor != null ? l(`Payer ${formatMoney(quote.totalMinor, quote.currency, lang)}`, `Pay ${formatMoney(quote.totalMinor, quote.currency, lang)}`) : l("Payer", "Pay")}
      </button>
    </form>
  );
}

export function StoreMyOrdersPage() {
  const { lang } = useI18n();
  const l = (fr: string, en: string) => (lang === "en" ? en : fr);
  const [orders, setOrders] = useState<ClientOrder[] | null>(null);
  const [quotes, setQuotes] = useState<DeliveryQuote[]>([]);
  const navigate = useNavigate();
  const action = useStoreAction();
  const loadQuotes = useCallback(() => { api.get<{ quotes: DeliveryQuote[] }>("/store/orders/delivery-quotes").then((r) => setQuotes(r.quotes)).catch(() => setQuotes([])); }, []);
  useEffect(() => { api.get<{ orders: ClientOrder[] }>("/store/orders").then((r) => setOrders(r.orders)).catch(() => setOrders([])); loadQuotes(); }, [loadQuotes]);
  if (!orders) return <Spinner />;
  const open = quotes.filter((q) => q.state === "pending" || q.state === "quoted" || q.state === "expired");
  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <div className="flex items-center justify-between gap-2">
        <h1 className="font-display text-2xl font-bold text-ink">{l("Mes commandes", "My orders")}</h1>
        <span className="flex gap-4">
          <Link to="/boutique/favoris" className="text-sm font-semibold text-brand-700">{l("Favoris", "Wishlist")}</Link>
          <Link to="/boutique/sav" className="text-sm font-semibold text-brand-700">{l("SAV", "After-sales")}</Link>
          <Link to="/boutique/echelonne" className="text-sm font-semibold text-brand-700">{l("Paiements échelonnés", "Instalments")}</Link>
          <Link to="/boutique/garanties" className="inline-flex items-center gap-1 text-sm font-semibold text-brand-700"><ShieldCheck className="h-4 w-4" aria-hidden="true" />{l("Mes garanties", "My warranties")}</Link>
        </span>
      </div>
      {open.length > 0 && (
        <section className="space-y-2">
          <h2 className="font-semibold text-ink">{l("Prix de livraison", "Delivery prices")}</h2>
          {action.msg && <Alert kind={action.msg.kind}>{action.msg.text}</Alert>}
          {open.map((q) => (
            <div key={q.id} className="card flex flex-wrap items-center gap-3 p-3">
              <span className="h-14 w-14 shrink-0 overflow-hidden rounded-xl bg-white">{q.photoKey && <img src={fileUrl(q.photoKey)!} alt="" className="h-full w-full object-contain" />}</span>
              <span className="min-w-0 flex-1 text-sm">
                <span className="block truncate font-semibold text-ink">{q.productName}{q.quantity > 1 ? ` × ${q.quantity}` : ""}</span>
                {q.state === "pending" && <span className="block text-slate-500">{l("NOHIVO fixe le prix de livraison", "NOHIVO is setting the delivery price")}</span>}
                {q.state === "expired" && <span className="block text-slate-500">{l("Prix expiré", "Price expired")}</span>}
                {q.state === "quoted" && q.feeMinor != null && (
                  <span className="block text-slate-600">{l("Livraison", "Delivery")} {formatMoney(q.feeMinor, q.currency, lang)} · {l("Total", "Total")} <b>{formatMoney(q.unitPriceMinor * q.quantity + q.feeMinor, q.currency, lang)}</b>
                    {q.adminNote && <span className="block text-xs">{q.adminNote}</span>}</span>
                )}
              </span>
              <span className="flex gap-2">
                {q.state === "quoted" && (
                  <button className="btn-primary px-3 py-1.5" disabled={action.busy}
                    onClick={() => action.run(() => api.post<{ id: string }>(`/store/orders/delivery-quotes/${q.id}/accept`).then((r) => navigate(`/boutique/commandes/${r.id}`)))}>{l("Payer", "Pay")}</button>
                )}
                {(q.state === "pending" || q.state === "quoted") && (
                  <button className="btn-outline px-3 py-1.5" disabled={action.busy}
                    onClick={() => action.run(() => api.post(`/store/orders/delivery-quotes/${q.id}/cancel`).then(loadQuotes))}>{l("Annuler", "Cancel")}</button>
                )}
              </span>
            </div>
          ))}
        </section>
      )}
      {orders.length === 0 ? <p className="card p-8 text-center text-slate-600">{l("Aucune commande.", "No order yet.")}</p> : (
        <ul className="space-y-2">
          {orders.map((o) => (
            <li key={o.id}>
              <Link to={`/boutique/commandes/${o.id}`} className="card flex items-center gap-3 p-3">
                <span className="h-14 w-14 shrink-0 overflow-hidden rounded-xl bg-white">{o.photoKey && <img src={fileUrl(o.photoKey)!} alt="" className="h-full w-full object-contain" />}</span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-semibold text-ink">{o.productName}</span>
                  <span className="block text-xs text-slate-500">{o.number} · {formatDate(o.createdAt, lang)} · {formatMoney(o.totalMinor, o.currency, lang)}</span>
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

export function StoreOrderPage() {
  const { id } = useParams();
  const { lang } = useI18n();
  const l = (fr: string, en: string) => (lang === "en" ? en : fr);
  const action = useStoreAction();
  const [d, setD] = useState<{ order: ClientOrder; events: { status: StoreOrderStatus; note: string | null; createdAt: string }[]; serials: { kind: string; value: string }[] } | null>(null);
  const load = useCallback(() => api.get<NonNullable<typeof d>>(`/store/orders/${id}`).then(setD), [id]);
  useEffect(() => { load(); }, [load]);
  if (!d) return <Spinner />;
  const o = d.order;
  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <Link to="/boutique/commandes" className="text-sm font-semibold text-brand-700">{l("Mes commandes", "My orders")}</Link>
      <div className="card space-y-3 p-5">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <p className="text-xs text-slate-500">{o.number} · {formatDateTime(o.createdAt, lang)}</p>
            <h1 className="font-display text-xl font-bold text-ink"><Link to={`/boutique/produit/${o.productId}`}>{o.productName}</Link></h1>
            <p className="text-sm text-slate-600">{o.variantLabel}{o.quantity > 1 ? ` × ${o.quantity}` : ""} · NOHIVO</p>
          </div>
          <OrderChip status={o.status} />
        </div>
        <div className="space-y-1 border-t border-slate-100 pt-3 text-sm">
          <div className="flex justify-between"><span className="text-slate-600">{l("Produit", "Product")}</span><span>{formatMoney(o.itemsMinor, o.currency, lang)}</span></div>
          <div className="flex justify-between"><span className="text-slate-600">{l("Livraison", "Delivery")}</span><span>{o.deliveryMinor ? formatMoney(o.deliveryMinor, o.currency, lang) : l("Offerte", "Free")}</span></div>
          <div className="flex justify-between font-semibold"><span>{o.installmentPlanId ? l("Prix total", "Total price") : l("Total payé", "Total paid")}</span><span>{formatMoney(o.totalMinor, o.currency, lang)}</span></div>
        </div>
        {o.installmentPlanId && (
          <Link to={`/boutique/echelonne/${o.installmentPlanId}`} className="block rounded-xl bg-gold-50 p-3 text-sm font-semibold text-ink">
            {l("Payée en plusieurs fois : voir l'échéancier et payer la prochaine tranche", "Paid in instalments: see the schedule and pay the next one")}
          </Link>
        )}
        {o.status === "cancelled" && (o.refusalReason || o.cancelReason) && <Alert kind="info">{o.refusalReason || o.cancelReason}</Alert>}
      </div>
      <OrderBasketDelivery orderId={o.id} onPaid={() => void load()} />
      {o.handoverCode && (
        <div className="card flex items-center gap-4 border-gold-300 bg-gold-50 p-5">
          <KeyRound className="h-8 w-8 shrink-0 text-gold-600" aria-hidden="true" />
          <div>
            <p className="text-sm text-slate-700">{l("Code de remise à donner au livreur", "Handover code to give the courier")}</p>
            <p className="font-mono text-3xl font-bold tracking-[0.3em] text-ink">{o.handoverCode}</p>
          </div>
        </div>
      )}
      {o.status === "shipping" && (
        <div className="card flex items-center gap-3 p-4 text-sm">
          <Truck className="h-5 w-5 text-slate-500" aria-hidden="true" />
          <span>{o.carrierName}{o.carrierPhone ? ` · ${o.carrierPhone}` : ""}{o.trackingRef ? ` · ${o.trackingRef}` : ""}</span>
        </div>
      )}
      {action.msg && <Alert kind={action.msg.kind}>{action.msg.text}</Alert>}
      <div className="flex flex-wrap gap-2">
        {o.invoiceNumber && (
          <a href={`/api/v1/store/orders/${o.id}/invoice`} target="_blank" rel="noreferrer" className="btn-outline"><FileText className="h-4 w-4" aria-hidden="true" />{l("Facture", "Invoice")} {o.invoiceNumber}</a>
        )}
        {(o.status === "shipping" || o.status === "delivered") && (
          <button className="btn-primary" disabled={action.busy} onClick={() => action.run(() => api.post(`/store/orders/${o.id}/received`).then(load))}>{l("J'ai reçu mon appareil", "I received my device")}</button>
        )}
        {(o.status === "paid" || o.status === "confirmed") && (
          <button className="btn-outline text-red-700" disabled={action.busy} onClick={() => action.run(() => api.post(`/store/orders/${o.id}/cancel`, {}).then(load), l("Commande annulée, montant remboursé sur le portefeuille.", "Order cancelled, amount refunded to the wallet."))}>
            {l("Annuler la commande", "Cancel the order")}
          </button>
        )}
      </div>
      {d.serials.length > 0 && (
        <div className="card p-4 text-sm"><p className="font-semibold text-ink">{l("Votre appareil", "Your device")}</p>
          {d.serials.map((s) => <p key={s.value} className="font-mono text-slate-700">{s.kind === "imei" ? "IMEI" : l("N° de série", "Serial")} {s.value}</p>)}
          <p className="mt-1 text-slate-600">{l(`Garantie ${o.warrantyMonths} mois`, `${o.warrantyMonths}-month warranty`)}</p>
        </div>
      )}
      <OrderAfterSales orderId={o.id} />
      <ol className="card space-y-2 p-5 text-sm">
        {d.events.map((e, i) => (
          <li key={i} className="flex flex-wrap gap-2"><span className="text-xs text-slate-500">{formatDateTime(e.createdAt, lang)}</span>
            <span className="font-semibold text-ink">{orderStatusLabel(e.status, lang)}</span>{e.note && <span className="text-slate-600">{e.note}</span>}</li>
        ))}
      </ol>
      <p className="text-xs text-slate-500">{l("Livraison", "Delivery")} : {o.deliveryName} · {o.deliveryAddress}, {o.deliveryCity}</p>
    </div>
  );
}

export function StoreWarrantiesPage() {
  const { lang } = useI18n();
  const l = (fr: string, en: string) => (lang === "en" ? en : fr);
  const [rows, setRows] = useState<{ id: string; startsOn: string; endsOn: string; orderId: string; number: string; productName: string; variantLabel: string; shopName: string; serialKind: string | null; serialValue: string | null }[] | null>(null);
  useEffect(() => { api.get<{ warranties: NonNullable<typeof rows> }>("/store/orders/warranties").then((r) => setRows(r.warranties)).catch(() => setRows([])); }, []);
  if (!rows) return <Spinner />;
  const today = new Date().toISOString().slice(0, 10);
  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <h1 className="font-display text-2xl font-bold text-ink">{l("Mes garanties", "My warranties")}</h1>
      {rows.length === 0 ? <p className="card p-8 text-center text-slate-600">{l("Aucune garantie pour l'instant.", "No warranty yet.")}</p> : rows.map((w) => (
        <Link key={w.id} to={`/boutique/commandes/${w.orderId}`} className="card block p-4">
          <p className="font-semibold text-ink">{w.productName}</p>
          <p className="text-xs text-slate-500">{w.variantLabel} · {w.shopName} · {w.number}</p>
          {w.serialValue && <p className="font-mono text-xs text-slate-600">{w.serialKind === "imei" ? "IMEI" : l("N° de série", "Serial")} {w.serialValue}</p>}
          <p className={`mt-1 text-sm font-semibold ${w.endsOn >= today ? "text-emerald-700" : "text-slate-500"}`}>
            {w.endsOn >= today ? l(`Garanti jusqu'au ${formatDate(w.endsOn, lang)}`, `Covered until ${formatDate(w.endsOn, lang)}`) : l(`Garantie terminée le ${formatDate(w.endsOn, lang)}`, `Warranty ended on ${formatDate(w.endsOn, lang)}`)}
          </p>
        </Link>
      ))}
    </div>
  );
}
