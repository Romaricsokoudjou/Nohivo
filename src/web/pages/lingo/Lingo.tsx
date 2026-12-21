import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { Link, NavLink, Outlet, useNavigate, useParams } from "react-router";
import {
  BadgeCheck, Bell, CalendarDays, CheckCircle2, ChevronRight, Clock, GraduationCap, Home, Menu, Play,
  Sparkles, Star, Upload, Video, Wallet,
} from "lucide-react";
import { Logo } from "../../components/Logo";
import { MobileMenu, type MenuItem } from "../../components/MobileMenu";
import { ScrollToTop } from "../../components/ScrollToTop";
import { InstallHint } from "../../components/InstallHint";
import { Avatar } from "../../components/ProCard";
import { Alert, Field, Spinner, Stars } from "../../components/ui";
import { api, ApiRequestError, fileUrl, formatMoney, qs } from "../../lib/api";
import { useAuth } from "../../lib/auth";
import { useI18n } from "../../lib/i18n";
import { L, useAction } from "../../lib/jobs";
import { lessonLabel, useTeachingLanguages, type LearnerLevel, type TeacherOffer } from "../../lib/lessons";
import { useAppInstallMetadata } from "../../lib/proApp";
import { useCities, useCountries } from "../../lib/ref";
import { FormatList, RatePerHour, useViewerCurrency } from "../lessons/Languages";
import { SPECIALTIES, specialtyLabel, TeacherSpacePage, type MyOffer } from "../lessons/TeacherSpace";

/**
 * NOHIVO LINGO (/lingo): the trainers' application only, with its own frame and icon: their profile, video and prices,
 * the lessons they receive, their wallet (Romaric, 2026-12-21 : « Nohivo lingo c'est uniquement l'interface des formateurs /
 * Les utilisateurs doivent acheter les Formation dans Nohivo »). Learners find a trainer and book in NOHIVO (/langues):
 * LingoHome and LingoTeacherPage are shown there, inside NOHIVO's frame.
 * The account, the wallet and the messages are the NOHIVO ones. No button leads to the other NOHIVO applications.
 */

const CEFR = ["A1", "A2", "B1", "B2", "C1", "C2"] as const;
type Cefr = (typeof CEFR)[number];
/** The learner levels a teacher accepts, shown with the CEFR scale. */
const CEFR_OF: Record<LearnerLevel, string> = { beginner: "A1", elementary: "A2", intermediate: "B1", upper_intermediate: "B2", advanced: "C1-C2" };
const levelOfCefr = (c: Cefr): LearnerLevel => (c === "A1" ? "beginner" : c === "A2" ? "elementary" : c === "B1" ? "intermediate" : c === "B2" ? "upper_intermediate" : "advanced");
const GOALS = ["studies_abroad", "work", "travel", "exam", "child", "immigration", "culture"] as const;
const GOAL_LABELS: Record<string, [string, string]> = {
  studies_abroad: ["Études à l'étranger", "Studying abroad"], work: ["Travail", "Work"], travel: ["Voyage", "Travel"], exam: ["Examen", "Exam"],
  child: ["Pour mon enfant", "For my child"], immigration: ["Immigration", "Immigration"], culture: ["Culture et plaisir", "Culture and fun"],
};

interface Learner { motherTongue: string | null; targetLanguage: string | null; level: Cefr | null; goalLevel: Cefr | null; goal: string | null; hoursPerWeek: number | null }
const LEARNER_KEY = "nohivo-lingo-learner";
function loadLocalLearner(): Learner | null {
  try {
    return JSON.parse(localStorage.getItem(LEARNER_KEY) ?? "null") as Learner | null;
  } catch {
    return null;
  }
}

const chip = (on: boolean) => `rounded-full px-3.5 py-2 text-sm font-semibold transition ${on ? "bg-brand-800 text-white" : "bg-white text-slate-700 ring-1 ring-slate-300 hover:ring-brand-400"}`;

/* ------------------------------------------------------------------ */
/* Frame                                                               */
/* ------------------------------------------------------------------ */

