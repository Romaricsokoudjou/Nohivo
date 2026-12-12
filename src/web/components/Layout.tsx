import { useCallback, useEffect, useRef, useState } from "react";
import { Link, NavLink, Outlet, useLocation, useNavigate } from "react-router";
import { Bell, Building2, Car, Info, ChartLine, ClipboardList, HandHeart, Languages, LogOut, Menu, MessageCircle, ShieldCheck, ShoppingBag, Smartphone, Store, Wallet, Zap } from "lucide-react";
import { Logo } from "./Logo";
import { MobileTabBar } from "./MobileTabBar";
import { SiteLinks } from "./SiteLinks";
import { InstallHint } from "./InstallHint";
import { ScrollToTop } from "./ScrollToTop";
import { isMobileApp } from "../lib/platform";
import { ThemeSwitcher } from "./ThemeSwitcher";
import { LanguageMenu } from "./LanguageMenu";
import { MobileMenu, type MenuItem } from "./MobileMenu";
import { useI18n } from "../lib/i18n";
import { useAuth } from "../lib/auth";
import { api } from "../lib/api";
import { useCalls } from "../lib/calls";
import { realtime } from "../lib/realtime";
import { NOTIFICATIONS_READ_EVENT } from "../pages/Notifications";
import { pick } from "../lib/lang";

const AUTH_PATHS = ["/connexion", "/inscription", "/mot-de-passe-oublie"];

