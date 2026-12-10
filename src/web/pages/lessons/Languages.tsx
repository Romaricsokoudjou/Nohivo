import { useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router";
import { ArrowRight, BadgeCheck, ChevronLeft, ChevronRight, GraduationCap, Headphones, Languages, MapPin, Monitor, House, School, ShoppingBag, Video } from "lucide-react";
import { Avatar } from "../../components/ProCard";
import { Alert, Rating, Spinner, Stars, VerifiedBadge } from "../../components/ui";
import { api, fileUrl, formatMoney, qs } from "../../lib/api";
import { useAuth } from "../../lib/auth";
import { useI18n } from "../../lib/i18n";
import { L } from "../../lib/jobs";
import {
  AVAILABILITY, formatAnswer, LEARNER_LEVELS, lessonLabel, levelBadge, loadLearnerProfile, MOTIVATIONS, saveLearnerProfile, useTeachingLanguages,
  type LearnerProfile, type TeacherOffer, type TeachingLanguage,
} from "../../lib/lessons";
import { useCities, useCountries, useSearchCountry } from "../../lib/ref";

/** Currency the visitor reads prices in: their account country, otherwise the country chosen for search. */
export function useViewerCurrency() {
  const { user } = useAuth();
  const [searchCountry] = useSearchCountry();
  const countries = useCountries();
  const code = user?.countryCode ?? searchCountry;
  return countries.find((c) => c.code === code)?.currencyCode;
}

export function RatePerHour({ offer, big = false }: { offer: TeacherOffer; big?: boolean }) {
  const { lang } = useI18n();
  const l = L(lang);
  const viewer = useViewerCurrency();
  const showConverted = viewer && viewer !== offer.currency && offer.convertedRateMinor != null;
  return (
    <span className="inline-flex flex-col">
      <span className={big ? "text-2xl font-bold text-brand-700" : "font-semibold text-brand-700"}>
        {formatMoney(offer.hourlyRateMinor, offer.currency, lang)}<span className="text-sm font-normal text-slate-500"> / {l("heure", "hour")}</span>
      </span>
      {showConverted && <span className="text-xs text-slate-500">≈ {formatMoney(offer.convertedRateMinor, viewer, lang)} / {l("heure", "hour")}</span>}
    </span>
  );
}

export function LevelBadge({ offer }: { offer: { isNative: boolean; level: string } }) {
  const { lang } = useI18n();
  return (
    <span className={`badge ${offer.isNative ? "bg-gold-100 text-gold-700 ring-1 ring-gold-300" : "bg-brand-50 text-brand-800 ring-1 ring-brand-200"}`}>
      <BadgeCheck className="h-3.5 w-3.5" aria-hidden="true" />{levelBadge(offer, lang)}
    </span>
  );
}

export function FormatList({ offer }: { offer: TeacherOffer }) {
  const { lang } = useI18n();
  const items = [
    offer.online && { icon: Video, label: lessonLabel("video", lang) },
    offer.online && { icon: Headphones, label: lessonLabel("audio", lang) },
    offer.atStudent && { icon: House, label: lessonLabel("at_student", lang) },
    offer.atTeacher && { icon: School, label: lessonLabel("at_teacher", lang) },
  ].filter(Boolean) as { icon: typeof Monitor; label: string }[];
  return (
    <span className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-slate-600">
      {items.map((i) => <span key={i.label} className="inline-flex items-center gap-1"><i.icon className="h-3.5 w-3.5 text-gold-600" aria-hidden="true" />{i.label}</span>)}
    </span>
  );
}

function TeacherCard({ offer }: { offer: TeacherOffer }) {
  const { lang } = useI18n();
  const l = L(lang);
  return (
    <article className="card flex flex-col gap-4 p-5 sm:flex-row">
      <Link to={`/p/${offer.slug}`} className="shrink-0"><Avatar name={offer.displayName} src={fileUrl(offer.avatarKey)} size="h-20 w-20" /></Link>
      <div className="min-w-0 flex-1 space-y-2">
        <div className="flex flex-wrap items-center gap-2">
          <Link to={`/p/${offer.slug}`} className="text-lg font-semibold text-ink hover:text-brand-700">{offer.displayName}</Link>
          {offer.verified && <VerifiedBadge />}
        </div>
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <span className="inline-flex items-center gap-1 font-medium text-ink"><Languages className="h-4 w-4 text-gold-600" aria-hidden="true" />{offer.language}</span>
          <LevelBadge offer={offer} />
        </div>
        {offer.headline && <p className="text-sm text-slate-600">{offer.headline}</p>}
        {offer.description && <p className="line-clamp-2 text-sm text-slate-700">{offer.description}</p>}
        <ul className="space-y-0.5 text-xs text-slate-600">
          {offer.highlights.slice(0, 3).map((h) => (
            <li key={h.question}><span className="text-slate-500">{h.question} </span><span className="font-medium text-slate-800">{formatAnswer(h, lang)}</span></li>
          ))}
        </ul>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600">
          <span className="inline-flex items-center gap-1"><MapPin className="h-3.5 w-3.5 text-gold-600" aria-hidden="true" />{offer.city}, {offer.country}</span>
          <FormatList offer={offer} />
        </div>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
          <Rating value={offer.ratingAvg} count={offer.ratingCount} />
          <span className="inline-flex items-center gap-1 text-slate-700"><ShoppingBag className="h-4 w-4 text-gold-600" aria-hidden="true" />
            {offer.lessonsSold > 0 ? l(`${offer.lessonsSold} formation(s) vendue(s)`, `${offer.lessonsSold} course(s) sold`) : l("Nouveau professeur", "New teacher")}
          </span>
        </div>
        {offer.recentReviews.length > 0 && (
          <details className="text-sm">
            <summary className="cursor-pointer font-medium text-brand-700">{l("Voir les avis", "See reviews")}</summary>
            <ul className="mt-2 space-y-2">
              {offer.recentReviews.map((r, i) => (
                <li key={i} className="rounded-lg bg-ivory p-3">
                  <div className="flex items-center gap-2"><Stars value={r.rating} size="h-3.5 w-3.5" /><span className="text-xs text-slate-500">{r.author}</span></div>
                  {r.comment && <p className="mt-1 text-slate-700">{r.comment}</p>}
                </li>
              ))}
            </ul>
            <Link to={`/p/${offer.slug}`} className="mt-2 inline-block text-xs text-brand-700 underline">{l("Tous les avis sur le profil", "All reviews on the profile")}</Link>
          </details>
        )}
      </div>
      <div className="flex shrink-0 flex-col items-start justify-between gap-3 border-t border-slate-100 pt-3 sm:items-end sm:border-l sm:border-t-0 sm:pl-5 sm:pt-0">
        <RatePerHour offer={offer} />
        <Link to={`/langues/reserver/${offer.id}`} className="btn-primary">{l("Choisir ce professeur", "Choose this teacher")}</Link>
      </div>
    </article>
  );
}

function Chip({ on, children, onClick }: { on: boolean; children: React.ReactNode; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} aria-pressed={on}
      className={`rounded-full border px-3.5 py-1.5 text-sm transition ${on ? "border-brand-700 bg-brand-700 text-white" : "border-slate-300 bg-white text-slate-700 hover:border-brand-400"}`}>
      {children}
    </button>
  );
}

