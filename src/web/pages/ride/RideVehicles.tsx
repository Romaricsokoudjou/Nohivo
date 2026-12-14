import { useState, type FormEvent } from "react";
import { Check, FileUp, Plus } from "lucide-react";
import { Alert, Field } from "../../components/ui";
import { api } from "../../lib/api";
import { useI18n } from "../../lib/i18n";
import { L, useAction } from "../../lib/jobs";
import { canCarryPassengers, MAX_PASSENGERS, vehicleHint, vehicleLabel, VEHICLES, type Vehicle } from "../../lib/mobility";
import {
  RIDE_EXPIRING_DOCS, rideDocLabel, VEHICLE_DOC_KINDS, VEHICLE_REQUIRED_DOCS, vehicleStatusLabel, vehicleStatusTone, type RideDocKind, type VehicleStatus,
} from "../../lib/rideAccount";
import { vehicleIcons } from "../mobility/Order";
import type { RideCourier, RideDocument } from "./RideHome";

export interface RideVehicle {
  id: string; category: Vehicle; brand: string | null; model: string | null; color: string | null; year: number | null;
  label: string; plate: string; seats: number | null; capacityKg: number | null; status: VehicleStatus; reviewNote: string | null;
}

/**
 * "Mes véhicules": every vehicle of the driver, in nine categories, each with its own papers and its own check by NOHIVO.
 * Only a validated vehicle can be put in service, and the vehicle in service is the one clients see.
 */
export function VehiclesCard({ courier, reload }: { courier: RideCourier; reload: () => void }) {
  const { lang } = useI18n();
  const l = L(lang);
  const action = useAction();
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<RideVehicle | null>(null);
  const vehicles = courier.vehicles ?? [];
  const run = (fn: () => Promise<unknown>, ok: string) => action.run(fn, ok).then((done) => { if (done) reload(); return done; });

  return (
    <section className="card space-y-4 p-5 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="font-display text-lg font-bold">{l("Mes véhicules", "My vehicles")}</h2>
          <p className="text-sm text-slate-500">{l("Chaque véhicule est contrôlé par NOHIVO. Seul un véhicule validé peut être mis en service.", "Each vehicle is checked by NOHIVO. Only an approved vehicle can be put in service.")}</p>
        </div>
        {!adding && !editing && vehicles.length < courier.maxVehicles && courier.accountStatus !== "suspended" && (
          <button className="btn-outline" onClick={() => setAdding(true)}><Plus className="h-4 w-4" aria-hidden="true" />{l("Ajouter un véhicule", "Add a vehicle")}</button>
        )}
      </div>
      {(adding || editing) && (
        <VehicleEditor vehicle={editing} onDone={() => { setAdding(false); setEditing(null); reload(); }} onCancel={() => { setAdding(false); setEditing(null); }} />
      )}
      <ul className="space-y-3">
        {vehicles.map((v) => (
          <VehicleItem key={v.id} vehicle={v} courier={courier} documents={courier.documents.filter((d) => d.vehicleId === v.id)}
            busy={action.busy} run={run} onEdit={() => { setAdding(false); setEditing(v); }} />
        ))}
      </ul>
      {action.msg && <Alert kind={action.msg.kind}>{action.msg.text}</Alert>}
    </section>
  );
}

