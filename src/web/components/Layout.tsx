import { useEffect, useState } from "react";
import { Link, NavLink, Outlet, useLocation, useNavigate } from "react-router";
import { Globe, LogOut, Menu, X } from "lucide-react";
import { Logo } from "./Logo";
import { MobileTabBar } from "./MobileTabBar";
import { InstallHint } from "./InstallHint";
import { isMobileApp } from "../lib/platform";
import { ThemeMenu, ThemeSwitcher } from "./ThemeSwitcher";
import { useI18n } from "../lib/i18n";
import { useAuth } from "../lib/auth";
import { api } from "../lib/api";
import { useCatalog } from "../lib/ref";
import { useCalls } from "../lib/calls";
import { realtime } from "../lib/realtime";

export function Layout() {
  const { t, lang, setLang } = useI18n();
  const { user, logout, setUser } = useAuth();
  const [open, setOpen] = useState(false);
  const navigate = useNavigate();
  const location = useLocation();
  const [unread, setUnread] = useState(0);
  const l = (fr: string, en: string) => (lang === "en" ? en : fr);
  const catalog = useCatalog();
  const navCls = ({ isActive }: { isActive: boolean }) =>
    `relative py-1 transition hover:text-brand-700 ${isActive ? "text-brand-700 after:absolute after:-bottom-[22px] after:left-0 after:h-0.5 after:w-full after:bg-gold-500 max-md:after:hidden" : ""}`;

  const { notifyIncoming } = useCalls();
  useEffect(() => {
    if (!user) return setUnread(0);
    const refresh = () =>
      api.get<{ unread: number; call: Parameters<typeof notifyIncoming>[0] }>("/conversations/unread")
        .then((r) => { setUnread(r.unread); notifyIncoming(r.call); })
        .catch(() => null);
    refresh();
    // Realtime pushes new messages instantly; the timer is the fallback (and catches calls if the socket is down).
    const off = realtime.subscribe((e) => { if (e.type === "message") refresh(); });
    let tick = 0;
    const timer = setInterval(() => {
      tick++;
      if (document.visibilityState === "visible" && (!realtime.connected || tick % 3 === 0)) refresh();
    }, 20_000);
    const onVisible = () => { if (document.visibilityState === "visible") refresh(); };
    document.addEventListener("visibilitychange", onVisible);
    return () => { off(); clearInterval(timer); document.removeEventListener("visibilitychange", onVisible); };
  }, [user, location.pathname, notifyIncoming]);

  const changeLang = async (l: "fr" | "en") => {
    setLang(l);
    if (user) {
      const r = await api.patch<{ user: typeof user }>("/me", { language: l }).catch(() => null);
      if (r?.user) setUser(r.user);
    }
  };

  const links = (
    <>
      <NavLink to="/recherche" className={navCls} onClick={() => setOpen(false)}>{t("nav.search")}</NavLink>
      <NavLink to="/flash" className={navCls} onClick={() => setOpen(false)}>FLASH</NavLink>
      <NavLink to="/go" className={navCls} onClick={() => setOpen(false)}>GO</NavLink>
      <NavLink to="/langues" className={navCls} onClick={() => setOpen(false)}>{l("Cours de langue", "Language lessons")}</NavLink>
      {user && <NavLink to="/demandes" end className={navCls} onClick={() => setOpen(false)}>{l("Mes demandes", "My requests")}</NavLink>}
      {user && (
        <NavLink to="/messages" className={(a) => `${navCls(a)} inline-flex items-center gap-1`} onClick={() => setOpen(false)}>
          {l("Messages", "Messages")}
          {unread > 0 && <span className="rounded-full bg-gold-400 px-1.5 text-xs font-bold text-brand-950">{unread}</span>}
        </NavLink>
      )}
      {user && <NavLink to="/portefeuille" className={navCls} onClick={() => setOpen(false)}>{l("Portefeuille", "Wallet")}</NavLink>}
      {user?.roles.includes("pro") && <NavLink to="/pro" className={navCls} onClick={() => setOpen(false)}>{t("nav.proSpace")}</NavLink>}
      {user?.roles.includes("company_member") && <NavLink to="/entreprise" className={navCls} onClick={() => setOpen(false)}>{l("Entreprise", "Company")}</NavLink>}
      {!isMobileApp() && <NavLink to="/application" className={navCls} onClick={() => setOpen(false)}>{l("Application", "App")}</NavLink>}
      {user?.adminRole && <NavLink to="/admin" className={navCls} onClick={() => setOpen(false)}>{t("nav.admin")}</NavLink>}
      {!user?.roles.includes("pro") && (
        <NavLink to="/devenir-pro" className={navCls} onClick={() => setOpen(false)}>{t("nav.becomePro")}</NavLink>
      )}
    </>
  );

  return (
    <div className="flex min-h-screen flex-col">
      <header className="sticky top-0 z-30 border-b border-slate-200/80 bg-white/90 backdrop-blur-md" style={{ paddingTop: "env(safe-area-inset-top)" }}>
        <div className="mx-auto flex h-16 max-w-7xl md:h-[72px] items-center justify-between gap-4 px-4">
          <Link to="/" aria-label="NOHIVO"><Logo /></Link>
          <nav className="hidden items-center gap-7 text-[15px] font-medium text-slate-600 md:flex">{links}</nav>
          <div className="hidden items-center gap-3 md:flex">
            <ThemeMenu />
            {user ? (
              <>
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
          <button className="md:hidden" onClick={() => setOpen(!open)} aria-label="Menu">
            {open ? <X className="h-6 w-6" /> : <Menu className="h-6 w-6" />}
          </button>
        </div>
        {open && (
          <div className="border-t border-slate-200 bg-white px-4 py-4 md:hidden">
            <nav className="flex flex-col gap-3 text-sm font-medium">{links}</nav>
            <ThemeSwitcher full className="mt-4" />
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

      <footer className="border-t border-slate-200 bg-ivory max-md:pb-[calc(env(safe-area-inset-bottom)+56px)]">
        <div className="mx-auto max-w-7xl px-4 pb-8 pt-14">
          <div className="grid gap-10 md:grid-cols-[1.3fr_1fr_1fr_1fr]">
            <div>
              <Logo />
              <p className="mt-4 max-w-xs text-lg font-semibold text-brand-800">{t("slogan")}</p>
              <p className="mt-3 max-w-xs text-sm text-slate-500">{t("home.launch")}</p>
              <div className="mt-5">
                <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">{l("Suivez-nous", "Follow us")}</p>
                <div className="mt-2 flex items-center gap-2.5">
                  <a
                    href="https://www.tiktok.com/@nohivopro"
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label={l("NOHIVO sur TikTok", "NOHIVO on TikTok")}
                    title="TikTok"
                    className="flex h-10 w-10 items-center justify-center rounded-full border border-slate-200 bg-white text-ink transition hover:border-brand-700 hover:text-brand-700"
                  >
                    <svg viewBox="0 0 24 24" className="h-[18px] w-[18px]" fill="currentColor" aria-hidden="true">
                      <path d="M19.59 6.69a4.83 4.83 0 0 1-3.77-4.25V2h-3.45v13.67a2.89 2.89 0 0 1-5.2 1.74 2.89 2.89 0 0 1 2.31-4.64 2.93 2.93 0 0 1 .88.13V9.4a6.84 6.84 0 0 0-1-.05A6.33 6.33 0 0 0 5 20.1a6.34 6.34 0 0 0 10.86-4.43v-7a8.16 8.16 0 0 0 4.77 1.52v-3.4a4.85 4.85 0 0 1-1-.1z" />
                    </svg>
                  </a>
                  <a
                    href="https://www.facebook.com/share/1CPZUhHYFV/?mibextid=wwXIfr"
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label={l("NOHIVO sur Facebook", "NOHIVO on Facebook")}
                    title="Facebook"
                    className="flex h-10 w-10 items-center justify-center rounded-full border border-slate-200 bg-white text-ink transition hover:border-brand-700 hover:text-brand-700"
                  >
                    <svg viewBox="0 0 24 24" className="h-[18px] w-[18px]" fill="currentColor" aria-hidden="true">
                      <path d="M24 12.07C24 5.41 18.63 0 12 0S0 5.41 0 12.07C0 18.1 4.39 23.1 10.13 24v-8.44H7.08v-3.49h3.05V9.41c0-3.02 1.79-4.69 4.53-4.69 1.31 0 2.68.24 2.68.24v2.97h-1.51c-1.49 0-1.96.93-1.96 1.89v2.26h3.33l-.53 3.49h-2.8V24C19.61 23.1 24 18.1 24 12.07z" />
                    </svg>
                  </a>
                </div>
              </div>
            </div>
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
                <li><Link className="hover:text-brand-700" to="/langues">{l("Cours de langue", "Language lessons")}</Link></li>
                <li><Link className="hover:text-brand-700" to="/demandes">{l("Mes demandes", "My requests")}</Link></li>
                <li><Link className="hover:text-brand-700" to="/messages">{l("Messages", "Messages")}</Link></li>
                <li><Link className="hover:text-brand-700" to="/flash">NOHIVO FLASH · {l("livraison", "delivery")}</Link></li>
                <li><Link className="hover:text-brand-700" to="/go">NOHIVO GO · {l("transport", "transport")}</Link></li>
                {user && <li><Link className="hover:text-brand-700" to="/courses">{l("Mes courses", "My rides")}</Link></li>}
                <li><Link className="hover:text-brand-700" to="/application">{l("Télécharger l'application", "Download the app")}</Link></li>
                <li><Link className="hover:text-brand-700" to="/portefeuille">{l("Portefeuille", "Wallet")}</Link></li>
                {!user && <li><Link className="hover:text-brand-700" to="/inscription">{t("nav.register")}</Link></li>}
              </ul>
            </div>
            <div>
              <h3 className="text-sm font-semibold text-ink">{l("Professionnels", "Professionals")}</h3>
              <ul className="mt-4 space-y-2.5 text-sm text-slate-600">
                <li><Link className="hover:text-brand-700" to="/devenir-pro">{t("nav.becomePro")}</Link></li>
                <li><Link className="hover:text-brand-700" to="/pro">{t("nav.proSpace")}</Link></li>
                <li><Link className="hover:text-brand-700" to="/entreprise">{l("Espace entreprise", "Company space")}</Link></li>
                <li><Link className="hover:text-brand-700" to="/partenaire">{l("Devenir livreur ou chauffeur", "Become a rider or driver")}</Link></li>
                <li><Link className="hover:text-brand-700" to="/pro/langues">{l("Enseigner une langue", "Teach a language")}</Link></li>
                <li><Link className="hover:text-brand-700" to="/pro/revenus">{l("Revenus et commissions", "Earnings and fees")}</Link></li>
              </ul>
            </div>
          </div>
          <div className="mt-12 flex flex-col gap-4 border-t border-slate-200 pt-6 text-sm text-slate-500 md:flex-row md:items-center md:justify-between">
            <p>© {new Date().getFullYear()} NOHIVO. {t("footer.rights")} <span className="text-slate-400">· {l("Photos", "Photos")} : <a className="hover:text-brand-700" href="https://unsplash.com" target="_blank" rel="noopener noreferrer">Unsplash</a></span></p>
            <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
            <ThemeSwitcher />
            <div className="flex items-center gap-2">
              <Globe className="h-4 w-4 text-brand-700" aria-hidden="true" />
              <span className="sr-only">{t("footer.lang")}</span>
              {(["fr", "en"] as const).map((code) => (
                <button
                  key={code}
                  onClick={() => changeLang(code)}
                  className={`rounded-full px-3 py-1 text-xs font-semibold transition ${lang === code ? "bg-brand-800 text-gold-200" : "text-slate-600 hover:bg-white hover:text-brand-700"}`}
                >
                  {code === "fr" ? "Français" : "English"}
                </button>
              ))}
            </div>
            </div>
          </div>
        </div>
      </footer>

      <MobileTabBar unread={unread} />
      <InstallHint />
    </div>
  );
}
