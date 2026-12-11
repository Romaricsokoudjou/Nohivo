import { useEffect, useState } from "react";
import { isMobileApp } from "../lib/platform";
import { Link, useNavigate, useSearchParams } from "react-router";
import { storedReferral } from "../lib/referral";
import { LogoMark } from "../components/Logo";
import { Alert, Field, PasswordInput } from "../components/ui";
import { api, ApiRequestError } from "../lib/api";
import { useAuth } from "../lib/auth";
import { useI18n } from "../lib/i18n";
import { useCities, useCountries } from "../lib/ref";
import type { User } from "../lib/types";
import { photo, photoIds } from "../lib/photos";

const MEMBER_ID = /^(AD|PR|UL)\d{5,7}$/;
const normalizeMemberId = (v: string) => v.toUpperCase().replace(/\s+/g, "");

type Lookup = { state: "idle" | "checking" | "none" | "busy" } | { state: "found"; memberId: string; name: string };

/** Shows the name of the member whose identifier is typed, as soon as the identifier is complete. */
function useIntermediary(value: string): Lookup {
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

function AuthShell({ title, children }: { title: string; children: React.ReactNode }) {
  const { t } = useI18n();
  return (
    <div className="grid min-h-[calc(100vh-72px)] bg-ivory lg:grid-cols-[1fr_1.05fr]">
      <div className="relative hidden overflow-hidden lg:block">
        <img src={photo(photoIds.hero, 1200)} alt="" className="absolute inset-0 h-full w-full object-cover object-[65%_30%]" />
        <div className="absolute inset-0 bg-gradient-to-t from-brand-950/90 via-brand-900/45 to-brand-900/20" aria-hidden="true" />
        <div className="absolute inset-x-0 bottom-0 p-12 text-white">
          <p className="max-w-md text-3xl font-bold leading-tight text-white">{t("slogan")}</p>
          <p className="mt-3 max-w-md text-brand-100/90">{t("home.launch")}</p>
        </div>
      </div>
      <div className="flex items-start justify-center px-4 py-12">
        <div className="card w-full max-w-lg p-8">
          <LogoMark className="mx-auto h-12 w-12" />
          <h1 className="mt-4 text-center font-display font-bold text-3xl text-ink">{title}</h1>
          <div className="mt-6">{children}</div>
        </div>
      </div>
    </div>
  );
}

function describeError(e: unknown, errorText: (c: string) => string) {
  if (e instanceof ApiRequestError) {
    if (e.issues?.length) return e.issues.map((i) => i.message).join(" ");
    return errorText(e.code);
  }
  return errorText("unknown");
}

export function LoginPage() {
  const { t, lang, errorText } = useI18n();
  const { setUser } = useAuth();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const { user } = await api.post<{ user: User }>("/auth/login", { identifier, password });
      setUser(user);
      navigate(params.get("next") ?? (user.adminRole ? "/admin" : user.roles.includes("pro") ? "/pro" : "/"));
    } catch (err) {
      setError(describeError(err, errorText));
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthShell title={t("auth.loginTitle")}>
      <form onSubmit={submit} className="space-y-4">
        {error && <Alert>{error}</Alert>}
        <Field label={t("auth.identifier")}>
          <input className="input" autoComplete="username" required value={identifier} onChange={(e) => setIdentifier(e.target.value)} />
        </Field>
        <Field label={t("auth.password")}>
          <PasswordInput autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
        </Field>
        <p className="-mt-2 text-right text-sm">
          <Link to="/mot-de-passe-oublie" className="font-semibold text-brand-700">{lang === "en" ? "Forgot password?" : "Mot de passe oublié ?"}</Link>
        </p>
        <button className="btn-primary w-full" disabled={busy}>{t("auth.submitLogin")}</button>
        <p className="text-center text-sm text-slate-600">
          {t("auth.noAccount")} <Link to="/inscription" className="font-semibold text-brand-700">{t("nav.register")}</Link>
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
  const en = lang === "en";
  const [step, setStep] = useState<"email" | "code">("email");
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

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
      navigate(user.adminRole ? "/admin" : user.roles.includes("pro") ? "/pro" : "/");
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
          {error && <Alert>{error}</Alert>}
          <p className="text-center text-sm text-slate-600">{en ? `Code sent to ${email} if it has an account.` : `Code envoyé à ${email} s'il a un compte.`}</p>
          <Field label="Code">
            <input className="input text-center font-mono text-lg tracking-[0.4em]" inputMode="numeric" autoComplete="one-time-code" maxLength={6} required
              value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))} />
          </Field>
          <Field label={en ? "New password" : "Nouveau mot de passe"} hint={en ? "8 characters minimum" : "8 caractères minimum"}>
            <PasswordInput autoComplete="new-password" required minLength={8} value={password} onChange={(e) => setPassword(e.target.value)} />
          </Field>
          <button className="btn-primary w-full" disabled={busy || code.length !== 6}>{en ? "Change my password" : "Changer mon mot de passe"}</button>
          <p className="text-center text-sm">
            <button type="button" className="font-semibold text-brand-700" disabled={busy} onClick={() => sendCode()}>{en ? "Send a new code" : "Renvoyer un code"}</button>
          </p>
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
  // In the mobile apps only client accounts (individuals and companies) can be created.
  const inApp = isMobileApp();
  const [form, setForm] = useState({
    firstName: "", lastName: "", email: "", whatsapp: "", password: "",
    countryCode: "CM", cityId: "", accountType: params.get("type") === "pro" && !inApp ? "pro" : "client",
    intermediary: normalizeMemberId(params.get("parrain") ?? storedReferral()),
  });
  const intermediary = useIntermediary(form.intermediary);
  const cities = useCities(form.countryCode);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const country = countries.find((c) => c.code === form.countryCode);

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
    const whatsapp = (country?.phonePrefix ?? "") + form.whatsapp.replace(/\D/g, "").replace(/^0+/, "");
    try {
      const { user } = await api.post<{ user: User }>("/auth/register", {
        firstName: form.firstName,
        lastName: form.lastName,
        email: form.email.trim() || undefined,
        whatsapp,
        password: form.password,
        countryCode: form.countryCode,
        cityId: form.cityId || undefined,
        language: lang,
        accountType: form.accountType,
        intermediary: normalizeMemberId(form.intermediary),
      });
      setUser(user);
      navigate(form.accountType === "pro" ? "/pro" : "/compte");
    } catch (err) {
      setError(describeError(err, errorText));
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthShell title={t("auth.registerTitle")}>
      <form onSubmit={submit} className="space-y-4">
        {error && <Alert>{error}</Alert>}
        <Field label={lang === "en" ? "Intermediary" : "Intermédiaire"}
          hint={lang === "en" ? "The identifier of the active NOHIVO member who invited you, for example UL00001." : "L'identifiant du membre NOHIVO actif qui vous a invité, par exemple UL00001."}>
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
        {!(params.get("type") === "pro" && !inApp) ? (
          <p className="rounded-xl bg-brand-50 p-3 text-sm font-medium text-brand-800">
            {lang === "en" ? "Client account, for individuals and companies looking for professionals." : "Compte client, pour les particuliers et les entreprises qui recherchent des professionnels."}
          </p>
        ) : (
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
            <select className="input" value={form.countryCode} onChange={(e) => setForm({ ...form, countryCode: e.target.value, cityId: "" })}>
              {countries.map((c) => <option key={c.code} value={c.code}>{c.name}</option>)}
            </select>
          </Field>
          <Field label={t("auth.city")}>
            <select className="input" value={form.cityId} onChange={set("cityId")}>
              {cities.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </Field>
        </div>
        <Field label={t("auth.email")}><input className="input" type="email" autoComplete="email" value={form.email} onChange={set("email")} /></Field>
        <Field label={t("auth.whatsapp")}>
          <div className="flex gap-2">
            <span className="input w-24 bg-slate-50 text-center">{country?.phonePrefix ?? "+"}</span>
            <input className="input" type="tel" inputMode="tel" autoComplete="tel-national" required value={form.whatsapp} onChange={set("whatsapp")} placeholder="690000000" />
          </div>
        </Field>
        <Field label={t("auth.password")} hint={lang === "en" ? "8 characters minimum" : "8 caractères minimum"}>
          <PasswordInput minLength={8} required autoComplete="new-password" value={form.password} onChange={set("password")} />
        </Field>
        <button className="btn-primary w-full" disabled={busy || intermediary.state !== "found"}>{t("auth.submitRegister")}</button>
        <p className="text-center text-xs text-slate-500">{t("auth.free")}</p>
        <p className="text-center text-sm text-slate-600">
          {t("auth.haveAccount")} <Link to="/connexion" className="font-semibold text-brand-700">{t("nav.login")}</Link>
        </p>
      </form>
    </AuthShell>
  );
}
