import { useCallback, useEffect, useState } from "react";
import { Link, useParams, useSearchParams } from "react-router";
import { Alert, PageTitle, Spinner } from "../../components/ui";
import { api, qs } from "../../lib/api";
import { formatDate, formatDateTime, useAction } from "../../lib/jobs";
import { PanelChevron, ProPanel } from "./ProPanel";
import {
  availabilityLabel, CARE_STATUSES, careStatusColor, careStatusLabel, docKindLabel, placementStatusLabel, requestStatusLabel, stepLabel,
} from "../../lib/care";

const fr = "fr";
type Act = (fn: () => Promise<unknown>, ok: string) => Promise<boolean>;

function useAct(load: () => void) {
  const action = useAction();
  const act: Act = (fn, ok) => action.run(fn, ok).then((r) => { if (r) load(); return r; });
  return { action, act };
}

const TABS = [
  ["candidats", "Candidats"],
  ["demandes", "Demandes"],
  ["placements", "Placements"],
  ["incidents", "Réclamations et incidents"],
  ["parametres", "Métiers et conditions"],
] as const;

export function AdminCare() {
  const [params, setParams] = useSearchParams();
  const tab = params.get("onglet") ?? "candidats";
  const [overview, setOverview] = useState<{ statuses: { status: string; n: number }[]; openRequests: number; activePlacements: number; openIncidents: number; seriousIncidents: number } | null>(null);
  useEffect(() => { api.get<NonNullable<typeof overview>>("/admin/care/overview").then(setOverview); }, [tab]);
  const count = (s: string) => overview?.statuses.find((x) => x.status === s)?.n ?? 0;
  return (
    <>
      <PageTitle sub="Recrutement, vérification, formation et placement de personnel à domicile. Un candidat n'apparaît dans l'appli qu'après la validation finale.">NOHIVO HOME SERVICES</PageTitle>
      {overview && (
        <div className="mb-5 grid gap-3 sm:grid-cols-4">
          <Stat label="À vérifier" value={count("verifying") + count("training") + count("awaiting_validation")} />
          <Stat label="Validés" value={count("validated")} />
          <Stat label="Demandes ouvertes" value={overview.openRequests} />
          <Stat label="Incidents ouverts" value={overview.openIncidents} alert={overview.seriousIncidents > 0} />
        </div>
      )}
      <div className="mb-4 flex flex-wrap gap-1 rounded-xl border border-slate-200 bg-white p-1 text-sm">
        {TABS.map(([k, label]) => (
          <button key={k} className={`rounded-lg px-3 py-1.5 ${tab === k ? "bg-brand-700 text-white" : ""}`} onClick={() => setParams({ onglet: k })}>{label}</button>
        ))}
      </div>
      {tab === "candidats" && <CandidatesTab />}
      {tab === "demandes" && <RequestsTab />}
      {tab === "placements" && <PlacementsTab />}
      {tab === "incidents" && <IncidentsTab />}
      {tab === "parametres" && <SettingsTab />}
    </>
  );
}

function Stat({ label, value, alert }: { label: string; value: number; alert?: boolean }) {
  return (
    <div className={`card p-4 ${alert ? "ring-2 ring-red-400" : ""}`}>
      <p className="text-xs text-slate-500">{label}</p>
      <p className="font-display text-2xl font-bold">{value}</p>
    </div>
  );
}

interface CandRow { id: string; status: string; name: string; phone: string | null; email: string | null; city: string; headline: string | null; trades: string; childCare: boolean; openIncidents: number; updatedAt: string }

