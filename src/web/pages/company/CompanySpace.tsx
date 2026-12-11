import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Link } from "react-router";
import { Building2, MapPin, Trash2, UserPlus } from "lucide-react";
import { Alert, Field, PageTitle, Spinner } from "../../components/ui";
import { api, formatMoney } from "../../lib/api";
import { useAuth } from "../../lib/auth";
import { useI18n } from "../../lib/i18n";
import { nameHint, useNameRules } from "../../lib/names";
import { useCities } from "../../lib/ref";
import { formatDateTime, L, statusColor, statusLabel, useAction } from "../../lib/jobs";

type Role = "owner" | "manager" | "technician";
interface CompanyData {
  company: null | { id: string; name: string; slug: string; description: string | null; registrationNumber: string | null; phone: string | null; email: string | null; website: string | null; countryCode: string };
  role?: Role; me?: string;
  branches?: { id: string; name: string; cityId: string; city: string; address: string; phone: string | null; isWorkshop: boolean }[];
  members?: { id: string; name: string; email: string | null; phone: string | null; role: Role; branchId: string | null; activeJobs: number }[];
}
interface Activity {
  role: Role;
  bookings: { id: string; requestId: string; status: string; scheduledAt: string; priceMinor: number | null; currency: string; title: string; city: string; clientName: string; assignedMemberId: string | null; assignedName: string | null }[];
  stats: { currency: string; bookings30d: number; confirmed: number; upcoming: number; revenueMinor: number; revenue30dMinor: number; commissionDueMinor: number; openRequests: number }[];
  perMember: { id: string; name: string; confirmed: number; active: number }[];
}

export function CompanySpacePage() {
  const { lang } = useI18n();
  const l = L(lang);
  const { user, refresh } = useAuth();
  const [data, setData] = useState<CompanyData | null>(null);
  const [activity, setActivity] = useState<Activity | null>(null);

  const load = useCallback(() => {
    api.get<CompanyData>("/me/company").then((d) => {
      setData(d);
      if (d.company) api.get<Activity>("/me/company/activity").then(setActivity);
    });
  }, []);
  useEffect(load, [load]);

  if (!data) return <Spinner />;
  if (!data.company) {
    if (!user?.roles.includes("pro")) {
      return (
        <div className="mx-auto max-w-2xl px-4 py-16">
          <Alert kind="info">{l("Créez d'abord votre profil professionnel, puis revenez ici pour créer la page de votre entreprise.", "Create your professional profile first, then come back here to create your company page.")} <Link className="underline" to="/pro">{l("Espace pro", "Professional space")}</Link></Alert>
        </div>
      );
    }
    return <CompanyForm data={data} onSaved={() => { load(); refresh(); }} />;
  }

  const manager = data.role !== "technician";
  return (
    <div className="mx-auto max-w-6xl space-y-6 px-4 py-10">
      <PageTitle sub={manager ? l("Agences, équipe, interventions et statistiques de votre entreprise.", "Branches, team, jobs and statistics of your company.") : l("Les interventions qui vous sont affectées.", "Jobs assigned to you.")}>
        <span className="inline-flex items-center gap-2"><Building2 className="h-7 w-7 text-gold-600" aria-hidden="true" />{data.company.name}</span>
      </PageTitle>
      {manager && activity && <Stats activity={activity} />}
      {activity && <Jobs activity={activity} members={data.members ?? []} manager={manager} onChange={load} />}
      {manager && <Team data={data} onChange={load} />}
      {manager && <Branches data={data} onChange={load} />}
      {data.role === "owner" && <CompanyForm data={data} onSaved={load} />}
    </div>
  );
}

