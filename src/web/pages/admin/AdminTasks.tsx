import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router";
import { Alert, Field, PageTitle, Spinner } from "../../components/ui";
import { api, ApiRequestError, qs } from "../../lib/api";
import { useAuth } from "../../lib/auth";
import { useI18n } from "../../lib/i18n";

export interface Task {
  id: string; title: string; description: string | null; category: string; priority: string; status: string; link: string | null;
  dueAt: string | null; completedAt: string | null; createdAt: string; updatedAt: string;
  assigneeId: string; assigneeName: string; createdById: string; createdByName: string; notes: number;
}
interface Assignee { id: string; name: string; email: string | null; role: string; roleName: string; permissions: string[] }

export const categoryLabel: Record<string, string> = {
  verification: "Vérification des pros", dispute: "Réclamation", report: "Signalement", finance: "Finance",
  catalog: "Catalogue", users: "Comptes utilisateurs", support: "Support", other: "Autre",
};
const priorityLabel: Record<string, string> = { low: "Basse", normal: "Normale", high: "Haute", urgent: "Urgente" };
const priorityStyle: Record<string, string> = {
  low: "bg-slate-100 text-slate-600", normal: "bg-brand-50 text-brand-700", high: "bg-amber-50 text-amber-800", urgent: "bg-red-50 text-red-700",
};
const statusLabel: Record<string, string> = { todo: "À faire", in_progress: "En cours", done: "Terminée", cancelled: "Annulée" };

const isLate = (t: Task) => !!t.dueAt && ["todo", "in_progress"].includes(t.status) && new Date(t.dueAt) < new Date();
const fmtDate = (d: string) => new Date(d).toLocaleString("fr-FR", { dateStyle: "medium", timeStyle: "short" });

/** Form used to hand a task over to another administrative account. */
export function TaskForm({ initial, onDone, onCancel }: { initial?: { category?: string; link?: string }; onDone: (id: string) => void; onCancel?: () => void }) {
  const { user } = useAuth();
  const { errorText } = useI18n();
  const [assignees, setAssignees] = useState<Assignee[] | null>(null);
  const [needs, setNeeds] = useState<Record<string, string | null>>({});
  const [form, setForm] = useState({ title: "", description: "", category: initial?.category ?? "other", priority: "normal", assigneeId: "", dueAt: "", link: initial?.link ?? "" });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api.get<{ assignees: Assignee[]; categoryPermission: Record<string, string | null> }>("/admin/tasks/assignees")
      .then((r) => { setAssignees(r.assignees); setNeeds(r.categoryPermission); })
      .catch((e) => setError(errorText((e as ApiRequestError).code)));
  }, [errorText]);

  const needed = needs[form.category];
  const eligible = (assignees ?? []).filter((a) => !needed || a.permissions.includes(needed));

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError("");
    setBusy(true);
    try {
      const r = await api.post<{ id: string }>("/admin/tasks", {
        title: form.title, description: form.description || null, category: form.category, priority: form.priority,
        assigneeId: form.assigneeId, dueAt: form.dueAt ? new Date(form.dueAt).toISOString() : null, link: form.link || null,
      });
      onDone(r.id);
    } catch (err) {
      setError(errorText((err as ApiRequestError).code));
    } finally {
      setBusy(false);
    }
  };

  if (!assignees && !error) return <Spinner />;
  return (
    <form onSubmit={submit} className="mt-3 grid gap-3 md:grid-cols-2">
      {error && <div className="md:col-span-2"><Alert>{error}</Alert></div>}
      <div className="md:col-span-2">
        <Field label="Intitulé"><input className="input" required minLength={3} maxLength={160} value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} placeholder="Ex. Vérifier les dossiers des électriciens de Douala" /></Field>
      </div>
      <div className="md:col-span-2">
        <Field label="Consignes (facultatif)"><textarea className="input min-h-24" maxLength={4000} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} /></Field>
      </div>
      <Field label="Domaine">
        <select className="input" value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value, assigneeId: "" })}>
          {Object.entries(categoryLabel).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
      </Field>
      <Field label="Confier à" hint={needed ? "Seuls les comptes dont le rôle permet de traiter ce domaine sont proposés." : undefined}>
        <select className="input" required value={form.assigneeId} onChange={(e) => setForm({ ...form, assigneeId: e.target.value })}>
          <option value="">Choisir un compte</option>
          {eligible.map((a) => <option key={a.id} value={a.id}>{a.name}{a.id === user?.id ? " (moi)" : ""} - {a.roleName}</option>)}
        </select>
      </Field>
      <Field label="Priorité">
        <select className="input" value={form.priority} onChange={(e) => setForm({ ...form, priority: e.target.value })}>
          {Object.entries(priorityLabel).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
      </Field>
      <Field label="Échéance (facultatif)"><input className="input" type="datetime-local" value={form.dueAt} onChange={(e) => setForm({ ...form, dueAt: e.target.value })} /></Field>
      <p className="text-xs text-slate-500 md:col-span-2">
        Le compte doit déjà avoir un rôle d'administration.
        {user?.permissions.includes("admins.manage") ? <> Pour en ajouter un, attribuez-lui un rôle dans <Link to="/admin/utilisateurs" className="underline">Utilisateurs</Link>.</> : " Demandez à un super administrateur de lui en attribuer un."}
      </p>
      <div className="flex gap-2 md:col-span-2">
        <button className="btn-primary" disabled={busy}>{busy ? "Envoi..." : "Confier la tâche"}</button>
        {onCancel && <button type="button" className="btn-outline" onClick={onCancel}>Annuler</button>}
      </div>
    </form>
  );
}

