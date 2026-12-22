import { useEffect, useState } from "react";
import { ArrowLeft } from "lucide-react";
import { isClientApp } from "../lib/space";
import { Link, useNavigate, useSearchParams } from "react-router";
import { storedReferral } from "../lib/referral";
import { Alert, Field, PasswordInput } from "../components/ui";
import { Turnstile } from "../components/Turnstile";
import { api, ApiRequestError } from "../lib/api";
import { useAuth } from "../lib/auth";
import { useI18n } from "../lib/i18n";
import { useCities, useCountries, flag } from "../lib/ref";
import type { User } from "../lib/types";
import { photo, photoIds } from "../lib/photos";
import { useProChrome } from "../lib/proApp";
import { CodeBadge, CodeBoxes, maskEmail, ResendCountdown, SpamHint } from "../components/CodeBoxes";

const MEMBER_ID = /^(AD|PR|UL)\d{5,7}$/;
export const normalizeMemberId = (v: string) => v.toUpperCase().replace(/\s+/g, "");

type Lookup = { state: "idle" | "checking" | "none" | "busy" } | { state: "found"; memberId: string; name: string };

/** Shows the name of the member whose identifier is typed, as soon as the identifier is complete. */
export function useIntermediary(value: string): Lookup {
  const [lookup, setLookup] = useState<Lookup>({ state: "idle" });
  useEffect(() => {
    const id = normalizeMemberId(value);
    if (!MEMBER_ID.test(id)) {
      setLookup({ state: "idle" });
      return;
    }
    setLookup({ state: "checking" });
    let stale = false;
    const timer = setTimeout(async () => {
      try {
        const r = await api.get<{ memberId: string; name: string }>(`/auth/intermediary/${encodeURIComponent(id)}`);
        if (!stale) setLookup({ state: "found", memberId: r.memberId, name: r.name });
      } catch (e) {
        if (!stale) setLookup({ state: e instanceof ApiRequestError && e.code === "too_many_lookups" ? "busy" : "none" });
      }
    }, 350);
    return () => {
      stale = true;
      clearTimeout(timer);
    };
  }, [value]);
  return lookup;
}

/**
 * Sign-in, account creation and codes (Romaric, 2026-12-22 : « Dois unique, evolue et garde notre esprit »): a clear page in the
 * NOHIVO colours, the wordmark on top, the title on the left. Large screens keep a photo beside it.
 */
function AuthShell({ title, sub, center = false, children }: { title: string; sub?: string; center?: boolean; children: React.ReactNode }) {
  const { t, lang } = useI18n();
  const navigate = useNavigate();
  const pro = useProChrome();
  // Back to the previous page of the site, or to the home page when the page was opened directly.
  const back = () => ((window.history.state?.idx ?? 0) > 0 ? navigate(-1) : navigate(pro ? "/pro" : "/"));
  return (
    <div className="relative grid min-h-[100dvh] bg-ivory md:min-h-[calc(100vh-72px)] lg:grid-cols-[1fr_1.05fr]">
      <div className="relative hidden overflow-hidden lg:block">
        <img src={photo(photoIds.hero, 1200)} alt="" className="absolute inset-0 h-full w-full object-cover object-[65%_30%]" />
        <div className="absolute inset-0 bg-gradient-to-t from-brand-950/90 via-brand-900/45 to-brand-900/20" aria-hidden="true" />
        <div className="absolute inset-x-0 bottom-0 p-12 text-white">
          <p className="max-w-md text-3xl font-bold leading-tight text-white">{t("slogan")}</p>
        </div>
      </div>
      <div className="relative flex justify-center px-5 pb-10 pt-[calc(env(safe-area-inset-top)+14px)] md:items-start md:py-12">
        <div className="w-full max-w-md">
          <div className="flex items-center justify-between md:hidden">
            <button type="button" onClick={back} aria-label={lang === "en" ? "Back" : "Retour"}
              className="flex h-10 w-10 items-center justify-center rounded-full border border-slate-200 bg-white text-brand-800">
              <ArrowLeft className="h-5 w-5" aria-hidden="true" />
            </button>
            <span className="font-display text-2xl font-extrabold tracking-tight text-brand-800">
              nohivo<span className="text-gold-500">.</span>
            </span>
            <span className="h-10 w-10" aria-hidden="true" />
          </div>
          {pro && <p className="mt-2 text-center font-display text-sm font-extrabold tracking-[0.2em] text-gold-600">NOHIVO WORKERS</p>}
          <div className={`mt-8 md:mt-2 ${center ? "text-center" : ""}`}>
            <h1 className="font-display text-3xl font-bold text-ink">{title}</h1>
            {sub && <p className="mt-1 text-slate-600">{sub}</p>}
          </div>
          <div className="mt-6">{children}</div>
        </div>
      </div>
    </div>
  );
}

