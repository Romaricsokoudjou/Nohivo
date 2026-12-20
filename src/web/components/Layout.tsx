import { useCallback, useEffect, useRef, useState } from "react";
import { Link, NavLink, Outlet, useLocation, useNavigate } from "react-router";
import { Activity, Bell, Building2, Car, ChartLine, Info, ClipboardList, HandHeart, LayoutDashboard, LogOut, Menu, MessageCircle, ShoppingBag, Smartphone, Star, UserRound, Wallet, Zap } from "lucide-react";
import { Logo } from "./Logo";
import { MobileTabBar } from "./MobileTabBar";
import { SiteLinks } from "./SiteLinks";
import { InstallHint } from "./InstallHint";
import { IdentityBand } from "./IdentityBand";
import { ScrollToTop } from "./ScrollToTop";
import { isMobileApp, PRO_SIGNUP_PATH } from "../lib/platform";
import { useAppInstallMetadata, useProChrome } from "../lib/proApp";
import { RIDE_HOME, useRideChrome } from "../lib/rideApp";
import { ThemeSwitcher } from "./ThemeSwitcher";
import { LanguageMenu } from "./LanguageMenu";
import { MobileMenu, type MenuItem } from "./MobileMenu";
import { useI18n } from "../lib/i18n";
import { useAuth } from "../lib/auth";
import { api, fileUrl } from "../lib/api";
import { useCalls } from "../lib/calls";
import { playMessageSound } from "../lib/sounds";
import { realtime } from "../lib/realtime";
import { NOTIFICATIONS_READ_EVENT } from "../pages/Notifications";

const AUTH_PATHS = ["/connexion", "/inscription", "/mot-de-passe-oublie"];

