import { useEffect, useState } from "react";
import { Link, NavLink, Outlet, useLocation } from "react-router";
import { BarChart3, BedDouble, UsersRound,
  BadgeCheck, Bike, CalendarCheck, Route as RouteIcon, Tags, Coins, Flag, Globe, LayoutDashboard, ListTree, LogOut, Menu,
  ScrollText, ShieldCheck, ShieldAlert, Users, Wallet, ClipboardList, Languages, CalendarClock, Smartphone, Gift, HeartHandshake,
  PieChart, Scale, Gauge, Trophy, MapPinned, KeyRound, Video, X, Store, Truck, Search, Settings, Undo2, type LucideIcon, Handshake, Megaphone } from "lucide-react";
import { useAuth } from "../../lib/auth";
import { useI18n } from "../../lib/i18n";
import { useAppInstallMetadata } from "../../lib/proApp";
import { Logo } from "../../components/Logo";
import { InstallHint } from "../../components/InstallHint";
import { ScrollToTop } from "../../components/ScrollToTop";
import { Spinner } from "../../components/ui";
import { AdminAccessDenied, AdminLoginPage, AdminTwoFactorGate } from "./AdminLogin";

type Item = { to: string; label: string; icon: LucideIcon; perm: string | string[] | null; end?: boolean };

/**
 * NOHIVO ADMIN: every control and management screen of the platform, grouped by area.
 * NOHIVO, NOHIVO PRO and NOHIVO RIDE hold no administration link: this application is the only way in.
 */
