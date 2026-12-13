import { useCallback, useEffect, useRef, useState } from "react";
import { Link, NavLink, Outlet, useNavigate } from "react-router";
import { BadgeCheck, Bell, Home, LayoutDashboard, LifeBuoy, Menu, Package, Percent, ShoppingBag, Star, Store, Wallet } from "lucide-react";
import { Logo } from "../../components/Logo";
import { MobileMenu, type MenuItem } from "../../components/MobileMenu";
import { ScrollToTop } from "../../components/ScrollToTop";
import { useAuth } from "../../lib/auth";
import { useI18n } from "../../lib/i18n";
import { useAppInstallMetadata } from "../../lib/proApp";
import { api } from "../../lib/api";
import type { StoreShop } from "../../lib/store";
import { StatusChip } from "./StoreSeller";

/**
 * NOHIVO STORE: the sellers' application only, with its own frame, logo and install icon (/store).
 * Each seller runs their own shop here; clients buy in the NOHIVO application (/boutique).
 * The account is the NOHIVO account: signing in uses the NOHIVO sign-in page and comes back here.
 */
export function StoreLayout() {
  const { user, logout } = useAuth();
  const { lang } = useI18n();
  const l = (fr: string, en: string) => (lang === "en" ? en : fr);
  const navigate = useNavigate();
  useAppInstallMetadata("store");
  // Menu with three lines, on every screen size, like the NOHIVO application. The phone's back button closes it.
  const [open, setOpen] = useState(false);
  const menuEntry = useRef(false);
  const openMenu = () => {
    window.history.pushState({ ...window.history.state, nohivoMenu: true }, "");
    menuEntry.current = true;
    setOpen(true);
  };
  const closeMenu = useCallback(() => {
    setOpen(false);
    if (menuEntry.current) { menuEntry.current = false; window.history.back(); }
  }, []);
  const leaveMenu = useCallback(() => { menuEntry.current = false; setOpen(false); }, []);
  useEffect(() => {
    const onPop = () => { if (menuEntry.current) { menuEntry.current = false; setOpen(false); } };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);
  // The seller is identified from the home screen on: name of the shop, its number and its status.
  const [shop, setShop] = useState<StoreShop | null>(null);
  useEffect(() => {
    if (!user) { setShop(null); return; }
    api.get<{ shop: StoreShop | null }>("/me/store").then((r) => setShop(r.shop)).catch(() => setShop(null));
  }, [user]);
  const menuItems: MenuItem[] = [
    { to: "/store", label: l("Tableau de bord", "Dashboard"), icon: LayoutDashboard, end: true },
    { to: "/store/vendeur/produits", label: l("Mes produits", "My products"), icon: Package },
    { to: "/store/vendeur/commandes", label: l("Commandes", "Orders"), icon: ShoppingBag },
    { to: "/store/vendeur/sav", label: l("Service après-vente", "After-sales service"), icon: LifeBuoy },
    { to: "/store/vendeur/avis", label: l("Avis clients", "Customer reviews"), icon: Star },
    { to: "/store/vendeur/promotions", label: l("Promotions", "Promotions"), icon: Percent },
    ...(user ? [{ to: "/portefeuille", label: l("Portefeuille", "Wallet"), icon: Wallet }] : []),
    ...(shop?.status === "active" && shop.slug ? [{ to: `/boutique/magasin/${shop.slug}`, label: l("Voir ma boutique sur NOHIVO", "See my shop on NOHIVO"), icon: Store }] : []),
    { to: "/", label: "NOHIVO", icon: Home, end: true },
  ];
  const link = ({ isActive }: { isActive: boolean }) => (isActive ? "text-gold-300" : "text-white/80 hover:text-gold-300");
  const tab = ({ isActive }: { isActive: boolean }) =>
    `flex flex-col items-center gap-0.5 px-3 py-1 text-[0.7rem] font-semibold ${isActive ? "text-gold-300" : "text-white/70"}`;
  const owner = [user?.firstName, user?.lastName].filter(Boolean).join(" ");
  return (
    <div className={`min-h-screen bg-ivory sm:pb-0 ${user ? "pb-20" : ""}`}>
      <ScrollToTop />
      <header className="sticky top-0 z-30 bg-[#070a09] text-white" style={{ paddingTop: "env(safe-area-inset-top)" }}>
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-3 px-4">
          <Link to="/store" aria-label="NOHIVO STORE"><Logo light store /></Link>
          {user && (
            <nav className="hidden items-center gap-6 text-sm font-semibold md:flex">
              <NavLink to="/store" end className={link}>{l("Tableau de bord", "Dashboard")}</NavLink>
              <NavLink to="/store/vendeur/produits" className={link}>{l("Produits", "Products")}</NavLink>
              <NavLink to="/store/vendeur/commandes" className={link}>{l("Commandes", "Orders")}</NavLink>
              <NavLink to="/store/vendeur/sav" className={link}>{l("SAV", "After-sales")}</NavLink>
            </nav>
          )}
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
              <Link to="/connexion?next=/store" className="rounded-full bg-gradient-to-b from-gold-300 to-gold-500 px-4 py-2 text-sm font-bold text-[#070a09]">
                {l("Se connecter", "Sign in")}
              </Link>
            )}
            <button className="rounded-full p-2 text-white hover:bg-white/10" onClick={openMenu} aria-label="Menu" aria-expanded={open}>
              <Menu className="h-6 w-6" aria-hidden="true" />
            </button>
          </div>
        </div>
        {user && (
          <div className="border-t border-white/10">
            <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2 text-sm">
              <BadgeCheck className="h-4 w-4 shrink-0 text-gold-300" aria-hidden="true" />
              <span className="font-semibold text-white">{shop?.tradeName || (shop ? l("Ma boutique", "My shop") : l("Pas encore de boutique", "No shop yet"))}</span>
              {shop && <span className="text-white/60">{shop.code}</span>}
              <span className="text-white/60">{owner}</span>
              {shop && <StatusChip status={shop.status} />}
            </div>
          </div>
        )}
      </header>
      <MobileMenu
        open={open}
        items={menuItems}
        onClose={closeMenu}
        onLeave={leaveMenu}
        signedIn={!!user}
        showRegister
        store
        always
        settingsPath="/store/parametres"
        onLogout={async () => { leaveMenu(); await logout(); navigate("/store", { replace: true }); }}
      />
      <main className="mx-auto max-w-6xl px-4 py-6">
        <Outlet />
      </main>
      {/* Phones: bottom bar of NOHIVO STORE, for a signed-in seller. */}
      {user && <nav className="fixed inset-x-0 bottom-0 z-30 flex justify-around border-t border-white/10 bg-[#070a09] pt-2 sm:hidden"
        style={{ paddingBottom: "max(0.5rem, env(safe-area-inset-bottom))" }} aria-label="NOHIVO STORE">
        <NavLink to="/store" end className={tab}><LayoutDashboard className="h-5 w-5" aria-hidden="true" />{l("Accueil", "Home")}</NavLink>
        <NavLink to="/store/vendeur/produits" className={tab}><Package className="h-5 w-5" aria-hidden="true" />{l("Produits", "Products")}</NavLink>
        <NavLink to="/store/vendeur/commandes" className={tab}><ShoppingBag className="h-5 w-5" aria-hidden="true" />{l("Commandes", "Orders")}</NavLink>
        <NavLink to="/store/vendeur/sav" className={tab}><LifeBuoy className="h-5 w-5" aria-hidden="true" />{l("SAV", "After-sales")}</NavLink>
      </nav>}
    </div>
  );
}