/** A few questions before the teacher list: language, motivations, level, lesson format and availability. */
function LearnerQuestionnaire({ languages, initial, onDone, onSkip }: {
  languages: TeachingLanguage[]; initial: LearnerProfile; onDone: (p: LearnerProfile) => void; onSkip: () => void;
}) {
  const { lang } = useI18n();
  const l = L(lang);
  const [p, setP] = useState<LearnerProfile>(initial);
  const toggle = <T extends string>(list: T[], v: T) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);
  const ready = p.language && p.motivations.length > 0;
  const q = (n: number, title: string) => <h3 className="font-semibold text-ink"><span className="mr-2 text-gold-600">{n}.</span>{title}</h3>;
  return (
    <section className="card order-first space-y-6 p-6 lg:order-none">
      <div>
        <h2 className="font-display font-bold text-2xl text-ink">{l("Parlez-nous de votre projet", "Tell us about your goal")}</h2>
        <p className="mt-1 text-sm text-slate-600">{l("Quelques questions pour vous proposer les professeurs qui vous correspondent.", "A few questions to show you the right teachers.")}</p>
      </div>
      <div className="space-y-2">
        {q(1, l("Quelle langue voulez-vous apprendre ?", "Which language do you want to learn?"))}
        <select className="input max-w-sm" value={p.language} onChange={(e) => setP({ ...p, language: e.target.value })}>
          <option value="">{l("Choisir une langue", "Choose a language")}</option>
          {languages.map((x) => <option key={x.code} value={x.code}>{x.name}</option>)}
        </select>
      </div>
      <div className="space-y-2">
        {q(2, l("Pourquoi voulez-vous l'apprendre ? (plusieurs choix possibles)", "Why do you want to learn it? (several choices)"))}
        <div className="flex flex-wrap gap-2">
          {MOTIVATIONS.map((m) => <Chip key={m} on={p.motivations.includes(m)} onClick={() => setP({ ...p, motivations: toggle(p.motivations, m) })}>{lessonLabel(m, lang)}</Chip>)}
        </div>
      </div>
      <div className="space-y-2">
        {q(3, l("Quel est votre niveau actuel ?", "What is your current level?"))}
        <div className="flex flex-wrap gap-2">
          {LEARNER_LEVELS.map((v) => <Chip key={v} on={p.level === v} onClick={() => setP({ ...p, level: v })}>{lessonLabel(v, lang)}</Chip>)}
        </div>
      </div>
      <div className="space-y-2">
        {q(4, l("Comment souhaitez-vous suivre vos cours ?", "How would you like to take your lessons?"))}
        <div className="flex flex-wrap gap-2">
          {([["video", l("En direct, en vidéo", "Live video")], ["audio", l("En audio", "Audio")], ["in_person", l("En personne", "In person")], ["any", l("Peu importe", "No preference")]] as const).map(([v, label]) => (
            <Chip key={v} on={p.mode === v} onClick={() => setP({ ...p, mode: v })}>{label}</Chip>
          ))}
        </div>
        {(p.mode === "video" || p.mode === "audio") && (
          <p className="text-xs text-slate-500">{l("Les cours se déroulent dans NOHIVO : aucun numéro de téléphone n'est échangé.", "Lessons take place in NOHIVO: no phone numbers are exchanged.")}</p>
        )}
      </div>
      <div className="space-y-2">
        {q(5, l("Quand êtes-vous disponible ?", "When are you available?"))}
        <div className="flex flex-wrap gap-2">
          {AVAILABILITY.map((v) => <Chip key={v} on={p.availability.includes(v)} onClick={() => setP({ ...p, availability: toggle(p.availability, v) })}>{lessonLabel(v, lang)}</Chip>)}
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-4 border-t border-slate-100 pt-4">
        <button type="button" className="btn-primary px-6 py-3" disabled={!ready} onClick={() => onDone(p)}>
          {l("Voir les professeurs", "See the teachers")}<ArrowRight className="h-4 w-4" aria-hidden="true" />
        </button>
        {!ready && <span className="text-xs text-slate-500">{l("Choisissez une langue et au moins une motivation.", "Choose a language and at least one reason.")}</span>}
        <button type="button" className="ml-auto text-sm text-slate-500 underline" onClick={onSkip}>{l("Passer et voir tous les professeurs", "Skip and see all teachers")}</button>
      </div>
    </section>
  );
}

