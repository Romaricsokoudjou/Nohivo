import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router";
import { ChevronRight, X } from "lucide-react";
import { Alert, BlueCheck, PageTitle, Spinner } from "../../components/ui";
import { Avatar } from "../../components/ProCard";
import { api, ApiRequestError, fileUrl, qs } from "../../lib/api";
import { useAuth } from "../../lib/auth";
import { useI18n } from "../../lib/i18n";

interface Row { id: string; memberId: string; activated: boolean; firstName: string; lastName: string; email: string | null; phone: string | null; whatsapp: string | null; status: string; countryCode: string; createdAt: string; emailVerified: boolean; roles: string[] | null; adminRole: string | null; lastNameChangeAt: string | null; nameChangeResetAt: string | null; blueBadge: boolean; deletedAt: string | null }
interface Detail extends Row { city: string | null; lastLoginAt: string | null; avatarKey: string | null; proSlug: string | null; proName: string | null; proPublished: boolean | null; proVerification: string | null }
type Msg = { kind: "error" | "success"; text: string } | null;

const statusLabel: Record<string, string> = { active: "Actif", suspended: "Suspendu", disabled: "Désactivé" };
const roleLabel: Record<string, string> = { client: "Client", pro: "Pro", company_member: "Entreprise" };
const date = (d: string | null) => (d ? new Date(d).toLocaleDateString("fr-FR") : "-");
const stateText = (u: Row) => (u.deletedAt ? "Supprimé" : statusLabel[u.status]);

