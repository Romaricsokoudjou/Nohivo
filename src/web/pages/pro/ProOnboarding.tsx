import { DeviceFields, deviceComplete } from "../../components/DeviceFields";
import { RefereeForm } from "../../components/RefereeForm";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { businessSpace, isBusinessKind } from "../../lib/business";
import { Link, Navigate, useNavigate, useSearchParams } from "react-router";
import {
  ArrowLeft, ArrowRight, BadgeCheck, Briefcase, Building2, Camera, Check, Circle, Clock, FileText, Hammer, Hourglass, MapPin,
  Plus, Search, ShieldCheck, Trash2, Upload, UserRound, Wrench,
} from "lucide-react";
import { Turnstile } from "../../components/Turnstile";
import { DocumentSheet } from "../../components/DocumentSheet";
import { Alert, Field, PasswordInput, Spinner } from "../../components/ui";
import { isClientApp } from "../../lib/space";
import { PRO_SIGNUP_PATH } from "../../lib/platform";
import { EmailCodeStep, normalizeMemberId, useIntermediary, type PendingCheck } from "../Auth";
import { storedReferral } from "../../lib/referral";
import { api, ApiRequestError, fileUrl, toMinor } from "../../lib/api";
import { useAuth } from "../../lib/auth";
import { useI18n } from "../../lib/i18n";
import { nameHint, useNameRules } from "../../lib/names";
import { ITEM_STEP, itemLabel, MAX_TRADES, ONBOARDING_STEPS, type OnboardingStep, type ProFileChecklist } from "../../lib/proFile";
import { useCatalog, useCities, useCountries, flag } from "../../lib/ref";
import { SpokenLanguagesPicker } from "../../components/ProFields";
import { ServiceRows, useServiceRows, type ServicePrice } from "../../components/ProServices";

interface ProData {
  profile: null | {
    id: string; slug: string; displayName: string; kind: string; headline: string | null; bio: string | null;
    yearsExperience: number | null; cityId: string; countryCode: string; workshopAddress: string | null;
    lat: number | null; lng: number | null; travelRadiusKm: number; offersHomeService: boolean; offersWorkshopService: boolean;
    publicPhone: string | null; verificationStatus: "draft" | "pending" | "in_review" | "approved" | "rejected"; published: boolean;
    neighborhood: string | null; spokenLanguages: string[];
    refereeName?: string | null; refereePhone?: string | null; refereeEmail?: string | null;
    deviceImei?: string | null; deviceSerial?: string | null;
  };
  account?: { birthDate: string | null; phone: string | null; phoneVerifiedAt: string | null };
  trades?: { tradeId: string; isPrimary: boolean }[];
  availability?: { weekday: number; start: string; end: string }[];
  prices?: ServicePrice[];
  photos?: { id: string; objectKey: string; caption: string | null }[];
  documents?: { id: string; kind: string; fileName: string; status: string; reviewNote: string | null }[];
}

type ProfileForm = {
  displayName: string; kind: string; headline: string; bio: string; yearsExperience: string;
  countryCode: string; cityId: string; workshopAddress: string; lat: number | null; lng: number | null;
  travelRadiusKm: number; offersHomeService: boolean; offersWorkshopService: boolean; publicPhone: string;
  neighborhood: string; spokenLanguages: string[]; birthDate: string; deviceImei: string; deviceSerial: string;
};

function useL() {
  const { lang } = useI18n();
  return { lang, l: (fr: string, en: string) => (lang === "en" ? en : fr) };
}

function useErrors() {
  const { errorText } = useI18n();
  return useCallback((e: unknown) => {
    const err = e as ApiRequestError;
    if (err?.issues?.length) return err.issues.map((i) => i.message).join(" ");
    return errorText(err?.code ?? "unknown");
  }, [errorText]);
}

/* ------------------------------------------------------------------ */
/* Wizard frame                                                        */
/* ------------------------------------------------------------------ */

export function StepFrame({
  icon: Icon, title, intro, children, onBack, onNext, nextLabel, busy, error, skip,
}: {
  icon: typeof Wrench; title: string; intro?: string; children: React.ReactNode;
  onBack?: () => void; onNext?: () => void; nextLabel?: string; busy?: boolean; error?: string;
  skip?: { label: string; onClick: () => void };
}) {
  const { l } = useL();
  return (
    <section className="card p-6 sm:p-8">
      <div className="flex items-start gap-4">
        <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-brand-800 text-gold-300">
          <Icon className="h-6 w-6" aria-hidden="true" />
        </span>
        <div>
          <h1 className="font-display text-2xl font-bold text-ink sm:text-3xl">{title}</h1>
          {intro && <p className="mt-1 text-slate-600">{intro}</p>}
        </div>
      </div>
      <div className="mt-6 space-y-5">{children}</div>
      {error && <div className="mt-5"><Alert>{error}</Alert></div>}
      <div className="mt-8 flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-5">
        {onBack ? (
          <button type="button" className="btn-outline" onClick={onBack} disabled={busy}>
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />{l("Retour", "Back")}
          </button>
        ) : <span />}
        <div className="flex flex-wrap items-center gap-3">
          {skip && <button type="button" className="text-sm font-semibold text-slate-500 underline-offset-4 hover:underline" onClick={skip.onClick} disabled={busy}>{skip.label}</button>}
          {onNext && (
            <button type="button" className="btn-primary px-6" onClick={onNext} disabled={busy}>
              {nextLabel ?? l("Continuer", "Continue")}<ArrowRight className="h-4 w-4" aria-hidden="true" />
            </button>
          )}
        </div>
      </div>
    </section>
  );
}

