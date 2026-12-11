import { Link } from "react-router";
import { House, MessagesSquare, ShieldCheck, Star } from "lucide-react";
import { useI18n } from "../lib/i18n";
import { SiteLinks } from "../components/SiteLinks";
import { pick } from "../lib/lang";

/** À propos: on phones, everything that used to sit at the bottom of the pages. */
export function AboutPage() {
  const { lang } = useI18n();
  const l = (fr: string, en: string, vars?: readonly (string | number)[]) => pick(lang, fr, en, vars);
  const points = [
    { icon: ShieldCheck, title: l("Des profils vérifiés", "Verified profiles"), text: l("Le badge « Vérifié » n'apparaît qu'après le contrôle des pièces par notre équipe.", "The Verified badge only appears once our team has checked the documents.") },
    { icon: Star, title: l("Des avis authentiques", "Genuine reviews"), text: l("Seuls les clients servis peuvent laisser un avis.", "Only clients who were served can leave a review.") },
    { icon: House, title: l("À domicile ou en atelier", "At home or in the workshop"), text: l("Le pro vient chez vous, ou vous allez chez lui.", "The pro comes to you, or you go to them.") },
    { icon: MessagesSquare, title: l("Un suivi de bout en bout", "End-to-end follow-up"), text: l("Devis, messages, rendez-vous et réclamations au même endroit.", "Quotes, messages, appointments and claims in one place.") },
  ];
  return (
    <div className="bg-ivory">
      <section className="mx-auto max-w-3xl px-4 pt-8">
        <h1 className="font-display text-3xl font-bold">{l("À propos", "About")}</h1>
        <div className="mt-6 grid gap-3 sm:grid-cols-2">
          {points.map((p) => (
            <div key={p.title} className="card p-4">
              <p.icon className="h-5 w-5 text-gold-500" aria-hidden="true" />
              <p className="mt-2 font-semibold text-ink">{p.title}</p>
              <p className="mt-1 text-sm text-slate-600">{p.text}</p>
            </div>
          ))}
        </div>
        <Link to="/devenir-pro" className="btn-outline mt-5 w-full sm:w-auto">{l("Vous êtes un professionnel ?", "Are you a professional?")}</Link>
      </section>
      <SiteLinks />
    </div>
  );
}
