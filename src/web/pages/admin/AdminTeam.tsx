import { useCallback, useEffect, useState } from "react";
import { Alert, PageTitle, Spinner } from "../../components/ui";
import { api, formatMoney, toMinor } from "../../lib/api";
import { formatDateTime, useAction } from "../../lib/jobs";
import { flag, useCities, useCountries } from "../../lib/ref";
import { useAuth } from "../../lib/auth";
import { isSuperAdmin } from "../../lib/perms";
import type { Country } from "../../lib/types";

interface Zone { country: string; cityId: string | null; cityName: string | null }
interface Member {
  id: string; memberId: string; name: string; email: string | null; role: string; roleName: string; zones: Zone[]; status: string;
  twoFactor: boolean; lastActionAt: string | null; salaryMinor: number | null; salaryCurrency: string | null; lastPaidMonth: string | null;
}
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

const zoneName = (z: Zone, countries: Country[]) =>
  `${flag(z.country)} ${z.cityName ?? countries.find((c) => c.code === z.country)?.name ?? z.country}${z.cityName ? "" : " · tout le pays"}`;

/** Pick countries and cities: a whole country, or one of its cities. An empty list = every country. */
function ZonePicker({ zones, onChange, countries }: { zones: Zone[]; onChange: (z: Zone[]) => void; countries: Country[] }) {
  const [country, setCountry] = useState("");
  const [city, setCity] = useState("");
  const cities = useCities(country || null);
  const add = () => {
    if (!country) return;
    const c = cities.find((x) => x.id === city);
    const z: Zone = { country, cityId: c?.id ?? null, cityName: c?.name ?? null };
    if (!zones.some((x) => x.country === z.country && x.cityId === z.cityId)) onChange([...zones, z]);
    setCity("");
  };
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-1.5">
        {zones.length === 0 && <span className="badge bg-slate-100 text-slate-700">Tous les pays</span>}
        {zones.map((z, i) => (
          <span key={`${z.country}-${z.cityId}`} className="badge bg-brand-50 text-brand-800">
            {zoneName(z, countries)}
            <button type="button" className="ml-1 font-bold" aria-label="Retirer cette zone" onClick={() => onChange(zones.filter((_, j) => j !== i))}>×</button>
          </span>
        ))}
      </div>
      <div className="flex flex-wrap gap-2">
        <select className="input w-auto" aria-label="Pays" value={country} onChange={(e) => { setCountry(e.target.value); setCity(""); }}>
          <option value="">Pays</option>
          {countries.map((c) => <option key={c.code} value={c.code}>{flag(c.code)} {c.name}</option>)}
        </select>
        <select className="input w-auto" aria-label="Ville" value={city} disabled={!country} onChange={(e) => setCity(e.target.value)}>
          <option value="">Tout le pays</option>
          {cities.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
        <button type="button" className="btn-outline" disabled={!country} onClick={add}>Ajouter la zone</button>
      </div>
    </div>
  );
}

const toBody = (zones: Zone[]) => zones.map((z) => ({ country: z.country, city: z.cityId }));
const thisMonth = () => new Date().toISOString().slice(0, 7);

