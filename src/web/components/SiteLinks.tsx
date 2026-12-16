import { Link } from "react-router";
import { Logo } from "./Logo";
import { isMobileApp } from "../lib/platform";
import { useI18n } from "../lib/i18n";
import { useAuth } from "../lib/auth";
import { useCatalog } from "../lib/ref";
import { useProChrome } from "../lib/proApp";
import { useRideChrome } from "../lib/rideApp";

/** Site links, social accounts and credits: the desktop footer, and the À propos page on phones. */
export function SiteLinks() {
  const { t, lang } = useI18n();
  const { user } = useAuth();
  const catalog = useCatalog();
  const l = (fr: string, en: string) => (lang === "en" ? en : fr);
  const proChrome = useProChrome();
  const rideChrome = useRideChrome();
  const isPro = proChrome && !!user?.roles.includes("pro");
  // Inside a professionals' application (WORKERS, RIDE), no link leads to the clients' pages:
  // each NOHIVO application is installed on its own (his rule, 2026-12-16).
  const proApp = proChrome || rideChrome;
  return (
  <div className="mx-auto max-w-7xl px-4 pb-8 pt-14">
    <div className="grid gap-10 md:grid-cols-[1.3fr_1fr_1fr]">
      <div>
        <Logo />
        <p className="mt-4 max-w-xs text-lg font-semibold text-brand-800">{t("slogan")}</p>
        <div className="mt-5">
          <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">{l("Suivez-nous", "Follow us")}</p>
          <div className="mt-2 flex items-center gap-2.5">
            <a
              href="https://www.tiktok.com/@nohivopro"
              target="_blank"
              rel="noopener noreferrer"
              aria-label={l("NOHIVO sur TikTok", "NOHIVO on TikTok")}
              title="TikTok"
              className="flex h-10 w-10 items-center justify-center rounded-full border border-slate-200 bg-white text-ink transition hover:border-brand-700 hover:text-brand-700"
            >
              <svg viewBox="0 0 24 24" className="h-[18px] w-[18px]" fill="currentColor" aria-hidden="true">
                <path d="M19.59 6.69a4.83 4.83 0 0 1-3.77-4.25V2h-3.45v13.67a2.89 2.89 0 0 1-5.2 1.74 2.89 2.89 0 0 1 2.31-4.64 2.93 2.93 0 0 1 .88.13V9.4a6.84 6.84 0 0 0-1-.05A6.33 6.33 0 0 0 5 20.1a6.34 6.34 0 0 0 10.86-4.43v-7a8.16 8.16 0 0 0 4.77 1.52v-3.4a4.85 4.85 0 0 1-1-.1z" />
              </svg>
            </a>
            <a
              href="https://www.facebook.com/share/1MSqj6EPL3/?mibextid=wwXIfr"
              target="_blank"
              rel="noopener noreferrer"
              aria-label={l("NOHIVO sur Facebook", "NOHIVO on Facebook")}
              title="Facebook"
              className="flex h-10 w-10 items-center justify-center rounded-full border border-slate-200 bg-white text-ink transition hover:border-brand-700 hover:text-brand-700"
            >
              <svg viewBox="0 0 24 24" className="h-[18px] w-[18px]" fill="currentColor" aria-hidden="true">
                <path d="M24 12.07C24 5.41 18.63 0 12 0S0 5.41 0 12.07C0 18.1 4.39 23.1 10.13 24v-8.44H7.08v-3.49h3.05V9.41c0-3.02 1.79-4.69 4.53-4.69 1.31 0 2.68.24 2.68.24v2.97h-1.51c-1.49 0-1.96.93-1.96 1.89v2.26h3.33l-.53 3.49h-2.8V24C19.61 23.1 24 18.1 24 12.07z" />
              </svg>
            </a>
          </div>
        </div>
      </div>
      {isPro ? (
        <>
      <div>
        <h3 className="text-sm font-semibold text-ink">{l("Espace professionnel", "Professional space")}</h3>
        <ul className="mt-4 space-y-2.5 text-sm text-slate-600">
          <li><Link className="hover:text-brand-700" to="/pro">{t("nav.proSpace")}</Link></li>
          <li><Link className="hover:text-brand-700" to="/demandes?vue=pro">{l("Demandes reçues", "Incoming requests")}</Link></li>
          <li><Link className="hover:text-brand-700" to="/messages">{l("Messages", "Messages")}</Link></li>
          <li><Link className="hover:text-brand-700" to="/pro/revenus">{l("Revenus et commissions", "Earnings and fees")}</Link></li>
          <li><Link className="hover:text-brand-700" to="/portefeuille">{l("Portefeuille et retraits", "Wallet and withdrawals")}</Link></li>
          <li><Link className="hover:text-brand-700" to="/pro/langues">{l("Cours de langue", "Language lessons")}</Link></li>
          <li><Link className="hover:text-brand-700" to="/entreprise">{l("Espace entreprise", "Company space")}</Link></li>
          <li><Link className="hover:text-brand-700" to="/compte">{t("nav.account")}</Link></li>
        </ul>
      </div>
        </>
      ) : proApp ? null : (
        <>
      <div>
        <h3 className="text-sm font-semibold text-ink">{l("Catégories", "Categories")}</h3>
        <ul className="mt-4 space-y-2.5 text-sm text-slate-600">
          {(catalog ?? []).slice(0, 6).map((c) => (
            <li key={c.id}><Link className="hover:text-brand-700" to={`/recherche?category=${c.slug}&label=${encodeURIComponent(c.name)}`}>{c.name}</Link></li>
          ))}
        </ul>
      </div>
      <div>
        <h3 className="text-sm font-semibold text-ink">{l("Clients", "Clients")}</h3>
        <ul className="mt-4 space-y-2.5 text-sm text-slate-600">
          <li><Link className="hover:text-brand-700" to="/recherche">{t("nav.search")}</Link></li>
          <li><Link className="hover:text-brand-700" to="/langues">{l("Cours de langue", "Language lessons")}</Link></li>
          <li><Link className="hover:text-brand-700" to="/demandes">{l("Mes demandes", "My requests")}</Link></li>
          <li><Link className="hover:text-brand-700" to="/messages">{l("Messages", "Messages")}</Link></li>
          <li><Link className="hover:text-brand-700" to="/flash">NOHIVO DELIVERY</Link></li>
          <li><Link className="hover:text-brand-700" to="/go">NOHIVO GO · {l("transport", "transport")}</Link></li>
          <li><Link className="hover:text-brand-700" to="/care">NOHIVO HOME SERVICES</Link></li>
          {user && <li><Link className="hover:text-brand-700" to="/courses">{l("Mes courses", "My rides")}</Link></li>}
          <li><Link className="hover:text-brand-700" to="/application">{l("Télécharger l'application", "Download the app")}</Link></li>
          <li><Link className="hover:text-brand-700" to="/portefeuille">{l("Portefeuille", "Wallet")}</Link></li>
          {!user && <li><Link className="hover:text-brand-700" to="/inscription">{t("nav.register")}</Link></li>}
        </ul>
      </div>
        </>
      )}
    </div>
    <div className="mt-12 flex flex-col gap-4 border-t border-slate-200 pt-6 text-sm text-slate-500 md:flex-row md:items-center md:justify-between">
      <p>© {new Date().getFullYear()} NOHIVO. {t("footer.rights")} {!isMobileApp() && !user && <span className="text-slate-400">· <Link className="hover:text-brand-700" to="/devenir-pro">{l("Espace professionnels", "For professionals")}</Link></span>} <span className="text-slate-400">· <Link className="hover:text-brand-700" to="/confidentialite">{l("Confidentialité", "Privacy")}</Link></span> <span className="text-slate-400">· <Link className="hover:text-brand-700" to="/remboursement">{l("Remboursement", "Refunds")}</Link></span> <span className="text-slate-400">· <Link className="hover:text-brand-700" to="/conditions">{l("Conditions générales", "Terms")}</Link></span> <span className="text-slate-400">· {l("Photos", "Photos")} : <a className="hover:text-brand-700" href="https://unsplash.com" target="_blank" rel="noopener noreferrer">Unsplash</a></span></p>
    </div>
  </div>
  );
}
