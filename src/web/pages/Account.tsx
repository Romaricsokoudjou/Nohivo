import { useEffect, useState } from "react";
import { Link } from "react-router";
import { BadgeCheck, Bell, Camera, ImagePlus, Trash2 } from "lucide-react";
import { Alert, Field, PageTitle, VerifiedBadge } from "../components/ui";
import { PRO_SIGNUP_PATH } from "../lib/platform";
import { ITEM_STEP, type ProFileChecklist } from "../lib/proFile";
import { api, ApiRequestError, fileUrl } from "../lib/api";
import { AVATAR_MAX, BANNER_MAX_H, BANNER_MAX_W, shrinkImage } from "../lib/images";
import { nameHint, useNameRules, type NameRules } from "../lib/names";
import { Avatar } from "../components/ProCard";
import { ProfileBanner } from "../components/ProfileBanner";
import { useAuth } from "../lib/auth";
import { useI18n } from "../lib/i18n";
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

/** The member identifier, to give to the people one invites, and whether the account is active yet. */
function MemberIdCard({ user }: { user: User }) {
  const { lang } = useI18n();
  const l = (fr: string, en: string) => (lang === "en" ? en : fr);
  const active = !!user.activatedAt;
  return (
    <div className="card flex flex-wrap items-center justify-between gap-3 p-5">
      <div>
        <p className="text-sm text-slate-600">{l("Votre identifiant NOHIVO", "Your NOHIVO identifier")}</p>
        <p className="select-all font-mono text-2xl font-bold tracking-widest text-brand-900">{user.memberId}</p>
      </div>
      <div className="text-right">
        <span className={`inline-block rounded-full px-3 py-1 text-sm font-semibold ${active ? "bg-emerald-50 text-emerald-800" : "bg-amber-50 text-amber-900"}`}>
          {active ? l("Actif", "Active") : l("En attente d'activation", "Awaiting activation")}
        </span>
        {!active && (
          <p className="mt-1 max-w-64 text-xs text-slate-500">
            {l("Votre identifiant devient actif après le paiement de votre première commande.", "Your identifier becomes active once your first order is paid.")}
          </p>
        )}
      </div>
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

/**
 * Profile photo for every account; professionals and companies also get a banner,
 * shown at the top of their public page with a dark fade toward the top.
 */
function ProfileImages({ user, rules }: { user: User; rules: NameRules | null }) {
  const { lang, errorText } = useI18n();
  const { refresh } = useAuth();
  const l = (fr: string, en: string) => (lang === "en" ? en : fr);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ kind: "error" | "success"; text: string } | null>(null);
  const isPro = rules?.rule === "pro";
  const hasProProfile = !!rules?.pro;
  const name = `${user.firstName} ${user.lastName}`;

  const run = async (fn: () => Promise<unknown>, done: string) => {
    setBusy(true);
    setMsg(null);
    try {
      await fn();
      await refresh();
      setMsg({ kind: "success", text: done });
    } catch (e) {
      setMsg({ kind: "error", text: errorText((e as ApiRequestError).code) });
    } finally {
      setBusy(false);
    }
  };
  const send = async (path: string, file: File, maxW: number, maxH: number) => {
    const fd = new FormData();
    fd.append("file", await shrinkImage(file, maxW, maxH));
    return api.post(path, fd);
  };

  return (
    <section className="card overflow-hidden">
      {isPro && (
        <ProfileBanner src={fileUrl(user.bannerKey)} className="h-32 sm:h-44" />
      )}
      <div className={`flex flex-wrap items-end gap-4 px-6 pb-6 ${isPro ? "-mt-10" : "pt-6"}`}>
        <div className="relative">
          <Avatar name={name} src={fileUrl(user.avatarKey)} size="h-20 w-20 text-xl" />
        </div>
        <div className="min-w-0 flex-1">
          <p className="font-display text-lg font-bold text-ink">{name}</p>
          <p className="text-xs text-slate-500">{l("JPG, PNG ou WebP.", "JPG, PNG or WebP.")}</p>
        </div>
      </div>
      <div className="space-y-3 border-t border-slate-100 px-6 py-4">
        {msg && <Alert kind={msg.kind}>{msg.text}</Alert>}
        <div className="flex flex-wrap gap-2">
          <ImageButton icon={<Camera className="h-4 w-4" aria-hidden="true" />} disabled={busy}
            label={user.avatarKey ? l("Changer la photo de profil", "Change profile photo") : l("Ajouter une photo de profil", "Add a profile photo")}
            onFile={(f) => run(() => send("/me/avatar", f, AVATAR_MAX, AVATAR_MAX), l("Photo de profil enregistrée.", "Profile photo saved."))} />
          {user.avatarKey && (
            <button type="button" className="btn-outline inline-flex items-center gap-1 text-sm text-red-700" disabled={busy}
              onClick={() => run(() => api.del("/me/avatar"), l("Photo de profil retirée.", "Profile photo removed."))}>
              <Trash2 className="h-4 w-4" aria-hidden="true" />{l("Retirer la photo", "Remove photo")}
            </button>
          )}
        </div>
        {isPro && (hasProProfile ? (
          <div className="flex flex-wrap gap-2">
            <ImageButton icon={<ImagePlus className="h-4 w-4" aria-hidden="true" />} disabled={busy}
              label={user.bannerKey ? l("Changer la bannière", "Change banner") : l("Ajouter une bannière", "Add a banner")}
              onFile={(f) => run(() => send("/me/banner", f, BANNER_MAX_W, BANNER_MAX_H), l("Bannière enregistrée.", "Banner saved."))} />
            {user.bannerKey && (
              <button type="button" className="btn-outline inline-flex items-center gap-1 text-sm text-red-700" disabled={busy}
                onClick={() => run(() => api.del("/me/banner"), l("Bannière retirée.", "Banner removed."))}>
                <Trash2 className="h-4 w-4" aria-hidden="true" />{l("Retirer la bannière", "Remove banner")}
              </button>
            )}
            <p className="w-full text-xs text-slate-500">{l("Image large conseillée (par exemple 1500 × 500). Elle s'affiche en haut de votre page publique.", "A wide image works best (for example 1500 × 500). It appears at the top of your public page.")}</p>
          </div>
        ) : (
          <p className="text-xs text-slate-500">{l("Créez votre profil professionnel pour ajouter une bannière.", "Create your professional profile to add a banner.")}</p>
        ))}
      </div>
    </section>
  );
}

function ImageButton({ label, icon, onFile, disabled }: { label: string; icon: React.ReactNode; onFile: (f: File) => void; disabled?: boolean }) {
  return (
    <label className={`btn-primary inline-flex cursor-pointer items-center gap-2 text-sm ${disabled ? "pointer-events-none opacity-60" : ""}`}>
      {icon}{label}
      <input type="file" accept="image/*" className="sr-only" disabled={disabled}
        onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) onFile(f); }} />
    </label>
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
  const { rules, reload: reloadRules } = useNameRules();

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
    reloadRules();
  };

  const markRead = async () => {
    await api.post("/me/notifications/read");
    setNotifications((n) => n.map((x) => ({ ...x, readAt: x.readAt ?? new Date().toISOString() })));
  };

  return (
    <div className="mx-auto max-w-3xl px-4 py-10">
      <PageTitle sub={user!.email ?? user!.phone}>{t("nav.account")}</PageTitle>
      <div className="space-y-6">
        <ProfileImages user={user!} rules={rules} />
        <MemberIdCard user={user!} />
        <EmailVerification />
        <CallRingingCard />
        {user!.roles.includes("pro") && <ProVerificationStatus />}
        <div className="grid gap-3 sm:grid-cols-2">
          <Link to="/courses" className="card p-4 font-semibold text-brand-800 hover:border-brand-300">
            {lang === "en" ? "My deliveries and rides" : "Mes livraisons et trajets"}
            <span className="block text-sm font-normal text-slate-600">NOHIVO FLASH · NOHIVO GO</span>
          </Link>
        </div>
        <form onSubmit={save} className="card space-y-4 p-6">
          {msg && <Alert kind={msg.kind}>{msg.text}</Alert>}
          {nameHint(rules?.user, lang) && <p className="text-xs text-slate-500">{nameHint(rules?.user, lang)}</p>}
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
