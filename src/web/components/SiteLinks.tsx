import { Link } from "react-router";
import { Logo } from "./Logo";
import { isMobileApp } from "../lib/platform";
import { useI18n } from "../lib/i18n";
import { useAuth } from "../lib/auth";
import { useCatalog } from "../lib/ref";
import { useProChrome } from "../lib/proApp";
import { useRideChrome } from "../lib/rideApp";
import { useContacts, whatsappUrl } from "../lib/contacts";
import { SocialLinks } from "./ContactBlock";

/** Site links, social accounts and credits: the desktop footer, and the À propos page on phones. */
export function SiteLinks() {
  const { t, lang } = useI18n();
  const { user } = useAuth();
  const catalog = useCatalog("workers");
  const l = (fr: string, en: string) => (lang === "en" ? en : fr);
  const proChrome = useProChrome();
  const rideChrome = useRideChrome();
  const contacts = useContacts();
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
          <div className="mt-2">{contacts && <SocialLinks contacts={contacts} />}</div>
          {contacts && (
            <p className="mt-4 space-y-1 text-sm text-slate-600">
              <a className="block hover:text-brand-700" href={`mailto:${contacts.emailContact}`}>{contacts.emailContact}</a>
              <a className="block hover:text-brand-700" href={`mailto:${contacts.emailPro}`}>{contacts.emailPro}</a>
              {contacts.whatsapp && <a className="block hover:text-brand-700" href={whatsappUrl(contacts.whatsapp)} target="_blank" rel="noopener noreferrer">WhatsApp {contacts.whatsapp}</a>}
            </p>
          )}
        </div>
      </div>
      {isPro ? (
        <>
      <div>
        <h3 className="text-sm font-semibold text-ink">{l("Espace professionnel", "Professional space")}</h3>
        <ul className="mt-4 space-y-2.5 text-sm text-slate-600">
          <li><Link className="hover:text-brand-700" to="/pro">{t("nav.proSpace")}</Link></li>
          <li><Link className="hover:text-brand-700" to="/demandes?vue=pro">{l("Demandes reçues", "Incoming requests")}</Link></li>
          <li><Link className="hover:text-brand-700" to="/pro/revenus">{l("Revenus et commissions", "Earnings and fees")}</Link></li>
          <li><Link className="hover:text-brand-700" to="/portefeuille">{l("Portefeuille et retraits", "Wallet and withdrawals")}</Link></li>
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
          <li><Link className="hover:text-brand-700" to="/demandes">{l("Mes demandes", "My requests")}</Link></li>
          <li><Link className="hover:text-brand-700" to="/flash">NOHIVO DELIVERY</Link></li>
          <li><Link className="hover:text-brand-700" to="/go">NOHIVO GO · {l("transport", "transport")}</Link></li>
          <li><Link className="hover:text-brand-700" to="/care">NOHIVO HOME SERVICES</Link></li>
          {user && <li><Link className="hover:text-brand-700" to="/courses">{l("Mes courses", "My rides")}</Link></li>}
          <li><Link className="hover:text-brand-700" to="/application">{l("Télécharger l'application", "Download the app")}</Link></li>
          <li><Link className="hover:text-brand-700" to="/rejoindre">{l("Rejoindre NOHIVO", "Join NOHIVO")}</Link></li>
          <li><Link className="hover:text-brand-700" to="/portefeuille">{l("Portefeuille", "Wallet")}</Link></li>
          {!user && <li><Link className="hover:text-brand-700" to="/inscription">{t("nav.register")}</Link></li>}
        </ul>
      </div>
        </>
      )}
    </div>
    <div className="mt-12 flex flex-col gap-4 border-t border-slate-200 pt-6 text-sm text-slate-500 md:flex-row md:items-center md:justify-between">
      <p>© {new Date().getFullYear()} NOHIVO. {t("footer.rights")} {!isMobileApp() && !user && <span className="text-slate-400">· <Link className="hover:text-brand-700" to="/rejoindre">{l("Rejoindre NOHIVO", "Join NOHIVO")}</Link></span>} <span className="text-slate-400">· <Link className="hover:text-brand-700" to="/confidentialite">{l("Confidentialité", "Privacy")}</Link></span> <span className="text-slate-400">· <Link className="hover:text-brand-700" to="/remboursement">{l("Remboursement", "Refunds")}</Link></span> <span className="text-slate-400">· <Link className="hover:text-brand-700" to="/conditions">{l("Conditions générales", "Terms")}</Link></span> <span className="text-slate-400">· {l("Photos", "Photos")} : <a className="hover:text-brand-700" href="https://unsplash.com" target="_blank" rel="noopener noreferrer">Unsplash</a></span></p>
    </div>
  </div>
  );
}
