import { useCallback, useEffect, useState } from "react";
import { Alert, PageTitle, Spinner } from "../../components/ui";
import { parseSharedLocation } from "../../components/PlaceSearch";
import { api } from "../../lib/api";
import { formatDateTime, useAction } from "../../lib/jobs";
import { useCities, useCountries, flag } from "../../lib/ref";

const KINDS: [string, string][] = [
  ["carrefour", "Carrefour"], ["marche", "Marché"], ["quartier", "Quartier"], ["rue", "Rue"], ["etablissement", "Établissement"],
  ["sante", "Santé"], ["ecole", "École, université"], ["residence", "Résidence"], ["transport", "Gare, agence"], ["autre", "Autre"],
];

interface Place {
  id: string; name: string; aliases: string; district: string; area: string; kind: string; cityId: string | null; cityName: string | null;
  lat: number; lng: number; status: "pending" | "approved" | "rejected"; source: "team" | "client" | "ride"; uses: number; createdAt: string; proposedBy: string | null;
}

const empty = { name: "", aliases: "", district: "", area: "", kind: "autre", cityId: "", position: "" };

/** One place: its fields can be corrected before it is approved. */
function PlaceRow({ p, cities, onSave }: { p: Place; cities: { id: string; name: string }[]; onSave: (body: Record<string, unknown>) => void }) {
  const [f, setF] = useState({ name: p.name, aliases: p.aliases, district: p.district, area: p.area, kind: p.kind, cityId: p.cityId ?? "" });
  const fields = () => ({ ...f, cityId: f.cityId || null });
  return (
    <li className="card space-y-2 p-4 text-sm">
      <div className="grid gap-2 md:grid-cols-3">
        <input className="input" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} aria-label="Nom" />
        <input className="input md:col-span-2" value={f.aliases} onChange={(e) => setF({ ...f, aliases: e.target.value })} placeholder="Autres noms, séparés par des virgules" aria-label="Autres noms" />
        <input className="input" value={f.district} onChange={(e) => setF({ ...f, district: e.target.value })} placeholder="Quartier" aria-label="Quartier" />
        <input className="input" value={f.area} onChange={(e) => setF({ ...f, area: e.target.value })} placeholder="Arrondissement" aria-label="Arrondissement" />
        <div className="grid grid-cols-2 gap-2">
          <select className="input" value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value })} aria-label="Type">
            {KINDS.map(([k, label]) => <option key={k} value={k}>{label}</option>)}
          </select>
          <select className="input" value={f.cityId} onChange={(e) => setF({ ...f, cityId: e.target.value })} aria-label="Ville">
            <option value="">Ville ?</option>{cities.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </div>
      </div>
      <p className="text-xs text-slate-500">
        <a className="text-brand-700 underline" href={`https://www.openstreetmap.org/?mlat=${p.lat}&mlon=${p.lng}#map=18/${p.lat}/${p.lng}`} target="_blank" rel="noopener noreferrer">
          {p.lat.toFixed(5)}, {p.lng.toFixed(5)}
        </a>
        {" · "}{p.source === "ride" ? `Nom tapé par ${p.proposedBy ?? "un client"} lors d'une course` : p.source === "client" ? `Proposé par ${p.proposedBy ?? "un client"}` : "Ajouté par l'équipe"}
        {" · "}{formatDateTime(p.createdAt, "fr")}{p.uses ? ` · choisi ${p.uses} fois` : ""}
      </p>
      <div className="flex flex-wrap gap-2">
        {p.status !== "approved" && <button className="btn-primary" onClick={() => onSave({ ...fields(), status: "approved" })}>Valider</button>}
        {p.status === "approved" && <button className="btn-primary" onClick={() => onSave(fields())}>Enregistrer</button>}
        {p.status !== "rejected" && <button className="btn-outline" onClick={() => onSave({ status: "rejected" })}>Refuser</button>}
      </div>
    </li>
  );
}

