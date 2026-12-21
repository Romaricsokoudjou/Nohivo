import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router";
import { Alert, PageTitle, Spinner } from "../../components/ui";
import { api, ApiRequestError } from "../../lib/api";
import { useI18n } from "../../lib/i18n";
import { flag } from "../../lib/ref";

interface Claim {
  id: string; kind: string; status: string; legalName: string; rccm: string; taxId: string;
  registrationDocumentId: string | null; identityDocumentId: string | null; reviewNote: string | null; createdAt: string;
  countryCode: string; isNew: boolean; name: string; city: string; memberId: string; userName: string; proId: string | null; proName: string | null;
}

const statusLabel: Record<string, string> = { pending: "À vérifier", approved: "Validées", rejected: "Refusées" };
const kindLabel: Record<string, string> = { pressing: "Pressing", hotel: "Hôtel" };

/**
 * Well-known businesses claimed by their managers (pressings in NOHIVO WORKERS, hotels later): the administrator
 * checks the company's papers and approves or declines. Approved, the business opens for orders in NOHIVO.
 */
export function AdminKnownClaims() {
  const { errorText } = useI18n();
  const [status, setStatus] = useState("pending");
  const [data, setData] = useState<{ claims: Claim[]; counts: { pending: number; known: number; claimed: number } } | null>(null);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState<{ kind: "error" | "success"; text: string } | null>(null);

  const load = useCallback(() => {
    setData(null);
    api.get<NonNullable<typeof data>>(`/admin/known/claims?status=${status}`).then(setData).catch((e) => setMsg({ kind: "error", text: errorText(e.code) }));
  }, [status]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(load, [load]);

  const act = async (fn: () => Promise<unknown>, done: string) => {
    setMsg(null);
    try {
      await fn();
      setMsg({ kind: "success", text: done });
      load();
    } catch (e) {
      setMsg({ kind: "error", text: errorText((e as ApiRequestError).code) });
    }
  };

  return (
    <>
      <PageTitle sub={data ? `${data.counts.known} fiches connues · ${data.counts.claimed} réclamées` : undefined}>Fiches réclamées</PageTitle>
      <div className="mb-4 flex flex-wrap gap-2">
        {["pending", "approved", "rejected"].map((s) => (
          <button key={s} className={s === status ? "btn-primary" : "btn-outline"} onClick={() => setStatus(s)}>
            {statusLabel[s]}{s === "pending" && data ? ` · ${data.counts.pending}` : ""}
          </button>
        ))}
      </div>
      {msg && <div className="mb-4"><Alert kind={msg.kind}>{msg.text}</Alert></div>}
      {!data ? <Spinner /> : data.claims.length === 0 ? <p className="card p-6 text-sm text-slate-500">Aucune demande.</p> : (
        <div className="card overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-ivory text-left text-xs uppercase tracking-wide text-slate-500">
              <tr><th className="px-4 py-2">Établissement</th><th className="px-4 py-2">Gérant</th><th className="px-4 py-2">Raison sociale</th><th className="px-4 py-2">RCCM / n° fiscal</th><th className="px-4 py-2">Papiers</th><th /></tr>
            </thead>
            <tbody>
              {data.claims.map((r) => (
                <tr key={r.id} className="border-t border-slate-100 align-top">
                  <td className="px-4 py-3">
                    <p className="font-semibold">{r.name}</p>
                    <p className="text-xs text-slate-500">{kindLabel[r.kind] ?? r.kind} · {flag(r.countryCode)} {r.city}{r.isNew ? " · nouveau, pas dans la liste" : ""}</p>
                  </td>
                  <td className="px-4 py-3">
                    <p className="font-mono text-xs font-semibold">{r.memberId}</p>
                    <p className="text-xs text-slate-500">{r.userName}</p>
                    {r.proId && <Link className="text-xs font-semibold text-brand-700" to={`/admin/verifications/${r.proId}`}>Dossier WORKERS</Link>}
                  </td>
                  <td className="px-4 py-3">{r.legalName}</td>
                  <td className="px-4 py-3 text-xs">{r.rccm}<br />{r.taxId}</td>
                  <td className="px-4 py-3 text-xs">
                    {r.registrationDocumentId && <a className="block font-semibold text-brand-700 underline" href={`/api/v1/admin/documents/${r.registrationDocumentId}/file`} target="_blank" rel="noreferrer">Registre</a>}
                    {r.identityDocumentId && <a className="block font-semibold text-brand-700 underline" href={`/api/v1/admin/documents/${r.identityDocumentId}/file`} target="_blank" rel="noreferrer">Pièce d'identité</a>}
                  </td>
                  <td className="px-4 py-3">
                    {r.status === "pending" ? (
                      <div className="flex min-w-[220px] flex-col gap-2">
                        <div className="flex gap-2">
                          <button className="btn-primary px-3 py-1.5" onClick={() => act(() => api.post(`/admin/known/claims/${r.id}/approve`, {}), `${r.name} validé.`)}>Valider</button>
                          <button
                            className="btn-outline px-3 py-1.5"
                            onClick={() => {
                              if ((notes[r.id] ?? "").trim().length < 3) return setMsg({ kind: "error", text: "Écrivez le motif du refus." });
                              act(() => api.post(`/admin/known/claims/${r.id}/reject`, { note: notes[r.id].trim() }), `${r.name} refusé.`);
                            }}
                          >Refuser</button>
                        </div>
                        <input className="input py-1.5 text-xs" placeholder="Motif du refus" aria-label={`Motif du refus pour ${r.name}`} value={notes[r.id] ?? ""} onChange={(e) => setNotes({ ...notes, [r.id]: e.target.value })} />
                      </div>
                    ) : r.reviewNote ? <p className="text-xs text-slate-500">{r.reviewNote}</p> : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
