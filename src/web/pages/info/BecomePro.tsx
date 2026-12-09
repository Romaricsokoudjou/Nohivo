import { Link } from "react-router";
import { ArrowRight, BadgeCheck, Bell, Building2, CalendarCheck, MessagesSquare, Star, Wallet } from "lucide-react";
import { useI18n } from "../../lib/i18n";
import { useAuth } from "../../lib/auth";
import { isMobileApp } from "../../lib/platform";
import { ProSignupOnWeb } from "../../components/ProSignupOnWeb";

/** Presents NOHIVO to professionals. Sign-up itself happens on the website. */
export function BecomeProPage() {
  const { lang } = useI18n();
  const { user } = useAuth();
  const l = (fr: string, en: string) => (lang === "en" ? en : fr);
  const inApp = isMobileApp();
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
    l("Créez votre compte professionnel sur le site web.", "Create your professional account on the website."),
    l("Complétez votre profil : métiers, zones, horaires et tarifs.", "Complete your profile: trades, areas, hours and prices."),
    l("Envoyez vos documents pour la vérification.", "Send your documents for verification."),
    l("Publiez votre profil et recevez vos premières demandes.", "Publish your profile and receive your first requests."),
  ];

  const cta = isPro ? (
    <Link to="/pro" className="btn-gold px-6 py-3 text-base">
      {l("Ouvrir mon espace pro", "Open my pro space")}
      <ArrowRight className="h-5 w-5" aria-hidden="true" />
    </Link>
  ) : inApp ? null : (
    <Link to={user ? "/pro" : "/inscription?type=pro"} className="btn-gold px-6 py-3 text-base">
      {l("Créer mon compte professionnel", "Create my professional account")}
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
          {cta && <div className="mt-8">{cta}</div>}
        </div>
      </section>

      <section className="mx-auto max-w-5xl px-4 py-14">
        {inApp && !isPro && <div className="mb-10"><ProSignupOnWeb /></div>}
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
        {cta && <div className="mt-10">{cta}</div>}
      </section>
    </>
  );
}
