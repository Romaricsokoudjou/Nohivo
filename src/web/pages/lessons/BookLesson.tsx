import { useEffect, useState, type FormEvent } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { ArrowLeft, Languages, MapPin, Minus, Plus } from "lucide-react";
import { Avatar } from "../../components/ProCard";
import { Alert, Field, Rating, Spinner, Stars, VerifiedBadge } from "../../components/ui";
import { api, fileUrl, formatMoney } from "../../lib/api";
import { useAuth } from "../../lib/auth";
import { useI18n } from "../../lib/i18n";
import { L, useAction } from "../../lib/jobs";
import {
  AVAILABILITY, formatAnswer, LEARNER_LEVELS, lessonLabel, loadLearnerProfile, MOTIVATIONS, type Availability, type LearnerLevel, type LessonMode,
  type Motivation, type TeacherOffer,
} from "../../lib/lessons";
import { useCities } from "../../lib/ref";
import { FormatList, LevelBadge, RatePerHour, useViewerCurrency } from "./Languages";

/** Booking a teacher. In NOHIVO LINGO (base "/lingo") the addresses stay in LINGO. */
export function BookLessonPage({ base }: { base?: string } = {}) {
  const { offerId } = useParams();
  const { lang, errorText } = useI18n();
  const l = L(lang);
  const { user } = useAuth();
  const navigate = useNavigate();
  const viewerCurrency = useViewerCurrency();
  const [offer, setOffer] = useState<TeacherOffer | null>(null);
  const [loadError, setLoadError] = useState("");
  const cities = useCities(offer?.countryCode);
  const { msg, busy, run } = useAction();
  const learner = loadLearnerProfile();
  const [form, setForm] = useState({
    format: (learner?.mode === "audio" ? "audio" : "video") as LessonMode,
    hours: 1,
    learnerLevel: (learner?.level ?? "beginner") as LearnerLevel,
    motivations: (learner?.motivations ?? []) as Motivation[],
    availability: (learner?.availability ?? []) as Availability[],
    goal: "",
    cityId: "",
    address: "",
    preferredDate: "",
    preferredTime: "",
  });

  useEffect(() => {
    api.get<{ offer: TeacherOffer }>(`/lessons/offers/${offerId}?lang=${lang}${viewerCurrency ? `&currency=${viewerCurrency}` : ""}`)
      .then(({ offer }) => {
        setOffer(offer);
        const offered = (m: LessonMode) => (m === "video" || m === "audio" ? offer.online : m === "at_student" ? offer.atStudent : offer.atTeacher);
        setForm((f) => ({
          ...f,
          format: offered(f.format) && !(learner?.mode === "in_person" && offer.online && (offer.atStudent || offer.atTeacher))
            ? f.format
            : offer.atStudent ? "at_student" : offer.atTeacher ? "at_teacher" : "video",
        }));
      })
      .catch((e) => setLoadError(errorText(e.code)));
  }, [offerId, lang, viewerCurrency]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!cities.length) return;
    const own = user?.cityId && cities.find((c) => c.id === user.cityId);
    setForm((f) => (f.cityId ? f : { ...f, cityId: own ? own.id : cities[0].id }));
  }, [cities, user?.cityId]);

  if (loadError) return <div className="mx-auto max-w-3xl px-4 py-16"><Alert>{loadError}</Alert></div>;
  if (!offer) return <Spinner />;

  const set = <K extends keyof typeof form>(k: K, v: (typeof form)[K]) => setForm((f) => ({ ...f, [k]: v }));
  const total = offer.hourlyRateMinor * form.hours;
  const totalConverted = offer.convertedRateMinor != null && viewerCurrency && viewerCurrency !== offer.currency ? offer.convertedRateMinor * form.hours : null;
  const today = new Date().toISOString().slice(0, 10);
  const formats = ([
    ["video", offer.online],
    ["audio", offer.online],
    ["at_student", offer.atStudent],
    ["at_teacher", offer.atTeacher],
  ] as [LessonMode, boolean][]).filter(([, ok]) => ok);
  const online = form.format === "video" || form.format === "audio";
  const toggle = <T extends string>(list: T[], v: T) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!user) {
      navigate(`/connexion?next=${encodeURIComponent(base ? `${base}/reserver/${offer.id}` : `/langues/reserver/${offer.id}`)}`);
      return;
    }
    run(async () => {
      const r = await api.post<{ request: { id: string } }>("/lessons/requests", {
        offerId: offer.id,
        format: online ? "online" : form.format,
        onlineMode: online ? form.format : undefined,
        hours: form.hours,
        learnerLevel: form.learnerLevel,
        motivations: form.motivations,
        availability: form.availability,
        goal: form.goal,
        cityId: form.format === "at_student" ? form.cityId : undefined,
        address: form.format === "at_student" ? form.address : undefined,
        preferredDate: form.preferredDate || undefined,
        preferredTime: form.preferredTime || undefined,
      });
      navigate(base ? `${base}/cours/${r.request.id}` : `/demandes/${r.request.id}`);
    });
  };

  return (
    <div className="mx-auto max-w-5xl px-4 py-10">
      <Link to={base ? `${base}/prof/${offer.id}` : `/langues?langue=${offer.languageCode}`} className="mb-4 inline-flex items-center gap-1 text-sm text-brand-700">
        <ArrowLeft className="h-4 w-4" aria-hidden="true" />{l("Professeurs de ", "")}{offer.language.toLowerCase()}{l("", " teachers")}
      </Link>
      <h1 className="mb-6 font-display font-bold text-3xl text-ink">{l(`Réserver des cours de ${offer.language.toLowerCase()}`, `Book ${offer.language} lessons`)}</h1>

      <div className="grid gap-6 lg:grid-cols-[1fr_320px]">
        <form onSubmit={submit} className="card space-y-5 p-6">
          {msg && <Alert kind={msg.kind}>{msg.text}</Alert>}

          <fieldset>
            <legend className="label">{l("Format des cours", "Lesson format")}</legend>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              {formats.map(([f]) => (
                <label key={f} className={`card flex cursor-pointer items-center gap-2 p-3 text-sm ${form.format === f ? "ring-2 ring-brand-600" : ""}`}>
                  <input type="radio" name="format" className="accent-brand-700" checked={form.format === f} onChange={() => set("format", f)} />
                  {lessonLabel(f, lang)}
                </label>
              ))}
            </div>
            {form.format === "at_teacher" && offer.workshopAddress && <p className="mt-2 text-xs text-slate-500">{offer.workshopAddress}, {offer.city}</p>}
            {online && (
              <p className="mt-2 text-xs text-slate-500">
                {l("Le cours a lieu dans NOHIVO, en appel vidéo ou audio depuis la messagerie : aucun numéro de téléphone n'est échangé.",
                  "The lesson takes place in NOHIVO, as a video or audio call from messages: no phone numbers are exchanged.")}
              </p>
            )}
          </fieldset>

          {form.format === "at_student" && (
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label={l("Ville", "City")} hint={l(`Cours en personne disponibles dans le pays du professeur (${offer.country}).`, `In-person lessons are available in the teacher's country (${offer.country}).`)}>
                <select className="input" value={form.cityId} onChange={(e) => set("cityId", e.target.value)} required>
                  {cities.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
              </Field>
              <Field label={l("Adresse ou quartier", "Address or area")}>
                <input className="input" required maxLength={255} value={form.address} onChange={(e) => set("address", e.target.value)} />
              </Field>
            </div>
          )}

          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={l("Nombre d'heures", "Number of hours")} hint={l("La formation est facturée à l'heure.", "Lessons are billed by the hour.")}>
              <div className="flex items-center gap-2">
                <button type="button" className="btn-outline px-3" onClick={() => set("hours", Math.max(1, form.hours - 1))} aria-label={l("Une heure de moins", "One hour less")}><Minus className="h-4 w-4" /></button>
                <input type="number" min={1} max={40} className="input w-20 text-center" value={form.hours}
                  onChange={(e) => set("hours", Math.min(40, Math.max(1, Math.round(Number(e.target.value) || 1))))} />
                <button type="button" className="btn-outline px-3" onClick={() => set("hours", Math.min(40, form.hours + 1))} aria-label={l("Une heure de plus", "One hour more")}><Plus className="h-4 w-4" /></button>
              </div>
            </Field>
            <Field label={l("Votre niveau actuel", "Your current level")}>
              <select className="input" value={form.learnerLevel} onChange={(e) => set("learnerLevel", e.target.value as LearnerLevel)}>
                {LEARNER_LEVELS.map((v) => <option key={v} value={v}>{lessonLabel(v, lang)}</option>)}
              </select>
            </Field>
          </div>

          <fieldset>
            <legend className="label">{l("Pourquoi apprenez-vous cette langue ?", "Why are you learning this language?")}</legend>
            <div className="flex flex-wrap gap-2">
              {MOTIVATIONS.map((m) => (
                <button key={m} type="button" aria-pressed={form.motivations.includes(m)} onClick={() => set("motivations", toggle(form.motivations, m))}
                  className={`rounded-full border px-3 py-1 text-xs ${form.motivations.includes(m) ? "border-brand-700 bg-brand-700 text-white" : "border-slate-300 text-slate-700"}`}>
                  {lessonLabel(m, lang)}
                </button>
              ))}
            </div>
          </fieldset>

          <fieldset>
            <legend className="label">{l("Vos disponibilités", "Your availability")}</legend>
            <div className="flex flex-wrap gap-2">
              {AVAILABILITY.map((v) => (
                <button key={v} type="button" aria-pressed={form.availability.includes(v)} onClick={() => set("availability", toggle(form.availability, v))}
                  className={`rounded-full border px-3 py-1 text-xs ${form.availability.includes(v) ? "border-brand-700 bg-brand-700 text-white" : "border-slate-300 text-slate-700"}`}>
                  {lessonLabel(v, lang)}
                </button>
              ))}
            </div>
          </fieldset>

          <Field label={l("Votre objectif", "Your goal")} hint={l("Ex. préparer un entretien, voyager, un examen (TOEFL, DELF...), aider mon enfant.", "E.g. prepare an interview, travel, an exam (TOEFL, DELF...), help my child.")}>
            <textarea className="input min-h-28" required minLength={10} maxLength={4000} value={form.goal} onChange={(e) => set("goal", e.target.value)} />
          </Field>

          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={l("Date souhaitée (facultatif)", "Preferred date (optional)")}>
              <input type="date" className="input" min={today} value={form.preferredDate} onChange={(e) => set("preferredDate", e.target.value)} />
            </Field>
            <Field label={l("Moment souhaité (facultatif)", "Preferred time (optional)")}>
              <input className="input" maxLength={40} placeholder={l("Ex. le soir après 18 h", "E.g. evenings after 6 pm")} value={form.preferredTime} onChange={(e) => set("preferredTime", e.target.value)} />
            </Field>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl bg-ivory p-4">
            <div>
              <p className="text-sm text-slate-600">{l("Total", "Total")} · {form.hours} h × {formatMoney(offer.hourlyRateMinor, offer.currency, lang)}</p>
              <p className="text-2xl font-bold text-brand-700">{formatMoney(total, offer.currency, lang)}</p>
              {totalConverted != null && <p className="text-xs text-slate-500">≈ {formatMoney(totalConverted, viewerCurrency!, lang)}</p>}
            </div>
            <button className="btn-primary px-6 py-3" disabled={busy}>{user ? l("Envoyer la demande", "Send the request") : l("Se connecter pour réserver", "Log in to book")}</button>
          </div>
          <p className="text-xs text-slate-500">
            {l("Le professeur confirme la date de la première séance. Vous confirmez ensuite les cours effectués, puis vous pouvez laisser un avis.",
              "The teacher confirms the date of the first session. You then confirm the lessons given and can leave a review.")}
          </p>
        </form>

        <aside className="card h-fit space-y-4 p-6">
          <div className="flex items-center gap-3">
            <Avatar name={offer.displayName} src={fileUrl(offer.avatarKey)} />
            <div>
              <Link to={`/p/${offer.slug}`} className="font-semibold text-ink hover:text-brand-700">{offer.displayName}</Link>
              {offer.verified && <div className="mt-1"><VerifiedBadge /></div>}
            </div>
          </div>
          <p className="flex items-center gap-2 text-sm"><Languages className="h-4 w-4 text-gold-600" aria-hidden="true" />{offer.language} <LevelBadge offer={offer} /></p>
          <RatePerHour offer={offer} big />
          <p className="flex items-center gap-1 text-sm text-slate-600"><MapPin className="h-4 w-4 text-gold-600" aria-hidden="true" />{offer.city}, {offer.country}</p>
          <FormatList offer={offer} />
          <Rating value={offer.ratingAvg} count={offer.ratingCount} />
          <p className="text-sm text-slate-700">{offer.lessonsSold > 0 ? l(`${offer.lessonsSold} formation(s) vendue(s)`, `${offer.lessonsSold} course(s) sold`) : l("Nouveau professeur", "New teacher")}</p>
          {offer.levelsTaught.length > 0 && (
            <p className="text-xs text-slate-600">{l("Niveaux enseignés : ", "Levels taught: ")}{offer.levelsTaught.map((v) => lessonLabel(v, lang)).join(", ")}</p>
          )}
          {offer.description && <p className="whitespace-pre-line text-sm text-slate-700">{offer.description}</p>}
          {offer.recentReviews.length > 0 && (
            <ul className="space-y-2 border-t border-slate-100 pt-3 text-sm">
              {offer.recentReviews.map((r, i) => (
                <li key={i}><Stars value={r.rating} size="h-3.5 w-3.5" /> <span className="text-xs text-slate-500">{r.author}</span>{r.comment && <p className="text-slate-700">{r.comment}</p>}</li>
              ))}
            </ul>
          )}
          {offer.highlights.length > 0 && (
            <dl className="space-y-2 border-t border-slate-100 pt-3 text-sm">
              {offer.highlights.map((h) => (
                <div key={h.question}><dt className="text-xs text-slate-500">{h.question}</dt><dd className="font-medium text-ink">{formatAnswer(h, lang)}</dd></div>
              ))}
            </dl>
          )}
        </aside>
      </div>
    </div>
  );
}
