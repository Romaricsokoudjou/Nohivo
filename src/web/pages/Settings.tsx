import { useEffect, useState, type ReactNode } from "react";
import { Link, Navigate, useLocation, useNavigate } from "react-router";
import {
  ArrowLeft, BadgeCheck, Bell, Camera, Check, ChevronRight, FileText, Fingerprint, Globe, ImagePlus, KeyRound, LogOut, Mail,
  MapPin, Megaphone, MessageCircle, Music, RotateCcw, ShieldCheck, Monitor, Moon, Sun, Trash2, UserRound, UserX,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { DocumentSheet, type DocumentKey } from "../components/DocumentSheet";
import { Alert, Field, PageTitle, PasswordInput } from "../components/ui";
import { api, ApiRequestError, fileUrl } from "../lib/api";
import { AVATAR_MAX, BANNER_MAX_H, BANNER_MAX_W, shrinkImage } from "../lib/images";
import { nameHint, useNameRules } from "../lib/names";
import { Avatar } from "../components/ProCard";
import { ProfileBanner } from "../components/ProfileBanner";
import { PhoneInput } from "../components/PhoneInput";
import { LANGUAGES } from "../components/LanguageMenu";
import { CallRingingCard } from "../components/CallRingingCard";
import { SoundSettings } from "../components/SoundSettings";
import { AdsSettings } from "../components/AdsSettings";
import { TwoFactorSettings } from "../components/TwoFactor";
import { useAuth } from "../lib/auth";
import { useI18n } from "../lib/i18n";
import { useTheme, type ThemeChoice } from "../lib/theme";
import { useCities, useCountries, flag } from "../lib/ref";
import { addPasskey, passkeyCancelled, passkeysAvailable } from "../lib/passkeys";
import type { User } from "../lib/types";
import { appBase } from "../lib/appBase";

type Msg = { kind: "error" | "success"; text: string } | null;
type ScreenId = "profil" | "email" | "whatsapp" | "pays" | "mot-de-passe" | "biometrie" | "double-verification" | "langue" | "apparence" | "notifications" | "sonnerie" | "publicites" | "filleuls" | "supprimer";
const SCREENS: ScreenId[] = ["profil", "email", "whatsapp", "pays", "mot-de-passe", "biometrie", "double-verification", "langue", "apparence", "notifications", "sonnerie", "publicites", "filleuls", "supprimer"];

function useSave() {
  const { errorText } = useI18n();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<Msg>(null);
  const run = async (fn: () => Promise<unknown>, done?: string) => {
    setBusy(true);
    setMsg(null);
    try {
      await fn();
      if (done) setMsg({ kind: "success", text: done });
      return true;
    } catch (e) {
      const x = e as ApiRequestError;
      setMsg({ kind: "error", text: x.issues?.length ? errorText("validation_failed") : errorText(x.code) });
      return false;
    } finally {
      setBusy(false);
    }
  };
  return { busy, msg, setMsg, run };
}

function ImageButton({ label, icon, onFile, disabled }: { label: string; icon: ReactNode; onFile: (f: File) => void; disabled?: boolean }) {
  return (
    <label className={`btn-primary inline-flex cursor-pointer items-center gap-2 text-sm ${disabled ? "pointer-events-none opacity-60" : ""}`}>
      {icon}{label}
      <input type="file" accept="image/*" className="sr-only" disabled={disabled}
        onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) onFile(f); }} />
    </label>
  );
}

function RemoveButton({ label, onClick, disabled }: { label: string; onClick: () => void; disabled?: boolean }) {
  return (
    <button type="button" className="btn-outline inline-flex items-center gap-1 text-sm text-red-700" disabled={disabled} onClick={onClick}>
      <Trash2 className="h-4 w-4" aria-hidden="true" />{label}
    </button>
  );
}