export function describeError(e: unknown, errorText: (c: string) => string) {
  if (e instanceof ApiRequestError) {
    if (e.issues?.length) return e.issues.map((i) => i.message).join(" ");
    return errorText(e.code);
  }
  return errorText("unknown");
}

/** Where a new or unconfirmed account stands: a code was sent to its e-mail address. */
export type PendingCheck = { identifier: string; email: string; mailSent?: boolean; devCode?: string };

/** Code sent by e-mail: the account opens only once it is typed. */
export function EmailCodeStep({ pending, onVerified, onCancel }: { pending: PendingCheck; onVerified: (user: User) => void; onCancel?: () => void }) {
  const { lang, errorText } = useI18n();
  const en = lang === "en";
  const [code, setCode] = useState("");
  const [devCode, setDevCode] = useState(pending.devCode);
  const [error, setError] = useState(pending.mailSent === false && !pending.devCode ? errorText("mail_unavailable") : "");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(0);

  const confirm = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const { user } = await api.post<{ user: User }>("/auth/verify-email/complete", { identifier: pending.identifier, code });
      onVerified(user);
    } catch (err) {
      setError(describeError(err, errorText));
    } finally {
      setBusy(false);
    }
  };

  const resend = async () => {
    setBusy(true);
    setError("");
    setNote("");
    try {
      const r = await api.post<{ devCode?: string }>("/auth/verify-email/send", { identifier: pending.identifier });
      setDevCode(r.devCode);
      setSent((n) => n + 1);
      setNote(en ? "A new code is on its way." : "Un nouveau code est en route.");
    } catch (err) {
      setError(describeError(err, errorText));
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={confirm} className="space-y-4 text-center">
      <CodeBadge />
      <p className="text-slate-700">
        {en ? "6 digits sent to " : "6 chiffres envoyés à "}<strong className="break-all font-semibold text-ink">{maskEmail(pending.email)}</strong>
      </p>
      <SpamHint />
      {error && <Alert>{error}</Alert>}
      {note && <p className="rounded-xl bg-brand-50 p-3 text-sm font-medium text-brand-800" role="status">{note}</p>}
      {devCode && <p className="rounded-xl bg-gold-50 p-3 text-sm text-slate-700">{en ? "Test code: " : "Code de test : "}<span className="font-mono font-semibold">{devCode}</span></p>}
      <CodeBoxes value={code} onChange={setCode} />
      <ResendCountdown onResend={resend} busy={busy} restartKey={sent} />
      <button className="btn-primary w-full" disabled={busy || code.length !== 6}>{en ? "Confirm" : "Valider"}</button>
      {onCancel && (
        <p className="text-sm">
          <button type="button" className="font-semibold text-slate-500" disabled={busy} onClick={onCancel}>{en ? "Back" : "Retour"}</button>
        </p>
      )}
    </form>
  );
}

export function LoginPage() {
  const { t, lang, errorText } = useI18n();
  const { setUser } = useAuth();
  const navigate = useNavigate();
  const pro = useProChrome();
  const [params] = useSearchParams();
  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [pending, setPending] = useState<PendingCheck | null>(null);

  const enter = (user: User) => {
    setUser(user);
    navigate(params.get("next") ?? (pro && user.roles.includes("pro") ? "/pro" : "/"));
  };
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const { user } = await api.post<{ user: User }>("/auth/login", { identifier, password });
      enter(user);
    } catch (err) {
      // E-mail address not confirmed yet: a code has just been sent to it.
      if (err instanceof ApiRequestError && err.code === "email_not_verified") {
        const d = err.data as { email?: string; mailSent?: boolean; devCode?: string } | undefined;
        setPending({ identifier, email: d?.email ?? identifier, mailSent: d?.mailSent, devCode: d?.devCode });
      } else setError(describeError(err, errorText));
    } finally {
      setBusy(false);
    }
  };

  if (pending) {
    return (
      <AuthShell center title={lang === "en" ? "Your NOHIVO code" : "Votre code NOHIVO"}>
        <EmailCodeStep pending={pending} onVerified={enter} onCancel={() => setPending(null)} />
      </AuthShell>
    );
  }

  return (
    <AuthShell title={t("auth.loginTitle")} sub={lang === "en" ? "Good to see you again." : "Heureux de vous revoir."}>
      <form onSubmit={submit} className="space-y-4">
        {error && <Alert>{error}</Alert>}
        <Field label={t("auth.identifier")}>
          <input className="input" autoComplete="username" autoCapitalize="none" required placeholder={lang === "en" ? "e.g. awa@gmail.com or UL12345678" : "ex. awa@gmail.com ou UL12345678"}
            value={identifier} onChange={(e) => setIdentifier(e.target.value)} />
        </Field>
        <Field label={t("auth.password")}>
          <PasswordInput autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
        </Field>
        <p className="-mt-2 text-right text-sm">
          <Link to="/mot-de-passe-oublie" className="font-semibold text-gold-700">{lang === "en" ? "Forgot password?" : "Mot de passe oublié ?"}</Link>
        </p>
        <Turnstile />
        <button className="btn-primary w-full" disabled={busy}>{t("auth.submitLogin")}</button>
        <p className="text-center text-sm text-slate-600">
          {t("auth.noAccount")} <Link to="/inscription" className="font-semibold text-gold-700">{t("nav.register")}</Link>
        </p>
        <p className="text-center text-sm text-slate-600">
          {lang === "en" ? "Trouble logging in? " : "Un souci pour vous connecter ? "}
          <a href="mailto:Contact@nohivo.space" className="font-semibold text-gold-700">{lang === "en" ? "Contact us" : "Nous contacter"}</a>
        </p>
      </form>
    </AuthShell>
  );
}

