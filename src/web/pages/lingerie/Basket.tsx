import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router";
import { ShoppingBasket, Trash2, Truck } from "lucide-react";
import { Alert, Field, Spinner } from "../../components/ui";
import { PhoneInput } from "../../components/PhoneInput";
import { PayChoice, payReady, useMomoPay, usePayState, useWalletInfo } from "../../components/PayChoice";
import { api, fileUrl, formatMoney } from "../../lib/api";
import { useAuth } from "../../lib/auth";
import { useI18n } from "../../lib/i18n";
import { flag, useCountries } from "../../lib/ref";
import { useStoreAction } from "../../lib/store";
import { readZone, zoneForOrder } from "../../lib/storeZone";
import { DiscreetLine } from "./Lingerie";

/**
 * NOHIVO LINGERIE corbeille (Romaric, 2026-12-23, Lingerie only): « Le client dois mettre a la corbeille et puis valider ».
 * Free delivery from 150 000 FCFA; below it NOHIVO calls the client after the validated order about the delivery fee.
 */

interface BasketItem {
  variantId: string; productId: string; quantity: number; productName: string; variantLabel: string; photoKey: string | null;
  unitPriceMinor: number; available: number; currency: string; active: boolean;
}
interface Basket {
  items: BasketItem[]; currency: string; itemsMinor: number; freeFromMinor: number | null; delivery: "free" | "discuss";
  missingForFreeMinor: number; walletMinor: number;
}

const basketEvent = "nohivo-basket";
const changed = () => window.dispatchEvent(new Event(basketEvent));

/** Number of articles in the corbeille, kept up to date when something is added. */
function useBasketCount() {
  const { user } = useAuth();
  const [n, setN] = useState(0);
  useEffect(() => {
    if (!user) return;
    const load = () => api.get<{ count: number }>("/store/basket/count").then((r) => setN(r.count)).catch(() => undefined);
    void load();
    window.addEventListener(basketEvent, load);
    return () => window.removeEventListener(basketEvent, load);
  }, [user]);
  return n;
}

/** The corbeille button at the top of the Lingerie department. */
export function BasketLink() {
  const { lang } = useI18n();
  const n = useBasketCount();
  return (
    <Link to="/boutique/corbeille" className="inline-flex shrink-0 items-center gap-2 rounded-full bg-brand-950 px-4 py-2.5 text-sm font-bold text-white">
      <ShoppingBasket className="h-5 w-5 text-gold-300" aria-hidden="true" />
      {lang === "en" ? "Basket" : "Corbeille"}
      {n > 0 && <span className="rounded-full bg-gold-400 px-2 text-xs font-extrabold text-brand-950">{n}</span>}
    </Link>
  );
}

/** « Mettre à la corbeille » on a Lingerie article. */
export function AddToBasket({ variantId, productId }: { variantId: string; productId: string }) {
  const { lang } = useI18n();
  const l = (fr: string, en: string) => (lang === "en" ? en : fr);
  const { user } = useAuth();
  const navigate = useNavigate();
  const action = useStoreAction();
  const [added, setAdded] = useState(false);
  useEffect(() => setAdded(false), [variantId]);
  const add = () => {
    if (!user) return navigate(`/connexion?next=${encodeURIComponent(`/boutique/produit/${productId}`)}`);
    void action.run(() => api.post("/store/basket/items", { variantId, quantity: 1 }).then(() => { setAdded(true); changed(); }));
  };
  return (
    <div className="space-y-2">
      <button type="button" onClick={add} disabled={action.busy} className="btn-primary w-full justify-center py-3 text-base">
        <ShoppingBasket className="h-5 w-5" aria-hidden="true" />{l("Mettre à la corbeille", "Add to basket")}
      </button>
      {added && (
        <Link to="/boutique/corbeille" className="block rounded-xl bg-emerald-50 p-3 text-center text-sm font-semibold text-emerald-800">
          {l("Ajouté. Voir la corbeille et valider", "Added. See the basket and validate")}
        </Link>
      )}
      {action.msg && <Alert kind={action.msg.kind}>{action.msg.text}</Alert>}
    </div>
  );
}

/** The delivery line: free from 150 000 FCFA, otherwise NOHIVO calls after the order. */
function DeliveryLine({ b }: { b: Pick<Basket, "currency" | "delivery" | "missingForFreeMinor" | "freeFromMinor"> }) {
  const { lang } = useI18n();
  const l = (fr: string, en: string) => (lang === "en" ? en : fr);
  if (b.delivery === "free") return <p className="flex items-center gap-2 text-sm font-semibold text-emerald-700"><Truck className="h-4 w-4" aria-hidden="true" />{l("Livraison gratuite", "Free delivery")}</p>;
  return (
    <div className="space-y-1 rounded-xl bg-gold-50 p-3 text-sm text-ink">
      <p className="font-semibold">{l(`Plus que ${formatMoney(b.missingForFreeMinor, b.currency, lang)} pour la livraison gratuite`, `${formatMoney(b.missingForFreeMinor, b.currency, lang)} more for free delivery`)}</p>
      <p className="text-slate-700">{l(
        `Livraison gratuite dès ${formatMoney(b.freeFromMinor, b.currency, lang)}. En dessous, NOHIVO vous appelle après la commande pour convenir des frais de livraison.`,
        `Free delivery from ${formatMoney(b.freeFromMinor, b.currency, lang)}. Below that, NOHIVO calls you after the order to agree on the delivery fee.`)}</p>
    </div>
  );
}