export function LingoLayout() {
  const { user, logout } = useAuth();
  const { lang } = useI18n();
  const l = L(lang);
  const navigate = useNavigate();
  useAppInstallMetadata("lingo", { fullPage: true });
  const [open, setOpen] = useState(false);
  const menuEntry = useRef(false);
  const openMenu = () => { window.history.pushState({ ...window.history.state, nohivoMenu: true }, ""); menuEntry.current = true; setOpen(true); };
  const closeMenu = useCallback(() => { setOpen(false); if (menuEntry.current) { menuEntry.current = false; window.history.back(); } }, []);
  const leaveMenu = useCallback(() => { menuEntry.current = false; setOpen(false); }, []);
  useEffect(() => {
    const onPop = () => { if (menuEntry.current) { menuEntry.current = false; setOpen(false); } };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);
  const items: MenuItem[] = [
    { to: "/lingo", label: l("Ma fiche de formateur", "My trainer profile"), icon: Home, end: true },
    { to: "/lingo/cours", label: l("Cours reçus", "Lessons received"), icon: CalendarDays },
    { to: "/lingo/portefeuille", label: l("Portefeuille", "Wallet"), icon: Wallet },
  ];
  const tab = ({ isActive }: { isActive: boolean }) => `flex flex-col items-center gap-0.5 px-3 py-1 text-[0.7rem] font-semibold ${isActive ? "text-gold-300" : "text-white/70"}`;
  return (
    <div className="min-h-screen bg-ivory pb-20 sm:pb-0">
      <ScrollToTop />
      <header className="sticky top-0 z-30 bg-[#0a281f] text-white" style={{ paddingTop: "env(safe-area-inset-top)" }}>
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-3 px-4">
          <Link to="/lingo" aria-label="NOHIVO LINGO"><Logo light lingo /></Link>
          <nav className="hidden items-center gap-6 text-sm font-semibold md:flex">
            <NavLink to="/lingo" end className={({ isActive }) => (isActive ? "text-gold-300" : "text-white/80 hover:text-gold-300")}>{l("Ma fiche", "My profile")}</NavLink>
            <NavLink to="/lingo/cours" className={({ isActive }) => (isActive ? "text-gold-300" : "text-white/80 hover:text-gold-300")}>{l("Cours reçus", "Lessons received")}</NavLink>
            <NavLink to="/lingo/portefeuille" className={({ isActive }) => (isActive ? "text-gold-300" : "text-white/80 hover:text-gold-300")}>{l("Portefeuille", "Wallet")}</NavLink>
          </nav>
          <div className="flex items-center gap-2">
            {user ? (
              <Link to="/lingo/notifications" className="rounded-full p-2 text-white/80 hover:bg-white/10" aria-label="Notifications"><Bell className="h-5 w-5" aria-hidden="true" /></Link>
            ) : (
              <Link to="/connexion?next=/lingo" className="rounded-full bg-gradient-to-b from-gold-300 to-gold-500 px-4 py-2 text-sm font-bold text-[#070a09]">{l("Se connecter", "Sign in")}</Link>
            )}
            <button className="rounded-full p-2 text-white hover:bg-white/10" onClick={openMenu} aria-label="Menu" aria-expanded={open}><Menu className="h-6 w-6" aria-hidden="true" /></button>
          </div>
        </div>
      </header>
      <MobileMenu open={open} items={items} onClose={closeMenu} onLeave={leaveMenu} signedIn={!!user} showRegister={!user} lingo always
        settingsPath="/lingo/parametres" accountPath="/lingo/compte"
        onLogout={async () => { leaveMenu(); await logout(); navigate("/lingo", { replace: true }); }} />
      <main className="mx-auto max-w-6xl px-4 py-6"><Outlet /></main>
      <nav className="fixed inset-x-0 bottom-0 z-30 flex justify-around border-t border-white/10 bg-[#0a281f] pt-2 sm:hidden"
        style={{ paddingBottom: "max(0.5rem, env(safe-area-inset-bottom))" }} aria-label="NOHIVO LINGO">
        <NavLink to="/lingo" end className={tab}><Home className="h-5 w-5" aria-hidden="true" />{l("Ma fiche", "Profile")}</NavLink>
        <NavLink to="/lingo/cours" className={tab}><CalendarDays className="h-5 w-5" aria-hidden="true" />{l("Cours reçus", "Lessons")}</NavLink>
        <NavLink to="/lingo/portefeuille" className={tab}><Wallet className="h-5 w-5" aria-hidden="true" />{l("Portefeuille", "Wallet")}</NavLink>
      </nav>
      <InstallHint app="lingo" />
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Home: the learner's language, level and goal, then the teachers     */
/* ------------------------------------------------------------------ */

function TeacherCard({ offer }: { offer: TeacherOffer }) {
  const { lang } = useI18n();
  const l = L(lang);
  const b = offer.badges;
  return (
    <Link to={`/langues/prof/${offer.id}`} className="card flex flex-col gap-3 p-4 hover:border-brand-300">
      <div className="flex gap-3">
        <Avatar name={offer.displayName} src={fileUrl(offer.avatarKey)} size="h-14 w-14" />
        <div className="min-w-0 flex-1">
          <p className="truncate font-semibold text-ink">{offer.displayName}</p>
          <p className="text-xs text-slate-600">
            {offer.isNative ? l("Natif", "Native") : `${l("Niveau", "Level")} ${offer.level}`} · {offer.country}
          </p>
          <div className="mt-1 flex flex-wrap gap-1">
            {b?.identity && <Badge>{l("Identité vérifiée", "ID verified")}</Badge>}
            {b?.video && <Badge>{l("Vidéo approuvée", "Video approved")}</Badge>}
            {b?.diploma && <Badge>{l("Diplôme vérifié", "Diploma verified")}</Badge>}
          </div>
        </div>
        {offer.hasVideo && <Play className="h-5 w-5 shrink-0 text-gold-600" aria-label={l("Vidéo", "Video")} />}
      </div>
      <div className="flex items-end justify-between gap-2">
        <span className="text-xs text-slate-600">
          {offer.ratingCount > 0 ? <span className="inline-flex items-center gap-1"><Star className="h-3.5 w-3.5 fill-gold-400 text-gold-400" aria-hidden="true" />{offer.ratingAvg.toFixed(1)} ({offer.ratingCount})</span> : l("Nouveau", "New")}
          {" · "}{offer.hoursGiven} h {l("données", "taught")}
        </span>
        <RatePerHour offer={offer} />
      </div>
    </Link>
  );
}

function Badge({ children }: { children: ReactNode }) {
  return <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-bold text-emerald-800"><BadgeCheck className="h-3 w-3" aria-hidden="true" />{children}</span>;
}

export function LingoHome() {
  const { lang } = useI18n();
  const l = L(lang);
  const { user } = useAuth();
  const languages = useTeachingLanguages();
  const viewerCurrency = useViewerCurrency();
  const [learner, setLearner] = useState<Learner>(() => loadLocalLearner() ?? { motherTongue: null, targetLanguage: null, level: null, goalLevel: null, goal: null, hoursPerWeek: null });
  const [filters, setFilters] = useState<{ native: "" | "1" | "0"; certified: boolean; specialty: string; explains: string; maxRate: string }>(
    { native: "", certified: false, specialty: "", explains: "", maxRate: "" });
  const [results, setResults] = useState<TeacherOffer[] | null>(null);
  const loaded = useRef(false);

  useEffect(() => {
    if (!user || loaded.current) return;
    loaded.current = true;
    api.get<{ learner: Learner | null }>("/me/lingo/learner").then((r) => r.learner && setLearner(r.learner)).catch(() => undefined);
  }, [user]);

  const save = (next: Learner) => {
    setLearner(next);
    try { localStorage.setItem(LEARNER_KEY, JSON.stringify(next)); } catch { /* private browsing */ }
    if (user) api.put("/me/lingo/learner", next).catch(() => undefined);
  };

  useEffect(() => {
    if (!learner.targetLanguage) { setResults(null); return; }
    setResults(null);
    const level = learner.level ? levelOfCefr(learner.level) : undefined;
    api.get<{ results: TeacherOffer[] }>(`/lessons/teachers${qs({
      language: learner.targetLanguage, level, lang, currency: viewerCurrency, native: filters.native || undefined,
      certified: filters.certified ? "1" : undefined, specialty: filters.specialty || undefined, explains: filters.explains || undefined,
      maxRate: filters.maxRate && viewerCurrency ? Number(filters.maxRate) * (["XAF", "XOF"].includes(viewerCurrency) ? 1 : 100) : undefined,
    })}`).then((r) => setResults(r.results)).catch(() => setResults([]));
  }, [learner.targetLanguage, learner.level, filters, lang, viewerCurrency]);

  const top = (languages ?? []).slice(0, 12);
  const target = languages?.find((x) => x.code === learner.targetLanguage);

  return (
    <div className="space-y-6">
      <section className="rounded-3xl bg-[#0a281f] px-5 py-6 text-white">
        <p className="font-display text-sm font-bold tracking-[0.14em] text-gold-300">{l("COURS DE LANGUE", "LANGUAGE LESSONS")}</p>
        <h1 className="mt-1 font-display text-3xl font-extrabold leading-tight">{l("Les langues nous rapprochent.", "Languages bring us closer.")}</h1>
        <p className="mt-2 text-white/80">{l("De vrais professeurs, partout dans le monde.", "Real teachers, all over the world.")}</p>
      </section>

      <section className="space-y-3">
        <h2 className="font-display text-xl font-bold text-ink">{l("Quelle langue voulez-vous apprendre ?", "Which language do you want to learn?")}</h2>
        <div className="flex flex-wrap gap-2">
          {top.map((x) => (
            <button key={x.code} type="button" className={chip(learner.targetLanguage === x.code)} aria-pressed={learner.targetLanguage === x.code}
              onClick={() => save({ ...learner, targetLanguage: x.code })}>{x.name}</button>
          ))}
          <select className="input w-auto" aria-label={l("Autre langue", "Other language")} value={top.some((x) => x.code === learner.targetLanguage) ? "" : learner.targetLanguage ?? ""}
            onChange={(e) => e.target.value && save({ ...learner, targetLanguage: e.target.value })}>
            <option value="">{l("Autre langue", "Other language")}</option>
            {(languages ?? []).slice(12).map((x) => <option key={x.code} value={x.code}>{x.name}</option>)}
          </select>
        </div>
        <div className="grid gap-3 sm:grid-cols-4">
          <Field label={l("Ma langue maternelle", "My mother tongue")}>
            <select className="input" value={learner.motherTongue ?? ""} onChange={(e) => save({ ...learner, motherTongue: e.target.value || null })}>
              <option value="">—</option>
              {(languages ?? []).map((x) => <option key={x.code} value={x.code}>{x.name}</option>)}
            </select>
          </Field>
          <Field label={l("Mon niveau", "My level")}>
            <select className="input" value={learner.level ?? ""} onChange={(e) => save({ ...learner, level: (e.target.value || null) as Cefr | null })}>
              <option value="">{l("Je ne sais pas", "I don't know")}</option>
              {CEFR.map((c) => <option key={c} value={c}>{c} · {lessonLabel(levelOfCefr(c), lang)}</option>)}
            </select>
          </Field>
          <Field label={l("Niveau visé", "Target level")}>
            <select className="input" value={learner.goalLevel ?? ""} onChange={(e) => save({ ...learner, goalLevel: (e.target.value || null) as Cefr | null })}>
              <option value="">—</option>
              {CEFR.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
          </Field>
          <Field label={l("Heures par semaine", "Hours per week")}>
            <input type="number" min={1} max={40} className="input" value={learner.hoursPerWeek ?? ""}
              onChange={(e) => save({ ...learner, hoursPerWeek: e.target.value ? Math.min(40, Math.max(1, Number(e.target.value))) : null })} />
          </Field>
        </div>
        <div className="flex flex-wrap gap-2">
          {GOALS.map((g) => (
            <button key={g} type="button" className={chip(learner.goal === g)} aria-pressed={learner.goal === g}
              onClick={() => save({ ...learner, goal: learner.goal === g ? null : g })}>{lang === "en" ? GOAL_LABELS[g][1] : GOAL_LABELS[g][0]}</button>
          ))}
        </div>
      </section>

      {learner.targetLanguage && (
        <section className="space-y-3">
          <h2 className="font-display text-xl font-bold text-ink">{l("Professeurs de", "Teachers of")} {target?.name ?? ""}</h2>
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" className={chip(filters.native === "1")} onClick={() => setFilters({ ...filters, native: filters.native === "1" ? "" : "1" })}>{l("Natifs", "Native")}</button>
            <button type="button" className={chip(filters.native === "0")} onClick={() => setFilters({ ...filters, native: filters.native === "0" ? "" : "0" })}>{l("Non natifs", "Non-native")}</button>
            <button type="button" className={chip(filters.certified)} onClick={() => setFilters({ ...filters, certified: !filters.certified })}>{l("Certifiés", "Certified")}</button>
            <select className="input w-auto" aria-label={l("Spécialité", "Specialty")} value={filters.specialty} onChange={(e) => setFilters({ ...filters, specialty: e.target.value })}>
              <option value="">{l("Tous les cours", "All lessons")}</option>
              {SPECIALTIES.map((k) => <option key={k} value={k}>{specialtyLabel(k, lang)}</option>)}
            </select>
            <select className="input w-auto" aria-label={l("Explique en", "Explains in")} value={filters.explains} onChange={(e) => setFilters({ ...filters, explains: e.target.value })}>
              <option value="">{l("Explique en : toutes", "Explains in: any")}</option>
              {(languages ?? []).map((x) => <option key={x.code} value={x.code}>{l("Explique en", "Explains in")} {x.name.toLowerCase()}</option>)}
            </select>
            {viewerCurrency && (
              <input type="number" min={1} className="input w-40" placeholder={`${l("Budget max", "Max budget")} (${viewerCurrency})`} aria-label={l("Budget maximum par heure", "Maximum budget per hour")}
                value={filters.maxRate} onChange={(e) => setFilters({ ...filters, maxRate: e.target.value })} />
            )}
          </div>
          {results === null ? <Spinner /> : results.length === 0 ? (
            <p className="rounded-2xl bg-white p-6 text-center text-slate-600">{l("Aucun professeur pour le moment avec ces choix.", "No teacher yet with these choices.")}</p>
          ) : (
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{results.map((o) => <TeacherCard key={o.id} offer={o} />)}</div>
          )}
        </section>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Public profile of a teacher                                         */
/* ------------------------------------------------------------------ */

export function LingoTeacherPage() {
  const { offerId } = useParams();
  const { lang, errorText } = useI18n();
  const l = L(lang);
  const { user } = useAuth();
  const currency = useViewerCurrency();
  const languages = useTeachingLanguages();
  const [offer, setOffer] = useState<TeacherOffer | null>(null);
  const [error, setError] = useState("");
  const [ownProId, setOwnProId] = useState<string | null>(null);
  useEffect(() => {
    if (user) api.get<{ teacher: { proId: string } | null }>("/me/lingo/teacher").then((r) => setOwnProId(r.teacher?.proId ?? null)).catch(() => undefined);
  }, [user]);
  useEffect(() => {
    api.get<{ offer: TeacherOffer }>(`/lessons/offers/${offerId}${qs({ lang, currency })}`).then((r) => setOffer(r.offer)).catch((e) => setError(errorText(e.code)));
  }, [offerId, lang, currency, errorText]);
  const nameOf = (code: string | null | undefined) => (code ? languages?.find((x) => x.code === code)?.name ?? code : "");
  if (error) return <Alert>{error}</Alert>;
  if (!offer) return <Spinner />;
  const b = offer.badges;
  const stats: [string, string][] = [
    [`${offer.hoursGiven} h`, l("de cours donnés", "taught")],
    [`${offer.hoursSold ?? 0} h`, l("de cours vendus", "sold")],
    [String(offer.studentsTrained ?? 0), l("élèves formés", "learners taught")],
    [String(offer.activeStudents ?? 0), l("élèves actifs", "active learners")],
  ];
  if (offer.cancellationRate !== null && offer.cancellationRate !== undefined) stats.push([`${offer.cancellationRate} %`, l("d'annulations", "cancellations")]);
  if (offer.memberSince) stats.push([new Date(offer.memberSince).toLocaleDateString(lang === "en" ? "en-GB" : "fr-FR", { month: "short", year: "numeric" }), l("sur NOHIVO", "on NOHIVO")]);
  const isOwner = !!user && offer.proId === ownProId;
  return (
    <div className="mx-auto max-w-3xl space-y-5">
      {offer.hasVideo && (
        <video className="aspect-video w-full rounded-3xl bg-black" controls preload="metadata" playsInline src={`/api/v1/lingo/offers/${offer.id}/video`}>
          {l("Vidéo de présentation", "Presentation video")}
        </video>
      )}
      <section className="card space-y-3 p-5">
        <div className="flex items-center gap-4">
          <Avatar name={offer.displayName} src={fileUrl(offer.avatarKey)} size="h-16 w-16" />
          <div className="min-w-0">
            <h1 className="font-display text-2xl font-extrabold text-ink">{offer.displayName}</h1>
            <p className="text-sm text-slate-600">
              {offer.language} · {offer.isNative ? l("natif", "native") : `${l("niveau", "level")} ${offer.level}`} · {offer.country}
            </p>
            {offer.ratingCount > 0 && <span className="inline-flex items-center gap-1 text-sm"><Stars value={offer.ratingAvg} />{offer.ratingAvg.toFixed(1)} ({offer.ratingCount})</span>}
          </div>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {b?.identity && <Badge>{l("Identité vérifiée", "ID verified")}</Badge>}
          {b?.language && <Badge>{l("Langue vérifiée", "Language verified")}</Badge>}
          {b?.diploma && <Badge>{l("Diplôme vérifié", "Diploma verified")}</Badge>}
          {b?.video && <Badge>{l("Vidéo approuvée", "Video approved")}</Badge>}
          {b?.experienced && <Badge>{l("Professeur expérimenté", "Experienced teacher")}</Badge>}
        </div>
        <dl className="grid gap-1 text-sm text-slate-700">
          {offer.motherTongue && <div><dt className="inline font-semibold">{l("Langue maternelle : ", "Mother tongue: ")}</dt><dd className="inline">{nameOf(offer.motherTongue)}</dd></div>}
          {!!offer.explainsIn?.length && <div><dt className="inline font-semibold">{l("Explique en : ", "Explains in: ")}</dt><dd className="inline">{offer.explainsIn.map(nameOf).join(", ")}</dd></div>}
          {!!offer.spoken?.length && <div><dt className="inline font-semibold">{l("Parle aussi : ", "Also speaks: ")}</dt><dd className="inline">{offer.spoken.map((s) => `${nameOf(s.code)} ${s.level}`).join(", ")}</dd></div>}
          <div><dt className="inline font-semibold">{l("Niveaux acceptés : ", "Levels accepted: ")}</dt><dd className="inline">{offer.levelsTaught.map((v) => CEFR_OF[v]).join(", ")}</dd></div>
        </dl>
        {!!offer.specialties?.length && <div className="flex flex-wrap gap-1.5">{offer.specialties.map((k) => <span key={k} className="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-semibold text-slate-700">{specialtyLabel(k, lang)}</span>)}</div>}
        <FormatList offer={offer} />
        {offer.description && <p className="whitespace-pre-line text-slate-700">{offer.description}</p>}
      </section>
      <section className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        {stats.map(([v, label]) => (
          <div key={label} className="rounded-2xl border border-slate-200 bg-white p-3 text-center">
            <p className="font-display text-xl font-extrabold text-ink">{v}</p><p className="text-xs text-slate-500">{label}</p>
          </div>
        ))}
      </section>
      {offer.recentReviews.length > 0 && (
        <section className="card space-y-3 p-5">
          <h2 className="font-semibold text-ink">{l("Avis d'élèves", "Learners' reviews")}</h2>
          {offer.recentReviews.map((r, i) => (
            <div key={i} className="border-t border-slate-100 pt-2 first:border-0 first:pt-0">
              <p className="flex items-center gap-2 text-sm font-semibold"><Stars value={r.rating} />{r.author}</p>
              {r.comment && <p className="text-sm text-slate-700">{r.comment}</p>}
            </div>
          ))}
        </section>
      )}
      {!isOwner && (
        <div className="sticky bottom-20 sm:bottom-4">
          <Link to={`/langues/reserver/${offer.id}`} className="btn-primary w-full justify-between">
            {l("Réserver", "Book")}<span className="inline-flex items-center gap-1"><RatePerHour offer={offer} /><ChevronRight className="h-4 w-4" aria-hidden="true" /></span>
          </Link>
        </div>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Teacher space: languages, video and suggested rate                  */
/* ------------------------------------------------------------------ */

interface Me { proId: string; displayName: string; cityId: string; bio: string | null; motherTongue: string | null; spoken: { code: string; level: Cefr }[]; explainsIn: string[] }

function TeacherLanguages({ me, onSaved }: { me: Me | null; onSaved: () => void }) {
  const { lang } = useI18n();
  const l = L(lang);
  const { user } = useAuth();
  const languages = useTeachingLanguages();
  const countries = useCountries();
  const [country, setCountry] = useState(user?.countryCode ?? "CM");
  const cities = useCities(me ? null : country);
  const { msg, busy, run } = useAction();
  const [form, setForm] = useState({
    displayName: me?.displayName ?? [user?.firstName, user?.lastName].filter(Boolean).join(" "),
    cityId: me?.cityId ?? "",
    motherTongue: me?.motherTongue ?? "",
    spoken: me?.spoken ?? ([] as { code: string; level: Cefr }[]),
    explainsIn: me?.explainsIn ?? ([] as string[]),
  });
  const [extra, setExtra] = useState({ code: "", level: "B2" as Cefr });
  const submit = (e: FormEvent) => {
    e.preventDefault();
    run(async () => {
      await api.put("/me/lingo/teacher", {
        ...(me ? {} : { displayName: form.displayName, cityId: form.cityId }),
        motherTongue: form.motherTongue, spoken: form.spoken, explainsIn: form.explainsIn,
      });
      onSaved();
    }, l("Enregistré.", "Saved."));
  };
  const nameOf = (code: string) => languages?.find((x) => x.code === code)?.name ?? code;
  return (
    <form onSubmit={submit} className="card space-y-4 p-5">
      <h2 className="font-display text-xl font-bold text-ink">{l("Vos langues", "Your languages")}</h2>
      {msg && <Alert kind={msg.kind}>{msg.text}</Alert>}
      {!me && (
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label={l("Nom affiché aux élèves", "Name shown to learners")}>
            <input className="input" required minLength={2} maxLength={160} value={form.displayName} onChange={(e) => setForm({ ...form, displayName: e.target.value })} />
          </Field>
          <Field label={l("Pays", "Country")}>
            <select className="input" value={country} onChange={(e) => { setCountry(e.target.value); setForm({ ...form, cityId: "" }); }}>
              {countries.map((c) => <option key={c.code} value={c.code}>{c.name}</option>)}
            </select>
          </Field>
          <Field label={l("Ville", "City")}>
            <select className="input" required value={form.cityId} onChange={(e) => setForm({ ...form, cityId: e.target.value })}>
              <option value="">—</option>
              {cities.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </Field>
        </div>
      )}
      <Field label={l("Langue maternelle", "Mother tongue")}>
        <select className="input" required value={form.motherTongue} onChange={(e) => setForm({ ...form, motherTongue: e.target.value })}>
          <option value="">—</option>
          {(languages ?? []).map((x) => <option key={x.code} value={x.code}>{x.name}</option>)}
        </select>
      </Field>
      <fieldset className="space-y-2">
        <legend className="label">{l("Autres langues que vous parlez", "Other languages you speak")}</legend>
        <div className="flex flex-wrap gap-2">
          {form.spoken.map((s) => (
            <button type="button" key={s.code} className={chip(true)} onClick={() => setForm({ ...form, spoken: form.spoken.filter((x) => x.code !== s.code) })}
              aria-label={`${l("Retirer", "Remove")} ${nameOf(s.code)}`}>{nameOf(s.code)} {s.level} ×</button>
          ))}
        </div>
        <div className="flex flex-wrap gap-2">
          <select className="input w-auto" value={extra.code} onChange={(e) => setExtra({ ...extra, code: e.target.value })} aria-label={l("Langue", "Language")}>
            <option value="">{l("Ajouter une langue", "Add a language")}</option>
            {(languages ?? []).filter((x) => x.code !== form.motherTongue && !form.spoken.some((s) => s.code === x.code)).map((x) => <option key={x.code} value={x.code}>{x.name}</option>)}
          </select>
          <select className="input w-auto" value={extra.level} onChange={(e) => setExtra({ ...extra, level: e.target.value as Cefr })} aria-label={l("Niveau", "Level")}>
            {CEFR.map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
          <button type="button" className="btn-outline" disabled={!extra.code} onClick={() => { setForm({ ...form, spoken: [...form.spoken, extra] }); setExtra({ code: "", level: "B2" }); }}>{l("Ajouter", "Add")}</button>
        </div>
      </fieldset>
      <fieldset>
        <legend className="label">{l("Langues dans lesquelles vous expliquez vos cours", "Languages you explain your lessons in")}</legend>
        <div className="flex flex-wrap gap-2 pt-1">
          {[form.motherTongue, ...form.spoken.map((s) => s.code)].filter(Boolean).map((code) => {
            const on = form.explainsIn.includes(code);
            return <button type="button" key={code} className={chip(on)} aria-pressed={on}
              onClick={() => setForm({ ...form, explainsIn: on ? form.explainsIn.filter((x) => x !== code) : [...form.explainsIn, code] })}>{nameOf(code)}</button>;
          })}
        </div>
      </fieldset>
      <button className="btn-primary" disabled={busy || !form.motherTongue || !form.explainsIn.length}>{l("Enregistrer", "Save")}</button>
    </form>
  );
}

interface Advice { source: "market" | "default"; teachers: number; currency: string; split: { platformBp: number; referrerBp: number };
  bands: Record<"start" | "average" | "premium", [number | null, number | null]> }

function PriceAdvice({ offer }: { offer: MyOffer }) {
  const { lang } = useI18n();
  const l = L(lang);
  const [a, setA] = useState<Advice | null>(null);
  useEffect(() => {
    api.get<Advice>(`/lingo/price-advice${qs({ language: offer.languageCode, currency: offer.currency })}`).then(setA).catch(() => setA(null));
  }, [offer.languageCode, offer.currency]);
  if (!a) return null;
  const money = (v: number | null) => (v === null ? "—" : formatMoney(Math.round(v), offer.currency, lang));
  const price = offer.hourlyRateMinor;
  const nohivo = Math.floor((price * a.split.platformBp) / 10000);
  const sponsor = Math.floor((price * a.split.referrerBp) / 10000);
  const rows: [string, [number | null, number | null]][] = [
    [l("Pour bien démarrer", "To get started"), a.bands.start],
    [a.source === "market" ? l("Tarifs courants sur LINGO", "Usual rates on LINGO") : l("Tarif moyen", "Average rate"), a.bands.average],
    [l("Premium (expérience, avis)", "Premium (experience, reviews)"), a.bands.premium],
  ];
  return (
    <section className="grid gap-3 sm:grid-cols-2">
      <div className="rounded-2xl border border-slate-200 bg-white p-4">
        <h3 className="flex items-center gap-2 font-semibold text-ink"><Sparkles className="h-4 w-4 text-gold-600" aria-hidden="true" />{l("Tarif conseillé", "Suggested rate")}</h3>
        <dl className="mt-2 space-y-1 text-sm">
          {rows.map(([label, [x, y]]) => <div key={label} className="flex justify-between gap-2"><dt className="text-slate-600">{label}</dt><dd className="font-semibold">{money(x)} – {money(y)}</dd></div>)}
        </dl>
        <p className="mt-2 text-xs text-slate-500">{a.source === "market"
          ? l(`Calculé avec les tarifs de ${a.teachers} professeurs de cette langue sur LINGO.`, `Based on the rates of ${a.teachers} teachers of this language on LINGO.`)
          : l("Repères de départ, en attendant assez de professeurs de cette langue sur LINGO.", "Starting points, until LINGO has enough teachers of this language.")}</p>
      </div>
      <div className="rounded-2xl border border-slate-200 bg-white p-4">
        <h3 className="font-semibold text-ink">{l("Pour 1 heure à votre tarif", "For 1 hour at your rate")}</h3>
        <dl className="mt-2 space-y-1 text-sm">
          <div className="flex justify-between"><dt className="text-slate-600">{l("Payé par l'élève", "Paid by the learner")}</dt><dd>{money(price)}</dd></div>
          <div className="flex justify-between"><dt className="text-slate-600">NOHIVO ({a.split.platformBp / 100} %)</dt><dd>− {money(nohivo)}</dd></div>
          <div className="flex justify-between"><dt className="text-slate-600">{l("Parrain", "Sponsor")} ({a.split.referrerBp / 100} %)</dt><dd>− {money(sponsor)}</dd></div>
          <div className="flex justify-between border-t border-slate-100 pt-1 font-bold"><dt>{l("Pour vous", "For you")}</dt><dd>{money(price - nohivo - sponsor)}</dd></div>
        </dl>
        <p className="mt-2 text-xs text-slate-500">{l("Sans parrain, sa part reste à NOHIVO.", "Without a sponsor, the sponsor's share stays with NOHIVO.")}</p>
      </div>
    </section>
  );
}

interface ScriptMinute { minute: number; title: { fr: string; en: string }; howTo: { fr: string; en: string }; lines: string[]; english: string[] }

function videoSeconds(file: File) {
  return new Promise<number>((resolve, reject) => {
    const v = document.createElement("video");
    v.preload = "metadata";
    v.onloadedmetadata = () => { URL.revokeObjectURL(v.src); resolve(v.duration); };
    v.onerror = () => reject(new Error("video"));
    v.src = URL.createObjectURL(file);
  });
}

function VideoBox({ offer, reload }: { offer: MyOffer; reload: () => void }) {
  const { lang, errorText } = useI18n();
  const l = L(lang);
  const [script, setScript] = useState<ScriptMinute[] | null>(null);
  const [showScript, setShowScript] = useState(false);
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState("");
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (!showScript || script) return;
    api.get<{ script: ScriptMinute[] }>(`/me/lingo/script${qs({ language: offer.languageCode })}`).then((r) => setScript(r.script)).catch(() => setScript([]));
  }, [showScript, script, offer.languageCode]);

  const upload = async (file: File) => {
    setError("");
    let seconds = 0;
    try { seconds = await videoSeconds(file); } catch { setError(l("Cette vidéo ne peut pas être lue.", "This video cannot be read.")); return; }
    if (seconds < 240 || seconds > 420) { setError(l("La vidéo doit durer environ 5 minutes (entre 4 et 7 minutes).", "The video must last about 5 minutes (between 4 and 7 minutes).")); return; }
    try {
      setProgress(0);
      const start = await api.post<{ key: string; uploadId: string; partSize: number }>(`/me/lingo/offers/${offer.id}/video/start`, { size: file.size, seconds, type: file.type || "video/mp4" });
      const parts: { partNumber: number; etag: string }[] = [];
      const count = Math.ceil(file.size / start.partSize);
      for (let i = 0; i < count; i++) {
        const blob = file.slice(i * start.partSize, Math.min(file.size, (i + 1) * start.partSize));
        const res = await fetch(`/api/v1/me/lingo/offers/${offer.id}/video/part${qs({ key: start.key, uploadId: start.uploadId, part: i + 1 })}`,
          { method: "PUT", body: blob, credentials: "same-origin", headers: { "Content-Type": "application/octet-stream" } });
        const data = await res.json().catch(() => null);
        if (!res.ok) throw new ApiRequestError(res.status, data?.error ?? "request_failed");
        parts.push(data);
        setProgress(Math.round(((i + 1) / count) * 100));
      }
      await api.post(`/me/lingo/offers/${offer.id}/video/complete`, { key: start.key, uploadId: start.uploadId, parts });
      setProgress(null);
      reload();
    } catch (e) {
      setProgress(null);
      setError(e instanceof ApiRequestError ? errorText(e.code) : errorText("unknown"));
    }
  };

  const status = offer.videoStatus ?? "none";
  return (
    <section className="space-y-3 rounded-2xl border border-gold-200 bg-gold-50/40 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="flex items-center gap-2 font-semibold text-ink"><Video className="h-5 w-5 text-gold-600" aria-hidden="true" />{l("Vidéo de présentation · 5 minutes", "Presentation video · 5 minutes")}</h3>
        <span className={`badge ${status === "approved" ? "bg-emerald-50 text-emerald-800" : status === "pending" ? "bg-amber-50 text-amber-800" : status === "rejected" ? "bg-red-50 text-red-700" : "bg-slate-100 text-slate-700"}`}>
          {{ none: l("À filmer", "To film"), uploading: l("Envoi interrompu", "Upload interrupted"), pending: l("En vérification", "Under review"), approved: l("Approuvée", "Approved"), rejected: l("À refaire", "To redo") }[status]}
        </span>
      </div>
      {status === "rejected" && offer.videoNote && <Alert>{offer.videoNote}</Alert>}
      <ul className="grid gap-1 text-sm text-slate-700 sm:grid-cols-2">
        {[l("Debout, face à la caméra", "Standing, facing the camera"), l("Visible de la tête aux pieds, à 1,5 m au moins", "Visible head to toe, at least 1.5 m away"),
          l("Fond propre et rangé, bonne lumière, son clair", "Clean, tidy background, good light, clear sound"), l(`En ${offer.language.toLowerCase()}, sans lire un texte`, `In ${offer.language}, without reading a text`)]
          .map((x) => <li key={x} className="flex items-start gap-1.5"><CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" aria-hidden="true" />{x}</li>)}
      </ul>
      <button type="button" className="text-sm font-semibold text-brand-700" onClick={() => setShowScript(!showScript)}>
        {showScript ? l("Masquer le déroulé", "Hide the outline") : l("Voir le déroulé minute par minute", "See the minute-by-minute outline")}
      </button>
      {showScript && (script === null ? <Spinner /> : (
        <ol className="space-y-2">
          {script.map((m) => (
            <li key={m.minute} className="rounded-xl bg-white p-3 text-sm">
              <p className="font-semibold text-ink"><Clock className="mr-1 inline h-4 w-4 text-gold-600" aria-hidden="true" />{l("Minute", "Minute")} {m.minute} · {lang === "en" ? m.title.en : m.title.fr}</p>
              <p className="text-slate-600">{lang === "en" ? m.howTo.en : m.howTo.fr}</p>
              <ul className="mt-1 space-y-0.5">{m.lines.map((x, i) => <li key={i}><span className="font-medium">« {x} »</span>{x !== m.english[i] && <span className="text-xs text-slate-500"> · {m.english[i]}</span>}</li>)}</ul>
            </li>
          ))}
        </ol>
      ))}
      {error && <Alert>{error}</Alert>}
      {!offer.videoStorage ? (
        <p className="rounded-xl bg-white p-3 text-sm text-slate-600">{l("L'envoi des vidéos ouvre bientôt. Préparez la vôtre avec le déroulé : votre dossier peut déjà être envoyé.", "Video upload opens soon. Prepare yours with the outline: you can already send your file.")}</p>
      ) : progress !== null ? (
        <div className="space-y-1">
          <div className="h-2 overflow-hidden rounded-full bg-slate-200"><div className="h-full bg-brand-700" style={{ width: `${progress}%` }} /></div>
          <p className="text-xs text-slate-600">{l("Envoi", "Uploading")} {progress} %</p>
        </div>
      ) : (
        <>
          <input ref={input} type="file" accept="video/*" capture="user" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) void upload(f); }} />
          <button type="button" className="btn-primary" onClick={() => input.current?.click()}>
            <Upload className="h-4 w-4" aria-hidden="true" />{status === "none" ? l("Filmer ou envoyer ma vidéo", "Film or send my video") : l("Remplacer ma vidéo", "Replace my video")}
          </button>
        </>
      )}
      {(status === "pending" || status === "approved") && (
        <video className="aspect-video w-full rounded-xl bg-black" controls preload="metadata" playsInline src={`/api/v1/me/lingo/offers/${offer.id}/video`} />
      )}
    </section>
  );
}

export function LingoTeach() {
  const { lang } = useI18n();
  const l = L(lang);
  const { user, loading } = useAuth();
  const [me, setMe] = useState<Me | null | undefined>(undefined);
  const [version, setVersion] = useState(0);
  const load = useCallback(() => {
    if (!user) return;
    api.get<{ teacher: Me | null }>("/me/lingo/teacher").then((r) => setMe(r.teacher)).catch(() => setMe(null));
  }, [user]);
  useEffect(load, [load]);
  if (loading) return <Spinner />;
  if (!user) {
    return (
      <div className="mx-auto max-w-lg space-y-4 py-8 text-center">
        <GraduationCap className="mx-auto h-12 w-12 text-gold-500" aria-hidden="true" />
        <h1 className="font-display text-3xl font-extrabold">{l("Enseignez votre langue", "Teach your language")}</h1>
        <p className="text-slate-600">{l("Natif ou non natif, partout dans le monde. Vous fixez votre tarif, vous gardez 85 %.", "Native or not, anywhere in the world. You set your rate, you keep 85%.")}</p>
        <Link to="/connexion?next=/lingo" className="btn-primary inline-flex">{l("Se connecter", "Sign in")}</Link>
      </div>
    );
  }
  if (me === undefined) return <Spinner />;
  const ready = !!me?.motherTongue && !!me.explainsIn.length;
  return (
    <TeacherSpacePage key={version} lingo={{
      ready,
      header: (
        <div className="space-y-4">
          <h1 className="font-display text-3xl font-extrabold text-ink">{l("Enseigner sur NOHIVO LINGO", "Teach on NOHIVO LINGO")}</h1>
          <TeacherLanguages me={me} onSaved={() => { load(); setVersion((v) => v + 1); }} />
        </div>
      ),
      extras: (offer, reload) => (
        <div className="space-y-4">
          <VideoBox offer={offer} reload={reload} />
          <PriceAdvice offer={offer} />
        </div>
      ),
    }} />
  );
}