export function AdminUsers() {
  const [filters, setFilters] = useState({ q: "", role: "", status: "" });
  const [rows, setRows] = useState<Row[] | null>(null);
  const [total, setTotal] = useState(0);
  const [open, setOpen] = useState<string | null>(null);

  const load = useCallback(() => {
    api.get<{ users: Row[]; total: number }>(`/admin/users${qs(filters)}`).then((r) => { setRows(r.users); setTotal(r.total); });
  }, [filters]);
  useEffect(() => { setRows(null); load(); }, [load]);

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
      {!rows ? <Spinner /> : (
        <>
          {/* Phone: one tappable line per account. */}
          <ul className="card divide-y divide-slate-100 md:hidden">
            {rows.map((u) => (
              <li key={u.id}>
                <button type="button" className="flex w-full items-center gap-3 px-4 py-3 text-left active:bg-ivory" onClick={() => setOpen(u.id)}>
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-1 font-medium text-ink">
                      <span className="truncate">{u.firstName} {u.lastName}</span>
                      {u.blueBadge && <BlueCheck className="h-4 w-4" />}
                    </span>
                    <span className="block truncate text-xs text-slate-500">{u.memberId} · {u.email ?? u.phone ?? "-"}</span>
                  </span>
                  <span className={`text-xs ${u.deletedAt || u.status !== "active" ? "text-red-700" : "text-slate-500"}`}>{stateText(u)}</span>
                  <ChevronRight className="h-4 w-4 shrink-0 text-slate-400" aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>
          {/* Computer: the table; a click on a line opens the same card. */}
          <div className="card hidden overflow-x-auto md:block">
            <table className="w-full text-sm">
              <thead className="bg-ivory text-left text-xs uppercase tracking-wide text-slate-500"><tr><th className="px-3 py-2">Identifiant</th><th className="px-3 py-2">Nom</th><th className="px-3 py-2">Contact</th><th className="px-3 py-2">Rôles</th><th className="px-3 py-2">Pays</th><th className="px-3 py-2">Statut</th><th /></tr></thead>
              <tbody>
                {rows.map((u) => (
                  <tr key={u.id} className="cursor-pointer border-t border-slate-100 hover:bg-ivory" onClick={() => setOpen(u.id)}>
                    <td className="px-3 py-2 font-mono text-xs">{u.memberId}<br /><span className={u.activated ? "text-emerald-700" : "text-amber-700"}>{u.activated ? "Actif" : "En attente d'activation"}</span></td>
                    <td className="px-3 py-2 font-medium"><span className="inline-flex items-center gap-1">{u.firstName} {u.lastName}{u.blueBadge && <BlueCheck className="h-4 w-4" />}</span>{u.adminRole && <span className="block text-xs font-normal text-slate-500">Administrateur</span>}</td>
                    <td className="px-3 py-2 text-xs">{u.email}{u.emailVerified ? " (vérifié)" : ""}<br />{u.phone}{u.whatsapp && u.whatsapp !== u.phone ? <><br />WhatsApp {u.whatsapp}</> : null}</td>
                    <td className="px-3 py-2">{(u.roles ?? []).map((r) => roleLabel[r]).join(", ")}</td>
                    <td className="px-3 py-2">{u.countryCode}</td>
                    <td className="px-3 py-2">{stateText(u)}</td>
                    <td className="px-3 py-2 text-right"><button type="button" className="text-brand-700 underline">Ouvrir</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
      {open && <UserCard id={open} onClose={() => setOpen(null)} onChanged={load} />}
    </>
  );
}

/** Card of one account: blue badge, administrative role, status, name reset and deletion. */
function UserCard({ id, onClose, onChanged }: { id: string; onClose: () => void; onChanged: () => void }) {
  const { user: me } = useAuth();
  const { errorText } = useI18n();
  const [u, setU] = useState<Detail | null>(null);
  const [msg, setMsg] = useState<Msg>(null);
  const [busy, setBusy] = useState(false);
  const [roles, setRoles] = useState<{ key: string; name: string }[]>([]);
  const [deleting, setDeleting] = useState(false);
  const [confirm, setConfirm] = useState("");
  const [reason, setReason] = useState("");
  const canManage = me?.permissions.includes("users.manage");
  const canAdmins = me?.permissions.includes("admins.manage");
  const self = id === me?.id;

  const load = useCallback(() => api.get<{ user: Detail }>(`/admin/users/${id}`).then((r) => setU(r.user)), [id]);
  useEffect(() => { load().catch((e) => setMsg({ kind: "error", text: errorText((e as ApiRequestError).code) })); }, [load, errorText]);
  useEffect(() => { if (canAdmins) api.get<{ roles: { key: string; name: string }[] }>("/admin/roles").then((r) => setRoles(r.roles)); }, [canAdmins]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const run = async (fn: () => Promise<unknown>, done: string, close = false) => {
    setBusy(true);
    setMsg(null);
    try {
      await fn();
      onChanged();
      if (close) return onClose();
      await load();
      setMsg({ kind: "success", text: done });
    } catch (e) {
      setMsg({ kind: "error", text: errorText((e as ApiRequestError).code) });
    } finally {
      setBusy(false);
    }
  };
  const changeStatus = (status: string) => {
    if (!u) return;
    const reasonText = window.prompt(`Motif pour ${u.firstName} ${u.lastName} :`);
    if (!reasonText) return;
    run(() => api.post(`/admin/users/${id}/status`, { status, reason: reasonText }), "Statut mis à jour.");
  };

  const name = u ? `${u.firstName} ${u.lastName}` : "";
  return (
    <div className="fixed inset-0 z-[60] flex items-end justify-center bg-brand-950/60 md:items-center" role="dialog" aria-modal="true" aria-label={name || "Compte"} onClick={onClose}>
      <div className="max-h-[90vh] w-full overflow-y-auto rounded-t-2xl bg-white p-5 pb-8 shadow-xl md:max-w-lg md:rounded-2xl" onClick={(e) => e.stopPropagation()}>
        <div className="mb-4 flex items-start gap-3">
          {u && <Avatar name={name} src={fileUrl(u.avatarKey)} size="h-14 w-14 text-lg" />}
          <div className="min-w-0 flex-1">
            <p className="flex items-center gap-1 font-display text-lg font-bold text-ink">{name}{u?.blueBadge && <BlueCheck />}</p>
            {u && <p className="text-xs text-slate-500">{u.memberId} · {stateText(u)}</p>}
          </div>
          <button type="button" className="rounded-full p-1 text-slate-500 hover:bg-ivory" onClick={onClose} aria-label="Fermer"><X className="h-5 w-5" aria-hidden="true" /></button>
        </div>
        {msg && <div className="mb-3"><Alert kind={msg.kind}>{msg.text}</Alert></div>}
        {!u ? (msg ? null : <Spinner />) : (
          <div className="space-y-4 text-sm">
            <dl className="grid grid-cols-[110px_1fr] gap-x-3 gap-y-1">
              <dt className="text-slate-500">E-mail</dt><dd className="break-all">{u.email ?? "-"}{u.email && u.emailVerified ? " (vérifié)" : ""}</dd>
              <dt className="text-slate-500">Téléphone</dt><dd>{u.phone ?? "-"}</dd>
              <dt className="text-slate-500">WhatsApp</dt><dd>{u.whatsapp ?? "-"}</dd>
              <dt className="text-slate-500">Rôles</dt><dd>{(u.roles ?? []).map((r) => roleLabel[r]).join(", ") || "-"}</dd>
              <dt className="text-slate-500">Ville</dt><dd>{u.city ?? "-"}, {u.countryCode}</dd>
              <dt className="text-slate-500">Inscrit le</dt><dd>{date(u.createdAt)}</dd>
              <dt className="text-slate-500">Connexion</dt><dd>{date(u.lastLoginAt)}</dd>
              {u.proSlug && <><dt className="text-slate-500">Profil pro</dt><dd>{u.proPublished ? <Link className="text-brand-700 underline" to={`/p/${u.proSlug}`}>{u.proName}</Link> : `${u.proName} (non publié)`}</dd></>}
            </dl>

            {u.deletedAt ? (
              <Alert kind="info">Compte supprimé le {date(u.deletedAt)}.</Alert>
            ) : (
              <>
                {canManage && (
                  <section className="space-y-2 border-t border-slate-100 pt-4">
                    <button type="button" disabled={busy} className={`flex w-full items-center justify-center gap-2 rounded-xl px-4 py-3 font-semibold ${u.blueBadge ? "border border-[#1d9bf0] text-[#1d9bf0]" : "bg-[#1d9bf0] text-white"}`}
                      onClick={() => run(() => api.post(`/admin/users/${id}/blue-badge`, { on: !u.blueBadge }), u.blueBadge ? "Badge bleu retiré." : "Badge bleu donné.")}>
                      <BlueCheck className={`h-5 w-5 ${u.blueBadge ? "" : "fill-white text-[#1d9bf0]"}`} />
                      {u.blueBadge ? "Retirer le badge bleu" : "Donner le badge bleu"}
                    </button>
                  </section>
                )}

                {canAdmins && (
                  <section className="border-t border-slate-100 pt-4">
                    <label className="block">
                      <span className="mb-1 block font-semibold text-ink">Rôle administratif</span>
                      <select className="input" value={u.adminRole ?? ""} disabled={self || busy}
                        onChange={(e) => run(() => api.post(`/admin/users/${id}/admin-role`, { role: e.target.value || null }), "Rôle mis à jour.")}>
                        <option value="">Aucun</option>{roles.map((r) => <option key={r.key} value={r.key}>{r.name}</option>)}
                      </select>
                    </label>
                  </section>
                )}

                {canManage && !self && (
                  <section className="space-y-2 border-t border-slate-100 pt-4">
                    <p className="font-semibold text-ink">Compte</p>
                    <div className="flex flex-wrap gap-2">
                      {u.status !== "active" && <button type="button" disabled={busy} className="btn-outline text-sm" onClick={() => changeStatus("active")}>Réactiver</button>}
                      {u.status === "active" && <button type="button" disabled={busy} className="btn-outline text-sm" onClick={() => changeStatus("suspended")}>Suspendre</button>}
                      {u.status !== "disabled" && <button type="button" disabled={busy} className="btn-outline text-sm" onClick={() => changeStatus("disabled")}>Désactiver</button>}
                      <button type="button" disabled={busy} className="btn-outline text-sm"
                        onClick={() => window.confirm(`Réinitialiser les changements de nom de ${name} ?`) && run(() => api.post(`/admin/users/${id}/name-reset`), "Changements de nom réinitialisés.")}>
                        Réinitialiser le nom
                      </button>
                    </div>
                  </section>
                )}

                {canManage && !self && (!u.adminRole || canAdmins) && (
                  <section className="border-t border-slate-100 pt-4">
                    {!deleting ? (
                      <button type="button" className="w-full rounded-xl border border-red-300 px-4 py-3 font-semibold text-red-700" onClick={() => setDeleting(true)}>Supprimer le compte</button>
                    ) : (
                      <form className="space-y-2 rounded-xl border border-red-300 bg-red-50 p-3"
                        onSubmit={(e) => { e.preventDefault(); run(() => api.post(`/admin/users/${id}/delete`, { confirm, reason }), "Compte supprimé.", true); }}>
                        <p className="font-semibold text-red-800">Supprimer définitivement {name} ?</p>
                        <p className="text-xs text-red-800">Nom, e-mail, téléphone et photo sont effacés. Impossible à annuler.</p>
                        <input className="input" placeholder={`Tapez ${u.memberId}`} value={confirm} onChange={(e) => setConfirm(e.target.value)} autoCapitalize="characters" />
                        <input className="input" placeholder="Motif" value={reason} onChange={(e) => setReason(e.target.value)} />
                        <div className="flex gap-2">
                          <button type="button" className="btn-outline flex-1 text-sm" onClick={() => setDeleting(false)}>Annuler</button>
                          <button type="submit" disabled={busy || confirm.trim().toUpperCase() !== u.memberId.toUpperCase() || reason.trim().length < 3}
                            className="flex-1 rounded-xl bg-red-700 px-3 py-2 text-sm font-semibold text-white disabled:opacity-40">Supprimer</button>
                        </div>
                      </form>
                    )}
                  </section>
                )}
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
