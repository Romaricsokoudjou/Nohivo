import { useEffect, useState, type ReactNode } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { Heart, PackageCheck, RotateCcw, ShieldCheck, Star, Store, Truck } from "lucide-react";
import { Spinner } from "../../components/ui";
import { api, ApiRequestError, fileUrl, formatMoney } from "../../lib/api";
import { AgeDoor, DiscreetLine } from "../lingerie/Lingerie";
import { AddToBasket } from "../lingerie/Basket";
import { useAuth } from "../../lib/auth";
import { useI18n } from "../../lib/i18n";
import { catName, useStoreMeta, variantLabel, type ProductCard, type Variant } from "../../lib/storeCatalog";
import { ProductGrid } from "./StoreParts";
import { InstallmentOfferBox } from "./StoreInstallments";

export interface PublicProduct {
  id: string; code: string; name: string; model: string; description: string; specs: Record<string, string | number>; boxContents: string | null;
  category: string; subcategory: string | null; brandCode: string; brand: string; currency: string; warrantyMonths: number;
  warrantyType: "manufacturer" | "commercial"; warrantyProvider: string; warrantyTerms: string; warrantyExclusions: string | null;
  returnDays: number; returnPolicy: string; deliveryDaysMin: number; deliveryDaysMax: number; publishedAt: string | null;
  freeDelivery?: boolean | null;
  shopId: string; shopName: string; shopSlug: string; shopCity: string | null; shopCountry: string | null; shopLogoKey: string | null;
  photos: { id: string; objectKey: string; color?: string | null }[]; variants: Variant[];
  promoBp: number; promoEndsAt: string | null; rating: number | null; reviewsCount: number; shopRating: number | null;
}

interface PublicReview { id: string; rating: number; comment: string | null; sellerReply: string | null; createdAt: string; author: string; variantLabel: string }

export function Stars({ value, size = "h-4 w-4" }: { value: number; size?: string }) {
  return (
    <span className="inline-flex" aria-label={`${value}/5`}>
      {[1, 2, 3, 4, 5].map((i) => <Star key={i} className={`${size} ${i <= Math.round(value) ? "fill-gold-400 text-gold-400" : "text-slate-300"}`} aria-hidden="true" />)}
    </span>
  );
}

function Block({ icon, title, children }: { icon: ReactNode; title: string; children: ReactNode }) {
  return (
    <div className="flex gap-3 rounded-2xl border border-slate-200 bg-white p-4">
      <span className="mt-0.5 shrink-0 text-emerald-700">{icon}</span>
      <div className="min-w-0 text-sm"><p className="font-semibold text-ink">{title}</p><div className="mt-1 space-y-1 text-slate-600">{children}</div></div>
    </div>
  );
}

