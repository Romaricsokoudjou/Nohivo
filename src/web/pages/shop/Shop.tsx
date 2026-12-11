import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router";
import { ArrowLeft, BadgeCheck, CalendarCheck, MapPin, Package, PackageCheck, Search, ShieldCheck, ShoppingBag, Store, Truck } from "lucide-react";
import { Alert, Field, PageTitle, Rating, Spinner, VerifiedBadge } from "../../components/ui";
import { api, fileUrl, formatMoney, qs } from "../../lib/api";
import { useAuth } from "../../lib/auth";
import { useI18n } from "../../lib/i18n";
import { formatDate, L, useAction } from "../../lib/jobs";
import { useCities } from "../../lib/ref";
import {
  orderColor, shopLabel, specSummary, specValue, useShopMeta,
  type ProductCard, type SellerTerms, type ShopCategory, type ShopMeta, type ShopOrder,
} from "../../lib/shop";

/* ---------------- Shared pieces ---------------- */

export function ProductTile({ p, meta }: { p: ProductCard; meta: ShopMeta | null }) {
  const { lang } = useI18n();
  const l = L(lang);
  return (
    <Link to={`/boutique/${p.id}`} className="card group flex flex-col overflow-hidden transition hover:-translate-y-0.5 hover:border-gold-400 hover:shadow-lg">
      <div className="relative aspect-square bg-white">
        {p.photoKey ? (
          <img src={fileUrl(p.photoKey)!} alt={`${p.brand} ${p.model}`} loading="lazy" className="h-full w-full object-contain p-4 transition group-hover:scale-[1.03]" />
        ) : (
          <div className="flex h-full items-center justify-center text-slate-300"><Package className="h-12 w-12" aria-hidden="true" /></div>
        )}
        <span className="absolute left-3 top-3 inline-flex items-center gap-1 rounded-full bg-brand-800 px-2.5 py-1 text-[11px] font-semibold text-gold-100">
          <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
          {l(`Garantie ${p.warrantyMonths} mois`, `${p.warrantyMonths}-month warranty`)}
        </span>
        {p.stock <= 0 && <span className="absolute right-3 top-3 rounded-full bg-slate-800 px-2.5 py-1 text-[11px] font-semibold text-white">{l("Épuisé", "Sold out")}</span>}
      </div>
      <div className="flex flex-1 flex-col gap-1 border-t border-slate-100 p-4">
        <p className="text-xs font-semibold uppercase tracking-wide text-gold-700">{p.brand} · {l("Neuf", "New")}</p>
        <p className="font-display text-lg font-bold leading-snug text-ink">{p.model}</p>
        <p className="text-sm text-slate-600">{specSummary(meta, p, lang)}</p>
        <p className="mt-auto pt-2 text-xl font-bold text-brand-800">{formatMoney(p.priceMinor, p.currency, lang)}</p>
        <p className="flex items-center gap-1 text-xs text-slate-500">
          <Store className="h-3.5 w-3.5" aria-hidden="true" />{p.sellerName}
          {p.sellerVerified && <BadgeCheck className="h-3.5 w-3.5 text-emerald-600" aria-label={l("Vendeur vérifié", "Verified seller")} />}
          <span>· {p.city}</span>
        </p>
      </div>
    </Link>
  );
}