export function AdminTasks() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const canAssign = !!user?.permissions.includes("tasks.assign");
  const view = params.get("vue") === "equipe" && canAssign ? "all" : params.get("vue") === "confiees" ? "created" : "mine";
  const [status, setStatus] = useState("open");
  const [tasks, setTasks] = useState<Task[] | null>(null);
  const [creating, setCreating] = useState(false);

  const load = useCallback(() => {
    setTasks(null);
    api.get<{ tasks: Task[] }>(`/admin/tasks${qs({ scope: view, status })}`).then((r) => setTasks(r.tasks));
  }, [view, status]);
  useEffect(() => { load(); }, [load]);

  const tabs: [string, string][] = [["", "Mes tâches"], ["confiees", "Confiées par moi"]];
  if (canAssign) tabs.push(["equipe", "Toute l'équipe"]);
  const current = view === "all" ? "equipe" : view === "created" ? "confiees" : "";

  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <PageTitle sub="Confiez une tâche à un autre compte administrateur et suivez son avancement.">Tâches</PageTitle>
        {canAssign && !creating && <button className="btn-primary mb-6" onClick={() => setCreating(true)}>Nouvelle tâche</button>}
      </div>
      {creating && (
        <div className="card mb-6 p-5">
          <h2 className="font-display font-bold text-lg text-ink">Confier une tâche</h2>
          <TaskForm onDone={(id) => navigate(`/admin/taches/${id}`)} onCancel={() => setCreating(false)} />
        </div>
      )}
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <div className="inline-flex rounded-lg border border-slate-200 bg-white p-1 text-sm">
          {tabs.map(([k, label]) => (
            <button key={k} aria-pressed={current === k} onClick={() => setParams(k ? { vue: k } : {})}
              className={`rounded-md px-3 py-1.5 font-medium ${current === k ? "bg-brand-800 text-gold-100" : "text-slate-600 hover:bg-brand-50"}`}>{label}</button>
          ))}
        </div>
        <select className="input w-auto" value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Statut">
          <option value="open">En cours</option><option value="done">Terminées ou annulées</option><option value="all">Toutes</option>
        </select>
      </div>
      {!tasks ? <Spinner /> : tasks.length === 0 ? (
        <div className="card p-6 text-sm text-slate-500">Aucune tâche{status === "open" ? " en cours" : ""}.</div>
      ) : (
        <div className="card divide-y divide-slate-100">
          {tasks.map((t) => (
            <Link key={t.id} to={`/admin/taches/${t.id}`} className="flex flex-wrap items-center gap-3 px-4 py-3 hover:bg-ivory">
              <span className={`badge ${priorityStyle[t.priority]}`}>{priorityLabel[t.priority]}</span>
              <div className="min-w-0 flex-1">
                <p className="truncate font-medium text-ink">{t.title}</p>
                <p className="text-xs text-slate-500">
                  {categoryLabel[t.category] ?? t.category} · {view === "mine" ? `de ${t.createdByName}` : `pour ${t.assigneeName}`}
                  {t.notes > 0 && ` · ${t.notes} commentaire(s)`}
                </p>
              </div>
              {t.dueAt && <span className={`text-xs ${isLate(t) ? "font-semibold text-red-700" : "text-slate-500"}`}>{isLate(t) ? "En retard : " : "Échéance : "}{fmtDate(t.dueAt)}</span>}
              <span className="badge bg-slate-100 text-slate-700">{statusLabel[t.status]}</span>
            </Link>
          ))}
        </div>
      )}
    </>
  );
}