const groups: { title: string; items: Item[] }[] = [
  {
    title: "Pilotage",
    items: [
      { to: "/admin", label: "Tableau de bord", icon: LayoutDashboard, perm: "stats.read", end: true },
      { to: "/admin/taches", label: "Tâches", icon: ClipboardList, perm: null },
      { to: "/admin/modele", label: "Tableau de bord du modèle", icon: Gauge, perm: "finance.read" },
      { to: "/admin/performances", label: "Performances et récompenses", icon: Trophy, perm: "finance.read" },
      { to: "/admin/recherche", label: "NOHIVO SMART SEARCH", icon: Search, perm: "stats.read" },
    ],
  },
  {
    title: "Vérifications et contenus",
    items: [
      { to: "/admin/verifications", label: "Vérifications", icon: BadgeCheck, perm: "pros.verify" },
      { to: "/admin/workers-services", label: "WORKERS · services proposés", icon: ListTree, perm: ["catalog.manage", "pros.verify"] },
      { to: "/admin/workers-prix", label: "WORKERS · prix", icon: Coins, perm: "rates.manage" },
      { to: "/admin/fiches-reclamees", label: "Fiches réclamées (hôtels, pressings)", icon: MapPinned, perm: ["pros.verify", "place.manage"] },
      { to: "/admin/pressings-prix", label: "Pressings · prix au kilo", icon: Coins, perm: "rates.manage" },
      { to: "/admin/prestations", label: "Prestations des professionnels", icon: Tags, perm: "moderation.manage" },
      { to: "/admin/langues", label: "Professeurs de langue", icon: Languages, perm: ["pros.verify", "lingo.manage"] },
      { to: "/admin/store", label: "NOHIVO STORE · Vendeurs", icon: Store, perm: "store.read" },
      { to: "/admin/store/produits", label: "NOHIVO STORE · Produits", icon: Smartphone, perm: "store.read" },
      { to: "/admin/store/commandes", label: "NOHIVO STORE · Commandes", icon: ClipboardList, perm: "store.read" },
      { to: "/admin/store/livraisons", label: "NOHIVO STORE · Livraisons d'un autre pays", icon: Truck, perm: ["store.orders", "rates.manage"] },
      { to: "/admin/store/fournisseurs", label: "NOHIVO STORE · Fournisseurs", icon: Truck, perm: "store.read" },
      { to: "/admin/store/echelonne", label: "NOHIVO STORE · Paiement échelonné", icon: CalendarClock, perm: "store.read" },
      { to: "/admin/store/sav", label: "NOHIVO STORE · SAV, avis, promotions", icon: HeartHandshake, perm: "store.read" },
      { to: "/admin/promotions", label: "Promotions et Black Friday", icon: Megaphone, perm: "store.read" },
      { to: "/admin/lingerie", label: "NOHIVO LINGERIE · Catégories et pays", icon: Store, perm: "store.read" },
      { to: "/admin/lingerie/articles", label: "NOHIVO LINGERIE · Articles", icon: Store, perm: "store.read" },
      { to: "/admin/boutique/corbeilles", label: "NOHIVO LINGERIE · Corbeilles à appeler", icon: Store, perm: "store.read" },
      { to: "/admin/place", label: "NOHIVO PLACE · Établissements", icon: BedDouble, perm: "place.read" },
      { to: "/admin/place/reservations", label: "NOHIVO PLACE · Réservations", icon: CalendarCheck, perm: "place.read" },
      { to: "/admin/place/finances", label: "NOHIVO PLACE · Finances", icon: Coins, perm: "place.read" },
      { to: "/admin/place/signalements", label: "NOHIVO PLACE · Signalements", icon: Flag, perm: "place.read" },
      { to: "/admin/annonces", label: "Annonces location et immobilier", icon: KeyRound, perm: "pros.verify" },
      { to: "/admin/care", label: "NOHIVO HOME SERVICES", icon: HeartHandshake, perm: "care.manage" },
      { to: "/admin/formation", label: "Vidéos de formation", icon: Video, perm: "pros.verify" },
    ],
  },
  {
    title: "Utilisateurs et territoires",
    items: [
      { to: "/admin/utilisateurs", label: "Utilisateurs", icon: Users, perm: "users.read" },
      { to: "/admin/catalogue", label: "Catégories et métiers", icon: ListTree, perm: "catalog.manage" },
      { to: "/admin/rejoindre", label: "Rejoindre NOHIVO · contacts et partenaires", icon: Handshake, perm: "catalog.manage" },
      { to: "/admin/pays", label: "Pays, villes et lancement", icon: Globe, perm: "geo.manage" },
      { to: "/admin/notifier", label: "Notifier ma zone", icon: Megaphone, perm: "zone.notify" },
    ],
  },
  {
    title: "Activité et litiges",
    items: [
      { to: "/admin/interventions", label: "Interventions", icon: CalendarCheck, perm: "bookings.read" },
      { to: "/admin/reclamations", label: "Réclamations", icon: ShieldAlert, perm: "disputes.manage" },
      { to: "/admin/plaintes-professionnels", label: "Signalements des chauffeurs et livreurs", icon: ShieldAlert, perm: ["disputes.manage", "ride.manage"] },
      { to: "/admin/comptes-signales", label: "Pros et HOME SERVICES signalés", icon: ShieldAlert, perm: "disputes.manage" },
      { to: "/admin/signalements", label: "Signalements", icon: Flag, perm: "moderation.manage" },
    ],
  },
  {
    title: "Chauffeurs et livreurs",
    items: [
      { to: "/admin/livreurs", label: "Livreurs et chauffeurs", icon: Bike, perm: ["pros.verify", "ride.manage"] },
      { to: "/admin/courses", label: "Courses DELIVERY et GO", icon: RouteIcon, perm: "bookings.read" },
      { to: "/admin/tarifs-courses", label: "Tarifs DELIVERY et GO", icon: Tags, perm: "finance.read" },
      { to: "/admin/lieux", label: "Lieux NOHIVO GO", icon: MapPinned, perm: "geo.manage" },
      { to: "/admin/annulations-courses", label: "Portefeuilles et annulations", icon: Undo2, perm: ["ride.manage", "rates.manage", "finance.read"] },
      { to: "/admin/litiges-courses", label: "Litiges de paiement", icon: Scale, perm: ["finance.read", "ride.manage"] },
      { to: "/admin/primes", label: "Primes du mois", icon: Gift, perm: "finance.read" },
    ],
  },
  {
    title: "Finances",
    items: [
      { to: "/admin/a-valider", label: "Argent à valider", icon: ShieldCheck, perm: ["super_admin", "finance.read", "cash.manage", "refunds.manage", "place.finance", "finance.manage"] },
      { to: "/admin/finances", label: "Tableau des finances", icon: BarChart3, perm: "super_admin" },
      { to: "/admin/commissions", label: "Grille de commissions", icon: Coins, perm: "finance.read" },
      { to: "/admin/abonnements-partenaires", label: "Abonnements des professionnels", icon: CalendarClock, perm: "finance.read" },
      { to: "/admin/repartition", label: "Répartition des paiements", icon: PieChart, perm: "finance.read" },
      { to: "/admin/encaissements", label: "Encaissements", icon: Coins, perm: "finance.read" },
      { to: "/admin/portefeuilles", label: "Portefeuilles et retraits", icon: Wallet, perm: "finance.read" },
      { to: "/admin/remboursements", label: "Gestion des remboursements", icon: Undo2, perm: "finance.read" },
      { to: "/admin/parrainage", label: "Parrainage et journal financier", icon: Gift, perm: "finance.read" },
    ],
  },
  {
    title: "Contrôle",
    items: [
      { to: "/admin/securite", label: "Sécurité et performances", icon: ShieldCheck, perm: "security.read" },
      { to: "/admin/assistant", label: "Assistant NOHIVO", icon: ShieldCheck, perm: ["security.read", "security.manage", "stats.read"] },
      { to: "/admin/journal", label: "Journal de tout le système", icon: ScrollText, perm: "audit.read" },
      { to: "/admin/equipe", label: "Équipe et rôles", icon: UsersRound, perm: "admins.manage" },
      { to: "/admin/parametres", label: "Paramètres", icon: Settings, perm: null },
    ],
  },
];