/** Photo, banner (professionals and companies) and name. */
function ProfileSettings({ user }: { user: User }) {
  const { t, lang } = useI18n();
  const { refresh, setUser } = useAuth();
  const l = (fr: string, en: string) => (lang === "en" ? en : fr);
  const { rules, reload } = useNameRules();
  const isPro = rules?.rule === "pro";
  const images = useSave();
  const names = useSave();
  const [firstName, setFirstName] = useState(user.firstName);
  const [lastName, setLastName] = useState(user.lastName);
  const fullName = `${user.firstName} ${user.lastName}`;

  const send = async (path: string, file: File, maxW: number, maxH: number) => {
    const fd = new FormData();
    fd.append("file", await shrinkImage(file, maxW, maxH));
    await api.post(path, fd);
    await refresh();
  };
  const drop = async (path: string) => { await api.del(path); await refresh(); };

  const saveName = (e: React.FormEvent) => {
    e.preventDefault();
    void names.run(async () => {
      const r = await api.patch<{ user: User }>("/me", { firstName, lastName });
      setUser(r.user);
      reload();
    }, t("common.saved"));
  };
  const lockedHint = nameHint(rules?.user, lang);
  const unchanged = firstName.trim() === user.firstName && lastName.trim() === user.lastName;

  return (
    <>
      <div className="overflow-hidden rounded-xl border border-slate-200">
        {isPro && <ProfileBanner src={fileUrl(user.bannerKey)} className="h-28" />}
        <div className={`flex items-end gap-3 px-4 pb-4 ${isPro ? "-mt-8" : "pt-4"}`}>
          <Avatar name={fullName} src={fileUrl(user.avatarKey)} size="h-16 w-16 text-lg" />
        </div>
      </div>
      {images.msg && <Alert kind={images.msg.kind}>{images.msg.text}</Alert>}
      <div className="flex flex-wrap gap-2">
        <ImageButton icon={<Camera className="h-4 w-4" aria-hidden="true" />} disabled={images.busy} label={l("Photo de profil", "Profile photo")}
          onFile={(f) => void images.run(() => send("/me/avatar", f, AVATAR_MAX, AVATAR_MAX))} />
        {user.avatarKey && <RemoveButton disabled={images.busy} label={l("Retirer la photo", "Remove photo")} onClick={() => void images.run(() => drop("/me/avatar"))} />}
        {isPro && rules?.pro && (
          <>
            <ImageButton icon={<ImagePlus className="h-4 w-4" aria-hidden="true" />} disabled={images.busy} label={l("Bannière", "Banner")}
              onFile={(f) => void images.run(() => send("/me/banner", f, BANNER_MAX_W, BANNER_MAX_H))} />
            {user.bannerKey && <RemoveButton disabled={images.busy} label={l("Retirer la bannière", "Remove banner")} onClick={() => void images.run(() => drop("/me/banner"))} />}
          </>
        )}
      </div>
      <form onSubmit={saveName} className="space-y-3 border-t border-slate-100 pt-4">
        {names.msg && <Alert kind={names.msg.kind}>{names.msg.text}</Alert>}
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label={t("auth.firstName")} hint={lockedHint}>
            <input className="input" required maxLength={80} disabled={!!lockedHint} value={firstName} onChange={(e) => setFirstName(e.target.value)} />
          </Field>
          <Field label={t("auth.lastName")}>
            <input className="input" required maxLength={80} disabled={!!lockedHint} value={lastName} onChange={(e) => setLastName(e.target.value)} />
          </Field>
        </div>
        {!lockedHint && <button className="btn-primary" disabled={names.busy || unchanged}>{t("common.save")}</button>}
      </form>
      {user.roles.includes("pro") && <ProNameSettings />}
    </>
  );
}

/** Public name shown in NOHIVO WORKERS and NOHIVO LINGO (Romaric, 2026-12-20: names and photos only in Paramètres). */
function ProNameSettings() {
  const { t, lang } = useI18n();
  const l = (fr: string, en: string) => (lang === "en" ? en : fr);
  const { rules, reload } = useNameRules();
  const save = useSave();
  const [current, setCurrent] = useState<string | null>(null);
  const [name, setName] = useState("");
  useEffect(() => {
    api.get<{ profile: { displayName: string } | null }>("/me/pro").then((r) => { setCurrent(r.profile?.displayName ?? null); setName(r.profile?.displayName ?? ""); }).catch(() => setCurrent(null));
  }, []);
  if (current === null) return null;
  const hint = nameHint(rules?.pro, lang);
  return (
    <form className="space-y-3 border-t border-slate-100 pt-4" onSubmit={(e) => {
      e.preventDefault();
      void save.run(async () => { await api.put("/me/pro/display-name", { displayName: name.trim() }); setCurrent(name.trim()); reload(); }, t("common.saved"));
    }}>
      {save.msg && <Alert kind={save.msg.kind}>{save.msg.text}</Alert>}
      <Field label={l("Nom affiché (WORKERS et LINGO)", "Public name (WORKERS and LINGO)")} hint={hint}>
        <input className="input" required minLength={2} maxLength={160} disabled={!!hint} value={name} onChange={(e) => setName(e.target.value)} />
      </Field>
      <button className="btn-primary" disabled={save.busy || !!hint || name.trim() === current}>{t("common.save")}</button>
    </form>
  );
}