/** Product sheet: photos, variants, price, stock, shop, warranty, delivery time and return policy. */
export function StoreProductPage() {
  const { id } = useParams();
  const { lang } = useI18n();
  const l = (fr: string, en: string) => (lang === "en" ? en : fr);
  const { user } = useAuth();
  const navigate = useNavigate();
  const meta = useStoreMeta();
  const [p, setP] = useState<PublicProduct | null | false | "door" | "closed">(null);
  const [reload, setReload] = useState(0);
  const [wish, setWish] = useState(false);
  const [photoIdx, setPhotoIdx] = useState(0);
  const [variantId, setVariantId] = useState<string | null>(null);
  const [reviews, setReviews] = useState<PublicReview[]>([]);
  useEffect(() => {
    setP(null);
    api.get<{ product: PublicProduct; inWishlist: boolean; reviews: PublicReview[] }>(`/store/catalog/products/${id}`)
      .then((r) => {
        setP(r.product);
        setReviews(r.reviews ?? []);
        setWish(r.inWishlist);
        setPhotoIdx(0);
        const first = r.product.variants.find((v) => (v.available ?? 0) > 0) ?? r.product.variants[0];
        setVariantId(first?.id ?? null);
      })
      .catch((e) => {
        // NOHIVO LINGERIE: an adult article opens after the 18+ door, and only where it is sold.
        const code = e instanceof ApiRequestError ? e.code : "";
        setP(code === "lingerie_adult_required" ? "door" : code === "lingerie_closed_here" ? "closed" : false);
      });
  }, [id, reload]);
  if (p === null) return <Spinner />;
  if (p === "door") return <AgeDoor onDone={() => setReload((x) => x + 1)} />;
  if (p === "closed") return <p className="card p-8 text-center text-slate-600">{l("Cet article n'est pas disponible dans votre pays.", "This article is not available in your country.")}</p>;
  if (p === false) return <p className="card p-8 text-center text-slate-600">{l("Ce produit n'est pas disponible.", "This product is not available.")}</p>;
  const v = p.variants.find((x) => x.id === variantId) ?? p.variants[0];
  const cat = meta?.categories.find((c) => c.code === p.category);
  const sub = meta?.categories.find((c) => c.code === p.subcategory);
  const specs = (meta?.specFields ?? []).filter((f) => p.specs[f.key] !== undefined);
  const toggleWish = async () => {
    if (!user) return navigate(`/connexion?next=/boutique/produit/${p.id}`);
    if (wish) await api.del(`/me/store/catalog/wishlist/${p.id}`); else await api.post(`/me/store/catalog/wishlist/${p.id}`);
    setWish(!wish);
  };
  const available = v?.available ?? 0;
  // « Plusieurs couleurs par exposition » (Romaric, 2026-12-22) : the chosen colour's photos, and the photos of every colour.
  const ofColor = v?.color ? p.photos.filter((ph) => ph.color && ph.color.toLowerCase() === v.color!.toLowerCase()) : [];
  const photos = ofColor.length ? [...ofColor, ...p.photos.filter((ph) => !ph.color)] : p.photos.filter((ph) => !ph.color).length ? p.photos.filter((ph) => !ph.color) : p.photos;
  return (
    <div className="space-y-6">
      <nav className="flex flex-wrap gap-1 text-xs text-slate-500">
        <Link to="/boutique" className="hover:text-brand-700">STORE</Link>
        {p.category === "lingerie" && <><span>/</span><Link to="/boutique/lingerie" className="hover:text-brand-700">Lingerie</Link></>}
        {p.category === "lingerie" && sub && <><span>/</span><Link to={`/boutique/lingerie?categorie=${sub.code}`} className="hover:text-brand-700">{catName(sub, lang)}</Link></>}
        {cat && p.category !== "lingerie" && <><span>/</span><Link to={`/boutique/recherche?category=${cat.code}`} className="hover:text-brand-700">{catName(cat, lang)}</Link></>}
        {sub && p.category !== "lingerie" && <><span>/</span><Link to={`/boutique/recherche?category=${sub.code}`} className="hover:text-brand-700">{catName(sub, lang)}</Link></>}
      </nav>
      <div className="grid gap-6 lg:grid-cols-2">
        <div className="space-y-3">
          <div className="aspect-square overflow-hidden rounded-3xl border border-slate-200 bg-white">
            {(photos[photoIdx] ?? photos[0]) && <img src={fileUrl((photos[photoIdx] ?? photos[0]).objectKey)!} alt={p.name} className="h-full w-full object-contain p-4" />}
          </div>
          {photos.length > 1 && (
            <div className="flex gap-2 overflow-x-auto">
              {photos.map((ph, i) => (
                <button key={ph.id} onClick={() => setPhotoIdx(i)} className={`h-16 w-16 shrink-0 overflow-hidden rounded-xl border-2 bg-white ${i === photoIdx ? "border-gold-500" : "border-slate-200"}`}>
                  <img src={fileUrl(ph.objectKey)!} alt="" className="h-full w-full object-contain p-1" />
                </button>
              ))}
            </div>
          )}
        </div>
        <div className="space-y-4">
          <div>
            <p className="text-sm font-semibold uppercase tracking-wide text-slate-500">{p.brand}</p>
            <div className="flex items-start justify-between gap-3">
              <h1 className="font-display text-2xl font-bold text-ink sm:text-3xl">{p.name}</h1>
              <button onClick={toggleWish} className="rounded-full border border-slate-200 bg-white p-2" aria-label={wish ? l("Retirer des favoris", "Remove from wishlist") : l("Ajouter aux favoris", "Add to wishlist")}>
                <Heart className={`h-5 w-5 ${wish ? "fill-red-500 text-red-500" : "text-slate-500"}`} aria-hidden="true" />
              </button>
            </div>
            <p className="text-sm text-slate-500">{l("Modèle", "Model")} {p.model} · {p.code}</p>
            {p.reviewsCount > 0 && <a href="#avis" className="mt-1 flex items-center gap-1.5 text-sm text-slate-600"><Stars value={p.rating ?? 0} />{p.rating?.toString().replace(".", ",")} · {p.reviewsCount} {l("avis", "reviews")}</a>}
          </div>
          {v && (
            <div>
              <p className="font-display text-3xl font-bold text-ink">{formatMoney(v.priceMinor, p.currency, lang)}
                {p.promoBp > 0 && v.basePriceMinor != null && <span className="ml-2 text-base font-normal text-slate-400 line-through">{formatMoney(v.basePriceMinor, p.currency, lang)}</span>}</p>
              {p.promoBp > 0 && <p className="text-sm font-semibold text-red-700">−{Math.round(p.promoBp / 100)} %{p.promoEndsAt ? l(` jusqu'au ${new Date(p.promoEndsAt).toLocaleDateString("fr-FR")}`, ` until ${new Date(p.promoEndsAt).toLocaleDateString("en-GB")}`) : ""}</p>}
            </div>
          )}
          {p.variants.length > 1 && (
            <div className="flex flex-wrap gap-2">
              {p.variants.map((x) => (
                <button key={x.id} onClick={() => { setVariantId(x.id); setPhotoIdx(0); }}
                  className={`rounded-xl border px-3 py-2 text-left text-sm ${x.id === v?.id ? "border-ink bg-ink text-white" : "border-slate-200 bg-white text-ink"} ${(x.available ?? 0) <= 0 ? "opacity-50" : ""}`}>
                  {variantLabel(x, lang)}
                </button>
              ))}
            </div>
          )}
          {p.variants.length === 1 && v && <p className="text-sm text-slate-600">{variantLabel(v, lang)}</p>}
          <p className={`text-sm font-semibold ${available > 0 ? "text-emerald-700" : "text-red-700"}`}>
            {available > 0 ? (available <= 3 ? l(`Plus que ${available} en stock`, `Only ${available} left`) : l("En stock", "In stock")) : l("Rupture de stock", "Out of stock")}
          </p>
          {v && available > 0 && (p.category === "lingerie" ? <AddToBasket variantId={v.id} productId={p.id} /> : (
            <Link to={`/boutique/commande?variante=${v.id}`} className="btn-primary w-full justify-center py-3 text-base">{l("Commander", "Order")}</Link>
          ))}
          {v && available > 0 && p.category !== "lingerie" && <InstallmentOfferBox variantId={v.id} />}
          {p.category === "lingerie" && <DiscreetLine />}
          <div className="grid gap-3">
            {p.category !== "lingerie" && <Block icon={<ShieldCheck className="h-5 w-5" aria-hidden="true" />} title={l(`Garantie ${p.warrantyMonths} mois`, `${p.warrantyMonths}-month warranty`)}>
              <p>{p.warrantyType === "manufacturer" ? l("Garantie constructeur", "Manufacturer warranty") : l("Garantie commerciale", "Commercial warranty")} · {p.warrantyProvider}</p>
              <p className="whitespace-pre-wrap">{p.warrantyTerms}</p>
              {p.warrantyExclusions && <p className="whitespace-pre-wrap text-xs">{l("Exclusions", "Exclusions")} : {p.warrantyExclusions}</p>}
            </Block>}
            <Block icon={<Truck className="h-5 w-5" aria-hidden="true" />} title={p.freeDelivery ? l("Livraison gratuite", "Free delivery") : l("Livraison offerte par NOHIVO", "Free delivery, paid by NOHIVO")}>
              <p>{p.deliveryDaysMin === p.deliveryDaysMax ? l(`${p.deliveryDaysMax} jour(s)`, `${p.deliveryDaysMax} day(s)`) : l(`${p.deliveryDaysMin} à ${p.deliveryDaysMax} jours`, `${p.deliveryDaysMin} to ${p.deliveryDaysMax} days`)}</p>
            </Block>
            <Block icon={<RotateCcw className="h-5 w-5" aria-hidden="true" />} title={p.returnDays ? l(`Retour sous ${p.returnDays} jours`, `Return within ${p.returnDays} days`) : l("Retours", "Returns")}>
              <p className="whitespace-pre-wrap">{p.returnPolicy}</p>
            </Block>
            {/* Romaric, 2026-12-20: shop names are not shown to clients; every product is sold by NOHIVO. */}
            <div className="flex items-center gap-3 rounded-2xl border border-slate-200 bg-white p-4">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#070a09] text-gold-300"><Store className="h-5 w-5" aria-hidden="true" /></span>
              <span className="block text-sm font-semibold text-ink">{l("Vendu par NOHIVO", "Sold by NOHIVO")}</span>
            </div>
          </div>
        </div>
      </div>
      <section className="card space-y-3 p-5">
        <h2 className="font-display text-lg font-bold text-ink">{l("Description", "Description")}</h2>
        <p className="whitespace-pre-wrap text-sm text-slate-700">{p.description}</p>
        {p.boxContents && <p className="flex gap-2 text-sm text-slate-700"><PackageCheck className="h-5 w-5 shrink-0 text-slate-400" aria-hidden="true" />{p.boxContents}</p>}
      </section>
      {specs.length > 0 && (
        <section className="card p-5">
          <h2 className="mb-3 font-display text-lg font-bold text-ink">{l("Caractéristiques techniques", "Technical specifications")}</h2>
          <dl className="divide-y divide-slate-100 text-sm">
            {specs.map((f) => (
              <div key={f.key} className="flex justify-between gap-4 py-2">
                <dt className="text-slate-500">{lang === "en" ? f.en : f.fr}</dt>
                <dd className="text-right font-semibold text-ink">{String(p.specs[f.key])}{f.unit ? ` ${f.unit}` : ""}</dd>
              </div>
            ))}
          </dl>
        </section>
      )}
      <section id="avis" className="card space-y-3 p-5">
        <h2 className="font-display text-lg font-bold text-ink">{l("Avis des acheteurs", "Buyer reviews")}</h2>
        {reviews.length === 0 ? <p className="text-sm text-slate-500">{l("Pas encore d'avis. Seuls les clients qui ont reçu ce produit peuvent en donner.", "No review yet. Only clients who received this product can review it.")}</p> : (
          <ul className="divide-y divide-slate-100">
            {reviews.map((r) => (
              <li key={r.id} className="space-y-1 py-3 text-sm">
                <p className="flex flex-wrap items-center gap-2"><Stars value={r.rating} /><span className="font-semibold text-ink">{r.author}</span>
                  <span className="text-xs text-slate-500">{new Date(r.createdAt).toLocaleDateString(lang === "en" ? "en-GB" : "fr-FR")} · {r.variantLabel}</span></p>
                {r.comment && <p className="whitespace-pre-wrap text-slate-700">{r.comment}</p>}
                {r.sellerReply && <p className="rounded-xl bg-slate-50 p-2 text-slate-600"><span className="font-semibold">NOHIVO : </span>{r.sellerReply}</p>}
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

/** Products of one shop. */
export function StoreShopPage() {
  const { slug } = useParams();
  const { lang } = useI18n();
  const l = (fr: string, en: string) => (lang === "en" ? en : fr);
  type ShopView = { shop: { name: string; description: string | null; city: string | null; countryName: string | null; logoKey: string | null; shopAddress: string | null; rating: number | null; reviews: number }; products: ProductCard[] };
  const [d, setD] = useState<ShopView | null | false>(null);
  useEffect(() => { api.get<ShopView>(`/store/catalog/shops/${slug}`).then(setD).catch(() => setD(false)); }, [slug]);
  if (d === null) return <Spinner />;
  if (d === false) return <p className="card p-8 text-center text-slate-600">{l("Boutique introuvable.", "Shop not found.")}</p>;
  return (
    <div className="space-y-5">
      <div className="card flex items-center gap-4 p-5">
        <span className="flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-2xl bg-[#070a09] text-gold-300">
          {d.shop.logoKey ? <img src={fileUrl(d.shop.logoKey)!} alt="" className="h-full w-full object-cover" /> : <Store className="h-8 w-8" aria-hidden="true" />}
        </span>
        <div className="min-w-0">
          <h1 className="font-display text-2xl font-bold text-ink">{d.shop.name}</h1>
          <p className="text-sm text-slate-500">{[d.shop.shopAddress, d.shop.city, d.shop.countryName].filter(Boolean).join(", ")}</p>
          {d.shop.reviews > 0 && <p className="mt-1 flex items-center gap-1.5 text-sm text-slate-600"><Stars value={d.shop.rating ?? 0} />{d.shop.rating?.toString().replace(".", ",")} · {d.shop.reviews} {l("avis", "reviews")}</p>}
        </div>
      </div>
      {d.shop.description && <p className="whitespace-pre-wrap text-sm text-slate-700">{d.shop.description}</p>}
      <ProductGrid products={d.products} />
    </div>
  );
}

/** Wishlist of the signed-in client. */
export function StoreWishlistPage() {
  const { lang } = useI18n();
  const l = (fr: string, en: string) => (lang === "en" ? en : fr);
  const { user, loading } = useAuth();
  const [products, setProducts] = useState<ProductCard[] | null>(null);
  useEffect(() => { if (user) api.get<{ products: ProductCard[] }>("/me/store/catalog/wishlist").then((r) => setProducts(r.products)); }, [user]);
  if (loading) return <Spinner />;
  if (!user) return <div className="card p-6 text-center"><Link to="/connexion?next=/boutique/favoris" className="btn-primary inline-flex">{l("Se connecter", "Sign in")}</Link></div>;
  return (
    <div className="space-y-4">
      <h1 className="font-display text-2xl font-bold text-ink">{l("Mes favoris", "My wishlist")}</h1>
      {!products ? <Spinner /> : <ProductGrid products={products} empty={<p className="card p-8 text-center text-slate-600">{l("Aucun favori.", "No favourites yet.")}</p>} />}
    </div>
  );
}
