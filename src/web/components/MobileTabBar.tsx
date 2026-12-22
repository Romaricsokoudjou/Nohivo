import { useEffect, useState, type ComponentType, type CSSProperties, type SVGProps } from "react";
import { NavLink, useLocation } from "react-router";
import { Activity, Car, Gauge, ChartLine, ClipboardList, HandHeart, House, ShoppingBag, UserRound, Wallet, Zap } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { useI18n } from "../lib/i18n";
import { useAuth } from "../lib/auth";
import { WorkerIcon } from "./WorkerIcon";
import { useActivity } from "../lib/activity";
import { useProChrome } from "../lib/proApp";

/** Asks the bottom bar to open the GO options, as if GO had been tapped. */
export const OPEN_GO_EVENT = "nohivo:open-go";

type Tab = { to: string; label: string; icon: LucideIcon; end?: boolean; badge?: number; alsoActive?: string[] };

/** Options that spring out of the GO button, in an arc above it. RIDE only orders rides. */
const FAN: { to: string; label: string; icon: LucideIcon | ComponentType<SVGProps<SVGSVGElement> & { strokeWidth?: number }>; x: number; y: number }[] = [
  { to: "/flash", label: "DELIVERY", icon: Zap, x: -118, y: -50 },
  { to: "/go", label: "RIDE", icon: Car, x: -42, y: -114 },
  { to: "/workers", label: "WORKERS", icon: WorkerIcon, x: 42, y: -114 },
  { to: "/care", label: "HOME SERVICES", icon: HandHeart, x: 118, y: -50 },
];

function TabLink({ tab, pathname, dark = false, ride = false }: { tab: Tab; pathname: string; dark?: boolean; ride?: boolean }) {
  const { to, label, icon: Icon, end, badge, alsoActive } = tab;
  return (
    <NavLink
      to={to}
      end={end}
      className={({ isActive }) =>
        `flex h-14 flex-col items-center justify-center gap-0.5 text-[11px] font-semibold transition ${isActive || alsoActive?.includes(pathname) ? (ride ? "text-ride-300" : dark ? "text-gold-300" : "text-brand-700") : dark ? "text-white/60" : "text-slate-500"}`
      }
    >
      {({ isActive: linkActive }) => {
        const isActive = linkActive || !!alsoActive?.includes(pathname);
        return (
          <>
            <span className="relative">
              <Icon className="h-6 w-6" strokeWidth={isActive ? 2.4 : 1.8} aria-hidden="true" />
              {!!badge && badge > 0 && (
                <span className={`absolute -right-2.5 -top-1.5 min-w-[18px] rounded-full ${ride ? "bg-ride-400" : "bg-gold-400"} px-1 text-center text-[10px] font-bold leading-[18px] text-brand-950 ring-2 ${ride ? "ring-anthracite" : dark ? "ring-[#070a09]" : "ring-white"}`}>
                  {badge > 99 ? "99+" : badge}
                </span>
              )}
            </span>
            <span className="max-w-full truncate px-0.5">{label}</span>
          </>
        );
      }}
    </NavLink>
  );
}

/**
 * A tab of the NOHIVO bar (Romaric, 2026-12-22: « Inspire toi de ça, juste du visuel… NOHIVO doit être unique »):
 * the open tab grows into a green pill with its gold icon and its name, the others are icons alone.
 */
function PillTab({ tab, pathname }: { tab: Tab; pathname: string }) {
  const { to, label, icon: Icon, end, badge, alsoActive } = tab;
  return (
    <NavLink to={to} end={end} aria-label={label} title={label}
      className={({ isActive }) => `nv-pill-tab flex h-12 min-w-0 items-center justify-center rounded-full transition-[background-color,padding,color] duration-300 ${isActive || alsoActive?.includes(pathname)
        ? "nv-pill-on gap-1.5 bg-brand-700 px-3.5 text-white"
        : "w-12 shrink-0 text-slate-500 hover:text-brand-700"}`}>
      {({ isActive: linkActive }) => {
        const isActive = linkActive || !!alsoActive?.includes(pathname);
        return (
          <>
            <span className="relative shrink-0">
              <Icon className={`h-[22px] w-[22px] ${isActive ? "text-gold-300" : ""}`} strokeWidth={isActive ? 2.3 : 1.8} aria-hidden="true" />
              {!!badge && badge > 0 && (
                <span className="absolute -right-2 -top-1.5 min-w-[16px] rounded-full bg-gold-400 px-1 text-center text-[10px] font-bold leading-4 text-brand-950 ring-2 ring-white">
                  {badge > 99 ? "99+" : badge}
                </span>
              )}
            </span>
            {isActive && <span className="min-w-0 truncate text-[13px] font-semibold">{label}</span>}
          </>
        );
      }}
    </NavLink>
  );
}

