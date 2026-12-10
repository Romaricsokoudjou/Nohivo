import { useEffect, useState } from "react";
import { Link } from "react-router";
import {
  ArrowRight, BadgeCheck, Building2, CalendarCheck, ChartColumn, ClipboardList, FileCheck, GraduationCap, House, Languages, Monitor, IdCard, MessagesSquare, ShieldCheck, Star, Users, Wrench,
} from "lucide-react";
import { SearchBar } from "../components/SearchBar";
import { ProCard } from "../components/ProCard";
import { api, qs } from "../lib/api";
import { MobilityPromo } from "../components/MobilityPromo";
import { CategoryIcon } from "../components/Icon";
import { useI18n } from "../lib/i18n";
import { useCatalog } from "../lib/ref";
import { useAuth } from "../lib/auth";
import { PRO_SIGNUP_PATH } from "../lib/platform";
import type { Category, ProCard as Pro } from "../lib/types";
import { categoryPhoto, photo, photoIds } from "../lib/photos";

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

  type Tile = { key: string; to: string; name: string; group: string; img: string };
  const tradeTiles: Tile[] = categories
    .filter((c) => c.trades.length && c.slug !== "formation-langues")
    .map((c) => ({
      key: c.trades[0].id, group: c.name, name: c.trades[0].name, img: categoryPhoto(c.slug, 600, 640),
      to: `/recherche?trade=${c.trades[0].slug}&label=${encodeURIComponent(c.trades[0].name)}`,
    }));
  // Language lessons are among the most requested services.
  const lessonTile: Tile = { key: "langues", to: "/langues", name: l("Cours de langue", "Language lessons"), group: l("Formation et langues", "Training and languages"), img: categoryPhoto("formation-langues", 600, 640) };
  const popular = tradeTiles.length ? [tradeTiles[0], lessonTile, ...tradeTiles.slice(1)].slice(0, 8) : [];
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
      <section className="relative overflow-hidden bg-brand-950">
        <img
          src={photo(photoIds.hero, 2000)}
          srcSet={`${photo(photoIds.hero, 900)} 900w, ${photo(photoIds.hero, 1400)} 1400w, ${photo(photoIds.hero, 2000)} 2000w`}
          sizes="100vw"
          alt=""
          className="absolute inset-0 h-full w-full object-cover object-[70%_30%]"
          fetchPriority="high"
        />
        <div className="absolute inset-0 bg-gradient-to-r from-brand-950/95 via-brand-900/80 to-brand-900/30" aria-hidden="true" />
        <div className="absolute inset-0 bg-gradient-to-t from-brand-950/70 via-transparent to-transparent" aria-hidden="true" />
        <div className="relative mx-auto max-w-7xl px-4 pb-24 pt-16 sm:pt-24 lg:pb-32">
          <div className="max-w-3xl">
            <p className="inline-flex items-center gap-2 rounded-full border border-gold-300/30 bg-white/10 backdrop-blur px-3 py-1 text-xs font-medium text-gold-200">
              <span className="h-1.5 w-1.5 rounded-full bg-gold-400" aria-hidden="true" />
              {t("slogan")}
            </p>
            <h1 className="mt-6 font-display font-bold text-4xl leading-[1.08] text-white sm:text-5xl lg:text-6xl">
              {lang === "en" ? (
                <>Trusted professionals, <span className="text-gold-300">wherever you are.</span></>
              ) : (
                <>Des professionnels de confiance, <span className="text-gold-300">où que vous soyez.</span></>
              )}
            </h1>
            <p className="mt-5 max-w-xl text-base leading-relaxed text-brand-100/90 sm:text-lg">{t("home.subtitle")}</p>
            <div className="mt-9 max-w-3xl">
              <SearchBar />
            </div>
            {chips.length > 0 && (
              <div className="mt-5 flex flex-wrap items-center gap-2 text-sm">
                <span className="mr-1 text-brand-200">{l("Populaire :", "Popular:")}</span>
                {chips.map((tile) => (
                  <Link
                    key={tile.key}
                    to={tile.to}
                    className="rounded-full border border-white/25 px-3.5 py-1 text-white/90 transition hover:border-gold-300 hover:bg-white/10 hover:text-white"
                    title={tile.group}
                  >
                    {tile.name}
                  </Link>
                ))}
              </div>
            )}
          </div>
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
            <h2 className="mt-2 font-display font-bold text-3xl sm:text-4xl">{t("home.categories")}</h2>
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
              className="group flex flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white transition [&>span:first-child]:rounded-t-2xl duration-300 hover:-translate-y-1 hover:border-gold-300 hover:shadow-[0_18px_40px_-20px_rgba(15,54,42,0.35)]"
            >
              <span className="relative block h-28 bg-brand-100">
                <span className="absolute inset-0 overflow-hidden">
                  <img src={categoryPhoto(cat.slug, 480, 240)} alt="" loading="lazy" className="h-full w-full object-cover transition duration-500 group-hover:scale-105" />
                  <span className="absolute inset-0 bg-gradient-to-t from-brand-950/40 to-transparent" aria-hidden="true" />
                </span>
                <span className="absolute -bottom-5 left-4 z-10 flex h-11 w-11 items-center justify-center rounded-xl bg-white text-brand-700 shadow-md ring-1 ring-gold-200 transition group-hover:bg-brand-800 group-hover:text-gold-300">
                  <CategoryIcon name={cat.icon} className="h-5 w-5" />
                </span>
              </span>
              <span className="flex flex-1 flex-col gap-1 px-4 pb-4 pt-8">
                <span className="text-[15px] font-semibold leading-snug text-ink">{cat.name}</span>
                <span className="mt-auto text-xs text-slate-500">{cat.trades.length} {cat.trades.length > 1 ? "services" : "service"}</span>
              </span>
            </Link>
          ))}
        </div>
      </section>

      <VerifiedPros />

      {/* NOHIVO FLASH and NOHIVO GO */}
      <MobilityPromo />

      {/* Popular services */}
      {popular.length > 0 && (
        <section className="bg-ivory">
          <div className="mx-auto max-w-7xl px-4 py-20">
            <p className="eyebrow">{l("Les plus demandés", "Most requested")}</p>
            <h2 className="mt-2 font-display font-bold text-3xl sm:text-4xl">{l("Services populaires", "Popular services")}</h2>
            <div className="mt-10 grid grid-cols-2 gap-4 md:grid-cols-4">
              {popular.map((tile, i) => (
                <Link
                  key={tile.key}
                  to={tile.to}
                  className={`group relative flex h-64 flex-col justify-between overflow-hidden rounded-2xl bg-gradient-to-br p-5 text-white transition duration-300 hover:-translate-y-1 hover:shadow-xl ${tones[i % tones.length]}`}
                >
                  <img src={tile.img} alt="" loading="lazy" className="absolute inset-0 h-full w-full object-cover transition duration-700 group-hover:scale-105" />
                  <span className="absolute inset-0 bg-gradient-to-b from-brand-950/70 via-brand-950/20 to-brand-950/85" aria-hidden="true" />
                  <span className="relative text-xs font-semibold uppercase tracking-wider text-gold-200">{tile.group}</span>
                  <span className="relative">
                    <span className="block text-xl font-bold leading-snug">{tile.name}</span>
                    <span className="mt-3 inline-flex h-9 w-9 items-center justify-center rounded-full bg-white/15 ring-1 ring-white/30 backdrop-blur transition group-hover:bg-gold-400 group-hover:text-brand-950">
                      <ArrowRight className="h-4 w-4" aria-hidden="true" />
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
            <h2 className="mt-2 font-display font-bold text-3xl leading-tight sm:text-4xl">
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
              <h3 className="font-display font-bold text-2xl text-white">{t("home.how")}</h3>
              <ol className="mt-8 space-y-7">
                {steps.map((s, i) => (
                  <li key={i} className="flex gap-4">
                    <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-gold-300/50 font-display font-bold text-lg text-gold-300">{i + 1}</span>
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

      {/* Verified professionals */}
      <section className="bg-ivory">
        <div className="mx-auto grid max-w-7xl items-center gap-12 px-4 py-20 lg:grid-cols-[1fr_1.1fr]">
          <div className="relative">
            <img
              src={photo("photo-1621905252507-b35492cc74b4", 900, 1000)}
              alt=""
              loading="lazy"
              className="aspect-[4/5] w-full rounded-3xl object-cover shadow-[0_30px_60px_-30px_rgba(10,40,31,0.5)]"
            />
            <div className="absolute -bottom-6 left-6 right-6 flex items-center gap-3 rounded-2xl bg-white p-4 shadow-xl ring-1 ring-gold-200 sm:left-auto sm:right-6 sm:w-72">
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-brand-800 text-gold-300">
                <BadgeCheck className="h-6 w-6" aria-hidden="true" />
              </span>
              <p className="text-sm font-semibold leading-snug text-ink">
                {l("Badge attribué uniquement après validation du dossier", "Badge granted only after the file is approved")}
              </p>
            </div>
          </div>
          <div>
            <p className="eyebrow">{l("Confiance et sécurité", "Trust and safety")}</p>
            <h2 className="mt-2 font-display text-3xl font-bold leading-tight sm:text-4xl">
              {l("Des professionnels rigoureusement vérifiés", "Rigorously vetted professionals")}
            </h2>
            <p className="mt-4 text-slate-600">
              {l(
                "Chez NOHIVO, la confiance et la sécurité de nos utilisateurs sont une priorité.",
                "At NOHIVO, the trust and safety of our users come first.",
              )}
            </p>
            <p className="mt-3 text-slate-600">
              {l(
                "Avant d'obtenir un badge de vérification, chaque professionnel fait l'objet d'un processus de contrôle adapté à son métier.",
                "Before earning a verification badge, every professional goes through a screening process suited to their trade.",
              )}
            </p>
            <p className="mt-6 text-sm font-semibold text-ink">{l("Notre processus peut notamment comprendre :", "Our process may include:")}</p>
            <ul className="mt-4 grid gap-3 sm:grid-cols-2">
              {[
                { icon: IdCard, fr: "La vérification de son identité et de ses coordonnées.", en: "Checking their identity and contact details." },
                { icon: GraduationCap, fr: "Le contrôle de ses qualifications et de son expérience professionnelle.", en: "Checking their qualifications and work experience." },
                { icon: Users, fr: "La vérification de ses références auprès d'anciens clients ou employeurs.", en: "Checking references with former clients or employers." },
                { icon: Wrench, fr: "L'évaluation de ses compétences techniques.", en: "Assessing their technical skills." },
                { icon: FileCheck, fr: "Le contrôle des documents administratifs et des justificatifs requis.", en: "Checking the required administrative documents and proofs." },
                { icon: ShieldCheck, fr: "La vérification des garanties et assurances professionnelles applicables.", en: "Checking applicable professional guarantees and insurance." },
              ].map((item) => (
                <li key={item.en} className="flex gap-3 rounded-xl border border-slate-200 bg-white p-4">
                  <item.icon className="mt-0.5 h-5 w-5 shrink-0 text-gold-500" aria-hidden="true" />
                  <span className="text-sm leading-relaxed text-slate-700">{l(item.fr, item.en)}</span>
                </li>
              ))}
            </ul>
            <p className="mt-6 text-sm text-slate-600">
              {l(
                "Seuls les professionnels ayant satisfait aux exigences du niveau de vérification correspondant peuvent obtenir le badge associé.",
                "Only professionals who have met the requirements of the matching verification level can earn the associated badge.",
              )}
            </p>
            <p className="mt-5 border-l-2 border-gold-400 pl-4 text-lg font-semibold text-brand-800">
              {l(
                "Parce que faire entrer un professionnel chez soi doit être une décision prise en toute confiance.",
                "Because letting a professional into your home should be a decision made with complete confidence.",
              )}
            </p>
          </div>
        </div>
      </section>

      {/* Language lessons */}
      <section className="mx-auto max-w-7xl px-4 pt-20">
        <div className="grid gap-10 rounded-3xl border border-gold-200 bg-gold-50 p-8 sm:p-12 lg:grid-cols-[1.2fr_1fr] lg:items-center">
          <div>
            <p className="inline-flex items-center gap-2 text-sm font-semibold text-gold-700"><Languages className="h-4 w-4" aria-hidden="true" />{l("Nouveau : cours de langue", "New: language lessons")}</p>
            <h2 className="mt-3 font-display font-bold text-3xl leading-tight text-ink sm:text-4xl">
              {l("Apprenez une langue avec un professeur natif ou certifié", "Learn a language with a native or certified teacher")}
            </h2>
            <p className="mt-4 max-w-lg text-slate-700">
              {l(
                "Anglais, français, chinois, arabe, espagnol, allemand, portugais et bien d'autres. Chaque professeur est vérifié, fixe son tarif à l'heure et enseigne en ligne ou en personne.",
                "English, French, Chinese, Arabic, Spanish, German, Portuguese and many more. Each teacher is checked, sets an hourly rate and teaches online or in person.",
              )}
            </p>
            <div className="mt-8 flex flex-wrap gap-3">
              <Link to="/langues" className="btn-primary px-6 py-3">{l("Trouver un professeur", "Find a teacher")}<ArrowRight className="h-4 w-4" aria-hidden="true" /></Link>
              <Link to={user ? "/pro/langues" : "/inscription?type=pro"} className="btn-outline px-6 py-3">{l("Enseigner une langue", "Teach a language")}</Link>
            </div>
          </div>
          <ul className="grid gap-4 sm:grid-cols-2">
            {[
              { icon: BadgeCheck, t: l("Natif ou niveau certifié affiché", "Native or certified level shown") },
              { icon: ClipboardList, t: l("Questionnaire et documents vérifiés", "Questionnaire and documents checked") },
              { icon: Monitor, t: l("En ligne depuis n'importe quel pays", "Online from any country") },
              { icon: GraduationCap, t: l("Facturé à l'heure, au tarif du professeur", "Billed by the hour, at the teacher's rate") },
            ].map((f) => (
              <li key={f.t} className="rounded-2xl border border-gold-200 bg-white p-5">
                <f.icon className="h-5 w-5 text-gold-600" aria-hidden="true" />
                <p className="mt-3 text-sm font-medium text-ink">{f.t}</p>
              </li>
            ))}
          </ul>
        </div>
      </section>

      {/* Companies */}
      <section className="mx-auto max-w-7xl px-4 pb-20 pt-20">
        <div className="relative overflow-hidden rounded-3xl bg-[#0b1f19] text-white">
          <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_left,rgba(42,108,83,0.5),transparent_60%)]" aria-hidden="true" />
          <div className="relative grid gap-10 p-8 sm:p-12 lg:grid-cols-[1.1fr_1fr] lg:items-center">
            <div>
              <p className="text-lg font-semibold text-gold-300">nohivo <span className="not-italic font-semibold tracking-wide">Entreprise</span></p>
              <h2 className="mt-3 font-display font-bold text-3xl leading-tight text-white sm:text-4xl">
                {l("Pilotez toute votre équipe depuis un seul espace", "Run your whole team from a single space")}
              </h2>
              <p className="mt-4 max-w-lg text-brand-100/85">
                {l(
                  "Pour les entreprises de services, ateliers et agences : présentez vos services et recevez les demandes de vos clients.",
                  "For service companies, workshops and agencies: showcase your services and receive client requests.",
                )}
              </p>
              <Link to={user ? "/entreprise" : "/devenir-pro"} className="keep-light btn mt-8 bg-white px-6 py-3 text-brand-900 hover:bg-gold-100">
                {l("Découvrir l'espace entreprise", "Explore the company space")}
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Link>
            </div>
            <div className="space-y-4">
            <img src={photo(photoIds.team, 900, 420)} alt="" loading="lazy" className="h-48 w-full rounded-2xl object-cover ring-1 ring-white/10" />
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
        </div>
      </section>

      {/* Pro CTA */}
      <section className="border-t border-slate-200 bg-ivory">
        <div className="mx-auto flex max-w-7xl flex-col items-start justify-between gap-8 px-4 py-16 md:flex-row md:items-center">
          <div>
            <h2 className="font-display font-bold text-3xl">{t("home.proCta.t")}</h2>
            <p className="mt-3 max-w-xl text-slate-600">{t("home.proCta.d")}</p>
          </div>
          <Link to={user?.roles.includes("pro") ? "/pro" : PRO_SIGNUP_PATH} className="btn-primary px-7 py-3.5 text-base">
            {t("nav.becomePro")}
            <ArrowRight className="h-5 w-5" aria-hidden="true" />
          </Link>
        </div>
      </section>
    </>
  );
}

/** Professionals whose complete file was approved by the team. Hidden while there are none. */
function VerifiedPros() {
  const { lang } = useI18n();
  const l = (fr: string, en: string) => (lang === "en" ? en : fr);
  const [pros, setPros] = useState<Pro[] | null>(null);
  useEffect(() => {
    api.get<{ results: Pro[] }>(`/pros/search${qs({ verified: "1", lang })}`).then((d) => setPros(d.results.slice(0, 4))).catch(() => setPros([]));
  }, [lang]);
  if (!pros?.length) return null;
  return (
    <section className="mx-auto max-w-7xl px-4 pb-20">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="eyebrow">{l("Confiance", "Trust")}</p>
          <h2 className="mt-2 flex items-center gap-3 font-display text-3xl font-bold sm:text-4xl">
            {l("Professionnels vérifiés", "Verified professionals")}
            <BadgeCheck className="h-8 w-8 text-emerald-600" aria-hidden="true" />
          </h2>
          <p className="mt-2 max-w-2xl text-slate-600">
            {l("Identité et documents contrôlés un par un par l'équipe NOHIVO.", "Identity and documents checked one by one by the NOHIVO team.")}
          </p>
        </div>
        <Link to="/recherche?verified=1" className="inline-flex items-center gap-1.5 text-sm font-semibold text-brand-700 hover:text-brand-900">
          {l("Voir tous les professionnels vérifiés", "See all verified professionals")}
          <ArrowRight className="h-4 w-4" aria-hidden="true" />
        </Link>
      </div>
      <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {pros.map((p) => <ProCard key={p.id} pro={p} />)}
      </div>
    </section>
  );
}