/** Forgotten password: a 6-digit code sent to the account's e-mail address, then the new password. */
export function ForgotPasswordPage() {
  const { t, lang, errorText } = useI18n();
  const { setUser } = useAuth();
  const navigate = useNavigate();
  const pro = useProChrome();
  // NOHIVO ADMIN sends its administrators here with ?next=/admin, and gets them back once the password is changed.
  const [params] = useSearchParams();
  const next = params.get("next");
  const en = lang === "en";
  // A link sent by NOHIVO (a NOHIVO PLACE owner's first access) carries the e-mail and the code: straight to choosing the password.
  const [step, setStep] = useState<"email" | "code">(params.get("email") && params.get("code") ? "code" : "email");
  const [email, setEmail] = useState(params.get("email") ?? "");
  const [code, setCode] = useState(params.get("code") ?? "");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(0);

  const sendCode = async (e?: React.FormEvent) => {
    e?.preventDefault();
    setBusy(true);
    setError("");
    try {
      await api.post("/auth/password/forgot", { email });
      setStep("code");
    } catch (err) {
      setError(describeError(err, errorText));
    } finally {
      setBusy(false);
    }
  };

  const reset = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const { user } = await api.post<{ user: User }>("/auth/password/reset", { email, code, password });
      setUser(user);
      navigate(next?.startsWith("/") ? next : pro && user.roles.includes("pro") ? "/pro" : "/");
    } catch (err) {
      setError(describeError(err, errorText));
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthShell title={en ? "Forgot password" : "Mot de passe oublié"}>
      {step === "email" ? (
        <form onSubmit={sendCode} className="space-y-4">
          {error && <Alert>{error}</Alert>}
          <Field label={en ? "E-mail address" : "Adresse e-mail"}>
            <input className="input" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
          </Field>
          <button className="btn-primary w-full" disabled={busy}>{en ? "Get a code" : "Recevoir un code"}</button>
          <p className="text-center text-sm">
            <Link to="/connexion" className="font-semibold text-brand-700">{t("nav.login")}</Link>
          </p>
        </form>
      ) : (
        <form onSubmit={reset} className="space-y-4">
          <CodeBadge />
          <p className="text-center text-slate-700">
            {en ? "6 digits sent to " : "6 chiffres envoyés à "}<strong className="break-all font-semibold text-ink">{maskEmail(email)}</strong>
            {en ? " if it has an account." : " s'il a un compte."}
          </p>
          <SpamHint />
          {error && <Alert>{error}</Alert>}
          <CodeBoxes value={code} onChange={setCode} autoFocus={!code} />
          <ResendCountdown onResend={() => { sendCode(); setSent((n) => n + 1); }} busy={busy} restartKey={sent} />
          <Field label={en ? "New password" : "Nouveau mot de passe"} hint={en ? "8 characters minimum" : "8 caractères minimum"}>
            <PasswordInput autoComplete="new-password" required minLength={8} value={password} onChange={(e) => setPassword(e.target.value)} />
          </Field>
          <button className="btn-primary w-full" disabled={busy || code.length !== 6}>{en ? "Change my password" : "Changer mon mot de passe"}</button>
        </form>
      )}
    </AuthShell>
  );
}

