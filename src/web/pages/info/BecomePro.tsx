import { Link } from "react-router";
import { ArrowRight, BadgeCheck, Bell, Building2, CalendarCheck, MessagesSquare, Star, Wallet } from "lucide-react";
import { useI18n } from "../../lib/i18n";
import { useAuth } from "../../lib/auth";
import { PRO_SIGNUP_PATH, androidApkUrl, WEBSITE_URL } from "../../lib/platform";
import { isClientApp } from "../../lib/space";

/** Presents NOHIVO to professionals. Sign-up itself happens on the website. */
export function BecomeProPage() {
  const { lang } = useI18n();
  const { user } = useAuth();
  const l = (fr: string, en: string) => (lang === "en" ? en : fr);
  const isPro = !!user?.roles.includes("pro");

  const benefits = [
    { icon: Bell, t: l("Demandes de clients près de chez vous", "Client requests near you"), d: l("Recevez les demandes d'intervention dans vos métiers et vos zones de déplacement.", "Receive job requests for your trades and travel areas.") },
    { icon: MessagesSquare, t: l("Messagerie et devis", "Messaging and quotes"), d: l("Échangez avec le client, recevez ses photos et envoyez votre devis.", "Talk with the client, get their photos and send your quote.") },
    { icon: CalendarCheck, t: l("Rendez-vous organisés", "Organised appointments"), d: l("Vos horaires, vos disponibilités et vos interventions au même endroit.", "Your hours, availability and jobs in one place.") },
    { icon: BadgeCheck, t: l("Badge de vérification", "Verification badge"), d: l("Attribué seulement après le contrôle de votre dossier par notre équipe.", "Granted only after our team has checked your file.") },
    { icon: Star, t: l("Avis de vrais clients", "Reviews from real clients"), d: l("Seuls les clients dont l'intervention est confirmée peuvent vous noter.", "Only clients with a confirmed job can review you.") },
    { icon: Wallet, t: l("Revenus et commissions", "Earnings and fees"), d: l("Suivez vos revenus et les frais de mise en relation, intervention par intervention.", "Track your earnings and connection fees, job by job.") },
    { icon: Building2, t: l("Espace entreprise", "Company space"), d: l("Agences, ateliers et techniciens : affectez chaque intervention à votre équipe.", "Branches, workshops and technicians: assign each job to your team.") },
  ];

  const steps = [
    l("Répondez aux questions, une à la fois : activité, métiers, lieu, horaires.", "Answer the questions one at a time: business, trades, area, hours."),
    l("Ajoutez votre photo de profil et des photos de vos réalisations.", "Add your profile photo and photos of your work."),
    l("Envoyez vos documents. Sans eux, vous êtes inscrit mais pas vérifié.", "Send your documents. Without them you are registered but not verified."),
    l("Dossier validé par notre équipe : le badge vert apparaît sur votre profil.", "File approved by our team: the green badge appears on your profile."),
  ];

  // In the NOHIVO application (clients), no button leads into NOHIVO WORKERS:
  // a professional installs NOHIVO WORKERS on its own (his rule, 2026-12-16).
  const clientApp = isClientApp();
  const android = /Android/i.test(navigator.userAgent);
  const cta = clientApp ? (
    android ? (
      <a href={androidApkUrl("pro")} rel="noopener" className="btn-gold px-6 py-3 text-base">
        {l("Installer NOHIVO WORKERS", "Install NOHIVO WORKERS")}
        <ArrowRight className="h-5 w-5" aria-hidden="true" />
      </a>
    ) : (
      <p className="max-w-xl rounded-xl border border-gold-300/60 bg-gold-50 p-4 text-ink">
        {l(`Les professionnels utilisent l'application NOHIVO WORKERS. Sur iPhone, ouvrez ${WEBSITE_URL.replace("https://", "")}/pro dans Safari, touchez Partager puis « Sur l'écran d'accueil ».`,
          `Professionals use the NOHIVO WORKERS application. On iPhone, open ${WEBSITE_URL.replace("https://", "")}/pro in Safari, tap Share, then "Add to Home Screen".`)}
      </p>
    )
  ) : isPro ? (
    <Link to="/pro" className="btn-gold px-6 py-3 text-base">
      {l("Ouvrir mon espace pro", "Open my pro space")}
      <ArrowRight className="h-5 w-5" aria-hidden="true" />
    </Link>
  ) : (
    // Everywhere but the clients' app, the guided sign-up opens right here.
    <Link to={PRO_SIGNUP_PATH} className="btn-gold px-6 py-3 text-base">
      {l("Devenir professionnel", "Become a professional")}
      <ArrowRight className="h-5 w-5" aria-hidden="true" />
    </Link>
  );

  return (
    <>
      <section className="bg-brand-950 text-white">
        <div className="mx-auto max-w-5xl px-4 py-16 sm:py-20">
          <p className="text-sm font-semibold uppercase tracking-widest text-gold-300">{l("Professionnels et entreprises", "Professionals and companies")}</p>
          <h1 className="mt-3 font-display text-4xl leading-tight text-white sm:text-5xl">
            {l("Votre savoir-faire mérite plus de clients.", "Your skills deserve more clients.")}
          </h1>
          <p className="mt-5 max-w-2xl text-lg text-brand-100/85">
            {l(
              "Artisans, techniciens, indépendants et entreprises de services : NOHIVO vous met en relation avec des clients qui cherchent exactement ce que vous faites.",
              "Craftspeople, technicians, freelancers and service companies: NOHIVO connects you with clients looking for exactly what you do.",
            )}
          </p>
          <div className="mt-8">{cta}</div>
        </div>
      </section>

      <section className="mx-auto max-w-5xl px-4 py-14">
        <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {benefits.map((b) => (
            <li key={b.t} className="card p-5">
              <b.icon className="h-6 w-6 text-gold-500" aria-hidden="true" />
              <p className="mt-3 font-semibold text-ink">{b.t}</p>
              <p className="mt-1 text-sm text-slate-600">{b.d}</p>
            </li>
          ))}
        </ul>

        <h2 className="mt-16 font-display text-3xl">{l("Comment ça marche", "How it works")}</h2>
        <ol className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {steps.map((s, i) => (
            <li key={s} className="rounded-2xl border border-slate-200 bg-ivory p-5">
              <span className="font-display text-3xl text-gold-500">{String(i + 1).padStart(2, "0")}</span>
              <p className="mt-2 text-sm font-medium text-ink">{s}</p>
            </li>
          ))}
        </ol>
        <div className="mt-10">{cta}</div>

        <h2 className="mt-16 font-display text-3xl">{l("Autres façons de travailler avec NOHIVO", "Other ways to work with NOHIVO")}</h2>
        <ul className="mt-6 grid gap-4 sm:grid-cols-2">
          {[
            { to: "/entreprise", t: l("Espace entreprise", "Company space"), d: l("Agences, ateliers et équipe de techniciens.", "Branches, workshops and technician teams.") },
            { to: "/pro/langues", t: l("Professeur de langue", "Language teacher"), d: l("Cours à l'heure, en ligne ou en personne.", "Hourly lessons, online or in person.") },
          ].map((x) => (
            <li key={x.to}>
              {clientApp ? (
                // In the NOHIVO application these spaces open in NOHIVO WORKERS only.
                <div className="card block h-full p-5">
                  <p className="font-semibold text-ink">{x.t}</p>
                  <p className="mt-1 text-sm text-slate-600">{x.d}</p>
                </div>
              ) : (
                <Link to={x.to} className="card block h-full p-5 hover:border-gold-400">
                  <p className="font-semibold text-ink">{x.t}</p>
                  <p className="mt-1 text-sm text-slate-600">{x.d}</p>
                </Link>
              )}
            </li>
          ))}
        </ul>
      </section>
    </>
  );
}