export function Choice({ checked, onClick, children }: { checked: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={checked}
      className={`flex w-full items-center gap-3 rounded-xl border p-4 text-left text-sm font-semibold transition ${checked ? "border-brand-700 bg-brand-50 text-brand-800" : "border-slate-300 hover:border-brand-400"}`}
    >
      <span className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full border ${checked ? "border-brand-700 bg-brand-700 text-white" : "border-slate-300"}`}>
        {checked && <Check className="h-3.5 w-3.5" aria-hidden="true" />}
      </span>
      <span className="min-w-0">{children}</span>
    </button>
  );
}

/* ------------------------------------------------------------------ */
/* Step: account                                                       */
/* ------------------------------------------------------------------ */

export function AccountStep({ onDone, onBack, accountType = "pro" }: { onDone: () => void; onBack: () => void; accountType?: "pro" | "client" }) {
  const { l, lang } = useL();
  const describe = useErrors();
  const { setUser } = useAuth();
  const countries = useCountries();
  const [searchParams] = useSearchParams();
  const [form, setForm] = useState({
    firstName: "", lastName: "", email: "", password: "", countryCode: "CM", cityId: "",
    intermediary: normalizeMemberId(searchParams.get("parrain") ?? storedReferral()),
  });
  const intermediary = useIntermediary(form.intermediary);
  const cities = useCities(form.countryCode);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [pending, setPending] = useState<PendingCheck | null>(null);

  useEffect(() => {
    if (cities.length && !cities.some((c) => c.id === form.cityId)) {
      setForm((f) => ({ ...f, cityId: (cities.find((c) => c.slug === "douala") ?? cities[0]).id }));
    }
  }, [cities]); // eslint-disable-line react-hooks/exhaustive-deps

  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setForm({ ...form, [k]: e.target.value });

  const submit = async () => {
    setError("");
    if (!form.firstName.trim() || !form.lastName.trim()) return setError(l("Indiquez votre prénom et votre nom.", "Enter your first and last name."));
    if (intermediary.state !== "found") return setError(l("Indiquez l'identifiant d'un membre NOHIVO actif comme intermédiaire.", "Enter the identifier of an active NOHIVO member as intermediary."));
    if (!/^\S+@\S+\.\S+$/.test(form.email.trim())) return setError(l("Indiquez votre adresse e-mail : vous recevrez un code pour la confirmer.", "Enter your e-mail address: you will receive a code to confirm it."));
    if (form.password.length < 8) return setError(l("Le mot de passe doit contenir au moins 8 caractères.", "The password needs at least 8 characters."));
    setBusy(true);
    try {
      const r = await api.post<{ email: string; mailSent: boolean; devCode?: string }>("/auth/register", {
        firstName: form.firstName, lastName: form.lastName, email: form.email.trim(),
        intermediary: normalizeMemberId(form.intermediary),
        password: form.password, countryCode: form.countryCode, cityId: form.cityId || undefined, language: lang, accountType,
      });
      setPending({ identifier: r.email, email: r.email, mailSent: r.mailSent, devCode: r.devCode });
    } catch (e) {
      setError(describe(e));
    } finally {
      setBusy(false);
    }
  };

  if (pending) {
    return (
      <StepFrame icon={UserRound} title={l("Confirmez votre e-mail", "Confirm your e-mail")}>
        <EmailCodeStep pending={pending} onVerified={(user) => { setUser(user); onDone(); }} />
      </StepFrame>
    );
  }

  return (
    <StepFrame
      icon={UserRound}
      title={l("Créons votre compte", "Let's create your account")}
      onBack={onBack}
      onNext={submit}
      nextLabel={l("Créer mon compte", "Create my account")}
      busy={busy}
      error={error}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="sm:col-span-2">
          <Field label={l("Intermédiaire", "Intermediary")}>
            <div className="flex items-center gap-3">
              <input className="input w-40 shrink-0 font-mono uppercase" maxLength={12} autoComplete="off" spellCheck={false} placeholder="UL00001"
                value={form.intermediary} onChange={(e) => setForm({ ...form, intermediary: normalizeMemberId(e.target.value) })} />
              <span aria-live="polite" className={`min-w-0 text-sm font-semibold ${intermediary.state === "found" ? "text-brand-800" : intermediary.state === "none" || intermediary.state === "busy" ? "text-red-700" : "text-slate-400"}`}>
                {intermediary.state === "found" && intermediary.name}
                {intermediary.state === "checking" && "…"}
                {intermediary.state === "none" && l("Aucun membre actif", "No active member")}
                {intermediary.state === "busy" && l("Patientez quelques minutes", "Wait a few minutes")}
              </span>
            </div>
          </Field>
        </div>
        <Field label={l("Prénom", "First name")}><input className="input" autoComplete="given-name" value={form.firstName} onChange={set("firstName")} /></Field>
        <Field label={l("Nom", "Last name")}><input className="input" autoComplete="family-name" value={form.lastName} onChange={set("lastName")} /></Field>
        <Field label={l("Pays", "Country")}>
          <select className="input" value={form.countryCode} onChange={(e) => setForm({ ...form, countryCode: e.target.value, cityId: "" })}>
            {countries.map((c) => <option key={c.code} value={c.code}>{flag(c.code)} {c.name}</option>)}
          </select>
        </Field>
        <Field label={l("Ville", "City")}>
          <select className="input" value={form.cityId} onChange={set("cityId")}>
            {cities.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </Field>
        <div className="sm:col-span-2">
          <Field label={l("E-mail", "E-mail")}>
            <input className="input" type="email" autoComplete="email" required value={form.email} onChange={set("email")} />
          </Field>
        </div>
        <div className="sm:col-span-2">
          <Field label={l("Mot de passe", "Password")}>
            <PasswordInput minLength={8} autoComplete="new-password" value={form.password} onChange={set("password")} />
          </Field>
        </div>
      </div>
      <p className="text-sm text-slate-600">
        {l("Vous avez déjà un compte NOHIVO ?", "Already have a NOHIVO account?")}{" "}
        <Link to={`/connexion?next=${encodeURIComponent(PRO_SIGNUP_PATH + "?etape=activite")}`} className="font-semibold text-brand-700">{l("Se connecter", "Log in")}</Link>
      </p>
      <Turnstile />
    </StepFrame>
  );
}

/* ------------------------------------------------------------------ */
/* Main page                                                           */
/* ------------------------------------------------------------------ */

/**
 * The guided professional sign-up, question by question, completed where it starts: in NOHIVO WORKERS (Android
 * app or icon on the iPhone) as on the website (Romaric, 2026-12-20: « L'inscription doit se compléter dans
 * l'application »). Only the clients' NOHIVO app sends a professional to NOHIVO WORKERS instead.
 */
export function ProOnboardingPage() {
  if (isClientApp()) return <Navigate to="/devenir-pro" replace />;
  return <Wizard />;
}

function Wizard() {
  const { l } = useL();
  const { t, lang } = useI18n();
  const describe = useErrors();
  const { user, loading, refresh } = useAuth();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const countries = useCountries();
  const catalog = useCatalog("workers");

  const [data, setData] = useState<ProData | null>(null);
  const [checklist, setChecklist] = useState<ProFileChecklist | null>(null);
  const [form, setForm] = useState<ProfileForm | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [claims, setClaims] = useState<BusinessClaim[]>([]);
  const [pressing, setPressing] = useState(false);
  const { rules: nameRules, reload: reloadNameRules } = useNameRules();
  useEffect(() => { if (data?.profile) reloadNameRules(); }, [data, reloadNameRules]);

  const requested = params.get("etape") as OnboardingStep | null;
  const step: OnboardingStep = requested && ONBOARDING_STEPS.includes(requested) ? requested : "bienvenue";
  const go = useCallback((s: OnboardingStep) => {
    setError("");
    setParams({ etape: s });
    window.scrollTo({ top: 0, behavior: "smooth" });
  }, [setParams]);

  const load = useCallback(async () => {
    const [d, c, k] = await Promise.all([
      api.get<ProData>("/me/pro"),
      api.get<ProFileChecklist>("/me/pro/checklist"),
      api.get<{ claims: BusinessClaim[] }>("/me/pro/claims").catch(() => ({ claims: [] as BusinessClaim[] })),
    ]);
    setData(d);
    setChecklist(c);
    setClaims(k.claims);
    return d;
  }, []);

  useEffect(() => {
    if (!user) { setData(null); setForm(null); return; }
    load().then((d) => {
      const p = d.profile;
      setForm((f) => f ?? {
        displayName: p?.displayName ?? `${user.firstName} ${user.lastName}`.trim(),
        kind: p?.kind ?? "independent",
        headline: p?.headline ?? "",
        bio: p?.bio ?? "",
        yearsExperience: p?.yearsExperience?.toString() ?? "",
        countryCode: p?.countryCode ?? user.countryCode,
        cityId: p?.cityId ?? user.cityId ?? "",
        workshopAddress: p?.workshopAddress ?? "",
        lat: p?.lat ?? null,
        lng: p?.lng ?? null,
        travelRadiusKm: p?.travelRadiusKm ?? 10,
        offersHomeService: p?.offersHomeService ?? true,
        offersWorkshopService: p?.offersWorkshopService ?? false,
        publicPhone: p?.publicPhone ?? user.phone ?? "",
        neighborhood: p?.neighborhood ?? "",
        spokenLanguages: p?.spokenLanguages?.length ? p.spokenLanguages : [user.language === "en" ? "en" : "fr"],
        birthDate: d.account?.birthDate ?? "",
        deviceImei: p?.deviceImei ?? "",
        deviceSerial: p?.deviceSerial ?? "",
      });
    });
  }, [user, load]);

  const cities = useCities(form?.countryCode);
  useEffect(() => {
    if (form && cities.length && !cities.some((c) => c.id === form.cityId)) {
      setForm((f) => f && { ...f, cityId: (cities.find((c) => c.slug === "douala") ?? cities[0]).id });
    }
  }, [cities]); // eslint-disable-line react-hooks/exhaustive-deps

  // Pages that need an account send visitors back to the account step.
  useEffect(() => {
    if (!loading && !user && step !== "bienvenue" && step !== "compte") go("compte");
  }, [loading, user, step, go]);

  const run = async (fn: () => Promise<unknown>, next?: OnboardingStep) => {
    setBusy(true);
    setError("");
    try {
      await fn();
      await load();
      if (next) go(next);
      return true;
    } catch (e) {
      setError(describe(e));
      return false;
    } finally {
      setBusy(false);
    }
  };

  const saveProfile = (next: OnboardingStep) =>
    run(async () => {
      const f = form!;
      await api.put("/me/pro", {
        displayName: f.displayName,
        kind: f.kind,
        headline: f.headline || null,
        bio: f.bio || null,
        yearsExperience: f.yearsExperience === "" ? null : Number(f.yearsExperience),
        cityId: f.cityId,
        workshopAddress: f.workshopAddress || null,
        lat: f.lat,
        lng: f.lng,
        travelRadiusKm: Number(f.travelRadiusKm),
        offersHomeService: f.offersHomeService,
        offersWorkshopService: f.offersWorkshopService,
        publicPhone: f.publicPhone.replace(/\s+/g, "") || null,
        neighborhood: f.neighborhood.trim() || null,
        spokenLanguages: f.spokenLanguages,
        ...(f.birthDate && { birthDate: f.birthDate }),
        ...(deviceComplete(f.deviceImei, f.deviceSerial) && { deviceImei: f.deviceImei, deviceSerial: f.deviceSerial }),
      });
      await refresh();
    }, next);

  if (loading) return <Spinner />;

  // A pressing: chosen at "activite", or already claimed. Its manager picks the pressing before the trades.
  const pressingMode = (form?.kind ?? data?.profile?.kind) === "company" && (pressing || claims.some((c) => c.kind === "pressing"));
  const visible = ONBOARDING_STEPS.filter((s) => s !== "bienvenue" && (s !== "compte" || !user) && (s !== "pressing" || pressingMode));
  const position = visible.indexOf(step);
  const previous = (s: OnboardingStep) => {
    const i = ONBOARDING_STEPS.indexOf(s);
    let p = ONBOARDING_STEPS[i - 1];
    if (p === "compte" && user) p = "bienvenue";
    if (p === "pressing" && !pressingMode) p = "activite";
    return p;
  };
  const set = <K extends keyof ProfileForm>(k: K, v: ProfileForm[K]) => setForm((f) => f && { ...f, [k]: v });
  // Rental companies, real estate agencies and restaurants skip trades and prices: they publish listings or a menu.
  const business = isBusinessKind(form?.kind ?? data?.profile?.kind);
  const needsProfile = step !== "bienvenue" && step !== "compte" && step !== "activite";
  const waiting = user && step !== "bienvenue" && (!data || !form || (needsProfile && !data.profile));

  return (
    <div className="mx-auto max-w-3xl px-4 py-8 sm:py-12">
      {position >= 0 && (
        <div className="mb-6">
          <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
            <span>{l("Étape", "Step")} {position + 1} / {visible.length}</span>
            {user && step !== "fin" && <Link to="/pro" className="hover:text-brand-700">{l("Terminer plus tard", "Finish later")}</Link>}
          </div>
          <div className="mt-2 h-2 overflow-hidden rounded-full bg-slate-200">
            <div className="h-full rounded-full bg-gradient-to-r from-brand-600 to-gold-400 transition-all" style={{ width: `${((position + 1) / visible.length) * 100}%` }} />
          </div>
        </div>
      )}

      {waiting ? <Spinner /> : (
        <>
          {step === "bienvenue" && (
            <StepFrame
              icon={Briefcase}
              title={l("Devenir professionnel sur NOHIVO", "Become a professional on NOHIVO")}
              intro={l("Nous allons vous poser quelques questions, une à la fois. Comptez environ 10 minutes.", "We will ask you a few questions, one at a time. It takes about 10 minutes.")}
              onNext={() => go(user ? (data?.profile ? (business ? "experience" : "metiers") : "activite") : "compte")}
              nextLabel={l("Commencer", "Start")}
            >
              <ol className="space-y-3 text-sm text-slate-700">
                {[
                  l("Votre activité, vos métiers et votre expérience.", "Your business, trades and experience."),
                  l("Où et quand vous travaillez, et vos tarifs.", "Where and when you work, and your prices."),
                  l("Une photo de profil et des photos de vos réalisations.", "A profile photo and photos of your work."),
                  l("Vos documents : pièce d'identité, et registre de commerce pour une entreprise.", "Your documents: identity, and business registration for a company."),
                ].map((s, i) => (
                  <li key={s} className="flex items-start gap-3">
                    <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-gold-100 text-xs font-bold text-gold-700">{i + 1}</span>
                    <span>{s}</span>
                  </li>
                ))}
              </ol>
              <div className="flex items-start gap-3 rounded-2xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-900">
                <BadgeCheck className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600" aria-hidden="true" />
                <p>
                  {l(
                    "Vous pouvez vous inscrire même sans vos documents. Mais le badge vert « Vérifié » n'apparaît qu'une fois votre dossier complet et validé par notre équipe. Les clients peuvent n'afficher que les professionnels vérifiés.",
                    "You can sign up even without your documents. But the green \"Verified\" badge only appears once your file is complete and approved by our team. Clients can choose to see verified professionals only.",
                  )}
                </p>
              </div>
            </StepFrame>
          )}

          {step === "compte" && !user && <AccountStep onBack={() => go("bienvenue")} onDone={() => go("activite")} />}

          {step === "activite" && form && (
            <StepFrame
              icon={Building2}
              title={l("Quel type de professionnel êtes-vous ?", "What kind of professional are you?")}
              onBack={() => go(previous("activite"))}
              busy={busy}
              error={error}
              onNext={() => {
                if (form.displayName.trim().length < 2) return setError(l("Indiquez le nom affiché aux clients.", "Enter the name shown to clients."));
                if (!form.headline.trim()) return setError(l("Écrivez une courte accroche.", "Write a short headline."));
                saveProfile(pressingMode ? "pressing" : isBusinessKind(form.kind) ? "experience" : "metiers");
              }}
            >
              <div className="grid gap-3 sm:grid-cols-2">
                {([
                  ["independent", l("Travailleur indépendant", "Freelancer")],
                  ["artisan", l("Artisan", "Craftsperson")],
                  ["technician", l("Technicien", "Technician")],
                  ["company", l("Entreprise de services", "Service company")],
                  ["car_rental", l("Location de véhicules", "Vehicle rental")],
                  ["real_estate", l("Agence immobilière", "Real estate agency")],
                  ["restaurant", l("Restaurant", "Restaurant")],
                ] as const).map(([k, label]) => (
                  <Choice key={k} checked={form.kind === k && !pressingMode} onClick={() => { setPressing(false); set("kind", k); }}>{label}</Choice>
                ))}
                <Choice checked={pressingMode} onClick={() => { setPressing(true); set("kind", "company"); }}>{l("Pressing", "Dry cleaner")}</Choice>
              </div>
              <Field label={form.kind === "restaurant" ? l("Nom du restaurant", "Restaurant name") : form.kind === "company" || isBusinessKind(form.kind) ? l("Nom de l'entreprise", "Company name") : l("Nom affiché aux clients", "Name shown to clients")} hint={data?.profile ? nameHint(nameRules?.pro, lang) : undefined}>
                <input className="input" maxLength={160} value={form.displayName} onChange={(e) => set("displayName", e.target.value)} />
              </Field>
              <Field label={l("Votre accroche, en une phrase", "Your headline, in one sentence")}>
                <input className="input" maxLength={200} value={form.headline} onChange={(e) => set("headline", e.target.value)} placeholder={l("Ex. Électricien bâtiment, dépannage rapide 7j/7", "E.g. Building electrician, fast repairs 7 days a week")} />
              </Field>
              {form.kind === "company" && !pressingMode && (
                <p className="rounded-xl bg-gold-50 p-3 text-sm text-slate-700">{l("Pour une entreprise, le registre de commerce ou la patente sera demandé pour la vérification.", "For a company, the business registration will be required for verification.")}</p>
              )}
            </StepFrame>
          )}

          {step === "pressing" && data?.profile && (
            <PressingClaimStep
              countryCode={data.profile.countryCode}
              claims={claims}
              suggestion={form?.displayName ?? ""}
              onBack={() => go("activite")}
              onSent={async () => { await load(); }}
              onNext={() => go("metiers")}
            />
          )}

          {step === "metiers" && data && (
            <TradesStep
              key={data.trades?.map((x) => x.tradeId).join() ?? ""}
              initial={data.trades ?? []}
              catalog={catalog ?? []}
              busy={busy}
              error={error}
              onBack={() => go(pressingMode ? "pressing" : "activite")}
              onSave={(ids, pending) => {
                // A service proposed and waiting for the administrator counts as one (Romaric, 2026-12-22).
                if (!ids.length && pending) return go("experience");
                if (!ids.length) return setError(l("Choisissez au moins un métier.", "Choose at least one trade."));
                run(() => api.put("/me/pro/trades", { trades: ids.map((id, i) => ({ tradeId: id, isPrimary: i === 0 })) }), "experience");
              }}
            />
          )}

          {step === "experience" && form && (
            <StepFrame
              icon={Hammer}
              title={l("Parlez-nous de votre expérience", "Tell us about your experience")}
              intro={l("Les clients lisent ce texte avant de vous contacter.", "Clients read this before contacting you.")}
              onBack={() => go(business ? "activite" : "metiers")}
              busy={busy}
              error={error}
              onNext={() => {
                if (form.yearsExperience === "") return setError(l("Indiquez vos années d'expérience.", "Enter your years of experience."));
                if (form.bio.trim().length < 30) return setError(l("Décrivez vos compétences en quelques phrases (30 caractères minimum).", "Describe your skills in a few sentences (30 characters minimum)."));
                if (!form.birthDate) return setError(l("Indiquez votre date de naissance.", "Enter your date of birth."));
                if (!form.spokenLanguages.length) return setError(l("Choisissez au moins une langue parlée.", "Choose at least one language."));
                if (!deviceComplete(form.deviceImei, form.deviceSerial)) return setError(l("Indiquez l'IMEI et le numéro de série du téléphone qui porte NOHIVO WORKERS.", "Enter the IMEI and serial number of the phone that carries NOHIVO WORKERS."));
                saveProfile("lieu");
              }}
            >
              <Field label={l("Depuis combien d'années exercez-vous ?", "How many years have you been working?")}>
                <input className="input w-40" type="number" min={0} max={70} inputMode="numeric" value={form.yearsExperience} onChange={(e) => set("yearsExperience", e.target.value)} />
              </Field>
              <Field label={l("Vos compétences, vos réalisations, ce qui vous distingue", "Your skills, your work, what sets you apart")} hint={`${form.bio.trim().length} / 30 ${l("caractères minimum", "characters minimum")}`}>
                <textarea className="input min-h-40" maxLength={4000} value={form.bio} onChange={(e) => set("bio", e.target.value)} />
              </Field>
              <Field label={l("Votre date de naissance", "Your date of birth")} hint={l("Visible uniquement par l'équipe de vérification NOHIVO.", "Only seen by the NOHIVO verification team.")}>
                <input className="input w-48" type="date" max={new Date().toISOString().slice(0, 10)} value={form.birthDate} onChange={(e) => set("birthDate", e.target.value)} />
              </Field>
              <Field label={l("Langues parlées avec vos clients", "Languages you speak with clients")}>
                <SpokenLanguagesPicker value={form.spokenLanguages} onChange={(v) => set("spokenLanguages", v)} />
              </Field>
              <DeviceFields imei={form.deviceImei} serial={form.deviceSerial} onChange={(v) => setForm((f) => f && { ...f, deviceImei: v.imei, deviceSerial: v.serial })} />
            </StepFrame>
          )}

          {step === "lieu" && form && (
            <StepFrame
              icon={MapPin}
              title={l("Où intervenez-vous ?", "Where do you work?")}
              onBack={() => go("experience")}
              busy={busy}
              error={error}
              onNext={() => {
                if (!form.offersHomeService && !form.offersWorkshopService) return setError(l("Choisissez au moins une façon de travailler.", "Choose at least one way of working."));
                if (form.offersWorkshopService && !form.workshopAddress.trim()) return setError(l("Indiquez l'adresse de votre atelier ou bureau.", "Enter the address of your workshop or office."));
                if (!form.neighborhood.trim()) return setError(l("Indiquez votre quartier.", "Enter your district."));
                saveProfile("horaires");
              }}
            >
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label={t("auth.country")}>
                  <select className="input" value={form.countryCode} onChange={(e) => setForm({ ...form, countryCode: e.target.value, cityId: "" })}>
                    {countries.map((c) => <option key={c.code} value={c.code}>{flag(c.code)} {c.name}</option>)}
                  </select>
                </Field>
                <Field label={t("auth.city")}>
                  <select className="input" value={form.cityId} onChange={(e) => set("cityId", e.target.value)}>
                    {cities.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                  </select>
                </Field>
                <Field label={l("Quartier", "District")}>
                  <input className="input" maxLength={120} value={form.neighborhood} onChange={(e) => set("neighborhood", e.target.value)} placeholder={l("Ex. Bonamoussadi", "E.g. Bonamoussadi")} />
                </Field>
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <Choice checked={form.offersHomeService} onClick={() => set("offersHomeService", !form.offersHomeService)}>{l("Je me déplace chez le client", "I travel to the client")}</Choice>
                <Choice checked={form.offersWorkshopService} onClick={() => set("offersWorkshopService", !form.offersWorkshopService)}>{l("Je reçois dans mon atelier ou bureau", "I receive clients at my workshop or office")}</Choice>
              </div>
              {form.offersHomeService && (
                <Field label={t("pro.travel", { n: form.travelRadiusKm })}>
                  <input type="range" min={1} max={100} className="w-full accent-brand-700" value={form.travelRadiusKm} onChange={(e) => set("travelRadiusKm", Number(e.target.value))} />
                </Field>
              )}
              {form.offersWorkshopService && (
                <Field label={t("pro.workshopAddress")}>
                  <input className="input" value={form.workshopAddress} onChange={(e) => set("workshopAddress", e.target.value)} placeholder="Akwa, rue Joss, face pharmacie" />
                </Field>
              )}
              <div className="flex flex-wrap items-center gap-3 text-sm">
                <button type="button" className="btn-outline" onClick={() => navigator.geolocation?.getCurrentPosition((pos) => setForm((f) => f && { ...f, lat: pos.coords.latitude, lng: pos.coords.longitude }))}>
                  <MapPin className="h-4 w-4" aria-hidden="true" />{l("Utiliser ma position actuelle", "Use my current position")}
                </button>
                <span className="text-slate-500">
                  {form.lat != null && form.lng != null ? l("Position enregistrée.", "Position saved.") : l("Facultatif : sans position, le centre de la ville est utilisé.", "Optional: without a position, the city centre is used.")}
                </span>
              </div>
              <Field label={l("Téléphone professionnel (facultatif)", "Business phone (optional)")} hint="+237690000000">
                <input className="input" type="tel" value={form.publicPhone} onChange={(e) => set("publicPhone", e.target.value)} />
              </Field>
            </StepFrame>
          )}

          {step === "horaires" && data && (
            <HoursStep initial={data.availability ?? []} busy={busy} error={error} onBack={() => go("lieu")}
              onSave={(slots) => {
                if (!slots.length) return setError(l("Choisissez au moins un jour de travail.", "Choose at least one working day."));
                run(() => api.put("/me/pro/availability", { slots }), business ? "photos" : "tarifs");
              }} />
          )}

          {step === "tarifs" && data && (
            <PricesStep
              initial={data.prices ?? []}
              currency={countries.find((c) => c.code === data.profile?.countryCode)?.currencyCode ?? "XAF"}
              trades={(catalog ?? []).flatMap((cat) => cat.trades).filter((tr) => data.trades?.some((x) => x.tradeId === tr.id)).map((tr) => ({ id: tr.id, name: tr.name }))}
              busy={busy}
              error={error}
              onBack={() => go("horaires")}
              onSkip={() => go("photos")}
              onSave={(prices) => run(() => api.put("/me/pro/prices", { prices }), "photos")}
            />
          )}

          {step === "photos" && data && (
            <StepFrame
              icon={Camera}
              title={l("Vos photos", "Your photos")}
              intro={l("Une photo de profil nette, où l'on voit votre visage ou le logo de votre entreprise. Puis quelques photos de vos réalisations.", "A clear profile photo showing your face or your company logo. Then a few photos of your work.")}
              onBack={() => go(business ? "horaires" : "tarifs")}
              onNext={() => {
                if (!checklist?.avatarKey) return setError(l("Ajoutez votre photo de profil pour continuer, ou passez cette étape.", "Add your profile photo to continue, or skip this step."));
                go("documents");
              }}
              skip={checklist?.avatarKey ? undefined : { label: l("Plus tard", "Later"), onClick: () => go("documents") }}
              busy={busy}
              error={error}
            >
              <div className="flex flex-wrap items-center gap-5">
                {checklist?.avatarKey ? (
                  <img src={fileUrl(checklist.avatarKey)!} alt="" className="h-24 w-24 rounded-full object-cover ring-2 ring-gold-400" />
                ) : (
                  <span className="flex h-24 w-24 items-center justify-center rounded-full bg-slate-100 text-slate-400 ring-2 ring-slate-200"><UserRound className="h-10 w-10" aria-hidden="true" /></span>
                )}
                <FileButton accept="image/jpeg,image/png,image/webp" label={checklist?.avatarKey ? l("Changer ma photo de profil", "Change my profile photo") : l("Ajouter ma photo de profil", "Add my profile photo")}
                  onFile={(file) => run(() => upload("/me/pro/avatar", file))} disabled={busy} primary={!checklist?.avatarKey} />
              </div>
              <div>
                <p className="label">{l("Photos de vos réalisations (facultatif, conseillé)", "Photos of your work (optional, recommended)")}</p>
                <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
                  {(data.photos ?? []).map((p) => (
                    <div key={p.id} className="relative">
                      <img src={fileUrl(p.objectKey)!} alt="" className="aspect-square w-full rounded-lg object-cover" />
                      <button type="button" className="absolute right-1 top-1 rounded-full bg-white/90 p-1 text-red-600" aria-label={l("Supprimer", "Delete")}
                        onClick={() => run(() => api.del(`/me/pro/photos/${p.id}`))}>
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  ))}
                </div>
                <div className="mt-3">
                  <FileButton accept="image/jpeg,image/png,image/webp" label={l("Ajouter une photo", "Add a photo")} onFile={(file) => run(() => upload("/me/pro/photos", file))} disabled={busy} />
                </div>
              </div>
            </StepFrame>
          )}

          {step === "documents" && data && (
            <DocumentsStep
              kind={data.profile?.kind ?? "independent"}
              tradeDocuments={[...new Set((catalog ?? []).flatMap((cat) => cat.trades).filter((tr) => data.trades?.some((x) => x.tradeId === tr.id)).flatMap((tr) => tr.requiredDocuments ?? []))]}
              referee={data.profile}
              onRefereeSaved={() => void load()}
              documents={data.documents ?? []}
              busy={busy}
              error={error}
              onBack={() => go("photos")}
              onUpload={(kind, file) => run(() => upload("/me/pro/documents", file, { kind }))}
              onNext={() => go("fin")}
            />
          )}

          {step === "fin" && data?.profile && checklist && (
            <FinishStep data={data} checklist={checklist} reload={load} go={go} onDone={() => navigate(isBusinessKind(data.profile?.kind) ? businessSpace(data.profile!.kind) : "/pro")} />
          )}
        </>
      )}
    </div>
  );
}

async function upload(path: string, file: File, extra: Record<string, string> = {}) {
  const fd = new FormData();
  fd.set("file", file);
  for (const [k, v] of Object.entries(extra)) fd.set(k, v);
  await api.post(path, fd);
}

function FileButton({ accept, label, onFile, disabled, primary }: { accept: string; label: string; onFile: (f: File) => void; disabled?: boolean; primary?: boolean }) {
  return (
    <label className={`${primary ? "btn-primary" : "btn-outline"} cursor-pointer ${disabled ? "pointer-events-none opacity-60" : ""}`}>
      <Upload className="h-4 w-4" aria-hidden="true" />{label}
      <input type="file" accept={accept} className="sr-only" disabled={disabled} onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) onFile(f); }} />
    </label>
  );
}

/* ------------------------------------------------------------------ */
/* Step: trades                                                        */
/* ------------------------------------------------------------------ */

type Proposal = { id: string; name: string; description: string; amountMinor: number; currency: string; status: "pending" | "approved" | "rejected"; reason: string | null };

function TradesStep({ initial, catalog, busy, error, onBack, onSave }: {
  initial: { tradeId: string; isPrimary: boolean }[];
  catalog: { id: string; name: string; trades: { id: string; name: string }[] }[];
  busy: boolean; error: string; onBack: () => void; onSave: (ids: string[], pending: number) => void;
}) {
  const { l } = useL();
  const [selected, setSelected] = useState<string[]>(() => [...initial].sort((a, b) => Number(b.isPrimary) - Number(a.isPrimary)).map((x) => x.tradeId));
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  const names = useMemo(() => new Map(catalog.flatMap((c) => c.trades.map((t) => [t.id, t.name] as const))), [catalog]);
  // Services proposed by this Workers: a waiting one takes one of the 2 places.
  const [proposals, setProposals] = useState<Proposal[]>([]);
  const [currency, setCurrency] = useState("XAF");
  const loadProposals = useCallback(() => {
    api.get<{ proposals: Proposal[]; currency: string }>("/me/pro/trade-proposals").then((r) => { setProposals(r.proposals); setCurrency(r.currency); }).catch(() => null);
  }, []);
  useEffect(loadProposals, [loadProposals]);
  const pending = proposals.filter((p) => p.status === "pending");
  const max = MAX_TRADES - pending.length;
  const toggle = (id: string) => setSelected((s) => (s.includes(id) ? s.filter((x) => x !== id) : s.length >= max ? s : [...s, id]));
  const q = query.trim().toLowerCase();
  const matches = q ? catalog.flatMap((c) => c.trades.filter((t) => t.name.toLowerCase().includes(q))).slice(0, 30) : [];

  return (
    <StepFrame
      icon={Wrench}
      title={l("Quels métiers exercez-vous ?", "Which trades do you practise?")}
      intro={l("Choisissez 1 ou 2 métiers (2 au maximum). Le premier choisi est votre métier principal.", "Choose 1 or 2 trades (2 at most). The first one is your main trade.")}
      onBack={onBack}
      onNext={() => onSave(selected, pending.length)}
      busy={busy}
      error={error}
    >
      {(selected.length > 0 || pending.length > 0) && (
        <div className="flex flex-wrap gap-2">
          {selected.map((id, i) => (
            <button key={id} type="button" onClick={() => toggle(id)} className={`badge gap-1.5 py-1.5 ${i === 0 ? "bg-brand-700 text-white" : "bg-brand-50 text-brand-800"}`}>
              {names.get(id) ?? "..."}<Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          ))}
          {pending.map((p) => (
            <button key={p.id} type="button" title={l("En attente de validation", "Waiting for approval")}
              onClick={() => api.del(`/me/pro/trade-proposals/${p.id}`).then(loadProposals).catch(() => null)}
              className="badge gap-1.5 bg-gold-100 py-1.5 text-gold-800">
              <Hourglass className="h-3.5 w-3.5" aria-hidden="true" />{p.name}<Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          ))}
        </div>
      )}
      {proposals.filter((p) => p.status === "rejected").slice(0, 1).map((p) => (
        <Alert key={p.id}>{l(`« ${p.name} » refusé : ${p.reason ?? ""}`, `"${p.name}" declined: ${p.reason ?? ""}`)}</Alert>
      ))}
      {selected.length + pending.length >= MAX_TRADES && (
        <p className="text-xs text-slate-500">{l("2 métiers au maximum : retirez-en un pour en choisir un autre.", "2 trades at most: remove one to choose another.")}</p>
      )}
      <label className="relative block">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" aria-hidden="true" />
        <input className="input pl-9" value={query} onChange={(e) => setQuery(e.target.value)} placeholder={l("Rechercher un métier : plombier, coiffeuse, mécanicien...", "Search a trade: plumber, hairdresser, mechanic...")} />
      </label>
      {q ? (
        <div className="grid gap-2 sm:grid-cols-2">
          {matches.length ? matches.map((t) => <Choice key={t.id} checked={selected.includes(t.id)} onClick={() => toggle(t.id)}>{t.name}</Choice>)
            : <p className="text-sm text-slate-500">{l("Aucun métier trouvé. Essayez un autre mot ou parcourez les catégories.", "No trade found. Try another word or browse the categories.")}</p>}
        </div>
      ) : (
        <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200">
          {catalog.map((c) => {
            const count = c.trades.filter((t) => selected.includes(t.id)).length;
            return (
              <li key={c.id}>
                <button type="button" onClick={() => setOpen(open === c.id ? null : c.id)} className="flex w-full items-center justify-between px-4 py-3 text-left text-sm font-semibold text-ink">
                  {c.name}
                  {count > 0 && <span className="badge bg-brand-700 text-white">{count}</span>}
                </button>
                {open === c.id && (
                  <div className="grid gap-2 px-4 pb-4 sm:grid-cols-2">
                    {c.trades.map((t) => <Choice key={t.id} checked={selected.includes(t.id)} onClick={() => toggle(t.id)}>{t.name}</Choice>)}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {selected.length + pending.length < MAX_TRADES && <ProposeService currency={currency} onSent={loadProposals} />}
    </StepFrame>
  );
}

/**
 * « Ajouter votre service » (Romaric, 2026-12-22): a Workers who does not find their service proposes it, with an
 * explanation and an amount, both required; NOHIVO's administrator validates it (it becomes a service for everyone,
 * the amount its starting price) or rejects it with a reason.
 */
function ProposeService({ currency, onSent }: { currency: string; onSent: () => void }) {
  const { l } = useL();
  const { errorText } = useI18n();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [amount, setAmount] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const send = async (e: React.FormEvent) => {
    e.preventDefault();
    const n = Number(amount.replace(",", ".").replace(/\s/g, ""));
    if (!Number.isFinite(n) || n <= 0) return setError(errorText("amount_required"));
    setBusy(true);
    setError("");
    try {
      await api.post("/me/pro/trade-proposals", { name: name.trim(), description: description.trim(), amountMinor: toMinor(n, currency) });
      setName(""); setDescription(""); setAmount(""); setOpen(false);
      onSent();
    } catch (err) {
      setError(errorText((err as ApiRequestError).code));
    } finally {
      setBusy(false);
    }
  };
  if (!open) {
    return (
      <button type="button" className="flex w-full items-center justify-center gap-2 rounded-xl border-2 border-dashed border-gold-400 p-4 text-sm font-semibold text-brand-800 hover:bg-gold-50" onClick={() => setOpen(true)}>
        <Plus className="h-4 w-4" aria-hidden="true" />{l("Ajouter votre service", "Add your service")}
      </button>
    );
  }
  return (
    <form className="space-y-3 rounded-xl border border-gold-300 bg-gold-50/50 p-4" onSubmit={send}>
      <Field label={l("Votre service", "Your service")}>
        <input className="input" value={name} onChange={(e) => setName(e.target.value)} minLength={3} maxLength={120} required />
      </Field>
      <Field label={l("Expliquez ce service", "Explain this service")}>
        <textarea className="input min-h-24" value={description} onChange={(e) => setDescription(e.target.value)} minLength={10} maxLength={2000} required />
      </Field>
      <Field label={`${l("Montant proposé", "Proposed amount")} · ${currency === "XAF" || currency === "XOF" ? "FCFA" : currency}`}>
        <input className="input" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} required />
      </Field>
      {error && <Alert>{error}</Alert>}
      <div className="flex gap-2">
        <button type="submit" className="btn-gold flex-1" disabled={busy}>{l("Envoyer", "Send")}</button>
        <button type="button" className="btn-outline" onClick={() => setOpen(false)}>{l("Annuler", "Cancel")}</button>
      </div>
    </form>
  );
}

/* ------------------------------------------------------------------ */
/* Step: hours                                                         */
/* ------------------------------------------------------------------ */

type Slot = { weekday: number; start: string; end: string };

function HoursStep({ initial, busy, error, onBack, onSave }: { initial: Slot[]; busy: boolean; error: string; onBack: () => void; onSave: (s: Slot[]) => void }) {
  const { l } = useL();
  const { t } = useI18n();
  const days = t("days").split(",");
  const [slots, setSlots] = useState<Slot[]>(initial);
  const preset = (weekdays: number[]) => setSlots(weekdays.map((weekday) => ({ weekday, start: "08:00", end: "18:00" })));
  const toggleDay = (weekday: number) =>
    setSlots((s) => (s.some((x) => x.weekday === weekday) ? s.filter((x) => x.weekday !== weekday) : [...s, { weekday, start: "08:00", end: "18:00" }].sort((a, b) => a.weekday - b.weekday)));
  const setSlot = (weekday: number, k: "start" | "end", v: string) => setSlots((s) => s.map((x) => (x.weekday === weekday ? { ...x, [k]: v } : x)));

  return (
    <StepFrame icon={Clock} title={l("Quand travaillez-vous ?", "When do you work?")} intro={l("Choisissez un modèle, puis ajustez si besoin.", "Pick a template, then adjust if needed.")}
      onBack={onBack} onNext={() => onSave(slots)} busy={busy} error={error}>
      <div className="flex flex-wrap gap-2">
        <button type="button" className="btn-outline" onClick={() => preset([1, 2, 3, 4, 5])}>{l("Lundi au vendredi", "Monday to Friday")}</button>
        <button type="button" className="btn-outline" onClick={() => preset([1, 2, 3, 4, 5, 6])}>{l("Lundi au samedi", "Monday to Saturday")}</button>
        <button type="button" className="btn-outline" onClick={() => preset([0, 1, 2, 3, 4, 5, 6])}>{l("Tous les jours", "Every day")}</button>
      </div>
      <ul className="space-y-2">
        {[1, 2, 3, 4, 5, 6, 0].map((d) => {
          const slot = slots.find((s) => s.weekday === d);
          return (
            <li key={d} className="flex flex-wrap items-center gap-3 text-sm">
              <label className="flex w-28 items-center gap-2 font-medium"><input type="checkbox" className="h-4 w-4 accent-brand-700" checked={!!slot} onChange={() => toggleDay(d)} />{days[d]}</label>
              {slot ? (
                <>
                  <input type="time" className="input w-28 py-1.5" value={slot.start} onChange={(e) => setSlot(d, "start", e.target.value)} />
                  <span>-</span>
                  <input type="time" className="input w-28 py-1.5" value={slot.end} onChange={(e) => setSlot(d, "end", e.target.value)} />
                </>
              ) : <span className="text-slate-400">{l("Fermé", "Closed")}</span>}
            </li>
          );
        })}
      </ul>
    </StepFrame>
  );
}

/* ------------------------------------------------------------------ */
/* Step: prices                                                        */
/* ------------------------------------------------------------------ */

function PricesStep({ initial, currency, trades, busy, error, onBack, onSkip, onSave }: {
  initial: ServicePrice[]; currency: string; trades: { id: string; name: string }[];
  busy: boolean; error: string; onBack: () => void; onSkip: () => void; onSave: (p: ReturnType<ReturnType<typeof useServiceRows>["payload"]>) => void;
}) {
  const { l } = useL();
  const services = useServiceRows(initial, currency, true);
  const [localError, setLocalError] = useState("");
  const save = () => {
    const problem = services.check();
    if (problem) return setLocalError(problem);
    setLocalError("");
    onSave(services.payload());
  };
  return (
    <StepFrame icon={Briefcase} title={l("Vos prestations et tarifs", "Your services and prices")}
      intro={l(`Facultatif. Une prestation par service proposé, avec son prix en ${currency} (fixe, à partir de, à l'heure, à la journée, par intervention) ou sur devis.`, `Optional. One entry per service, with its price in ${currency} (fixed, from, hourly, daily, per job) or on quote.`)}
      onBack={onBack} onNext={save} busy={busy} error={localError || error} skip={{ label: l("Je travaille sur devis, passer", "I work on quotes, skip"), onClick: onSkip }}>
      <ServiceRows state={services} currency={currency} trades={trades} />
    </StepFrame>
  );
}

/* ------------------------------------------------------------------ */
/* Step: documents                                                     */
/* ------------------------------------------------------------------ */

function DocumentsStep({ kind, tradeDocuments, referee, onRefereeSaved, documents, busy, error, onBack, onUpload, onNext }: {
  kind: string; tradeDocuments: string[]; referee: ProData["profile"]; onRefereeSaved: () => void; documents: { id: string; kind: string; fileName: string; status: string; reviewNote: string | null }[];
  busy: boolean; error: string; onBack: () => void; onUpload: (kind: string, f: File) => void; onNext: () => void;
}) {
  const { l } = useL();
  const wanted: { kind: string; title: string; hint: string; required: boolean }[] = [
    // Romaric, 2026-12-16: few documents. The ID card is photographed beside a paper with the day's date and NOHIVO in capitals.
    { kind: "identity", required: true, title: l("CNI recto", "ID card, front"), hint: l("À côté d'un papier où sont écrits la date du jour et NOHIVO.", "Beside a paper showing today's date and NOHIVO.") },
    { kind: "identity_back", required: true, title: l("CNI verso", "ID card, back"), hint: l("À côté d'un papier où sont écrits la date du jour et NOHIVO.", "Beside a paper showing today's date and NOHIVO.") },
    { kind: "identity_selfie", required: true, title: l("Photo de vous tenant votre CNI", "Photo of you holding your ID card"), hint: "" },
    ...(kind === "company" || isBusinessKind(kind)
      ? [{ kind: "business_registration", required: true, title: l("Registre de commerce ou patente", "Business registration"), hint: l("Document officiel de votre entreprise.", "Official document of your company.") }]
      : [{ kind: "recommendation", required: true, title: l("Preuve ou lettre de recommandation", "Proof or letter of recommendation"), hint: l("Avec le contact de la personne qui vous recommande.", "With the contact of the person recommending you.") }]),
  ];
  // Papers the administrator asks for the chosen trades (ADMIN › Catégories et métiers).
  const tradeDocTitles: Record<string, string> = {
    certificate: l("Diplôme ou certificat de votre métier", "Diploma or certificate for your trade"),
    insurance: l("Assurance professionnelle", "Professional insurance"),
    business_registration: l("Registre de commerce ou patente", "Business registration"),
  };
  for (const k of tradeDocuments) if (tradeDocTitles[k] && !wanted.some((w) => w.kind === k)) wanted.push({ kind: k, required: true, title: tradeDocTitles[k], hint: "" });
  const needsReferee = !(kind === "company" || isBusinessKind(kind));
  const refereeOk = !!referee?.refereeName && (!!referee.refereePhone || !!referee.refereeEmail);
  const status: Record<string, [string, string]> = { pending: [l("Envoyé, en attente de contrôle", "Sent, awaiting review"), "bg-amber-50 text-amber-800"], approved: [l("Validé", "Approved"), "bg-emerald-50 text-emerald-700"], rejected: [l("Refusé", "Rejected"), "bg-red-50 text-red-700"] };
  const missingRequired = wanted.some((w) => w.required && !documents.some((d) => d.kind === w.kind && d.status !== "rejected")) || (needsReferee && !refereeOk);

  return (
    <StepFrame icon={ShieldCheck} title={l("Vos documents de vérification", "Your verification documents")}
      intro={l("Seule l'équipe NOHIVO peut voir ces fichiers. Formats acceptés : PDF, JPG, PNG, WebP (10 Mo maximum).", "Only the NOHIVO team can see these files. Accepted: PDF, JPG, PNG, WebP (10 MB max).")}
      onBack={onBack} onNext={onNext} busy={busy} error={error}
      nextLabel={missingRequired ? l("Continuer sans mes documents", "Continue without my documents") : l("Continuer", "Continue")}>
      {wanted.map((w) => {
        const docs = documents.filter((d) => d.kind === w.kind);
        return (
          <div key={w.kind} className="rounded-2xl border border-slate-200 p-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <p className="flex items-center gap-2 font-semibold text-ink"><FileText className="h-4 w-4 text-gold-600" aria-hidden="true" />{w.title}</p>
                {w.hint && <p className="mt-1 text-sm text-slate-600">{w.hint}</p>}
              </div>
              <FileButton accept="application/pdf,image/jpeg,image/png,image/webp" label={docs.length ? l("Ajouter un fichier", "Add a file") : l("Envoyer", "Upload")} onFile={(f) => onUpload(w.kind, f)} disabled={busy} primary={w.required && !docs.length} />
            </div>
            {docs.length > 0 && (
              <ul className="mt-3 space-y-1.5 text-sm">
                {docs.map((d) => (
                  <li key={d.id} className="flex flex-wrap items-center justify-between gap-2">
                    <span className="truncate text-slate-700">{d.fileName}</span>
                    <span className={`badge ${status[d.status]?.[1] ?? ""}`}>{status[d.status]?.[0] ?? d.status}</span>
                    {d.reviewNote && <span className="w-full text-xs text-red-700">{d.reviewNote}</span>}
                  </li>
                ))}
              </ul>
            )}
            {w.kind === "recommendation" && <RefereeForm initial={referee} onSaved={onRefereeSaved} />}
          </div>
        );
      })}
      {missingRequired && (
        <Alert kind="info">{l("Sans ces documents, votre compte sera créé mais vous ne pourrez pas être vérifié. Vous pourrez les envoyer plus tard depuis votre espace professionnel.", "Without these documents your account is created, but you cannot be verified. You can send them later from your professional space.")}</Alert>
      )}
    </StepFrame>
  );
}

/* ------------------------------------------------------------------ */
/* Step: finish                                                        */
/* ------------------------------------------------------------------ */

function FinishStep({ data, checklist, reload, go, onDone }: {
  data: ProData; checklist: ProFileChecklist; reload: () => Promise<unknown>; go: (s: OnboardingStep) => void; onDone: () => void;
}) {
  const { l, lang } = useL();
  const describe = useErrors();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const started = useRef(false);
  const p = data.profile!;

  // Publishes the profile and, when the file is complete, sends it for verification.
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    (async () => {
      setBusy(true);
      try {
        if (!p.published && checklist.items.find((i) => i.key === "trades")?.done) await api.post("/me/pro/publish", { published: true });
        if (checklist.complete && (p.verificationStatus === "draft" || p.verificationStatus === "rejected")) await api.post("/me/pro/submit-verification");
        await reload();
      } catch (e) {
        setError(describe(e));
      } finally {
        setBusy(false);
      }
    })();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  if (busy) return <Spinner />;
  const status = checklist.status ?? p.verificationStatus;

  return (
    <section className="card p-6 sm:p-8">
      {status === "approved" ? (
        <Header tone="green" icon={BadgeCheck} title={l("Votre compte est approuvé", "Your account is approved")} text={l("Votre profil est visible des clients NOHIVO, avec le badge vert Vérifié.", "Your profile is visible to NOHIVO clients, with the green Verified badge.")} />
      ) : status === "pending" || status === "in_review" ? (
        <Header tone="green" icon={ShieldCheck} title={l("Dossier envoyé, merci !", "File sent, thank you!")} text={l("Votre compte professionnel est créé et votre dossier est complet. Notre équipe contrôle vos documents ; votre profil sera visible des clients dès que votre compte sera approuvé. Vous recevrez une notification.", "Your professional account is created and your file is complete. Our team is checking your documents; your profile becomes visible to clients as soon as your account is approved. You will get a notification.")} />
      ) : (
        <Header tone="gold" icon={Circle} title={l("Votre compte professionnel est créé", "Your professional account is created")} text={l("Votre profil sera visible des clients dès que votre compte sera approuvé. Pour envoyer votre dossier en vérification, complétez les éléments ci-dessous.", "Your profile becomes visible to clients once your account is approved. To send your file for verification, complete the items below.")} />
      )}
      {error && <div className="mt-4"><Alert>{error}</Alert></div>}
      <ul className="mt-6 divide-y divide-slate-100 rounded-2xl border border-slate-200">
        {checklist.items.map((i) => (
          <li key={i.key} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-sm">
            <span className="flex items-center gap-3">
              {i.done
                ? <span className="flex h-6 w-6 items-center justify-center rounded-full bg-emerald-600 text-white"><Check className="h-4 w-4" aria-hidden="true" /></span>
                : <span className={`h-6 w-6 shrink-0 rounded-full border-2 ${i.required ? "border-gold-500" : "border-slate-300"}`} />}
              <span className={i.done ? "text-slate-700" : "font-semibold text-ink"}>{itemLabel(i.key, lang)}</span>
              {!i.required && <span className="text-xs text-slate-400">{l("conseillé", "recommended")}</span>}
            </span>
            {!i.done && <button type="button" className="text-sm font-semibold text-brand-700 hover:underline" onClick={() => go(ITEM_STEP[i.key])}>{l("Compléter", "Complete")}</button>}
          </li>
        ))}
      </ul>
      <div className="mt-8 flex flex-wrap gap-3">
        <button type="button" className="btn-primary px-6" onClick={onDone}>{l("Ouvrir NOHIVO WORKERS", "Open NOHIVO WORKERS")}<ArrowRight className="h-4 w-4" aria-hidden="true" /></button>
        <Link to={`/p/${p.slug}`} className="btn-outline">{l("Voir ma page publique", "View my public page")}</Link>
      </div>
    </section>
  );
}

function Header({ tone, icon: Icon, title, text }: { tone: "green" | "gold"; icon: typeof Check; title: string; text: string }) {
  return (
    <div className="flex items-start gap-4">
      <span className={`flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl ${tone === "green" ? "bg-emerald-600 text-white" : "bg-gold-100 text-gold-700"}`}>
        <Icon className="h-7 w-7" aria-hidden="true" />
      </span>
      <div>
        <h1 className="font-display text-2xl font-bold text-ink sm:text-3xl">{title}</h1>
        <p className="mt-1 text-slate-600">{text}</p>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Pressing: the manager claims his well-known pressing                 */
/* ------------------------------------------------------------------ */

export interface BusinessClaim {
  id: string; kind: string; status: "pending" | "approved" | "rejected"; reviewNote: string | null;
  name: string; city: string; districts: string | null; countryCode: string;
}

interface ClaimChoice { id: string; name: string; city: string; districts: string | null; claimed: boolean }

// OHADA countries keep a RCCM; the tax number has its own name in several countries.
const OHADA = ["BJ", "BF", "CM", "CF", "KM", "CG", "CD", "CI", "GA", "GN", "GW", "GQ", "ML", "NE", "SN", "TD", "TG"];
const TAX_LABEL: Record<string, string> = { CM: "NIU", CG: "NIU", CI: "NCC", SN: "NINEA", MA: "ICE" };

/**
 * Romaric, 2026-12-21: "il doit déjà choisir son [établissement] existant, accepter les conditions, fournit les
 * informations, raison sociale, RCCM, NIF ou NIU". An administrator then approves the claim in ADMIN.
 */
function PressingClaimStep({ countryCode, claims, suggestion, onBack, onSent, onNext }: {
  countryCode: string; claims: BusinessClaim[]; suggestion: string;
  onBack: () => void; onSent: () => Promise<void>; onNext: () => void;
}) {
  const { l } = useL();
  const describe = useErrors();
  const current = claims.find((c) => c.kind === "pressing" && c.status !== "rejected");
  const rejected = claims.find((c) => c.kind === "pressing" && c.status === "rejected");
  const [phase, setPhase] = useState<"choose" | "papers">("choose");
  const [city, setCity] = useState("");
  const [query, setQuery] = useState("");
  const [choices, setChoices] = useState<{ items: ClaimChoice[]; cities: string[] } | null>(null);
  const [picked, setPicked] = useState<ClaimChoice | null>(null);
  const [manual, setManual] = useState<{ name: string; city: string } | null>(null);
  const [legalName, setLegalName] = useState("");
  const [rccm, setRccm] = useState("");
  const [taxId, setTaxId] = useState("");
  const [registration, setRegistration] = useState<File | null>(null);
  const [identity, setIdentity] = useState<File | null>(null);
  const [accepted, setAccepted] = useState(false);
  const [readTerms, setReadTerms] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (current) return;
    const t = setTimeout(() => {
      api.get<{ items: ClaimChoice[]; cities: string[] }>(`/me/pro/claims/choices/pressing?country=${countryCode}${city ? `&city=${encodeURIComponent(city)}` : ""}${query.trim() ? `&q=${encodeURIComponent(query.trim())}` : ""}`)
        .then(setChoices).catch((e) => setError(describe(e)));
    }, 250);
    return () => clearTimeout(t);
  }, [countryCode, city, query, current]); // eslint-disable-line react-hooks/exhaustive-deps

  // A pressing already sent: its state, and the rest of the sign-up.
  if (current) {
    return (
      <StepFrame icon={Building2} title={l("Votre pressing", "Your dry cleaner")} onBack={onBack} onNext={onNext}>
        <div className="flex flex-col items-center gap-3 text-center">
          <span className={`flex h-16 w-16 items-center justify-center rounded-full ${current.status === "approved" ? "bg-emerald-50 text-emerald-600" : "bg-gold-100 text-gold-700"}`}>
            {current.status === "approved" ? <BadgeCheck className="h-8 w-8" aria-hidden="true" /> : <Clock className="h-8 w-8" aria-hidden="true" />}
          </span>
          <p className="text-lg font-bold text-ink">{current.status === "approved" ? l("Pressing validé", "Dry cleaner approved") : l("Vérification en cours", "Being checked")}</p>
        </div>
        <div className="rounded-xl border border-slate-200 p-4">
          <p className="font-semibold text-ink">{current.name}</p>
          <p className="text-sm text-slate-600">{[current.city, current.districts].filter(Boolean).join(" · ")}</p>
        </div>
      </StepFrame>
    );
  }

  const taxLabel = TAX_LABEL[countryCode] ?? "NIF";
  const regLabel = OHADA.includes(countryCode) ? "RCCM" : countryCode === "MA" ? "RC" : l("immatriculation", "registration");

  if (phase === "choose") {
    const next = () => {
      setError("");
      if (manual) {
        if (manual.name.trim().length < 2 || manual.city.trim().length < 2) return setError(l("Indiquez le nom et la ville du pressing.", "Enter the dry cleaner's name and city."));
      } else if (!picked) return setError(l("Choisissez votre pressing.", "Choose your dry cleaner."));
      setLegalName((v) => v || (manual?.name ?? picked?.name ?? ""));
      setPhase("papers");
    };
    return (
      <StepFrame icon={Building2} title={l("Votre pressing", "Your dry cleaner")} onBack={onBack} onNext={next} error={error}>
        {rejected && <Alert>{`${rejected.name} : ${rejected.reviewNote ?? l("demande refusée", "claim declined")}`}</Alert>}
        {manual ? (
          <>
            <Field label={l("Nom du pressing", "Dry cleaner's name")}>
              <input className="input" maxLength={160} value={manual.name} onChange={(e) => setManual({ ...manual, name: e.target.value })} />
            </Field>
            <Field label={l("Ville", "City")}>
              <input className="input" maxLength={120} value={manual.city} onChange={(e) => setManual({ ...manual, city: e.target.value })} />
            </Field>
            <button type="button" className="text-sm font-semibold text-brand-700" onClick={() => setManual(null)}>{l("Choisir dans la liste", "Choose from the list")}</button>
          </>
        ) : (
          <>
            {(choices?.cities.length ?? 0) > 0 && (
              <Field label={l("Ville", "City")}>
                <select className="input" value={city} onChange={(e) => { setCity(e.target.value); setPicked(null); }}>
                  <option value="">{l("Toutes les villes", "All cities")}</option>
                  {choices!.cities.map((c) => <option key={c} value={c}>{c}</option>)}
                </select>
              </Field>
            )}
            <Field label={l("Nom", "Name")}>
              <input className="input" maxLength={80} value={query} onChange={(e) => setQuery(e.target.value)} />
            </Field>
            {!choices ? <Spinner /> : (
              <div className="space-y-2">
                {choices.items.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    disabled={p.claimed}
                    aria-pressed={picked?.id === p.id}
                    onClick={() => setPicked(p)}
                    className={`flex w-full items-center gap-3 rounded-xl border p-3 text-left transition disabled:opacity-50 ${picked?.id === p.id ? "border-brand-700 bg-brand-50" : "border-slate-300 hover:border-brand-400"}`}
                  >
                    <span className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full border ${picked?.id === p.id ? "border-brand-700 bg-brand-700 text-white" : "border-slate-300"}`}>
                      {picked?.id === p.id && <Check className="h-3.5 w-3.5" aria-hidden="true" />}
                    </span>
                    <span className="min-w-0">
                      <span className="block font-semibold text-ink">{p.name}</span>
                      <span className="block truncate text-sm text-slate-600">{p.claimed ? l("Déjà réclamé", "Already claimed") : [p.city, p.districts].filter(Boolean).join(" · ")}</span>
                    </span>
                  </button>
                ))}
              </div>
            )}
            <button type="button" className="text-sm font-semibold text-brand-700" onClick={() => { setPicked(null); setManual({ name: suggestion, city }); }}>
              {l("Mon pressing n'est pas dans la liste", "My dry cleaner is not in the list")}
            </button>
          </>
        )}
      </StepFrame>
    );
  }

  const send = async () => {
    setError("");
    if (legalName.trim().length < 2) return setError(l("Indiquez la raison sociale.", "Enter the company name."));
    if (rccm.trim().length < 3) return setError(l(`Indiquez le n° ${regLabel}.`, `Enter the ${regLabel} number.`));
    if (taxId.trim().length < 3) return setError(l(`Indiquez le n° ${taxLabel}.`, `Enter the ${taxLabel} number.`));
    if (!registration || !identity) return setError(l("Ajoutez les deux documents.", "Add both documents."));
    if (!accepted) return setError(l("Acceptez les conditions pour continuer.", "Accept the conditions to continue."));
    const body = new FormData();
    body.set("kind", "pressing");
    if (picked) body.set("knownBusinessId", picked.id);
    if (manual) { body.set("proposedName", manual.name.trim()); body.set("proposedCity", manual.city.trim()); }
    body.set("legalName", legalName.trim());
    body.set("rccm", rccm.trim());
    body.set("taxId", taxId.trim());
    body.set("acceptTerms", "1");
    body.set("registration", registration);
    body.set("identity", identity);
    setBusy(true);
    try {
      await api.post("/me/pro/claims", body);
      await onSent();
    } catch (e) {
      setError(describe(e));
    } finally {
      setBusy(false);
    }
  };

  const fileButton = (label: string, file: File | null, onPick: (f: File | null) => void) => (
    <label className={`flex min-h-[72px] cursor-pointer flex-col items-center justify-center gap-1 rounded-xl border-2 border-dashed p-3 text-center text-sm font-semibold ${file ? "border-brand-700 bg-brand-50 text-brand-800" : "border-slate-300 text-brand-700"}`}>
      {file ? <Check className="h-5 w-5" aria-hidden="true" /> : <Upload className="h-5 w-5" aria-hidden="true" />}
      <span>{label}</span>
      {file && <span className="max-w-full truncate text-xs font-normal text-slate-600">{file.name}</span>}
      <input type="file" accept="image/jpeg,image/png,image/webp,application/pdf" className="sr-only" onChange={(e) => onPick(e.target.files?.[0] ?? null)} />
    </label>
  );

  return (
    <StepFrame icon={FileText} title={manual?.name || picked?.name || ""} onBack={() => setPhase("choose")} onNext={send} nextLabel={l("Envoyer", "Send")} busy={busy} error={error}>
      <Field label={l("Raison sociale", "Company name")}>
        <input className="input" maxLength={200} value={legalName} onChange={(e) => setLegalName(e.target.value)} />
      </Field>
      <Field label={`N° ${regLabel}`}>
        <input className="input" maxLength={80} value={rccm} onChange={(e) => setRccm(e.target.value)} />
      </Field>
      <Field label={`N° ${taxLabel}`}>
        <input className="input" maxLength={80} value={taxId} onChange={(e) => setTaxId(e.target.value)} />
      </Field>
      <div className="grid grid-cols-2 gap-3">
        {fileButton(l(`Photo du ${regLabel}`, `${regLabel} photo`), registration, setRegistration)}
        {fileButton(l("Pièce d'identité du gérant", "Manager's ID"), identity, setIdentity)}
      </div>
      <label className="flex items-center gap-3 text-sm">
        <input type="checkbox" className="h-5 w-5 accent-brand-700" checked={accepted} onChange={(e) => setAccepted(e.target.checked)} />
        <span>{l("J'accepte les ", "I accept the ")}<button type="button" onClick={(e) => { e.preventDefault(); setReadTerms(true); }} className="font-semibold text-brand-700 underline">{l("conditions NOHIVO WORKERS", "NOHIVO WORKERS conditions")}</button></span>
      </label>
      <DocumentSheet doc={readTerms ? "conditions" : null} onClose={() => setReadTerms(false)} />
    </StepFrame>
  );
}