function CandidatesTab() {
  const [status, setStatus] = useState("verifying");
  const [q, setQ] = useState("");
  const [rows, setRows] = useState<CandRow[] | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  const reload = () => setTick((n) => n + 1);
  useEffect(() => { setRows(null); setOpenId(null); }, [status, q]);
  useEffect(() => {
    const t = setTimeout(() => api.get<{ candidates: CandRow[] }>(`/admin/care/candidates${qs({ status: status === "all" ? null : status, q })}`).then((r) => setRows(r.candidates)), 250);
    return () => clearTimeout(t);
  }, [status, q, tick]);
  return (
    <>
      <div className="mb-3 flex flex-wrap gap-2">
        <select className="input w-auto" value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="all">Tous les statuts</option>
          {CARE_STATUSES.map((s) => <option key={s} value={s}>{careStatusLabel(s, fr)}</option>)}
        </select>
        <input className="input flex-1" placeholder="Nom, téléphone ou e-mail" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      {!rows ? <Spinner /> : rows.length === 0 ? <div className="card p-6 text-slate-500">Aucun dossier.</div> : (
        <ul className="space-y-2">
          {rows.map((c) => (
            <li key={c.id} className="card overflow-hidden p-0">
              <button type="button" className="flex w-full flex-wrap items-center justify-between gap-2 p-4 text-left hover:bg-brand-50" aria-expanded={openId === c.id}
                onClick={() => setOpenId(openId === c.id ? null : c.id)}>
                <span>
                  <b>{c.name}</b> · {c.city} · {c.trades}
                  {c.childCare && <span className="ml-2 badge bg-gold-100 text-gold-700">Garde d'enfants</span>}
                  <span className="block text-xs text-slate-500">{c.phone ?? c.email} · mis à jour le {formatDateTime(c.updatedAt, fr)}</span>
                </span>
                <span className="flex items-center gap-2">
                  {c.openIncidents > 0 && <span className="badge bg-red-100 text-red-800">{c.openIncidents} incident(s)</span>}
                  <span className={`badge ${careStatusColor(c.status)}`}>{careStatusLabel(c.status, fr)}</span>
                  <PanelChevron open={openId === c.id} />
                </span>
              </button>
              {openId === c.id && (
                <ProPanel kind="care" id={c.id} pending={["candidate", "verifying", "training", "awaiting_validation"].includes(c.status)}
                  detailTo={`/admin/care/candidats/${c.id}`} onChanged={reload}
                  onApprove={() => api.post(`/admin/care/candidates/${c.id}/validate`, {})}
                  onReject={(reason) => api.post(`/admin/care/candidates/${c.id}/reject`, { reason })} />
              )}
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

interface CandDetail {
  candidate: {
    id: string; status: string; statusReason: string | null; firstName: string; lastName: string; phone: string | null; email: string | null; city: string; district: string | null;
    headline: string | null; bio: string | null; experienceYears: number; skills: string[]; languages: string[]; availability: string[]; submittedAt: string | null;
    validatedAt: string | null; ratingAvg: number; ratingCount: number; trades: { slug: string; name: string; childCare: boolean }[];
  };
  requiredSteps: string[];
  documents: { id: string; kind: string; fileName: string; status: string; reviewNote: string | null; createdAt: string }[];
  references: { id: string; kind: string; name: string; phone: string; relation: string; childCare: boolean; status: string; notes: string | null; checkedBy: string | null }[];
  interviews: { id: string; scheduledAt: string; mode: string; place: string | null; status: string; outcome: string | null; notes: string | null; interviewer: string | null }[];
  checks: { step: string; result: string; note: string | null; checkedAt: string; checkedBy: string | null }[];
  trainings: { id: string; module: string; startsOn: string | null; endsOn: string | null; status: string; notes: string | null }[];
  placements: { id: string; status: string; startsOn: string | null; requestId: string; client: string; city: string }[];
  incidents: { id: string; kind: string; severity: string; status: string; source: string; description: string; createdAt: string }[];
}

export function AdminCareCandidate() {
  const { id } = useParams();
  const [d, setD] = useState<CandDetail | null>(null);
  const load = useCallback(() => { api.get<CandDetail>(`/admin/care/candidates/${id}`).then(setD); }, [id]);
  useEffect(load, [load]);
  const { action, act } = useAct(load);
  const [reason, setReason] = useState("");
  if (!d) return <Spinner />;
  const c = d.candidate;
  const check = (step: string) => d.checks.find((k) => k.step === step);
  const missing = d.requiredSteps.filter((s) => check(s)?.result !== "passed");
  const working = ["verifying", "training", "awaiting_validation"].includes(c.status);

  return (
    <>
      <Link to="/admin/care" className="text-sm text-brand-700 underline">← NOHIVO HOME SERVICES</Link>
      <div className="card mt-3 p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h1 className="font-display text-2xl font-bold">{c.firstName} {c.lastName}</h1>
          <span className={`badge ${careStatusColor(c.status)}`}>{careStatusLabel(c.status, fr)}</span>
        </div>
        <p className="text-sm text-slate-600">{c.phone} · {c.email} · {[c.district, c.city].filter(Boolean).join(", ")}</p>
        <p className="mt-2 text-sm"><b>Métiers :</b> {c.trades.map((t) => t.name + (t.childCare ? " (garde d'enfants : contrôles renforcés)" : "")).join(", ")}</p>
        <p className="text-sm"><b>Expérience :</b> {c.experienceYears} an(s) · <b>Disponibilité :</b> {c.availability.map((a) => availabilityLabel(a, fr)).join(", ")}</p>
        {c.headline && <p className="mt-2 text-sm">{c.headline}</p>}
        {c.bio && <p className="mt-1 whitespace-pre-line text-sm text-slate-700">{c.bio}</p>}
        {c.statusReason && <Alert kind="info">{c.statusReason}</Alert>}
      </div>

      {action.msg && <div className="mt-4"><Alert kind={action.msg.kind}>{action.msg.text}</Alert></div>}

      <Section title="Étapes de vérification">
        <table className="w-full text-sm">
          <tbody>
            {d.requiredSteps.map((s) => {
              const k = check(s);
              return (
                <tr key={s} className="border-t border-slate-100">
                  <td className="py-2">{stepLabel(s, fr)}</td>
                  <td className="py-2">{k ? (k.result === "passed" ? "✓ Réussie" : "✗ Échouée") : "À faire"}{k?.note && <span className="text-xs text-slate-500"> ({k.note})</span>}</td>
                  <td className="py-2 text-xs text-slate-500">{k && `${k.checkedBy ?? ""} ${formatDate(k.checkedAt, fr)}`}</td>
                  <td className="space-x-2 whitespace-nowrap py-2 text-right">
                    {c.status !== "candidate" && c.status !== "rejected" && (
                      <>
                        <button className="text-brand-700 underline" onClick={() => act(() => api.post(`/admin/care/candidates/${c.id}/checks`, { step: s, result: "passed" }), "Étape réussie.")}>Réussie</button>
                        <button className="text-red-700 underline" onClick={() => { const note = window.prompt("Motif de l'échec"); if (note) act(() => api.post(`/admin/care/candidates/${c.id}/checks`, { step: s, result: "failed", note }), "Étape échouée."); }}>Échouée</button>
                      </>
                    )}
                  </td>
                </tr>
              );
            })}
            <tr className="border-t border-slate-100"><td className="py-2 font-semibold">{stepLabel("final", fr)}</td><td className="py-2">{c.status === "validated" ? "✓ Validé" : missing.length ? `${missing.length} étape(s) manquante(s)` : "Prêt"}</td><td /><td /></tr>
          </tbody>
        </table>
      </Section>

      <Section title="Pièces justificatives (confidentielles)">
        <p className="mb-2 text-xs text-slate-500">Chaque ouverture d'une pièce est inscrite au journal d'audit.</p>
        <table className="w-full text-sm">
          <tbody>
            {d.documents.length === 0 && <tr><td className="text-slate-500">Aucun document.</td></tr>}
            {d.documents.map((doc) => (
              <tr key={doc.id} className="border-t border-slate-100">
                <td className="py-2">{docKindLabel(doc.kind, fr)}</td>
                <td className="py-2"><a className="text-brand-700 underline" href={`/api/v1/admin/care/documents/${doc.id}/file`} target="_blank" rel="noopener noreferrer">{doc.fileName}</a></td>
                <td className="py-2">{doc.status === "approved" ? "Validé" : doc.status === "rejected" ? `Refusé${doc.reviewNote ? ` (${doc.reviewNote})` : ""}` : "En attente"}</td>
                <td className="space-x-2 whitespace-nowrap py-2 text-right">
                  <button className="text-brand-700 underline" onClick={() => act(() => api.post(`/admin/care/documents/${doc.id}/review`, { status: "approved" }), "Document validé.")}>Valider</button>
                  <button className="text-red-700 underline" onClick={() => { const note = window.prompt("Motif du refus du document"); if (note) act(() => api.post(`/admin/care/documents/${doc.id}/review`, { status: "rejected", note }), "Document refusé."); }}>Refuser</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </Section>

      <Section title="Références">
        <ul className="space-y-2 text-sm">
          {d.references.length === 0 && <li className="text-slate-500">Aucune référence.</li>}
          {d.references.map((r) => (
            <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-2">
              <span>
                <b>{r.name}</b> · {r.relation} · <a className="text-brand-700 underline" href={`tel:${r.phone}`}>{r.phone}</a> · {r.kind === "professional" ? "professionnelle" : "personnelle"}{r.childCare && " · garde d'enfants"}
                <span className="block text-xs text-slate-500">{({ pending: "À contacter", confirmed: "Confirmée", unreachable: "Injoignable", negative: "Non concluante" } as Record<string, string>)[r.status]}{r.notes && ` · ${r.notes}`}{r.checkedBy && ` · ${r.checkedBy}`}</span>
              </span>
              <span className="space-x-2 whitespace-nowrap">
                {[["confirmed", "Confirmée"], ["unreachable", "Injoignable"], ["negative", "Non concluante"]].map(([s, label]) => (
                  <button key={s} className="text-brand-700 underline" onClick={() => { const notes = window.prompt("Notes de l'appel (facultatif)") ?? undefined; act(() => api.post(`/admin/care/references/${r.id}`, { status: s, notes: notes || undefined }), "Référence mise à jour."); }}>{label}</button>
                ))}
              </span>
            </li>
          ))}
        </ul>
      </Section>

      <Section title="Entretiens">
        <InterviewForm candidateId={c.id} act={act} disabled={!working && c.status !== "validated" && c.status !== "suspended"} />
        <ul className="mt-3 space-y-2 text-sm">
          {d.interviews.map((i) => (
            <li key={i.id} className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-2">
              <span>{formatDateTime(i.scheduledAt, fr)} · {({ in_person: "En personne", video: "Vidéo", phone: "Téléphone" } as Record<string, string>)[i.mode]}{i.place && ` · ${i.place}`} · {i.interviewer}
                <span className="block text-xs text-slate-500">{({ scheduled: "Prévu", done: "Fait", missed: "Manqué", cancelled: "Annulé" } as Record<string, string>)[i.status]}{i.outcome && ` · ${i.outcome === "passed" ? "concluant" : "non concluant"}`}{i.notes && ` · ${i.notes}`}</span>
              </span>
              {i.status === "scheduled" && (
                <span className="space-x-2 whitespace-nowrap">
                  <button className="text-brand-700 underline" onClick={() => { const notes = window.prompt("Compte rendu de l'entretien") ?? ""; act(() => api.patch(`/admin/care/interviews/${i.id}`, { status: "done", outcome: "passed", notes }), "Entretien concluant."); }}>Concluant</button>
                  <button className="text-red-700 underline" onClick={() => { const notes = window.prompt("Compte rendu de l'entretien") ?? ""; act(() => api.patch(`/admin/care/interviews/${i.id}`, { status: "done", outcome: "failed", notes }), "Entretien non concluant."); }}>Non concluant</button>
                  <button className="text-slate-600 underline" onClick={() => act(() => api.patch(`/admin/care/interviews/${i.id}`, { status: "missed" }), "Entretien manqué.")}>Manqué</button>
                </span>
              )}
            </li>
          ))}
        </ul>
      </Section>

      <Section title="Formations">
        <TrainingForm candidateId={c.id} act={act} disabled={c.status === "candidate" || c.status === "rejected"} />
        <ul className="mt-3 space-y-2 text-sm">
          {d.trainings.map((t) => (
            <li key={t.id} className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-2">
              <span>{t.module}{t.startsOn && ` · du ${formatDate(t.startsOn, fr)}`}{t.endsOn && ` au ${formatDate(t.endsOn, fr)}`} · {({ planned: "Prévue", in_progress: "En cours", passed: "Réussie", failed: "Non réussie" } as Record<string, string>)[t.status]}</span>
              <select className="input w-auto" value={t.status} onChange={(e) => act(() => api.patch(`/admin/care/trainings/${t.id}`, { status: e.target.value }), "Formation mise à jour.")}>
                <option value="planned">Prévue</option><option value="in_progress">En cours</option><option value="passed">Réussie</option><option value="failed">Non réussie</option>
              </select>
            </li>
          ))}
        </ul>
      </Section>

      {(d.placements.length > 0 || d.incidents.length > 0) && (
        <Section title="Placements et incidents">
          <ul className="space-y-1 text-sm">
            {d.placements.map((p) => <li key={p.id}><Link className="text-brand-700 underline" to={`/admin/care/demandes/${p.requestId}`}>{p.client}</Link> · {p.city} · {placementStatusLabel(p.status, fr)}</li>)}
            {d.incidents.map((i) => <li key={i.id} className={i.severity === "critical" ? "text-red-700" : ""}>{formatDate(i.createdAt, fr)} · {incidentKind(i.kind)} · {i.severity} · {i.status} · {i.description}</li>)}
          </ul>
        </Section>
      )}

      <Section title="Décision">
        <div className="flex flex-wrap items-center gap-2">
          {c.status === "verifying" && <button className="btn-outline" disabled={action.busy} onClick={() => act(() => api.post(`/admin/care/candidates/${c.id}/status`, { status: "training" }), "Candidat en formation.")}>Passer en formation</button>}
          {(c.status === "verifying" || c.status === "training" || c.status === "suspended") && (
            <button className="btn-outline" disabled={action.busy} onClick={() => act(() => api.post(`/admin/care/candidates/${c.id}/status`, { status: "awaiting_validation" }), "Dossier en attente de validation.")}>Mettre en attente de validation</button>
          )}
          {c.status === "awaiting_validation" && (
            <button className="btn-primary" disabled={action.busy || missing.length > 0} title={missing.length ? `Étapes manquantes : ${missing.map((s) => stepLabel(s, fr)).join(", ")}` : undefined}
              onClick={() => act(() => api.post(`/admin/care/candidates/${c.id}/validate`), "Professionnel validé : visible dans l'appli.")}>Valider définitivement</button>
          )}
        </div>
        {c.status === "awaiting_validation" && missing.length > 0 && <p className="mt-2 text-xs text-slate-500">Validation impossible : {missing.map((s) => stepLabel(s, fr)).join(", ")}.</p>}
        {c.status !== "rejected" && c.status !== "candidate" && (
          <div className="mt-4 flex flex-wrap items-center gap-2">
            <input className="input w-80" placeholder="Motif (obligatoire)" value={reason} onChange={(e) => setReason(e.target.value)} />
            {c.status !== "suspended" && <button className="btn-danger" disabled={action.busy || reason.trim().length < 3} onClick={() => act(() => api.post(`/admin/care/candidates/${c.id}/suspend`, { reason }), "Professionnel suspendu : retiré de l'appli.")}>Suspendre maintenant</button>}
            <button className="btn-outline" disabled={action.busy || reason.trim().length < 3} onClick={() => { if (window.confirm("Refuser définitivement cette candidature ?")) act(() => api.post(`/admin/care/candidates/${c.id}/reject`, { reason }), "Candidature refusée."); }}>Refuser la candidature</button>
          </div>
        )}
      </Section>
    </>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="card mt-4 p-5">
      <h2 className="mb-3 font-display text-lg font-bold">{title}</h2>
      {children}
    </section>
  );
}

function InterviewForm({ candidateId, act, disabled }: { candidateId: string; act: Act; disabled: boolean }) {
  const [f, setF] = useState({ when: "", mode: "in_person", place: "" });
  if (disabled) return null;
  return (
    <form className="flex flex-wrap gap-2" onSubmit={(e) => { e.preventDefault(); act(() => api.post(`/admin/care/candidates/${candidateId}/interviews`, { scheduledAt: new Date(f.when).toISOString(), mode: f.mode, place: f.place || undefined }), "Entretien programmé, candidat prévenu."); }}>
      <input type="datetime-local" className="input w-auto" value={f.when} onChange={(e) => setF({ ...f, when: e.target.value })} required />
      <select className="input w-auto" value={f.mode} onChange={(e) => setF({ ...f, mode: e.target.value })}><option value="in_person">En personne</option><option value="video">Vidéo</option><option value="phone">Téléphone</option></select>
      <input className="input flex-1" placeholder="Lieu" value={f.place} onChange={(e) => setF({ ...f, place: e.target.value })} />
      <button className="btn-outline">Programmer</button>
    </form>
  );
}

function TrainingForm({ candidateId, act, disabled }: { candidateId: string; act: Act; disabled: boolean }) {
  const [f, setF] = useState({ module: "", startsOn: "", endsOn: "" });
  if (disabled) return null;
  return (
    <form className="flex flex-wrap gap-2" onSubmit={(e) => { e.preventDefault(); act(() => api.post(`/admin/care/candidates/${candidateId}/trainings`, { module: f.module, startsOn: f.startsOn || null, endsOn: f.endsOn || null }), "Formation ajoutée."); }}>
      <input className="input flex-1" placeholder="Module (ex. Hygiène et sécurité à domicile)" value={f.module} onChange={(e) => setF({ ...f, module: e.target.value })} required minLength={2} />
      <input type="date" className="input w-auto" value={f.startsOn} onChange={(e) => setF({ ...f, startsOn: e.target.value })} />
      <input type="date" className="input w-auto" value={f.endsOn} onChange={(e) => setF({ ...f, endsOn: e.target.value })} />
      <button className="btn-outline">Ajouter</button>
    </form>
  );
}

const incidentKind = (k: string) => ({ complaint: "Réclamation", incident: "Incident", safety: "Sécurité", quality: "Qualité" } as Record<string, string>)[k] ?? k;

interface ReqRow { id: string; status: string; trade: string; childCare: boolean; schedule: string; startDate: string | null; city: string; district: string | null; client: string; phone: string | null; createdAt: string; placements: number }

function RequestsTab() {
  const [status, setStatus] = useState("");
  const [rows, setRows] = useState<ReqRow[] | null>(null);
  useEffect(() => { setRows(null); api.get<{ requests: ReqRow[] }>(`/admin/care/requests${qs({ status })}`).then((r) => setRows(r.requests)); }, [status]);
  return (
    <>
      <select className="input mb-3 w-auto" value={status} onChange={(e) => setStatus(e.target.value)}>
        <option value="">À traiter</option>
        {["new", "in_review", "proposed", "placed", "closed", "cancelled"].map((s) => <option key={s} value={s}>{requestStatusLabel(s, fr)}</option>)}
      </select>
      {!rows ? <Spinner /> : rows.length === 0 ? <div className="card p-6 text-slate-500">Aucune demande.</div> : (
        <ul className="space-y-2">
          {rows.map((r) => (
            <li key={r.id}>
              <Link to={`/admin/care/demandes/${r.id}`} className="card flex flex-wrap items-center justify-between gap-2 p-4 hover:bg-brand-50">
                <span><b>{r.trade}</b> · {r.client} · {[r.district, r.city].filter(Boolean).join(", ")} · {availabilityLabel(r.schedule, fr)}
                  <span className="block text-xs text-slate-500">Reçue le {formatDateTime(r.createdAt, fr)} · {r.placements} proposition(s)</span>
                </span>
                <span className="badge bg-brand-50 text-brand-800">{requestStatusLabel(r.status, fr)}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

interface ReqDetail {
  request: { id: string; status: string; trade: string; childCare: boolean; schedule: string; startDate: string | null; tasks: string; details: string | null; childrenCount: number | null;
    childrenAges: string | null; city: string; district: string | null; address: string | null; adminNote: string | null; preferredCandidateId: string | null; client: string; phone: string | null; email: string | null; createdAt: string };
  placements: { id: string; status: string; startsOn: string | null; endsOn: string | null; terms: string | null; candidateId: string; name: string; phone: string | null }[];
  matches: { id: string; name: string; city: string; district: string | null; experienceYears: number; availability: string[]; ratingAvg: number }[];
  incidents: { id: string; kind: string; severity: string; status: string; description: string; createdAt: string }[];
}

export function AdminCareRequest() {
  const { id } = useParams();
  const [d, setD] = useState<ReqDetail | null>(null);
  const load = useCallback(() => { api.get<ReqDetail>(`/admin/care/requests/${id}`).then(setD); }, [id]);
  useEffect(load, [load]);
  const { action, act } = useAct(load);
  const [note, setNote] = useState<string | null>(null);
  const [terms, setTerms] = useState("");
  if (!d) return <Spinner />;
  const r = d.request;
  const open = ["new", "in_review", "proposed"].includes(r.status);
  return (
    <>
      <Link to="/admin/care?onglet=demandes" className="text-sm text-brand-700 underline">← Demandes HOME SERVICES</Link>
      <div className="card mt-3 p-5 text-sm">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h1 className="font-display text-2xl font-bold">{r.trade}</h1>
          <span className="badge bg-brand-50 text-brand-800">{requestStatusLabel(r.status, fr)}</span>
        </div>
        <p className="mt-1"><b>{r.client}</b> · {r.phone} · {r.email}</p>
        <p>{[r.address, r.district, r.city].filter(Boolean).join(", ")} · {availabilityLabel(r.schedule, fr)}{r.startDate && ` · début ${formatDate(r.startDate, fr)}`}</p>
        {r.childCare && <p><b>Enfants :</b> {r.childrenCount} ({r.childrenAges ?? "âges non précisés"})</p>}
        <p className="mt-2 whitespace-pre-line">{r.tasks}</p>
        {r.details && <p className="mt-1 whitespace-pre-line text-slate-600">{r.details}</p>}
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <select className="input w-auto" value={r.status} onChange={(e) => act(() => api.patch(`/admin/care/requests/${r.id}`, { status: e.target.value, adminNote: note ?? r.adminNote }), "Demande mise à jour.")}>
            {["new", "in_review", "proposed", "placed", "closed", "cancelled"].map((s) => <option key={s} value={s}>{requestStatusLabel(s, fr)}</option>)}
          </select>
          <input className="input flex-1" placeholder="Note interne" value={note ?? r.adminNote ?? ""} onChange={(e) => setNote(e.target.value)} />
          <button className="btn-outline" onClick={() => act(() => api.patch(`/admin/care/requests/${r.id}`, { status: r.status, adminNote: note }), "Note enregistrée.")}>Enregistrer la note</button>
        </div>
      </div>
      {action.msg && <div className="mt-4"><Alert kind={action.msg.kind}>{action.msg.text}</Alert></div>}

      <Section title="Placements">
        {d.placements.length === 0 && <p className="text-sm text-slate-500">Aucune proposition.</p>}
        <ul className="space-y-2 text-sm">
          {d.placements.map((p) => (
            <li key={p.id} className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-2">
              <span><Link className="text-brand-700 underline" to={`/admin/care/candidats/${p.candidateId}`}>{p.name}</Link> · {p.phone} · {placementStatusLabel(p.status, fr)}{p.terms && ` · ${p.terms}`}</span>
              <select className="input w-auto" value={p.status} onChange={(e) => act(() => api.patch(`/admin/care/placements/${p.id}`, { status: e.target.value }), "Placement mis à jour.")}>
                {["proposed", "trial", "active", "ended", "interrupted", "declined"].map((s) => <option key={s} value={s}>{placementStatusLabel(s, fr)}</option>)}
              </select>
            </li>
          ))}
        </ul>
      </Section>

      {open && (
        <Section title="Professionnels validés pour ce métier">
          <input className="input mb-3" placeholder="Conditions proposées au client (essai, horaires, tarif...)" value={terms} onChange={(e) => setTerms(e.target.value)} />
          <ul className="space-y-2 text-sm">
            {d.matches.length === 0 && <li className="text-slate-500">Aucun professionnel validé pour ce métier.</li>}
            {d.matches.map((m) => (
              <li key={m.id} className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-2">
                <span><Link className="text-brand-700 underline" to={`/admin/care/candidats/${m.id}`}>{m.name}</Link>{m.id === r.preferredCandidateId && <span className="ml-2 badge bg-gold-100 text-gold-700">Choisi par le client</span>} · {[m.district, m.city].filter(Boolean).join(", ")} · {m.experienceYears} an(s) · {m.availability.map((a) => availabilityLabel(a, fr)).join(", ")}</span>
                <button className="btn-outline" disabled={action.busy || d.placements.some((p) => p.candidateId === m.id && p.status !== "declined")}
                  onClick={() => act(() => api.post(`/admin/care/requests/${r.id}/placements`, { candidateId: m.id, startsOn: r.startDate, terms: terms || null }), "Proposition envoyée au client.")}>Proposer</button>
              </li>
            ))}
          </ul>
        </Section>
      )}
      {d.incidents.length > 0 && (
        <Section title="Incidents liés">
          <ul className="space-y-1 text-sm">{d.incidents.map((i) => <li key={i.id}>{formatDate(i.createdAt, fr)} · {incidentKind(i.kind)} · {i.severity} · {i.status} · {i.description}</li>)}</ul>
        </Section>
      )}
    </>
  );
}

interface PlacementRow { id: string; status: string; startsOn: string | null; requestId: string; trade: string; client: string; professional: string; candidateId: string; candidateStatus: string; city: string }

function PlacementsTab() {
  const [rows, setRows] = useState<PlacementRow[] | null>(null);
  useEffect(() => { api.get<{ placements: PlacementRow[] }>("/admin/care/placements").then((r) => setRows(r.placements)); }, []);
  if (!rows) return <Spinner />;
  if (rows.length === 0) return <div className="card p-6 text-slate-500">Aucun placement en cours.</div>;
  return (
    <ul className="space-y-2">
      {rows.map((p) => (
        <li key={p.id} className={`card p-4 text-sm ${p.candidateStatus === "suspended" ? "ring-2 ring-red-400" : ""}`}>
          <Link className="font-semibold text-brand-700 underline" to={`/admin/care/demandes/${p.requestId}`}>{p.trade} chez {p.client}</Link> · {p.city}
          <span className="block text-xs text-slate-500">
            {p.professional} · {placementStatusLabel(p.status, fr)}{p.startsOn && ` · depuis le ${formatDate(p.startsOn, fr)}`}
            {p.candidateStatus === "suspended" && " · PROFESSIONNEL SUSPENDU"}
          </span>
        </li>
      ))}
    </ul>
  );
}

interface IncidentRow {
  id: string; kind: string; severity: string; status: string; source: string; description: string; resolution: string | null; createdAt: string;
  candidateId: string | null; requestId: string | null; reportedBy: string | null; professional: string | null; candidateStatus: string | null;
}

function IncidentsTab() {
  const [status, setStatus] = useState("");
  const [rows, setRows] = useState<IncidentRow[] | null>(null);
  const load = useCallback(() => { api.get<{ incidents: IncidentRow[] }>(`/admin/care/incidents${qs({ status })}`).then((r) => setRows(r.incidents)); }, [status]);
  useEffect(load, [load]);
  const { action, act } = useAct(load);
  return (
    <>
      <select className="input mb-3 w-auto" value={status} onChange={(e) => setStatus(e.target.value)}>
        <option value="">Ouverts</option><option value="resolved">Résolus</option><option value="dismissed">Classés</option>
      </select>
      {action.msg && <div className="mb-3"><Alert kind={action.msg.kind}>{action.msg.text}</Alert></div>}
      {!rows ? <Spinner /> : rows.length === 0 ? <div className="card p-6 text-slate-500">Aucun incident.</div> : (
        <ul className="space-y-2">
          {rows.map((i) => (
            <li key={i.id} className={`card p-4 text-sm ${i.severity === "critical" ? "ring-2 ring-red-400" : ""}`}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <b>{incidentKind(i.kind)} · gravité {({ low: "faible", medium: "moyenne", high: "haute", critical: "critique" } as Record<string, string>)[i.severity]}</b>
                <span className="text-xs text-slate-500">{formatDateTime(i.createdAt, fr)} · {i.reportedBy} ({i.source})</span>
              </div>
              <p className="mt-1 whitespace-pre-line">{i.description}</p>
              <p className="mt-1 text-xs">
                {i.candidateId && <Link className="text-brand-700 underline" to={`/admin/care/candidats/${i.candidateId}`}>{i.professional}</Link>}
                {i.candidateStatus && ` · ${careStatusLabel(i.candidateStatus, fr)}`}
                {i.requestId && <> · <Link className="text-brand-700 underline" to={`/admin/care/demandes/${i.requestId}`}>demande</Link></>}
              </p>
              {i.resolution && <p className="mt-1 text-slate-600">Décision : {i.resolution}</p>}
              {(i.status === "open" || i.status === "investigating") && (
                <div className="mt-2 space-x-3">
                  {i.status === "open" && <button className="text-brand-700 underline" onClick={() => act(() => api.patch(`/admin/care/incidents/${i.id}`, { status: "investigating" }), "Enquête ouverte.")}>Ouvrir l'enquête</button>}
                  <button className="text-brand-700 underline" onClick={() => { const resolution = window.prompt("Décision et mesures prises"); if (resolution) act(() => api.patch(`/admin/care/incidents/${i.id}`, { status: "resolved", resolution }), "Incident résolu."); }}>Résoudre</button>
                  <button className="text-slate-600 underline" onClick={() => { const resolution = window.prompt("Motif du classement"); if (resolution) act(() => api.patch(`/admin/care/incidents/${i.id}`, { status: "dismissed", resolution }), "Incident classé."); }}>Classer</button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

interface TradeRow { slug: string; nameFr: string; nameEn: string; descriptionFr: string | null; descriptionEn: string | null; childCare: boolean; sortOrder: number; active: boolean }

function SettingsTab() {
  const [trades, setTrades] = useState<TradeRow[] | null>(null);
  const [country, setCountry] = useState("CM");
  const [terms, setTerms] = useState({ pricingFr: "", pricingEn: "", contractFr: "", contractEn: "" });
  const load = useCallback(() => {
    api.get<{ trades: TradeRow[] }>("/admin/care/trades").then((r) => setTrades(r.trades));
    api.get<{ terms: typeof terms | null }>(`/care/terms?country=${country}`).then((r) => setTerms({
      pricingFr: r.terms?.pricingFr ?? "", pricingEn: r.terms?.pricingEn ?? "", contractFr: r.terms?.contractFr ?? "", contractEn: r.terms?.contractEn ?? "",
    }));
  }, [country]);
  useEffect(load, [load]);
  const { action, act } = useAct(load);
  const [nt, setNt] = useState({ slug: "", nameFr: "", nameEn: "", childCare: false });
  if (!trades) return <Spinner />;
  const save = (t: TradeRow) => act(() => api.put("/admin/care/trades", t), "Métier enregistré.");
  return (
    <>
      {action.msg && <div className="mb-3"><Alert kind={action.msg.kind}>{action.msg.text}</Alert></div>}
      <Section title="Métiers HOME SERVICES">
        <p className="mb-2 text-xs text-slate-500">Un métier « garde d'enfants » impose les 3 contrôles renforcés. Le cocher renvoie en validation les professionnels déjà validés qui ne les ont pas.</p>
        <ul className="space-y-2 text-sm">
          {trades.map((t) => (
            <li key={t.slug} className="flex flex-wrap items-center gap-3 border-t border-slate-100 pt-2">
              <b className="min-w-48">{t.nameFr}</b>
              <label className="inline-flex items-center gap-1"><input type="checkbox" checked={t.childCare} onChange={(e) => { if (!e.target.checked || window.confirm("Activer les contrôles renforcés pour ce métier ?")) save({ ...t, childCare: e.target.checked }); }} />Garde d'enfants</label>
              <label className="inline-flex items-center gap-1"><input type="checkbox" checked={t.active} onChange={(e) => save({ ...t, active: e.target.checked })} />Proposé</label>
            </li>
          ))}
        </ul>
        <form className="mt-4 flex flex-wrap gap-2" onSubmit={(e) => { e.preventDefault(); act(() => api.put("/admin/care/trades", { ...nt, sortOrder: 100, active: true }), "Métier ajouté.").then((ok) => { if (ok) setNt({ slug: "", nameFr: "", nameEn: "", childCare: false }); }); }}>
          <input className="input w-40" placeholder="identifiant (ex. jardinier)" value={nt.slug} onChange={(e) => setNt({ ...nt, slug: e.target.value.toLowerCase() })} pattern="[a-z0-9-]{2,60}" required />
          <input className="input flex-1" placeholder="Nom en français" value={nt.nameFr} onChange={(e) => setNt({ ...nt, nameFr: e.target.value })} required />
          <input className="input flex-1" placeholder="Nom en anglais" value={nt.nameEn} onChange={(e) => setNt({ ...nt, nameEn: e.target.value })} required />
          <label className="inline-flex items-center gap-1 text-sm"><input type="checkbox" checked={nt.childCare} onChange={(e) => setNt({ ...nt, childCare: e.target.checked })} />Garde d'enfants</label>
          <button className="btn-outline">Ajouter le métier</button>
        </form>
      </Section>
      <Section title="Conditions tarifaires et conditions de service">
        <Alert kind="info">Les conditions de service et la responsabilité de NOHIVO sont un brouillon à faire relire par un juriste. Tant que le texte commence par « BROUILLON », il n'est pas affiché aux clients.</Alert>
        <div className="mt-3 space-y-3">
          <input className="input w-24" value={country} onChange={(e) => setCountry(e.target.value.toUpperCase().slice(0, 2))} aria-label="Pays" />
          {([["pricingFr", "Tarifs (français)"], ["pricingEn", "Tarifs (anglais)"], ["contractFr", "Conditions de service (français)"], ["contractEn", "Conditions de service (anglais)"]] as const).map(([k, label]) => (
            <label key={k} className="block"><span className="label">{label}</span>
              <textarea className={`input ${k.startsWith("contract") ? "min-h-48" : "min-h-20"}`} value={terms[k]} onChange={(e) => setTerms({ ...terms, [k]: e.target.value })} />
            </label>
          ))}
          <button className="btn-primary" disabled={action.busy} onClick={() => act(() => api.put(`/admin/care/terms/${country}`, {
            pricingFr: terms.pricingFr || null, pricingEn: terms.pricingEn || null, contractFr: terms.contractFr || null, contractEn: terms.contractEn || null,
          }), "Conditions enregistrées.")}>Enregistrer les conditions</button>
        </div>
      </Section>
    </>
  );
}