/** The seller's sale conditions, shown on every device sheet and on the seller's page. */
export function SellerTermsBox({ terms }: { terms: SellerTerms }) {
  const { lang } = useI18n();
  const l = L(lang);
  return (
    <div className="space-y-4 text-sm text-slate-700">
      <div>
        <h3 className="font-semibold text-ink">{l("Conditions de vente", "Terms of sale")}</h3>
        <p className="mt-1 whitespace-pre-line">{terms.saleTerms}</p>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <h3 className="font-semibold text-ink">{l("Retours", "Returns")}</h3>
          <p className="mt-1">{terms.returnDays > 0 ? l(`${terms.returnDays} jours pour changer d'avis.`, `${terms.returnDays} days to change your mind.`) : l("Pas de retour après achat.", "No returns after purchase.")}</p>
          <p className="mt-1 whitespace-pre-line">{terms.returnPolicy}</p>
        </div>
        <div>
          <h3 className="font-semibold text-ink">{l("Service de garantie", "Warranty service")}</h3>
          <p className="mt-1 whitespace-pre-line">{terms.warrantyService}</p>
        </div>
        <div>
          <h3 className="font-semibold text-ink">{l("Remise de l'appareil", "Getting the device")}</h3>
          <p className="mt-1">{[terms.pickup && shopLabel("pickup", lang), terms.delivery && shopLabel("delivery", lang)].filter(Boolean).join(" · ")}</p>
          {terms.delivery && terms.deliveryInfo && <p className="mt-1 whitespace-pre-line">{terms.deliveryInfo}</p>}
        </div>
        <div>
          <h3 className="font-semibold text-ink">{l("Paiement à la remise", "Payment on handover")}</h3>
          <p className="mt-1">{terms.paymentMethods.map((m) => shopLabel(m, lang)).join(" · ")}</p>
        </div>
      </div>
    </div>
  );
}

/* ---------------- Catalogue (/boutique) ---------------- */

export function ShopPage() {
  const { lang } = useI18n();
  const l = L(lang);
  const { user } = useAuth();
  const meta = useShopMeta();
  const [params, setParams] = useSearchParams();
  const category = (params.get("categorie") ?? "") as ShopCategory | "";
  const brand = params.get("marque") ?? "";
  const sort = params.get("tri") ?? "recent";
  const [q, setQ] = useState(params.get("q") ?? "");
  const [data, setData] = useState<{ results: ProductCard[]; total: number } | null>(null);
  const country = user?.countryCode ?? localStorage.getItem("nohivo.country") ?? "CM";

  useEffect(() => {
    setData(null);
    api.get<{ results: ProductCard[]; total: number }>(`/shop/products${qs({ category, brand, sort, q: params.get("q"), country, lang })}`)
      .then(setData).catch(() => setData({ results: [], total: 0 }));
  }, [category, brand, sort, params, country, lang]);

  const set = (k: string, v: string) => {
    const next = new URLSearchParams(params);
    if (v) next.set(k, v);
    else next.delete(k);
    setParams(next, { replace: true });
  };

  return (
    <div className="mx-auto max-w-7xl px-4 py-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <PageTitle sub={l(
          "Téléphones, tablettes, ordinateurs et accessoires neufs, garantis au moins un an. Chaque appareil est vérifié par l'équipe NOHIVO avant sa mise en vente.",
          "New phones, tablets, computers and accessories, with at least one year of warranty. Each device is checked by the NOHIVO team before it goes on sale.",
        )}>{l("Boutique", "Shop")}</PageTitle>
        {user && <Link to="/boutique/commandes" className="btn-outline mb-6"><ShoppingBag className="h-4 w-4" aria-hidden="true" />{l("Mes commandes", "My orders")}</Link>}
      </div>

      <div className="flex flex-wrap gap-2">
        {(["", ...(meta?.categories ?? [])] as (ShopCategory | "")[]).map((c) => (
          <button key={c || "all"} onClick={() => set("categorie", c)}
            className={`rounded-full border px-4 py-2 text-sm font-semibold transition ${category === c ? "border-brand-800 bg-brand-800 text-gold-100" : "border-slate-200 bg-white text-slate-700 hover:border-brand-300"}`}>
            {c ? shopLabel(c, lang) : l("Tout", "All")}
          </button>
        ))}
      </div>

      <form className="mt-4 flex flex-wrap gap-2" onSubmit={(e) => { e.preventDefault(); set("q", q.trim()); }}>
        <div className="relative min-w-56 flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" aria-hidden="true" />
          <input className="input pl-9" value={q} onChange={(e) => setQ(e.target.value)} placeholder={l("Ex. iPhone 16, Galaxy S25, MacBook Air", "E.g. iPhone 16, Galaxy S25, MacBook Air")} aria-label={l("Rechercher un appareil", "Search a device")} />
        </div>
        <select className="input w-auto" value={brand} onChange={(e) => set("marque", e.target.value)} aria-label={l("Marque", "Brand")}>
          <option value="">{l("Toutes les marques", "All brands")}</option>
          {meta?.brands.map((b) => <option key={b.code} value={b.code}>{b.name}</option>)}
        </select>
        <select className="input w-auto" value={sort} onChange={(e) => set("tri", e.target.value === "recent" ? "" : e.target.value)} aria-label={l("Trier", "Sort")}>
          <option value="recent">{l("Nouveautés", "Newest")}</option>
          <option value="price_asc">{l("Prix croissant", "Price: low to high")}</option>
          <option value="price_desc">{l("Prix décroissant", "Price: high to low")}</option>
        </select>
        <button className="btn-primary">{l("Rechercher", "Search")}</button>
      </form>

      {!data ? <Spinner /> : data.results.length === 0 ? (
        <div className="card mt-8 p-10 text-center text-slate-600">
          <Package className="mx-auto h-10 w-10 text-slate-300" aria-hidden="true" />
          <p className="mt-3">{l("Aucun appareil ne correspond encore à cette recherche.", "No device matches this search yet.")}</p>
        </div>
      ) : (
        <>
          <p className="mt-6 text-sm text-slate-500">{l(`${data.total} appareil(s)`, `${data.total} device(s)`)}</p>
          <div className="mt-3 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {data.results.map((p) => <ProductTile key={p.id} p={p} meta={meta} />)}
          </div>
        </>
      )}
    </div>
  );
}

