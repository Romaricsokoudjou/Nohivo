import { useEffect, useState } from "react";
import { Link, useLocation } from "react-router";
import { BadgeCheck, ChevronRight, HandCoins, Megaphone, Settings, Share2, Wallet } from "lucide-react";
import { BlueCheck, PageTitle, VerifiedBadge } from "../components/ui";
import { PRO_SIGNUP_PATH } from "../lib/platform";
import { ITEM_STEP, type ProFileChecklist } from "../lib/proFile";
import { api, fileUrl, formatMoney } from "../lib/api";
import { useNameRules } from "../lib/names";
import { Avatar } from "../components/ProCard";
import { ProfileBanner } from "../components/ProfileBanner";
import { useAuth } from "../lib/auth";
import { appBase } from "../lib/appBase";
import { useI18n } from "../lib/i18n";
import type { User } from "../lib/types";

/** The member identifier, to give to the people one invites, and whether the account is active yet. */
function MemberIdCard({ user }: { user: User }) {
  const { lang } = useI18n();
  const l = (fr: string, en: string) => (lang === "en" ? en : fr);
  const active = !!user.activatedAt;
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const link = `${window.location.origin}/inscription?parrain=${user.memberId}`;
  const until = user.partnerUntil ? new Date(user.partnerUntil) : null;
  const untilText = until ? until.toLocaleDateString(lang === "en" ? "en-GB" : "fr-FR", { day: "numeric", month: "long", year: "numeric" }) : "";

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
          {l("Partenaire : vous gagnez 3,5 % sur chaque course GO et livraison des chauffeurs et livreurs que vous avez invités, et sur les paiements des professionnels WORKERS que vous avez recommandés.", "Partner: you earn 3.5% on every GO ride and delivery made by the drivers and couriers you invited, and on the payments of the WORKERS professionals you recommended.")}
        </p>
      )}
      {active && !user.partnerExempt && until && (
        until > new Date()
          ? <p className="mt-2 rounded-xl bg-brand-50 px-3 py-2 text-sm font-semibold text-brand-900">
              {l(`Partenariat actif jusqu'au ${untilText}. Chaque course, achat ou commande ajoute 30 jours.`, `Partnership active until ${untilText}. Each ride, purchase or order adds 30 days.`)}
            </p>
          : <p className="mt-2 rounded-xl bg-amber-50 px-3 py-2 text-sm font-semibold text-amber-900">
              {l(`Partenariat en pause depuis le ${untilText} : vous gardez votre équipe. Votre prochaine course, achat ou commande le relance.`, `Partnership on hold since ${untilText}: you keep your team. Your next ride, purchase or order brings it back.`)}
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

/** Header of the profile: banner (professionals and companies), photo and name. */
function ProfileHeader({ user, isPro }: { user: User; isPro: boolean }) {
  const name = `${user.firstName} ${user.lastName}`;
  return (
    <section className="card overflow-hidden">
      {isPro && <ProfileBanner src={fileUrl(user.bannerKey)} className="h-32 sm:h-48" />}
      <div className={`flex flex-wrap items-end gap-4 px-6 pb-5 ${isPro ? "-mt-10" : "pt-6"}`}>
        <Avatar name={name} src={fileUrl(user.avatarKey)} size="h-20 w-20 text-xl" />
        <div className="min-w-0 flex-1">
          <p className="flex items-center gap-1 font-display text-lg font-bold text-ink">{name}{user.blueBadge && <BlueCheck />}</p>
        </div>
      </div>
    </section>
  );
}

/** Everything about money is in the wallet (Romaric, 2026-12-15): Mon compte shows its balance and leads there. */
function WalletCard() {
  const { lang } = useI18n();
  const [w, setW] = useState<{ currency: string; balanceMinor: number } | null>(null);
  useEffect(() => {
    api.get<{ wallets: { currency: string; balanceMinor: number }[] }>("/me/wallet").then((r) => setW(r.wallets[0] ?? null)).catch(() => setW(null));
  }, []);
  return (
    <Link to="/portefeuille" className="card flex items-center gap-3 p-4 hover:border-brand-300">
      <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-brand-800 text-gold-300"><Wallet className="h-5 w-5" aria-hidden="true" /></span>
      <span className="min-w-0 flex-1">
        <span className="block font-semibold text-ink">{lang === "en" ? "Wallet" : "Portefeuille"}</span>
        <span className="block text-sm text-slate-600">{w ? formatMoney(w.balanceMinor, w.currency, lang) : "…"}</span>
      </span>
      <ChevronRight className="h-5 w-5 text-slate-400" aria-hidden="true" />
    </Link>
  );
}

/**
 * Mon compte: who the person is (photo, name), their NOHIVO identifier and shortcuts. Every setting (e-mail, WhatsApp,
 * country, password, language, theme...) is in Paramètres only (Romaric, 2026-12-15).
 */
export function AccountPage() {
  const { t, lang } = useI18n();
  const { user } = useAuth();
  const { rules } = useNameRules();
  const { pathname } = useLocation();
  const base = appBase(pathname);
  const isPro = rules?.rule === "pro";

  return (
    <div className="mx-auto max-w-3xl px-4 py-10">
      <PageTitle>{t("nav.account")}</PageTitle>
      <div className="space-y-6">
        <ProfileHeader user={user!} isPro={isPro} />
        <WalletCard />
        <MemberIdCard user={user!} />
        {user!.roles.includes("pro") && <ProVerificationStatus />}
        {!base && (
          <Link to="/courses" className="card block p-4 font-semibold text-brand-800 hover:border-brand-300">
            {lang === "en" ? "My deliveries and rides" : "Mes livraisons et trajets"}
            <span className="block text-sm font-normal text-slate-600">NOHIVO DELIVERY · NOHIVO GO</span>
          </Link>
        )}
        {!base && (
          <Link to="/ads" className="card flex items-center gap-3 p-4 hover:border-brand-300">
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-anthracite text-gold-400"><Megaphone className="h-5 w-5" aria-hidden="true" /></span>
            <span className="min-w-0 flex-1">
              <span className="block font-semibold text-ink">NOHIVO ADS</span>
              <span className="block text-sm text-slate-600">{lang === "en" ? "Advertise on NOHIVO" : "Faire de la publicité sur NOHIVO"}</span>
            </span>
            <ChevronRight className="h-5 w-5 text-slate-400" aria-hidden="true" />
          </Link>
        )}
        <Link to={`${base}/parametres`} className="btn-primary w-full py-3 text-base">
          <Settings className="h-5 w-5" aria-hidden="true" />{lang === "en" ? "Settings" : "Paramètres"}
        </Link>
      </div>
    </div>
  );
}