function VehicleItem({ vehicle: v, courier, documents, busy, run, onEdit }: {
  vehicle: RideVehicle; courier: RideCourier; documents: RideDocument[]; busy: boolean; onEdit: () => void;
  run: (fn: () => Promise<unknown>, ok: string) => Promise<boolean>;
}) {
  const { lang } = useI18n();
  const l = L(lang);
  const [kind, setKind] = useState<RideDocKind>(() => VEHICLE_REQUIRED_DOCS.find((k) => !documents.some((d) => d.kind === k && d.status !== "rejected")) ?? "technical_inspection");
  const [expiresAt, setExpiresAt] = useState("");
  const inService = courier.activeVehicleId === v.id;
  const Icon = vehicleIcons[v.category];
  const today = new Date().toISOString().slice(0, 10);
  const needsExpiry = RIDE_EXPIRING_DOCS.includes(kind);
  const latest = (k: string) => documents.find((d) => d.kind === k);
  const missing = VEHICLE_REQUIRED_DOCS.filter((k) => !documents.some((d) => d.kind === k && d.status !== "rejected"));
  const accountApproved = courier.verificationStatus === "approved";
  // The vehicle given with the file is checked with the account; the others are sent on their own.
  const goesWithFile = inService && !accountApproved;
  const canSubmit = !goesWithFile && (v.status === "draft" || v.status === "rejected");
  const canUse = !inService && (accountApproved ? v.status === "approved" : v.status !== "withdrawn");
  const editable = v.status === "draft" || v.status === "rejected";

  const upload = async (file: File | undefined) => {
    if (!file) return;
    const fd = new FormData();
    fd.append("kind", kind);
    fd.append("vehicleId", v.id);
    fd.append("file", file);
    if (needsExpiry && expiresAt) fd.append("expiresAt", expiresAt);
    if (await run(() => api.post("/mobility/courier/documents", fd), l("Document envoyé.", "Document uploaded."))) setExpiresAt("");
  };

  return (
    <li className={`rounded-2xl border p-4 ${inService ? "border-ride-500/60 bg-ride-300/10" : "border-slate-200"}`}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-anthracite text-ride-300"><Icon className="h-5 w-5" aria-hidden="true" /></span>
          <div>
            <p className="font-semibold text-ink">{vehicleLabel(v.category, lang)} · {v.label}</p>
            <p className="text-sm text-slate-500">
              <span className="font-mono">{v.plate}</span>{v.year ? ` · ${v.year}` : ""}
              {v.seats ? ` · ${v.seats} ${l("place(s)", "seat(s)")}` : ""}{v.capacityKg ? ` · ${v.capacityKg} kg` : ""}
            </p>
            {v.status === "rejected" && v.reviewNote && <p className="mt-1 text-sm text-red-700">{l("Motif", "Reason")} : {v.reviewNote}</p>}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {inService && <span className="badge bg-anthracite text-white"><Check className="h-3.5 w-3.5" aria-hidden="true" />{l("En service", "In service")}</span>}
          <span className={`badge ${vehicleStatusTone(v.status)}`}>{goesWithFile && v.status !== "approved" ? l("Contrôlé avec le dossier", "Checked with the file") : vehicleStatusLabel(v.status, lang)}</span>
        </div>
      </div>

      {!goesWithFile && (
        <div className="mt-3 border-t border-slate-100 pt-3">
          <ul className="grid gap-1 text-sm sm:grid-cols-2">
            {VEHICLE_DOC_KINDS.map((k) => {
              const d = latest(k);
              const expired = !!d?.expiresAt && d.expiresAt < today;
              return (
                <li key={k} className="flex items-center justify-between gap-2">
                  <span>
                    {rideDocLabel(k, lang)}{VEHICLE_REQUIRED_DOCS.includes(k) && <span className="ml-1 text-red-600" aria-label={l("obligatoire", "required")}>*</span>}
                    {d?.expiresAt && <span className={`ml-1 text-xs ${expired ? "font-semibold text-red-700" : "text-slate-500"}`}>{expired ? l("expiré", "expired") : new Date(d.expiresAt).toLocaleDateString(lang === "en" ? "en-GB" : "fr-FR")}</span>}
                  </span>
                  <span className={`text-xs ${!d ? "text-slate-400" : d.status === "approved" ? "text-emerald-700" : d.status === "rejected" ? "text-red-700" : "text-amber-800"}`}>
                    {!d ? l("À ajouter", "To add") : d.status === "approved" ? l("Validé", "Approved") : d.status === "rejected" ? l("Refusé", "Rejected") : l("En attente", "Pending")}
                  </span>
                </li>
              );
            })}
          </ul>
          {v.status !== "withdrawn" && (
            <div className="mt-3 flex flex-wrap items-end gap-2">
              <select className="input w-auto" value={kind} aria-label={l("Document", "Document")} onChange={(e) => setKind(e.target.value as RideDocKind)}>
                {VEHICLE_DOC_KINDS.map((k) => <option key={k} value={k}>{rideDocLabel(k, lang)}</option>)}
              </select>
              {needsExpiry && <input type="date" className="input w-auto" min={today} value={expiresAt} aria-label={l("Date d'expiration", "Expiry date")} onChange={(e) => setExpiresAt(e.target.value)} />}
              <label className={`btn-outline cursor-pointer ${needsExpiry && !expiresAt ? "pointer-events-none opacity-50" : ""}`}>
                <FileUp className="h-4 w-4" aria-hidden="true" />{l("Ajouter", "Add")}
                <input type="file" className="sr-only" disabled={busy || (needsExpiry && !expiresAt)} accept="image/jpeg,image/png,image/webp,application/pdf"
                  onChange={(e) => { upload(e.target.files?.[0]); e.target.value = ""; }} />
              </label>
            </div>
          )}
        </div>
      )}
      {goesWithFile && <p className="mt-3 text-sm text-slate-500">{l("Ce véhicule est contrôlé en même temps que votre dossier. Vous pouvez déjà ajouter sa carte grise et son assurance dans « Mes documents ».", "This vehicle is checked together with your file.")}</p>}

      <div className="mt-3 flex flex-wrap gap-2">
        {canSubmit && (
          <button className="btn-primary" disabled={busy || missing.length > 0} title={missing.length ? missing.map((k) => rideDocLabel(k, lang)).join(", ") : undefined}
            onClick={() => run(() => api.post(`/mobility/courier/vehicles/${v.id}/submit`), l("Véhicule envoyé en contrôle.", "Vehicle sent for checking."))}>
            {l("Envoyer en contrôle", "Send for checking")}
          </button>
        )}
        {canUse && (
          <button className="btn-outline" disabled={busy} onClick={() => run(() => api.post(`/mobility/courier/vehicles/${v.id}/use`), l("Véhicule mis en service.", "Vehicle now in service."))}>
            {l("Mettre en service", "Put in service")}
          </button>
        )}
        {editable && <button className="btn-outline" disabled={busy} onClick={onEdit}>{l("Modifier", "Edit")}</button>}
        {!inService && (
          <button className="btn-outline text-red-700" disabled={busy}
            onClick={() => { if (window.confirm(l("Retirer ce véhicule ?", "Withdraw this vehicle?"))) run(() => api.post(`/mobility/courier/vehicles/${v.id}/withdraw`), l("Véhicule retiré.", "Vehicle withdrawn.")); }}>
            {l("Retirer", "Withdraw")}
          </button>
        )}
      </div>
      {canSubmit && missing.length > 0 && <p className="mt-2 text-xs text-slate-500">{l("Encore à ajouter", "Still to add")} : {missing.map((k) => rideDocLabel(k, lang)).join(", ")}.</p>}
    </li>
  );
}

