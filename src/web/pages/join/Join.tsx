import { useEffect, useState, type FormEvent } from "react";
import { Link } from "react-router";
import { ArrowRight, Bike, Briefcase, Building2, Car, Download, HeartHandshake, Wrench, type LucideIcon } from "lucide-react";
import { ContactBlock } from "../../components/ContactBlock";
import { Alert, Field } from "../../components/ui";
import { api } from "../../lib/api";
import { useAuth } from "../../lib/auth";
import { useI18n } from "../../lib/i18n";
import { useAction } from "../../lib/jobs";
import { photo } from "../../lib/photos";
import { androidApkUrl, WEBSITE_URL, type InstallableApp } from "../../lib/platform";
import { useCountries } from "../../lib/ref";
import { useJobOffers } from "./Jobs";

type Pair = [fr: string, en: string];
interface Path { id: string; icon: LucideIcon; title: Pair; text: Pair; photo: string; app?: { key: InstallableApp; name: string; path: string }; to?: string; cta?: Pair }

/**
 * REJOINDRE NOHIVO (Romaric, 2026-12-22, étape 2 de son plan) : the ways to work with NOHIVO, kept apart.
 * Drivers, couriers, WORKERS and HOME SERVICES professionals sign up in their own application (his rule, 2026-12-20),
 * so each card installs that application; no form here and no button into another application. « Devenir partenaire »
 * is for companies only. Never call a driver or a courier a partner.
 */
const PATHS: Path[] = [
  { id: "chauffeur", icon: Car, title: ["Chauffeur", "Driver"], text: ["Voiture ou moto-taxi : vos courses, à vos horaires.", "Car or motorbike taxi: your rides, on your hours."],
    photo: "photo-1616805111699-0e52fa62f779", app: { key: "ride", name: "NOHIVO RIDE", path: "/ride" } },
  { id: "livreur", icon: Bike, title: ["Livreur", "Courier"], text: ["Colis, repas et courses livrés dans votre ville.", "Parcels, meals and shopping delivered in your city."],
    photo: "photo-1601979107535-46367552bc25", app: { key: "ride", name: "NOHIVO RIDE", path: "/ride" } },
  { id: "workers", icon: Wrench, title: ["Professionnel WORKERS", "WORKERS professional"], text: ["Artisans, techniciens et indépendants : recevez les missions près de vous.", "Craftspeople, technicians and freelancers: get the jobs near you."],
    photo: "photo-1621905251189-08b45d6a269e", app: { key: "pro", name: "NOHIVO WORKERS", path: "/pro" } },
  { id: "home-services", icon: HeartHandshake, title: ["HOME SERVICES", "HOME SERVICES"], text: ["Ménage, garde d'enfants, cuisine, jardin : NOHIVO vous vérifie et vous forme.", "Housekeeping, childcare, cooking, garden: NOHIVO checks and trains you."],
    photo: "photo-1758273238415-01ec03d9ef27", app: { key: "pro", name: "NOHIVO WORKERS", path: "/pro/home-services" } },
  { id: "partenaire", icon: Building2, title: ["Devenir partenaire", "Become a partner"], text: ["Entreprises et organisations : proposez une collaboration à NOHIVO.", "Companies and organisations: propose a collaboration to NOHIVO."],
    photo: "photo-1594098882270-66ce9399b040", to: "/rejoindre/partenaire", cta: ["Proposer un partenariat", "Propose a partnership"] },
];

/** Shown only while NOHIVO has at least one open position (his brief: only real openings). */
const JOBS_PATH: Path = { id: "emplois", icon: Briefcase, title: ["Travailler chez NOHIVO", "Work at NOHIVO"],
  text: ["Les postes ouverts dans l'équipe NOHIVO.", "Open positions in the NOHIVO team."],
  photo: "photo-1573164574572-cb89e39749b4", to: "/rejoindre/emplois", cta: ["Voir les offres", "See the offers"] };

const isAndroid = () => /Android/i.test(navigator.userAgent);
const isIos = () => /iPhone|iPad|iPod/i.test(navigator.userAgent);

/** Installs a professionals' application: the APK on Android, the home screen from Safari on iPhone. */
function InstallApp({ app }: { app: NonNullable<Path["app"]> }) {
  const { lang } = useI18n();
  const l = (fr: string, en: string) => (lang === "en" ? en : fr);
  const site = `${WEBSITE_URL.replace("https://", "")}${app.path}`;
  const iosLine = l(`Sur iPhone : ouvrez ${site} dans Safari, puis Partager › Sur l'écran d'accueil.`,
    `On iPhone: open ${site} in Safari, then Share › Add to Home Screen.`);
  if (isIos()) return <p className="mt-4 rounded-xl bg-white/10 px-3 py-2 text-sm text-white">{iosLine}</p>;
  return (
    <div className="mt-4">
      <a href={androidApkUrl(app.key)} rel="noopener" className="btn-gold w-full rounded-xl sm:w-auto">
        <Download className="h-4 w-4" aria-hidden="true" />{l(`Installer ${app.name}`, `Install ${app.name}`)}
      </a>
      {!isAndroid() && <p className="mt-2 text-xs text-white/75">{iosLine}</p>}
    </div>
  );
}

