import { useState } from "react";
import { Link } from "react-router";
import { LogOut, ShieldCheck } from "lucide-react";
import { Logo } from "../../components/Logo";
import { Alert, Field, PasswordInput } from "../../components/ui";
import { api, ApiRequestError } from "../../lib/api";
import { useAuth } from "../../lib/auth";
import { useI18n } from "../../lib/i18n";
import { useAppInstallMetadata } from "../../lib/proApp";
import type { User } from "../../lib/types";
import { describeError, EmailCodeStep, type PendingCheck } from "../Auth";
import { MfaChallenge, TwoFactorSetup } from "../../components/TwoFactor";
import { Turnstile } from "../../components/Turnstile";

/** Dark frame shared by the NOHIVO ADMIN sign-in and the "reserved access" screen. */
export function AdminShell({ children }: { children: React.ReactNode }) {
  useAppInstallMetadata("admin");
  return (
    <div className="flex min-h-[100dvh] flex-col items-center justify-center bg-brand-950 px-4 py-10" style={{ paddingTop: "calc(env(safe-area-inset-top) + 2.5rem)" }}>
      <div className="mb-8"><Logo light admin /></div>
      <div className="card w-full max-w-md p-6 sm:p-8">{children}</div>
      <p className="mt-6 text-center text-xs text-white/50">NOHIVO ADMIN</p>
    </div>
  );
}

/** Sign-in of NOHIVO ADMIN: a non-administrator account is refused here and never sent to the other applications. */
export function AdminLoginPage() {
  const { lang, errorText } = useI18n();
  const en = lang === "en";
  const { setUser } = useAuth();
  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [pending, setPending] = useState<PendingCheck | null>(null);

  const enter = (user: User) => setUser(user);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const { user } = await api.post<{ user: User }>("/auth/login", { identifier, password });
      enter(user);
    } catch (err) {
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
      <AdminShell>
        <h1 className="mb-5 text-xl font-bold text-ink">{en ? "Confirm your e-mail" : "Confirmez votre e-mail"}</h1>
        <EmailCodeStep pending={pending} onVerified={enter} onCancel={() => setPending(null)} />
      </AdminShell>
    );
  }

  return (
    <AdminShell>
      <h1 className="text-xl font-bold text-ink">{en ? "Administrator sign-in" : "Connexion administrateur"}</h1>
      <p className="mt-1 text-sm text-slate-600">{en ? "Reserved for NOHIVO administrators." : "Réservée aux administrateurs NOHIVO."}</p>
      <form onSubmit={submit} className="mt-6 space-y-4">
        {error && <Alert>{error}</Alert>}
        <Field label={en ? "E-mail or identifier" : "E-mail ou identifiant"}>
          <input className="input" autoComplete="username" required value={identifier} onChange={(e) => setIdentifier(e.target.value)} />
        </Field>
        <Field label={en ? "Password" : "Mot de passe"}>
          <PasswordInput autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
        </Field>
        <p className="-mt-2 text-right text-sm">
          <Link to="/mot-de-passe-oublie?next=/admin" className="font-semibold text-brand-700">{en ? "Forgot password?" : "Mot de passe oublié ?"}</Link>
        </p>
        <Turnstile />
        <button className="btn-primary w-full" disabled={busy}>{en ? "Sign in" : "Se connecter"}</button>
      </form>
    </AdminShell>
  );
}

/** A signed-in account without an administrator role. */
export function AdminAccessDenied() {
  const { lang } = useI18n();
  const en = lang === "en";
  const { logout } = useAuth();
  return (
    <AdminShell>
      <ShieldCheck className="h-10 w-10 text-gold-500" aria-hidden="true" />
      <h1 className="mt-3 text-xl font-bold text-ink">{en ? "Access reserved for administrators" : "Accès réservé aux administrateurs"}</h1>
      <p className="mt-2 text-sm text-slate-600">
        {en
          ? "This account has no administrator role. Sign out, then sign in with an administrator account."
          : "Ce compte n'a pas de rôle administrateur. Déconnectez-vous, puis connectez-vous avec un compte administrateur."}
      </p>
      <button className="btn-primary mt-6 w-full" onClick={() => void logout()}>
        <LogOut className="h-4 w-4" aria-hidden="true" />{en ? "Sign out" : "Se déconnecter"}
      </button>
    </AdminShell>
  );
}

/**
 * Administrators: the authentication app is compulsory. First time: link it (QR code, first code, recovery codes).
 * Afterwards: the code is asked again after a few hours of work. Nothing of the administration opens before.
 */
export function AdminTwoFactorGate({ state }: { state: "setup" | "verify" }) {
  const { lang } = useI18n();
  const en = lang === "en";
  const { refresh, logout } = useAuth();
  if (state === "verify") {
    return (
      <AdminShell>
        <MfaChallenge framed={false} onDone={refresh} onCancel={logout} />
      </AdminShell>
    );
  }
  return (
    <AdminShell>
      <div className="mb-4 flex items-center gap-3">
        <ShieldCheck className="h-8 w-8 shrink-0 text-gold-500" aria-hidden="true" />
        <h1 className="text-xl font-bold text-ink">{en ? "Double verification" : "Double vérification"}</h1>
      </div>
      <TwoFactorSetup onDone={refresh} />
      <button className="mt-4 inline-flex w-full items-center justify-center gap-1 text-sm text-slate-500" onClick={() => void logout()}>
        <LogOut className="h-4 w-4" aria-hidden="true" />{en ? "Sign out" : "Se déconnecter"}
      </button>
    </AdminShell>
  );
}
