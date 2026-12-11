import { useEffect, useState, type ReactNode } from "react";
import { useLocation } from "react-router";
import { BadgeCheck, BellRing, Camera, ChevronDown, ImagePlus, Languages, Mail, MapPin, MessageCircle, Trash2, UserRound } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { Alert, Field, PageTitle } from "../components/ui";
import { api, ApiRequestError, fileUrl } from "../lib/api";
import { AVATAR_MAX, BANNER_MAX_H, BANNER_MAX_W, shrinkImage } from "../lib/images";
import { nameHint, useNameRules } from "../lib/names";
import { Avatar } from "../components/ProCard";
import { ProfileBanner } from "../components/ProfileBanner";
import { PhoneInput } from "../components/PhoneInput";
import { ThemeSwitcher } from "../components/ThemeSwitcher";
import { LanguageMenu } from "../components/LanguageMenu";
import { CallRingingCard } from "../components/CallRingingCard";
import { useAuth } from "../lib/auth";
import { useI18n } from "../lib/i18n";
import { useCities, useCountries } from "../lib/ref";
import type { User } from "../lib/types";

type Msg = { kind: "error" | "success"; text: string } | null;
type SectionId = "profil" | "email" | "whatsapp" | "pays" | "langue" | "appels";

/** One row of the settings list; it opens in place, one at a time. */
function Section({ id, icon: Icon, title, value, open, onToggle, children }: {
  id: SectionId; icon: LucideIcon; title: string; value?: ReactNode; open: boolean; onToggle: (id: SectionId) => void; children: ReactNode;
}) {
  return (
    <section id={id} className="scroll-mt-20">
      <button type="button" aria-expanded={open} aria-controls={`${id}-panel`} onClick={() => onToggle(id)}
        className="flex w-full items-center gap-3 px-4 py-4 text-left hover:bg-slate-50">
        <Icon className="h-5 w-5 shrink-0 text-brand-700" aria-hidden="true" />
        <span className="flex-1 font-semibold text-ink">{title}</span>
        {value && <span className="max-w-[45%] truncate text-sm text-slate-500">{value}</span>}
        <ChevronDown className={`h-4 w-4 shrink-0 text-slate-400 transition-transform ${open ? "rotate-180" : ""}`} aria-hidden="true" />
      </button>
      {open && <div id={`${id}-panel`} className="space-y-4 px-4 pb-5">{children}</div>}
    </section>
  );
}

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
    </>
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
            {countries.map((c) => <option key={c.code} value={c.code}>{c.name}</option>)}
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

const SECTIONS: SectionId[] = ["profil", "email", "whatsapp", "pays", "langue", "appels"];

/** Every change to the account in one place. */
export function SettingsPage() {
  const { t, lang } = useI18n();
  const { user } = useAuth();
  const { hash } = useLocation();
  const l = (fr: string, en: string) => (lang === "en" ? en : fr);
  const fromHash = (h: string) => (SECTIONS.includes(h.slice(1) as SectionId) ? (h.slice(1) as SectionId) : null);
  const [open, setOpen] = useState<SectionId | null>(() => fromHash(hash));
  useEffect(() => {
    const id = fromHash(hash);
    if (!id) return;
    setOpen(id);
    requestAnimationFrame(() => document.getElementById(id)?.scrollIntoView({ block: "start" }));
  }, [hash]);
  const toggle = (id: SectionId) => setOpen((o) => (o === id ? null : id));
  const countries = useCountries();
  const u = user!;

  const missing = <span className="font-medium text-gold-700">{l("À ajouter", "Add")}</span>;
  const emailValue = !u.email ? missing : u.emailVerifiedAt
    ? <span className="inline-flex items-center gap-1 text-brand-700"><BadgeCheck className="h-4 w-4" aria-hidden="true" />{l("Vérifié", "Verified")}</span>
    : <span className="font-medium text-gold-700">{l("À vérifier", "To verify")}</span>;

  return (
    <div className="mx-auto max-w-3xl px-4 py-10">
      <PageTitle>{l("Paramètres", "Settings")}</PageTitle>
      <div className="card divide-y divide-slate-100">
        <Section id="profil" icon={UserRound} title={l("Profil", "Profile")} value={`${u.firstName} ${u.lastName}`} open={open === "profil"} onToggle={toggle}>
          <ProfileSettings user={u} />
        </Section>
        <Section id="email" icon={Mail} title="E-mail" value={emailValue} open={open === "email"} onToggle={toggle}>
          <EmailSettings user={u} />
        </Section>
        <Section id="whatsapp" icon={MessageCircle} title="WhatsApp" value={u.whatsapp ?? missing} open={open === "whatsapp"} onToggle={toggle}>
          <WhatsAppSettings user={u} />
        </Section>
        <Section id="pays" icon={MapPin} title={l("Pays et ville", "Country and city")} value={countries.find((c) => c.code === u.countryCode)?.name ?? u.countryCode} open={open === "pays"} onToggle={toggle}>
          <PlaceSettings user={u} />
        </Section>
        <Section id="langue" icon={Languages} title={l("Langue et apparence", "Language and appearance")} open={open === "langue"} onToggle={toggle}>
          <div className="grid grid-cols-2 gap-2">
            <LanguageMenu full />
            <ThemeSwitcher full />
          </div>
        </Section>
        <Section id="appels" icon={BellRing} title={l("Appels", "Calls")} open={open === "appels"} onToggle={toggle}>
          <CallRingingCard />
        </Section>
      </div>
    </div>
  );
}
