import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { Bike, Check, Clock, MapPin, Minus, Plus, Search, Star, UtensilsCrossed } from "lucide-react";
import { Alert, BlueCheck, Spinner } from "../../components/ui";
import { PlaceSearch, placeLine, placeWithRelation } from "../../components/PlaceSearch";
import { api, fileUrl, formatMoney, qs } from "../../lib/api";
import { useAuth } from "../../lib/auth";
import { useI18n } from "../../lib/i18n";
import { L, useAction } from "../../lib/jobs";
import { useCities, useSearchCountry } from "../../lib/ref";
import { FOOD_ACTIVE, foodStatusLabel, type Dish, type FoodOrder, type Restaurant } from "../../lib/business";
import { SectionHeader, Segmented } from "../business/Listings";
import { PayChoice, payReady, useMomoPay, usePayState, useWalletInfo } from "../../components/PayChoice";

type Mode = "delivery" | "takeaway";
interface CartLine { dishId: string; name: string; option: string | null; unitMinor: number; quantity: number }
const cartKey = (id: string) => `nohivo.cart.${id}`;
const readCart = (id: string): CartLine[] => {
  try { return JSON.parse(localStorage.getItem(cartKey(id)) ?? "[]"); } catch { return []; }
};

function Plate({ photoKey, className = "" }: { photoKey: string | null; className?: string }) {
  return photoKey
    ? <img src={fileUrl(photoKey)!} alt="" className={`object-cover ${className}`} loading="lazy" />
    : <div className={`flex items-center justify-center bg-gradient-to-br from-gold-100 to-gold-300 text-brand-800/40 ${className}`}><UtensilsCrossed className="h-10 w-10" aria-hidden="true" /></div>;
}

/* ------------------------------------------------------------------ */
/* List                                                                */
/* ------------------------------------------------------------------ */