function CompanyForm({ data, onSaved }: { data: CompanyData; onSaved: () => void }) {
  const { lang } = useI18n();
  const l = L(lang);
  const c = data.company;
  const { msg, busy, run } = useAction();
  const [form, setForm] = useState({ name: c?.name ?? "", description: c?.description ?? "", registrationNumber: c?.registrationNumber ?? "", phone: c?.phone ?? "", email: c?.email ?? "", website: c?.website ?? "" });
  const set = (k: keyof typeof form) => (e: { target: { value: string } }) => setForm({ ...form, [k]: e.target.value });
  const { rules: nameRules, reload: reloadNameRules } = useNameRules();
  const submit = (e: FormEvent) => { e.preventDefault(); run(() => api.put("/me/company", form), l("Enregistré.", "Saved.")).then((ok) => { reloadNameRules(); if (ok) onSaved(); }); };
  const body = (
    <form onSubmit={submit} className="card space-y-4 p-6">
      <h2 className="font-display font-bold text-xl text-ink">{c ? l("Informations de l'entreprise", "Company details") : l("Créer la page de votre entreprise", "Create your company page")}</h2>
      {!c && <p className="text-sm text-slate-600">{l("Votre profil professionnel devient la page publique de l'entreprise. Vous pourrez ensuite ajouter des agences et des membres d'équipe.", "Your professional profile becomes the company's public page. You can then add branches and team members.")}</p>}
      {msg && <Alert kind={msg.kind}>{msg.text}</Alert>}
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={l("Nom de l'entreprise", "Company name")} hint={c ? nameHint(nameRules?.company, lang) : undefined}><input className="input" required minLength={2} maxLength={160} value={form.name} onChange={set("name")} /></Field>
        <Field label={l("Numéro d'immatriculation (RCCM, SIRET...)", "Registration number")}><input className="input" maxLength={80} value={form.registrationNumber} onChange={set("registrationNumber")} /></Field>
        <Field label={l("Téléphone (format international)", "Phone (international format)")}><input className="input" placeholder="+237..." value={form.phone} onChange={set("phone")} /></Field>
        <Field label="E-mail"><input className="input" type="email" value={form.email} onChange={set("email")} /></Field>
        <Field label={l("Site web", "Website")}><input className="input" type="url" placeholder="https://" value={form.website} onChange={set("website")} /></Field>
      </div>
      <Field label={l("Présentation", "Description")}><textarea className="input min-h-24" maxLength={4000} value={form.description} onChange={set("description")} /></Field>
      <button className="btn-primary" disabled={busy}>{c ? l("Enregistrer", "Save") : l("Créer l'entreprise", "Create the company")}</button>
    </form>
  );
  return c ? body : <div className="mx-auto max-w-3xl px-4 py-10">{body}</div>;
}

function Stats({ activity }: { activity: Activity }) {
  const { lang } = useI18n();
  const l = L(lang);
  const s = activity.stats[0];
  if (!s) return <p className="card p-6 text-sm text-slate-600">{l("Pas encore d'activité : les statistiques apparaîtront avec les premières interventions.", "No activity yet: statistics will appear with the first jobs.")}</p>;
  const tiles: [string, string][] = [
    [l("Demandes en attente", "Pending requests"), String(s.openRequests)],
    [l("Interventions à venir", "Upcoming jobs"), String(s.upcoming)],
    [l("Réservations sur 30 jours", "Bookings, last 30 days"), String(s.bookings30d)],
    [l("Interventions confirmées", "Confirmed jobs"), String(s.confirmed)],
    [l("Chiffre d'affaires sur 30 jours", "Revenue, last 30 days"), formatMoney(s.revenue30dMinor, s.currency, lang)],
    [l("Chiffre d'affaires total", "Total revenue"), formatMoney(s.revenueMinor, s.currency, lang)],
    [l("Commissions à régler", "Commissions due"), formatMoney(s.commissionDueMinor, s.currency, lang)],
  ];
  return (
    <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
      {tiles.map(([k, v]) => (
        <div key={k} className="card p-4"><p className="text-xs text-slate-500">{k}</p><p className="mt-1 font-display font-bold text-2xl text-brand-800">{v}</p></div>
      ))}
    </div>
  );
}