/** /boutique/corbeille: the articles, then delivery and payment of the whole corbeille. */
export function BasketPage() {
  const { lang } = useI18n();
  const l = (fr: string, en: string) => (lang === "en" ? en : fr);
  const { user } = useAuth();
  const navigate = useNavigate();
  const countries = useCountries();
  const action = useStoreAction();
  const [b, setB] = useState<Basket | null>(null);
  const [f, setF] = useState({ name: "", phone: "", country: "", city: "", address: "", note: "" });
  const pay = usePayState("momo");
  const { info: walletInfo } = useWalletInfo(!!user);
  const momo = useMomoPay();
  const load = useCallback(() => api.get<Basket>("/store/basket").then(setB).catch(() => setB(null)), []);
  useEffect(() => {
    void load();
    // Opening the corbeille counts: if nothing is paid, a discreet reminder comes 5 minutes later.
    void api.post("/store/basket/touch").catch(() => undefined);
  }, [load]);
  useEffect(() => {
    if (user) setF((p) => ({ ...p, name: p.name || `${user.firstName} ${user.lastName}`.trim(), phone: p.phone || user.phone || "", country: p.country || user.countryCode }));
  }, [user]);
  if (!b) return <Spinner />;
  const items = b.items;
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF((p) => ({ ...p, [k]: e.target.value }));
  const qty = (i: BasketItem, quantity: number) => action.run(() => api.patch(`/store/basket/items/${i.variantId}`, { quantity }).then(load).then(changed));
  const remove = (i: BasketItem) => action.run(() => api.del(`/store/basket/items/${i.variantId}`).then(load).then(changed));
  const total = b.itemsMinor;
  const wallet = walletInfo ? { ...walletInfo, totalMinor: b.walletMinor } : null;
  const ready = items.some((i) => i.active) && payReady(pay.method, pay.momo, total, wallet);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const validate = () => api.post<{ orders: { id: string }[] }>("/store/basket/checkout", {
      deliveryName: f.name, deliveryPhone: f.phone, deliveryCountry: f.country, deliveryCity: f.city, deliveryAddress: f.address,
      deliveryNote: f.note || undefined, zone: zoneForOrder(readZone(), user?.countryCode),
    }).then((r) => { changed(); navigate(r.orders[0] ? `/boutique/commandes/${r.orders[0].id}` : "/boutique/commandes", { replace: true }); });
    // Mobile Money: the amount arrives on the wallet, then the corbeille is paid from it at once.
    void action.run(() => (pay.method === "momo" ? momo.run(total, pay.momo, validate) : validate()));
  };
  if (!items.length) {
    return (
      <div className="mx-auto max-w-xl space-y-4 text-center">
        <h1 className="font-display text-2xl font-bold text-ink">{l("Ma corbeille", "My basket")}</h1>
        <p className="card p-8 text-slate-600">{l("Votre corbeille est vide.", "Your basket is empty.")}</p>
        <Link to="/boutique/lingerie" className="btn-primary inline-flex">{l("Voir la lingerie", "See the lingerie")}</Link>
      </div>
    );
  }
  return (
    <form onSubmit={submit} className="mx-auto max-w-xl space-y-5">
      <h1 className="font-display text-2xl font-bold text-ink">{l("Ma corbeille", "My basket")}</h1>
      <ul className="card divide-y divide-slate-100">
        {items.map((i) => (
          <li key={i.variantId} className="flex items-center gap-3 p-3">
            <Link to={`/boutique/produit/${i.productId}`} className="h-16 w-16 shrink-0 overflow-hidden rounded-xl bg-slate-100">
              {i.photoKey && <img src={fileUrl(i.photoKey)!} alt="" className="h-full w-full object-cover" />}
            </Link>
            <div className="min-w-0 flex-1">
              <p className="truncate font-semibold text-ink">{i.productName}</p>
              {i.variantLabel && <p className="truncate text-xs text-slate-500">{i.variantLabel}</p>}
              <p className="text-sm font-bold text-brand-800">{formatMoney(i.unitPriceMinor * i.quantity, i.currency, lang)}</p>
              {!i.active && <p className="text-xs font-semibold text-red-700">{l("Plus disponible", "No longer available")}</p>}
            </div>
            <select className="input w-16 py-1.5" value={i.quantity} aria-label={l("Quantité", "Quantity")} onChange={(e) => void qty(i, Number(e.target.value))}>
              {Array.from({ length: Math.min(10, Math.max(i.quantity, i.available)) }, (_, k) => k + 1).map((n) => <option key={n} value={n}>{n}</option>)}
            </select>
            <button type="button" onClick={() => void remove(i)} className="p-2 text-slate-500" aria-label={l("Retirer", "Remove")}><Trash2 className="h-5 w-5" aria-hidden="true" /></button>
          </li>
        ))}
      </ul>
      <section className="card space-y-2 p-5 text-sm">
        <div className="flex justify-between text-base"><span className="font-semibold">{l("Articles", "Articles")}</span>
          <span className="font-display font-bold">{formatMoney(b.itemsMinor, b.currency, lang)}</span></div>
        <DeliveryLine b={b} />
        <DiscreetLine />
      </section>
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
      <section className="card p-5">
        <PayChoice methods={["momo", "wallet"]} method={pay.method} onMethod={pay.setMethod} momo={pay.momo} onMomo={pay.setMomo} amountMinor={total} wallet={wallet} />
      </section>
      {momo.element}
      {action.msg && <Alert kind={action.msg.kind}>{action.msg.text}</Alert>}
      <button className="btn-primary w-full py-3 text-base" disabled={action.busy || momo.waiting || !ready}>
        {l(`Valider et payer ${formatMoney(total, b.currency, lang)}`, `Validate and pay ${formatMoney(total, b.currency, lang)}`)}
      </button>
    </form>
  );
}