const modeToFormat = (m: LearnerProfile["mode"]) => (m === "video" || m === "audio" ? "online" : m === "in_person" ? "in_person" : "");

export function LanguagesPage() {
  const { lang, errorText } = useI18n();
  const l = L(lang);
  const { user } = useAuth();
  const languages = useTeachingLanguages();
  const viewerCurrency = useViewerCurrency();
  const [params, setParams] = useSearchParams();
  const [searchCountry] = useSearchCountry();
  const cities = useCities(user?.countryCode ?? searchCountry);
  const [data, setData] = useState<{ results: TeacherOffer[]; total: number; page: number; pageSize: number } | null>(null);
  const [error, setError] = useState("");
  const [profile, setProfile] = useState<LearnerProfile | null>(loadLearnerProfile);
  const [asking, setAsking] = useState(() => !loadLearnerProfile() && !params.get("langue") && !params.get("tous"));

  const language = params.get("langue") ?? "";
  const native = params.get("natif") === "1";
  const format = params.get("format") ?? "";
  const city = params.get("ville") ?? "";
  const page = Number(params.get("page") ?? 1);

  useEffect(() => {
    setData(null);
    setError("");
    api
      .get<NonNullable<typeof data>>(`/lessons/teachers${qs({
        language: language || undefined,
        native: native ? "1" : undefined,
        format: format || undefined,
        city: format === "in_person" ? city || undefined : undefined,
        currency: viewerCurrency,
        page,
        lang,
      })}`)
      .then(setData)
      .catch((e) => setError(errorText(e.code)));
  }, [language, native, format, city, page, lang, viewerCurrency]); // eslint-disable-line react-hooks/exhaustive-deps

  const update = (patch: Record<string, string | null>) => {
    const next = new URLSearchParams(params);
    for (const [k, v] of Object.entries(patch)) v === null || v === "" ? next.delete(k) : next.set(k, v);
    if (!("page" in patch)) next.delete("page");
    setParams(next);
  };

  const finishQuestionnaire = (p: LearnerProfile) => {
    saveLearnerProfile(p);
    setProfile(p);
    setAsking(false);
    update({ langue: p.language, format: modeToFormat(p.mode), ville: null });
  };

  const popular = useMemo(() => (languages ?? []).slice(0, 10), [languages]);
  const current = languages?.find((x) => x.code === language);

  return (
    <>
      <section className="relative overflow-hidden bg-brand-950">
        <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_top_right,rgba(201,162,77,0.25),transparent_55%)]" aria-hidden="true" />
        <div className="relative mx-auto max-w-7xl px-4 py-14 sm:py-20">
          <p className="inline-flex items-center gap-2 rounded-full border border-gold-300/30 bg-white/10 px-3 py-1 text-xs font-medium text-gold-200">
            <GraduationCap className="h-3.5 w-3.5" aria-hidden="true" />{l("Cours de langue", "Language lessons")}
          </p>
          <h1 className="mt-5 max-w-3xl font-display font-bold text-4xl leading-tight text-white sm:text-5xl">
            {l("Apprenez une langue avec ", "Learn a language with ")}<span className="text-gold-300">{l("le professeur de votre choix", "the teacher of your choice")}</span>
          </h1>
          <p className="mt-4 max-w-2xl text-brand-100/90">
            {l(
              "Professeurs de langue maternelle ou certifiés, vérifiés par l'équipe NOHIVO. En ligne depuis n'importe quel pays, ou en personne près de chez vous. Chaque professeur fixe son tarif à l'heure.",
              "Native or certified teachers, checked by the NOHIVO team. Online from any country, or in person near you. Each teacher sets their own hourly rate.",
            )}
          </p>
          <div className="mt-8 flex max-w-xl flex-col gap-3 sm:flex-row">
            <label className="sr-only" htmlFor="lang-pick">{l("Langue à apprendre", "Language to learn")}</label>
            <select id="lang-pick" className="input flex-1 py-3 text-base" value={language} onChange={(e) => update({ langue: e.target.value })}>
              <option value="">{l("Toutes les langues", "All languages")}</option>
              {(languages ?? []).map((x) => <option key={x.code} value={x.code}>{x.name}{x.teachers ? ` (${x.teachers})` : ""}</option>)}
            </select>
          </div>
          {popular.length > 0 && (
            <div className="mt-5 flex flex-wrap gap-2 text-sm">
              {popular.map((x) => (
                <button key={x.code} type="button" onClick={() => update({ langue: x.code === language ? null : x.code })}
                  className={`rounded-full border px-3.5 py-1 transition ${x.code === language ? "border-gold-300 bg-gold-300 text-brand-950" : "border-white/25 text-white/90 hover:border-gold-300 hover:bg-white/10"}`}>
                  {x.name}
                </button>
              ))}
            </div>
          )}
        </div>
      </section>

      <div className="mx-auto grid max-w-7xl gap-8 px-4 py-10 lg:grid-cols-[260px_1fr]">
        <aside className="space-y-6">
          <div className="card space-y-5 p-5">
            <h2 className="font-display font-bold text-lg text-ink">{l("Filtres", "Filters")}</h2>
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" className="accent-brand-700" checked={native} onChange={(e) => update({ natif: e.target.checked ? "1" : null })} />
              {l("Langue maternelle uniquement", "Native speakers only")}
            </label>
            <fieldset>
              <legend className="label">{l("Format des cours", "Lesson format")}</legend>
              {[["", l("Indifférent", "Any")], ["online", l("En ligne (vidéo ou audio)", "Online (video or audio)")], ["in_person", l("En personne", "In person")]].map(([v, label]) => (
                <label key={v} className="flex items-center gap-2 py-1 text-sm">
                  <input type="radio" name="format" className="accent-brand-700" checked={format === v} onChange={() => update({ format: v })} />{label}
                </label>
              ))}
            </fieldset>
            {format === "in_person" && (
              <label className="block">
                <span className="label">{l("Ville", "City")}</span>
                <select className="input" value={city} onChange={(e) => update({ ville: e.target.value })}>
                  <option value="">{l("Toutes les villes", "All cities")}</option>
                  {cities.map((ci) => <option key={ci.id} value={ci.id}>{ci.name}</option>)}
                </select>
              </label>
            )}
          </div>
          <div className="card space-y-3 bg-ivory p-5">
            <p className="font-semibold text-ink">{l("Vous enseignez une langue ?", "Do you teach a language?")}</p>
            <p className="text-sm text-slate-600">
              {l("Inscrivez-vous comme professeur, quel que soit votre pays, et fixez votre tarif à l'heure.", "Sign up as a teacher from any country and set your own hourly rate.")}
            </p>
            <Link to={user ? "/pro/langues" : "/inscription?type=pro"} className="btn-outline w-full">
              {l("Devenir professeur", "Become a teacher")}<ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Link>
          </div>
        </aside>

        {asking ? (
          <LearnerQuestionnaire languages={languages ?? []}
            initial={profile ?? { language: language, motivations: [], level: "beginner", mode: "any", availability: [] }}
            onDone={finishQuestionnaire} onSkip={() => { setAsking(false); update({ tous: "1" }); }} />
        ) : (
        <section>
          {profile && (
            <div className="mb-5 flex flex-wrap items-center gap-2 rounded-xl border border-gold-200 bg-gold-50 px-4 py-3 text-sm">
              <span className="font-medium text-ink">{l("Votre projet :", "Your goal:")}</span>
              {profile.motivations.slice(0, 3).map((m) => <span key={m} className="badge bg-white text-slate-700 ring-1 ring-gold-200">{lessonLabel(m, lang)}</span>)}
              <span className="badge bg-white text-slate-700 ring-1 ring-gold-200">{lessonLabel(profile.level, lang)}</span>
              <button type="button" className="ml-auto font-semibold text-brand-700 underline" onClick={() => setAsking(true)}>{l("Modifier mes réponses", "Edit my answers")}</button>
            </div>
          )}
          {!profile && (
            <button type="button" className="mb-4 text-sm font-semibold text-brand-700 underline" onClick={() => setAsking(true)}>
              {l("Répondre à quelques questions pour trouver le bon professeur", "Answer a few questions to find the right teacher")}
            </button>
          )}
          <h2 className="mb-1 font-display font-bold text-2xl text-ink">
            {current ? l(`Professeurs de ${current.name.toLowerCase()}`, `${current.name} teachers`) : l("Tous les professeurs", "All teachers")}
          </h2>
          {error && <Alert>{error}</Alert>}
          {!data && !error && <Spinner />}
          {data && (
            <>
              <p className="mb-4 text-sm text-slate-600">{l(`${data.total} professeur(s)`, `${data.total} teacher(s)`)}</p>
              {data.results.length === 0 ? (
                <div className="card p-8 text-center text-slate-600">
                  {l("Aucun professeur validé pour cette recherche pour le moment. Essayez une autre langue ou le format en ligne.",
                    "No approved teacher for this search yet. Try another language or online lessons.")}
                </div>
              ) : (
                <div className="space-y-4">{data.results.map((o) => <TeacherCard key={o.id} offer={o} />)}</div>
              )}
              {data.total > data.pageSize && (
                <div className="mt-6 flex justify-center gap-2">
                  <button className="btn-outline" disabled={page <= 1} onClick={() => update({ page: String(page - 1) })} aria-label={l("Page précédente", "Previous page")}><ChevronLeft className="h-4 w-4" /></button>
                  <span className="px-3 py-2 text-sm">{page} / {Math.ceil(data.total / data.pageSize)}</span>
                  <button className="btn-outline" disabled={page * data.pageSize >= data.total} onClick={() => update({ page: String(page + 1) })} aria-label={l("Page suivante", "Next page")}><ChevronRight className="h-4 w-4" /></button>
                </div>
              )}
            </>
          )}
        </section>
        )}
      </div>
    </>
  );
}

