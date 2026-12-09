import { useEffect, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";
import { LogoMark } from "../components/Logo";
import { Alert, Field } from "../components/ui";
import { api, ApiRequestError } from "../lib/api";
import { useAuth } from "../lib/auth";
import { useI18n } from "../lib/i18n";
import { useCities, useCountries } from "../lib/ref";
import type { User } from "../lib/types";

function AuthShell({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="flex min-h-[calc(100vh-4rem)] items-start justify-center bg-ivory px-4 py-12">
      <div className="card w-full max-w-lg p-8">
        <LogoMark className="mx-auto h-12 w-12" />
        <h1 className="mt-4 text-center font-display text-3xl font-medium text-ink">{title}</h1>
        <div className="mt-6">{children}</div>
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
  const { t, errorText } = useI18n();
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
          <input className="input" type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
        </Field>
        <button className="btn-primary w-full" disabled={busy}>{t("auth.submitLogin")}</button>
        <p className="text-center text-sm text-slate-600">
          {t("auth.noAccount")} <Link to="/inscription" className="font-semibold text-brand-700">{t("nav.register")}</Link>
        </p>
      </form>
    </AuthShell>
  );
}

export function RegisterPage() {
  const { t, lang, errorText } = useI18n();
  const { setUser } = useAuth();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const countries = useCountries();
  const [form, setForm] = useState({
    firstName: "", lastName: "", email: "", phone: "", password: "",
    countryCode: "CM", cityId: "", accountType: params.get("type") === "pro" ? "pro" : "client",
  });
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
    setBusy(true);
    setError("");
    const phone = form.phone.trim() ? (country?.phonePrefix ?? "") + form.phone.replace(/\D/g, "").replace(/^0+/, "") : undefined;
    try {
      const { user } = await api.post<{ user: User }>("/auth/register", {
        firstName: form.firstName,
        lastName: form.lastName,
        email: form.email.trim() || undefined,
        phone,
        password: form.password,
        countryCode: form.countryCode,
        cityId: form.cityId || undefined,
        language: lang,
        accountType: form.accountType,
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
        <Field label={t("auth.phone")}>
          <div className="flex gap-2">
            <span className="input w-24 bg-slate-50 text-center">{country?.phonePrefix ?? "+"}</span>
            <input className="input" type="tel" inputMode="tel" autoComplete="tel-national" value={form.phone} onChange={set("phone")} placeholder="690000000" />
          </div>
        </Field>
        <Field label={t("auth.password")} hint={lang === "en" ? "8 characters minimum" : "8 caractères minimum"}>
          <input className="input" type="password" minLength={8} required autoComplete="new-password" value={form.password} onChange={set("password")} />
        </Field>
        <button className="btn-primary w-full" disabled={busy}>{t("auth.submitRegister")}</button>
        <p className="text-center text-xs text-slate-500">{t("auth.free")}</p>
        <p className="text-center text-sm text-slate-600">
          {t("auth.haveAccount")} <Link to="/connexion" className="font-semibold text-brand-700">{t("nav.login")}</Link>
        </p>
      </form>
    </AuthShell>
  );
}