/** Adds a vehicle, or corrects one not yet validated. */
function VehicleEditor({ vehicle, onDone, onCancel }: { vehicle: RideVehicle | null; onDone: () => void; onCancel: () => void }) {
  const { lang } = useI18n();
  const l = L(lang);
  const action = useAction();
  const [form, setForm] = useState({
    category: vehicle?.category ?? ("car" as Vehicle), brand: vehicle?.brand ?? "", model: vehicle?.model ?? "", color: vehicle?.color ?? "",
    year: vehicle?.year ? String(vehicle.year) : "", plate: vehicle?.plate ?? "", seats: vehicle?.seats ? String(vehicle.seats) : "",
    capacityKg: vehicle?.capacityKg ? String(vehicle.capacityKg) : "",
  });
  const passengers = canCarryPassengers(form.category);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const body = {
      category: form.category, brand: form.brand.trim(), model: form.model.trim(), color: form.color.trim(), plate: form.plate.trim(),
      year: form.year ? Number(form.year) : undefined,
      seats: passengers && form.seats ? Number(form.seats) : undefined,
      capacityKg: form.capacityKg ? Number(form.capacityKg) : undefined,
    };
    const ok = await action.run(() => (vehicle ? api.patch(`/mobility/courier/vehicles/${vehicle.id}`, body) : api.post("/mobility/courier/vehicles", body)),
      vehicle ? l("Véhicule modifié.", "Vehicle updated.") : l("Véhicule ajouté. Ajoutez maintenant ses documents.", "Vehicle added. Now add its papers."));
    if (ok) onDone();
  };
  const set = (k: keyof typeof form) => (e: { target: { value: string } }) => setForm({ ...form, [k]: e.target.value });
  return (
    <form onSubmit={submit} className="space-y-4 rounded-2xl border border-slate-200 bg-slate-50/60 p-4">
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label={l("Catégorie", "Category")}>
          <select className="input" value={form.category} onChange={set("category")}>
            {VEHICLES.map((v) => <option key={v} value={v}>{vehicleLabel(v, lang)}{vehicleHint(v, lang) ? ` (${vehicleHint(v, lang).toLowerCase()})` : ""}</option>)}
          </select>
        </Field>
        <Field label={l("Marque", "Make")}><input className="input" required maxLength={60} value={form.brand} onChange={set("brand")} placeholder="Toyota" /></Field>
        <Field label={l("Modèle", "Model")}><input className="input" required maxLength={60} value={form.model} onChange={set("model")} placeholder="Corolla" /></Field>
        <Field label={l("Couleur", "Colour")}><input className="input" required minLength={2} maxLength={40} value={form.color} onChange={set("color")} /></Field>
        <Field label={l("Année", "Year")}><input className="input" type="number" min={1970} max={new Date().getFullYear() + 1} value={form.year} onChange={set("year")} /></Field>
        <Field label={l("Immatriculation", "Licence plate")}><input className="input uppercase" required minLength={2} maxLength={20} value={form.plate} onChange={set("plate")} /></Field>
        {passengers && (
          <Field label={l("Places passagers", "Passenger seats")}>
            <input className="input" type="number" min={1} max={MAX_PASSENGERS[form.category] ?? 60} value={form.seats} onChange={set("seats")} />
          </Field>
        )}
        <Field label={l("Charge utile (kg)", "Payload (kg)")}><input className="input" type="number" min={1} max={60000} value={form.capacityKg} onChange={set("capacityKg")} /></Field>
      </div>
      {!passengers && <p className="text-xs text-slate-500">{l("Cette catégorie sert à la livraison (NOHIVO DELIVERY), pas au transport de passagers.", "This category is for deliveries (NOHIVO DELIVERY), not passenger transport.")}</p>}
      {action.msg && <Alert kind={action.msg.kind}>{action.msg.text}</Alert>}
      <div className="flex gap-2">
        <button className="btn-primary" disabled={action.busy}>{vehicle ? l("Enregistrer", "Save") : l("Ajouter ce véhicule", "Add this vehicle")}</button>
        <button type="button" className="btn-outline" onClick={onCancel}>{l("Annuler", "Cancel")}</button>
      </div>
    </form>
  );
}