interface Note { id: string; body: string; createdAt: string; authorId: string; authorName: string }

export function AdminTaskDetail() {
  const { id } = useParams();
  const { user } = useAuth();
  const { errorText } = useI18n();
  const [data, setData] = useState<{ task: Task; notes: Note[]; canManage: boolean } | null>(null);
  const [error, setError] = useState("");
  const [msg, setMsg] = useState<{ kind: "error" | "success"; text: string } | null>(null);
  const [note, setNote] = useState("");
  const [assignees, setAssignees] = useState<Assignee[]>([]);
  const [needs, setNeeds] = useState<Record<string, string | null>>({});
  const canAssign = !!user?.permissions.includes("tasks.assign");

  const load = useCallback(() => {
    api.get<{ task: Task; notes: Note[]; canManage: boolean }>(`/admin/tasks/${id}`).then(setData).catch((e) => setError(errorText((e as ApiRequestError).code)));
  }, [id, errorText]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    if (canAssign) api.get<{ assignees: Assignee[]; categoryPermission: Record<string, string | null> }>("/admin/tasks/assignees").then((r) => { setAssignees(r.assignees); setNeeds(r.categoryPermission); });
  }, [canAssign]);

  const run = async (fn: () => Promise<unknown>, ok: string) => {
    setMsg(null);
    try { await fn(); setMsg({ kind: "success", text: ok }); load(); }
    catch (e) { setMsg({ kind: "error", text: errorText((e as ApiRequestError).code) }); }
  };

  if (error) return <Alert>{error}</Alert>;
  if (!data) return <Spinner />;
  const t = data.task;
  const isAssignee = t.assigneeId === user?.id;
  const open = ["todo", "in_progress"].includes(t.status);
  const needed = needs[t.category];

  return (
    <>
      <Link to="/admin/taches" className="text-sm text-brand-700 underline">Retour aux tâches</Link>
      <div className="mt-3"><PageTitle sub={`${categoryLabel[t.category] ?? t.category} · confiée par ${t.createdByName} à ${t.assigneeName}`}>{t.title}</PageTitle></div>
      {msg && <div className="mb-4"><Alert kind={msg.kind}>{msg.text}</Alert></div>}
      <div className="grid gap-6 lg:grid-cols-[1fr_280px]">
        <div className="space-y-6">
          <section className="card p-5">
            <div className="flex flex-wrap gap-2">
              <span className={`badge ${priorityStyle[t.priority]}`}>Priorité {priorityLabel[t.priority].toLowerCase()}</span>
              <span className="badge bg-slate-100 text-slate-700">{statusLabel[t.status]}</span>
              {isLate(t) && <span className="badge bg-red-50 text-red-700">En retard</span>}
            </div>
            {t.description ? <p className="mt-4 whitespace-pre-line text-sm text-slate-700">{t.description}</p> : <p className="mt-4 text-sm text-slate-500">Aucune consigne particulière.</p>}
            {t.link && <Link to={t.link} className="btn-outline mt-4 inline-flex">Ouvrir l'élément concerné</Link>}
          </section>
          <section className="card p-5">
            <h2 className="font-display font-bold text-lg text-ink">Échanges</h2>
            {data.notes.length === 0 && <p className="mt-2 text-sm text-slate-500">Aucun commentaire pour le moment.</p>}
            <ul className="mt-3 space-y-3">
              {data.notes.map((n) => (
                <li key={n.id} className={`rounded-xl px-4 py-3 text-sm ${n.authorId === user?.id ? "bg-brand-50" : "bg-ivory"}`}>
                  <p className="text-xs text-slate-500">{n.authorName} · {fmtDate(n.createdAt)}</p>
                  <p className="mt-1 whitespace-pre-line">{n.body}</p>
                </li>
              ))}
            </ul>
            <form className="mt-4 flex gap-2" onSubmit={(e) => { e.preventDefault(); if (note.trim()) run(() => api.post(`/admin/tasks/${t.id}/notes`, { body: note }).then(() => setNote("")), "Commentaire ajouté."); }}>
              <input className="input flex-1" maxLength={2000} placeholder="Ajouter un commentaire" value={note} onChange={(e) => setNote(e.target.value)} />
              <button className="btn-primary" disabled={!note.trim()}>Envoyer</button>
            </form>
          </section>
        </div>
        <aside className="card h-fit space-y-4 p-5 text-sm">
          <div><p className="text-xs uppercase tracking-wide text-slate-500">Créée le</p><p>{fmtDate(t.createdAt)}</p></div>
          {t.dueAt && <div><p className="text-xs uppercase tracking-wide text-slate-500">Échéance</p><p className={isLate(t) ? "font-semibold text-red-700" : ""}>{fmtDate(t.dueAt)}</p></div>}
          {t.completedAt && <div><p className="text-xs uppercase tracking-wide text-slate-500">Clôturée le</p><p>{fmtDate(t.completedAt)}</p></div>}
          <div className="flex flex-col gap-2">
            {open && (isAssignee || data.canManage) && t.status === "todo" && <button className="btn-outline" onClick={() => run(() => api.post(`/admin/tasks/${t.id}/status`, { status: "in_progress" }), "Tâche démarrée.")}>Démarrer</button>}
            {open && (isAssignee || data.canManage) && <button className="btn-primary" onClick={() => run(() => api.post(`/admin/tasks/${t.id}/status`, { status: "done" }), "Tâche terminée.")}>Marquer comme terminée</button>}
            {!open && (isAssignee || data.canManage) && <button className="btn-outline" onClick={() => run(() => api.post(`/admin/tasks/${t.id}/status`, { status: "todo" }), "Tâche rouverte.")}>Rouvrir</button>}
            {open && data.canManage && <button className="btn-danger" onClick={() => run(() => api.post(`/admin/tasks/${t.id}/status`, { status: "cancelled" }), "Tâche annulée.")}>Annuler la tâche</button>}
          </div>
          {open && data.canManage && canAssign && (
            <Field label="Réaffecter à">
              <select className="input" value={t.assigneeId} onChange={(e) => run(() => api.post(`/admin/tasks/${t.id}/reassign`, { assigneeId: e.target.value }), "Tâche réaffectée.")}>
                {assignees.filter((a) => !needed || a.permissions.includes(needed) || a.id === t.assigneeId).map((a) => <option key={a.id} value={a.id}>{a.name} - {a.roleName}</option>)}
              </select>
            </Field>
          )}
        </aside>
      </div>
    </>
  );
}