export function RestaurantsPage() {
  const { lang } = useI18n();
  const l = L(lang);
  const [country] = useSearchCountry();
  const cities = useCities(country);
  const [city, setCity] = useState(() => localStorage.getItem("nohivo.city") ?? "");
  const [mode, setMode] = useState<Mode>("delivery");
  const [q, setQ] = useState("");
  const [query, setQuery] = useState("");
  const [rows, setRows] = useState<Restaurant[] | null>(null);
  useEffect(() => { const t = setTimeout(() => setQuery(q.trim()), 350); return () => clearTimeout(t); }, [q]);
  useEffect(() => {
    setRows(null);
    api.get<{ restaurants: Restaurant[] }>(`/food/restaurants${qs({ country, city, mode, q: query })}`).then((r) => setRows(r.restaurants)).catch(() => setRows([]));
  }, [country, city, mode, query]);
  return (
    <div className="mx-auto max-w-2xl pb-8">
      <SectionHeader title="RESTAURANTS" />
      <div className="space-y-3 px-4 pt-4">
        <Segmented items={[["delivery", l("Livraison", "Delivery")], ["takeaway", l("À emporter", "Takeaway")]]} value={mode} onChange={(v) => setMode(v as Mode)} />
        <div className="flex gap-2">
          <label className="flex h-12 flex-1 items-center gap-2 rounded-xl border border-slate-300 bg-white px-3">
            <Search className="h-4 w-4 text-slate-500" aria-hidden="true" />
            <input className="min-w-0 flex-1 bg-transparent text-base outline-none" value={q} onChange={(e) => setQ(e.target.value)} placeholder={l("Plat ou restaurant", "Dish or restaurant")} />
          </label>
          <select className="h-12 w-32 rounded-xl border border-slate-300 bg-white px-2 text-sm font-semibold" value={city}
            onChange={(e) => { localStorage.setItem("nohivo.city", e.target.value); setCity(e.target.value); }} aria-label={l("Ville", "City")}>
            <option value="">{l("Toutes", "All")}</option>
            {cities.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </div>
        <MyOrdersStrip />
      </div>
      {rows === null ? <div className="py-10"><Spinner /></div> : !rows.length ? (
        <p className="px-4 py-14 text-center text-sm text-slate-500">{l("Aucun restaurant pour le moment.", "No restaurants yet.")}</p>
      ) : (
        <div className="space-y-3.5 px-4 pt-4">
          {rows.map((r) => (
            <Link key={r.id} to={`/restaurants/${r.slug}`} className={`block overflow-hidden rounded-2xl border border-slate-200 bg-white ${r.isOpen ? "" : "opacity-70"}`}>
              <div className="relative h-36">
                <Plate photoKey={r.photoKey} className="h-full w-full" />
                <span className="absolute left-2.5 top-2.5 rounded-full bg-brand-950/80 px-2.5 py-1 text-xs font-bold text-white">{r.isOpen ? l("Ouvert", "Open") : l("Fermé", "Closed")}</span>
              </div>
              <div className="space-y-1 p-3.5">
                <div className="flex justify-between gap-2">
                  <span className="flex items-center gap-1.5 font-display font-extrabold">{r.name}{r.verified && <BlueCheck className="h-4 w-4" />}</span>
                  {!!r.ratingCount && <span className="flex items-center gap-1 text-[13px] font-bold"><Star className="h-3.5 w-3.5 fill-gold-400 text-gold-500" aria-hidden="true" />{r.ratingAvg.toFixed(1)} ({r.ratingCount})</span>}
                </div>
                <div className="text-[13px] text-slate-600">{[r.cuisine, r.city].filter(Boolean).join(" · ")}</div>
                <div className="flex gap-3 text-[13px] text-slate-600">
                  <span className="flex items-center gap-1"><Clock className="h-3.5 w-3.5" aria-hidden="true" />{r.prepMinutes} min</span>
                  {r.fromMinor != null && <span>{l("Dès", "From")} {formatMoney(r.fromMinor, r.currency, lang)}</span>}
                </div>
              </div>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}

/** Orders under way, shown above the list so the client finds them again. */
function MyOrdersStrip() {
  const { user } = useAuth();
  const { lang } = useI18n();
  const [orders, setOrders] = useState<FoodOrder[]>([]);
  useEffect(() => { if (user) api.get<{ orders: FoodOrder[] }>("/food/orders").then((r) => setOrders(r.orders.filter((o) => FOOD_ACTIVE.includes(o.status)))).catch(() => 0); }, [user]);
  if (!orders.length) return null;
  return (
    <div className="space-y-2">
      {orders.map((o) => (
        <Link key={o.id} to={`/restaurants/commandes/${o.id}`} className="flex items-center justify-between rounded-xl bg-brand-950 px-3.5 py-3 text-sm text-white">
          <span className="font-semibold">{o.restaurantName} · n° {o.number}</span>
          <span className="text-gold-300">{foodStatusLabel(o.status, o.mode, lang)}</span>
        </Link>
      ))}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Menu and cart                                                       */
/* ------------------------------------------------------------------ */

export function RestaurantPage() {
  const { slug } = useParams();
  const { lang } = useI18n();
  const l = L(lang);
  const [data, setData] = useState<{ restaurant: Restaurant; dishes: Dish[] } | null | undefined>(undefined);
  const [cart, setCart] = useState<CartLine[]>([]);
  const [category, setCategory] = useState("");
  const [choosing, setChoosing] = useState<Dish | null>(null);
  const [checkout, setCheckout] = useState(false);
  useEffect(() => {
    api.get<{ restaurant: Restaurant; dishes: Dish[] }>(`/food/restaurants/${slug}`).then((d) => { setData(d); setCart(readCart(d.restaurant.id)); }).catch(() => setData(null));
  }, [slug]);
  const save = useCallback((next: CartLine[]) => {
    setCart(next);
    if (data) localStorage.setItem(cartKey(data.restaurant.id), JSON.stringify(next));
  }, [data]);
  const categories = useMemo(() => [...new Set((data?.dishes ?? []).map((d) => d.category))], [data]);
  if (data === undefined) return <Spinner />;
  if (data === null) return <div className="mx-auto max-w-2xl"><SectionHeader title="RESTAURANTS" back="/restaurants" /><p className="p-6 text-center text-sm text-slate-500">{l("Ce restaurant n'est pas disponible.", "This restaurant is not available.")}</p></div>;
  const r = data.restaurant;
  const add = (d: Dish, option: string | null) => {
    const extra = option ? d.options.find((o) => o.name === option)?.extraMinor ?? 0 : 0;
    const i = cart.findIndex((c) => c.dishId === d.id && c.option === option);
    if (i >= 0) save(cart.map((c, j) => (j === i ? { ...c, quantity: Math.min(20, c.quantity + 1) } : c)));
    else save([...cart, { dishId: d.id, name: d.name, option, unitMinor: d.priceMinor + extra, quantity: 1 }]);
  };
  const count = cart.reduce((s, c) => s + c.quantity, 0);
  const subtotal = cart.reduce((s, c) => s + c.quantity * c.unitMinor, 0);
  if (checkout) return <Checkout restaurant={r} cart={cart} setCart={save} onBack={() => setCheckout(false)} />;
  const shown = data.dishes.filter((d) => !category || d.category === category);
  return (
    <div className="mx-auto max-w-2xl pb-28">
      <SectionHeader title="RESTAURANTS" back="/restaurants" />
      <div className="h-44"><Plate photoKey={r.bannerKey ?? r.photoKey} className="h-full w-full" /></div>
      <div className="space-y-3 p-4">
        <div>
          <h1 className="flex items-center gap-1.5 font-display text-2xl font-extrabold">{r.name}{r.verified && <BlueCheck className="h-5 w-5" />}</h1>
          <div className="text-[13px] text-slate-600">{[r.cuisine, r.address ?? r.city].filter(Boolean).join(" · ")}</div>
        </div>
        <div className="flex gap-3 text-[13px]">
          <span className={`flex items-center gap-1 font-bold ${r.isOpen ? "text-brand-800" : "text-red-700"}`}><Clock className="h-3.5 w-3.5" aria-hidden="true" />{r.isOpen ? l("Ouvert", "Open") : l("Fermé pour le moment", "Closed right now")}</span>
          {r.delivery && <span className="flex items-center gap-1 text-slate-600"><Bike className="h-3.5 w-3.5" aria-hidden="true" />{l("Livraison", "Delivery")}</span>}
          {r.takeaway && <span className="text-slate-600">{l("À emporter", "Takeaway")}</span>}
        </div>
        {categories.length > 1 && (
          <div className="no-scrollbar -mx-4 flex gap-2 overflow-x-auto px-4">
            {[["", l("Tout", "All")] as const, ...categories.map((c) => [c, c] as const)].map(([k, label]) => (
              <button key={k} type="button" onClick={() => setCategory(k)} className={`h-9 shrink-0 rounded-full border px-4 text-sm font-semibold ${category === k ? "border-brand-700 bg-brand-700 text-white" : "border-slate-300 bg-white"}`}>{label}</button>
            ))}
          </div>
        )}
        <ul>
          {shown.map((d) => (
            <li key={d.id} className="flex items-center gap-3 border-b border-slate-100 py-3">
              <div className="min-w-0 flex-1">
                <div className="font-extrabold">{d.name}</div>
                {d.description && <div className="line-clamp-2 text-[13px] text-slate-600">{d.description}</div>}
                <div className="font-extrabold text-brand-700">{formatMoney(d.priceMinor, d.currency, lang)}</div>
              </div>
              <div className="relative shrink-0">
                <Plate photoKey={d.photoKey} className="h-20 w-24 rounded-2xl" />
                <button type="button" aria-label={l(`Ajouter ${d.name}`, `Add ${d.name}`)} disabled={!r.isOpen}
                  onClick={() => (d.options.length ? setChoosing(d) : add(d, null))}
                  className="absolute -bottom-1.5 -right-1.5 flex h-9 w-9 items-center justify-center rounded-full bg-brand-700 text-white shadow disabled:opacity-40">
                  <Plus className="h-5 w-5" aria-hidden="true" />
                </button>
              </div>
            </li>
          ))}
        </ul>
      </div>
      {choosing && (
        <div className="fixed inset-0 z-50 flex items-end bg-black/50" onClick={() => setChoosing(null)}>
          <div className="mx-auto w-full max-w-2xl space-y-2 rounded-t-3xl bg-white p-5 pb-[calc(env(safe-area-inset-bottom)+20px)]" onClick={(e) => e.stopPropagation()}>
            <div className="font-display text-lg font-extrabold">{choosing.name}</div>
            {choosing.options.map((o) => (
              <button key={o.name} type="button" className="flex min-h-12 w-full items-center justify-between rounded-xl border border-slate-200 px-3.5 text-left"
                onClick={() => { add(choosing, o.name); setChoosing(null); }}>
                <span className="font-semibold">{o.name}</span>
                <span className="text-sm text-slate-600">{o.extraMinor ? `+ ${formatMoney(o.extraMinor, choosing.currency, lang)}` : ""}</span>
              </button>
            ))}
          </div>
        </div>
      )}
      {count > 0 && (
        <div className="fixed inset-x-4 bottom-[calc(env(safe-area-inset-bottom)+16px)] z-40 mx-auto max-w-2xl">
          <button type="button" onClick={() => setCheckout(true)} className="flex h-14 w-full items-center justify-between rounded-2xl bg-brand-950 px-5 font-bold text-white shadow-lg">
            <span>{l(`${count} article(s)`, `${count} item(s)`)}</span>
            <span>{l("Voir le panier", "View cart")} · <span className="text-gold-300">{formatMoney(subtotal, r.currency, lang)}</span></span>
          </button>
        </div>
      )}
    </div>
  );
}

function Checkout({ restaurant: r, cart, setCart, onBack }: { restaurant: Restaurant; cart: CartLine[]; setCart: (c: CartLine[]) => void; onBack: () => void }) {
  const { lang } = useI18n();
  const l = L(lang);
  const { user } = useAuth();
  const navigate = useNavigate();
  const [country] = useSearchCountry();
  const [mode, setMode] = useState<Mode>(r.delivery ? "delivery" : "takeaway");
  // Mobile Money first, the wallet when it holds enough, cash for takeaway (Romaric, 2026-12-20).
  const payState = usePayState("momo");
  const pay = payState.method;
  const { info: walletInfo } = useWalletInfo(!!user);
  const momo = useMomoPay();
  const [place, setPlace] = useState<{ lat: number; lng: number; address: string } | null>(null);
  const [searching, setSearching] = useState(false);
  const [phone, setPhone] = useState(user?.phone ?? "");
  const [note, setNote] = useState("");
  const [delivery, setDelivery] = useState<number | null>(null);
  const { msg, setMsg, busy, run } = useAction();
  const subtotal = cart.reduce((s, c) => s + c.quantity * c.unitMinor, 0);
  useEffect(() => {
    setDelivery(null);
    if (mode !== "delivery" || !place) return;
    api.post<{ deliveryMinor: number }>("/food/quote", { restaurantId: r.id, dropoff: { lat: place.lat, lng: place.lng } })
      .then((q) => setDelivery(q.deliveryMinor)).catch((e) => setMsg({ kind: "error", text: (e as Error).message === "outside_service_area" ? l("Adresse hors de la zone de livraison.", "Address outside the delivery area.") : l("Livraison indisponible pour cette adresse.", "Delivery unavailable for this address.") }));
  }, [mode, place, r.id]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (mode === "delivery" && payState.method === "cash") payState.setMethod("momo"); }, [mode]); // eslint-disable-line react-hooks/exhaustive-deps
  const total = subtotal + (mode === "delivery" ? delivery ?? 0 : 0);
  const qty = (i: number, d: number) => setCart(cart.map((c, j) => (j === i ? { ...c, quantity: c.quantity + d } : c)).filter((c) => c.quantity > 0));
  const order = () => {
    if (!user) return navigate(`/connexion?next=${encodeURIComponent(`/restaurants/${r.slug}`)}`);
    if (mode === "delivery" && (!place || delivery == null)) return setMsg({ kind: "error", text: l("Choisissez l'adresse de livraison.", "Choose the delivery address.") });
    run(async () => {
      if (pay === "momo") {
        await momo.run(total, payState.momo, async () => { await placeOrder("wallet"); });
        return;
      }
      await placeOrder(pay);
    });
  };
  const placeOrder = async (paymentMethod: "wallet" | "cash") => {
    {
      const res = await api.post<{ order: { id: string } }>("/food/orders", {
        restaurantId: r.id, mode, paymentMethod,
        items: cart.map((c) => ({ dishId: c.dishId, quantity: c.quantity, option: c.option ?? undefined })),
        dropoff: mode === "delivery" ? { lat: place!.lat, lng: place!.lng } : undefined,
        dropoffAddress: mode === "delivery" ? place!.address : undefined,
        phone: phone || undefined, note: note || undefined,
      });
      setCart([]);
      navigate(`/restaurants/commandes/${res.order.id}`);
    }
  };
  if (!cart.length) { onBack(); return null; }
  const Radio = ({ on, title, sub, onClick }: { on: boolean; title: string; sub: string; onClick: () => void }) => (
    <button type="button" onClick={onClick} className={`flex min-h-14 w-full items-center gap-3 rounded-xl px-3 py-2 text-left ${on ? "border-2 border-brand-700 bg-brand-50" : "border border-slate-300 bg-white"}`}>
      <span className={`h-5 w-5 shrink-0 rounded-full ${on ? "border-[6px] border-brand-700 bg-white" : "border-2 border-slate-400"}`} />
      <span><span className="block font-bold">{title}</span><span className="block text-[13px] text-slate-600">{sub}</span></span>
    </button>
  );
  return (
    <div className="mx-auto max-w-2xl pb-10">
      <SectionHeader title="RESTAURANTS" back={`/restaurants/${r.slug}`} />
      <div className="space-y-3.5 p-4">
        <button type="button" onClick={onBack} className="text-sm font-semibold text-brand-700">← {r.name}</button>
        <h1 className="font-display text-2xl font-extrabold">{l("Votre commande", "Your order")}</h1>
        <ul className="rounded-2xl border border-slate-200 bg-white px-3.5">
          {cart.map((c, i) => (
            <li key={`${c.dishId}-${c.option}`} className="flex items-center gap-3 border-b border-slate-100 py-2.5 last:border-0">
              <div className="min-w-0 flex-1"><div className="font-bold">{c.name}</div>{c.option && <div className="text-[13px] text-slate-600">{c.option}</div>}
                <div className="font-extrabold text-brand-700">{formatMoney(c.unitMinor * c.quantity, r.currency, lang)}</div></div>
              <div className="flex items-center gap-2.5">
                <button type="button" aria-label={l("Moins", "Less")} onClick={() => qty(i, -1)} className="flex h-9 w-9 items-center justify-center rounded-full border border-slate-300"><Minus className="h-4 w-4" aria-hidden="true" /></button>
                <span className="w-4 text-center font-extrabold">{c.quantity}</span>
                <button type="button" aria-label={l("Plus", "More")} onClick={() => qty(i, 1)} className="flex h-9 w-9 items-center justify-center rounded-full border border-slate-300"><Plus className="h-4 w-4" aria-hidden="true" /></button>
              </div>
            </li>
          ))}
        </ul>
        <h2 className="font-display font-extrabold">{l("Réception", "Receiving")}</h2>
        {r.delivery && <Radio on={mode === "delivery"} title={l("Livraison NOHIVO DELIVERY", "NOHIVO DELIVERY")} sub={place ? place.address : l("Choisir l'adresse", "Choose the address")} onClick={() => { setMode("delivery"); if (!place) setSearching(true); }} />}
        {r.takeaway && <Radio on={mode === "takeaway"} title={l("À emporter", "Takeaway")} sub={l(`Prête dans environ ${r.prepMinutes} min`, `Ready in about ${r.prepMinutes} min`)} onClick={() => setMode("takeaway")} />}
        {mode === "delivery" && (
          <>
            {place && <button type="button" onClick={() => setSearching(true)} className="flex items-center gap-1 text-sm font-semibold text-brand-700"><MapPin className="h-4 w-4" aria-hidden="true" />{l("Changer l'adresse", "Change address")}</button>}
            <input className="input" type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder={l("Téléphone pour le livreur", "Phone for the rider")} />
          </>
        )}
        <h2 className="font-display font-extrabold">{l("Paiement", "Payment")}</h2>
        <PayChoice methods={mode === "delivery" ? ["momo", "wallet"] : ["momo", "wallet", "cash"]} method={pay} onMethod={payState.setMethod}
          momo={payState.momo} onMomo={payState.setMomo} amountMinor={total} wallet={walletInfo} />
        {momo.element}
        <input className="input" value={note} onChange={(e) => setNote(e.target.value)} placeholder={l("Note pour le restaurant (facultatif)", "Note for the restaurant (optional)")} />
        <div className="rounded-2xl border border-slate-200 bg-white px-3.5 py-1 text-sm">
          <div className="flex justify-between py-2"><span className="text-slate-600">{l("Plats", "Dishes")}</span><span className="font-semibold">{formatMoney(subtotal, r.currency, lang)}</span></div>
          {mode === "delivery" && <div className="flex justify-between py-2"><span className="text-slate-600">{l("Livraison", "Delivery")}</span><span className="font-semibold">{delivery == null ? "–" : formatMoney(delivery, r.currency, lang)}</span></div>}
          <div className="flex justify-between py-2"><span className="text-slate-600">Total</span><span className="font-extrabold">{formatMoney(total, r.currency, lang)}</span></div>
        </div>
        {msg && <Alert kind={msg.kind}>{msg.text}</Alert>}
        <button type="button" className="btn-gold h-13 w-full" style={{ height: 52 }} disabled={busy || momo.waiting || !r.isOpen || !payReady(pay, payState.momo, total, walletInfo)} onClick={order}>{l("Commander", "Order")} · {formatMoney(total, r.currency, lang)}</button>
      </div>
      {searching && (
        <PlaceSearch
          lang={lang} which="dropoff" initial="" country={country} near={null}
          onPick={(p) => { setPlace({ lat: p.lat, lng: p.lng, address: [placeWithRelation(p.name, p.relation), placeLine(p)].filter(Boolean).join(", ").slice(0, 250) }); setSearching(false); }}
          onShared={(p) => { setPlace({ ...p, address: l("Position partagée", "Shared location") }); setSearching(false); }}
          onMap={() => setSearching(false)}
          onMyPosition={() => {
            setSearching(false);
            navigator.geolocation?.getCurrentPosition((pos) => setPlace({ lat: pos.coords.latitude, lng: pos.coords.longitude, address: l("Ma position", "My position") }));
          }}
          onClose={() => setSearching(false)}
        />
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Order tracking                                                      */
/* ------------------------------------------------------------------ */

export function FoodOrderPage() {
  const { id } = useParams();
  const { lang } = useI18n();
  const l = L(lang);
  const [o, setO] = useState<FoodOrder | null | undefined>(undefined);
  const { msg, busy, run } = useAction();
  const load = useCallback(() => api.get<{ order: FoodOrder }>(`/food/orders/${id}`).then((r) => setO(r.order)).catch(() => setO(null)), [id]);
  useEffect(() => {
    load();
    const t = setInterval(load, 15000);
    return () => clearInterval(t);
  }, [load]);
  if (o === undefined) return <Spinner />;
  if (o === null) return <p className="p-6 text-center text-sm text-slate-500">{l("Commande introuvable.", "Order not found.")}</p>;
  const steps = o.mode === "delivery"
    ? [["pending", l("Commande reçue", "Order received")], ["accepted", l("En préparation", "Being prepared")], ["picked_up", l("Livreur en route", "Rider on the way")], ["completed", l("Livrée", "Delivered")]]
    : [["pending", l("Commande reçue", "Order received")], ["accepted", l("En préparation", "Being prepared")], ["ready", l("Prête à récupérer", "Ready to collect")], ["completed", l("Récupérée", "Collected")]];
  const order = ["pending", "accepted", "ready", "picked_up", "completed"];
  const reached = (s: string) => order.indexOf(o.status) >= order.indexOf(s);
  const stopped = o.status === "refused" || o.status === "cancelled";
  return (
    <div className="mx-auto max-w-2xl pb-10">
      <SectionHeader title="RESTAURANTS" back="/restaurants" />
      <div className="space-y-4 p-4">
        <div>
          <div className="text-[13px] text-slate-600">{o.restaurantName} · n° {o.number}</div>
          <h1 className="font-display text-2xl font-extrabold">{foodStatusLabel(o.status, o.mode, lang)}</h1>
          {o.status === "accepted" && o.prepMinutes && <div className="text-sm text-slate-600">{l(`Prête dans environ ${o.prepMinutes} min`, `Ready in about ${o.prepMinutes} min`)}</div>}
        </div>
        {stopped ? (
          <Alert kind="info">{o.refuseReason || (o.status === "refused" ? l("Le restaurant ne peut pas préparer cette commande.", "The restaurant cannot prepare this order.") : l("Commande annulée.", "Order cancelled."))}
            {o.paymentMethod === "wallet" && ` ${l("La somme payée vous est rendue.", "The amount paid was returned to you.")}`}</Alert>
        ) : (
          <ol>
            {steps.map(([k, label]) => {
              const done = reached(k);
              return (
                <li key={k} className="flex items-start gap-3 pb-3.5">
                  <span className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full ${done ? "bg-brand-700 text-white" : "bg-slate-200"}`}>{done && <Check className="h-3.5 w-3.5" aria-hidden="true" />}</span>
                  <span className={done ? "font-bold" : "text-slate-500"}>{label}</span>
                </li>
              );
            })}
          </ol>
        )}
        {o.rideId && (o.status === "ready" || o.status === "picked_up") && (
          <Link to={`/courses/${o.rideId}`} className="btn-primary h-12 w-full"><Bike className="h-4 w-4" aria-hidden="true" />{l("Suivre le livreur", "Track the rider")}</Link>
        )}
        <ul className="rounded-2xl border border-slate-200 bg-white px-3.5 py-1 text-sm">
          {o.items.map((i, n) => (
            <li key={n} className="flex justify-between py-2"><span>{i.quantity} × {i.name}{i.option ? ` (${i.option})` : ""}</span><span className="font-semibold">{formatMoney(i.totalMinor, o.currency, lang)}</span></li>
          ))}
          {o.deliveryMinor > 0 && <li className="flex justify-between py-2"><span className="text-slate-600">{l("Livraison", "Delivery")}</span><span className="font-semibold">{formatMoney(o.deliveryMinor, o.currency, lang)}</span></li>}
          <li className="flex justify-between py-2"><span className="text-slate-600">Total · {o.paymentMethod === "wallet" ? l("portefeuille", "wallet") : l("espèces", "cash")}</span><span className="font-extrabold">{formatMoney(o.totalMinor, o.currency, lang)}</span></li>
        </ul>
        {o.mode === "takeaway" && o.restaurantAddress && <div className="flex items-center gap-1 text-sm text-slate-600"><MapPin className="h-4 w-4" aria-hidden="true" />{o.restaurantAddress}</div>}
        {msg && <Alert kind={msg.kind}>{msg.text}</Alert>}
        {o.status === "pending" && <button type="button" className="btn-outline h-12 w-full" disabled={busy} onClick={() => run(() => api.post(`/food/orders/${o.id}/cancel`).then(load))}>{l("Annuler la commande", "Cancel order")}</button>}
      </div>
    </div>
  );
}
