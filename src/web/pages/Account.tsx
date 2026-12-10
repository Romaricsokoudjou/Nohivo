import { useEffect, useState } from "react";
import { Link } from "react-router";
import { BadgeCheck, Bell } from "lucide-react";
import { Alert, Field, PageTitle, VerifiedBadge } from "../components/ui";
import { PRO_SIGNUP_PATH } from "../lib/platform";
import { ITEM_STEP, type ProFileChecklist } from "../lib/proFile";
import { api, ApiRequestError } from "../lib/api";
import { useAuth } from "../lib/auth";
import { useI18n } from "../lib/i18n";
import { ThemeSwitcher } from "../components/ThemeSwitcher";
import { useCities, useCountries } from "../lib/ref";
import type { User } from "../lib/types";
import { CallRingingCard } from "../components/CallRingingCard";

interface Notification { id: string; title: string; body: string | null; createdAt: string; readAt: string | null }

function EmailVerification() {
  const { t, errorText } = useI18n();
  const { user, refresh } = useAuth();
  const [sent, setSent] = useState(false);
  const [code, setCode] = useState("");
  const [devCode, setDevCode] = useState("");
  const [msg, setMsg] = useState<{ kind: "error" | "success"; text: string } | null>(null);

  if (!user?.email) return null;
  if (user.emailVerifiedAt) {
    return <p className="flex items-center gap-2 text-sm font-medium text-brand-700"><BadgeCheck className="h-4 w-4" aria-hidden="true" />{t("auth.verified")}</p>;
  }

  const request = async () => {
    setMsg(null);
    try {
      const r = await api.post<{ devCode?: string }>("/auth/verify-email/request");
      setSent(true);
      if (r.devCode) setDevCode(r.devCode);
    } catch (e) {
      setMsg({ kind: "error", text: errorText((e as ApiRequestError).code) });
    }
  };
  const confirm = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await api.post("/auth/verify-email/confirm", { code });
      await refresh();
    } catch (err) {
      setMsg({ kind: "error", text: errorText((err as ApiRequestError).code) });
    }
  };

  return (
    <div className="space-y-3 rounded-xl border border-gold-300 bg-amber-50 p-4">
      <p className="font-semibold text-amber-900">{t("auth.verifyTitle")}</p>
      <p className="text-sm text-amber-900">{t("auth.verifyText")}</p>
      {msg && <Alert kind={msg.kind}>{msg.text}</Alert>}
      {devCode && <p className="text-xs text-slate-600">{t("auth.devCode", { code: devCode })}</p>}
      {!sent ? (
        <button className="btn-gold" onClick={request}>{t("auth.sendCode")}</button>
      ) : (
        <form onSubmit={confirm} className="flex gap-2">
          <input className="input max-w-40" inputMode="numeric" maxLength={6} placeholder={t("auth.code")} value={code} onChange={(e) => setCode(e.target.value)} />
          <button className="btn-primary">{t("auth.confirm")}</button>
        </form>
      )}
    </div>
  );
}

/** Verification state of the professional profile, with the green badge once approved. */
function ProVerificationStatus() {
  const { lang } = useI18n();
  const l = (fr: string, en: string) => (lang === "en" ? en : fr);
  const [c, setC] = useState<ProFileChecklist | null>(null);
  useEffect(() => { api.get<ProFileChecklist>("/me/pro/checklist").then(setC).catch(() => setC(null)); }, []);
  if (!c?.status) return null;
  if (c.status === "approved") {
    return (
      <div className="card flex flex-wrap items-center gap-3 border-emerald-300 p-5">
        <VerifiedBadge large />
        <span className="text-sm text-slate-600">{l("Votre profil professionnel est vérifié par NOHIVO.", "Your professional profile is verified by NOHIVO.")}</span>
      </div>
    );
  }
  const text = c.status === "pending"
    ? l("Dossier complet : vérification en cours par notre équipe.", "File complete: our team is reviewing it.")
    : c.missing.length
      ? l("Profil professionnel non vérifié : votre dossier est incomplet.", "Professional profile not verified: your file is incomplete.")
      : l("Profil professionnel non vérifié : envoyez votre dossier depuis votre espace pro.", "Professional profile not verified: send your file from your pro space.");
  return (
    <div className="card flex flex-wrap items-center justify-between gap-3 p-5 text-sm">
      <span className="flex items-center gap-2 text-slate-700"><BadgeCheck className="h-5 w-5 text-slate-300" aria-hidden="true" />{text}</span>
      {c.status !== "pending" && (
        <Link to={c.missing.length ? `${PRO_SIGNUP_PATH}?etape=${ITEM_STEP[c.missing[0]]}` : "/pro"} className="btn-gold">{l("Compléter mon dossier", "Complete my file")}</Link>
      )}
    </div>
  );
}

