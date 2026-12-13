import { Link, NavLink, Outlet } from "react-router";
import { Bell, ShoppingBag, Search, Store, UserRound } from "lucide-react";
import { Logo } from "../../components/Logo";
import { ScrollToTop } from "../../components/ScrollToTop";
import { useAuth } from "../../lib/auth";
import { useI18n } from "../../lib/i18n";
import { useAppInstallMetadata } from "../../lib/proApp";

/**
 * NOHIVO STORE: its own frame, logo and install icon (/store), outside the NOHIVO, PRO, RIDE and ADMIN frames.
 * The account is the NOHIVO account: signing in uses the NOHIVO sign-in page and comes back here.
 */
export function StoreLayout() {
  const { user } = useAuth();
  const { lang } = useI18n();
  const l = (fr: string, en: string) => (lang === "en" ? en : fr);
  useAppInstallMetadata("store");
  const tab = ({ isActive }: { isActive: boolean }) =>
    `flex flex-col items-center gap-0.5 px-3 py-1 text-[0.7rem] font-semibold ${isActive ? "text-gold-300" : "text-white/70"}`;
  return (
    <div className="min-h-screen bg-ivory pb-20 sm:pb-0">
      <ScrollToTop />
      <header className="sticky top-0 z-30 bg-[#070a09] text-white" style={{ paddingTop: "env(safe-area-inset-top)" }}>
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-3 px-4">
          <Link to="/store" aria-label="NOHIVO STORE"><Logo light store /></Link>
          <nav className="hidden items-center gap-6 text-sm font-semibold sm:flex">
            <NavLink to="/store" end className={({ isActive }) => (isActive ? "text-gold-300" : "text-white/80 hover:text-gold-300")}>{l("Accueil", "Home")}</NavLink>
            <NavLink to="/store/recherche" className={({ isActive }) => (isActive ? "text-gold-300" : "text-white/80 hover:text-gold-300")}>{l("Rechercher", "Search")}</NavLink>
            <NavLink to="/store/favoris" className={({ isActive }) => (isActive ? "text-gold-300" : "text-white/80 hover:text-gold-300")}>{l("Favoris", "Wishlist")}</NavLink>
            <NavLink to="/store/commandes" className={({ isActive }) => (isActive ? "text-gold-300" : "text-white/80 hover:text-gold-300")}>{l("Mes commandes", "My orders")}</NavLink>
            <NavLink to="/store/vendeur" className={({ isActive }) => (isActive ? "text-gold-300" : "text-white/80 hover:text-gold-300")}>{l("Espace vendeur", "Seller space")}</NavLink>
          </nav>
          <div className="flex items-center gap-2">
            {user ? (
              <>
                <Link to="/notifications" className="rounded-full p-2 text-white/80 hover:bg-white/10" aria-label={l("Notifications", "Notifications")}>
                  <Bell className="h-5 w-5" aria-hidden="true" />
                </Link>
                <span className="flex h-9 w-9 items-center justify-center rounded-full bg-brand-800 text-xs font-bold text-gold-300 ring-2 ring-gold-300/60" aria-hidden="true">
                  {(user.firstName[0] ?? "").toUpperCase()}{(user.lastName?.[0] ?? "").toUpperCase()}
                </span>
              </>
            ) : (
              <Link to="/connexion?next=/store/vendeur" className="rounded-full bg-gradient-to-b from-gold-300 to-gold-500 px-4 py-2 text-sm font-bold text-[#070a09]">
                {l("Se connecter", "Sign in")}
              </Link>
            )}
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-6xl px-4 py-6">
        <Outlet />
      </main>
      {/* Phones: bottom bar of NOHIVO STORE. */}
      <nav className="fixed inset-x-0 bottom-0 z-30 flex justify-around border-t border-white/10 bg-[#070a09] pt-2 sm:hidden"
        style={{ paddingBottom: "max(0.5rem, env(safe-area-inset-bottom))" }} aria-label="NOHIVO STORE">
        <NavLink to="/store" end className={tab}><Store className="h-5 w-5" aria-hidden="true" />{l("Accueil", "Home")}</NavLink>
        <NavLink to="/store/recherche" className={tab}><Search className="h-5 w-5" aria-hidden="true" />{l("Rechercher", "Search")}</NavLink>
        <NavLink to="/store/commandes" className={tab}><ShoppingBag className="h-5 w-5" aria-hidden="true" />{l("Commandes", "Orders")}</NavLink>
        <NavLink to="/store/vendeur" className={tab}><UserRound className="h-5 w-5" aria-hidden="true" />{l("Vendeur", "Seller")}</NavLink>
      </nav>
    </div>
  );
}