/** NOHIVO's own places for the GO search: names proposed during rides, popular and local names. */
export function AdminPlaces() {
  const countries = useCountries();
  const [country, setCountry] = useState("CM");
  const cities = useCities(country);
  const [status, setStatus] = useState<"pending" | "approved" | "rejected">("pending");
  const [q, setQ] = useState("");
  const [rows, setRows] = useState<Place[] | null>(null);
  const [form, setForm] = useState(empty);
  const action = useAction();

  const load = useCallback(() => {
    setRows(null);
    const p = new URLSearchParams({ status, country });
    if (q.trim()) p.set("q", q.trim());
    api.get<{ places: Place[] }>(`/admin/places?${p}`).then((r) => setRows(r.places)).catch(() => setRows([]));
  }, [status, country, q]);
  useEffect(load, [load]);
  const act = (fn: () => Promise<unknown>, ok: string) => action.run(fn, ok).then((r) => { if (r) load(); return r; });
  const point = parseSharedLocation(form.position);

  return (
    <>
      <PageTitle sub="Lieux cherchés en plus du fournisseur de cartes : noms populaires, autres noms et fautes fréquentes. Les noms tapés par les clients pour un point choisi sur la carte arrivent ici à valider.">
        Lieux NOHIVO GO
      </PageTitle>
      <div className="mb-4 flex flex-wrap gap-2">
        <select className="input w-56" value={country} onChange={(e) => setCountry(e.target.value)}>
          {countries.map((c) => <option key={c.code} value={c.code}>{flag(c.code)} {c.name}</option>)}
        </select>
        <select className="input w-48" value={status} onChange={(e) => setStatus(e.target.value as typeof status)}>
          <option value="pending">À valider</option><option value="approved">Validés</option><option value="rejected">Refusés</option>
        </select>
        <input className="input w-64" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Chercher un lieu" />
      </div>
      {action.msg && <div className="mb-4"><Alert kind={action.msg.kind}>{action.msg.text}</Alert></div>}
      {!rows ? <Spinner /> : rows.length === 0 ? <p className="text-sm text-slate-500">Aucun lieu.</p> : (
        <ul className="space-y-3">
          {rows.map((p) => (
            <PlaceRow key={`${p.id}-${p.status}`} p={p} cities={cities}
              onSave={(body) => act(() => api.patch(`/admin/places/${p.id}`, body), body.status === "rejected" ? "Lieu refusé." : body.status === "approved" ? "Lieu validé." : "Lieu enregistré.")} />
          ))}
        </ul>
      )}

      <form className="card mt-6 grid gap-2 p-4 md:grid-cols-3"
        onSubmit={async (e) => {
          e.preventDefault();
          if (!point) return;
          const ok = await act(() => api.post("/admin/places", {
            countryCode: country, name: form.name, aliases: form.aliases, district: form.district, area: form.area, kind: form.kind,
            cityId: form.cityId || null, lat: point.lat, lng: point.lng,
          }), "Lieu ajouté.");
          if (ok) setForm(empty);
        }}>
        <h2 className="font-display text-lg font-bold text-ink md:col-span-3">Ajouter un lieu</h2>
        <input className="input" required minLength={2} maxLength={160} placeholder="Nom (ex. Carrefour Ndokoti)" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
        <input className="input md:col-span-2" maxLength={500} placeholder="Autres noms, séparés par des virgules" value={form.aliases} onChange={(e) => setForm({ ...form, aliases: e.target.value })} />
        <input className="input" maxLength={120} placeholder="Quartier" value={form.district} onChange={(e) => setForm({ ...form, district: e.target.value })} />
        <input className="input" maxLength={120} placeholder="Arrondissement" value={form.area} onChange={(e) => setForm({ ...form, area: e.target.value })} />
        <select className="input" value={form.kind} onChange={(e) => setForm({ ...form, kind: e.target.value })}>
          {KINDS.map(([k, label]) => <option key={k} value={k}>{label}</option>)}
        </select>
        <select className="input" value={form.cityId} onChange={(e) => setForm({ ...form, cityId: e.target.value })}>
          <option value="">Ville</option>{cities.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
        <input className="input md:col-span-2" required placeholder="Position : lien Google Maps ou WhatsApp, ou « 4.0511, 9.7008 »" value={form.position} onChange={(e) => setForm({ ...form, position: e.target.value })} />
        {form.position && !point && <p className="text-xs text-red-700 md:col-span-3">Position non reconnue.</p>}
        <button className="btn-primary md:col-span-3" disabled={!point}>Ajouter le lieu</button>
      </form>
    </>
  );
}
