import { Fragment, useCallback, useEffect, useState, type FormEvent } from "react";
import { Link, useParams } from "react-router";
import { FileText, Plus } from "lucide-react";
import { Alert, PageTitle, Spinner } from "../../components/ui";
import { api, ApiRequestError, formatMoney } from "../../lib/api";
import { useAuth } from "../../lib/auth";
import { useI18n } from "../../lib/i18n";
import { PanelChevron, PanelRow, ProPanel } from "./ProPanel";
import { formatAnswer, lessonLabel, type Question, type QuestionKind } from "../../lib/lessons";

const statusLabel: Record<string, string> = { pending: "En attente", approved: "Validés", rejected: "Refusés", draft: "Brouillons" };
const audienceLabel: Record<string, string> = { all: "Tous", native: "Natifs", non_native: "Non natifs" };
const kindLabel: Record<QuestionKind, string> = {
  text: "Réponse courte", long_text: "Réponse longue", number: "Nombre", yes_no: "Oui / non", choice: "Choix unique", multi: "Choix multiples",
};
const proDocLabel: Record<string, string> = { identity: "CNI recto", identity_back: "CNI verso", identity_selfie: "Photo en tenant sa CNI", recommendation: "Preuve ou lettre de recommandation", business_registration: "Registre de commerce", certificate: "Diplôme / certificat", insurance: "Assurance", other: "Autre" };

type Msg = { kind: "error" | "success"; text: string } | null;
function useAct(reload: () => unknown) {
  const { errorText } = useI18n();
  const [msg, setMsg] = useState<Msg>(null);
  const act = async (fn: () => Promise<unknown>, ok: string) => {
    setMsg(null);
    try { await fn(); setMsg({ kind: "success", text: ok }); await reload(); return true; }
    catch (e) { const err = e as ApiRequestError; setMsg({ kind: "error", text: err.issues?.length ? err.issues.map((i) => `${i.path} : ${i.message}`).join(" ") : errorText(err.code) }); return false; }
  };
  return { msg, act };
}

interface Row {
  id: string; language: string; isNative: boolean; level: string; status: string; submittedAt: string | null;
  hourlyRateMinor: number; currency: string; displayName: string; slug: string; city: string; country: string; documents: number;
}