export function RegisterPage() {
  const { t, lang, errorText } = useI18n();
  const { setUser } = useAuth();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const countries = useCountries();
  // In the clients' NOHIVO app only client accounts (individuals and companies) can be created; NOHIVO WORKERS and the website create professional accounts.
  const inApp = isClientApp();
  const [form, setForm] = useState({
    firstName: "", lastName: "", email: "", password: "",
    countryCode: "CM", cityId: "", accountType: params.get("type") === "pro" && !inApp ? "pro" : params.get("type") === "driver" ? "driver" : "client",
    intermediary: normalizeMemberId(params.get("parrain") ?? storedReferral()),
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

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (intermediary.state !== "found") {
      setError(intermediary.state === "busy" ? errorText("too_many_lookups") : errorText("intermediary_invalid"));
      return;
    }
    setBusy(true);
    setError("");
    try {
      const r = await api.post<{ email: string; mailSent: boolean; devCode?: string }>("/auth/register", {
        firstName: form.firstName,
        lastName: form.lastName,
        email: form.email.trim(),
        password: form.password,
        countryCode: form.countryCode,
        cityId: form.cityId || undefined,
        language: lang,
        accountType: form.accountType,
        intermediary: normalizeMemberId(form.intermediary),
      });
      setPending({ identifier: r.email, email: r.email, mailSent: r.mailSent, devCode: r.devCode });
    } catch (err) {
      setError(describeError(err, errorText));
    } finally {
      setBusy(false);
    }
  };

  if (pending) {
    return (
      <AuthShell center title={lang === "en" ? "Your NOHIVO code" : "Votre code NOHIVO"}>
        <EmailCodeStep pending={pending} onVerified={(user) => { setUser(user); navigate(form.accountType === "pro" ? "/pro" : form.accountType === "driver" ? "/ride" : "/compte"); }} />
      </AuthShell>
    );
  }

  return (
    <AuthShell title={t("auth.registerTitle")}>
      <form onSubmit={submit} className="space-y-4">
        {error && <Alert>{error}</Alert>}
        <Field label={lang === "en" ? "Intermediary" : "Intermédiaire"}>
          <div className="flex items-center gap-3">
            <input className="input w-40 shrink-0 font-mono uppercase" required maxLength={12} autoComplete="off" spellCheck={false}
              value={form.intermediary} placeholder="UL00001" aria-describedby="intermediary-name"
              onChange={(e) => setForm({ ...form, intermediary: normalizeMemberId(e.target.value) })} />
            <span id="intermediary-name" aria-live="polite" className={`min-w-0 text-sm font-semibold ${intermediary.state === "found" ? "text-brand-800" : intermediary.state === "none" || intermediary.state === "busy" ? "text-red-700" : "text-slate-400"}`}>
              {intermediary.state === "found" && intermediary.name}
              {intermediary.state === "checking" && "…"}
              {intermediary.state === "none" && (lang === "en" ? "No active member" : "Aucun membre actif")}
              {intermediary.state === "busy" && (lang === "en" ? "Wait a few minutes" : "Patientez quelques minutes")}
            </span>
          </div>
        </Field>
        {params.get("type") === "pro" && !inApp && (
        <fieldset>
          <legend className="label">{t("auth.type")}</legend>
          <div className="grid grid-cols-2 gap-2">
            {(["client", "pro"] as const).map((type) => (
              <label key={type} className={`cursor-pointer rounded-xl border p-3 text-center text-sm font-semibold ${form.accountType === type ? "border-brand-700 bg-brand-50 text-brand-800" : "border-slate-300"}`}>
                <input type="radio" className="sr-only" name="type" checked={form.accountType === type} onChange={() => setForm({ ...form, accountType: type })} />
                {t(`auth.type.${type}`)}
              </label>
            ))}
          </div>
        </fieldset>
        )}
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={t("auth.firstName")}><input className="input" required autoComplete="given-name" value={form.firstName} onChange={set("firstName")} /></Field>
          <Field label={t("auth.lastName")}><input className="input" required autoComplete="family-name" value={form.lastName} onChange={set("lastName")} /></Field>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={t("auth.country")}>
            <select data-search className="input" value={form.countryCode} onChange={(e) => setForm({ ...form, countryCode: e.target.value, cityId: "" })}>
              {countries.map((c) => <option key={c.code} value={c.code}>{flag(c.code)} {c.name}</option>)}
            </select>
          </Field>
          <Field label={t("auth.city")}>
            <select data-search className="input" value={form.cityId} onChange={set("cityId")}>
              {cities.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </Field>
        </div>
        <Field label={t("auth.email")}>
          <input className="input" type="email" autoComplete="email" required value={form.email} onChange={set("email")} />
        </Field>
        <Field label={t("auth.password")}>
          <PasswordInput minLength={8} required autoComplete="new-password" value={form.password} onChange={set("password")} />
        </Field>
        <Turnstile />
        <button className="btn-primary w-full" disabled={busy || intermediary.state !== "found"}>{t("auth.submitRegister")}</button>
        <p className="text-center text-sm text-slate-600">
          <Link to="/confidentialite" className="font-semibold text-brand-700 underline">{lang === "en" ? "Privacy policy" : "Politique de confidentialité"}</Link>
        </p>
        <p className="text-center text-sm text-slate-600">
          {t("auth.haveAccount")} <Link to="/connexion" className="font-semibold text-brand-700">{t("nav.login")}</Link>
        </p>
      </form>
    </AuthShell>
  );
}
