import { useEffect, useRef, useState, type FormEvent } from "react";
import { Link, useParams } from "react-router";
import { ArrowRight, Briefcase, CalendarClock, FileText, MapPin } from "lucide-react";
import { ContactBlock } from "../../components/ContactBlock";
import { Alert, Field, Spinner } from "../../components/ui";
import { api } from "../../lib/api";
import { useAuth } from "../../lib/auth";
import { useI18n } from "../../lib/i18n";
import { useAction } from "../../lib/jobs";

/** An offer of a job at NOHIVO itself (Romaric, 2026-12-22, étape 3): published by the administrator, real openings only. */
export interface JobOffer {
  id: string; title: string; description: string; missions: string; skills: string; place: string;
  countryCode: string | null; countryFr: string | null; countryEn: string | null;
  contractType: "cdi" | "cdd" | "stage" | "freelance" | "part_time"; conditions: string | null; howToApply: string | null;
  closesOn: string | null; publishedAt: string | null;
}

export const CONTRACT_LABELS: Record<JobOffer["contractType"], [string, string]> = {
  cdi: ["CDI", "Permanent"],
  cdd: ["CDD", "Fixed-term"],
  stage: ["Stage", "Internship"],
  freelance: ["Indépendant", "Freelance"],
  part_time: ["Temps partiel", "Part-time"],
};

/** The open offers, or null while loading. */
export function useJobOffers() {
  const [offers, setOffers] = useState<JobOffer[] | null>(null);
  useEffect(() => { api.get<{ offers: JobOffer[] }>("/join/jobs").then((r) => setOffers(r.offers)).catch(() => setOffers([])); }, []);
  return offers;
}

function placeOf(o: JobOffer, lang: string) {
  const country = lang === "en" ? o.countryEn : o.countryFr;
  return country ? `${o.place}, ${country}` : o.place;
}

function dateOf(d: string, lang: string) {
  return new Date(`${d}T12:00:00`).toLocaleDateString(lang === "en" ? "en-GB" : "fr-FR", { day: "numeric", month: "long", year: "numeric" });
}