function Jobs({ activity, members, manager, onChange }: { activity: Activity; members: NonNullable<CompanyData["members"]>; manager: boolean; onChange: () => void }) {
  const { lang } = useI18n();
  const l = L(lang);
  const { msg, busy, run } = useAction();
  return (
    <section className="card space-y-3 p-6">
      <h2 className="font-display font-bold text-xl text-ink">{l("Interventions", "Jobs")}</h2>
      {msg && <Alert kind={msg.kind}>{msg.text}</Alert>}
      {activity.bookings.length === 0 ? <p className="text-sm text-slate-600">{l("Aucune intervention en cours.", "No ongoing jobs.")}</p> : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-left text-slate-500"><tr><th className="py-2 pr-3">{l("Intervention", "Job")}</th><th className="py-2 pr-3">{l("Rendez-vous", "Appointment")}</th><th className="py-2 pr-3">{l("Statut", "Status")}</th><th className="py-2">{l("Affectée à", "Assigned to")}</th></tr></thead>
            <tbody className="divide-y divide-slate-100">
              {activity.bookings.map((b) => (
                <tr key={b.id}>
                  <td className="py-2 pr-3"><Link to={`/demandes/${b.requestId}`} className="font-medium text-brand-700 underline">{b.title}</Link><span className="block text-xs text-slate-500">{b.clientName} · {b.city}</span></td>
                  <td className="py-2 pr-3">{formatDateTime(b.scheduledAt, lang)}</td>
                  <td className="py-2 pr-3"><span className={`badge ${statusColor(b.status)}`}>{statusLabel(b.status, lang)}</span></td>
                  <td className="py-2">
                    {manager && ["accepted", "in_progress"].includes(b.status) ? (
                      <select className="input py-1.5" disabled={busy} value={b.assignedMemberId ?? ""} aria-label={l("Affecter", "Assign")}
                        onChange={(e) => run(() => api.post(`/me/company/bookings/${b.id}/assign`, { memberId: e.target.value || null }), l("Affectation enregistrée.", "Assignment saved.")).then((ok) => ok && onChange())}>
                        <option value="">{l("Non affectée", "Unassigned")}</option>
                        {members.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
                      </select>
                    ) : (b.assignedName ?? "-")}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

const roleText = (r: Role, lang: string) => ({ owner: L(lang)("Responsable", "Owner"), manager: L(lang)("Gestionnaire", "Manager"), technician: L(lang)("Technicien", "Technician") })[r];

function Team({ data, onChange }: { data: CompanyData; onChange: () => void }) {
  const { lang } = useI18n();
  const l = L(lang);
  const { msg, busy, run } = useAction();
  const [identifier, setIdentifier] = useState("");
  const [role, setRole] = useState<"technician" | "manager">("technician");
  const [branchId, setBranchId] = useState("");
  const owner = data.role === "owner";
  const add = (e: FormEvent) => {
    e.preventDefault();
    run(() => api.post("/me/company/members", { identifier, role, branchId: branchId || null }), l("Membre ajouté.", "Member added.")).then((ok) => { if (ok) { setIdentifier(""); onChange(); } });
  };
  return (
    <section className="card space-y-4 p-6">
      <h2 className="font-display font-bold text-xl text-ink">{l("Équipe", "Team")}</h2>
      {msg && <Alert kind={msg.kind}>{msg.text}</Alert>}
      <ul className="divide-y divide-slate-100 text-sm">
        {data.members!.map((m) => (
          <li key={m.id} className="flex flex-wrap items-center gap-3 py-3">
            <div className="min-w-48 flex-1">
              <p className="font-semibold">{m.name}</p>
              <p className="text-xs text-slate-500">{m.email ?? m.phone} · {l(`${m.activeJobs} intervention(s) en cours`, `${m.activeJobs} active job(s)`)}</p>
            </div>
            {m.role === "owner" || !owner ? <span className="badge bg-brand-50 text-brand-700">{roleText(m.role, lang)}</span> : (
              <select className="input w-auto py-1.5" value={m.role} disabled={busy} aria-label={l("Rôle", "Role")}
                onChange={(e) => run(() => api.patch(`/me/company/members/${m.id}`, { role: e.target.value })).then((ok) => ok && onChange())}>
                <option value="technician">{roleText("technician", lang)}</option>
                <option value="manager">{roleText("manager", lang)}</option>
              </select>
            )}
            {data.branches!.length > 0 && m.role !== "owner" && (
              <select className="input w-auto py-1.5" value={m.branchId ?? ""} disabled={busy} aria-label={l("Agence", "Branch")}
                onChange={(e) => run(() => api.patch(`/me/company/members/${m.id}`, { branchId: e.target.value || null })).then((ok) => ok && onChange())}>
                <option value="">{l("Sans agence", "No branch")}</option>
                {data.branches!.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
              </select>
            )}
            {m.role !== "owner" && (owner || m.role === "technician") && (
              <button className="btn-outline px-3 py-1.5" disabled={busy} aria-label={l("Retirer de l'équipe", "Remove from team")}
                onClick={() => run(() => api.del(`/me/company/members/${m.id}`), l("Membre retiré.", "Member removed.")).then((ok) => ok && onChange())}>
                <Trash2 className="h-4 w-4" aria-hidden="true" />
              </button>
            )}
          </li>
        ))}
      </ul>
      <form onSubmit={add} className="grid gap-3 rounded-xl bg-slate-50 p-4 sm:grid-cols-[1fr_auto_auto_auto] sm:items-end">
        <Field label={l("E-mail ou téléphone d'un compte NOHIVO", "E-mail or phone of a NOHIVO account")} hint={l("La personne doit d'abord créer son compte gratuit.", "The person must first create a free account.")}>
          <input className="input" required value={identifier} onChange={(e) => setIdentifier(e.target.value)} />
        </Field>
        <Field label={l("Rôle", "Role")}>
          <select className="input" value={role} onChange={(e) => setRole(e.target.value as "technician" | "manager")}>
            <option value="technician">{roleText("technician", lang)}</option>
            {owner && <option value="manager">{roleText("manager", lang)}</option>}
          </select>
        </Field>
        {data.branches!.length > 0 ? (
          <Field label={l("Agence", "Branch")}>
            <select className="input" value={branchId} onChange={(e) => setBranchId(e.target.value)}>
              <option value="">{l("Sans agence", "No branch")}</option>
              {data.branches!.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
            </select>
          </Field>
        ) : <span />}
        <button className="btn-primary" disabled={busy}><UserPlus className="h-4 w-4" aria-hidden="true" />{l("Ajouter", "Add")}</button>
      </form>
    </section>
  );
}

function Branches({ data, onChange }: { data: CompanyData; onChange: () => void }) {
  const { lang } = useI18n();
  const l = L(lang);
  const cities = useCities(data.company!.countryCode);
  const { msg, busy, run } = useAction();
  const empty = { name: "", cityId: "", address: "", phone: "", isWorkshop: true };
  const [form, setForm] = useState(empty);
  const add = (e: FormEvent) => {
    e.preventDefault();
    run(() => api.post("/me/company/branches", form), l("Agence ajoutée.", "Branch added.")).then((ok) => { if (ok) { setForm(empty); onChange(); } });
  };
  return (
    <section className="card space-y-4 p-6">
      <h2 className="font-display font-bold text-xl text-ink">{l("Agences et ateliers", "Branches and workshops")}</h2>
      {msg && <Alert kind={msg.kind}>{msg.text}</Alert>}
      {data.branches!.length === 0 && <p className="text-sm text-slate-600">{l("Ajoutez vos agences : elles apparaissent sur votre page et vous rendent visible dans chaque ville.", "Add your branches: they appear on your page and make you visible in each city.")}</p>}
      <ul className="grid gap-3 sm:grid-cols-2">
        {data.branches!.map((b) => (
          <li key={b.id} className="flex items-start justify-between gap-3 rounded-xl border border-slate-200 p-4 text-sm">
            <div>
              <p className="font-semibold">{b.name}</p>
              <p className="flex items-center gap-1 text-slate-600"><MapPin className="h-3.5 w-3.5 text-gold-600" aria-hidden="true" />{b.city} · {b.address}</p>
              {b.phone && <p className="text-slate-600">{b.phone}</p>}
            </div>
            <button className="text-slate-400 hover:text-red-700" disabled={busy} aria-label={l("Supprimer", "Delete")}
              onClick={() => run(() => api.del(`/me/company/branches/${b.id}`), l("Agence supprimée.", "Branch deleted.")).then((ok) => ok && onChange())}>
              <Trash2 className="h-4 w-4" aria-hidden="true" />
            </button>
          </li>
        ))}
      </ul>
      <form onSubmit={add} className="grid gap-3 rounded-xl bg-slate-50 p-4 sm:grid-cols-2">
        <Field label={l("Nom", "Name")}><input className="input" required minLength={2} maxLength={160} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder={l("Ex. Agence de Bonabéri", "e.g. Bonaberi branch")} /></Field>
        <Field label={l("Ville", "City")}>
          <select className="input" required value={form.cityId} onChange={(e) => setForm({ ...form, cityId: e.target.value })}>
            <option value="">-</option>
            {cities.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </Field>
        <Field label={l("Adresse", "Address")}><input className="input" required minLength={3} maxLength={255} value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} /></Field>
        <Field label={l("Téléphone (facultatif)", "Phone (optional)")}><input className="input" placeholder="+237..." value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} /></Field>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={form.isWorkshop} onChange={(e) => setForm({ ...form, isWorkshop: e.target.checked })} />{l("Accueille les clients (atelier, boutique)", "Receives clients (workshop, shop)")}</label>
        <div className="sm:text-right"><button className="btn-primary" disabled={busy}>{l("Ajouter l'agence", "Add the branch")}</button></div>
      </form>
    </section>
  );
}