/** Account verification by a code sent to the e-mail address, and change of address. */
function EmailSettings({ user }: { user: User }) {
  const { t, lang } = useI18n();
  const { refresh, setUser } = useAuth();
  const l = (fr: string, en: string) => (lang === "en" ? en : fr);
  const verify = useSave();
  const change = useSave();
  const [verifySent, setVerifySent] = useState(false);
  const [verifyCode, setVerifyCode] = useState("");
  const [changing, setChanging] = useState(!user.email);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [changeSent, setChangeSent] = useState(false);
  const [changeCode, setChangeCode] = useState("");
  const [devCode, setDevCode] = useState("");

  const requestVerify = () => void verify.run(async () => {
    const r = await api.post<{ devCode?: string }>("/auth/verify-email/request");
    setVerifySent(true);
    if (r.devCode) setDevCode(r.devCode);
  });
  const confirmVerify = (e: React.FormEvent) => {
    e.preventDefault();
    void verify.run(async () => {
      await api.post("/auth/verify-email/confirm", { code: verifyCode });
      await refresh();
      setDevCode("");
    });
  };
  const requestChange = (e: React.FormEvent) => {
    e.preventDefault();
    void change.run(async () => {
      const r = await api.post<{ devCode?: string }>("/me/email/request", { email, password });
      setChangeSent(true);
      setPassword("");
      if (r.devCode) setDevCode(r.devCode);
    });
  };
  const confirmChange = (e: React.FormEvent) => {
    e.preventDefault();
    void change.run(async () => {
      const r = await api.post<{ user: User }>("/me/email/confirm", { code: changeCode });
      setUser(r.user);
      setChanging(false);
      setChangeSent(false);
      setChangeCode("");
      setEmail("");
      setDevCode("");
    }, t("common.saved"));
  };

  return (
    <>
      {user.email && (
        <div className="space-y-3">
          <p className="break-all font-medium text-slate-800">{user.email}</p>
          {user.emailVerifiedAt ? (
            <p className="flex items-center gap-2 text-sm font-medium text-brand-700"><BadgeCheck className="h-4 w-4" aria-hidden="true" />{l("Compte vérifié", "Account verified")}</p>
          ) : (
            <div className="space-y-3 rounded-xl border border-gold-300 bg-amber-50 p-4">
              {verify.msg && <Alert kind={verify.msg.kind}>{verify.msg.text}</Alert>}
              {!verifySent ? (
                <button type="button" className="btn-gold" disabled={verify.busy} onClick={requestVerify}>{l("Vérifier mon compte", "Verify my account")}</button>
              ) : (
                <form onSubmit={confirmVerify} className="space-y-2">
                  <p className="text-sm text-amber-900">{l("Code envoyé par e-mail.", "Code sent by e-mail.")}</p>
                  <div className="flex gap-2">
                    <input className="input max-w-40" inputMode="numeric" autoComplete="one-time-code" maxLength={6} required placeholder={t("auth.code")} value={verifyCode} onChange={(e) => setVerifyCode(e.target.value)} />
                    <button className="btn-primary" disabled={verify.busy}>{t("auth.confirm")}</button>
                  </div>
                  <button type="button" className="text-sm text-brand-700 underline" disabled={verify.busy} onClick={requestVerify}>{l("Renvoyer le code", "Send the code again")}</button>
                </form>
              )}
            </div>
          )}
        </div>
      )}
      {devCode && <p className="text-xs text-slate-600">{t("auth.devCode", { code: devCode })}</p>}
      {!changing ? (
        <button type="button" className="text-sm text-brand-700 underline" onClick={() => setChanging(true)}>{l("Changer l'adresse e-mail", "Change e-mail address")}</button>
      ) : (
        <div className="space-y-3 border-t border-slate-100 pt-4">
          {change.msg && <Alert kind={change.msg.kind}>{change.msg.text}</Alert>}
          {!changeSent ? (
            <form onSubmit={requestChange} className="grid gap-3 sm:grid-cols-2">
              <Field label={l("Nouvelle adresse e-mail", "New e-mail address")}><input className="input" type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} /></Field>
              <Field label={t("auth.password")}><input className="input" type="password" required autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} /></Field>
              <div className="flex gap-2 sm:col-span-2">
                <button className="btn-primary" disabled={change.busy}>{t("auth.sendCode")}</button>
                {user.email && <button type="button" className="btn-outline" onClick={() => setChanging(false)}>{l("Annuler", "Cancel")}</button>}
              </div>
            </form>
          ) : (
            <form onSubmit={confirmChange} className="space-y-2">
              <p className="break-all text-sm text-slate-700">{l(`Code envoyé à ${email}.`, `Code sent to ${email}.`)}</p>
              <div className="flex gap-2">
                <input className="input max-w-40" inputMode="numeric" autoComplete="one-time-code" maxLength={6} required placeholder={t("auth.code")} value={changeCode} onChange={(e) => setChangeCode(e.target.value)} />
                <button className="btn-primary" disabled={change.busy}>{t("auth.confirm")}</button>
              </div>
            </form>
          )}
        </div>
      )}
    </>
  );
}