export function AccountPage() {
  const { t, lang, errorText } = useI18n();
  const { user, setUser } = useAuth();
  const countries = useCountries();
  const [form, setForm] = useState({ firstName: user!.firstName, lastName: user!.lastName, countryCode: user!.countryCode, cityId: user!.cityId ?? "" });
  const cities = useCities(form.countryCode);
  const [msg, setMsg] = useState<{ kind: "error" | "success"; text: string } | null>(null);
  const [notifications, setNotifications] = useState<Notification[]>([]);

  useEffect(() => {
    api.get<{ notifications: Notification[] }>("/me/notifications").then((r) => setNotifications(r.notifications)).catch(() => undefined);
  }, []);

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setMsg(null);
    try {
      const r = await api.patch<{ user: User }>("/me", { ...form, cityId: form.cityId || null });
      setUser(r.user);
      setMsg({ kind: "success", text: t("common.saved") });
    } catch (err) {
      setMsg({ kind: "error", text: errorText((err as ApiRequestError).code) });
    }
  };

  const markRead = async () => {
    await api.post("/me/notifications/read");
    setNotifications((n) => n.map((x) => ({ ...x, readAt: x.readAt ?? new Date().toISOString() })));
  };

  return (
    <div className="mx-auto max-w-3xl px-4 py-10">
      <PageTitle sub={user!.email ?? user!.phone}>{t("nav.account")}</PageTitle>
      <div className="space-y-6">
        <EmailVerification />
        <CallRingingCard />
        {user!.roles.includes("pro") && <ProVerificationStatus />}
        <div className="grid gap-3 sm:grid-cols-2">
          <Link to="/courses" className="card p-4 font-semibold text-brand-800 hover:border-brand-300">
            {lang === "en" ? "My deliveries and rides" : "Mes livraisons et trajets"}
            <span className="block text-sm font-normal text-slate-600">NOHIVO FLASH · NOHIVO GO</span>
          </Link>
          <Link to="/partenaire" className="card p-4 font-semibold text-brand-800 hover:border-brand-300">
            {lang === "en" ? "Rider and driver space" : "Espace livreur et chauffeur"}
            <span className="block text-sm font-normal text-slate-600">{lang === "en" ? "Earn money with your vehicle" : "Gagnez de l'argent avec votre véhicule"}</span>
          </Link>
        </div>
        <form onSubmit={save} className="card space-y-4 p-6">
          {msg && <Alert kind={msg.kind}>{msg.text}</Alert>}
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={t("auth.firstName")}><input className="input" value={form.firstName} onChange={(e) => setForm({ ...form, firstName: e.target.value })} /></Field>
            <Field label={t("auth.lastName")}><input className="input" value={form.lastName} onChange={(e) => setForm({ ...form, lastName: e.target.value })} /></Field>
            <Field label={t("auth.country")}>
              <select className="input" value={form.countryCode} onChange={(e) => setForm({ ...form, countryCode: e.target.value, cityId: "" })}>
                {countries.map((c) => <option key={c.code} value={c.code}>{c.name}</option>)}
              </select>
            </Field>
            <Field label={t("auth.city")}>
              <select className="input" value={form.cityId} onChange={(e) => setForm({ ...form, cityId: e.target.value })}>
                <option value="">{t("common.select")}</option>
                {cities.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </Field>
          </div>
          <button className="btn-primary">{t("common.save")}</button>
        </form>

        <section className="card p-6">
          <h2 className="font-display font-bold text-lg text-ink">{lang === "en" ? "Appearance" : "Apparence"}</h2>
          <p className="mt-1 text-sm text-slate-500">
            {lang === "en"
              ? "Follow your device setting, or always use the light or dark theme."
              : "Suivre le réglage de votre appareil, ou toujours utiliser le thème clair ou sombre."}
          </p>
          <ThemeSwitcher full className="mt-4 max-w-md" />
        </section>

        <section className="card p-6">
          <div className="flex items-center justify-between">
            <h2 className="flex items-center gap-2 font-display font-bold text-lg text-ink"><Bell className="h-4 w-4" aria-hidden="true" />Notifications</h2>
            {notifications.some((n) => !n.readAt) && <button className="text-sm text-brand-700 underline" onClick={markRead}>{lang === "en" ? "Mark all as read" : "Tout marquer comme lu"}</button>}
          </div>
          {notifications.length === 0 ? (
            <p className="mt-3 text-sm text-slate-500">{lang === "en" ? "No notifications." : "Aucune notification."}</p>
          ) : (
            <ul className="mt-3 divide-y divide-slate-100">
              {notifications.map((n) => (
                <li key={n.id} className="py-3 text-sm">
                  <p className={n.readAt ? "text-slate-700" : "font-semibold text-slate-900"}>{n.title}</p>
                  {n.body && <p className="text-slate-600">{n.body}</p>}
                  <p className="text-xs text-slate-400">{new Date(n.createdAt).toLocaleString(lang === "en" ? "en-GB" : "fr-FR")}</p>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