export function Layout() {
  const { t, lang } = useI18n();
  const { user, logout } = useAuth();
  const [open, setOpen] = useState(false);
  const navigate = useNavigate();
  const location = useLocation();
  const [unread, setUnread] = useState(0);
  const [notifUnread, setNotifUnread] = useState(0);
  const l = (fr: string, en: string) => (lang === "en" ? en : fr);
  // NOHIVO PRO (professionals' application) has its own dark frame, logo and install metadata.
  // NOHIVO RIDE (drivers' and riders' application) has its own anthracite frame with the NOHIVO green, and wins on its own pages.
  const rideChrome = useRideChrome();
  const proChrome = useProChrome() && !rideChrome;
  const dark = proChrome || rideChrome;
  useAppInstallMetadata(rideChrome ? "ride" : proChrome ? "pro" : "nohivo");
  const homePath = rideChrome ? RIDE_HOME : proChrome ? "/pro" : "/";
  const navCls = ({ isActive }: { isActive: boolean }) =>
    `relative whitespace-nowrap py-1 transition ${rideChrome ? "hover:text-ride-300" : proChrome ? "hover:text-gold-300" : "hover:text-brand-700"} ${isActive ? `${rideChrome ? "text-ride-300 after:bg-ride-400" : proChrome ? "text-gold-300 after:bg-gold-500" : "text-brand-700 after:bg-gold-500"} after:absolute after:-bottom-[22px] after:left-0 after:h-0.5 after:w-full max-md:after:hidden` : ""}`;

  const { notifyIncoming } = useCalls();
  const lastUnread = useRef<number | null>(null);
  useEffect(() => {
    if (!user) { lastUnread.current = null; setNotifUnread(0); return setUnread(0); }
    const refresh = () => {
      api.get<{ unread: number; call: Parameters<typeof notifyIncoming>[0] }>("/conversations/unread")
        .then((r) => {
          // A new message while NOHIVO is open plays the sound chosen in Settings › Sonnerie.
          if (lastUnread.current !== null && r.unread > lastUnread.current && document.visibilityState === "visible" && !r.call) playMessageSound();
          lastUnread.current = r.unread;
          setUnread(r.unread);
          notifyIncoming(r.call);
        })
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

  // In NOHIVO PRO, a professional sees their professional space; the clients' side stays NOHIVO for everyone.
  const isPro = proChrome && !!user?.roles.includes("pro");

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
  // NOHIVO PRO and NOHIVO RIDE, like NOHIVO STORE: the menu with three lines lists every page of the application,
  // on every screen size. No way to NOHIVO: each application is installed on its own (his rule, 2026-12-16).
  const menuItems: MenuItem[] = (rideChrome
    ? ([
        user && { to: RIDE_HOME, label: l("Tableau de bord", "Dashboard"), icon: LayoutDashboard, end: true },
        user && { to: "/portefeuille", label: l("Portefeuille", "Wallet"), icon: Wallet },
        user && { to: "/messages", label: l("Messages", "Messages"), icon: MessageCircle, badge: unread },
        { to: "/a-propos", label: l("À propos", "About"), icon: Info },
      ] as MaybeItem[])
    : isPro
    ? ([
        { to: "/pro", label: l("Tableau de bord", "Dashboard"), icon: LayoutDashboard, end: true },
        { to: "/demandes?vue=pro", label: l("Commandes", "Orders"), icon: ClipboardList, end: true },
        { to: "/messages", label: l("Messages", "Messages"), icon: MessageCircle, badge: unread },
        { to: "/pro/revenus", label: l("Revenus", "Earnings"), icon: ChartLine },
        { to: "/pro/profil", label: l("Profil", "Profile"), icon: UserRound },
        { to: "/pro/reputation", label: l("Réputation", "Reputation"), icon: Star },
        { to: "/portefeuille", label: l("Portefeuille", "Wallet"), icon: Wallet },
        { to: "/activite", label: l("Activité", "Activity"), icon: Activity },
        // Every professional can register a company and its team from here.
        { to: "/entreprise", label: l("Entreprise et équipe", "Company and team"), icon: Building2 },
        { to: "/a-propos", label: l("À propos", "About"), icon: Info },
      ] as MaybeItem[])
    : proChrome
    ? ([{ to: "/a-propos", label: l("À propos", "About"), icon: Info }] as MaybeItem[])
    : ([
        { to: "/flash", label: "DELIVERY", icon: Zap },
        { to: "/go", label: "GO", icon: Car },
        { to: "/care", label: "HOME SERVICES", icon: HandHeart },
        { to: "/boutique", label: "STORE", icon: ShoppingBag },
        user && { to: "/demandes", label: l("Mes demandes", "My requests"), icon: ClipboardList, end: true },
        user && { to: "/messages", label: l("Messages", "Messages"), icon: MessageCircle, badge: unread },
        user && { to: "/portefeuille", label: l("Portefeuille", "Wallet"), icon: Wallet },
        user?.roles.includes("company_member") && { to: "/entreprise", label: l("Entreprise", "Company"), icon: Building2 },
        !isMobileApp() && { to: "/application", label: l("Application", "App"), icon: Smartphone },
        { to: "/a-propos", label: l("À propos", "About"), icon: Info },
      ] as MaybeItem[])
  ).filter((x): x is MenuItem => !!x);
  const links = () => rideChrome ? (user ? (
    <>
      <NavLink to={RIDE_HOME} end className={navCls}>{l("Tableau de bord", "Dashboard")}</NavLink>
      <NavLink to="/portefeuille" className={navCls}>{l("Portefeuille", "Wallet")}</NavLink>
      <NavLink to="/messages" className={(a) => `${navCls(a)} inline-flex items-center gap-1`}>
        {l("Messages", "Messages")}
        {unread > 0 && <span className="rounded-full bg-ride-400 px-1.5 text-xs font-bold text-anthracite">{unread}</span>}
      </NavLink>
    </>
  ) : null) : isPro ? (
    <>
      <NavLink to="/pro" end className={navCls}>{l("Accueil", "Home")}</NavLink>
      <NavLink to="/demandes?vue=pro" end className={navCls}>{l("Commandes", "Orders")}</NavLink>
      <NavLink to="/messages" className={(a) => `${navCls(a)} inline-flex items-center gap-1`}>
        {l("Messages", "Messages")}
        {unread > 0 && <span className="rounded-full bg-gold-400 px-1.5 text-xs font-bold text-brand-950">{unread}</span>}
      </NavLink>
      <NavLink to="/pro/revenus" className={navCls}>{l("Revenus", "Earnings")}</NavLink>
    </>
  ) : proChrome ? null : (
    <>
      <NavLink to="/recherche" className={navCls}>{t("nav.search")}</NavLink>
      <NavLink to="/flash" className={navCls}>DELIVERY</NavLink>
      <NavLink to="/go" className={navCls}>GO</NavLink>
      <NavLink to="/care" className={navCls}>HOME SERVICES</NavLink>
      <NavLink to="/boutique" className={navCls}>STORE</NavLink>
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
    </>
  );

  return (
    <div className="flex min-h-screen flex-col">
      <ScrollToTop />
      <header
        className={`sticky top-0 z-30 border-b backdrop-blur-md ${rideChrome ? "pro-chrome border-ride-500/25 bg-anthracite/95 text-white" : proChrome ? "pro-chrome border-gold-500/25 bg-[#070a09]/95 text-white" : "border-slate-200/80 bg-white/90"} ${bare ? "max-md:hidden" : ""}`}
        style={{ paddingTop: "env(safe-area-inset-top)" }}
      >
        <div className="mx-auto flex h-16 max-w-7xl md:h-[72px] items-center justify-between gap-4 px-4">
          {rideChrome
            ? <Link to={RIDE_HOME} aria-label="NOHIVO RIDE"><Logo light ride /></Link>
            : proChrome
            ? <Link to="/pro" aria-label="NOHIVO WORKERS"><Logo light pro /></Link>
            : <Link to="/" aria-label="NOHIVO"><Logo /></Link>}
          <nav className={`hidden items-center gap-7 text-[15px] font-medium md:flex ${dark ? "text-white/75" : "text-slate-600"}`}>{links()}</nav>
          <div className="hidden items-center gap-3 md:flex">
            {/* Signed in, language and theme are in Paramètres only. */}
            {!dark && !user && <LanguageMenu />}
            {!dark && !user && <ThemeSwitcher compact />}
            {user ? (
              <>
                <Link to="/notifications" className={`relative rounded-full p-2 ${dark ? "text-white/80 hover:bg-white/10 hover:text-gold-300" : "text-slate-600 hover:bg-slate-100 hover:text-brand-700"}`} aria-label="Notifications" title="Notifications">
                  <Bell className="h-5 w-5" aria-hidden="true" />
                  {notifUnread > 0 && <span className="absolute right-1 top-1 h-2.5 w-2.5 rounded-full bg-gold-400" aria-hidden="true" />}
                </Link>
                <Link to="/compte" className={`inline-flex items-center gap-2 text-sm font-semibold ${dark ? "text-white hover:text-gold-300" : "text-ink hover:text-brand-700"}`}>
                  <span className="flex h-9 w-9 items-center justify-center rounded-full bg-brand-800 text-xs font-bold text-gold-300 ring-2 ring-gold-300/60">
                    {(user.firstName[0] ?? "").toUpperCase()}{(user.lastName?.[0] ?? "").toUpperCase()}
                  </span>
                  {!dark && user.firstName}
                </Link>
                {!dark && (
                  <button className="btn-outline px-3" onClick={async () => { await logout(); navigate(homePath); }} aria-label={t("nav.logout")}>
                    <LogOut className="h-4 w-4" aria-hidden="true" />
                  </button>
                )}
              </>
            ) : (
              <>
                <Link to={rideChrome ? `/connexion?next=${RIDE_HOME}` : proChrome ? "/connexion?next=/pro" : "/connexion"} className={`px-2 text-[15px] font-semibold ${dark ? "text-white hover:text-gold-300" : "text-ink hover:text-brand-700"}`}>{t("nav.login")}</Link>
                {rideChrome
                  ? <Link to={`/inscription?type=driver&next=${RIDE_HOME}`} className="btn bg-ride-500 px-5 font-semibold text-anthracite hover:bg-ride-400">{l("Devenir chauffeur", "Become a driver")}</Link>
                  : proChrome
                  ? <Link to={PRO_SIGNUP_PATH} className="btn-gold px-5">{l("Créer mon compte pro", "Create my pro account")}</Link>
                  : <Link to="/inscription" className="btn border border-brand-700 px-5 text-brand-700 hover:bg-brand-700 hover:text-white">{t("nav.register")}</Link>}
              </>
            )}
            {dark && (
              <button className="rounded-full p-2 text-white hover:bg-white/10" onClick={openMenu} aria-label="Menu" aria-expanded={open}>
                <Menu className="h-6 w-6" aria-hidden="true" />
              </button>
            )}
          </div>
          <div className="flex items-center gap-1 md:hidden">
            {/* Romaric, 2026-12-16: the profile photo sits beside the bell once signed in. 2026-12-20: touching it opens the profile settings. */}
            {user && <HeaderAvatar user={user} />}
            {/* Romaric, 2026-12-20: Boutique took the place of Messages in the bottom bar, so the conversations sit here, beside the bell. */}
            {user && !dark && (
              <Link to="/messages" className="relative rounded-full p-2 text-ink" aria-label={l("Messages", "Messages")}>
                <MessageCircle className="h-6 w-6" aria-hidden="true" />
                {unread > 0 && (
                  <span className="absolute right-0.5 top-0.5 flex h-[18px] min-w-[18px] items-center justify-center rounded-full border-2 border-white bg-gold-400 px-1 text-[10px] font-bold text-brand-950">
                    {unread > 99 ? "99+" : unread}
                  </span>
                )}
              </Link>
            )}
            {user && (
              <Link to="/notifications" className={`relative rounded-full p-2 ${dark ? "text-white" : "text-ink"}`} aria-label="Notifications">
                <Bell className="h-6 w-6" aria-hidden="true" />
                {notifUnread > 0 && (
                  <span className="absolute right-0.5 top-0.5 flex h-[18px] min-w-[18px] items-center justify-center rounded-full border-2 border-white bg-red-600 px-1 text-[10px] font-bold text-white">
                    {notifUnread > 99 ? "99+" : notifUnread}
                  </span>
                )}
              </Link>
            )}
            <button className={`relative p-1 ${dark ? "text-white" : ""}`} onClick={openMenu} aria-label="Menu" aria-expanded={open}>
              <Menu className="h-6 w-6" />
              {unread > 0 && rideChrome && <span className="absolute right-0 top-0 h-2.5 w-2.5 rounded-full bg-gold-400" aria-hidden="true" />}
            </button>
          </div>
        </div>
        {/* NOHIVO PRO and NOHIVO RIDE, as in NOHIVO STORE: who is signed in, with their identifier and account status. */}
        {dark && user && !bare && <IdentityBand app={rideChrome ? "ride" : "pro"} />}
      </header>

      <MobileMenu
        open={open}
        items={menuItems}
        onClose={closeMenu}
        onLeave={leaveMenu}
        signedIn={!!user}
        showRegister={!isMobileApp()}
        pro={proChrome}
        ride={rideChrome}
        always={dark}
        onLogout={async () => { leaveMenu(); await logout(); navigate(homePath, { replace: true }); }}
      />

      <main className={`flex-1 ${noBar ? "" : "max-md:pb-[calc(env(safe-area-inset-bottom)+88px)]"}`}>
        <Outlet />
      </main>

      {/* Phones: the footer lives on the À propos page, reached from the menu. */}
      <footer className="border-t border-slate-200 bg-ivory max-md:hidden">
        <SiteLinks />
      </footer>

      {/* A visitor of NOHIVO PRO has no bottom bar until signed in: the consumer bar is never shown there. */}
      {/* NOHIVO RIDE: a visitor has no bottom bar until signed in, like NOHIVO PRO. */}
      {!noBar && (rideChrome ? !!user : !proChrome || isPro) && <MobileTabBar unread={unread} ride={rideChrome} />}
      {!noBar && <InstallHint app={rideChrome ? "ride" : proChrome ? "pro" : "nohivo"} />}
    </div>
  );
}

/** Round profile photo of the signed-in account (initials when there is none). Touching it opens the profile settings. */
function HeaderAvatar({ user }: { user: { firstName: string; lastName?: string | null; avatarKey?: string | null } }) {
  const { lang } = useI18n();
  const src = fileUrl(user.avatarKey);
  const initials = `${(user.firstName[0] ?? "").toUpperCase()}${(user.lastName?.[0] ?? "").toUpperCase()}`;
  return (
    <Link to="/parametres#profil" aria-label={lang === "en" ? "My profile" : "Mon profil"}
      className="mr-0.5 flex h-9 w-9 shrink-0 select-none items-center justify-center overflow-hidden rounded-full bg-brand-800 text-xs font-bold text-gold-300 ring-2 ring-gold-300/60">
      {src ? <img src={src} alt="" className="h-full w-full object-cover" draggable={false} /> : initials}
    </Link>
  );
}
