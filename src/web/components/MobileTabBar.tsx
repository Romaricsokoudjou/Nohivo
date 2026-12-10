import { NavLink } from "react-router";
import { BriefcaseBusiness, ClipboardList, House, LogIn, MessageCircle, Search, UserRound, Wallet } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { useI18n } from "../lib/i18n";
import { useAuth } from "../lib/auth";

type Tab = { to: string; label: string; icon: LucideIcon; end?: boolean; badge?: number };

/** Bottom navigation shown on phones, as in a native iPhone app. */
export function MobileTabBar({ unread }: { unread: number }) {
  const { lang } = useI18n();
  const { user } = useAuth();
  const l = (fr: string, en: string) => (lang === "en" ? en : fr);

  const tabs: Tab[] = user?.roles.includes("pro")
    ? [
        { to: "/pro", label: l("Espace pro", "Pro"), icon: BriefcaseBusiness, end: true },
        { to: "/demandes?vue=pro", label: l("Demandes", "Requests"), icon: ClipboardList, end: true },
        { to: "/messages", label: l("Messages", "Messages"), icon: MessageCircle, badge: unread },
        { to: "/portefeuille", label: l("Portefeuille", "Wallet"), icon: Wallet },
        { to: "/compte", label: l("Compte", "Account"), icon: UserRound },
      ]
    : user
    ? [
        { to: "/", label: l("Accueil", "Home"), icon: House, end: true },
        { to: "/recherche", label: l("Rechercher", "Search"), icon: Search },
        { to: "/demandes", label: l("Demandes", "Requests"), icon: ClipboardList, end: true },
        { to: "/messages", label: l("Messages", "Messages"), icon: MessageCircle, badge: unread },
        { to: "/compte", label: l("Compte", "Account"), icon: UserRound },
      ]
    : [
        { to: "/", label: l("Accueil", "Home"), icon: House, end: true },
        { to: "/recherche", label: l("Rechercher", "Search"), icon: Search },
        { to: "/inscription", label: l("S'inscrire", "Sign up"), icon: UserRound },
        { to: "/connexion", label: l("Connexion", "Log in"), icon: LogIn },
      ];

  return (
    <nav
      aria-label={l("Navigation principale", "Main navigation")}
      className="fixed inset-x-0 bottom-0 z-40 border-t border-slate-200 bg-white/95 backdrop-blur-md md:hidden"
      style={{ paddingBottom: "env(safe-area-inset-bottom)" }}
    >
      <ul className="mx-auto flex max-w-lg">
        {tabs.map(({ to, label, icon: Icon, end, badge }) => (
          <li key={to} className="flex-1">
            <NavLink
              to={to}
              end={end}
              className={({ isActive }) =>
                `flex h-14 flex-col items-center justify-center gap-0.5 text-[11px] font-semibold transition ${isActive ? "text-brand-700" : "text-slate-500"}`
              }
            >
              {({ isActive }) => (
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
              )}
            </NavLink>
          </li>
        ))}
      </ul>
    </nav>
  );
}
