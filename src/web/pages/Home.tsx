import { Link } from "react-router";
import {
  ArrowRight, BadgeCheck, Building2, CalendarCheck, ChartColumn, ClipboardList, House, MessagesSquare, ShieldCheck, Star, Users, Wrench,
} from "lucide-react";
import { SearchBar } from "../components/SearchBar";
import { CategoryIcon } from "../components/Icon";
import { useI18n } from "../lib/i18n";
import { useCatalog } from "../lib/ref";
import { useAuth } from "../lib/auth";
import type { Category } from "../lib/types";

/** Deep, quiet tones for the popular-services tiles. */
const tones = [
  "from-brand-700 to-brand-900",
  "from-[#1d4b5a] to-[#0f2b35]",
  "from-[#6b3a2e] to-[#3b1f18]",
  "from-[#2f3b63] to-[#1a2140]",
  "from-[#7a5b28] to-[#45321a]",
  "from-[#3f5a3a] to-[#22331f]",
  "from-[#5a2f4a] to-[#321a29]",
  "from-[#264a43] to-[#132824]",
];

function searchLink(c: Category) {
  return `/recherche?category=${c.slug}&label=${encodeURIComponent(c.name)}`;
}

export function HomePage() {
  const { t, lang } = useI18n();
  const { user } = useAuth();
  const categories = useCatalog() ?? [];
  const l = (fr: string, en: string) => (lang === "en" ? en : fr);

  const popular = categories
    .filter((c) => c.trades.length)
    .slice(0, 8)
    .map((c) => ({ cat: c, trade: c.trades[0] }));
  const chips = popular.slice(0, 3);

  const steps = [
    { icon: ClipboardList, title: t("home.how1.t"), text: t("home.how1.d") },
    { icon: BadgeCheck, title: t("home.how2.t"), text: t("home.how2.d") },
    { icon: CalendarCheck, title: t("home.how3.t"), text: t("home.how3.d") },
  ];

  const benefits = [
    {
      icon: ShieldCheck,
      title: l("Des profils vérifiés", "Verified profiles"),
      text: l(
        "Le badge « Vérifié » n'apparaît qu'après le contrôle des pièces d'identité et des documents professionnels par notre équipe.",
        "The Verified badge only appears once our team has checked identity and professional documents.",
      ),
    },
    {
      icon: Star,
      title: l("Des avis authentiques", "Genuine reviews"),
      text: l(
        "Seuls les clients dont l'intervention a été confirmée peuvent laisser un avis.",
        "Only clients whose job was confirmed can leave a review.",
      ),
    },
    {
      icon: House,
      title: l("À domicile ou en atelier", "At home or in the workshop"),
      text: l(
        "Faites venir le professionnel chez vous ou rendez-vous dans son établissement, selon ce qui vous arrange.",
        "Have the professional come to you, or visit their premises, whichever suits you.",
      ),
    },
    {
      icon: MessagesSquare,
      title: l("Un suivi de bout en bout", "End-to-end follow-up"),
      text: l(
        "Devis, messagerie, rendez-vous et réclamations : tout est centralisé et suivi par notre équipe.",
        "Quotes, messaging, appointments and claims, all in one place and monitored by our team.",
      ),
    },
  ];

  return (
    <>
      {/* Hero */}
      <section className="relative overflow-hidden bg-brand-900">
        <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_top_right,rgba(207,170,92,0.18),transparent_55%),radial-gradient(ellipse_at_bottom_left,rgba(42,108,83,0.55),transparent_60%)]" aria-hidden="true" />
        <svg className="absolute inset-0 h-full w-full opacity-[0.07]" aria-hidden="true">
          <defs>
            <pattern id="hero-grid" width="56" height="56" patternUnits="userSpaceOnUse">
              <path d="M56 0H0v56" fill="none" stroke="#ddc07e" strokeWidth="0.6" />
            </pattern>
          </defs>
          <rect width="100%" height="100%" fill="url(#hero-grid)" />
        </svg>
        <div className="relative mx-auto grid max-w-7xl items-center gap-12 px-4 pb-20 pt-14 sm:pt-20 lg:grid-cols-[1.25fr_1fr] lg:pb-28">
          <div>
            <p className="inline-flex items-center gap-2 rounded-full border border-gold-300/30 bg-white/5 px-3 py-1 text-xs font-medium text-gold-200">
              <span className="h-1.5 w-1.5 rounded-full bg-gold-400" aria-hidden="true" />
              {t("slogan")}
            </p>
            <h1 className="mt-6 font-display text-4xl font-medium leading-[1.08] text-white sm:text-5xl lg:text-6xl">
              {lang === "en" ? (
                <>Trusted professionals, <em className="font-normal text-gold-300">wherever you are.</em></>
              ) : (
                <>Des professionnels de confiance, <em className="font-normal text-gold-300">où que vous soyez.</em></>
              )}
            </h1>
            <p className="mt-5 max-w-xl text-base leading-relaxed text-brand-100/90 sm:text-lg">{t("home.subtitle")}</p>
            <div className="mt-9 max-w-3xl">
              <SearchBar />
            </div>
            {chips.length > 0 && (
              <div className="mt-5 flex flex-wrap items-center gap-2 text-sm">
                <span className="mr-1 text-brand-200">{l("Populaire :", "Popular:")}</span>
                {chips.map(({ cat, trade }) => (
                  <Link
                    key={trade.id}
                    to={`/recherche?trade=${trade.slug}&label=${encodeURIComponent(trade.name)}`}
                    className="rounded-full border border-white/25 px-3.5 py-1 text-white/90 transition hover:border-gold-300 hover:bg-white/10 hover:text-white"
                    title={cat.name}
                  >
                    {trade.name}
                  </Link>
                ))}
              </div>
            )}
          </div>
          <HeroArt />
        </div>
      </section>

      {/* Trust bar */}
      <section className="border-b border-slate-200 bg-white">
        <div className="mx-auto grid max-w-7xl grid-cols-2 gap-6 px-4 py-6 text-sm text-slate-600 md:grid-cols-4">
          {[
            { icon: BadgeCheck, text: l("Documents vérifiés par notre équipe", "Documents checked by our team") },
            { icon: Star, text: l("Avis de clients réels uniquement", "Reviews from real clients only") },
            { icon: Wrench, text: l("Plus de 100 métiers", "Over 100 trades") },
            { icon: ShieldCheck, text: l("Inscription gratuite pour les clients", "Free for clients") },
          ].map((b) => (
            <div key={b.text} className="flex items-center gap-3">
              <b.icon className="h-5 w-5 shrink-0 text-gold-500" aria-hidden="true" />
              <span>{b.text}</span>
            </div>
          ))}
        </div>
      </section>

      {/* Categories */}
      <section className="mx-auto max-w-7xl px-4 py-20">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="eyebrow">{l("Explorer", "Explore")}</p>
            <h2 className="mt-2 font-display text-3xl font-medium sm:text-4xl">{t("home.categories")}</h2>
          </div>
          <Link to="/recherche" className="inline-flex items-center gap-1.5 text-sm font-semibold text-brand-700 hover:text-brand-900">
            {l("Voir tous les professionnels", "See all professionals")}
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </Link>
        </div>
        <div className="mt-10 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
          {categories.map((cat) => (
            <Link
              key={cat.id}
              to={searchLink(cat)}
              className="group flex flex-col gap-4 rounded-2xl border border-slate-200 bg-white p-5 transition duration-300 hover:-translate-y-1 hover:border-gold-300 hover:shadow-[0_18px_40px_-20px_rgba(15,54,42,0.35)]"
            >
              <span className="flex h-12 w-12 items-center justify-center rounded-xl bg-ivory text-brand-700 ring-1 ring-gold-200 transition group-hover:bg-brand-800 group-hover:text-gold-300">
                <CategoryIcon name={cat.icon} />
              </span>
              <span className="text-[15px] font-semibold leading-snug text-ink">{cat.name}</span>
              <span className="mt-auto text-xs text-slate-500">{cat.trades.length} {cat.trades.length > 1 ? "services" : "service"}</span>
            </Link>
          ))}
        </div>
      </section>

      {/* Popular services */}
      {popular.length > 0 && (
        <section className="bg-ivory">
          <div className="mx-auto max-w-7xl px-4 py-20">
            <p className="eyebrow">{l("Les plus demandés", "Most requested")}</p>
            <h2 className="mt-2 font-display text-3xl font-medium sm:text-4xl">{l("Services populaires", "Popular services")}</h2>
            <div className="mt-10 grid grid-cols-2 gap-4 md:grid-cols-4">
              {popular.map(({ cat, trade }, i) => (
                <Link
                  key={trade.id}
                  to={`/recherche?trade=${trade.slug}&label=${encodeURIComponent(trade.name)}`}
                  className={`group relative flex h-48 flex-col justify-between overflow-hidden rounded-2xl bg-gradient-to-br p-5 text-white transition duration-300 hover:-translate-y-1 hover:shadow-xl ${tones[i % tones.length]}`}
                >
                  <svg className="absolute -bottom-10 -right-10 h-44 w-44 opacity-20 transition duration-500 group-hover:rotate-12 group-hover:opacity-30" viewBox="0 0 100 100" aria-hidden="true">
                    <circle cx="50" cy="50" r="46" fill="none" stroke="#ddc07e" strokeWidth="1" />
                    <circle cx="50" cy="50" r="30" fill="none" stroke="#ddc07e" strokeWidth="1" />
                    <path d="M4 50h92M50 4v92" stroke="#ddc07e" strokeWidth="0.6" />
                  </svg>
                  <span className="relative text-xs font-medium uppercase tracking-wider text-gold-200/90">{cat.name}</span>
                  <span className="relative">
                    <span className="block font-display text-xl font-medium leading-snug">{trade.name}</span>
                    <span className="mt-3 inline-flex h-9 w-9 items-center justify-center rounded-full bg-white/10 ring-1 ring-white/25 transition group-hover:bg-gold-400 group-hover:text-brand-950">
                      <CategoryIcon name={cat.icon} className="h-4 w-4" />
                    </span>
                  </span>
                </Link>
              ))}
            </div>
          </div>
        </section>
      )}

      {/* Why NOHIVO */}
      <section className="mx-auto max-w-7xl px-4 py-20">
        <div className="grid items-center gap-14 lg:grid-cols-2">
          <div>
            <p className="eyebrow">{l("Pourquoi NOHIVO", "Why NOHIVO")}</p>
            <h2 className="mt-2 font-display text-3xl font-medium leading-tight sm:text-4xl">
              {l("La confiance, au cœur de chaque intervention", "Trust at the heart of every job")}
            </h2>
            <div className="mt-10 grid gap-8 sm:grid-cols-2">
              {benefits.map((b) => (
                <div key={b.title}>
                  <b.icon className="h-6 w-6 text-gold-500" aria-hidden="true" />
                  <h3 className="mt-3 font-semibold">{b.title}</h3>
                  <p className="mt-1.5 text-sm leading-relaxed text-slate-600">{b.text}</p>
                </div>
              ))}
            </div>
          </div>
          <div className="relative overflow-hidden rounded-3xl bg-brand-800 p-8 text-white sm:p-10">
            <div className="absolute inset-0 bg-[radial-gradient(circle_at_80%_0%,rgba(207,170,92,0.25),transparent_50%)]" aria-hidden="true" />
            <div className="relative">
              <h3 className="font-display text-2xl font-medium text-white">{t("home.how")}</h3>
              <ol className="mt-8 space-y-7">
                {steps.map((s, i) => (
                  <li key={i} className="flex gap-4">
                    <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-gold-300/50 font-display text-lg text-gold-300">{i + 1}</span>
                    <div>
                      <p className="flex items-center gap-2 font-semibold text-white">
                        <s.icon className="h-4 w-4 text-gold-300" aria-hidden="true" />
                        {s.title}
                      </p>
                      <p className="mt-1 text-sm leading-relaxed text-brand-100/85">{s.text}</p>
                    </div>
                  </li>
                ))}
              </ol>
              <Link to="/recherche" className="btn-gold mt-9 px-6 py-3">
                {l("Trouver un professionnel", "Find a professional")}
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Link>
            </div>
          </div>
        </div>
      </section>

      {/* Companies */}
      <section className="mx-auto max-w-7xl px-4 pb-20">
        <div className="relative overflow-hidden rounded-3xl bg-[#0b1f19] text-white">
          <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_left,rgba(42,108,83,0.5),transparent_60%)]" aria-hidden="true" />
          <div className="relative grid gap-10 p-8 sm:p-12 lg:grid-cols-[1.1fr_1fr] lg:items-center">
            <div>
              <p className="font-display text-lg italic text-gold-300">nohivo <span className="not-italic font-semibold tracking-wide">Entreprise</span></p>
              <h2 className="mt-3 font-display text-3xl font-medium leading-tight text-white sm:text-4xl">
                {l("Pilotez toute votre équipe depuis un seul espace", "Run your whole team from a single space")}
              </h2>
              <p className="mt-4 max-w-lg text-brand-100/85">
                {l(
                  "Pour les entreprises de services, ateliers et agences : présentez vos services et recevez les demandes de vos clients.",
                  "For service companies, workshops and agencies: showcase your services and receive client requests.",
                )}
              </p>
              <Link to={user ? "/entreprise" : "/inscription?type=pro"} className="btn mt-8 bg-white px-6 py-3 text-brand-900 hover:bg-gold-100">
                {l("Découvrir l'espace entreprise", "Explore the company space")}
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Link>
            </div>
            <ul className="grid gap-4 sm:grid-cols-2">
              {[
                { icon: Building2, t: l("Plusieurs agences et ateliers", "Multiple branches and workshops") },
                { icon: Users, t: l("Employés et techniciens", "Staff and technicians") },
                { icon: CalendarCheck, t: l("Affectation des interventions", "Job assignment") },
                { icon: ChartColumn, t: l("Statistiques d'activité", "Activity statistics") },
              ].map((f) => (
                <li key={f.t} className="rounded-2xl border border-white/10 bg-white/[0.04] p-5 backdrop-blur">
                  <f.icon className="h-5 w-5 text-gold-300" aria-hidden="true" />
                  <p className="mt-3 text-sm font-medium text-white">{f.t}</p>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </section>

      {/* Pro CTA */}
      <section className="border-t border-slate-200 bg-ivory">
        <div className="mx-auto flex max-w-7xl flex-col items-start justify-between gap-8 px-4 py-16 md:flex-row md:items-center">
          <div>
            <h2 className="font-display text-3xl font-medium">{t("home.proCta.t")}</h2>
            <p className="mt-3 max-w-xl text-slate-600">{t("home.proCta.d")}</p>
          </div>
          <Link to={user ? "/pro" : "/inscription?type=pro"} className="btn-primary px-7 py-3.5 text-base">
            {t("nav.becomePro")}
            <ArrowRight className="h-5 w-5" aria-hidden="true" />
          </Link>
        </div>
      </section>
    </>
  );
}

/** Decorative hero visual: a globe with gold orbits and location pins. */
function HeroArt() {
  return (
    <div className="relative mx-auto hidden aspect-square w-full max-w-md lg:block" aria-hidden="true">
      <svg viewBox="0 0 400 400" className="h-full w-full">
        <defs>
          <radialGradient id="globe" cx="35%" cy="30%" r="75%">
            <stop offset="0" stopColor="#2a6c53" />
            <stop offset="1" stopColor="#0a281f" />
          </radialGradient>
          <linearGradient id="goldline" x1="0" x2="1">
            <stop offset="0" stopColor="#ddc07e" stopOpacity="0" />
            <stop offset="0.5" stopColor="#ddc07e" />
            <stop offset="1" stopColor="#ddc07e" stopOpacity="0" />
          </linearGradient>
        </defs>
        <circle cx="200" cy="200" r="130" fill="url(#globe)" />
        <g fill="none" stroke="#89b7a0" strokeOpacity="0.35" strokeWidth="1">
          <ellipse cx="200" cy="200" rx="130" ry="45" />
          <ellipse cx="200" cy="200" rx="130" ry="95" />
          <ellipse cx="200" cy="200" rx="45" ry="130" />
          <ellipse cx="200" cy="200" rx="95" ry="130" />
          <path d="M70 200h260M200 70v260" />
        </g>
        <ellipse cx="200" cy="200" rx="185" ry="62" fill="none" stroke="url(#goldline)" strokeWidth="2" transform="rotate(-18 200 200)" />
        <ellipse cx="200" cy="200" rx="170" ry="120" fill="none" stroke="#ddc07e" strokeOpacity="0.25" strokeWidth="1" strokeDasharray="2 6" transform="rotate(24 200 200)" />
        {[
          [150, 150],
          [255, 175],
          [205, 250],
          [120, 230],
        ].map(([x, y], i) => (
          <g key={i} transform={`translate(${x} ${y})`}>
            <circle r="16" fill="#ddc07e" opacity="0.15" />
            <path d="M0-14c-6 0-10 4-10 10 0 7 10 16 10 16s10-9 10-16c0-6-4-10-10-10z" fill="#cfaa5c" />
            <circle cy="-4" r="3.5" fill="#0a281f" />
          </g>
        ))}
      </svg>
      <FloatTile className="left-0 top-10" icon="bolt" />
      <FloatTile className="right-2 top-24" icon="droplet" />
      <FloatTile className="bottom-14 left-6" icon="car" />
      <FloatTile className="bottom-6 right-12" icon="scissors" />
    </div>
  );
}

function FloatTile({ className, icon }: { className: string; icon: string }) {
  return (
    <span className={`absolute flex h-14 w-14 items-center justify-center rounded-2xl border border-white/15 bg-white/10 text-gold-200 shadow-2xl backdrop-blur-md ${className}`}>
      <CategoryIcon name={icon} className="h-6 w-6" />
    </span>
  );
}