/** Salary of one administrator, and « Payé » for the month: the super administrator alone. */
function Salary({ m, countries, onDone }: { m: Member; countries: Country[]; onDone: () => void }) {
  const action = useAction();
  const currencies = [...new Set(countries.map((c) => c.currencyCode))].sort();
  const [amount, setAmount] = useState(m.salaryMinor !== null && m.salaryCurrency ? String(m.salaryMinor / (["XAF", "XOF", "GNF", "RWF"].includes(m.salaryCurrency) ? 1 : 100)) : "");
  const [currency, setCurrency] = useState(m.salaryCurrency ?? "XAF");
  const [method, setMethod] = useState("mobile_money");
  const [reference, setReference] = useState("");
  const paid = m.lastPaidMonth === thisMonth();
  return (
    <div className="space-y-2">
      {action.msg && <Alert kind={action.msg.kind}>{action.msg.text}</Alert>}
      <div className="flex flex-wrap items-center gap-2">
        <input className="input w-32" inputMode="decimal" aria-label="Salaire par mois" placeholder="Salaire / mois" value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^\d.,]/g, ""))} />
        <select className="input w-auto" aria-label="Monnaie" value={currency} onChange={(e) => setCurrency(e.target.value)}>
          {(currencies.length ? currencies : ["XAF"]).map((c) => <option key={c} value={c}>{c}</option>)}
        </select>
        <button type="button" className="btn-outline" disabled={action.busy || !amount}
          onClick={() => action.run(() => api.put(`/admin/team/${m.id}/salary`, { amountMinor: toMinor(Number(amount.replace(",", ".")), currency), currency }), "Salaire enregistré.").then((ok) => ok && onDone())}>
          Enregistrer
        </button>
      </div>
      {m.salaryMinor ? (
        paid ? <p className="text-xs font-semibold text-brand-700">Salaire de ce mois noté comme payé.</p> : (
          <div className="flex flex-wrap items-center gap-2">
            <select className="input w-auto" aria-label="Moyen de paiement" value={method} onChange={(e) => setMethod(e.target.value)}>
              <option value="mobile_money">Mobile Money</option>
              <option value="bank_transfer">Virement bancaire</option>
              <option value="cash">Espèces</option>
              <option value="other">Autre</option>
            </select>
            <input className="input w-40" aria-label="Référence du paiement" placeholder="Référence (facultatif)" value={reference} onChange={(e) => setReference(e.target.value)} />
            <button type="button" className="btn-primary" disabled={action.busy}
              onClick={() => action.run(() => api.post(`/admin/team/${m.id}/salary-payments`, { month: thisMonth(), method, reference: reference || null }), "Salaire du mois noté comme payé.").then((ok) => ok && onDone())}>
              Salaire de ce mois payé
            </button>
          </div>
        )
      ) : null}
    </div>
  );
}