/** Approved languages of one teacher, shown on their public profile. */
export function ProLessons({ slug, isOwner }: { slug: string; isOwner: boolean }) {
  const { lang } = useI18n();
  const l = L(lang);
  const currency = useViewerCurrency();
  const [offers, setOffers] = useState<TeacherOffer[]>([]);
  useEffect(() => {
    api.get<{ results: TeacherOffer[] }>(`/lessons/teachers${qs({ pro: slug, currency, lang })}`).then((r) => setOffers(r.results)).catch(() => setOffers([]));
  }, [slug, currency, lang]);
  if (!offers.length) return null;
  return (
    <section className="card p-6">
      <h2 className="flex items-center gap-2 font-display font-bold text-lg text-ink"><GraduationCap className="h-5 w-5 text-gold-600" aria-hidden="true" />{l("Cours de langue", "Language lessons")}</h2>
      <ul className="mt-3 divide-y divide-slate-100">
        {offers.map((o) => (
          <li key={o.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
            <div className="space-y-1">
              <p className="flex flex-wrap items-center gap-2 font-medium text-ink">{o.language} <LevelBadge offer={o} /></p>
              <FormatList offer={o} />
              {o.highlights.length > 0 && (
                <p className="text-xs text-slate-600">{o.highlights.slice(0, 2).map((h) => `${h.question} ${formatAnswer(h, lang)}`).join(" · ")}</p>
              )}
            </div>
            <div className="flex items-center gap-4">
              <RatePerHour offer={o} />
              {!isOwner && <Link to={`/langues/reserver/${o.id}`} className="btn-primary">{l("Réserver", "Book")}</Link>}
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
