import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router";
import { Alert, PageTitle, Spinner } from "../../components/ui";
import { api, ApiRequestError } from "../../lib/api";
import { useI18n } from "../../lib/i18n";

interface Row {
  code: string; nameFr: string; phonePrefix: string; currencyCode: string; timezone: string; active: boolean; launched: boolean;
  paymentMethods: string[]; cities: number; launchedCities: number; mobilityTariffs: number; partnerPrices: number;
}

interface CityRow { id: string; name: string; active: boolean; launched: boolean; lat: number; lng: number }

type Msg = { kind: "error" | "success"; text: string };

function Switch({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <label className="flex cursor-pointer items-center gap-2 text-sm">
      <input type="checkbox" className="h-4 w-4 accent-brand-700" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      {label}
    </label>
  );
}

function CityAdmin({ country, onDone }: { country: Row; onDone: (m: Msg) => void }) {
  const { errorText } = useI18n();
  const [cities, setCities] = useState<CityRow[] | null>(null);
  const [form, setForm] = useState({ name: "", lat: "", lng: "", launched: false });
  const load = useCallback(() => api.get<{ cities: CityRow[] }>(`/admin/countries/${country.code}/cities`).then((r) => setCities(r.cities)), [country.code]);
  useEffect(() => { load(); }, [load]);

  const run = async (fn: () => Promise<unknown>, ok: string) => {
    try { await fn(); onDone({ kind: "success", text: ok }); load(); }
    catch (err) { onDone({ kind: "error", text: errorText((err as ApiRequestError).code) }); }
  };
  const add = (e: React.FormEvent) => {
    e.preventDefault();
    run(() => api.post("/admin/cities", { countryCode: country.code, name: form.name, lat: Number(form.lat), lng: Number(form.lng), launched: form.launched }), `Ville ${form.name} ajoutée.`)
      .then(() => setForm({ name: "", lat: "", lng: "", launched: false }));
  };

  return (
    <div className="space-y-4 border-t border-slate-100 p-4 text-sm">
      {!country.launched && (
        <Alert kind="info">Le pays n'est pas encore lancé : ses villes ne prennent aucune commande, même lancées. Les professionnels et les partenaires peuvent déjà s'y inscrire.</Alert>
      )}
      {!cities ? <Spinner /> : (
        <table className="w-full">
          <thead className="text-left text-xs uppercase tracking-wide text-slate-500">
            <tr><th className="py-2">Ville</th><th className="py-2">Lancée</th><th className="py-2">Visible</th></tr>
          </thead>
          <tbody>
            {cities.length === 0 && <tr><td colSpan={3} className="py-2 text-slate-500">Aucune ville.</td></tr>}
            {cities.map((c) => (
              <tr key={c.id} className={`border-t border-slate-100 ${c.active ? "" : "text-slate-400"}`}>
                <td className="py-2 font-medium">{c.name}</td>
                <td className="py-2">
                  <Switch checked={c.launched} label={c.launched ? "Ouverte aux commandes" : "Pas encore lancée"}
                    onChange={(v) => run(() => api.patch(`/admin/cities/${c.id}`, { launched: v }), v ? `${c.name} est lancée.` : `${c.name} n'accepte plus de commandes.`)} />
                </td>
                <td className="py-2">
                  <Switch checked={c.active} label={c.active ? "Proposée" : "Masquée"}
                    onChange={(v) => run(() => api.patch(`/admin/cities/${c.id}`, { active: v }), v ? `${c.name} est de nouveau proposée.` : `${c.name} est masquée.`)} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <form onSubmit={add} className="grid gap-2 md:grid-cols-[1fr_120px_120px_auto_auto] md:items-center">
        <input className="input" required placeholder="Nouvelle ville" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
        <input className="input" required type="number" step="any" placeholder="Latitude" value={form.lat} onChange={(e) => setForm({ ...form, lat: e.target.value })} />
        <input className="input" required type="number" step="any" placeholder="Longitude" value={form.lng} onChange={(e) => setForm({ ...form, lng: e.target.value })} />
        <Switch checked={form.launched} label="Lancer tout de suite" onChange={(v) => setForm({ ...form, launched: v })} />
        <button className="btn-primary">Ajouter</button>
      </form>
    </div>
  );
}

export function AdminCountries() {
  const { errorText } = useI18n();
  const [rows, setRows] = useState<Row[] | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [msg, setMsg] = useState<Msg | null>(null);
  const load = useCallback(() => api.get<{ countries: Row[] }>("/admin/countries").then((r) => setRows(r.countries)), []);
  useEffect(() => { load(); }, [load]);

  const patch = async (c: Row, body: Record<string, unknown>, ok: string) => {
    setMsg(null);
    try { await api.patch(`/admin/countries/${c.code}`, body); setMsg({ kind: "success", text: ok }); load(); }
    catch (e) { setMsg({ kind: "error", text: errorText((e as ApiRequestError).code) }); }
  };

  if (!rows) return <Spinner />;
  return (
    <>
      <PageTitle sub="Une commande (intervention, livraison, course) n'est possible que dans une ville lancée d'un pays lancé. Un pays visible est proposé à l'inscription, même avant son lancement.">
        Pays, villes et lancement
      </PageTitle>
      {msg && <div className="mb-4"><Alert kind={msg.kind}>{msg.text}</Alert></div>}
      <div className="space-y-2">
        {rows.map((c) => (
          <div key={c.code} className="card">
            <div className="flex flex-wrap items-center gap-3 p-4 text-sm">
              <div className="min-w-56 flex-1">
                <span className="font-semibold">{c.nameFr}</span>{" "}
                <span className={`badge ml-1 ${c.launched ? "bg-brand-50 text-brand-700 ring-1 ring-brand-200" : c.active ? "bg-amber-50 text-amber-800" : "bg-slate-100 text-slate-500"}`}>
                  {c.launched ? "Lancé" : c.active ? "Visible, pas lancé" : "Masqué"}
                </span>
                <span className="mt-1 block text-slate-500">
                  {c.code} · {c.phonePrefix} · {c.currencyCode} · {c.launchedCities}/{c.cities} ville(s) lancée(s)
                  {c.launched && c.mobilityTariffs === 0 && " · aucun tarif LIVRAISON et GO"}
                  {c.launched && c.partnerPrices === 0 && " · abonnements partenaires gratuits"}
                </span>
              </div>
              <Switch checked={c.active} label="Visible"
                onChange={(v) => patch(c, { active: v }, v ? `${c.nameFr} est visible.` : `${c.nameFr} est masqué et n'est plus lancé.`)} />
              <Switch checked={c.launched} label="Lancé"
                onChange={(v) => {
                  if (v && !window.confirm(`Lancer NOHIVO en ${c.nameFr} ? Les villes lancées de ce pays accepteront des commandes.`)) return;
                  patch(c, { launched: v }, v ? `NOHIVO est lancé en ${c.nameFr}.` : `${c.nameFr} n'accepte plus de commandes.`);
                }} />
              <button className="text-brand-700 underline" onClick={() => setOpen(open === c.code ? null : c.code)}>{open === c.code ? "Fermer" : "Villes"}</button>
            </div>
            {open === c.code && <CityAdmin country={c} onDone={(m) => { setMsg(m); load(); }} />}
          </div>
        ))}
      </div>
      <p className="mt-4 text-sm text-slate-500">
        Avant de lancer un pays, vérifiez ses <Link className="text-brand-700 underline" to="/admin/tarifs-courses">tarifs LIVRAISON et GO</Link>, ses{" "}
        <Link className="text-brand-700 underline" to="/admin/abonnements-partenaires">abonnements chauffeurs et livreurs</Link> et sa{" "}
        <Link className="text-brand-700 underline" to="/admin/commissions">grille de commissions</Link>.
      </p>
    </>
  );
}