export function Layout() {
  const { t, lang } = useI18n();
  const { user, logout } = useAuth();
  const [open, setOpen] = useState(false);
  const navigate = useNavigate();
  const location = useLocation();
  const [unread, setUnread] = useState(0);
  const [notifUnread, setNotifUnread] = useState(0);
  const l = (fr: string, en: string, vars?: readonly (string | number)[]) => pick(lang, fr, en, vars);
  const navCls = ({ isActive }: { isActive: boolean }) =>
    `relative whitespace-nowrap py-1 transition hover:text-brand-700 ${isActive ? "text-brand-700 after:absolute after:-bottom-[22px] after:left-0 after:h-0.5 after:w-full after:bg-gold-500 max-md:after:hidden" : ""}`;

  const { notifyIncoming } = useCalls();
  useEffect(() => {
    if (!user) { setNotifUnread(0); return setUnread(0); }
    const refresh = () => {
      api.get<{ unread: number; call: Parameters<typeof notifyIncoming>[0] }>("/conversations/unread")
        .then((r) => { setUnread(r.unread); notifyIncoming(r.call); })
        .catch(() => null);
      api.get<{ unread: number }>("/me/notifications/unread").then((r) => setNotifUnread(r.unread)).catch(() => null);
    };
    refresh();
    // Realtime pushes new messages instantly; the timer is the fallback (and catches calls if the socket is down).
    const off = realtime.subscribe((e) => { if (e.type === "message") refresh(); });
    let tick = 0;
    const timer = setInterval(() => {
      tick++;
      if (document.visibilityState === "visible" && (!realtime.connected || tick % 3 === 0)) refresh();
    }, 20_000);
    const onVisible = () => { if (document.visibilityState === "visible") refresh(); };
    const onRead = () => setNotifUnread(0);
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener(NOTIFICATIONS_READ_EVENT, onRead);
    return () => { off(); clearInterval(timer); document.removeEventListener("visibilitychange", onVisible); window.removeEventListener(NOTIFICATIONS_READ_EVENT, onRead); };
  }, [user, location.pathname, notifyIncoming]);

  // Phones: sign-in pages show only their frame, with no header or bottom bar.
  const bare = AUTH_PATHS.includes(location.pathname);
  // SEARCH keeps its own pill at the bottom, so the bottom bar steps aside there.
  const noBar = bare || location.pathname === "/chercher";

  // Professionals only see their professional space; everyone else sees the consumer side.
  const isPro = !!user?.roles.includes("pro");

  // Phone menu. Opening adds a history entry, so the phone's back button closes it.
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
  // A link in the menu replaces the menu's history entry, so only the flag is cleared.
  const leaveMenu = useCallback(() => { menuEntry.current = false; setOpen(false); }, []);
  useEffect(() => {
    const onPop = () => { if (menuEntry.current) { menuEntry.current = false; setOpen(false); } };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  type MaybeItem = MenuItem | false | null | undefined | "";
  const menuItems: MenuItem[] = (isPro
    ? ([
        { to: "/pro/revenus", label: l("Revenus", "Earnings"), icon: ChartLine },
        { to: "/portefeuille", label: l("Portefeuille", "Wallet"), icon: Wallet },
        { to: "/pro/langues", label: l("Cours de langue", "Language lessons"), icon: Languages },
        { to: "/pro/boutique", label: l("Ma boutique", "My shop"), icon: Store },
        user?.roles.includes("company_member") && { to: "/entreprise", label: l("Entreprise", "Company"), icon: Building2 },
        user?.adminRole && { to: "/admin", label: t("nav.admin"), icon: ShieldCheck },
        { to: "/a-propos", label: l("À propos", "About"), icon: Info },
      ] as MaybeItem[])
    : ([
        { to: "/flash", label: "DELIVERY", icon: Zap },
        { to: "/go", label: "GO", icon: Car },
        { to: "/care", label: "HOME SERVICES", icon: HandHeart },
        { to: "/langues", label: l("Cours de langue", "Language lessons"), icon: Languages },
        { to: "/boutique", label: l("Boutique", "Shop"), icon: ShoppingBag },
        user && { to: "/demandes", label: l("Mes demandes", "My requests"), icon: ClipboardList, end: true },
        user && { to: "/messages", label: l("Messages", "Messages"), icon: MessageCircle, badge: unread },
        user && { to: "/portefeuille", label: l("Portefeuille", "Wallet"), icon: Wallet },
        user?.roles.includes("company_member") && { to: "/entreprise", label: l("Entreprise", "Company"), icon: Building2 },
        !isMobileApp() && { to: "/application", label: l("Application", "App"), icon: Smartphone },
        user?.adminRole && { to: "/admin", label: t("nav.admin"), icon: ShieldCheck },
        { to: "/a-propos", label: l("À propos", "About"), icon: Info },
      ] as MaybeItem[])
  ).filter((x): x is MenuItem => !!x);
  const links = () => isPro ? (
    <>
      <NavLink to="/pro" end className={navCls}>{t("nav.proSpace")}</NavLink>
      <NavLink to="/demandes?vue=pro" end className={navCls}>{l("Demandes reçues", "Incoming requests")}</NavLink>
      <NavLink to="/messages" className={(a) => `${navCls(a)} inline-flex items-center gap-1`}>
        {l("Messages", "Messages")}
        {unread > 0 && <span className="rounded-full bg-gold-400 px-1.5 text-xs font-bold text-brand-950">{unread}</span>}
      </NavLink>
      <NavLink to="/pro/revenus" className={navCls}>{l("Revenus", "Earnings")}</NavLink>
      <NavLink to="/portefeuille" className={navCls}>{l("Portefeuille", "Wallet")}</NavLink>
      <NavLink to="/pro/langues" className={navCls}>{l("Cours de langue", "Language lessons")}</NavLink>
      <NavLink to="/pro/boutique" className={navCls}>{l("Ma boutique", "My shop")}</NavLink>
      {user?.roles.includes("company_member") && <NavLink to="/entreprise" className={navCls}>{l("Entreprise", "Company")}</NavLink>}
      {user?.adminRole && <NavLink to="/admin" className={navCls}>{t("nav.admin")}</NavLink>}
    </>
  ) : (
    <>
      <NavLink to="/recherche" className={navCls}>{t("nav.search")}</NavLink>
      <NavLink to="/flash" className={navCls}>DELIVERY</NavLink>
      <NavLink to="/go" className={navCls}>GO</NavLink>
      <NavLink to="/care" className={navCls}>HOME SERVICES</NavLink>
      <NavLink to="/langues" className={navCls}>{l("Cours de langue", "Language lessons")}</NavLink>
      <NavLink to="/boutique" className={navCls}>{l("Boutique", "Shop")}</NavLink>
      {user && <NavLink to="/demandes" end className={navCls}>{l("Mes demandes", "My requests")}</NavLink>}
      {user && (
        <NavLink to="/messages" className={(a) => `${navCls(a)} inline-flex items-center gap-1`}>
          {l("Messages", "Messages")}
          {unread > 0 && <span className="rounded-full bg-gold-400 px-1.5 text-xs font-bold text-brand-950">{unread}</span>}
        </NavLink>
      )}
      {user && <NavLink to="/portefeuille" className={navCls}>{l("Portefeuille", "Wallet")}</NavLink>}
      {user?.roles.includes("company_member") && <NavLink to="/entreprise" className={navCls}>{l("Entreprise", "Company")}</NavLink>}
      {!isMobileApp() && <NavLink to="/application" className={navCls}>{l("Application", "App")}</NavLink>}
      {user?.adminRole && <NavLink to="/admin" className={navCls}>{t("nav.admin")}</NavLink>}
    </>
  );

  return (
    <div className="flex min-h-screen flex-col">
      <ScrollToTop />
      <header className={`sticky top-0 z-30 border-b border-slate-200/80 bg-white/90 backdrop-blur-md ${bare ? "max-md:hidden" : ""}`} style={{ paddingTop: "env(safe-area-inset-top)" }}>
        <div className="mx-auto flex h-16 max-w-7xl md:h-[72px] items-center justify-between gap-4 px-4">
          <Link to="/" aria-label="NOHIVO"><Logo /></Link>
          <nav className="hidden items-center gap-7 text-[15px] font-medium text-slate-600 md:flex">{links()}</nav>
          <div className="hidden items-center gap-3 md:flex">
            <LanguageMenu />
            <ThemeSwitcher compact />
            {user ? (
              <>
                <Link to="/notifications" className="relative rounded-full p-2 text-slate-600 hover:bg-slate-100 hover:text-brand-700" aria-label="Notifications" title="Notifications">
                  <Bell className="h-5 w-5" aria-hidden="true" />
                  {notifUnread > 0 && <span className="absolute right-1 top-1 h-2.5 w-2.5 rounded-full bg-gold-400" aria-hidden="true" />}
                </Link>
                <Link to="/compte" className="inline-flex items-center gap-2 text-sm font-semibold text-ink hover:text-brand-700">
                  <span className="flex h-9 w-9 items-center justify-center rounded-full bg-brand-800 text-xs font-bold text-gold-300 ring-2 ring-gold-300/60">
                    {(user.firstName[0] ?? "").toUpperCase()}{(user.lastName?.[0] ?? "").toUpperCase()}
                  </span>
                  {user.firstName}
                </Link>
                <button className="btn-outline px-3" onClick={async () => { await logout(); navigate("/"); }} aria-label={t("nav.logout")}>
                  <LogOut className="h-4 w-4" aria-hidden="true" />
                </button>
              </>
            ) : (
              <>
                <Link to="/connexion" className="px-2 text-[15px] font-semibold text-ink hover:text-brand-700">{t("nav.login")}</Link>
                <Link to="/inscription" className="btn border border-brand-700 px-5 text-brand-700 hover:bg-brand-700 hover:text-white">{t("nav.register")}</Link>
              </>
            )}
          </div>
          <div className="flex items-center gap-1 md:hidden">
            {user && (
              <Link to="/notifications" className="relative rounded-full p-2 text-ink" aria-label="Notifications">
                <Bell className="h-6 w-6" aria-hidden="true" />
                {notifUnread > 0 && (
                  <span className="absolute right-0.5 top-0.5 flex h-[18px] min-w-[18px] items-center justify-center rounded-full border-2 border-white bg-red-600 px-1 text-[10px] font-bold text-white">
                    {notifUnread > 99 ? "99+" : notifUnread}
                  </span>
                )}
              </Link>
            )}
            <button className="relative p-1" onClick={openMenu} aria-label="Menu" aria-expanded={open}>
              <Menu className="h-6 w-6" />
              {unread > 0 && !user?.roles.includes("pro") && <span className="absolute right-0 top-0 h-2.5 w-2.5 rounded-full bg-gold-400" aria-hidden="true" />}
            </button>
          </div>
        </div>
      </header>

      <MobileMenu
        open={open}
        items={menuItems}
        onClose={closeMenu}
        onLeave={leaveMenu}
        signedIn={!!user}
        showRegister={!isMobileApp()}
        onLogout={async () => { leaveMenu(); await logout(); navigate("/", { replace: true }); }}
      />

      <main className={`flex-1 ${noBar ? "" : "max-md:pb-[calc(env(safe-area-inset-bottom)+88px)]"}`}>
        <Outlet />
      </main>

      {/* Phones: the footer lives on the À propos page, reached from the menu. */}
      <footer className="border-t border-slate-200 bg-ivory max-md:hidden">
        <SiteLinks />
      </footer>

      {!noBar && <MobileTabBar unread={unread} />}
      {!noBar && <InstallHint />}
    </div>
  );
}
