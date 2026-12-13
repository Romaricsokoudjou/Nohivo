import { NavLink, Outlet } from "react-router";
import { BadgeCheck, Bike, CalendarCheck, Route as RouteIcon, Tags, Coins, Flag, Globe, LayoutDashboard, ListTree, ScrollText, ShieldAlert, Users, Wallet, ClipboardList, Languages, CalendarClock, Smartphone, Gift, HeartHandshake, PieChart, Scale, Gauge, Trophy, MapPinned, KeyRound } from "lucide-react";
import { useAuth } from "../../lib/auth";

const items = [
  { to: "/admin", label: "Tableau de bord", icon: LayoutDashboard, perm: "stats.read", end: true },
  { to: "/admin/taches", label: "Tâches", icon: ClipboardList, perm: null },
  { to: "/admin/verifications", label: "Vérifications", icon: BadgeCheck, perm: "pros.verify" },
  { to: "/admin/prestations", label: "Prestations des professionnels", icon: Tags, perm: "moderation.manage" },
  { to: "/admin/langues", label: "Professeurs de langue", icon: Languages, perm: "pros.verify" },
  { to: "/admin/boutique", label: "Boutique", icon: Smartphone, perm: "pros.verify" },
  { to: "/admin/annonces", label: "Annonces location et immobilier", icon: KeyRound, perm: "pros.verify" },
  { to: "/admin/care", label: "NOHIVO HOME SERVICES", icon: HeartHandshake, perm: "care.manage" },
  { to: "/admin/utilisateurs", label: "Utilisateurs", icon: Users, perm: "users.read" },
  { to: "/admin/catalogue", label: "Catégories et métiers", icon: ListTree, perm: "catalog.manage" },
  { to: "/admin/pays", label: "Pays, villes et lancement", icon: Globe, perm: "geo.manage" },
  { to: "/admin/interventions", label: "Interventions", icon: CalendarCheck, perm: "bookings.read" },
  { to: "/admin/reclamations", label: "Réclamations", icon: ShieldAlert, perm: "disputes.manage" },
  { to: "/admin/signalements", label: "Signalements", icon: Flag, perm: "moderation.manage" },
  { to: "/admin/commissions", label: "Grille de commissions", icon: Coins, perm: "finance.read" },
  { to: "/admin/livreurs", label: "Livreurs et chauffeurs", icon: Bike, perm: "pros.verify" },
  { to: "/admin/courses", label: "Courses DELIVERY et GO", icon: RouteIcon, perm: "bookings.read" },
  { to: "/admin/tarifs-courses", label: "Tarifs DELIVERY et GO", icon: Tags, perm: "finance.read" },
  { to: "/admin/lieux", label: "Lieux NOHIVO GO", icon: MapPinned, perm: "geo.manage" },
  { to: "/admin/modele", label: "Tableau de bord du modèle", icon: Gauge, perm: "finance.read" },
  { to: "/admin/abonnements-partenaires", label: "Abonnements des professionnels", icon: CalendarClock, perm: "finance.read" },
  { to: "/admin/repartition", label: "Répartition des paiements", icon: PieChart, perm: "finance.read" },
  { to: "/admin/litiges-courses", label: "Litiges de paiement", icon: Scale, perm: "finance.read" },
  { to: "/admin/plaintes-professionnels", label: "Plaintes contre les professionnels", icon: ShieldAlert, perm: "disputes.manage" },
  { to: "/admin/performances", label: "Performances et récompenses", icon: Trophy, perm: "finance.read" },
  { to: "/admin/encaissements", label: "Encaissements", icon: Coins, perm: "finance.read" },
  { to: "/admin/portefeuilles", label: "Portefeuilles et retraits", icon: Wallet, perm: "finance.read" },
  { to: "/admin/parrainage", label: "Parrainage et journal financier", icon: Gift, perm: "finance.read" },
  { to: "/admin/journal", label: "Journal d'audit", icon: ScrollText, perm: "audit.read" },
];

export function AdminLayout() {
  const { user } = useAuth();
  const visible = items.filter((i) => i.perm === null || user?.permissions.includes(i.perm));
  return (
    <div className="mx-auto grid max-w-7xl gap-6 px-4 py-8 lg:grid-cols-[230px_1fr]">
      <aside className="card h-fit p-3">
        <p className="px-3 pb-2 pt-1 text-xs font-semibold uppercase tracking-wide text-gold-600">Administration</p>
        <nav className="flex flex-col gap-1">
          {visible.map((i) => (
            <NavLink key={i.to} to={i.to} end={i.end}
              className={({ isActive }) => `flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium ${isActive ? "bg-brand-800 text-gold-100" : "text-slate-700 hover:bg-brand-50"}`}>
              <i.icon className="h-4 w-4" aria-hidden="true" />{i.label}
            </NavLink>
          ))}
        </nav>
      </aside>
      <div className="min-w-0"><Outlet /></div>
    </div>
  );
}