interface OrderBasket {
  id: string; number: string; deliveryState: "free" | "discuss" | "due" | "paid"; feeMinor: number | null; currency: string;
  itemsMinor: number; freeFromMinor: number | null; note: string | null; articles: number; walletMinor: number | null;
}

/** On an order of a corbeille: where the delivery fee stands, and paying it once NOHIVO has set it with the client. */
export function OrderBasketDelivery({ orderId, onPaid }: { orderId: string; onPaid: () => void }) {
  const { lang } = useI18n();
  const l = (fr: string, en: string) => (lang === "en" ? en : fr);
  const { user } = useAuth();
  const action = useStoreAction();
  const pay = usePayState("momo");
  const { info: walletInfo } = useWalletInfo(!!user);
  const momo = useMomoPay();
  const [b, setB] = useState<OrderBasket | null>(null);
  const load = useCallback(() => api.get<{ basket: OrderBasket | null }>(`/store/basket/of-order/${orderId}`).then((r) => setB(r.basket)).catch(() => setB(null)), [orderId]);
  useEffect(() => { void load(); }, [load]);
  if (!b) return null;
  const head = <p className="text-xs text-slate-500">{l(`Corbeille ${b.number} · ${b.articles} article(s)`, `Basket ${b.number} · ${b.articles} article(s)`)}</p>;
  if (b.deliveryState === "free" || b.deliveryState === "paid") {
    return <div className="card space-y-1 p-4">{head}<p className="text-sm font-semibold text-emerald-700">{b.deliveryState === "free" ? l("Livraison gratuite", "Free delivery") : l("Frais de livraison payés", "Delivery fee paid")}</p></div>;
  }
  if (b.deliveryState === "discuss") {
    return (
      <div className="card space-y-1 border-gold-300 bg-gold-50 p-4">{head}
        <p className="text-sm font-semibold text-ink">{l("NOHIVO vous appelle pour convenir des frais de livraison.", "NOHIVO will call you to agree on the delivery fee.")}</p>
        <p className="text-sm text-slate-700">{l("Votre commande part dès que ces frais sont réglés.", "Your order leaves once this fee is settled.")}</p>
      </div>
    );
  }
  const fee = b.feeMinor ?? 0;
  const wallet = walletInfo ? { ...walletInfo, totalMinor: b.walletMinor ?? 0 } : null;
  const payFee = () => api.post(`/store/basket/${b.id}/pay-delivery`).then(load).then(onPaid);
  return (
    <div className="card space-y-3 border-gold-300 p-4">{head}
      <p className="text-sm font-semibold text-ink">{l(`Frais de livraison convenus : ${formatMoney(fee, b.currency, lang)}`, `Agreed delivery fee: ${formatMoney(fee, b.currency, lang)}`)}</p>
      {b.note && <p className="text-sm text-slate-600">{b.note}</p>}
      <PayChoice methods={["momo", "wallet"]} method={pay.method} onMethod={pay.setMethod} momo={pay.momo} onMomo={pay.setMomo} amountMinor={fee} wallet={wallet} />
      {momo.element}
      {action.msg && <Alert kind={action.msg.kind}>{action.msg.text}</Alert>}
      <button className="btn-primary w-full" disabled={action.busy || momo.waiting || !payReady(pay.method, pay.momo, fee, wallet)}
        onClick={() => void action.run(() => (pay.method === "momo" ? momo.run(fee, pay.momo, payFee) : payFee()))}>
        {l(`Payer la livraison ${formatMoney(fee, b.currency, lang)}`, `Pay the delivery ${formatMoney(fee, b.currency, lang)}`)}
      </button>
    </div>
  );
}