const ROLE_LABELS: Record<string, string> = {
  super_admin: "Super administrateur",
  delegate_admin: "Administrateur délégué",
  moderator: "Modérateur",
  finance: "Finance",
  support: "Support",
  catalog_manager: "Gestion du catalogue",
  store_commercial: "STORE · Administrateur commercial",
  store_sellers: "STORE · Responsable des vendeurs",
  store_products: "STORE · Responsable des produits",
  store_finance: "STORE · Responsable financier",
  store_logistics: "STORE · Responsable logistique",
  store_support: "STORE · Service client",
  store_auditor: "STORE · Auditeur",
  pros_verifier: "Vérification des pros",
  ride_manager: "Responsable RIDE",
  cashier: "Caisse : retraits et recharges",
  refunds_manager: "Remboursements",
  rates_manager: "Tarifs et commissions",
  lingo_manager: "NOHIVO LINGO",
  content_manager: "Contenu de l'accueil",
  auditor: "Auditeur général",
};

function Sidebar({ permissions, onNavigate }: { permissions: string[]; onNavigate?: () => void }) {
  return (
    <nav aria-label="Administration" className="flex flex-col gap-5 px-3 pb-6">
      {groups.map((g) => {
        const visible = g.items.filter((i) => i.perm === null || (Array.isArray(i.perm) ? i.perm : [i.perm]).some((p) => permissions.includes(p)));
        if (!visible.length) return null;
        return (
          <div key={g.title}>
            <p className="px-3 pb-1.5 text-[11px] font-semibold uppercase tracking-[0.12em] text-gold-300/80">{g.title}</p>
            <div className="flex flex-col gap-0.5">
              {visible.map((i) => (
                <NavLink key={i.to} to={i.to} end={i.end} onClick={onNavigate}
                  className={({ isActive }) => `flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium transition ${isActive ? "bg-gold-400/15 text-gold-200" : "text-white/75 hover:bg-white/5 hover:text-white"}`}>
                  <i.icon className="h-4 w-4 shrink-0" aria-hidden="true" />{i.label}
                </NavLink>
              ))}
            </div>
          </div>
        );
      })}
    </nav>
  );
}

/** The NOHIVO ADMIN application: its own sign-in, frame, menu and install icon, outside the NOHIVO, PRO and RIDE frames. */
const PUBLIC_HOSTS = ["nohivo.space", "www.nohivo.space"];

/** NOHIVO ADMIN opens only on its own address: on the public site, its pages do not exist. */
export function AdminHostGate() {
  const { t } = useI18n();
  const onPublic = typeof window !== "undefined" && PUBLIC_HOSTS.includes(window.location.hostname);
  if (onPublic) return <div className="py-24 text-center text-lg text-slate-600">{t("notFound")}</div>;
  return <AdminLayout />;
}

