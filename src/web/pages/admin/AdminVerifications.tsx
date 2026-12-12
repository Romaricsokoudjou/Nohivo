import { useCallback, useEffect, useState } from "react";
import { Link, useParams } from "react-router";
import { FileText } from "lucide-react";
import { Alert, PageTitle, Spinner } from "../../components/ui";
import { api, ApiRequestError, fileUrl } from "../../lib/api";
import { itemLabel, type ProFileChecklist } from "../../lib/proFile";
import { useI18n } from "../../lib/i18n";

const kindLabel: Record<string, string> = {
  independent: "Indépendant", artisan: "Artisan", technician: "Technicien", company: "Entreprise",
  car_rental: "Location de véhicules", real_estate: "Agence immobilière", restaurant: "Restaurant",
};
const docLabel: Record<string, string> = { identity: "Pièce d'identité", business_registration: "Registre de commerce", certificate: "Diplôme / certificat", insurance: "Assurance", other: "Autre" };
const statusLabel: Record<string, string> = { pending: "En attente", approved: "Validé", rejected: "Refusé", draft: "Brouillon" };

interface Row { id: string; displayName: string; kind: string; city: string; ownerName: string; email: string | null; phone: string | null; documents: number; submittedAt: string }

export function AdminVerifications() {
  const [status, setStatus] = useState("pending");
  const [rows, setRows] = useState<Row[] | null>(null);
  useEffect(() => { setRows(null); api.get<{ pros: Row[] }>(`/admin/verifications?status=${status}`).then((r) => setRows(r.pros)); }, [status]);
  return (
    <>
      <PageTitle>Vérification des professionnels</PageTitle>
      <div className="mb-4 flex gap-2">
        {["pending", "approved", "rejected", "draft"].map((s) => (
          <button key={s} className={s === status ? "btn-primary" : "btn-outline"} onClick={() => setStatus(s)}>{statusLabel[s]}</button>
        ))}
      </div>
      {!rows ? <Spinner /> : rows.length === 0 ? <p className="card p-6 text-sm text-slate-500">Aucun dossier.</p> : (
        <div className="card overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-ivory text-left text-xs uppercase tracking-wide text-slate-500"><tr><th className="px-4 py-2">Professionnel</th><th className="px-4 py-2">Type</th><th className="px-4 py-2">Ville</th><th className="px-4 py-2">Contact</th><th className="px-4 py-2">Documents</th><th /></tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id} className="border-t border-slate-100">
                  <td className="px-4 py-2"><p className="font-medium">{r.displayName}</p><p className="text-xs text-slate-500">{r.ownerName}</p></td>
                  <td className="px-4 py-2">{kindLabel[r.kind]}</td>
                  <td className="px-4 py-2">{r.city}</td>
                  <td className="px-4 py-2 text-xs">{r.email}<br />{r.phone}</td>
                  <td className="px-4 py-2">{r.documents}</td>
                  <td className="px-4 py-2 text-right"><Link className="font-semibold text-brand-700" to={`/admin/verifications/${r.id}`}>Examiner</Link></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}

interface Detail {
  pro: { id: string; slug: string; displayName: string; kind: string; status: string; headline: string | null; bio: string | null; city: string; email: string | null; phone: string | null; ownerName: string; rejectionReason: string | null; avatarKey: string | null };
  file?: ProFileChecklist;
  documents: { id: string; kind: string; fileName: string; status: string; reviewNote: string | null }[];
}

export function AdminVerificationDetail() {
  const { proId } = useParams();
  const { errorText } = useI18n();
  const [data, setData] = useState<Detail | null>(null);
  const [reason, setReason] = useState("");
  const [msg, setMsg] = useState<{ kind: "error" | "success"; text: string } | null>(null);
  const load = useCallback(() => api.get<Detail>(`/admin/verifications/${proId}`).then(setData), [proId]);
  useEffect(() => { load(); }, [load]);

  const act = async (fn: () => Promise<unknown>, ok: string) => {
    setMsg(null);
    try { await fn(); setMsg({ kind: "success", text: ok }); await load(); }
    catch (e) { setMsg({ kind: "error", text: errorText((e as ApiRequestError).code) }); }
  };

  if (!data) return <Spinner />;
  const { pro, documents, file } = data;
  return (
    <>
      <Link to="/admin/verifications" className="text-sm text-brand-700">Retour à la liste</Link>
      <PageTitle sub={`${kindLabel[pro.kind]} - ${pro.city} - ${statusLabel[pro.status]}`}>{pro.displayName}</PageTitle>
      {msg && <div className="mb-4"><Alert kind={msg.kind}>{msg.text}</Alert></div>}
      <div className="grid gap-6 lg:grid-cols-2">
        <section className="card space-y-2 p-6 text-sm">
          <h2 className="font-display font-bold text-lg text-ink">Informations</h2>
          {pro.avatarKey && <img src={fileUrl(pro.avatarKey)!} alt="" className="h-24 w-24 rounded-full object-cover ring-2 ring-gold-400" />}
          <p><span className="text-slate-500">Titulaire : </span>{pro.ownerName}</p>
          <p><span className="text-slate-500">E-mail : </span>{pro.email ?? "-"}</p>
          <p><span className="text-slate-500">Téléphone : </span>{pro.phone ?? "-"}</p>
          <p><span className="text-slate-500">Accroche : </span>{pro.headline ?? "-"}</p>
          <p className="whitespace-pre-line"><span className="text-slate-500">Présentation : </span>{pro.bio ?? "-"}</p>
          <Link to={`/p/${pro.slug}`} className="text-brand-700 underline">Voir la page publique</Link>
        </section>
        <section className="card space-y-3 p-6 text-sm">
          <h2 className="font-display font-bold text-lg text-ink">Documents</h2>
          {documents.length === 0 && <p className="text-slate-500">Aucun document envoyé.</p>}
          {documents.map((d) => (
            <div key={d.id} className="rounded-xl border border-slate-200 p-3">
              <div className="flex items-center justify-between gap-2">
                <a href={`/api/v1/admin/documents/${d.id}/file`} target="_blank" rel="noreferrer" className="flex items-center gap-2 font-medium text-brand-700 underline">
                  <FileText className="h-4 w-4" />{docLabel[d.kind]} - {d.fileName}
                </a>
                <span className="text-xs">{statusLabel[d.status]}</span>
              </div>
              {d.status === "pending" && (
                <div className="mt-2 flex gap-2">
                  <button className="btn-primary px-3 py-1.5" onClick={() => act(() => api.post(`/admin/documents/${d.id}/review`, { status: "approved" }), "Document validé.")}>Valider</button>
                  <button className="btn-outline px-3 py-1.5" onClick={() => act(() => api.post(`/admin/documents/${d.id}/review`, { status: "rejected", note: reason || undefined }), "Document refusé.")}>Refuser</button>
                </div>
              )}
            </div>
          ))}
        </section>
      </div>
      {file && (
        <section className="card mt-6 space-y-3 p-6 text-sm">
          <h2 className="font-display font-bold text-lg text-ink">Dossier {file.complete ? "complet" : "incomplet"}</h2>
          <ul className="grid gap-2 sm:grid-cols-2">
            {file.items.map((i) => (
              <li key={i.key} className="flex items-center gap-2">
                <span className={`h-2.5 w-2.5 rounded-full ${i.done ? "bg-emerald-600" : i.required ? "bg-red-500" : "bg-slate-300"}`} />
                {itemLabel(i.key, "fr")}{!i.required && <span className="text-xs text-slate-400">(conseillé)</span>}
              </li>
            ))}
          </ul>
          <p className="text-slate-500">Le badge vert ne peut être accordé que si le dossier est complet et que chaque document obligatoire a été validé.</p>
        </section>
      )}
      {pro.status === "pending" && (
        <section className="card mt-6 space-y-3 p-6">
          <h2 className="font-display font-bold text-lg text-ink">Décision</h2>
          <textarea className="input" placeholder="Motif (obligatoire en cas de refus, visible par le professionnel)" value={reason} onChange={(e) => setReason(e.target.value)} />
          <div className="flex gap-2">
            <button className="btn-primary" disabled={file && !file.complete} onClick={() => act(() => api.post(`/admin/verifications/${pro.id}/decision`, { decision: "approved" }), "Professionnel vérifié.")}>Accorder le badge vert Vérifié</button>
            <button className="btn-danger" onClick={() => act(() => api.post(`/admin/verifications/${pro.id}/decision`, { decision: "rejected", reason }), "Dossier refusé.")}>Refuser le dossier</button>
          </div>
        </section>
      )}
    </>
  );
}
