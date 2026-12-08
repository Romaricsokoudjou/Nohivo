import { useCallback, useEffect, useState } from "react";
import { Alert, PageTitle, Spinner } from "../../components/ui";
import { api, ApiRequestError } from "../../lib/api";
import { useI18n } from "../../lib/i18n";
import { useCities } from "../../lib/ref";

interface Row { code: string; nameFr: string; phonePrefix: string; currencyCode: string; timezone: string; active: boolean; launched: boolean; paymentMethods: string[]; cities: number }

function CityAdmin({ code, onDone }: { code: string; onDone: (m: { kind: "error" | "success"; text: string }) => void }) {
  const { errorText } = useI18n();
  const cities = useCities(code);
  const [form, setForm] = useState({ name: "", lat: "", lng: "" });
  const add = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await api.post("/admin/cities", { countryCode: code, name: form.name, lat: Number(form.lat), lng: Number(form.lng) });
      onDone({ kind: "success", text: `Ville ${form.name} ajoutée.` });
      setForm({ name: "", lat: "", lng: "" });
    } catch (err) {
      onDone({ kind: "error", text: errorText((err as ApiRequestError).code) });
    }
  };
  return (
    <div className="border-t border-slate-100 p-4 text-sm">
      <p className="text-slate-600">{cities.map((c) => c.name).join(", ") || "Aucune ville."}</p>
      <form onSubmit={add} className="mt-3 grid gap-2 md:grid-cols-[1fr_120px_120px_auto]">
        <input className="input" required placeholder="Nom de la ville" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
        <input className="input" required type="number" step="any" placeholder="Latitude" value={form.lat} onChange={(e) => setForm({ ...form, lat: e.target.value })} />
        <input className="input" required type="number" step="any" placeholder="Longitude" value={form.lng} onChange={(e) => setForm({ ...form, lng: e.target.value })} />
        <button className="btn-primary">Ajouter</button>
      </form>
    </div>
  );
}

export function AdminCountries() {
  const { errorText } = useI18n();
  const [rows, setRows] = useState<Row[] | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ kind: "error" | "success"; text: string } | null>(null);
  const load = useCallback(() => api.get<{ countries: Row[] }>("/admin/countries").then((r) => setRows(r.countries)), []);
  useEffect(() => { load(); }, [load]);

  const patch = async (code: string, body: Record<string, unknown>) => {
    setMsg(null);
    try { await api.patch(`/admin/countries/${code}`, body); setMsg({ kind: "success", text: "Pays mis à jour." }); load(); }
    catch (e) { setMsg({ kind: "error", text: errorText((e as ApiRequestError).code) }); }
  };

  if (!rows) return <Spinner />;
  return (
    <>
      <PageTitle sub="Un pays actif est proposé aux utilisateurs ; un pays lancé est mis en avant commercialement.">Pays et villes</PageTitle>
      {msg && <div className="mb-4"><Alert kind={msg.kind}>{msg.text}</Alert></div>}
      <div className="space-y-2">
        {rows.map((c) => (
          <div key={c.code} className="card">
            <div className="flex flex-wrap items-center gap-3 p-4 text-sm">
              <button className="flex-1 text-left" onClick={() => setOpen(open === c.code ? null : c.code)}>
                <span className="font-semibold">{c.nameFr}</span> <span className="text-slate-500">{c.code} · {c.phonePrefix} · {c.currencyCode} · {c.timezone} · {c.cities} ville(s)</span>
              </button>
              <label className="flex items-center gap-1"><input type="checkbox" className="accent-brand-700" checked={c.active} onChange={(e) => patch(c.code, { active: e.target.checked })} />Actif</label>
              <label className="flex items-center gap-1"><input type="checkbox" className="accent-brand-700" checked={c.launched} onChange={(e) => patch(c.code, { launched: e.target.checked })} />Lancé</label>
            </div>
            {open === c.code && <CityAdmin code={c.code} onDone={(m) => { setMsg(m); load(); }} />}
          </div>
        ))}
      </div>
    </>
  );
}
