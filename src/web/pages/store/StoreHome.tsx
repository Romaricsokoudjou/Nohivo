import { Link } from "react-router";
import { ArrowRight, BadgeCheck, ShieldCheck, Store } from "lucide-react";
import { useI18n } from "../../lib/i18n";
import { photo } from "../../lib/photos";

/**
 * NOHIVO STORE home. The catalogue (categories, search, products) arrives with the first approved shops;
 * until then the page presents STORE and leads sellers to their space.
 */
export function StoreHomePage() {
  const { lang } = useI18n();
  const l = (fr: string, en: string) => (lang === "en" ? en : fr);
  return (
    <div className="space-y-6">
      <section className="relative overflow-hidden rounded-3xl bg-[#070a09] text-white">
        <img src={photo("photo-1583573636246-18cb2246697f", 1400, 700)} alt="" className="absolute inset-0 h-full w-full object-cover opacity-45" />
        <div className="absolute inset-0 bg-gradient-to-t from-[#070a09] via-[#070a09]/60 to-transparent" />
        <div className="relative px-6 pb-8 pt-28 sm:px-10 sm:pt-40">
          <p className="font-display text-sm font-extrabold tracking-[0.3em] text-gold-300">NOHIVO STORE</p>
          <h1 className="mt-2 max-w-xl font-display text-3xl font-bold sm:text-5xl">{l("La technologie en toute confiance", "Technology you can trust")}</h1>
          <div className="mt-4 flex flex-wrap gap-2 text-xs font-semibold">
            <span className="inline-flex items-center gap-1 rounded-full bg-white/10 px-3 py-1.5"><BadgeCheck className="h-4 w-4 text-gold-300" aria-hidden="true" />{l("Neuf uniquement", "New only")}</span>
            <span className="inline-flex items-center gap-1 rounded-full bg-white/10 px-3 py-1.5"><ShieldCheck className="h-4 w-4 text-gold-300" aria-hidden="true" />{l("Garantie 12 mois minimum", "12-month warranty minimum")}</span>
            <span className="inline-flex items-center gap-1 rounded-full bg-white/10 px-3 py-1.5"><Store className="h-4 w-4 text-gold-300" aria-hidden="true" />{l("Boutiques agréées", "Approved shops")}</span>
          </div>
        </div>
      </section>
      <Link to="/store/vendeur" className="card flex items-center justify-between gap-4 p-5 transition hover:shadow-md">
        <span>
          <span className="block font-display text-lg font-bold text-ink">{l("Vendre sur NOHIVO STORE", "Sell on NOHIVO STORE")}</span>
          <span className="block text-sm text-slate-600">{l("Sans abonnement, commission sur chaque vente", "No subscription, a commission on each sale")}</span>
        </span>
        <ArrowRight className="h-5 w-5 shrink-0 text-gold-600" aria-hidden="true" />
      </Link>
    </div>
  );
}