/* ---------------- Device sheet (/boutique/:id) ---------------- */

interface ProductDetail extends ProductCard {
  boxContents: string;
  description: string;
  warrantyTerms: string;
  cityId: string;
  shopAddress: string | null;
  ratingAvg: number;
  ratingCount: number;
  sold: number;
  photos: { id: string; kind: string; objectKey: string }[];
}

export function ProductPage() {
  const { id } = useParams();
  const { lang } = useI18n();
  const l = L(lang);
  const meta = useShopMeta();
  const [data, setData] = useState<{ product: ProductDetail; seller: SellerTerms | null } | null | "missing">(null);
  const [current, setCurrent] = useState(0);
  useEffect(() => {
    api.get<{ product: ProductDetail; seller: SellerTerms | null }>(`/shop/products/${id}?lang=${lang}`).then(setData).catch(() => setData("missing"));
  }, [id, lang]);
  if (data === null) return <Spinner />;
  if (data === "missing") return <div className="py-24 text-center text-slate-600">{l("Cet appareil n'est plus en vente.", "This device is no longer on sale.")}</div>;
  const { product: p, seller } = data;
  const photo = p.photos[current] ?? p.photos[0];
  const fields = meta?.fields.filter((f) => f.in[p.category] && p.specs[f.key] !== undefined) ?? [];

  return (
    <div className="mx-auto max-w-6xl px-4 py-8">
      <Link to="/boutique" className="inline-flex items-center gap-1 text-sm text-brand-700"><ArrowLeft className="h-4 w-4" aria-hidden="true" />{l("Boutique", "Shop")}</Link>
      <div className="mt-4 grid gap-8 lg:grid-cols-[1.1fr_1fr]">
        <div>
          <div className="card flex aspect-square items-center justify-center overflow-hidden bg-white">
            {photo && <img src={fileUrl(photo.objectKey)!} alt={`${p.brand} ${p.model} · ${shopLabel(photo.kind, lang)}`} className="h-full w-full object-contain p-6" />}
          </div>
          <div className="mt-3 flex flex-wrap gap-2">
            {p.photos.map((ph, i) => (
              <button key={ph.id} onClick={() => setCurrent(i)} aria-label={shopLabel(ph.kind, lang)}
                className={`h-16 w-16 overflow-hidden rounded-xl border-2 bg-white ${i === current ? "border-gold-500" : "border-slate-200"}`}>
                <img src={fileUrl(ph.objectKey)!} alt="" className="h-full w-full object-contain p-1" />
              </button>
            ))}
          </div>
        </div>

        <div>
          <p className="text-sm font-semibold uppercase tracking-wide text-gold-700">{p.brand} · {shopLabel(p.category, lang)} · {l("Neuf, scellé", "New, sealed")}</p>
          <h1 className="mt-1 font-display text-3xl font-bold text-ink sm:text-4xl">{p.model}</h1>
          <p className="mt-1 text-slate-600">{specSummary(meta, p, lang)}</p>
          <p className="mt-4 text-3xl font-bold text-brand-800">{formatMoney(p.priceMinor, p.currency, lang)}</p>
          <p className={`mt-1 text-sm font-semibold ${p.stock > 0 ? "text-brand-700" : "text-slate-500"}`}>
            {p.stock > 0 ? l(`En stock (${p.stock})`, `In stock (${p.stock})`) : l("Épuisé pour le moment", "Sold out for now")}
          </p>

          <div className="mt-5 rounded-2xl border border-gold-200 bg-gold-50 p-4">
            <p className="flex items-center gap-2 font-semibold text-ink"><ShieldCheck className="h-5 w-5 text-gold-600" aria-hidden="true" />
              {l(`${shopLabel(p.warrantyType, lang)} de ${p.warrantyMonths} mois`, `${p.warrantyMonths}-month ${shopLabel(p.warrantyType, lang).toLowerCase()}`)}
            </p>
            <p className="mt-1 whitespace-pre-line text-sm text-slate-700">{p.warrantyTerms}</p>
            <p className="mt-2 text-xs text-slate-500">{l("La garantie démarre le jour où vous confirmez la réception dans NOHIVO.", "The warranty starts on the day you confirm receipt in NOHIVO.")}</p>
          </div>

          <div className="mt-5 flex items-center gap-3 rounded-2xl border border-slate-200 p-4">
            <Store className="h-8 w-8 text-brand-700" aria-hidden="true" />
            <div className="min-w-0 flex-1">
              <Link to={`/p/${p.sellerSlug}`} className="font-semibold text-ink hover:text-brand-700">{p.sellerName}</Link>
              <div className="flex flex-wrap items-center gap-2 text-sm text-slate-600">
                {p.sellerVerified && <VerifiedBadge />}
                <Rating value={p.ratingAvg} count={p.ratingCount} />
              </div>
              <p className="flex items-center gap-1 text-xs text-slate-500"><MapPin className="h-3.5 w-3.5" aria-hidden="true" />{p.shopAddress ? `${p.shopAddress}, ` : ""}{p.city}</p>
            </div>
          </div>

          {p.stock > 0 && seller && <OrderForm product={p} seller={seller} />}
        </div>
      </div>

      <div className="mt-10 grid gap-6 lg:grid-cols-2">
        <section className="card p-6">
          <h2 className="font-display text-xl font-bold text-ink">{l("Caractéristiques", "Specifications")}</h2>
          <dl className="mt-4 divide-y divide-slate-100 text-sm">
            <div className="flex justify-between gap-4 py-2"><dt className="text-slate-500">{l("Marque", "Brand")}</dt><dd className="font-medium text-ink">{p.brand}</dd></div>
            <div className="flex justify-between gap-4 py-2"><dt className="text-slate-500">{l("Modèle", "Model")}</dt><dd className="font-medium text-ink">{p.model}</dd></div>
            {fields.map((f) => (
              <div key={f.key} className="flex justify-between gap-4 py-2">
                <dt className="text-slate-500">{lang === "en" ? f.en : f.fr}</dt>
                <dd className="text-right font-medium text-ink">{specValue(f, p.specs[f.key], lang)}</dd>
              </div>
            ))}
            <div className="flex justify-between gap-4 py-2"><dt className="text-slate-500">{l("État", "Condition")}</dt><dd className="font-medium text-ink">{l("Neuf, dans son emballage d'origine", "New, in its original box")}</dd></div>
          </dl>
          <h3 className="mt-6 font-semibold text-ink">{l("Contenu de la boîte", "In the box")}</h3>
          <p className="mt-1 whitespace-pre-line text-sm text-slate-700">{p.boxContents}</p>
          <h3 className="mt-6 font-semibold text-ink">{l("Description", "Description")}</h3>
          <p className="mt-1 whitespace-pre-line text-sm text-slate-700">{p.description}</p>
        </section>
        {seller && (
          <section className="card p-6">
            <h2 className="mb-4 font-display text-xl font-bold text-ink">{l("Conditions du vendeur", "Seller's conditions")}</h2>
            <SellerTermsBox terms={seller} />
          </section>
        )}
      </div>
    </div>
  );
}

