import { useEffect, useState } from "react";
import { Link, NavLink, Outlet, useLocation, useNavigate } from "react-router";
import { LogOut, Menu, X } from "lucide-react";
import { Logo } from "./Logo";
import { useI18n } from "../lib/i18n";
import { useAuth } from "../lib/auth";
import { api } from "../lib/api";

export function Layout() {
  const { t, lang, setLang } = useI18n();
  const { user, logout, setUser } = useAuth();
  const [open, setOpen] = useState(false);
  const navigate = useNavigate();
  const location = useLocation();
  const [unread, setUnread] = useState(0);
  const l = (fr: string, en: string) => (lang === "en" ? en : fr);

  useEffect(() => {
    if (!user) return setUnread(0);
    api.get<{ unread: number }>("/conversations/unread").then((r) => setUnread(r.unread)).catch(() => null);
  }, [user, location.pathname]);

  const changeLang = async (l: "fr" | "en") => {
    setLang(l);
    if (user) {
      const r = await api.patch<{ user: typeof user }>("/me", { language: l }).catch(() => null);
      if (r?.user) setUser(r.user);
    }
  };

  const links = (
    <>
      <NavLink to="/recherche" className="hover:text-brand-700" onClick={() => setOpen(false)}>{t("nav.search")}</NavLink>
      {user && <NavLink to="/demandes" end className="hover:text-brand-700" onClick={() => setOpen(false)}>{l("Mes demandes", "My requests")}</NavLink>}
      {user && (
        <NavLink to="/messages" className="inline-flex items-center gap-1 hover:text-brand-700" onClick={() => setOpen(false)}>
          {l("Messages", "Messages")}
          {unread > 0 && <span className="rounded-full bg-gold-500 px-1.5 text-xs font-bold text-brand-900">{unread}</span>}
        </NavLink>
      )}
      {user?.roles.includes("pro") && <NavLink to="/pro" className="hover:text-brand-700" onClick={() => setOpen(false)}>{t("nav.proSpace")}</NavLink>}
      {user?.roles.includes("company_member") && <NavLink to="/entreprise" className="hover:text-brand-700" onClick={() => setOpen(false)}>{l("Entreprise", "Company")}</NavLink>}
      {user?.adminRole && <NavLink to="/admin" className="hover:text-brand-700" onClick={() => setOpen(false)}>{t("nav.admin")}</NavLink>}
      {!user?.roles.includes("pro") && (
        <NavLink to={user ? "/pro" : "/inscription?type=pro"} className="hover:text-brand-700" onClick={() => setOpen(false)}>{t("nav.becomePro")}</NavLink>
      )}
    </>
  );

  return (
    <div className="flex min-h-screen flex-col">
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-4 px-4">
          <Link to="/" aria-label="NOHIVO"><Logo /></Link>
          <nav className="hidden items-center gap-6 text-sm font-medium text-slate-700 md:flex">{links}</nav>
          <div className="hidden items-center gap-3 md:flex">
            {user ? (
              <>
                <Link to="/compte" className="text-sm font-semibold text-brand-700">{user.firstName}</Link>
                <button className="btn-outline px-3" onClick={async () => { await logout(); navigate("/"); }} aria-label={t("nav.logout")}>
                  <LogOut className="h-4 w-4" aria-hidden="true" />
                </button>
              </>
            ) : (
              <>
                <Link to="/connexion" className="btn-outline">{t("nav.login")}</Link>
                <Link to="/inscription" className="btn-primary">{t("nav.register")}</Link>
              </>
            )}
          </div>
          <button className="md:hidden" onClick={() => setOpen(!open)} aria-label="Menu">
            {open ? <X className="h-6 w-6" /> : <Menu className="h-6 w-6" />}
          </button>
        </div>
        {open && (
          <div className="border-t border-slate-200 bg-white px-4 py-4 md:hidden">
            <nav className="flex flex-col gap-3 text-sm font-medium">{links}</nav>
            <div className="mt-4 flex gap-2">
              {user ? (
                <>
                  <Link to="/compte" className="btn-outline flex-1" onClick={() => setOpen(false)}>{t("nav.account")}</Link>
                  <button className="btn-outline flex-1" onClick={async () => { await logout(); setOpen(false); navigate("/"); }}>{t("nav.logout")}</button>
                </>
              ) : (
                <>
                  <Link to="/connexion" className="btn-outline flex-1" onClick={() => setOpen(false)}>{t("nav.login")}</Link>
                  <Link to="/inscription" className="btn-primary flex-1" onClick={() => setOpen(false)}>{t("nav.register")}</Link>
                </>
              )}
            </div>
          </div>
        )}
      </header>

      <main className="flex-1">
        <Outlet />
      </main>

      <footer className="bg-brand-900 text-brand-100">
        <div className="mx-auto flex max-w-7xl flex-col gap-6 px-4 py-10 md:flex-row md:items-center md:justify-between">
          <div>
            <Logo light />
            <p className="mt-2 text-sm text-gold-300">{t("slogan")}</p>
          </div>
          <div className="flex items-center gap-3 text-sm">
            <span>{t("footer.lang")}</span>
            {(["fr", "en"] as const).map((l) => (
              <button
                key={l}
                onClick={() => changeLang(l)}
                className={`rounded-lg px-2.5 py-1 font-semibold ${lang === l ? "bg-gold-500 text-brand-900" : "bg-brand-800 text-brand-100 hover:bg-brand-700"}`}
              >
                {l.toUpperCase()}
              </button>
            ))}
          </div>
          <p className="text-xs text-brand-200">© {new Date().getFullYear()} NOHIVO. {t("footer.rights")}</p>
        </div>
      </footer>
    </div>
  );
}
