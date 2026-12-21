import { ReliabilityScore, ReputationFigures, type Reputation } from "../pro/Reputation";
import { Fragment, useCallback, useEffect, useState } from "react";
import { Link, useParams } from "react-router";
import { FileText } from "lucide-react";
import { Alert, PageTitle, Spinner } from "../../components/ui";
import { api, ApiRequestError, fileUrl } from "../../lib/api";
import { itemLabel, type ProFileChecklist } from "../../lib/proFile";
import { useI18n } from "../../lib/i18n";
import { PanelChevron, PanelRow, ProPanel } from "./ProPanel";
import { spokenLanguageName } from "../../components/ProFields";
import { DOCUMENT_LABELS, proAccountLabel, proAccountTone, type ProAccountStatus } from "../../lib/proAccount";

const kindLabel: Record<string, string> = {
  independent: "Indépendant", artisan: "Artisan", technician: "Technicien", company: "Entreprise",
  car_rental: "Location de véhicules", real_estate: "Agence immobilière", restaurant: "Restaurant",
};
const docLabel: Record<string, string> = { identity: "CNI recto", identity_back: "CNI verso", identity_selfie: "Photo en tenant sa CNI", recommendation: "Preuve ou lettre de recommandation", business_registration: "Registre de commerce", certificate: "Diplôme / certificat", insurance: "Assurance", other: "Autre" };
const statusLabel: Record<string, string> = { pending: "En attente", in_review: "En cours", approved: "Validé", rejected: "Refusé", draft: "Incomplets" };

function AccountPill({ status }: { status: ProAccountStatus }) {
  return <span className={`inline-block whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-semibold ring-1 ${proAccountTone(status)}`}>{proAccountLabel(status, "fr")}</span>;
}

interface Row { id: string; status: string; memberId: string; accountStatus: ProAccountStatus; infoRequested: boolean; displayName: string; kind: string; city: string; ownerName: string; email: string | null; phone: string | null; documents: number; submittedAt: string }