/** ADMIN › Équipe et rôles (Romaric, 2026-12-20: déléguer des tâches ; 2026-12-22 : zones, administrateur délégué, salaires). */
export function AdminTeam() {
  const countries = useCountries();
  const { user } = useAuth();
  const owner = isSuperAdmin(user);
  const [data, setData] = useState<Data | null>(null);
  const load = useCallback(() => { api.get<Data>("/admin/team").then(setData); }, []);
  useEffect(load, [load]);
  const action = useAction();
  const [add, setAdd] = useState<{ member: string; role: string; zones: Zone[] }>({ member: "", role: "delegate_admin", zones: [] });
  const [zonesOf, setZonesOf] = useState<{ id: string; zones: Zone[] } | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [edit, setEdit] = useState<{ key: string | null; name: string; permissions: string[] } | null>(null);
  if (!data) return <Spinner />;
  const assignable = data.roles;
  const desc = (k: string) => data.permissions.find((p) => p.key === k)?.description ?? k;
  return (
    <>
      <PageTitle sub="Un administrateur délégué a tes pouvoirs dans sa zone, sauf les finances : ses remboursements et virements attendent ton bouton dans Argent à valider.">Équipe et rôles</PageTitle>
      {action.msg && <div className="mb-3"><Alert kind={action.msg.kind}>{action.msg.text}</Alert></div>}
      <form className="card mb-4 space-y-3 p-4" onSubmit={(e) => {
        e.preventDefault();
        action.run(() => api.post("/admin/team", { member: add.member, role: add.role, zones: toBody(add.zones) }), "Ajouté à l'équipe.")
          .then((ok) => { if (ok) { setAdd({ member: "", role: "delegate_admin", zones: [] }); load(); } });
      }}>
        <div className="flex flex-wrap gap-2">
          <input className="input min-w-[14rem] flex-1" required placeholder="Numéro de membre, e-mail ou téléphone" value={add.member} onChange={(e) => setAdd({ ...add, member: e.target.value })} />
          <select className="input w-auto" required aria-label="Rôle" value={add.role} onChange={(e) => setAdd({ ...add, role: e.target.value })}>
            {assignable.map((r) => <option key={r.key} value={r.key}>{r.name}</option>)}
          </select>
        </div>
        {add.role !== "super_admin" && <ZonePicker zones={add.zones} countries={countries} onChange={(zones) => setAdd({ ...add, zones })} />}
        <button className="btn-primary" disabled={action.busy}>Ajouter à l'équipe</button>
      </form>

      <ul className="mb-8 space-y-2">
        {data.members.map((m) => (
          <li key={m.id} className="card overflow-hidden">
            <button type="button" className="flex w-full items-center justify-between gap-3 p-4 text-left" aria-expanded={open === m.id} onClick={() => setOpen(open === m.id ? null : m.id)}>
              <span className="min-w-0">
                <span className="block truncate font-semibold text-ink">{m.name} <span className="font-mono text-xs font-normal text-slate-500">{m.memberId}</span></span>
                <span className="block truncate text-sm text-slate-600">
                  {m.roleName} · {m.role === "super_admin" || !m.zones.length ? "Tous les pays" : m.zones.map((z) => zoneName(z, countries)).join(", ")}
                </span>
              </span>
              <span className="shrink-0 text-right text-xs">
                <span className={`block font-semibold ${m.twoFactor ? "text-brand-700" : "text-amber-700"}`}>{m.twoFactor ? "Double vérification activée" : "Double vérification en attente"}</span>
                {owner && m.salaryMinor ? <span className="block text-slate-600">{formatMoney(m.salaryMinor, m.salaryCurrency ?? "XAF", "fr")} / mois</span> : null}
              </span>
            </button>
            {open === m.id && (
              <div className="space-y-4 border-t border-slate-100 p-4 text-sm">
                <p className="text-xs text-slate-500">Dernière action : {m.lastActionAt ? formatDateTime(m.lastActionAt, "fr") : "aucune"}</p>
                {m.role !== "super_admin" && (
                  <div>
                    <p className="mb-1 font-semibold text-ink">Zones</p>
                    {zonesOf?.id === m.id ? (
                      <div className="space-y-2">
                        <ZonePicker zones={zonesOf.zones} countries={countries} onChange={(zones) => setZonesOf({ id: m.id, zones })} />
                        <div className="flex gap-2">
                          <button type="button" className="btn-primary" disabled={action.busy}
                            onClick={() => action.run(() => api.put(`/admin/team/${m.id}/zones`, { zones: toBody(zonesOf.zones) }), "Zones enregistrées.").then((ok) => { if (ok) { setZonesOf(null); load(); } })}>
                            Enregistrer les zones
                          </button>
                          <button type="button" className="btn-outline" onClick={() => setZonesOf(null)}>Annuler</button>
                        </div>
                      </div>
                    ) : (
                      <button type="button" className="btn-outline" onClick={() => setZonesOf({ id: m.id, zones: m.zones })}>Changer les zones</button>
                    )}
                  </div>
                )}
                {owner && (
                  <div>
                    <p className="mb-1 font-semibold text-ink">Salaire</p>
                    <Salary m={m} countries={countries} onDone={load} />
                  </div>
                )}
                {m.role !== "super_admin" && (
                  <button type="button" className="text-xs font-semibold text-red-700 underline" disabled={action.busy}
                    onClick={() => { if (window.confirm(`Retirer ${m.name} de l'équipe ?`)) action.run(() => api.del(`/admin/team/${m.id}`), "Retiré de l'équipe.").then((ok) => ok && load()); }}>
                    Retirer de l'équipe
                  </button>
                )}
              </div>
            )}
          </li>
        ))}
      </ul>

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
            {r.key === "delegate_admin" ? (
              <p className="text-slate-700">Tout, dans sa zone, sauf l'équipe, la sécurité, le compte de l'entreprise et les salaires. Ses remboursements et virements attendent ton bouton.</p>
            ) : (
            <ul className="list-disc space-y-0.5 pl-4 text-slate-700">
              {r.permissions.filter((p) => data.permissions.some((x) => x.key === p)).map((p) => <li key={p}>{desc(p)}</li>)}
              {r.key === "super_admin" && <li>Équipe, rôles et sécurité</li>}
              {r.key === "super_admin" && <li>Compte de l'entreprise, salaires et validation de l'argent</li>}
            </ul>
            )}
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
