import { useEffect, type ComponentType, type SVGProps } from "react";
import { Link, NavLink } from "react-router";
import { LogOut, Settings, UserRound, X } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { Logo } from "./Logo";
import { PRO_SIGNUP_PATH } from "../lib/platform";
import { ThemeSwitcher } from "./ThemeSwitcher";
import { LanguageMenu } from "./LanguageMenu";
import { useI18n } from "../lib/i18n";

export type MenuItem = { to: string; label: string; icon: LucideIcon | ComponentType<SVGProps<SVGSVGElement> & { strokeWidth?: number }>; end?: boolean; badge?: number };

/**
 * Phone menu: a panel that slides in from the left over a dimmed page.
 * Closes with the X, a tap on the dimmed page, Escape or the back button (handled by the caller).
 * Links replace the history entry the menu added, so "back" after a link returns to the page under the menu.
 */
export function MobileMenu({
  open,
  items,
  onClose,
  onLeave,
  signedIn,
  showRegister,
  onLogout,
  pro = false,
  ride = false,
  store = false,
  place = false,
  lingo = false,
  lingerie = false,
  always = false,
  settingsPath = "/parametres",
  accountPath = "/compte",
}: {
  open: boolean;
  items: MenuItem[];
  onClose: () => void;
  onLeave: () => void;
  signedIn: boolean;
  showRegister: boolean;
  onLogout: () => void;
  /** NOHIVO PRO: PRO logo, and sign-up leads to the professional sign-up. */
  pro?: boolean;
  /** NOHIVO RIDE: RIDE logo, and sign-up leads to the driver sign-up. */
  ride?: boolean;
  /** NOHIVO STORE (suppliers only): STORE logo and home, and sign-up leads back to the supplier space. */
  store?: boolean;
  /** NOHIVO PLACE (owners only): PLACE logo and home. */
  place?: boolean;
  /** NOHIVO LINGO: LINGO logo and home. */
  lingo?: boolean;
  /** NOHIVO LINGERIE (suppliers only): LINGERIE logo and home. */
  lingerie?: boolean;
  /** Shown on every screen size, not only on phones. */
  always?: boolean;
  /** Where "Paramètres" leads (NOHIVO STORE keeps it inside its own frame). */
  settingsPath?: string;
  /** Where "Mon compte" leads (NOHIVO STORE and PLACE keep it inside their own frame). */
  accountPath?: string;
}) {
  const { t, lang } = useI18n();
  const l = (fr: string, en: string) => (lang === "en" ? en : fr);

  // Keep the page from scrolling behind the panel, and close on Escape.
  useEffect(() => {
    if (!open) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    document.addEventListener("keydown", onKey);
    return () => { document.body.style.overflow = previous; document.removeEventListener("keydown", onKey); };
  }, [open, onClose]);

  const row = ({ isActive }: { isActive: boolean }) =>
    `flex items-center gap-3.5 rounded-xl px-3 py-3 text-[15px] font-medium transition active:scale-[0.99] ${
      isActive ? "bg-slate-500/10 text-brand-700" : "text-ink hover:bg-slate-500/5"
    }`;

  return (
    <div
      className={`fixed inset-0 z-50 transition-[visibility] ${always ? "" : "md:hidden"} ${open ? "visible delay-0" : "invisible delay-300"}`}
      aria-hidden={!open}
    >
      <button
        type="button"
        tabIndex={-1}
        aria-label={l("Fermer le menu", "Close menu")}
        onClick={onClose}
        className={`absolute inset-0 bg-black/30 transition-opacity duration-300 ${open ? "opacity-100" : "opacity-0"}`}
      />
      <aside
        role="dialog"
        aria-modal="true"
        aria-label="Menu"
        className={`absolute inset-y-0 left-0 flex w-[68%] max-w-[280px] flex-col bg-white/80 shadow-2xl backdrop-blur-md transition-transform duration-300 ease-out ${
          open ? "translate-x-0" : "-translate-x-full"
        }`}
        style={{ paddingTop: "env(safe-area-inset-top)", paddingBottom: "env(safe-area-inset-bottom)" }}
      >
        <div className="flex h-16 shrink-0 items-center justify-between border-b border-slate-200 px-4">
          <Link to={lingerie ? "/lingerie" : lingo ? "/lingo" : place ? "/place" : store ? "/store" : ride ? "/ride" : pro ? "/pro" : "/"} replace aria-label={lingerie ? "NOHIVO LINGERIE" : lingo ? "NOHIVO LINGO" : place ? "NOHIVO PLACE" : store ? "NOHIVO STORE" : ride ? "NOHIVO RIDE" : pro ? "NOHIVO WORKERS" : "NOHIVO"} onClick={onLeave}><Logo pro={pro && !ride && !store && !place && !lingo && !lingerie} ride={ride} store={store && !lingerie} place={place} lingo={lingo} lingerie={lingerie} /></Link>
          <button type="button" onClick={onClose} aria-label={l("Fermer le menu", "Close menu")} className="rounded-full p-2 text-slate-500 hover:bg-slate-100">
            <X className="h-5 w-5" />
          </button>
        </div>

        <nav className="flex-1 overflow-y-auto overscroll-contain px-2 py-3">
          {items.map(({ to, label, icon: Icon, end, badge }) => (
            <NavLink key={to} to={to} end={end} replace className={row} onClick={onLeave}>
              <Icon className="h-5 w-5 shrink-0 text-slate-500" aria-hidden="true" />
              <span className="flex-1 truncate">{label}</span>
              {!!badge && badge > 0 && (
                <span className="rounded-full bg-gold-400 px-1.5 text-xs font-bold text-brand-950">{badge > 99 ? "99+" : badge}</span>
              )}
            </NavLink>
          ))}

          <div className="mx-1 mt-3 border-t border-slate-200/70 pt-3">
            {signedIn ? (
              <>
                <NavLink to={accountPath} replace className={row} onClick={onLeave}>
                  <UserRound className="h-5 w-5 shrink-0 text-slate-500" aria-hidden="true" />
                  <span className="flex-1">{t("nav.account")}</span>
                </NavLink>
                <NavLink to={settingsPath} replace className={row} onClick={onLeave}>
                  <Settings className="h-5 w-5 shrink-0 text-slate-500" aria-hidden="true" />
                  <span className="flex-1">{l("Paramètres", "Settings")}</span>
                </NavLink>
                <button type="button" className={`${row({ isActive: false })} w-full text-left`} onClick={onLogout}>
                  <LogOut className="h-5 w-5 shrink-0 text-slate-500" aria-hidden="true" />
                  <span className="flex-1">{t("nav.logout")}</span>
                </button>
              </>
            ) : (
              showRegister && (
                <Link to={lingerie ? "/inscription?next=/lingerie" : lingo ? "/inscription?next=/lingo" : ride ? "/inscription?type=driver&next=/ride" : store ? "/inscription?next=/store" : pro ? PRO_SIGNUP_PATH : "/inscription"} replace className="btn-primary mx-1 w-[calc(100%-0.5rem)]" onClick={onLeave}>
                  {lingerie ? l("Devenir fournisseur", "Become a supplier") : lingo ? l("Devenir professeur", "Become a teacher") : ride ? l("Devenir chauffeur", "Become a driver") : store ? l("Devenir fournisseur", "Become a supplier") : pro ? l("Créer mon compte pro", "Create my pro account") : t("nav.register")}
                </Link>
              )
            )}
          </div>
        </nav>

        {/* Signed in, language and theme are in Paramètres only; a visitor still picks them here. */}
        {!signedIn && (
          <div className="grid shrink-0 grid-cols-2 gap-2 border-t border-slate-200 p-3">
            <ThemeSwitcher full />
            <LanguageMenu full up />
          </div>
        )}
      </aside>
    </div>
  );
}
