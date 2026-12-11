import { NavLink, useLocation } from "react-router";
import { BriefcaseBusiness, Car, ClipboardList, HandHeart, House, MessageCircle, UserRound, Wallet, Zap } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { useI18n } from "../lib/i18n";
import { useAuth } from "../lib/auth";

type Tab = { to: string; label: string; icon: LucideIcon; end?: boolean; badge?: number; alsoActive?: string[] };

/** Bottom navigation shown on phones, as in a native iPhone app. */
export function MobileTabBar({ unread }: { unread: number }) {
  const { lang } = useI18n();
  const { user } = useAuth();
  const { pathname } = useLocation();
  const l = (fr: string, en: string) => (lang === "en" ? en : fr);

  const tabs: Tab[] = user?.roles.includes("pro")
    ? [
        { to: "/pro", label: l("Espace pro", "Pro"), icon: BriefcaseBusiness, end: true },
        { to: "/demandes?vue=pro", label: l("Demandes", "Requests"), icon: ClipboardList, end: true },
        { to: "/messages", label: l("Messages", "Messages"), icon: MessageCircle, badge: unread },
        { to: "/portefeuille", label: l("Portefeuille", "Wallet"), icon: Wallet },
        { to: "/compte", label: l("Compte", "Account"), icon: UserRound },
      ]
    : [
        { to: "/", label: l("Accueil", "Home"), icon: House, end: true },
        { to: "/flash", label: "FLASH", icon: Zap },
        { to: "/go", label: "GO", icon: Car },
        { to: "/care", label: "CARE", icon: HandHeart },
        // Signed out: the login page, which also offers to create an account. Signed in: the account page.
        user
          ? { to: "/compte", label: l("Compte", "Account"), icon: UserRound }
          : { to: "/connexion", label: l("Compte", "Account"), icon: UserRound, alsoActive: ["/inscription", "/mot-de-passe-oublie"] },
      ];

  return (
    <nav
      aria-label={l("Navigation principale", "Main navigation")}
      className="fixed inset-x-0 bottom-0 z-40 border-t border-slate-200 bg-white/95 backdrop-blur-md md:hidden"
      style={{ paddingBottom: "env(safe-area-inset-bottom)" }}
    >
      <ul className="mx-auto flex max-w-lg">
        {tabs.map(({ to, label, icon: Icon, end, badge, alsoActive }) => (
          <li key={to} className="flex-1">
            <NavLink
              to={to}
              end={end}
              className={({ isActive }) =>
                `flex h-14 flex-col items-center justify-center gap-0.5 text-[11px] font-semibold transition ${isActive || alsoActive?.includes(pathname) ? "text-brand-700" : "text-slate-500"}`
              }
            >
              {({ isActive: linkActive }) => {
                const isActive = linkActive || !!alsoActive?.includes(pathname);
                return (
                <>
                  <span className="relative">
                    <Icon className="h-6 w-6" strokeWidth={isActive ? 2.4 : 1.8} aria-hidden="true" />
                    {!!badge && badge > 0 && (
                      <span className="absolute -right-2.5 -top-1.5 min-w-[18px] rounded-full bg-gold-400 px-1 text-center text-[10px] font-bold leading-[18px] text-brand-950">
                        {badge > 99 ? "99+" : badge}
                      </span>
                    )}
                  </span>
                  {label}
                </>
                );
              }}
            </NavLink>
          </li>
        ))}
      </ul>
    </nav>
  );
}
