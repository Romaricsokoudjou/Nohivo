import { useCallback, useEffect, useState } from "react";
import { Alert, BlueCheck, PageTitle, Spinner } from "../../components/ui";
import { api, ApiRequestError, qs } from "../../lib/api";
import { useAuth } from "../../lib/auth";
import { useI18n } from "../../lib/i18n";

interface Row { id: string; memberId: string; activated: boolean; firstName: string; lastName: string; email: string | null; phone: string | null; whatsapp: string | null; status: string; countryCode: string; createdAt: string; emailVerified: boolean; roles: string[] | null; adminRole: string | null; lastNameChangeAt: string | null; nameChangeResetAt: string | null; blueBadge: boolean }
const statusLabel: Record<string, string> = { active: "Actif", suspended: "Suspendu", disabled: "Désactivé" };
const roleLabel: Record<string, string> = { client: "Client", pro: "Pro", company_member: "Entreprise" };

export function AdminUsers() {
  const { user } = useAuth();
  const { errorText } = useI18n();
  const [filters, setFilters] = useState({ q: "", role: "", status: "" });
  const [rows, setRows] = useState<Row[] | null>(null);
  const [total, setTotal] = useState(0);
  const [msg, setMsg] = useState<{ kind: "error" | "success"; text: string } | null>(null);
  const [roles, setRoles] = useState<{ key: string; name: string }[]>([]);
  const canManage = user?.permissions.includes("users.manage");
  const canAdmins = user?.permissions.includes("admins.manage");

  const load = useCallback(() => {
    setRows(null);
    api.get<{ users: Row[]; total: number }>(`/admin/users${qs(filters)}`).then((r) => { setRows(r.users); setTotal(r.total); });
  }, [filters]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => { if (canAdmins) api.get<{ roles: { key: string; name: string }[] }>("/admin/roles").then((r) => setRoles(r.roles)); }, [canAdmins]);

  const changeStatus = async (u: Row, status: string) => {
    const reason = window.prompt(`Motif du changement de statut pour ${u.firstName} ${u.lastName} :`);
    if (!reason) return;
    setMsg(null);
    try { await api.post(`/admin/users/${u.id}/status`, { status, reason }); setMsg({ kind: "success", text: "Statut mis à jour." }); load(); }
    catch (e) { setMsg({ kind: "error", text: errorText((e as ApiRequestError).code) }); }
  };
  /** Lets the account change its name again at once: earlier changes no longer count. */
  const resetName = async (u: Row) => {
    if (!window.confirm(`Réinitialiser les changements de nom de ${u.firstName} ${u.lastName} ? Le compte pourra changer de nom tout de suite.`)) return;
    setMsg(null);
    try { await api.post(`/admin/users/${u.id}/name-reset`); setMsg({ kind: "success", text: "Changements de nom réinitialisés." }); load(); }
    catch (e) { setMsg({ kind: "error", text: errorText((e as ApiRequestError).code) }); }
  };
  /** Blue badge: the administration grants it to any account, verified or not. */
  const toggleBlueBadge = async (u: Row) => {
    const on = !u.blueBadge;
    if (!window.confirm(`${on ? "Donner" : "Retirer"} le badge bleu ${on ? "à" : "de"} ${u.firstName} ${u.lastName} ?`)) return;
    setMsg(null);
    try { await api.post(`/admin/users/${u.id}/blue-badge`, { on }); setMsg({ kind: "success", text: on ? "Badge bleu donné." : "Badge bleu retiré." }); load(); }
    catch (e) { setMsg({ kind: "error", text: errorText((e as ApiRequestError).code) }); }
  };
  const changeAdminRole = async (u: Row, role: string) => {
    setMsg(null);
    try { await api.post(`/admin/users/${u.id}/admin-role`, { role: role || null }); setMsg({ kind: "success", text: "Rôle mis à jour." }); load(); }
    catch (e) { setMsg({ kind: "error", text: errorText((e as ApiRequestError).code) }); }
  };

  return (
    <>
      <PageTitle sub={`${total} compte(s)`}>Utilisateurs</PageTitle>
      <div className="mb-4 grid gap-2 md:grid-cols-[1fr_160px_160px]">
        <input className="input" placeholder="Nom, identifiant, e-mail ou téléphone" value={filters.q} onChange={(e) => setFilters({ ...filters, q: e.target.value })} />
        <select className="input" value={filters.role} onChange={(e) => setFilters({ ...filters, role: e.target.value })}>
          <option value="">Tous les rôles</option>{Object.entries(roleLabel).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
        <select className="input" value={filters.status} onChange={(e) => setFilters({ ...filters, status: e.target.value })}>
          <option value="">Tous les statuts</option>{Object.entries(statusLabel).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
      </div>
      {msg && <div className="mb-4"><Alert kind={msg.kind}>{msg.text}</Alert></div>}
      {!rows ? <Spinner /> : (
        <div className="card overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-ivory text-left text-xs uppercase tracking-wide text-slate-500"><tr><th className="px-3 py-2">Identifiant</th><th className="px-3 py-2">Nom</th><th className="px-3 py-2">Contact</th><th className="px-3 py-2">Rôles</th><th className="px-3 py-2">Pays</th><th className="px-3 py-2">Statut</th>{canAdmins && <th className="px-3 py-2">Admin</th>}{canManage && <th />}</tr></thead>
            <tbody>
              {rows.map((u) => (
                <tr key={u.id} className="border-t border-slate-100">
                  <td className="px-3 py-2 font-mono text-xs">{u.memberId}<br /><span className={u.activated ? "text-emerald-700" : "text-amber-700"}>{u.activated ? "Actif" : "En attente d'activation"}</span></td>
                  <td className="px-3 py-2 font-medium">
                    <span className="inline-flex items-center gap-1">{u.firstName} {u.lastName}{u.blueBadge && <BlueCheck className="h-4 w-4" />}</span>
                    {u.lastNameChangeAt && (!u.nameChangeResetAt || u.lastNameChangeAt > u.nameChangeResetAt) && (
                      <span className="block text-xs font-normal text-slate-500">Nom changé le {new Date(u.lastNameChangeAt).toLocaleDateString("fr-FR")}</span>
                    )}
                  </td>
                  <td className="px-3 py-2 text-xs">{u.email}{u.emailVerified ? " (vérifié)" : ""}<br />{u.phone}{u.whatsapp && u.whatsapp !== u.phone ? <><br />WhatsApp {u.whatsapp}</> : null}</td>
                  <td className="px-3 py-2">{(u.roles ?? []).map((r) => roleLabel[r]).join(", ")}</td>
                  <td className="px-3 py-2">{u.countryCode}</td>
                  <td className="px-3 py-2">{statusLabel[u.status]}</td>
                  {canAdmins && (
                    <td className="px-3 py-2">
                      <select className="input py-1 text-xs" value={u.adminRole ?? ""} disabled={u.id === user?.id} onChange={(e) => changeAdminRole(u, e.target.value)}>
                        <option value="">Aucun</option>{roles.map((r) => <option key={r.key} value={r.key}>{r.name}</option>)}
                      </select>
                    </td>
                  )}
                  {canManage && (
                    <td className="space-x-2 whitespace-nowrap px-3 py-2 text-right">
                      {u.id !== user?.id && u.status !== "active" && <button className="text-brand-700 underline" onClick={() => changeStatus(u, "active")}>Réactiver</button>}
                      {u.id !== user?.id && u.status === "active" && <button className="text-amber-700 underline" onClick={() => changeStatus(u, "suspended")}>Suspendre</button>}
                      {u.id !== user?.id && u.status !== "disabled" && <button className="text-red-700 underline" onClick={() => changeStatus(u, "disabled")}>Désactiver</button>}
                      <button className="text-[#1d9bf0] underline" onClick={() => toggleBlueBadge(u)}>{u.blueBadge ? "Retirer le badge bleu" : "Donner le badge bleu"}</button>
                      <button className="text-brand-700 underline" title="Le compte pourra changer de nom tout de suite" onClick={() => resetName(u)}>Réinitialiser le nom</button>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
