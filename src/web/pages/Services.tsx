import { Link } from "react-router";
import type { ComponentType, SVGProps } from "react";
import { Building2, Car, ChevronRight, HandHeart, KeyRound, Languages, Search, ShoppingBag, UtensilsCrossed, Zap } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { useI18n } from "../lib/i18n";
import { magazinePhotos, photo } from "../lib/photos";
import { WorkerIcon } from "../components/WorkerIcon";
import { pick } from "../lib/lang";

type Icon = LucideIcon | ComponentType<SVGProps<SVGSVGElement> & { strokeWidth?: number }>;

/** Every NOHIVO service on one page, the most used first. Opened by "Commencer" on the home page. */
export function ServicesPage() {
  const { lang } = useI18n();
  const l = (fr: string, en: string, vars?: readonly (string | number)[]) => pick(lang, fr, en, vars);

  // Most popular first: rides, deliveries, workers and home services, each with a photo.
  const popular: { to: string; name: string; sub: string; icon: Icon; img: string }[] = [
    { to: "/go", name: "RIDE", sub: l("Une course, prix affiché", "A ride, price shown"), icon: Car, img: magazinePhotos.go },
    { to: "/flash", name: "DELIVERY", sub: l("Colis, repas, courses", "Parcels, meals, shopping"), icon: Zap, img: magazinePhotos.flash },
    { to: "/recherche", name: "WORKERS", sub: l("Le bon pro, vérifié", "The right pro, checked"), icon: WorkerIcon, img: magazinePhotos.pros },
    { to: "/care", name: "HOME SERVICES", sub: l("Ménage, garde, aide", "Cleaning, care, help"), icon: HandHeart, img: magazinePhotos.care },
  ];

  const more: { to: string; name: string; icon: Icon }[] = [
    { to: "/restaurants", name: "RESTAURANTS", icon: UtensilsCrossed },
    { to: "/location", name: "CAR RENTAL", icon: KeyRound },
    { to: "/immobilier", name: "REAL ESTATE", icon: Building2 },
    { to: "/boutique", name: l("Boutique", "Shop"), icon: ShoppingBag },
    { to: "/langues", name: l("Cours de langue", "Language lessons"), icon: Languages },
    { to: "/chercher", name: "SEARCH", icon: Search },
  ];

  return (
    <div className="bg-ivory px-4 pb-8 pt-5">
      <h1 className="font-display text-[28px] font-extrabold leading-tight text-ink">{l("Nos services", "Our services")}</h1>

      <h2 className="mt-5 text-[13px] font-bold uppercase tracking-wide text-slate-500">{l("Les plus populaires", "Most popular")}</h2>
      <div className="mt-2.5 grid grid-cols-2 gap-3">
        {popular.map((s) => (
          <Link key={s.to} to={s.to} className="group relative block h-[190px] overflow-hidden rounded-[22px] bg-brand-900 text-white shadow-[0_16px_32px_-20px_rgba(6,26,20,0.6)]">
            <img src={photo(s.img, 480, 600)} alt="" loading="lazy" className="absolute inset-0 h-full w-full object-cover transition duration-300 group-active:scale-105" />
            <span className="absolute inset-0 bg-gradient-to-b from-brand-950/10 via-brand-950/30 to-brand-950/90" aria-hidden="true" />
            <span className="absolute left-3 top-3 flex h-9 w-9 items-center justify-center rounded-full bg-gradient-to-b from-gold-300 to-gold-500 text-brand-900">
              <s.icon className="h-5 w-5" strokeWidth={2.1} aria-hidden="true" />
            </span>
            <span className="absolute inset-x-3 bottom-3">
              <span className="block text-[15px] font-extrabold tracking-wide">{s.name}</span>
              <span className="mt-0.5 block text-[13px] leading-snug text-brand-50/90">{s.sub}</span>
            </span>
          </Link>
        ))}
      </div>

      <h2 className="mt-7 text-[13px] font-bold uppercase tracking-wide text-slate-500">{l("Tous les services", "All services")}</h2>
      <ul className="mt-2.5 divide-y divide-slate-200/80 overflow-hidden rounded-[22px] border border-slate-200/80 bg-white">
        {more.map((s) => (
          <li key={s.to}>
            <Link to={s.to} className="flex items-center gap-3 px-4 py-3.5 active:bg-slate-50">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-gold-100 text-brand-800">
                <s.icon className="h-5 w-5" strokeWidth={2.1} aria-hidden="true" />
              </span>
              <span className="flex-1 text-[15px] font-bold text-ink">{s.name}</span>
              <ChevronRight className="h-5 w-5 text-slate-400" aria-hidden="true" />
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
