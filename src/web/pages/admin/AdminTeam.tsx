import { useCallback, useEffect, useState } from "react";
import { Alert, PageTitle, Spinner } from "../../components/ui";
import { api } from "../../lib/api";
import { formatDateTime, useAction } from "../../lib/jobs";
import { flag, useCountries } from "../../lib/ref";

interface Member { id: string; memberId: string; name: string; email: string | null; role: string; roleName: string; country: string | null; status: string; twoFactor: boolean; lastActionAt: string | null }
interface Role { key: string; name: string; description: string | null; custom: boolean; permissions: string[]; members: number }
interface Perm { key: string; description: string }
interface Data { members: Member[]; roles: Role[]; permissions: Perm[] }

/** Groups of permissions, in the words of the page. */
const GROUPS: [string, string[]][] = [
  ["Pros et chauffeurs", ["pros.verify", "ride.manage", "lingo.manage", "care.manage"]],
  ["Argent", ["finance.read", "cash.manage", "refunds.manage", "rates.manage", "finance.manage"]],
  ["Clients et litiges", ["users.read", "users.manage", "bookings.read", "disputes.manage", "moderation.manage"]],
  ["STORE et PLACE", ["store.read", "store.products", "store.sellers", "store.orders", "store.finance", "store.logistics", "store.support", "place.read", "place.manage", "place.finance", "place.support"]],
  ["Contenu et publicités", ["catalog.manage", "geo.manage", "ads.manage"]],
  ["Contrôle", ["stats.read", "audit.read", "security.read", "tasks.assign"]],
];

