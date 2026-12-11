import { useEffect, useState } from "react";
import { Link } from "react-router";
import { BadgeCheck, Bell, Camera, HandCoins, ImagePlus, Pencil, Share2, Trash2 } from "lucide-react";
import { Alert, Field, PageTitle, VerifiedBadge } from "../components/ui";
import { PRO_SIGNUP_PATH } from "../lib/platform";
import { ITEM_STEP, type ProFileChecklist } from "../lib/proFile";
import { api, ApiRequestError, fileUrl } from "../lib/api";
import { AVATAR_MAX, BANNER_MAX_H, BANNER_MAX_W, shrinkImage } from "../lib/images";
import { nameHint, useNameRules, type NameRules } from "../lib/names";
import { Avatar } from "../components/ProCard";
import { ProfileBanner } from "../components/ProfileBanner";
import { PhoneInput } from "../components/PhoneInput";
import { WHATSAPP_REQUIRED } from "../lib/dialCodes";
import { useAuth } from "../lib/auth";
import { useI18n } from "../lib/i18n";
import { useCities, useCountries } from "../lib/ref";
import type { User } from "../lib/types";
import { CallRingingCard } from "../components/CallRingingCard";
import { localeOf, pick } from "../lib/lang";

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
  const l = (fr: string, en: string, vars?: readonly (string | number)[]) => pick(lang, fr, en, vars);
  const active = !!user.activatedAt;
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const link = `${window.location.origin}/inscription?parrain=${user.memberId}`;

  const share = async () => {
    const text = l("Rejoins NOHIVO avec mon identifiant {0}", "Join NOHIVO with my identifier {0}", [user.memberId]);
    try {
      if (navigator.share) return await navigator.share({ title: "NOHIVO", text, url: link });
      await navigator.clipboard.writeText(`${text} : ${link}`);
      setCopied(true);
    } catch {
      /* sharing cancelled */
    }
  };

  return (
    <div className="card p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-sm text-slate-600">{l("Votre identifiant NOHIVO", "Your NOHIVO identifier")}</p>
          <p className="select-all font-mono text-2xl font-bold tracking-widest text-brand-900">{user.memberId}</p>
        </div>
        {active ? (
          <button type="button" className="btn-gold" onClick={share}>
            <Share2 className="h-4 w-4" aria-hidden="true" />{copied ? l("Lien copié", "Link copied") : l("Partager", "Share")}
          </button>
        ) : (
          <button type="button" className="btn-gold" aria-expanded={open} aria-controls="partner-steps" onClick={() => setOpen((o) => !o)}>
            <HandCoins className="h-4 w-4" aria-hidden="true" />{l("Devenir partenaire", "Become a partner")}
          </button>
        )}
      </div>
      {active && (
        <p className="mt-3 text-sm text-slate-600">
          {l("Partenaire actif : vous gagnez 3,5 % sur chaque course GO et livraison faite par les chauffeurs et livreurs que vous avez invités.", "Active partner: you earn 3.5% on every GO ride and delivery made by the drivers and couriers you invited.")}
        </p>
      )}
      {!active && open && (
        <div id="partner-steps" className="mt-4 border-t border-slate-100 pt-4">
          <ol className="space-y-2 text-sm text-slate-700">
            <li className="flex gap-3"><span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-brand-800 text-xs font-bold text-gold-300">1</span>{l("Faites votre première commande, par exemple une course NOHIVO GO.", "Place your first order, for example a NOHIVO GO ride.")}</li>
            <li className="flex gap-3"><span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-brand-800 text-xs font-bold text-gold-300">2</span>{l("Votre identifiant devient actif : partagez-le avec vos amis.", "Your identifier becomes active: share it with your friends.")}</li>
            <li className="flex gap-3"><span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-brand-800 text-xs font-bold text-gold-300">3</span>{l("Invitez des chauffeurs et des livreurs : gagnez 3,5 % sur chaque course GO et livraison qu'ils font.", "Invite drivers and couriers: earn 3.5% on every GO ride and delivery they make.")}</li>
          </ol>
          <Link to="/go" className="btn-primary mt-4 w-full sm:w-auto">{l("Commander une course GO", "Order a GO ride")}</Link>
        </div>
      )}
    </div>
  );
}