export function JobsPage() {
  const { lang } = useI18n();
  const l = (fr: string, en: string) => (lang === "en" ? en : fr);
  const offers = useJobOffers();
  return (
    <div className="mx-auto max-w-3xl px-4 py-8">
      <h1 className="font-display text-3xl font-bold text-ink">{l("Travailler chez NOHIVO", "Work at NOHIVO")}</h1>
      {!offers ? <Spinner /> : offers.length === 0 ? (
        <div className="mt-6 space-y-4">
          <p className="text-slate-600">{l("Aucun poste ouvert pour le moment.", "No open position at the moment.")}</p>
          <div className="card p-3"><ContactBlock /></div>
        </div>
      ) : (
        <ul className="mt-6 space-y-3">
          {offers.map((o) => (
            <li key={o.id}>
              <Link to={`/rejoindre/emplois/${o.id}`} className="card flex items-center justify-between gap-3 p-5 hover:border-brand-700">
                <span className="min-w-0">
                  <span className="block font-display text-lg font-bold text-ink">{o.title}</span>
                  <span className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-sm text-slate-600">
                    <span className="inline-flex items-center gap-1"><Briefcase className="h-4 w-4" aria-hidden="true" />{l(...CONTRACT_LABELS[o.contractType])}</span>
                    <span className="inline-flex items-center gap-1"><MapPin className="h-4 w-4" aria-hidden="true" />{placeOf(o, lang)}</span>
                  </span>
                </span>
                <ArrowRight className="h-5 w-5 shrink-0 text-brand-700" aria-hidden="true" />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function Section({ title, text }: { title: string; text: string | null }) {
  if (!text) return null;
  return (
    <section className="mt-6">
      <h2 className="font-display text-lg font-bold text-ink">{title}</h2>
      <p className="mt-2 whitespace-pre-line text-slate-700">{text}</p>
    </section>
  );
}

export function JobPage() {
  const { id } = useParams();
  const { lang } = useI18n();
  const l = (fr: string, en: string) => (lang === "en" ? en : fr);
  const { user } = useAuth();
  const [offer, setOffer] = useState<JobOffer | null | undefined>(undefined);
  const [sent, setSent] = useState(false);
  const [f, setF] = useState({ fullName: user ? `${user.firstName} ${user.lastName}`.trim() : "", email: user?.email ?? "", phone: user?.phone ?? "", message: "" });
  const cvRef = useRef<HTMLInputElement>(null);
  const action = useAction();
  useEffect(() => { api.get<{ offer: JobOffer }>(`/join/jobs/${id}`).then((r) => setOffer(r.offer)).catch(() => setOffer(null)); }, [id]);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF((x) => ({ ...x, [k]: e.target.value }));

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const body = new FormData();
    Object.entries(f).forEach(([k, v]) => body.append(k, v.trim()));
    const cv = cvRef.current?.files?.[0];
    if (cv) body.append("cv", cv);
    if (await action.run(() => api.post(`/join/jobs/${id}/apply`, body))) setSent(true);
  };

  if (offer === undefined) return <Spinner />;
  if (offer === null) {
    return (
      <div className="mx-auto max-w-xl px-4 py-14 text-center">
        <p className="text-slate-600">{l("Cette offre n'est plus ouverte.", "This offer is no longer open.")}</p>
        <Link to="/rejoindre/emplois" className="btn-primary mt-6">{l("Voir les offres", "See the offers")}</Link>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-3xl px-4 py-8">
      <h1 className="font-display text-3xl font-bold text-ink">{offer.title}</h1>
      <p className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-slate-600">
        <span className="inline-flex items-center gap-1"><Briefcase className="h-4 w-4" aria-hidden="true" />{l(...CONTRACT_LABELS[offer.contractType])}</span>
        <span className="inline-flex items-center gap-1"><MapPin className="h-4 w-4" aria-hidden="true" />{placeOf(offer, lang)}</span>
        {offer.closesOn && <span className="inline-flex items-center gap-1"><CalendarClock className="h-4 w-4" aria-hidden="true" />{l(`Jusqu'au ${dateOf(offer.closesOn, lang)}`, `Until ${dateOf(offer.closesOn, lang)}`)}</span>}
      </p>
      <Section title={l("Le poste", "The position")} text={offer.description} />
      <Section title={l("Missions", "Duties")} text={offer.missions} />
      <Section title={l("Compétences recherchées", "Skills wanted")} text={offer.skills} />
      <Section title={l("Conditions", "Conditions")} text={offer.conditions} />
      <Section title={l("Comment postuler", "How to apply")} text={offer.howToApply} />

      <section id="postuler" className="mt-8 scroll-mt-24">
        <h2 className="font-display text-xl font-bold text-ink">{l("Postuler", "Apply")}</h2>
        {sent ? (
          <Alert kind="success">{l("Candidature envoyée. L'équipe NOHIVO vous répond par e-mail ou par téléphone.", "Application sent. The NOHIVO team will answer by e-mail or phone.")}</Alert>
        ) : (
          <form onSubmit={submit} className="card mt-4 space-y-4 p-5">
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label={l("Nom complet", "Full name")}><input className="input" required minLength={2} maxLength={120} value={f.fullName} onChange={set("fullName")} /></Field>
              <Field label={l("Téléphone", "Phone")}><input className="input" type="tel" required minLength={6} maxLength={40} value={f.phone} onChange={set("phone")} /></Field>
              <Field label={l("E-mail", "E-mail")}><input className="input" type="email" required maxLength={200} value={f.email} onChange={set("email")} /></Field>
              <Field label={l("CV (PDF, Word ou photo, 5 Mo max)", "CV (PDF, Word or photo, 5 MB max)")}>
                <span className="flex items-center gap-2">
                  <FileText className="h-5 w-5 shrink-0 text-brand-700" aria-hidden="true" />
                  <input ref={cvRef} className="input" type="file" required accept=".pdf,.doc,.docx,image/jpeg,image/png" />
                </span>
              </Field>
            </div>
            <Field label={l("Message (facultatif)", "Message (optional)")}>
              <textarea className="input min-h-[110px]" maxLength={3000} value={f.message} onChange={set("message")} />
            </Field>
            {action.msg && <Alert kind={action.msg.kind}>{action.msg.text}</Alert>}
            <button type="submit" className="btn-gold w-full" disabled={action.busy}>{l("Envoyer ma candidature", "Send my application")}</button>
          </form>
        )}
      </section>
    </div>
  );
}
