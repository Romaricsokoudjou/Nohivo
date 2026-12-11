import { useEffect, useState } from "react";
import { Link } from "react-router";
import { BadgeCheck, Bell, ChevronRight, HandCoins, Settings, Share2 } from "lucide-react";
import { BlueBadgeLabel, BlueCheck, PageTitle, VerifiedBadge } from "../components/ui";
import { PRO_SIGNUP_PATH } from "../lib/platform";
import { ITEM_STEP, type ProFileChecklist } from "../lib/proFile";
import { api, fileUrl } from "../lib/api";
import { useNameRules } from "../lib/names";
import { Avatar } from "../components/ProCard";
import { ProfileBanner } from "../components/ProfileBanner";
import { useAuth } from "../lib/auth";
import { useI18n } from "../lib/i18n";
import { useCities, useCountries } from "../lib/ref";
import type { User } from "../lib/types";

interface Notification { id: string; title: string; body: string | null; createdAt: string; readAt: string | null }

/** The member identifier, to give to the people one invites, and whether the account is active yet. */
function MemberIdCard({ user }: { user: User }) {
  const { lang } = useI18n();
  const l = (fr: string, en: string) => (lang === "en" ? en : fr);
  const active = !!user.activatedAt;
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const link = `${window.location.origin}/inscription?parrain=${user.memberId}`;

  const share = async () => {
    const text = l(`Rejoins NOHIVO avec mon identifiant ${user.memberId}`, `Join NOHIVO with my identifier ${user.memberId}`);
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

/** Header of the profile: banner (professionals and companies), photo and name, with the way to the settings. */
function ProfileHeader({ user, isPro }: { user: User; isPro: boolean }) {
  const { lang } = useI18n();
  const l = (fr: string, en: string) => (lang === "en" ? en : fr);
  const name = `${user.firstName} ${user.lastName}`;
  return (
    <section className="card overflow-hidden">
      {isPro && <ProfileBanner src={fileUrl(user.bannerKey)} className="h-32 sm:h-48" />}
      <div className={`flex flex-wrap items-end gap-4 px-6 pb-5 ${isPro ? "-mt-10" : "pt-6"}`}>
        <Avatar name={name} src={fileUrl(user.avatarKey)} size="h-20 w-20 text-xl" />
        <div className="min-w-0 flex-1">
          <p className="flex items-center gap-1 font-display text-lg font-bold text-ink">{name}{user.blueBadge && <BlueCheck />}</p>
          {user.blueBadge && <BlueBadgeLabel />}
        </div>
        <Link to="/parametres" className="btn-outline inline-flex items-center gap-1 text-sm">
          <Settings className="h-4 w-4" aria-hidden="true" />{l("Paramètres", "Settings")}
        </Link>
      </div>
    </section>
  );
}

/** Short reminders that lead to the right setting: account to verify, WhatsApp to add. */
function SettingsReminders({ user }: { user: User }) {
  const { lang } = useI18n();
  const l = (fr: string, en: string) => (lang === "en" ? en : fr);
  const items: [string, string][] = [];
  if (user.email && !user.emailVerifiedAt) items.push(["/parametres#email", l("Vérifier mon compte", "Verify my account")]);
  if (!user.whatsapp) items.push(["/parametres#whatsapp", l("Ajouter mon WhatsApp", "Add my WhatsApp")]);
  if (!items.length) return null;
  return (
    <div className="flex flex-wrap gap-2">
      {items.map(([to, label]) => (
        <Link key={to} to={to} className="inline-flex items-center gap-1 rounded-full border border-gold-300 bg-amber-50 px-3 py-1.5 text-sm font-medium text-amber-900">
          {label}<ChevronRight className="h-4 w-4" aria-hidden="true" />
        </Link>
      ))}
    </div>
  );
}

/** Details of the account, read only; changes are made in the settings. */
function AccountDetails({ user }: { user: User }) {
  const { t, lang } = useI18n();
  const countries = useCountries();
  const cities = useCities(user.countryCode);
  const rows: [string, React.ReactNode][] = [
    [t("auth.email"), user.email ? (
      <span className="inline-flex items-center gap-1">{user.email}{user.emailVerifiedAt && <BadgeCheck className="h-4 w-4 text-brand-700" aria-label={lang === "en" ? "Verified" : "Vérifié"} />}</span>
    ) : "-"],
    ["WhatsApp", user.whatsapp ?? "-"],
    [t("auth.country"), countries.find((c) => c.code === user.countryCode)?.name ?? user.countryCode],
    [t("auth.city"), cities.find((c) => c.id === user.cityId)?.name ?? "-"],
  ];
  return (
    <section className="card p-6">
      <dl className="divide-y divide-slate-100 text-sm">
        {rows.map(([k, v]) => (
          <div key={k} className="flex flex-wrap justify-between gap-2 py-2.5">
            <dt className="text-slate-500">{k}</dt>
            <dd className="break-all font-medium text-slate-800">{v}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

export function AccountPage() {
  const { t, lang } = useI18n();
  const { user } = useAuth();
  const [notifications, setNotifications] = useState<Notification[]>([]);
  const { rules } = useNameRules();
  const isPro = rules?.rule === "pro";

  useEffect(() => {
    api.get<{ notifications: Notification[] }>("/me/notifications").then((r) => setNotifications(r.notifications)).catch(() => undefined);
  }, []);

  const markRead = async () => {
    await api.post("/me/notifications/read");
    setNotifications((n) => n.map((x) => ({ ...x, readAt: x.readAt ?? new Date().toISOString() })));
  };

  return (
    <div className="mx-auto max-w-3xl px-4 py-10">
      <PageTitle sub={user!.email ?? user!.phone}>{t("nav.account")}</PageTitle>
      <div className="space-y-6">
        <ProfileHeader user={user!} isPro={isPro} />
        <SettingsReminders user={user!} />
        <AccountDetails user={user!} />
        <MemberIdCard user={user!} />
        {user!.roles.includes("pro") && <ProVerificationStatus />}
        <div className="grid gap-3 sm:grid-cols-2">
          <Link to="/courses" className="card p-4 font-semibold text-brand-800 hover:border-brand-300">
            {lang === "en" ? "My deliveries and rides" : "Mes livraisons et trajets"}
            <span className="block text-sm font-normal text-slate-600">NOHIVO DELIVERY · NOHIVO GO</span>
          </Link>
        </div>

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