export function AdminVerifications() {
  const [status, setStatus] = useState("pending");
  const [q, setQ] = useState("");
  const [search, setSearch] = useState("");
  const [rows, setRows] = useState<Row[] | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  const reload = () => setTick((t) => t + 1);
  useEffect(() => {
    const query = search ? `q=${encodeURIComponent(search)}` : `status=${status}`;
    api.get<{ pros: Row[] }>(`/admin/verifications?${query}`).then((r) => setRows(r.pros));
  }, [status, search, tick]);
  useEffect(() => { setRows(null); setOpenId(null); }, [status, search]);
  return (
    <>
      <PageTitle>Vérification des professionnels</PageTitle>
      <form className="mb-3 flex gap-2" onSubmit={(e) => { e.preventDefault(); setSearch(q.trim()); }}>
        <input className="input max-w-md" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Identifiant PR, nom, e-mail, téléphone, ville ou pays" aria-label="Rechercher un professionnel" />
        <button className="btn-primary" type="submit">Rechercher</button>
        {search && <button className="btn-outline" type="button" onClick={() => { setQ(""); setSearch(""); }}>Effacer</button>}
      </form>
      {!search && (
        <div className="mb-4 flex flex-wrap gap-2">
          {["pending", "in_review", "approved", "rejected", "draft"].map((s) => (
            <button key={s} className={s === status ? "btn-primary" : "btn-outline"} onClick={() => setStatus(s)}>{statusLabel[s]}</button>
          ))}
        </div>
      )}
      {!rows ? <Spinner /> : rows.length === 0 ? <p className="card p-6 text-sm text-slate-500">Aucun dossier.</p> : (
        <div className="card overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-ivory text-left text-xs uppercase tracking-wide text-slate-500"><tr><th className="px-4 py-2">Identifiant</th><th className="px-4 py-2">Professionnel</th><th className="px-4 py-2">Statut du compte</th><th className="px-4 py-2">Type</th><th className="px-4 py-2">Ville</th><th className="px-4 py-2">Contact</th><th className="px-4 py-2">Documents</th><th /></tr></thead>
            <tbody>
              {rows.map((r) => (
                <Fragment key={r.id}>
                  <tr className="cursor-pointer border-t border-slate-100 hover:bg-brand-50" aria-expanded={openId === r.id} onClick={() => setOpenId(openId === r.id ? null : r.id)}>
                    <td className="px-4 py-2 font-mono text-xs font-semibold">{r.memberId}</td>
                    <td className="px-4 py-2"><p className="font-medium">{r.displayName}</p><p className="text-xs text-slate-500">{r.ownerName}</p></td>
                    <td className="px-4 py-2"><AccountPill status={r.accountStatus} />{r.infoRequested && <p className="mt-1 text-xs text-gold-700">Documents demandés</p>}</td>
                    <td className="px-4 py-2">{kindLabel[r.kind]}</td>
                    <td className="px-4 py-2">{r.city}</td>
                    <td className="px-4 py-2 text-xs">{r.email}<br />{r.phone}</td>
                    <td className="px-4 py-2">{r.documents}</td>
                    <td className="px-4 py-2 text-right"><PanelChevron open={openId === r.id} /></td>
                  </tr>
                  {openId === r.id && (
                    <PanelRow colSpan={8}>
                      <ProPanel kind="workers" id={r.id} pending={r.status === "pending" || r.status === "in_review"} detailTo={`/admin/verifications/${r.id}`} onChanged={reload}
                        onApprove={() => api.post(`/admin/verifications/${r.id}/decision`, { decision: "approved" })}
                        onReject={(reason) => api.post(`/admin/verifications/${r.id}/decision`, { decision: "rejected", reason })} />
                    </PanelRow>
                  )}
                </Fragment>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}

interface Detail {
  pro: {
    id: string; memberId: string; accountStatus: ProAccountStatus; userId: string; submittedAt: string | null; reviewStartedAt: string | null; reviewer: string | null;
    infoRequest: string | null; infoRequestedAt: string | null; infoRequestDocuments: string[] | null;
    birthDate: string | null; phoneVerified: boolean; neighborhood: string | null; spokenLanguages: string[]; yearsExperience: number | null; workshopAddress: string | null;
    refereeName: string | null; refereePhone: string | null; refereeEmail: string | null;
    deviceImei: string | null; deviceSerial: string | null;
    slug: string; displayName: string; kind: string; status: string; headline: string | null; bio: string | null; city: string; email: string | null; phone: string | null; ownerName: string; rejectionReason: string | null; avatarKey: string | null };
  file?: ProFileChecklist;
  reputation?: Reputation;
  documents: { id: string; kind: string; fileName: string; status: string; reviewNote: string | null }[];
}

export function AdminVerificationDetail() {
  const { proId } = useParams();
  const { errorText } = useI18n();
  const [data, setData] = useState<Detail | null>(null);
  const [reason, setReason] = useState("");
  const [infoMessage, setInfoMessage] = useState("");
  const [infoDocs, setInfoDocs] = useState<string[]>([]);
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
      <PageTitle sub={`${pro.memberId} - ${kindLabel[pro.kind]} - ${pro.city}`}>{pro.displayName}</PageTitle>
      <div className="mb-4 flex flex-wrap items-center gap-3 text-sm text-slate-600">
        <AccountPill status={pro.accountStatus} />
        {pro.submittedAt && <span>Dossier envoyé le {new Date(pro.submittedAt).toLocaleString("fr-FR")}</span>}
        {pro.reviewStartedAt && <span>Examen ouvert par {pro.reviewer ?? "un administrateur"} le {new Date(pro.reviewStartedAt).toLocaleString("fr-FR")}</span>}
      </div>
      {pro.infoRequest && (
        <div className="mb-4"><Alert kind="info">Documents demandés le {pro.infoRequestedAt ? new Date(pro.infoRequestedAt).toLocaleDateString("fr-FR") : ""} : {pro.infoRequest}
          {!!pro.infoRequestDocuments?.length && ` (${pro.infoRequestDocuments.map((k) => DOCUMENT_LABELS[k]?.[0] ?? k).join(", ")})`}</Alert></div>
      )}
      {msg && <div className="mb-4"><Alert kind={msg.kind}>{msg.text}</Alert></div>}
      {pro.status === "pending" && (
        <section className="card mb-6 flex flex-wrap items-center justify-between gap-3 p-4">
          <p className="text-sm text-slate-600">Le professionnel verra « Vérification en cours » dès que vous ouvrez l'examen.</p>
          <button className="btn-gold" onClick={() => act(() => api.post(`/admin/verifications/${pro.id}/start-review`), "Examen commencé.")}>Commencer la vérification</button>
        </section>
      )}
      <div className="grid gap-6 lg:grid-cols-2">
        <section className="card space-y-2 p-6 text-sm">
          <h2 className="font-display font-bold text-lg text-ink">Informations</h2>
          {pro.avatarKey && <img src={fileUrl(pro.avatarKey)!} alt="" className="h-24 w-24 rounded-full object-cover ring-2 ring-gold-400" />}
          <p><span className="text-slate-500">Titulaire : </span>{pro.ownerName}</p>
          <p><span className="text-slate-500">E-mail : </span>{pro.email ?? "-"}</p>
          <p><span className="text-slate-500">Téléphone : </span>{pro.phone ?? "-"}</p>
          <p><span className="text-slate-500">Date de naissance : </span>{pro.birthDate ? new Date(pro.birthDate + "T00:00:00").toLocaleDateString("fr-FR") : "-"}</p>
          <p><span className="text-slate-500">Ville et quartier : </span>{pro.city}{pro.neighborhood ? `, ${pro.neighborhood}` : ""}</p>
          {pro.workshopAddress && <p><span className="text-slate-500">Adresse professionnelle : </span>{pro.workshopAddress}</p>}
          <p><span className="text-slate-500">Langues parlées : </span>{pro.spokenLanguages?.length ? pro.spokenLanguages.map((c) => spokenLanguageName(c, "fr")).join(", ") : "-"}</p>
          <p><span className="text-slate-500">Expérience : </span>{pro.yearsExperience != null ? `${pro.yearsExperience} an(s)` : "-"}</p>
          <p><span className="text-slate-500">Téléphone WORKERS : </span>{pro.deviceImei ? `IMEI ${pro.deviceImei} · série ${pro.deviceSerial ?? "-"}` : "-"}</p>
          <p><span className="text-slate-500">Recommandé par : </span>{pro.refereeName ? [pro.refereeName, pro.refereePhone, pro.refereeEmail].filter(Boolean).join(" · ") : "-"}</p>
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
      {data.reputation && data.reputation.jobs.total + data.reputation.requests.received > 0 && (
        <section className="mt-6 space-y-3">
          <h2 className="font-display font-bold text-lg text-ink">Réputation (12 derniers mois)</h2>
          <div className="card p-4"><ReliabilityScore rep={data.reputation} lang="fr" /></div>
          <ReputationFigures rep={data.reputation} lang="fr" />
        </section>
      )}
      {(pro.status === "pending" || pro.status === "in_review") && (
        <div className="mt-6 grid gap-6 lg:grid-cols-2">
          <section className="card space-y-3 p-6">
            <h2 className="font-display font-bold text-lg text-ink">Demander des documents</h2>
            <p className="text-sm text-slate-500">Le dossier revient au professionnel avec votre message. Il le complète puis le renvoie.</p>
            <div className="flex flex-wrap gap-3 text-sm">
              {Object.entries(DOCUMENT_LABELS).map(([k, [fr]]) => (
                <label key={k} className="inline-flex items-center gap-2">
                  <input type="checkbox" checked={infoDocs.includes(k)} onChange={(e) => setInfoDocs(e.target.checked ? [...infoDocs, k] : infoDocs.filter((x) => x !== k))} />{fr}
                </label>
              ))}
            </div>
            <textarea className="input" placeholder="Motif et précisions, visibles par le professionnel" value={infoMessage} onChange={(e) => setInfoMessage(e.target.value)} />
            <button className="btn-outline" disabled={infoMessage.trim().length < 5} onClick={() => act(() => api.post(`/admin/verifications/${pro.id}/request-info`, { message: infoMessage, documents: infoDocs }), "Demande envoyée au professionnel.")}>Envoyer la demande</button>
          </section>
          <section className="card space-y-3 p-6">
            <h2 className="font-display font-bold text-lg text-ink">Décision</h2>
            <textarea className="input" placeholder="Motif (obligatoire en cas de refus, visible par le professionnel)" value={reason} onChange={(e) => setReason(e.target.value)} />
            <div className="flex flex-wrap gap-2">
              <button className="btn-primary" disabled={file && !file.complete} onClick={() => act(() => api.post(`/admin/verifications/${pro.id}/decision`, { decision: "approved" }), "Compte approuvé.")}>Approuver le compte</button>
              <button className="btn-danger" onClick={() => act(() => api.post(`/admin/verifications/${pro.id}/decision`, { decision: "rejected", reason }), "Compte refusé.")}>Refuser le compte</button>
            </div>
            <p className="text-xs text-slate-500">L'approbation rend le profil visible des clients NOHIVO, avec le badge vert. La suspension et la désactivation se font depuis Utilisateurs.</p>
          </section>
        </div>
      )}
    </>
  );
}
