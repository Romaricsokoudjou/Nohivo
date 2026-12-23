import { useEffect, useState } from "react";
import { Link } from "react-router";
import { ArrowRight, BadgeCheck, ShieldCheck, Store, Truck } from "lucide-react";
import { api, qs } from "../../lib/api";
import { useAuth } from "../../lib/auth";
import { useStoreZone, zoneParams } from "../../lib/storeZone";
import { StoreZonePicker } from "../../components/StoreZonePicker";
import { useI18n } from "../../lib/i18n";
import { photo } from "../../lib/photos";
import { catName, useStoreMeta, type ProductCard } from "../../lib/storeCatalog";
import { ProductRow, StoreSearchBar } from "./StoreParts";
import { LingerieBanner } from "../lingerie/Lingerie";

interface Home {
  newest: ProductCard[];
  popular: ProductCard[];
  bestSellers: ProductCard[];
  promotions: ProductCard[];
  recent: ProductCard[];
  suggested: ProductCard[];
}

/** NOHIVO STORE home: search, the zone, categories and products. Shop names are not shown to clients (Romaric, 2026-12-20). */
export function StoreHomePage() {
  const { lang } = useI18n();
  const l = (fr: string, en: string) => (lang === "en" ? en : fr);
  const meta = useStoreMeta();
  const [home, setHome] = useState<Home | null>(null);
  const { user } = useAuth();
  const zone = useStoreZone();
  const zoneQs = qs(zoneParams(zone, user?.countryCode));
  useEffect(() => { api.get<Home>(`/store/catalog/home${zoneQs}`).then(setHome).catch(() => setHome(null)); }, [zoneQs]);
  const mains = (meta?.categories ?? []).filter((c) => !c.parent);
  return (
    <div className="space-y-8">
      <section className="relative overflow-hidden rounded-3xl bg-[#070a09] text-white">
        <img src={photo("photo-1583573636246-18cb2246697f", 1400, 700)} alt="" className="absolute inset-0 h-full w-full object-cover opacity-40" />
        <div className="absolute inset-0 bg-gradient-to-t from-[#070a09] via-[#070a09]/60 to-transparent" />
        <div className="relative space-y-4 px-5 pb-6 pt-20 sm:px-10 sm:pt-32">
          <div>
            <p className="font-display text-sm font-extrabold tracking-[0.3em] text-gold-300">NOHIVO STORE</p>
            <h1 className="mt-1 max-w-xl font-display text-3xl font-bold text-white sm:text-5xl">{l("La technologie en toute confiance", "Technology you can trust")}</h1>
          </div>
          <div className="max-w-xl text-ink"><StoreSearchBar /></div>
          <StoreZonePicker dark />
          <div className="flex flex-wrap gap-2 text-xs font-semibold">
            <span className="inline-flex items-center gap-1 rounded-full bg-white/10 px-3 py-1.5"><BadgeCheck className="h-4 w-4 text-gold-300" aria-hidden="true" />{l("Neuf uniquement", "New only")}</span>
            <span className="inline-flex items-center gap-1 rounded-full bg-white/10 px-3 py-1.5"><ShieldCheck className="h-4 w-4 text-gold-300" aria-hidden="true" />{l("Garantie 12 mois minimum", "12-month warranty minimum")}</span>
            <span className="inline-flex items-center gap-1 rounded-full bg-white/10 px-3 py-1.5"><Store className="h-4 w-4 text-gold-300" aria-hidden="true" />{l("Vendu par NOHIVO", "Sold by NOHIVO")}</span>
            <span className="inline-flex items-center gap-1 rounded-full bg-white/10 px-3 py-1.5"><Truck className="h-4 w-4 text-gold-300" aria-hidden="true" />{l("Livraison gratuite dans votre pays", "Free delivery in your country")}</span>
          </div>
        </div>
      </section>

      {mains.length > 0 && (
        <section className="space-y-3">
          <h2 className="font-display text-xl font-bold text-ink">{l("Catégories", "Categories")}</h2>
          <div className="grid grid-cols-3 gap-3 sm:grid-cols-5 lg:grid-cols-7">
            {/* NOHIVO LINGERIE: its own department, by category (not mixed with the rest of the Boutique). */}
            <Link to="/boutique/lingerie" className="group flex flex-col overflow-hidden rounded-2xl border border-slate-200 bg-brand-950">
              <div className="flex aspect-square items-center justify-center font-display text-lg font-bold text-gold-300">Lingerie</div>
              <p className="line-clamp-2 bg-white px-2 py-2 text-center text-xs font-semibold text-ink">{l("Lingerie", "Lingerie")}</p>
            </Link>
            {mains.map((c) => (
              <Link key={c.code} to={`/boutique/recherche?category=${c.code}`} className="group overflow-hidden rounded-2xl border border-slate-200 bg-white">
                <div className="aspect-square overflow-hidden bg-slate-100">
                  {c.photo && <img src={photo(c.photo, 300, 300)} alt="" loading="lazy" className="h-full w-full object-cover transition group-hover:scale-105" />}
                </div>
                <p className="line-clamp-2 px-2 py-2 text-center text-xs font-semibold text-ink">{catName(c, lang)}</p>
              </Link>
            ))}
          </div>
        </section>
      )}

      <div className="-mx-3"><LingerieBanner pick={l} /></div>

      {home && (
        <>
          <ProductRow title={l("Promotions", "Deals")} products={home.promotions ?? []} />
          <ProductRow title={l("Récemment consultés", "Recently viewed")} products={home.recent} />
          <ProductRow title={l("Pour vous", "For you")} products={home.suggested} />
          <ProductRow title={l("Nouveautés", "New arrivals")} products={home.newest} to="/boutique/recherche?sort=new" />
          <ProductRow title={l("Meilleures ventes", "Best sellers")} products={home.bestSellers} />
          <ProductRow title={l("Produits populaires", "Popular products")} products={home.popular} to="/boutique/recherche?sort=popular" />
        </>
      )}

      <Link to="/store" className="card flex items-center justify-between gap-4 p-5 transition hover:shadow-md">
        <span>
          <span className="block font-display text-lg font-bold text-ink">{l("Devenir fournisseur NOHIVO", "Become a NOHIVO supplier")}</span>
          <span className="block text-sm text-slate-600">{l("Fournissez nos produits en moins de 2 heures, payé à la livraison", "Supply our products within 2 hours, paid at delivery")}</span>
        </span>
        <ArrowRight className="h-5 w-5 shrink-0 text-gold-600" aria-hidden="true" />
      </Link>
    </div>
  );
}
