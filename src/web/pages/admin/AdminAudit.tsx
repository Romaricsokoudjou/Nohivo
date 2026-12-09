import { useEffect, useState } from "react";
import { PageTitle, Spinner } from "../../components/ui";
import { api } from "../../lib/api";

interface Entry { id: string; action: string; entityType: string; entityId: string | null; details: unknown; ip: string | null; createdAt: string; actor: string | null }

export function AdminAudit() {
  const [page, setPage] = useState(1);
  const [entries, setEntries] = useState<Entry[] | null>(null);
  useEffect(() => { setEntries(null); api.get<{ entries: Entry[] }>(`/admin/audit?page=${page}`).then((r) => setEntries(r.entries)); }, [page]);
  return (
    <>
      <PageTitle sub="Toutes les actions administratives sont enregistrées.">Journal d'audit</PageTitle>
      {!entries ? <Spinner /> : (
        <div className="card overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-ivory text-left text-xs uppercase tracking-wide text-slate-500"><tr><th className="px-3 py-2">Date</th><th className="px-3 py-2">Auteur</th><th className="px-3 py-2">Action</th><th className="px-3 py-2">Élément</th><th className="px-3 py-2">Détails</th></tr></thead>
            <tbody>
              {entries.length === 0 && <tr><td colSpan={5} className="px-3 py-3 text-slate-500">Aucune entrée.</td></tr>}
              {entries.map((e) => (
                <tr key={e.id} className="border-t border-slate-100 align-top">
                  <td className="whitespace-nowrap px-3 py-2">{new Date(e.createdAt).toLocaleString("fr-FR")}</td>
                  <td className="px-3 py-2">{e.actor ?? "-"}</td>
                  <td className="px-3 py-2 font-mono text-xs">{e.action}</td>
                  <td className="px-3 py-2 text-xs">{e.entityType} {e.entityId}</td>
                  <td className="max-w-md truncate px-3 py-2 font-mono text-xs" title={JSON.stringify(e.details)}>{e.details ? JSON.stringify(e.details) : ""}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <div className="mt-4 flex gap-2">
        <button className="btn-outline" disabled={page <= 1} onClick={() => setPage(page - 1)}>Précédent</button>
        <button className="btn-outline" disabled={(entries?.length ?? 0) < 100} onClick={() => setPage(page + 1)}>Suivant</button>
      </div>
    </>
  );
}