export function JoinPage() {
  const { lang } = useI18n();
  const l = (fr: string, en: string) => (lang === "en" ? en : fr);
  const pick = (p: Pair) => (lang === "en" ? p[1] : p[0]);
  const offers = useJobOffers();
  const paths = offers?.length ? [...PATHS, JOBS_PATH] : PATHS;
  useEffect(() => {
    if (window.location.hash) document.getElementById(window.location.hash.slice(1))?.scrollIntoView();
  }, [offers]);
  return (
    <div className="pb-14">
      <section className="bg-brand-950 text-white">
        <div className="mx-auto max-w-5xl px-4 py-12 sm:py-16">
          <h1 className="font-display text-4xl font-bold leading-tight text-white sm:text-5xl">{l("Rejoindre NOHIVO", "Join NOHIVO")}</h1>
          <p className="mt-3 max-w-2xl text-lg text-brand-100/85">{l("Choisissez votre façon de travailler avec nous.", "Choose how you want to work with us.")}</p>
        </div>
      </section>

      <section className="mx-auto mt-6 grid max-w-5xl gap-4 px-4 sm:grid-cols-2">
        {paths.map((p) => (
          <article key={p.id} id={p.id} className="relative flex min-h-[260px] scroll-mt-24 flex-col justify-end overflow-hidden rounded-[26px] bg-brand-900 p-5 text-white">
            <img src={photo(p.photo, 900, 600)} alt="" loading="lazy" className="absolute inset-0 h-full w-full object-cover" />
            <span className="absolute inset-0 bg-gradient-to-t from-brand-950/95 via-brand-950/70 to-brand-950/20" aria-hidden="true" />
            <div className="relative">
              <p className="flex items-center gap-2 font-display text-2xl font-bold">
                <p.icon className="h-6 w-6 text-gold-300" aria-hidden="true" />{pick(p.title)}
              </p>
              <p className="mt-1.5 text-[15px] leading-snug text-brand-50">{pick(p.text)}</p>
              {p.app ? <InstallApp app={p.app} /> : (
                <Link to={p.to!} className="btn-gold mt-4 w-full rounded-xl sm:w-auto">
                  {pick(p.cta!)}<ArrowRight className="h-4 w-4" aria-hidden="true" />
                </Link>
              )}
            </div>
          </article>
        ))}
      </section>

      <section id="contact" className="mx-auto mt-10 max-w-5xl scroll-mt-24 px-4">
        <h2 className="font-display text-2xl font-bold text-ink">{l("Nous contacter", "Contact us")}</h2>
        <div className="card mt-4 p-3"><ContactBlock /></div>
      </section>
    </div>
  );
}

/** « Devenir partenaire » : the request of a company, answered by the NOHIVO team. */
export function PartnerRequestPage() {
  const { lang } = useI18n();
  const l = (fr: string, en: string) => (lang === "en" ? en : fr);
  const { user } = useAuth();
  const countries = useCountries();
  const action = useAction();
  const [sent, setSent] = useState(false);
  const [f, setF] = useState({
    companyName: "", sector: "", countryCode: user?.countryCode ?? "CM", city: "",
    contactName: user ? `${user.firstName} ${user.lastName}`.trim() : "", email: user?.email ?? "", phone: user?.phone ?? "", website: "", message: "",
  });
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF((x) => ({ ...x, [k]: e.target.value }));
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const ok = await action.run(() => api.post("/join/partner-requests", { ...f, website: f.website.trim() || null }));
    if (ok) setSent(true);
  };

  if (sent) {
    return (
      <div className="mx-auto max-w-xl px-4 py-14 text-center">
        <Building2 className="mx-auto h-12 w-12 text-brand-700" aria-hidden="true" />
        <h1 className="mt-4 font-display text-3xl font-bold text-ink">{l("Demande envoyée", "Request sent")}</h1>
        <p className="mt-3 text-slate-600">{l("L'équipe NOHIVO vous répond par e-mail ou par téléphone.", "The NOHIVO team will answer by e-mail or phone.")}</p>
        <Link to="/rejoindre" className="btn-primary mt-6">{l("Retour", "Back")}</Link>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-2xl px-4 py-8">
      <h1 className="font-display text-3xl font-bold text-ink">{l("Devenir partenaire", "Become a partner")}</h1>
      <p className="mt-2 text-slate-600">{l("Pour les entreprises et les organisations.", "For companies and organisations.")}</p>
      <form onSubmit={submit} className="card mt-6 space-y-4 p-5">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={l("Entreprise ou organisation", "Company or organisation")}><input className="input" required minLength={2} maxLength={160} value={f.companyName} onChange={set("companyName")} /></Field>
          <Field label={l("Secteur d'activité", "Industry")}><input className="input" required minLength={2} maxLength={120} value={f.sector} onChange={set("sector")} /></Field>
          <Field label={l("Pays", "Country")}>
            <select className="input" required value={f.countryCode} onChange={set("countryCode")}>
              {countries.map((c) => <option key={c.code} value={c.code}>{c.name}</option>)}
            </select>
          </Field>
          <Field label={l("Ville", "City")}><input className="input" required minLength={2} maxLength={120} value={f.city} onChange={set("city")} /></Field>
          <Field label={l("Votre nom", "Your name")}><input className="input" required minLength={2} maxLength={120} value={f.contactName} onChange={set("contactName")} /></Field>
          <Field label={l("Téléphone", "Phone")}><input className="input" type="tel" required minLength={6} maxLength={40} value={f.phone} onChange={set("phone")} /></Field>
          <Field label={l("E-mail", "E-mail")}><input className="input" type="email" required maxLength={200} value={f.email} onChange={set("email")} /></Field>
          <Field label={l("Site web (facultatif)", "Website (optional)")}><input className="input" type="url" placeholder="https://" maxLength={300} value={f.website} onChange={set("website")} /></Field>
        </div>
        <Field label={l("Votre proposition", "Your proposal")}>
          <textarea className="input min-h-[140px]" required minLength={20} maxLength={3000} value={f.message} onChange={set("message")} />
        </Field>
        {action.msg && <Alert kind={action.msg.kind}>{action.msg.text}</Alert>}
        <button type="submit" className="btn-gold w-full" disabled={action.busy}>{l("Envoyer la demande", "Send the request")}</button>
      </form>
    </div>
  );
}