/** ADMIN › Équipe et rôles (Romaric, 2026-12-20: déléguer des tâches). */
export function AdminTeam() {
  const countries = useCountries();
  const [data, setData] = useState<Data | null>(null);
  const load = useCallback(() => { api.get<Data>("/admin/team").then(setData); }, []);
  useEffect(load, [load]);
  const action = useAction();
  const [add, setAdd] = useState({ member: "", role: "", country: "" });
  const [edit, setEdit] = useState<{ key: string | null; name: string; permissions: string[] } | null>(null);
  if (!data) return <Spinner />;
  const assignable = data.roles;
  const desc = (k: string) => data.permissions.find((p) => p.key === k)?.description ?? k;
  return (
    <>
      <PageTitle>Équipe et rôles</PageTitle>
      {action.msg && <div className="mb-3"><Alert kind={action.msg.kind}>{action.msg.text}</Alert></div>}
      <form className="card mb-4 flex flex-wrap gap-2 p-4" onSubmit={(e) => {
        e.preventDefault();
        action.run(() => api.post("/admin/team", { member: add.member, role: add.role, country: add.country || null }), "Ajouté à l'équipe.")
          .then((ok) => { if (ok) { setAdd({ member: "", role: "", country: "" }); load(); } });
      }}>
        <input className="input min-w-[14rem] flex-1" required placeholder="Identifiant, e-mail ou téléphone de la personne" value={add.member} onChange={(e) => setAdd({ ...add, member: e.target.value })} />
        <select className="input w-auto" required value={add.role} onChange={(e) => setAdd({ ...add, role: e.target.value })}>
          <option value="">Rôle</option>
          {assignable.map((r) => <option key={r.key} value={r.key}>{r.name}</option>)}
        </select>
        <select className="input w-auto" value={add.country} onChange={(e) => setAdd({ ...add, country: e.target.value })}>
          <option value="">Tous les pays</option>
          {countries.map((c) => <option key={c.code} value={c.code}>{flag(c.code)} {c.name}</option>)}
        </select>
        <button className="btn-primary" disabled={action.busy}>Ajouter à l'équipe</button>
      </form>

      <div className="card mb-8 overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-ivory text-left text-xs uppercase tracking-wide text-slate-500">
            <tr><th className="px-3 py-2">Personne</th><th className="px-3 py-2">Rôle</th><th className="px-3 py-2">Pays</th><th className="px-3 py-2">Double vérification</th><th className="px-3 py-2">Dernière action</th><th className="px-3 py-2" /></tr>
          </thead>
          <tbody>
            {data.members.map((m) => (
              <tr key={m.id} className="border-t border-slate-100 align-top">
                <td className="px-3 py-2">{m.name}<span className="block font-mono text-xs text-slate-500">{m.memberId}</span></td>
                <td className="px-3 py-2">{m.roleName}</td>
                <td className="px-3 py-2">{m.country ? `${flag(m.country)} ${countries.find((c) => c.code === m.country)?.name ?? m.country}` : "Tous"}</td>
                <td className={`px-3 py-2 ${m.twoFactor ? "font-semibold text-brand-700" : "text-amber-700"}`}>{m.twoFactor ? "Activée" : "En attente"}</td>
                <td className="whitespace-nowrap px-3 py-2 text-slate-500">{m.lastActionAt ? formatDateTime(m.lastActionAt, "fr") : "–"}</td>
                <td className="px-3 py-2 text-right">
                  {m.role !== "super_admin" && (
                    <button className="text-xs font-semibold text-red-700 underline" disabled={action.busy}
                      onClick={() => { if (window.confirm(`Retirer ${m.name} de l'équipe ?`)) action.run(() => api.del(`/admin/team/${m.id}`), "Retiré de l'équipe.").then((ok) => ok && load()); }}>
                      Retirer
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="mb-3 flex items-center justify-between">
        <h2 className="font-display text-lg font-bold text-ink">Rôles</h2>
        <button className="btn-outline" onClick={() => setEdit({ key: null, name: "", permissions: [] })}>Créer un rôle sur mesure</button>
      </div>
      {edit && (
        <form className="card mb-4 space-y-3 p-4 text-sm" onSubmit={(e) => {
          e.preventDefault();
          const body = { name: edit.name, permissions: edit.permissions };
          action.run(() => (edit.key ? api.put(`/admin/team/roles/${edit.key}`, body) : api.post("/admin/team/roles", body)), "Rôle enregistré.")
            .then((ok) => { if (ok) { setEdit(null); load(); } });
        }}>
          <input className="input" required minLength={3} maxLength={80} placeholder="Nom du rôle" value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} />
          {GROUPS.map(([title, keys]) => {
            const list = keys.filter((k) => data.permissions.some((p) => p.key === k));
            if (!list.length) return null;
            return (
              <fieldset key={title}>
                <legend className="mb-1 text-xs font-semibold uppercase tracking-wide text-slate-500">{title}</legend>
                <div className="grid gap-1 sm:grid-cols-2 lg:grid-cols-3">
                  {list.map((k) => (
                    <label key={k} className="flex items-center gap-2">
                      <input type="checkbox" checked={edit.permissions.includes(k)}
                        onChange={(e) => setEdit({ ...edit, permissions: e.target.checked ? [...edit.permissions, k] : edit.permissions.filter((x) => x !== k) })} />
                      {desc(k)}
                    </label>
                  ))}
                </div>
              </fieldset>
            );
          })}
          <div className="flex gap-2">
            <button className="btn-primary" disabled={action.busy || !edit.permissions.length}>Enregistrer</button>
            <button type="button" className="btn-outline" onClick={() => setEdit(null)}>Annuler</button>
          </div>
        </form>
      )}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {data.roles.map((r) => (
          <div key={r.key} className={`card p-4 text-sm ${r.custom ? "border-dashed" : ""}`}>
            <p className="font-semibold text-ink">{r.name}</p>
            <p className="mb-2 text-xs text-slate-500">{r.members} personne(s){r.custom ? " · sur mesure" : ""}</p>
            <ul className="list-disc space-y-0.5 pl-4 text-slate-700">
              {r.permissions.filter((p) => data.permissions.some((x) => x.key === p)).map((p) => <li key={p}>{desc(p)}</li>)}
              {r.key === "super_admin" && <li>Équipe, rôles et sécurité</li>}
            </ul>
            {r.custom && (
              <div className="mt-2 flex gap-3 text-xs font-semibold">
                <button className="text-brand-700 underline" onClick={() => setEdit({ key: r.key, name: r.name, permissions: r.permissions })}>Modifier</button>
                {r.members === 0 && (
                  <button className="text-red-700 underline" onClick={() => { if (window.confirm(`Supprimer le rôle ${r.name} ?`)) action.run(() => api.del(`/admin/team/roles/${r.key}`), "Rôle supprimé.").then((ok) => ok && load()); }}>Supprimer</button>
                )}
              </div>
            )}
          </div>
        ))}
      </div>
    </>
  );
}