function OrderForm({ product, seller }: { product: ProductDetail; seller: SellerTerms }) {
  const { lang } = useI18n();
  const l = L(lang);
  const { user } = useAuth();
  const navigate = useNavigate();
  const cities = useCities(product.countryCode);
  const { msg, busy, run } = useAction();
  const [f, setF] = useState({
    quantity: 1,
    mode: (seller.pickup ? "pickup" : "delivery") as "pickup" | "delivery",
    cityId: product.cityId,
    address: "",
    phone: user?.phone ?? "",
    note: "",
  });
  if (!user) {
    return (
      <Link to={`/connexion?next=${encodeURIComponent(`/boutique/${product.id}`)}`} className="btn-primary mt-5 w-full justify-center py-3">
        <ShoppingBag className="h-5 w-5" aria-hidden="true" />{l("Se connecter pour commander", "Log in to order")}
      </Link>
    );
  }
  const submit = (e: FormEvent) => {
    e.preventDefault();
    run(async () => {
      await api.post("/shop/orders", {
        productId: product.id, quantity: f.quantity, mode: f.mode, phone: f.phone, note: f.note || undefined,
        ...(f.mode === "delivery" ? { cityId: f.cityId, address: f.address } : {}),
      });
      navigate("/boutique/commandes?envoyee=1");
    });
  };
  return (
    <form onSubmit={submit} className="card mt-5 space-y-3 p-5">
      <h2 className="font-semibold text-ink">{l("Commander", "Order")}</h2>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label={l("Quantité", "Quantity")}>
          <input type="number" className="input" min={1} max={Math.min(20, product.stock)} required value={f.quantity} onChange={(e) => setF({ ...f, quantity: Number(e.target.value) })} />
        </Field>
        <Field label={l("Téléphone pour vous joindre", "Phone to reach you")}>
          <input type="tel" className="input" required minLength={6} value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} />
        </Field>
      </div>
      <fieldset>
        <legend className="label">{l("Remise de l'appareil", "Getting the device")}</legend>
        <div className="flex flex-wrap gap-4 pt-1 text-sm">
          {seller.pickup && (
            <label className="flex items-center gap-2"><input type="radio" className="accent-brand-700" checked={f.mode === "pickup"} onChange={() => setF({ ...f, mode: "pickup" })} /><Store className="h-4 w-4" aria-hidden="true" />{shopLabel("pickup", lang)}</label>
          )}
          {seller.delivery && (
            <label className="flex items-center gap-2"><input type="radio" className="accent-brand-700" checked={f.mode === "delivery"} onChange={() => setF({ ...f, mode: "delivery" })} /><Truck className="h-4 w-4" aria-hidden="true" />{shopLabel("delivery", lang)}</label>
          )}
        </div>
      </fieldset>
      {f.mode === "delivery" && (
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label={l("Ville", "City")}>
            <select className="input" value={f.cityId} onChange={(e) => setF({ ...f, cityId: e.target.value })}>
              {cities.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </Field>
          <Field label={l("Adresse de livraison", "Delivery address")}>
            <input className="input" required maxLength={255} value={f.address} onChange={(e) => setF({ ...f, address: e.target.value })} />
          </Field>
        </div>
      )}
      <Field label={l("Message au vendeur (facultatif)", "Message to the seller (optional)")}>
        <textarea className="input min-h-16" maxLength={1000} value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} />
      </Field>
      <div className="flex items-center justify-between gap-3 border-t border-slate-100 pt-3">
        <p className="text-sm text-slate-600">{l("Total", "Total")} <span className="text-lg font-bold text-brand-800">{formatMoney(product.priceMinor * f.quantity, product.currency, lang)}</span></p>
        <button className="btn-primary" disabled={busy}>{l("Envoyer la commande", "Send the order")}</button>
      </div>
      <p className="text-xs text-slate-500">{l("Vous payez le vendeur à la remise de l'appareil. Vérifiez qu'il est neuf et scellé avant de payer.", "You pay the seller when you get the device. Check that it is new and sealed before paying.")}</p>
      {msg && <Alert kind={msg.kind}>{msg.text}</Alert>}
    </form>
  );
}