/** WhatsApp contact, added later if it was skipped at sign-up, or changed. */
function WhatsAppSettings({ user }: { user: User }) {
  const { t, lang } = useI18n();
  const { setUser } = useAuth();
  const [value, setValue] = useState(user.whatsapp ?? "");
  const { busy, msg, setMsg, run } = useSave();
  const save = (e: React.FormEvent) => {
    e.preventDefault();
    if (!value) return setMsg({ kind: "error", text: lang === "en" ? "Enter a number." : "Entrez un numéro." });
    void run(async () => {
      const r = await api.patch<{ user: User }>("/me", { whatsapp: value });
      setUser(r.user);
    }, t("common.saved"));
  };
  return (
    <form onSubmit={save} className="space-y-3">
      {msg && <Alert kind={msg.kind}>{msg.text}</Alert>}
      <PhoneInput value={value} onChange={setValue} country={user.countryCode} required />
      <button className="btn-primary" disabled={busy || value === (user.whatsapp ?? "")}>{t("common.save")}</button>
    </form>
  );
}

function PlaceSettings({ user }: { user: User }) {
  const { t } = useI18n();
  const { setUser } = useAuth();
  const countries = useCountries();
  const [countryCode, setCountryCode] = useState(user.countryCode);
  const [cityId, setCityId] = useState(user.cityId ?? "");
  const cities = useCities(countryCode);
  const { busy, msg, run } = useSave();
  const save = (e: React.FormEvent) => {
    e.preventDefault();
    void run(async () => {
      const r = await api.patch<{ user: User }>("/me", { countryCode, cityId: cityId || null });
      setUser(r.user);
    }, t("common.saved"));
  };
  return (
    <form onSubmit={save} className="space-y-3">
      {msg && <Alert kind={msg.kind}>{msg.text}</Alert>}
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label={t("auth.country")}>
          <select className="input" value={countryCode} onChange={(e) => { setCountryCode(e.target.value); setCityId(""); }}>
            {countries.map((c) => <option key={c.code} value={c.code}>{flag(c.code)} {c.name}</option>)}
          </select>
        </Field>
        <Field label={t("auth.city")}>
          <select className="input" value={cityId} onChange={(e) => setCityId(e.target.value)}>
            <option value="">{t("common.select")}</option>
            {cities.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </Field>
      </div>
      <button className="btn-primary" disabled={busy}>{t("common.save")}</button>
    </form>
  );
}

/** New password after the current one; the account's other devices are signed out. */
function PasswordSettings() {
  const { t, lang } = useI18n();
  const l = (fr: string, en: string) => (lang === "en" ? en : fr);
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [again, setAgain] = useState("");
  const { busy, msg, run } = useSave();
  const longEnough = next.length >= 8;
  const same = next.length > 0 && next === again;
  const save = (e: React.FormEvent) => {
    e.preventDefault();
    void run(async () => {
      await api.post("/me/password", { current, next });
      setCurrent(""); setNext(""); setAgain("");
    }, l("Mot de passe changé.", "Password changed."));
  };
  const rule = (ok: boolean, text: string) => (
    <li className={`flex items-center gap-2 text-sm ${ok ? "text-brand-700" : "text-slate-500"}`}>
      {ok
        ? <span className="flex h-5 w-5 items-center justify-center rounded-full bg-brand-700 text-white"><Check className="h-3 w-3" aria-hidden="true" /></span>
        : <span className="h-5 w-5 rounded-full border-2 border-slate-300" aria-hidden="true" />}
      {text}
    </li>
  );
  return (
    <form onSubmit={save} className="space-y-4">
      {msg && <Alert kind={msg.kind}>{msg.text}</Alert>}
      <Field label={l("Mot de passe actuel", "Current password")}>
        <PasswordInput autoComplete="current-password" required value={current} onChange={(e) => setCurrent(e.target.value)} />
      </Field>
      <Field label={l("Nouveau mot de passe", "New password")}>
        <PasswordInput autoComplete="new-password" required maxLength={200} value={next} onChange={(e) => setNext(e.target.value)} />
      </Field>
      <Field label={l("Confirmer", "Confirm")}>
        <PasswordInput autoComplete="new-password" required maxLength={200} value={again} onChange={(e) => setAgain(e.target.value)} />
      </Field>
      <ul className="space-y-2">
        {rule(longEnough, l("8 caractères minimum", "At least 8 characters"))}
        {rule(same, l("Les deux mots de passe sont identiques", "Both passwords match"))}
      </ul>
      <button className="btn-primary w-full" disabled={busy || !current || !longEnough || !same}>{t("common.save")}</button>
      <p className="text-center text-xs text-slate-500">{l("Vos autres appareils seront déconnectés.", "Your other devices will be signed out.")}</p>
    </form>
  );
}

interface PasskeyRow { id: string; deviceName: string | null; createdAt: string; lastUsedAt: string | null }

/** Fingerprint or face sign-in on this device (passkeys), and the list of devices that have it. */
function BiometricSettings() {
  const { lang, errorText } = useI18n();
  const l = (fr: string, en: string) => (lang === "en" ? en : fr);
  const [available, setAvailable] = useState<boolean | null>(null);
  const [keys, setKeys] = useState<PasskeyRow[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<Msg>(null);
  const load = () => api.get<{ passkeys: PasskeyRow[] }>("/me/passkeys").then((r) => setKeys(r.passkeys)).catch(() => setKeys([]));
  useEffect(() => { void passkeysAvailable().then(setAvailable); void load(); }, []);

  const add = async () => {
    setBusy(true);
    setMsg(null);
    try {
      await addPasskey();
      await load();
      setMsg({ kind: "success", text: l("Activée sur cet appareil.", "Turned on for this device.") });
    } catch (e) {
      if (!passkeyCancelled(e)) setMsg({ kind: "error", text: e instanceof ApiRequestError ? errorText(e.code) : l("L'appareil a refusé. Réessayez.", "The device refused. Try again.") });
    } finally {
      setBusy(false);
    }
  };
  const remove = async (id: string) => {
    setBusy(true);
    setMsg(null);
    try {
      await api.del(`/me/passkeys/${id}`);
      await load();
    } catch (e) {
      setMsg({ kind: "error", text: errorText((e as ApiRequestError).code) });
    } finally {
      setBusy(false);
    }
  };
  const date = (iso: string) => new Date(iso).toLocaleDateString(lang === "en" ? "en-GB" : "fr-FR", { day: "numeric", month: "short", year: "numeric" });

  return (
    <div className="space-y-4">
      {msg && <Alert kind={msg.kind}>{msg.text}</Alert>}
      <div className="flex items-center gap-3 rounded-xl bg-brand-50 p-4">
        <Fingerprint className="h-7 w-7 shrink-0 text-brand-700" aria-hidden="true" />
        <p className="text-sm text-slate-700">{l("Connectez-vous avec votre empreinte ou votre visage, sans mot de passe.", "Sign in with your fingerprint or face, without a password.")}</p>
      </div>
      {available === false ? (
        <p className="text-sm text-slate-600">{l("Pas disponible sur cet appareil. Ouvrez nohivo.space dans le navigateur de votre téléphone.", "Not available on this device. Open nohivo.space in your phone's browser.")}</p>
      ) : (
        <button type="button" className="btn-primary w-full" disabled={busy || available === null} onClick={add}>
          <Fingerprint className="h-4 w-4" aria-hidden="true" />{l("Activer sur cet appareil", "Turn on for this device")}
        </button>
      )}
      {!!keys?.length && (
        <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200">
          {keys.map((k) => (
            <li key={k.id} className="flex items-center justify-between gap-3 px-4 py-3 text-sm">
              <span>
                <span className="block font-medium text-slate-800">{k.deviceName ?? l("Appareil", "Device")}</span>
                <span className="text-xs text-slate-500">{date(k.lastUsedAt ?? k.createdAt)}</span>
              </span>
              <button type="button" className="text-sm font-medium text-red-700" disabled={busy} onClick={() => remove(k.id)}>{l("Retirer", "Remove")}</button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function ChoiceList<T extends string>({ items, value, onPick }: { items: { id: T; label: string; icon?: LucideIcon }[]; value: T; onPick: (id: T) => void }) {
  return (
    <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200">
      {items.map(({ id, label, icon: Icon }) => (
        <li key={id}>
          <button type="button" aria-pressed={value === id} onClick={() => onPick(id)} className="flex min-h-12 w-full items-center gap-3 px-4 text-left">
            {Icon && <Icon className="h-5 w-5 text-slate-500" aria-hidden="true" />}
            <span className={`flex-1 ${value === id ? "font-semibold text-brand-800" : "text-slate-700"}`}>{label}</span>
            {value === id && <Check className="h-5 w-5 text-brand-700" aria-hidden="true" />}
          </button>
        </li>
      ))}
    </ul>
  );
}

function LanguageSettings() {
  const { lang, setLang } = useI18n();
  const { user, setUser } = useAuth();
  const pick = async (code: (typeof LANGUAGES)[number]["code"]) => {
    if (code === lang) return;
    setLang(code);
    if (user) {
      const r = await api.patch<{ user: User }>("/me", { language: code }).catch(() => null);
      if (r?.user) setUser(r.user);
    }
  };
  return <ChoiceList items={LANGUAGES.map((x) => ({ id: x.code, label: x.name }))} value={lang as (typeof LANGUAGES)[number]["code"]} onPick={pick} />;
}

function themeLabels(l: (fr: string, en: string) => string): Record<ThemeChoice, string> {
  return { system: l("Comme le téléphone", "Same as the device"), light: l("Clair", "Light"), dark: l("Sombre", "Dark") };
}

function AppearanceSettings() {
  const { lang } = useI18n();
  const l = (fr: string, en: string) => (lang === "en" ? en : fr);
  const { choice, setChoice } = useTheme();
  const labels = themeLabels(l);
  return (
    <ChoiceList
      items={[
        { id: "system" as ThemeChoice, label: labels.system, icon: Monitor },
        { id: "light" as ThemeChoice, label: labels.light, icon: Sun },
        { id: "dark" as ThemeChoice, label: labels.dark, icon: Moon },
      ]}
      value={choice}
      onPick={setChoice}
    />
  );
}

/** Deletion of the account by its owner: identifier retyped and password. */
function DeleteSettings({ user }: { user: User }) {
  const { lang } = useI18n();
  const { setUser } = useAuth();
  const navigate = useNavigate();
  const l = (fr: string, en: string) => (lang === "en" ? en : fr);
  const [confirm, setConfirm] = useState("");
  const [password, setPassword] = useState("");
  const { busy, msg, run } = useSave();
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    void run(async () => {
      await api.post("/me/delete", { confirm, password });
      setUser(null);
      navigate("/", { replace: true });
    });
  };
  return (
    <form onSubmit={submit} className="space-y-4">
      <div className="rounded-xl bg-red-50 p-4 text-red-900">
        <p className="font-bold">{l("Définitif", "Permanent")}</p>
        <p className="text-sm">{l("Nom, e-mail, WhatsApp et photo sont effacés. Vous ne pourrez plus vous connecter.", "Name, e-mail, WhatsApp and photo are erased. You will no longer be able to sign in.")}</p>
      </div>
      {msg && <Alert kind={msg.kind}>{msg.text}</Alert>}
      <Field label={l(`Tapez votre identifiant ${user.memberId}`, `Type your identifier ${user.memberId}`)}>
        <input className="input font-mono uppercase" required autoComplete="off" maxLength={12} value={confirm} onChange={(e) => setConfirm(e.target.value)} />
      </Field>
      <Field label={l("Mot de passe", "Password")}>
        <PasswordInput autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
      </Field>
      <button className="btn w-full bg-red-700 text-white hover:bg-red-800" disabled={busy || confirm.trim().toUpperCase() !== user.memberId.toUpperCase() || !password}>
        {l("Supprimer mon compte", "Delete my account")}
      </button>
      <Link to={`${appBase(window.location.pathname)}/parametres`} className="block text-center text-sm font-semibold text-brand-700">{l("Annuler", "Cancel")}</Link>
    </form>
  );
}

function Row({ to, icon: Icon, label, value, danger, onClick }: { to?: string; icon: LucideIcon; label: string; value?: ReactNode; danger?: boolean; onClick?: () => void }) {
  const inner = (
    <>
      <Icon className={`h-5 w-5 shrink-0 ${danger ? "text-red-700" : "text-brand-700"}`} aria-hidden="true" />
      <span className={`flex-1 font-semibold ${danger ? "text-red-700" : "text-ink"}`}>{label}</span>
      {value && <span className="max-w-[45%] truncate text-sm text-slate-500">{value}</span>}
      {to && !danger && <ChevronRight className="h-4 w-4 shrink-0 text-slate-400" aria-hidden="true" />}
    </>
  );
  const cls = "flex min-h-14 w-full items-center gap-3 px-4 text-left hover:bg-slate-50";
  return to ? <Link to={to} className={cls}>{inner}</Link> : <button type="button" className={cls} onClick={onClick}>{inner}</button>;
}

function Group({ title, children }: { title?: string; children: ReactNode }) {
  return (
    <section>
      {title && <h2 className="mb-2 px-1 text-xs font-bold uppercase tracking-wider text-slate-500">{title}</h2>}
      <div className="card divide-y divide-slate-100 overflow-hidden">{children}</div>
    </section>
  );
}

/** Every change to the account in one place: a list, each row opening its own screen. */
export function SettingsPage() {
  const { lang } = useI18n();
  const { user, logout } = useAuth();
  const { choice } = useTheme();
  const { hash, pathname } = useLocation();
  const navigate = useNavigate();
  const l = (fr: string, en: string) => (lang === "en" ? en : fr);
  const countries = useCountries();
  // NOHIVO STORE, PLACE and ADMIN show these settings inside their own frame: links and sign-out stay there.
  const base = appBase(pathname);
  // NOHIVO LINGO: strictly the teacher's interface, links and sign-out stay in LINGO.
  const inLingo = pathname.startsWith("/lingo");
  const root = inLingo ? "/lingo/parametres" : `${base}/parametres`;
  const id = hash.slice(1) as ScreenId;
  const screen = SCREENS.includes(id) ? id : null;
  useEffect(() => { window.scrollTo(0, 0); }, [screen]);
  const u = user!;
  // The documents open over the settings, so that PLACE, STORE, WORKERS, RIDE and LINGO never send the person to NOHIVO.
  const [doc, setDoc] = useState<DocumentKey | null>(null);

  const missing = <span className="font-medium text-gold-700">{l("À ajouter", "Add")}</span>;
  const emailValue = !u.email ? missing : u.emailVerifiedAt
    ? <span className="inline-flex items-center gap-1 text-brand-700"><BadgeCheck className="h-4 w-4" aria-hidden="true" />{l("Vérifié", "Verified")}</span>
    : <span className="font-medium text-gold-700">{l("À vérifier", "To verify")}</span>;

  const titles: Record<ScreenId, string> = {
    profil: l("Profil", "Profile"),
    email: "E-mail",
    whatsapp: "WhatsApp",
    pays: l("Pays et ville", "Country and city"),
    "mot-de-passe": l("Mot de passe", "Password"),
    biometrie: l("Empreinte ou visage", "Fingerprint or face"),
    "double-verification": l("Double vérification", "Double verification"),
    langue: l("Langue", "Language"),
    apparence: l("Apparence", "Appearance"),
    notifications: "Notifications",
    sonnerie: l("Sonnerie", "Ringtone"),
    publicites: l("Publicités", "Ads"),
    filleuls: l("Mes filleuls", "My referees"),
    supprimer: l("Supprimer le compte", "Delete the account"),
  };

  // Mes filleuls moved to Mon compte (Romaric, 2026-12-20): old links still land there.
  if (screen === "filleuls") return <Navigate to={`${pathname.startsWith("/lingo") ? "/lingo" : base}/compte#filleuls`} replace />;
  if (screen) {
    return (
      <div className="mx-auto max-w-xl px-4 py-6">
        <div className="mb-5 flex items-center gap-2">
          <Link to={root} aria-label={l("Retour", "Back")} className="-ml-2 flex h-11 w-11 items-center justify-center rounded-full text-ink hover:bg-slate-100">
            <ArrowLeft className="h-5 w-5" aria-hidden="true" />
          </Link>
          <h1 className="font-display text-2xl font-bold text-ink">{titles[screen]}</h1>
        </div>
        <div className="card space-y-4 p-5">
          {screen === "profil" && <ProfileSettings user={u} />}
          {screen === "email" && <EmailSettings user={u} />}
          {screen === "whatsapp" && <WhatsAppSettings user={u} />}
          {screen === "pays" && <PlaceSettings user={u} />}
          {screen === "mot-de-passe" && <PasswordSettings />}
          {screen === "biometrie" && <BiometricSettings />}
          {screen === "double-verification" && <TwoFactorSettings />}
          {screen === "langue" && <LanguageSettings />}
          {screen === "apparence" && <AppearanceSettings />}
          {screen === "notifications" && <CallRingingCard />}
          {screen === "sonnerie" && <SoundSettings />}
          {screen === "publicites" && <AdsSettings />}
          {screen === "supprimer" && base !== "/admin" && <DeleteSettings user={u} />}
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-xl space-y-6 px-4 py-8">
      <PageTitle>{l("Paramètres", "Settings")}</PageTitle>
      <Group title={l("Compte", "Account")}>
        <Row to="#profil" icon={UserRound} label={titles.profil} value={`${u.firstName} ${u.lastName}`} />
        <Row to="#email" icon={Mail} label="E-mail" value={emailValue} />
        <Row to="#whatsapp" icon={MessageCircle} label="WhatsApp" value={u.whatsapp ?? missing} />
        <Row to="#pays" icon={MapPin} label={titles.pays} value={countries.find((c) => c.code === u.countryCode)?.name ?? u.countryCode} />
      </Group>
      <Group title={l("Sécurité", "Security")}>
        <Row to="#mot-de-passe" icon={KeyRound} label={titles["mot-de-passe"]} />
        <Row to="#biometrie" icon={Fingerprint} label={titles.biometrie} />
        <Row to="#double-verification" icon={ShieldCheck} label={titles["double-verification"]} value={u.security?.twoFactor ? l("Activée", "On") : undefined} />
      </Group>
      <Group title={l("Préférences", "Preferences")}>
        <Row to="#langue" icon={Globe} label={titles.langue} value={LANGUAGES.find((x) => x.code === lang)?.name} />
        <Row to="#apparence" icon={Sun} label={titles.apparence} value={themeLabels(l)[choice]} />
        <Row to="#notifications" icon={Bell} label="Notifications" />
        <Row to="#sonnerie" icon={Music} label={titles.sonnerie} />
        {base === "" && !inLingo && <Row to="#publicites" icon={Megaphone} label={titles.publicites} />}
        <Row onClick={() => setDoc("confidentialite")} icon={ShieldCheck} label={l("Confidentialité", "Privacy")} />
        <Row onClick={() => setDoc("remboursement")} icon={RotateCcw} label={l("Remboursement et annulation", "Refunds and cancellation")} />
        <Row onClick={() => setDoc("conditions")} icon={FileText} label={l("Conditions générales", "Terms and conditions")} />
      </Group>
      <Group>
        <Row icon={LogOut} label={l("Déconnexion", "Sign out")} onClick={async () => { await logout(); navigate(inLingo ? "/lingo" : base || "/"); }} />
        {base !== "/admin" && <Row to="#supprimer" icon={UserX} label={titles.supprimer} danger />}
      </Group>
      <DocumentSheet doc={doc} onClose={() => setDoc(null)} />
    </div>
  );
}