/** Verification state of the professional profile, with the green badge once approved. */
function ProVerificationStatus() {
  const { lang } = useI18n();
  const l = (fr: string, en: string, vars?: readonly (string | number)[]) => pick(lang, fr, en, vars);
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

type Msg = { kind: "error" | "success"; text: string } | null;

/** Builds an international number from the country prefix and what the person typed (leading 0 dropped). */

/** Header of the profile: banner (professionals and companies), photo and name. The image buttons appear only while editing. */
function ProfileHeader({ user, isPro, hasProProfile, editing, onEdit }: { user: User; isPro: boolean; hasProProfile: boolean; editing: boolean; onEdit: () => void }) {
  const { lang, errorText } = useI18n();
  const { refresh } = useAuth();
  const l = (fr: string, en: string, vars?: readonly (string | number)[]) => pick(lang, fr, en, vars);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<Msg>(null);
  const name = `${user.firstName} ${user.lastName}`;

  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    setMsg(null);
    try {
      await fn();
      await refresh();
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
      {isPro && <ProfileBanner src={fileUrl(user.bannerKey)} className="h-32 sm:h-48" />}
      <div className={`flex flex-wrap items-end gap-4 px-6 pb-5 ${isPro ? "-mt-10" : "pt-6"}`}>
        <Avatar name={name} src={fileUrl(user.avatarKey)} size="h-20 w-20 text-xl" />
        <p className="min-w-0 flex-1 font-display text-lg font-bold text-ink">{name}</p>
        {!editing && (
          <button type="button" className="btn-outline inline-flex items-center gap-1 text-sm" onClick={onEdit}>
            <Pencil className="h-4 w-4" aria-hidden="true" />{l("Modifier", "Edit")}
          </button>
        )}
      </div>
      {editing && (
        <div className="space-y-3 border-t border-slate-100 px-6 py-4">
          {msg && <Alert kind={msg.kind}>{msg.text}</Alert>}
          <div className="flex flex-wrap gap-2">
            <ImageButton icon={<Camera className="h-4 w-4" aria-hidden="true" />} disabled={busy} label={l("Photo de profil", "Profile photo")}
              onFile={(f) => run(() => send("/me/avatar", f, AVATAR_MAX, AVATAR_MAX))} />
            {user.avatarKey && <RemoveButton disabled={busy} label={l("Retirer la photo", "Remove photo")} onClick={() => run(() => api.del("/me/avatar"))} />}
            {isPro && hasProProfile && (
              <>
                <ImageButton icon={<ImagePlus className="h-4 w-4" aria-hidden="true" />} disabled={busy} label={l("Bannière", "Banner")}
                  onFile={(f) => run(() => send("/me/banner", f, BANNER_MAX_W, BANNER_MAX_H))} />
                {user.bannerKey && <RemoveButton disabled={busy} label={l("Retirer la bannière", "Remove banner")} onClick={() => run(() => api.del("/me/banner"))} />}
              </>
            )}
          </div>
        </div>
      )}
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

function RemoveButton({ label, onClick, disabled }: { label: string; onClick: () => void; disabled?: boolean }) {
  return (
    <button type="button" className="btn-outline inline-flex items-center gap-1 text-sm text-red-700" disabled={disabled} onClick={onClick}>
      <Trash2 className="h-4 w-4" aria-hidden="true" />{label}
    </button>
  );
}

/** Asked once to accounts created before the WhatsApp contact was required. */
function WhatsAppPrompt({ user }: { user: User }) {
  const { t, lang, errorText } = useI18n();
  const { setUser } = useAuth();
  const [value, setValue] = useState("");
  const [error, setError] = useState("");
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    try {
      const r = await api.patch<{ user: User }>("/me", { whatsapp: value });
      setUser(r.user);
    } catch (err) {
      const x = err as ApiRequestError;
      setError(x.issues?.length ? (pick(lang, "Numéro invalide.", "Invalid number.")) : errorText(x.code));
    }
  };
  return (
    <form onSubmit={save} className="card space-y-3 border-gold-300 p-5">
      {error && <Alert>{error}</Alert>}
      <Field label={t("auth.whatsapp")}>
        <div className="space-y-2">
          <PhoneInput value={value} onChange={setValue} country={user.countryCode} required />
          <button className="btn-primary">{t("common.save")}</button>
        </div>
      </Field>
    </form>
  );
}

/** New e-mail address, confirmed by a code sent to it. */
function EmailChange({ user }: { user: User }) {
  const { t, lang, errorText } = useI18n();
  const { setUser } = useAuth();
  const l = (fr: string, en: string, vars?: readonly (string | number)[]) => pick(lang, fr, en, vars);
  const [open, setOpen] = useState(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [sent, setSent] = useState(false);
  const [code, setCode] = useState("");
  const [devCode, setDevCode] = useState("");
  const [msg, setMsg] = useState<Msg>(null);

  if (!open) {
    return (
      <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
        <span className="text-slate-700">{user.email ?? "-"}</span>
        <button type="button" className="text-brand-700 underline" onClick={() => setOpen(true)}>{l("Changer l'adresse e-mail", "Change e-mail address")}</button>
      </div>
    );
  }
  const request = async (e: React.FormEvent) => {
    e.preventDefault();
    setMsg(null);
    try {
      const r = await api.post<{ devCode?: string }>("/me/email/request", { email, password });
      setSent(true);
      setPassword("");
      if (r.devCode) setDevCode(r.devCode);
    } catch (err) {
      setMsg({ kind: "error", text: errorText((err as ApiRequestError).code) });
    }
  };
  const confirm = async (e: React.FormEvent) => {
    e.preventDefault();
    setMsg(null);
    try {
      const r = await api.post<{ user: User }>("/me/email/confirm", { code });
      setUser(r.user);
      setOpen(false);
      setSent(false);
      setCode("");
    } catch (err) {
      setMsg({ kind: "error", text: errorText((err as ApiRequestError).code) });
    }
  };
  return (
    <div className="space-y-3 rounded-xl border border-slate-200 p-4">
      {msg && <Alert kind={msg.kind}>{msg.text}</Alert>}
      {!sent ? (
        <form onSubmit={request} className="grid gap-3 sm:grid-cols-2">
          <Field label={l("Nouvelle adresse e-mail", "New e-mail address")}><input className="input" type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} /></Field>
          <Field label={t("auth.password")}><input className="input" type="password" required autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} /></Field>
          <div className="flex gap-2 sm:col-span-2">
            <button className="btn-primary">{t("auth.sendCode")}</button>
            <button type="button" className="btn-outline" onClick={() => setOpen(false)}>{l("Annuler", "Cancel")}</button>
          </div>
        </form>
      ) : (
        <form onSubmit={confirm} className="space-y-2">
          <p className="text-sm text-slate-700">{l("Code envoyé à {0}.", "Code sent to {0}.", [email])}</p>
          {devCode && <p className="text-xs text-slate-600">{t("auth.devCode", { code: devCode })}</p>}
          <div className="flex gap-2">
            <input className="input max-w-40" inputMode="numeric" maxLength={6} required placeholder={t("auth.code")} value={code} onChange={(e) => setCode(e.target.value)} />
            <button className="btn-primary">{t("auth.confirm")}</button>
          </div>
        </form>
      )}
    </div>
  );
}

/** Read-only details of the account; the form appears only after "Edit". */
function AccountDetails({ user, rules, editing, onDone }: { user: User; rules: NameRules | null; editing: boolean; onDone: () => void }) {
  const { t, lang, errorText } = useI18n();
  const { setUser } = useAuth();
  const countries = useCountries();
  const l = (fr: string, en: string, vars?: readonly (string | number)[]) => pick(lang, fr, en, vars);
  const initial = () => ({
    firstName: user.firstName, lastName: user.lastName, countryCode: user.countryCode, cityId: user.cityId ?? "",
    whatsapp: user.whatsapp ?? "",
  });
  const [form, setForm] = useState(initial);
  const cities = useCities(form.countryCode);
  const viewCities = useCities(user.countryCode);
  const [msg, setMsg] = useState<Msg>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (editing) { setForm(initial()); setMsg(null); } }, [editing]); // eslint-disable-line react-hooks/exhaustive-deps

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setMsg(null);
    setBusy(true);
    try {
      const body: Record<string, unknown> = { firstName: form.firstName, lastName: form.lastName, countryCode: form.countryCode, cityId: form.cityId || null };
      if (form.whatsapp) body.whatsapp = form.whatsapp;
      const r = await api.patch<{ user: User }>("/me", body);
      setUser(r.user);
      onDone();
    } catch (err) {
      const x = err as ApiRequestError;
      setMsg({ kind: "error", text: x.issues?.length ? errorText("validation_failed") : errorText(x.code) });
    } finally {
      setBusy(false);
    }
  };

  if (!editing) {
    const rows: [string, string][] = [
      [l("Nom", "Name"), `${user.firstName} ${user.lastName}`],
      [t("auth.email"), user.email ?? "-"],
      [t("auth.whatsapp"), user.whatsapp ?? "-"],
      [t("auth.country"), countries.find((c) => c.code === user.countryCode)?.name ?? user.countryCode],
      [t("auth.city"), viewCities.find((c) => c.id === user.cityId)?.name ?? "-"],
    ];
    return (
      <section className="card p-6">
        <dl className="divide-y divide-slate-100 text-sm">
          {rows.map(([k, v]) => (
            <div key={k} className="flex flex-wrap justify-between gap-2 py-2.5">
              <dt className="text-slate-500">{k}</dt>
              <dd className="font-medium text-slate-800">{v}</dd>
            </div>
          ))}
        </dl>
      </section>
    );
  }

  const lockedHint = nameHint(rules?.user, lang);
  return (
    <section className="card space-y-5 p-6">
      <form onSubmit={save} className="space-y-4">
        {msg && <Alert kind={msg.kind}>{msg.text}</Alert>}
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={t("auth.firstName")} hint={lockedHint}>
            <input className="input" required disabled={!!lockedHint} value={form.firstName} onChange={(e) => setForm({ ...form, firstName: e.target.value })} />
          </Field>
          <Field label={t("auth.lastName")}>
            <input className="input" required disabled={!!lockedHint} value={form.lastName} onChange={(e) => setForm({ ...form, lastName: e.target.value })} />
          </Field>
          <Field label={t("auth.whatsapp")}>
            <PhoneInput value={form.whatsapp} onChange={(whatsapp) => setForm((f) => ({ ...f, whatsapp }))} country={form.countryCode} required={WHATSAPP_REQUIRED} />
          </Field>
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
        <div className="flex gap-2">
          <button className="btn-primary" disabled={busy}>{t("common.save")}</button>
          <button type="button" className="btn-outline" onClick={onDone}>{l("Annuler", "Cancel")}</button>
        </div>
      </form>
      <div className="border-t border-slate-100 pt-4">
        <p className="label">{t("auth.email")}</p>
        <EmailChange user={user} />
      </div>
    </section>
  );
}

