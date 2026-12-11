import { useEffect, useState } from "react";
import { Link, NavLink, Outlet, useLocation, useNavigate } from "react-router";
import { LogOut, Menu, X } from "lucide-react";
import { Logo } from "./Logo";
import { MobileTabBar } from "./MobileTabBar";
import { InstallHint } from "./InstallHint";
import { ScrollToTop } from "./ScrollToTop";
import { isMobileApp } from "../lib/platform";
import { ThemeSwitcher } from "./ThemeSwitcher";
import { LanguageMenu } from "./LanguageMenu";
import { useI18n } from "../lib/i18n";
import { useAuth } from "../lib/auth";
import { api } from "../lib/api";
import { useCatalog } from "../lib/ref";
import { useCalls } from "../lib/calls";
import { realtime } from "../lib/realtime";

export function Layout() {
  const { t, lang } = useI18n();
  const { user, logout } = useAuth();
  const [open, setOpen] = useState(false);
  const navigate = useNavigate();
  const location = useLocation();
  const [unread, setUnread] = useState(0);
  const l = (fr: string, en: string) => (lang === "en" ? en : fr);
  const catalog = useCatalog();
  const navCls = ({ isActive }: { isActive: boolean }) =>
    `relative whitespace-nowrap py-1 transition hover:text-brand-700 ${isActive ? "text-brand-700 after:absolute after:-bottom-[22px] after:left-0 after:h-0.5 after:w-full after:bg-gold-500 max-md:after:hidden" : ""}`;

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

  // Professionals only see their professional space; everyone else sees the consumer side.
  const isPro = !!user?.roles.includes("pro");
  const links = (inMenu = false) => isPro ? (
    <>
      {!inMenu && <NavLink to="/pro" end className={navCls} onClick={() => setOpen(false)}>{t("nav.proSpace")}</NavLink>}
      {!inMenu && <NavLink to="/demandes?vue=pro" end className={navCls} onClick={() => setOpen(false)}>{l("Demandes reçues", "Incoming requests")}</NavLink>}
      {!inMenu && (
        <NavLink to="/messages" className={(a) => `${navCls(a)} inline-flex items-center gap-1`} onClick={() => setOpen(false)}>
          {l("Messages", "Messages")}
          {unread > 0 && <span className="rounded-full bg-gold-400 px-1.5 text-xs font-bold text-brand-950">{unread}</span>}
        </NavLink>
      )}
      <NavLink to="/pro/revenus" className={navCls} onClick={() => setOpen(false)}>{l("Revenus", "Earnings")}</NavLink>
      <NavLink to="/portefeuille" className={navCls} onClick={() => setOpen(false)}>{l("Portefeuille", "Wallet")}</NavLink>
      <NavLink to="/pro/langues" className={navCls} onClick={() => setOpen(false)}>{l("Cours de langue", "Language lessons")}</NavLink>
      <NavLink to="/pro/boutique" className={navCls} onClick={() => setOpen(false)}>{l("Ma boutique", "My shop")}</NavLink>
      {user?.roles.includes("company_member") && <NavLink to="/entreprise" className={navCls} onClick={() => setOpen(false)}>{l("Entreprise", "Company")}</NavLink>}
      {user?.adminRole && <NavLink to="/admin" className={navCls} onClick={() => setOpen(false)}>{t("nav.admin")}</NavLink>}
    </>
  ) : (
    <>
      {!inMenu && <NavLink to="/recherche" className={navCls} onClick={() => setOpen(false)}>{t("nav.search")}</NavLink>}
      <NavLink to="/flash" className={navCls} onClick={() => setOpen(false)}>FLASH</NavLink>
      <NavLink to="/go" className={navCls} onClick={() => setOpen(false)}>GO</NavLink>
      <NavLink to="/care" className={navCls} onClick={() => setOpen(false)}>CARE</NavLink>
      <NavLink to="/langues" className={navCls} onClick={() => setOpen(false)}>{l("Cours de langue", "Language lessons")}</NavLink>
      <NavLink to="/boutique" className={navCls} onClick={() => setOpen(false)}>{l("Boutique", "Shop")}</NavLink>
      {user && <NavLink to="/demandes" end className={navCls} onClick={() => setOpen(false)}>{l("Mes demandes", "My requests")}</NavLink>}
      {user && (
        <NavLink to="/messages" className={(a) => `${navCls(a)} inline-flex items-center gap-1`} onClick={() => setOpen(false)}>
          {l("Messages", "Messages")}
          {unread > 0 && <span className="rounded-full bg-gold-400 px-1.5 text-xs font-bold text-brand-950">{unread}</span>}
        </NavLink>
      )}
      {user && <NavLink to="/portefeuille" className={navCls} onClick={() => setOpen(false)}>{l("Portefeuille", "Wallet")}</NavLink>}
      {user?.roles.includes("pro") && !inMenu && <NavLink to="/pro" className={navCls} onClick={() => setOpen(false)}>{t("nav.proSpace")}</NavLink>}
      {user?.roles.includes("company_member") && <NavLink to="/entreprise" className={navCls} onClick={() => setOpen(false)}>{l("Entreprise", "Company")}</NavLink>}
      {!isMobileApp() && <NavLink to="/application" className={navCls} onClick={() => setOpen(false)}>{l("Application", "App")}</NavLink>}
      {user?.adminRole && <NavLink to="/admin" className={navCls} onClick={() => setOpen(false)}>{t("nav.admin")}</NavLink>}
    </>
  );

  return (
    <div className="flex min-h-screen flex-col">
      <ScrollToTop />
      <header className="sticky top-0 z-30 border-b border-slate-200/80 bg-white/90 backdrop-blur-md" style={{ paddingTop: "env(safe-area-inset-top)" }}>
        <div className="mx-auto flex h-16 max-w-7xl md:h-[72px] items-center justify-between gap-4 px-4">
          <Link to="/" aria-label="NOHIVO"><Logo /></Link>
          <nav className="hidden items-center gap-7 text-[15px] font-medium text-slate-600 md:flex">{links()}</nav>
          <div className="hidden items-center gap-3 md:flex">
            <LanguageMenu />
            <ThemeSwitcher compact />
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
          <button className="relative md:hidden" onClick={() => setOpen(!open)} aria-label="Menu">
            {open ? <X className="h-6 w-6" /> : <Menu className="h-6 w-6" />}
            {!open && unread > 0 && !user?.roles.includes("pro") && <span className="absolute -right-1 -top-1 h-2.5 w-2.5 rounded-full bg-gold-400" aria-hidden="true" />}
          </button>
        </div>
        {open && (
          <div className="border-t border-slate-200 bg-white px-4 py-4 md:hidden">
            <nav className="flex flex-col gap-3 text-sm font-medium">{links(true)}</nav>
            <div className="mt-4 grid grid-cols-2 gap-2">
              <ThemeSwitcher full />
              <LanguageMenu full />
            </div>
            <div className="mt-4 flex gap-2">
              {user ? (
                <>
                  <Link to="/compte" className="btn-outline flex-1" onClick={() => setOpen(false)}>{t("nav.account")}</Link>
                  <button className="btn-outline flex-1" onClick={async () => { await logout(); setOpen(false); navigate("/"); }}>{t("nav.logout")}</button>
                </>
              ) : (
                !isMobileApp() && <Link to="/inscription" className="btn-primary flex-1" onClick={() => setOpen(false)}>{t("nav.register")}</Link>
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
          <div className="grid gap-10 md:grid-cols-[1.3fr_1fr_1fr]">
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
                    href="https://www.facebook.com/share/1MSqj6EPL3/?mibextid=wwXIfr"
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
            {isPro ? (
              <>
            <div>
              <h3 className="text-sm font-semibold text-ink">{l("Espace professionnel", "Professional space")}</h3>
              <ul className="mt-4 space-y-2.5 text-sm text-slate-600">
                <li><Link className="hover:text-brand-700" to="/pro">{t("nav.proSpace")}</Link></li>
                <li><Link className="hover:text-brand-700" to="/demandes?vue=pro">{l("Demandes reçues", "Incoming requests")}</Link></li>
                <li><Link className="hover:text-brand-700" to="/messages">{l("Messages", "Messages")}</Link></li>
                <li><Link className="hover:text-brand-700" to="/pro/revenus">{l("Revenus et commissions", "Earnings and fees")}</Link></li>
                <li><Link className="hover:text-brand-700" to="/portefeuille">{l("Portefeuille et retraits", "Wallet and withdrawals")}</Link></li>
                <li><Link className="hover:text-brand-700" to="/pro/langues">{l("Cours de langue", "Language lessons")}</Link></li>
                <li><Link className="hover:text-brand-700" to="/entreprise">{l("Espace entreprise", "Company space")}</Link></li>
                <li><Link className="hover:text-brand-700" to="/compte">{t("nav.account")}</Link></li>
              </ul>
            </div>
              </>
            ) : (
              <>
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
                <li><Link className="hover:text-brand-700" to="/care">NOHIVO CARE · {l("personnel à domicile", "home staff")}</Link></li>
                {user && <li><Link className="hover:text-brand-700" to="/courses">{l("Mes courses", "My rides")}</Link></li>}
                <li><Link className="hover:text-brand-700" to="/application">{l("Télécharger l'application", "Download the app")}</Link></li>
                <li><Link className="hover:text-brand-700" to="/portefeuille">{l("Portefeuille", "Wallet")}</Link></li>
                {!user && <li><Link className="hover:text-brand-700" to="/inscription">{t("nav.register")}</Link></li>}
              </ul>
            </div>
              </>
            )}
          </div>
          <div className="mt-12 flex flex-col gap-4 border-t border-slate-200 pt-6 text-sm text-slate-500 md:flex-row md:items-center md:justify-between">
            <p>© {new Date().getFullYear()} NOHIVO. {t("footer.rights")} {!isMobileApp() && !user && <span className="text-slate-400">· <Link className="hover:text-brand-700" to="/devenir-pro">{l("Espace professionnels", "For professionals")}</Link></span>} <span className="text-slate-400">· {l("Photos", "Photos")} : <a className="hover:text-brand-700" href="https://unsplash.com" target="_blank" rel="noopener noreferrer">Unsplash</a></span></p>
          </div>
        </div>
      </footer>

      <MobileTabBar unread={unread} />
      <InstallHint />
    </div>
  );
}
