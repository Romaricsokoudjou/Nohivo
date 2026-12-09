import { useEffect, useState } from "react";
import { Link } from "react-router";
import { Alert, PageTitle, Spinner } from "../../components/ui";
import { api, formatMoney } from "../../lib/api";

interface Stats {
  users: number; clients: number; pros: number; verifiedPros: number; pendingVerifications: number; companies: number;
  requests: number; bookings: number; confirmedBookings: number; openDisputes: number; openReports: number;
  commissions: { currency: string; due: number | null; paid: number | null }[];
}

export function AdminHome() {
  const [stats, setStats] = useState<Stats | null>(null);
  const [error, setError] = useState("");
  useEffect(() => { api.get<{ stats: Stats }>("/admin/stats").then((r) => setStats(r.stats)).catch((e) => setError(e.code)); }, []);
  if (error) return <Alert>Accès refusé ou erreur ({error}).</Alert>;
  if (!stats) return <Spinner />;
  const tiles: [string, number, string?][] = [
    ["Utilisateurs", stats.users], ["Clients", stats.clients], ["Professionnels", stats.pros], ["Pros vérifiés", stats.verifiedPros],
    ["Vérifications en attente", stats.pendingVerifications, "/admin/verifications"], ["Entreprises", stats.companies],
    ["Demandes", stats.requests], ["Réservations", stats.bookings], ["Interventions confirmées", stats.confirmedBookings],
    ["Réclamations ouvertes", stats.openDisputes, "/admin/reclamations"], ["Signalements ouverts", stats.openReports, "/admin/signalements"],
  ];
  return (
    <>
      <PageTitle>Tableau de bord</PageTitle>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-4">
        {tiles.map(([label, value, link]) => {
          const body = (
            <>
              <p className="text-sm text-slate-500">{label}</p>
              <p className="mt-1 font-display text-3xl font-medium text-brand-800">{value}</p>
            </>
          );
          return link ? <Link key={label} to={link} className="card p-5 hover:border-gold-400">{body}</Link> : <div key={label} className="card p-5">{body}</div>;
        })}
      </div>
      <h2 className="mt-8 font-display text-xl font-medium text-ink">Commissions</h2>
      <div className="card mt-3 overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-ivory text-left text-xs uppercase tracking-wide text-slate-500"><tr><th className="px-4 py-2">Devise</th><th className="px-4 py-2">Dues</th><th className="px-4 py-2">Encaissées</th></tr></thead>
          <tbody>
            {stats.commissions.length === 0 && <tr><td colSpan={3} className="px-4 py-3 text-slate-500">Aucune commission enregistrée pour le moment.</td></tr>}
            {stats.commissions.map((c) => (
              <tr key={c.currency} className="border-t border-slate-100">
                <td className="px-4 py-2 font-medium">{c.currency}</td>
                <td className="px-4 py-2">{formatMoney(Number(c.due ?? 0), c.currency, "fr")}</td>
                <td className="px-4 py-2">{formatMoney(Number(c.paid ?? 0), c.currency, "fr")}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