export function AccountPage() {
  const { t, lang } = useI18n();
  const { user } = useAuth();
  const [notifications, setNotifications] = useState<Notification[]>([]);
  const [editing, setEditing] = useState(false);
  const { rules, reload: reloadRules } = useNameRules();
  const isPro = rules?.rule === "pro";

  useEffect(() => {
    api.get<{ notifications: Notification[] }>("/me/notifications").then((r) => setNotifications(r.notifications)).catch(() => undefined);
  }, []);

  const markRead = async () => {
    await api.post("/me/notifications/read");
    setNotifications((n) => n.map((x) => ({ ...x, readAt: x.readAt ?? new Date().toISOString() })));
  };
  const startEdit = () => { reloadRules(); setEditing(true); };
  const stopEdit = () => { setEditing(false); reloadRules(); };

  return (
    <div className="mx-auto max-w-3xl px-4 py-10">
      <PageTitle sub={user!.email ?? user!.phone}>{t("nav.account")}</PageTitle>
      <div className="space-y-6">
        {WHATSAPP_REQUIRED && !user!.whatsapp && !editing && <WhatsAppPrompt user={user!} />}
        <ProfileHeader user={user!} isPro={isPro} hasProProfile={!!rules?.pro} editing={editing} onEdit={startEdit} />
        <AccountDetails user={user!} rules={rules} editing={editing} onDone={stopEdit} />
        <MemberIdCard user={user!} />
        <EmailVerification />
        <CallRingingCard />
        {user!.roles.includes("pro") && <ProVerificationStatus />}
        <div className="grid gap-3 sm:grid-cols-2">
          <Link to="/courses" className="card p-4 font-semibold text-brand-800 hover:border-brand-300">
            {pick(lang, "Mes livraisons et trajets", "My deliveries and rides")}
            <span className="block text-sm font-normal text-slate-600">{pick(lang, "NOHIVO LIVRAISON", "NOHIVO DELIVERY")} · NOHIVO GO</span>
          </Link>
        </div>

        <section className="card p-6">
          <div className="flex items-center justify-between">
            <h2 className="flex items-center gap-2 font-display font-bold text-lg text-ink"><Bell className="h-4 w-4" aria-hidden="true" />{pick(lang, "Notifications", "Notifications")}</h2>
            {notifications.some((n) => !n.readAt) && <button className="text-sm text-brand-700 underline" onClick={markRead}>{pick(lang, "Tout marquer comme lu", "Mark all as read")}</button>}
          </div>
          {notifications.length === 0 ? (
            <p className="mt-3 text-sm text-slate-500">{pick(lang, "Aucune notification.", "No notifications.")}</p>
          ) : (
            <ul className="mt-3 divide-y divide-slate-100">
              {notifications.map((n) => (
                <li key={n.id} className="py-3 text-sm">
                  <p className={n.readAt ? "text-slate-700" : "font-semibold text-slate-900"}>{n.title}</p>
                  {n.body && <p className="text-slate-600">{n.body}</p>}
                  <p className="text-xs text-slate-400">{new Date(n.createdAt).toLocaleString(localeOf(lang))}</p>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
