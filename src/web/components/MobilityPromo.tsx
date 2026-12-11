import { Link } from "react-router";
import { ArrowRight, Bike, Car, GraduationCap, HeartHandshake, KeyRound, Package, ShieldCheck } from "lucide-react";
import { useI18n } from "../lib/i18n";
import { L } from "../lib/jobs";

/** Home page block presenting NOHIVO LIVRAISON (delivery), NOHIVO GO (transport) and NOHIVO DOMICILE (home staff). */
export function MobilityPromo() {
  const { lang } = useI18n();
  const l = L(lang);
  const cards = [
    {
      to: "/flash",
      name: l("LIVRAISON", "DELIVERY"),
      kicker: l("Livraison", "Delivery"),
      text: l("Colis, documents, achats et repas livrés en ville par des livreurs vérifiés. Le destinataire confirme la remise avec un code.",
        "Parcels, documents, shopping and meals delivered across town by verified riders. The recipient confirms hand-over with a code."),
      icon: Package,
      points: [{ icon: KeyRound, text: l("Code de remise sécurisé", "Secure hand-over code") }, { icon: Bike, text: l("Moto, tricycle, voiture, camionnette", "Motorbike, tricycle, car, van") }],
      cta: l("Envoyer un colis", "Send a parcel"),
      tone: "from-brand-800 to-brand-950",
    },
    {
      to: "/go",
      name: "GO",
      kicker: l("Transport", "Transport"),
      text: l("Moto-taxi ou voiture avec chauffeur vérifié. Prix affiché avant de commander, nom du chauffeur et plaque visibles avant le départ.",
        "Motorbike taxi or car with a verified driver. Price shown before you order, driver's name and plate visible before you leave."),
      icon: Car,
      points: [{ icon: ShieldCheck, text: l("Chauffeurs vérifiés", "Verified drivers") }, { icon: Car, text: l("Maintenant ou programmé", "Now or scheduled") }],
      cta: l("Commander un trajet", "Book a ride"),
      tone: "from-[#2b2416] to-brand-950",
    },
    {
      to: "/care",
      name: l("DOMICILE", "HOME"),
      kicker: l("Personnel à domicile", "Home staff"),
      text: l("Ménagères, baby-sitters, aides à domicile, agents d'entretien et déménageurs recrutés, vérifiés et formés par NOHIVO.",
        "Housekeepers, babysitters, home helps, cleaners and movers recruited, checked and trained by NOHIVO."),
      icon: HeartHandshake,
      points: [{ icon: ShieldCheck, text: l("8 étapes de vérification", "8-step vetting") }, { icon: GraduationCap, text: l("Formés avant placement", "Trained before placement") }],
      cta: l("Trouver la bonne personne", "Find the right person"),
      tone: "from-brand-700 to-brand-950",
    },
  ];
  return (
    <section className="mx-auto max-w-7xl px-4 pb-20">
      <p className="eyebrow">{l("Nouveau", "New")}</p>
      <h2 className="mt-2 font-display text-3xl font-bold sm:text-4xl">{l("Livraison, transport et personnel à domicile", "Delivery, transport and home staff")}</h2>
      <div className="mt-8 grid gap-5 md:grid-cols-2 lg:grid-cols-3">
        {cards.map((c) => (
          <Link key={c.to} to={c.to} className={`group relative overflow-hidden rounded-2xl bg-gradient-to-br p-7 text-white transition duration-300 hover:-translate-y-1 hover:shadow-xl ${c.tone}`}>
            <c.icon className="absolute -right-6 -top-6 h-40 w-40 text-white/5" aria-hidden="true" />
            <p className="text-xs font-semibold uppercase tracking-wider text-gold-300">{c.kicker}</p>
            <p className="mt-1 font-display text-3xl font-bold">NOHIVO <span className="text-gold-300">{c.name}</span></p>
            <p className="mt-3 max-w-md text-brand-100">{c.text}</p>
            <ul className="mt-4 flex flex-wrap gap-x-5 gap-y-2 text-sm text-brand-50">
              {c.points.map((p) => <li key={p.text} className="inline-flex items-center gap-1.5"><p.icon className="h-4 w-4 text-gold-300" aria-hidden="true" />{p.text}</li>)}
            </ul>
            <span className="mt-6 inline-flex items-center gap-2 rounded-lg bg-gold-400 px-4 py-2 text-sm font-semibold text-brand-950 transition group-hover:bg-gold-300">
              {c.cta}<ArrowRight className="h-4 w-4" aria-hidden="true" />
            </span>
          </Link>
        ))}
      </div>
    </section>
  );
}