/* ---------------- Client orders (/boutique/commandes) ---------------- */

export function MyOrdersPage() {
  const { lang } = useI18n();
  const l = L(lang);
  const [params] = useSearchParams();
  const [orders, setOrders] = useState<ShopOrder[] | null>(null);
  const { msg, run } = useAction();
  const load = useCallback(() => api.get<{ orders: ShopOrder[] }>(`/shop/orders?lang=${lang}`).then((d) => setOrders(d.orders)), [lang]);
  useEffect(() => { load(); }, [load]);
  if (!orders) return <Spinner />;
  return (
    <div className="mx-auto max-w-4xl px-4 py-8">
      <Link to="/boutique" className="inline-flex items-center gap-1 text-sm text-brand-700"><ArrowLeft className="h-4 w-4" aria-hidden="true" />{l("Boutique", "Shop")}</Link>
      <PageTitle sub={l("Suivez vos commandes et retrouvez la date de fin de garantie de chaque appareil.", "Follow your orders and find the warranty end date of each device.")}>{l("Mes commandes", "My orders")}</PageTitle>
      {params.get("envoyee") && <div className="mb-4"><Alert kind="success">{l("Commande envoyée. Le vendeur va la confirmer.", "Order sent. The seller will confirm it.")}</Alert></div>}
      {msg && <div className="mb-4"><Alert kind={msg.kind}>{msg.text}</Alert></div>}
      {orders.length === 0 ? (
        <p className="card p-8 text-center text-slate-600">{l("Vous n'avez pas encore passé de commande.", "You have not ordered anything yet.")}</p>
      ) : (
        <ul className="space-y-3">
          {orders.map((o) => (
            <li key={o.id} className="card flex flex-wrap gap-4 p-4">
              <div className="h-20 w-20 shrink-0 overflow-hidden rounded-xl border border-slate-100 bg-white">
                {o.photoKey && <img src={fileUrl(o.photoKey)!} alt="" className="h-full w-full object-contain p-1" />}
              </div>
              <div className="min-w-0 flex-1 space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <Link to={`/boutique/${o.productId}`} className="font-semibold text-ink hover:text-brand-700">{o.brand} {o.model}</Link>
                  <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${orderColor(o.status)}`}>{shopLabel(o.status, lang)}</span>
                </div>
                <p className="text-sm text-slate-600">
                  {o.quantity} × {formatMoney(o.unitPriceMinor, o.currency, lang)} = <span className="font-semibold text-ink">{formatMoney(o.totalMinor, o.currency, lang)}</span>
                  {" · "}{shopLabel(o.mode, lang)}{o.mode === "delivery" && o.address ? ` : ${o.address}, ${o.city}` : ""}
                </p>
                <p className="text-xs text-slate-500">
                  {l("Vendeur", "Seller")} : <Link to={`/p/${o.sellerSlug}`} className="text-brand-700">{o.sellerName}</Link>
                  {o.mode === "pickup" && o.shopAddress ? ` · ${o.shopAddress}, ${o.shopCity}` : ""} · {formatDate(o.createdAt, lang)}
                </p>
                {o.refusalReason && <p className="text-sm text-red-700">{l("Motif", "Reason")} : {o.refusalReason}</p>}
                {o.warrantyUntil && (
                  <p className="inline-flex items-center gap-1 text-sm font-semibold text-brand-700">
                    <CalendarCheck className="h-4 w-4" aria-hidden="true" />
                    {l(`Garantie jusqu'au ${formatDate(o.warrantyUntil, lang)}`, `Warranty until ${formatDate(o.warrantyUntil, lang)}`)}
                  </p>
                )}
              </div>
              <div className="flex flex-col items-end gap-2">
                {o.status === "pending" && (
                  <button className="btn-outline" onClick={() => run(async () => { await api.post(`/shop/orders/${o.id}/cancel`); await load(); }, l("Commande annulée.", "Order cancelled."))}>
                    {l("Annuler", "Cancel")}
                  </button>
                )}
                {(o.status === "accepted" || o.status === "handed_over") && (
                  <button className="btn-primary" onClick={() => run(async () => { await api.post(`/shop/orders/${o.id}/received`); await load(); }, l("Réception confirmée : votre garantie a démarré.", "Receipt confirmed: your warranty has started."))}>
                    <PackageCheck className="h-4 w-4" aria-hidden="true" />{l("J'ai reçu l'appareil", "I received the device")}
                  </button>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/* ---------------- Seller's devices on their public profile ---------------- */

export function ProShop({ slug }: { slug: string }) {
  const { lang } = useI18n();
  const l = L(lang);
  const meta = useShopMeta();
  const [data, setData] = useState<{ terms: SellerTerms | null; products: ProductCard[] } | null>(null);
  const [showTerms, setShowTerms] = useState(false);
  useEffect(() => {
    api.get<{ terms: SellerTerms | null; products: ProductCard[] }>(`/shop/sellers/${slug}?lang=${lang}`).then(setData).catch(() => setData(null));
  }, [slug, lang]);
  if (!data?.products.length) return null;
  return (
    <section className="card p-6">
      <h2 className="flex items-center gap-2 font-display font-bold text-lg text-ink"><ShoppingBag className="h-5 w-5 text-gold-600" aria-hidden="true" />{l("Appareils neufs en vente", "New devices for sale")}</h2>
      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        {data.products.map((p) => <ProductTile key={p.id} p={p} meta={meta} />)}
      </div>
      {data.terms && (
        <div className="mt-4 border-t border-slate-100 pt-4">
          <button className="text-sm font-semibold text-brand-700" onClick={() => setShowTerms(!showTerms)} aria-expanded={showTerms}>
            {showTerms ? l("Masquer les conditions de vente", "Hide the terms of sale") : l("Lire les conditions de vente", "Read the terms of sale")}
          </button>
          {showTerms && <div className="mt-3"><SellerTermsBox terms={data.terms} /></div>}
        </div>
      )}
    </section>
  );
}

/* ---------------- Home page showcase ---------------- */

/** Latest devices approved in the shop. Hidden while there are none. */
export function ShopShowcase() {
  const { lang } = useI18n();
  const l = L(lang);
  const meta = useShopMeta();
  const { user } = useAuth();
  const [items, setItems] = useState<ProductCard[] | null>(null);
  const country = user?.countryCode ?? localStorage.getItem("nohivo.country") ?? "CM";
  useEffect(() => {
    api.get<{ results: ProductCard[] }>(`/shop/products${qs({ country, lang })}`).then((d) => setItems(d.results.filter((p) => p.stock > 0).slice(0, 4))).catch(() => setItems([]));
  }, [country, lang]);
  if (!items?.length) return null;
  return (
    <section className="mx-auto max-w-7xl px-4 pt-20 max-md:pt-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="eyebrow">{l("Boutique", "Shop")}</p>
          <h2 className="mt-2 font-display text-3xl font-bold sm:text-4xl">{l("Téléphones et ordinateurs neufs, garantis", "New phones and computers, under warranty")}</h2>
          <p className="mt-2 max-w-2xl text-slate-600">{l("iPhone, Samsung, Mac et accessoires, vérifiés par l'équipe NOHIVO avant leur mise en vente. Garantie d'au moins un an.", "iPhone, Samsung, Mac and accessories, checked by the NOHIVO team before going on sale. At least one year of warranty.")}</p>
        </div>
        <Link to="/boutique" className="inline-flex items-center gap-1.5 text-sm font-semibold text-brand-700 hover:text-brand-900">{l("Voir toute la boutique", "See the whole shop")}</Link>
      </div>
      <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {items.map((p) => <ProductTile key={p.id} p={p} meta={meta} />)}
      </div>
    </section>
  );
}