/** Bottom navigation shown on phones, as in a native app. */
export function MobileTabBar({ ride = false }: { unread?: number; ride?: boolean }) {
  const { lang } = useI18n();
  const { user } = useAuth();
  const { pathname } = useLocation();
  const proChrome = useProChrome();
  const l = (fr: string, en: string) => (lang === "en" ? en : fr);
  const [open, setOpen] = useState(false);
  const [boing, setBoing] = useState(0);
  // Count of things under way, shown on Activité; reloaded when the page is opened or left.
  const activity = useActivity(pathname === "/activite" ? "on" : "off");
  const activeCount = activity?.filter((i) => i.active).length ?? 0;

  // Any navigation folds the options back in.
  useEffect(() => setOpen(false), [pathname]);
  useEffect(() => {
    const onOpen = () => { setBoing((n) => n + 1); setOpen(true); };
    window.addEventListener(OPEN_GO_EVENT, onOpen);
    return () => window.removeEventListener(OPEN_GO_EVENT, onOpen);
  }, []);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  const buzz = () => { try { navigator.vibrate?.(12); } catch { /* not supported */ } };
  const tapGo = () => {
    buzz();
    setBoing((n) => n + 1);
    // GO only opens and folds the options; each ride goes through its bubble.
    setOpen((o) => !o);
  };

  // Profil opens Mon compte (Romaric, 2026-12-20): wallet, orders, referees; name and photo are in Paramètres.
  const account: Tab = user
    ? { to: "/compte", label: l("Profil", "Profile"), icon: UserRound, alsoActive: ["/compte", "/parametres"] }
    : { to: "/connexion", label: l("Profil", "Profile"), icon: UserRound, alsoActive: ["/inscription", "/mot-de-passe-oublie"] };
  const activityTab: Tab = { to: "/activite", label: l("Activité", "Activity"), icon: Activity, badge: activeCount };

  // NOHIVO RIDE: the drivers' and riders' application, anthracite with the NOHIVO green. Notifications sit in the header,
  // the account and settings in the menu.
  if (ride) {
    const tabs: Tab[] = [
      { to: "/ride", label: l("Tableau de bord", "Dashboard"), icon: Gauge, end: true },
      { to: "/portefeuille", label: l("Portefeuille", "Wallet"), icon: Wallet },
    ];
    return (
      <nav aria-label={l("Navigation principale", "Main navigation")} className="pro-chrome fixed inset-x-0 bottom-0 z-40 border-t border-ride-500/25 bg-anthracite/95 backdrop-blur-md md:hidden" style={{ paddingBottom: "env(safe-area-inset-bottom)" }}>
        <ul className="mx-auto flex max-w-lg">
          {tabs.map((t) => <li key={t.to} className="min-w-0 flex-1"><TabLink tab={t} pathname={pathname} dark ride /></li>)}
        </ul>
      </nav>
    );
  }

  // NOHIVO PRO: the professionals' application has its own dark bar. Notifications sit in the header, the wallet in the menu.
  if (proChrome && user?.roles.includes("pro")) {
    const tabs: Tab[] = [
      { to: "/pro", label: l("Accueil", "Home"), icon: House, end: true },
      { to: "/demandes?vue=pro", label: l("Commandes", "Orders"), icon: ClipboardList, end: true },
      { to: "/pro/revenus", label: l("Revenus", "Earnings"), icon: ChartLine },
      { to: "/compte", label: l("Profil", "Profile"), icon: UserRound, alsoActive: ["/compte", "/parametres", "/pro/profil"] },
    ];
    return (
      <nav aria-label={l("Navigation principale", "Main navigation")} className="pro-chrome fixed inset-x-0 bottom-0 z-40 border-t border-gold-500/25 bg-[#070a09]/95 backdrop-blur-md md:hidden" style={{ paddingBottom: "env(safe-area-inset-bottom)" }}>
        <ul className="mx-auto flex max-w-lg">
          {tabs.map((t) => <li key={t.to} className="min-w-0 flex-1"><TabLink tab={t} pathname={pathname} dark /></li>)}
        </ul>
      </nav>
    );
  }

  // Romaric, 2026-12-20: Boutique takes the place of Messages; the conversations are in the header, beside the bell.
  const left: Tab[] = [
    { to: "/", label: l("Accueil", "Home"), icon: House, end: true },
    { to: "/boutique", label: l("Boutique", "Shop"), icon: ShoppingBag },
  ];
  const right: Tab[] = [activityTab, account];

  return (
    <>
      <div
        className={`fixed inset-0 z-[39] bg-brand-950/60 transition-opacity duration-300 md:hidden ${open ? "opacity-100" : "pointer-events-none opacity-0"}`}
        onClick={() => setOpen(false)}
        aria-hidden="true"
      />
      <nav
        aria-label={l("Navigation principale", "Main navigation")}
        className={`fixed inset-x-0 bottom-0 z-40 px-2.5 md:hidden ${open ? "go-open" : ""}`}
        style={{ paddingBottom: "calc(env(safe-area-inset-bottom) + 8px)" }}
      >
        {/* A white pill floating above the page, GO standing in its middle. */}
        <div className="nv-pill-bar relative mx-auto flex h-16 max-w-lg items-center rounded-full border border-slate-200 bg-white px-2 shadow-[0_10px_30px_-12px_rgba(6,26,20,0.45)]">
          <ul className="flex min-w-0 flex-1 items-center justify-around gap-1">
            {left.map((t) => <li key={t.to} className="min-w-0"><PillTab tab={t} pathname={pathname} /></li>)}
          </ul>
          <div className="relative h-16 w-[76px] shrink-0">
            {/* The four options, hidden behind GO until it is tapped. */}
            <div className="absolute left-1/2 top-1 h-0 w-0">
              {FAN.map((o, i) => (
                <NavLink
                  key={o.to}
                  to={o.to}
                  tabIndex={open ? 0 : -1}
                  aria-hidden={!open}
                  aria-label={o.label}
                  title={o.label}
                  onClick={() => { buzz(); setOpen(false); }}
                  className="go-fan-opt absolute -left-[30px] -top-9 flex w-[60px] flex-col items-center gap-1.5 text-center text-[12px] font-bold leading-tight tracking-normal text-white"
                  style={{ "--x": `${o.x}px`, "--y": `${o.y}px`, "--d": `${i * 55}ms`, "--r": `${(FAN.length - 1 - i) * 40}ms` } as CSSProperties}
                >
                  <span className="flex h-[52px] w-[52px] items-center justify-center rounded-full bg-gradient-to-b from-gold-300 to-gold-500 text-brand-900 shadow-[0_12px_24px_-10px_rgba(0,0,0,0.55)] ring-2 ring-white/15">
                    <o.icon className="h-6 w-6" strokeWidth={2.1} aria-hidden="true" />
                  </span>
                  <span className="sr-only">{o.label}</span>
                </NavLink>
              ))}
            </div>
            <span className="absolute left-1/2 -top-5 -translate-x-1/2">
              <button
                key={boing}
                type="button"
                onClick={tapGo}
                aria-label="GO"
                aria-expanded={open}
                className={`go-btn flex h-[64px] w-[64px] items-center justify-center rounded-full font-display text-xl font-extrabold tracking-wide text-gold-300 ${boing ? "go-boing" : ""}`}
              >
                GO
              </button>
            </span>
          </div>
          <ul className="flex min-w-0 flex-1 items-center justify-around gap-1">
            {right.map((t) => <li key={t.to} className="min-w-0"><PillTab tab={t} pathname={pathname} /></li>)}
          </ul>
        </div>
      </nav>
    </>
  );
}