export function AdminLayout() {
  const { user, loading, logout } = useAuth();
  const { lang } = useI18n();
  const l = (fr: string, en: string) => (lang === "en" ? en : fr);
  const [open, setOpen] = useState(false);
  const { pathname } = useLocation();
  useAppInstallMetadata("admin");
  useEffect(() => setOpen(false), [pathname]);
  useEffect(() => {
    if (!open) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("keydown", onKey);
    return () => { document.body.style.overflow = previous; document.removeEventListener("keydown", onKey); };
  }, [open]);

  if (loading) return <Spinner />;
  if (!user) return <AdminLoginPage />;
  if (!user.adminRole) return <AdminAccessDenied />;
  if (user.security?.admin === "setup" || user.security?.admin === "verify") return <AdminTwoFactorGate state={user.security.admin} />;

  const role = ROLE_LABELS[user.adminRole] ?? (user.adminRole.startsWith("custom_") ? "Rôle sur mesure" : user.adminRole);
  // « super_admin » is not a permission: it opens the entries only the super administrator sees (company account, 2026-12-22).
  const sidebarPerms = user.adminRole === "super_admin" ? [...user.permissions, "super_admin"] : user.permissions;
  const signOut = async () => { await logout(); };

  return (
    <div className="min-h-screen bg-ivory lg:pl-72">
      <ScrollToTop />
      {/* Computers: the menu stays on the left. */}
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-72 flex-col overflow-y-auto bg-brand-950 lg:flex">
        <Link to="/admin" className="px-6 pb-6 pt-6" aria-label="NOHIVO ADMIN"><Logo light admin /></Link>
        <Sidebar permissions={sidebarPerms} />
      </aside>

      {/* Phones and tablets: the same menu slides in from the left. */}
      {open && (
        <div className="fixed inset-0 z-[60] lg:hidden" role="dialog" aria-modal="true" aria-label="Menu">
          <button className="absolute inset-0 bg-black/50" aria-label={l("Fermer le menu", "Close the menu")} onClick={() => setOpen(false)} />
          <aside className="absolute inset-y-0 left-0 flex w-[min(20rem,86vw)] flex-col overflow-y-auto bg-brand-950" style={{ paddingTop: "env(safe-area-inset-top)" }}>
            <div className="flex items-center justify-between px-5 pb-5 pt-5">
              <Logo light admin />
              <button className="rounded-full p-1.5 text-white/80 hover:bg-white/10" onClick={() => setOpen(false)} aria-label={l("Fermer", "Close")}>
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>
            <Sidebar permissions={sidebarPerms} onNavigate={() => setOpen(false)} />
          </aside>
        </div>
      )}

      <header className="sticky top-0 z-20 border-b border-slate-200/80 bg-white/95 backdrop-blur-md" style={{ paddingTop: "env(safe-area-inset-top)" }}>
        <div className="flex h-16 items-center justify-between gap-3 px-4 lg:px-8">
          <div className="flex items-center gap-2">
            <button className="rounded-lg p-1.5 text-ink lg:hidden" onClick={() => setOpen(true)} aria-label="Menu" aria-expanded={open}>
              <Menu className="h-6 w-6" aria-hidden="true" />
            </button>
            <Link to="/admin" className="lg:hidden" aria-label="NOHIVO ADMIN"><Logo admin /></Link>
            <p className="hidden text-sm text-slate-500 lg:block">{l("Contrôle et gestion de la plateforme", "Platform control and management")}</p>
          </div>
          <div className="flex items-center gap-2 sm:gap-3">
            {/* Language, theme, profile and password: Paramètres of NOHIVO ADMIN. */}
            <Link to="/admin/parametres" aria-label="Paramètres" className="flex items-center gap-2 rounded-lg hover:bg-slate-100">
              <span className="flex h-9 w-9 items-center justify-center rounded-full bg-brand-800 text-xs font-bold text-gold-300 ring-2 ring-gold-300/60" aria-hidden="true">
                {(user.firstName[0] ?? "").toUpperCase()}{(user.lastName?.[0] ?? "").toUpperCase()}
              </span>
              <span className="hidden leading-tight md:block">
                <span className="block text-sm font-semibold text-ink">{user.firstName} {user.lastName}</span>
                <span className="block text-xs text-slate-500">{role}</span>
              </span>
            </Link>
            <button className="btn-outline px-3" onClick={signOut} aria-label={l("Se déconnecter", "Sign out")} title={l("Se déconnecter", "Sign out")}>
              <LogOut className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-7xl px-4 py-6 lg:px-8 lg:py-8" style={{ paddingBottom: "calc(env(safe-area-inset-bottom) + 2rem)" }}>
        <Outlet />
      </main>
      <InstallHint app="admin" />
    </div>
  );
}