export function AdminLessons() {
  const { user } = useAuth();
  const [status, setStatus] = useState("pending");
  const [rows, setRows] = useState<Row[] | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  const reload = () => setTick((t) => t + 1);
  useEffect(() => { api.get<{ offers: Row[] }>(`/admin/lessons/offers?status=${status}`).then((r) => setRows(r.offers)).catch(() => setRows([])); }, [status, tick]);
  useEffect(() => { setRows(null); setOpenId(null); }, [status]);
  return (
    <>
      <PageTitle sub="Chaque langue proposée par un professeur est vérifiée ici avant d'être visible des clients.">Professeurs de langue</PageTitle>
      <div className="mb-4 flex flex-wrap items-center gap-2">
        {["pending", "approved", "rejected", "draft"].map((s) => (
          <button key={s} className={s === status ? "btn-primary" : "btn-outline"} onClick={() => setStatus(s)}>{statusLabel[s]}</button>
        ))}
        {user?.permissions.includes("catalog.manage") && <Link to="/admin/langues/parametres" className="ml-auto font-semibold text-brand-700">Langues et questionnaire</Link>}
      </div>
      {!rows ? <Spinner /> : rows.length === 0 ? <p className="card p-6 text-sm text-slate-500">Aucun dossier.</p> : (
        <div className="card overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-ivory text-left text-xs uppercase tracking-wide text-slate-500">
              <tr><th className="px-4 py-2">Professeur</th><th className="px-4 py-2">Langue</th><th className="px-4 py-2">Niveau</th><th className="px-4 py-2">Tarif / h</th><th className="px-4 py-2">Documents</th><th /></tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <Fragment key={r.id}>
                <tr className="cursor-pointer hover:bg-brand-50 border-t border-slate-100" aria-expanded={openId === r.id} onClick={() => setOpenId(openId === r.id ? null : r.id)}>
                    <td className="px-4 py-2"><p className="font-medium">{r.displayName}</p><p className="text-xs text-slate-500">{r.city}, {r.country}</p></td>
                    <td className="px-4 py-2">{r.language}</td>
                    <td className="px-4 py-2">{r.isNative ? "Natif" : r.level}</td>
                    <td className="px-4 py-2">{formatMoney(r.hourlyRateMinor, r.currency, "fr")}</td>
                    <td className="px-4 py-2">{r.documents}</td>
                    <td className="px-4 py-2 text-right"><PanelChevron open={openId === r.id} /></td>
                  </tr>
                {openId === r.id && (
                  <PanelRow colSpan={6}>
                    <ProPanel kind="lingo" id={r.id} pending={status === "pending"} detailTo={`/admin/langues/${r.id}`} onChanged={reload}
                        onApprove={() => api.post(`/admin/lessons/offers/${r.id}/decision`, { decision: "approved" })}
                        onReject={(note) => api.post(`/admin/lessons/offers/${r.id}/decision`, { decision: "rejected", note })} />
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
  offer: {
    id: string; language: string; isNative: boolean; level: string; hourlyRateMinor: number; currency: string; online: boolean; atStudent: boolean;
    atTeacher: boolean; levelsTaught: string[]; description: string | null; answers: Record<string, unknown>; status: string; reviewNote: string | null;
    displayName: string; slug: string; proVerification: string; city: string; country: string; ownerName: string; email: string | null; phone: string | null;
    specialties?: string[]; videoStatus?: string; videoNote?: string | null; videoSeconds?: number | null;
    motherTongue?: string | null; spoken?: { code: string; level: string }[]; explainsIn?: string[];
  };
  questions: Question[];
  documents: { id: string; kind: string; fileName: string }[];
  profileDocuments: { id: string; kind: string; fileName: string; status: string }[];
}

export function AdminLessonDetail() {
  const { offerId } = useParams();
  const [data, setData] = useState<Detail | null>(null);
  const [note, setNote] = useState("");
  const [videoNote, setVideoNote] = useState("");
  const load = useCallback(() => api.get<Detail>(`/admin/lessons/offers/${offerId}`).then(setData), [offerId]);
  useEffect(() => { load(); }, [load]);
  const { msg, act } = useAct(load);
  if (!data) return <Spinner />;
  const { offer: o, questions } = data;
  const formats = [o.online && "En ligne", o.atStudent && "Chez l'élève", o.atTeacher && "Chez le professeur"].filter(Boolean).join(", ");
  return (
    <>
      <Link to="/admin/langues" className="text-sm text-brand-700">Retour à la liste</Link>
      <PageTitle sub={`${o.language} - ${o.isNative ? "langue maternelle" : `niveau ${o.level}`} - ${lessonLabel(o.status, "fr")}`}>{o.displayName}</PageTitle>
      {msg && <div className="mb-4"><Alert kind={msg.kind}>{msg.text}</Alert></div>}
      <div className="grid gap-6 lg:grid-cols-2">
        <section className="card space-y-2 p-6 text-sm">
          <h2 className="font-display font-bold text-lg text-ink">Professeur</h2>
          <p><span className="text-slate-500">Titulaire : </span>{o.ownerName}</p>
          <p><span className="text-slate-500">Ville : </span>{o.city}, {o.country}</p>
          <p><span className="text-slate-500">Contact : </span>{o.email ?? "-"} / {o.phone ?? "-"}</p>
          <p><span className="text-slate-500">Profil vérifié : </span>{o.proVerification === "approved" ? "oui" : "non"}</p>
          <p><span className="text-slate-500">Tarif : </span>{formatMoney(o.hourlyRateMinor, o.currency, "fr")} / heure</p>
          <p><span className="text-slate-500">Formats : </span>{formats}</p>
          <p><span className="text-slate-500">Niveaux acceptés : </span>{o.levelsTaught.map((v) => lessonLabel(v, "fr")).join(", ")}</p>
          {o.description && <p className="whitespace-pre-line"><span className="text-slate-500">Présentation : </span>{o.description}</p>}
          {o.motherTongue && <p><span className="text-slate-500">Langue maternelle : </span>{o.motherTongue}</p>}
          {!!o.spoken?.length && <p><span className="text-slate-500">Parle aussi : </span>{o.spoken.map((x) => `${x.code} ${x.level}`).join(", ")}</p>}
          {!!o.explainsIn?.length && <p><span className="text-slate-500">Explique en : </span>{o.explainsIn.join(", ")}</p>}
          <Link to={`/lingo/prof/${o.id}`} className="text-brand-700 underline">Voir la page publique (NOHIVO LINGO)</Link>
        </section>
        {/* NOHIVO LINGO: the 5-minute presentation video, reviewed apart from the file. */}
        <section className="card space-y-3 p-6 text-sm lg:col-span-2">
          <h2 className="font-display font-bold text-lg text-ink">Vidéo de présentation</h2>
          {!o.videoStatus || o.videoStatus === "none" || o.videoStatus === "uploading" ? <p className="text-slate-500">Pas encore de vidéo.</p> : (
            <>
              <p><span className="text-slate-500">État : </span>{{ pending: "à examiner", approved: "approuvée", rejected: "refusée" }[o.videoStatus] ?? o.videoStatus}
                {o.videoSeconds ? ` · ${Math.floor(o.videoSeconds / 60)} min ${o.videoSeconds % 60} s` : ""}</p>
              {o.videoNote && <p><span className="text-slate-500">Motif : </span>{o.videoNote}</p>}
              <video className="aspect-video w-full max-w-2xl rounded-xl bg-black" controls preload="metadata" playsInline src={`/api/v1/admin/lingo/offers/${o.id}/video`} />
              <p className="text-slate-500">À vérifier : debout, face caméra, de la tête aux pieds à 1,5 m, fond propre, bonne lumière, son clair, parle naturellement dans la langue enseignée, environ 5 minutes.</p>
              {o.videoStatus === "pending" && (
                <div className="space-y-2">
                  <textarea className="input min-h-20" placeholder="Motif si refus (envoyé au professeur)" value={videoNote} onChange={(e) => setVideoNote(e.target.value)} />
                  <div className="flex flex-wrap gap-2">
                    <button className="btn-primary" onClick={() => act(() => api.post(`/admin/lingo/offers/${o.id}/video-decision`, { decision: "approved" }), "Vidéo approuvée.")}>Approuver la vidéo</button>
                    <button className="btn-outline" disabled={!videoNote.trim()} onClick={() => act(() => api.post(`/admin/lingo/offers/${o.id}/video-decision`, { decision: "rejected", note: videoNote.trim() }), "Vidéo refusée.")}>Refuser la vidéo</button>
                  </div>
                </div>
              )}
            </>
          )}
        </section>
        <section className="card space-y-3 p-6 text-sm">
          <h2 className="font-display font-bold text-lg text-ink">Documents du dossier</h2>
          {data.documents.length === 0 && <p className="text-slate-500">Aucun document.</p>}
          {data.documents.map((d) => (
            <a key={d.id} href={`/api/v1/admin/lessons/documents/${d.id}/file`} target="_blank" rel="noreferrer" className="flex items-center gap-2 font-medium text-brand-700 underline">
              <FileText className="h-4 w-4" />{lessonLabel(d.kind, "fr")} - {d.fileName}
            </a>
          ))}
          {data.profileDocuments.length > 0 && (
            <>
              <h3 className="pt-2 font-semibold text-ink">Documents du profil professionnel</h3>
              {data.profileDocuments.map((d) => (
                <a key={d.id} href={`/api/v1/admin/documents/${d.id}/file`} target="_blank" rel="noreferrer" className="flex items-center gap-2 text-brand-700 underline">
                  <FileText className="h-4 w-4" />{proDocLabel[d.kind] ?? d.kind} - {d.fileName} ({statusLabel[d.status]?.toLowerCase() ?? d.status})
                </a>
              ))}
            </>
          )}
        </section>
      </div>
      <section className="card mt-6 space-y-4 p-6 text-sm">
        <h2 className="font-display font-bold text-lg text-ink">Questionnaire</h2>
        <dl className="space-y-3">
          {questions.map((q) => (
            <div key={q.id} className="rounded-xl border border-slate-200 p-3">
              <dt className="text-slate-500">{q.promptFr} <span className="text-xs">({audienceLabel[q.audience]}{q.public ? ", public" : ""})</span></dt>
              <dd className="mt-1 whitespace-pre-line font-medium text-ink">
                {o.answers[q.id] === undefined ? <span className="text-red-700">Sans réponse</span> : formatAnswer({ kind: q.kind, options: q.options, answer: o.answers[q.id] }, "fr")}
              </dd>
            </div>
          ))}
        </dl>
      </section>
      {o.status === "pending" && (
        <section className="card mt-6 space-y-3 p-6">
          <h2 className="font-display font-bold text-lg text-ink">Décision</h2>
          <textarea className="input" placeholder="Motif (obligatoire en cas de refus, visible par le professeur)" value={note} onChange={(e) => setNote(e.target.value)} />
          <div className="flex flex-wrap gap-2">
            <button className="btn-primary" onClick={() => act(() => api.post(`/admin/lessons/offers/${o.id}/decision`, { decision: "approved", note: note || undefined }), "Langue validée : le professeur est visible des clients.")}>
              Valider ({o.isNative ? "badge Natif" : `badge Niveau ${o.level}`})
            </button>
            <button className="btn-danger" onClick={() => act(() => api.post(`/admin/lessons/offers/${o.id}/decision`, { decision: "rejected", note }), "Dossier refusé.")}>Refuser</button>
          </div>
        </section>
      )}
      {o.reviewNote && o.status !== "pending" && <p className="mt-4 text-sm text-slate-600">Note de décision : {o.reviewNote}</p>}
    </>
  );
}

/* ---------------- Settings ---------------- */

interface LangRow { code: string; nameFr: string; nameEn: string; sortOrder: number; active: boolean; teachers: number }
interface QRow extends Question { public: boolean; sortOrder: number; active: boolean }

function LanguageRow({ row, act }: { row: LangRow; act: ReturnType<typeof useAct>["act"] }) {
  const [v, setV] = useState(row);
  const save = (next = v) => act(() => api.patch(`/admin/lessons/languages/${row.code}`, { nameFr: next.nameFr, nameEn: next.nameEn, sortOrder: Number(next.sortOrder), active: next.active }), "Langue enregistrée.");
  return (
    <tr className="border-t border-slate-100">
      <td className="px-3 py-1.5 font-mono text-xs">{row.code}</td>
      <td className="px-3 py-1.5"><input className="input py-1" value={v.nameFr} onChange={(e) => setV({ ...v, nameFr: e.target.value })} /></td>
      <td className="px-3 py-1.5"><input className="input py-1" value={v.nameEn} onChange={(e) => setV({ ...v, nameEn: e.target.value })} /></td>
      <td className="px-3 py-1.5"><input type="number" className="input w-20 py-1" value={v.sortOrder} onChange={(e) => setV({ ...v, sortOrder: Number(e.target.value) })} /></td>
      <td className="px-3 py-1.5 text-center">{row.teachers}</td>
      <td className="px-3 py-1.5"><input type="checkbox" className="accent-brand-700" checked={v.active} onChange={(e) => { const next = { ...v, active: e.target.checked }; setV(next); save(next); }} aria-label="Active" /></td>
      <td className="px-3 py-1.5 text-right"><button className="font-semibold text-brand-700" onClick={() => save()}>Enregistrer</button></td>
    </tr>
  );
}

const emptyQuestion = { audience: "all", kind: "long_text", promptFr: "", promptEn: "", options: "", required: true, public: false, sortOrder: 500, active: true };
type QForm = typeof emptyQuestion;
const toForm = (q: QRow): QForm => ({ ...q, options: q.options.map((o) => `${o.value} | ${o.fr} | ${o.en}`).join("\n") });
const fromForm = (f: QForm) => ({
  ...f,
  sortOrder: Number(f.sortOrder),
  options: ["choice", "multi"].includes(f.kind)
    ? f.options.split("\n").map((line) => line.split("|").map((s) => s.trim())).filter((p) => p[0]).map(([value, fr, en]) => ({ value, fr: fr || value, en: en || fr || value }))
    : [],
});

function QuestionForm({ initial, onSubmit, submitLabel }: { initial: QForm; onSubmit: (f: QForm) => Promise<boolean>; submitLabel: string }) {
  const [f, setF] = useState(initial);
  const submit = async (e: FormEvent) => { e.preventDefault(); if (await onSubmit(f) && initial === emptyQuestion) setF(emptyQuestion); };
  return (
    <form onSubmit={submit} className="grid gap-3 sm:grid-cols-2">
      <label className="block"><span className="label">Question (français)</span><textarea className="input" required minLength={5} value={f.promptFr} onChange={(e) => setF({ ...f, promptFr: e.target.value })} /></label>
      <label className="block"><span className="label">Question (anglais)</span><textarea className="input" required minLength={5} value={f.promptEn} onChange={(e) => setF({ ...f, promptEn: e.target.value })} /></label>
      <label className="block"><span className="label">Posée à</span>
        <select className="input" value={f.audience} onChange={(e) => setF({ ...f, audience: e.target.value })}>{Object.entries(audienceLabel).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
      </label>
      <label className="block"><span className="label">Type de réponse</span>
        <select className="input" value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value })}>{Object.entries(kindLabel).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
      </label>
      {["choice", "multi"].includes(f.kind) && (
        <label className="block sm:col-span-2"><span className="label">Choix possibles, un par ligne : code | français | anglais</span>
          <textarea className="input min-h-24 font-mono text-xs" value={f.options} onChange={(e) => setF({ ...f, options: e.target.value })} placeholder={"adults | Adultes | Adults"} />
        </label>
      )}
      <div className="flex flex-wrap items-center gap-4 text-sm sm:col-span-2">
        <label className="flex items-center gap-2"><input type="checkbox" className="accent-brand-700" checked={f.required} onChange={(e) => setF({ ...f, required: e.target.checked })} />Obligatoire</label>
        <label className="flex items-center gap-2"><input type="checkbox" className="accent-brand-700" checked={f.public} onChange={(e) => setF({ ...f, public: e.target.checked })} />Réponse affichée aux clients</label>
        <label className="flex items-center gap-2"><input type="checkbox" className="accent-brand-700" checked={f.active} onChange={(e) => setF({ ...f, active: e.target.checked })} />Active</label>
        <label className="flex items-center gap-2">Ordre <input type="number" className="input w-24 py-1" value={f.sortOrder} onChange={(e) => setF({ ...f, sortOrder: Number(e.target.value) })} /></label>
        <button className="btn-primary ml-auto">{submitLabel}</button>
      </div>
    </form>
  );
}

export function AdminLessonSettings() {
  const [data, setData] = useState<{ languages: LangRow[]; questions: QRow[] } | null>(null);
  const [newLang, setNewLang] = useState({ code: "", nameFr: "", nameEn: "", sortOrder: 100 });
  const [editing, setEditing] = useState<string | null>(null);
  const load = useCallback(() => api.get<NonNullable<typeof data>>("/admin/lessons/settings").then(setData), []);
  useEffect(() => { load(); }, [load]);
  const { msg, act } = useAct(load);
  if (!data) return <Spinner />;
  return (
    <>
      <Link to="/admin/langues" className="text-sm text-brand-700">Retour aux dossiers</Link>
      <PageTitle sub="Langues proposées aux professeurs et questions posées dans le dossier. Les changements s'appliquent sans modifier l'application.">Langues et questionnaire</PageTitle>
      {msg && <div className="mb-4"><Alert kind={msg.kind}>{msg.text}</Alert></div>}

      <section className="card mb-6 space-y-4 p-6">
        <h2 className="font-display font-bold text-lg text-ink">Questionnaire ({data.questions.length} questions)</h2>
        <ul className="space-y-2">
          {data.questions.map((q) => (
            <li key={q.id} className={`rounded-xl border border-slate-200 p-3 text-sm ${q.active ? "" : "opacity-60"}`}>
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <p className="font-medium text-ink">{q.promptFr}</p>
                  <p className="text-xs text-slate-500">{audienceLabel[q.audience]} · {kindLabel[q.kind]}{q.required ? " · obligatoire" : ""}{q.public ? " · affichée aux clients" : ""}{q.active ? "" : " · désactivée"} · ordre {q.sortOrder}</p>
                </div>
                <button className="font-semibold text-brand-700" onClick={() => setEditing(editing === q.id ? null : q.id)}>{editing === q.id ? "Fermer" : "Modifier"}</button>
              </div>
              {editing === q.id && (
                <div className="mt-3 border-t border-slate-100 pt-3">
                  <QuestionForm initial={toForm(q)} submitLabel="Enregistrer"
                    onSubmit={(f) => act(() => api.patch(`/admin/lessons/questions/${q.id}`, fromForm(f)), "Question enregistrée.")} />
                </div>
              )}
            </li>
          ))}
        </ul>
        <div className="rounded-xl bg-ivory p-4">
          <h3 className="mb-3 flex items-center gap-2 font-semibold text-ink"><Plus className="h-4 w-4" />Ajouter une question</h3>
          <QuestionForm initial={emptyQuestion} submitLabel="Ajouter" onSubmit={(f) => act(() => api.post("/admin/lessons/questions", fromForm(f)), "Question ajoutée.")} />
        </div>
      </section>

      <section className="card space-y-4 p-6">
        <h2 className="font-display font-bold text-lg text-ink">Langues enseignées ({data.languages.length})</h2>
        <form className="flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); act(() => api.post("/admin/lessons/languages", newLang), "Langue ajoutée.").then((ok) => ok && setNewLang({ code: "", nameFr: "", nameEn: "", sortOrder: 100 })); }}>
          <label><span className="label">Code (ISO 639)</span><input className="input w-28" required value={newLang.code} onChange={(e) => setNewLang({ ...newLang, code: e.target.value })} placeholder="ex. bm" /></label>
          <label><span className="label">Nom français</span><input className="input" required value={newLang.nameFr} onChange={(e) => setNewLang({ ...newLang, nameFr: e.target.value })} /></label>
          <label><span className="label">Nom anglais</span><input className="input" required value={newLang.nameEn} onChange={(e) => setNewLang({ ...newLang, nameEn: e.target.value })} /></label>
          <button className="btn-primary">Ajouter</button>
        </form>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-ivory text-left text-xs uppercase tracking-wide text-slate-500">
              <tr><th className="px-3 py-2">Code</th><th className="px-3 py-2">Français</th><th className="px-3 py-2">Anglais</th><th className="px-3 py-2">Ordre</th><th className="px-3 py-2">Professeurs</th><th className="px-3 py-2">Active</th><th /></tr>
            </thead>
            <tbody>{data.languages.map((r) => <LanguageRow key={r.code} row={r} act={act} />)}</tbody>
          </table>
        </div>
      </section>
    </>
  );
}
