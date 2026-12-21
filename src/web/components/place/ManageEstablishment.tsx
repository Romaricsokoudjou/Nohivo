import { useEffect, useRef, useState } from "react";
import { ArrowDown, ArrowUp, Ban, CalendarDays, ImagePlus, Pencil, Plus, Trash2 } from "lucide-react";
import { Alert, Spinner } from "../ui";
import { api, fileUrl, formatMoney, toMinor } from "../../lib/api";
import { shrinkImage } from "../../lib/images";
import { useI18n } from "../../lib/i18n";
import { AMENITIES, POLICIES, UNIT_KINDS, addDays, formatDay, stayUnit, today, tx, usePlaceAction } from "../../lib/place";

/**
 * Managing one NOHIVO PLACE establishment: texts and conditions, rooms and flats, photos, prices by period, blocked dates
 * and the calendar. Used by the owner (NOHIVO PLACE) and by NOHIVO's administrators (NOHIVO ADMIN), on the same API.
 */

export interface ManagedUnit {
  id: string; name: string; kind: string; description: string; maxGuests: number; beds: string | null; sizeM2: number | null; quantity: number;
  priceNightMinor: number; stayFeeMinor: number; minNights: number; maxNights: number; amenities: string[]; active: boolean; sortOrder: number;
}
export interface ManagedPhoto { id: string; unitId: string | null; key: string; caption: string | null; status: string; sortOrder: number }
export interface ManagedEstablishment {
  id: string; code: string; name: string; type: string; status: string; statusNote: string | null; needsReview: boolean; currency: string; commissionBp: number;
  description: string; amenities: string[]; checkinFrom: string; checkoutUntil: string; houseRules: string | null; cancellationPolicy: string;
  phone: string; email: string | null; onsiteName: string | null; onsitePhone: string | null; safetyInfo: string | null; city: string; address: string;
  district: string | null; lat: number | null; lng: number | null; country: string; cityId: string; stars: number | null; ownerId: string;
}
export interface ManagedData {
  establishment: ManagedEstablishment; units: ManagedUnit[]; photos: ManagedPhoto[];
  blocks: { id: string; unitId: string; start: string; end: string; quantity: number; reason: string | null }[];
  rates: { id: string; unitId: string; start: string; end: string; priceNightMinor: number; label: string | null }[];
  asAdmin: boolean;
}

const minorUnits = (cur: string) => (["XAF", "XOF", "GNF", "RWF"].includes(cur) ? 0 : 2);
const toMajor = (minor: number, cur: string) => String(minor / 10 ** minorUnits(cur));

function AmenityPicker({ value, onChange }: { value: string[]; onChange: (v: string[]) => void }) {
  const { lang } = useI18n();
  return (
    <div className="flex flex-wrap gap-1.5">
      {Object.entries(AMENITIES).map(([k, a]) => {
        const on = value.includes(k);
        return (
          <button key={k} type="button" onClick={() => onChange(on ? value.filter((x) => x !== k) : [...value, k])}
            className={`flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-semibold ${on ? "border-brand-700 bg-brand-700 text-white" : "border-slate-300 bg-white"}`}>
            <a.icon className="h-3.5 w-3.5" aria-hidden="true" />{tx(lang, a.t)}
          </button>
        );
      })}
    </div>
  );
}

export function useManaged(id: string) {
  const [data, setData] = useState<ManagedData | null>(null);
  const [error, setError] = useState("");
  const load = () => api.get<ManagedData>(`/me/place/manage/${id}`).then(setData).catch((e) => setError(e.code ?? "error"));
  useEffect(() => { load(); }, [id]); // eslint-disable-line react-hooks/exhaustive-deps
  return { data, error, reload: load };
}

/* ------------------------------------------------------------------ */
/* Texts and conditions                                                */
/* ------------------------------------------------------------------ */

export function ConditionsForm({ data, reload }: { data: ManagedData; reload: () => void }) {
  const { lang } = useI18n();
  const l = (fr: string, en: string) => (lang === "en" ? en : fr);
  const e = data.establishment;
  const [f, setF] = useState({
    description: e.description, amenities: e.amenities, checkinFrom: e.checkinFrom, checkoutUntil: e.checkoutUntil, houseRules: e.houseRules ?? "",
    cancellationPolicy: e.cancellationPolicy, phone: e.phone, email: e.email ?? "", onsiteName: e.onsiteName ?? "", onsitePhone: e.onsitePhone ?? "", safetyInfo: e.safetyInfo ?? "",
  });
  const { msg, busy, run } = usePlaceAction();
  const set = (k: keyof typeof f, v: unknown) => setF({ ...f, [k]: v });
  const save = () => run(async () => {
    await api.patch(`/me/place/manage/${e.id}`, { ...f, houseRules: f.houseRules || null, email: f.email || null, onsiteName: f.onsiteName || null,
      onsitePhone: f.onsitePhone || null, safetyInfo: f.safetyInfo || null });
    reload();
  }, l("Enregistré.", "Saved."));
  return (
    <div className="space-y-3">
      <label className="block text-sm font-semibold">{l("Présentation", "Description")}
        <textarea className="input mt-1 min-h-32" value={f.description} onChange={(ev) => set("description", ev.target.value)} maxLength={6000} /></label>
      <div>
        <p className="mb-1.5 text-sm font-semibold">{l("Équipements de l'établissement", "Property amenities")}</p>
        <AmenityPicker value={f.amenities} onChange={(v) => set("amenities", v)} />
      </div>
      <div className="grid grid-cols-2 gap-2">
        <label className="block text-sm font-semibold">{l("Arrivée à partir de", "Check-in from")}<input type="time" className="input mt-1" value={f.checkinFrom} onChange={(ev) => set("checkinFrom", ev.target.value)} /></label>
        <label className="block text-sm font-semibold">{l("Départ avant", "Check-out until")}<input type="time" className="input mt-1" value={f.checkoutUntil} onChange={(ev) => set("checkoutUntil", ev.target.value)} /></label>
      </div>
      <label className="block text-sm font-semibold">{l("Annulation", "Cancellation")}
        <select className="input mt-1" value={f.cancellationPolicy} onChange={(ev) => set("cancellationPolicy", ev.target.value)}>
          {Object.entries(POLICIES).map(([k, p]) => <option key={k} value={k}>{tx(lang, p.t)} : {tx(lang, p.d)}</option>)}
        </select></label>
      <label className="block text-sm font-semibold">{l("Règlement intérieur", "House rules")}
        <textarea className="input mt-1 min-h-20" value={f.houseRules} onChange={(ev) => set("houseRules", ev.target.value)} /></label>
      <div className="grid gap-2 sm:grid-cols-2">
        <label className="block text-sm font-semibold">{l("Téléphone de l'établissement", "Property phone")}<input className="input mt-1" value={f.phone} onChange={(ev) => set("phone", ev.target.value)} /></label>
        <label className="block text-sm font-semibold">E-mail<input className="input mt-1" type="email" value={f.email} onChange={(ev) => set("email", ev.target.value)} /></label>
        <label className="block text-sm font-semibold">{l("Responsable sur place", "Person in charge on site")}<input className="input mt-1" value={f.onsiteName} onChange={(ev) => set("onsiteName", ev.target.value)} /></label>
        <label className="block text-sm font-semibold">{l("Son téléphone", "Their phone")}<input className="input mt-1" value={f.onsitePhone} onChange={(ev) => set("onsitePhone", ev.target.value)} /></label>
      </div>
      <label className="block text-sm font-semibold">{l("Sécurité (gardiennage, extincteurs, issues de secours…)", "Safety (guards, fire extinguishers, exits…)")}
        <textarea className="input mt-1 min-h-16" value={f.safetyInfo} onChange={(ev) => set("safetyInfo", ev.target.value)} /></label>
      {msg && <Alert kind={msg.kind}>{msg.text}</Alert>}
      <button type="button" className="btn-primary" disabled={busy} onClick={save}>{l("Enregistrer", "Save")}</button>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Rooms and flats                                                     */
/* ------------------------------------------------------------------ */

function UnitForm({ establishmentId, currency, unit, onDone }: { establishmentId: string; currency: string; unit: ManagedUnit | null; onDone: () => void }) {
  const { lang } = useI18n();
  const l = (fr: string, en: string) => (lang === "en" ? en : fr);
  const [f, setF] = useState({
    name: unit?.name ?? "", kind: unit?.kind ?? "room", description: unit?.description ?? "", maxGuests: String(unit?.maxGuests ?? 2), beds: unit?.beds ?? "",
    sizeM2: unit?.sizeM2 ? String(unit.sizeM2) : "", quantity: String(unit?.quantity ?? 1), price: unit ? toMajor(unit.priceNightMinor, currency) : "",
    stayFee: unit ? toMajor(unit.stayFeeMinor, currency) : "0", minNights: String(unit?.minNights ?? 1), maxNights: String(unit?.maxNights ?? 90),
    amenities: unit?.amenities ?? [], active: unit?.active ?? true,
  });
  const set = (k: keyof typeof f, v: unknown) => setF({ ...f, [k]: v });
  const { msg, busy, run } = usePlaceAction();
  const save = () => run(async () => {
    const body = { name: f.name, kind: f.kind, description: f.description, maxGuests: Number(f.maxGuests), beds: f.beds || null, sizeM2: f.sizeM2 ? Number(f.sizeM2) : null,
      quantity: Number(f.quantity), priceNightMinor: toMinor(Number(f.price), currency), stayFeeMinor: toMinor(Number(f.stayFee || 0), currency),
      minNights: Number(f.minNights), maxNights: Number(f.maxNights), amenities: f.amenities, active: f.active, sortOrder: unit?.sortOrder ?? 100 };
    if (unit) await api.put(`/me/place/manage/${establishmentId}/units/${unit.id}`, body);
    else await api.post(`/me/place/manage/${establishmentId}/units`, body);
    onDone();
  });
  const num = (k: keyof typeof f) => (ev: React.ChangeEvent<HTMLInputElement>) => set(k, ev.target.value.replace(/[^\d.]/g, ""));
  return (
    <div className="space-y-2.5 rounded-2xl border border-brand-200 bg-brand-50/40 p-3">
      <div className="grid gap-2 sm:grid-cols-2">
        <label className="block text-sm font-semibold">{l("Nom (ex. Chambre double)", "Name (e.g. Double room)")}<input className="input mt-1" value={f.name} onChange={(ev) => set("name", ev.target.value)} /></label>
        <label className="block text-sm font-semibold">{l("Type", "Type")}
          <select className="input mt-1" value={f.kind} onChange={(ev) => set("kind", ev.target.value)}>
            {Object.entries(UNIT_KINDS).map(([k, t]) => <option key={k} value={k}>{tx(lang, t)}</option>)}
          </select></label>
        <label className="block text-sm font-semibold">{l(`Prix par ${stayUnit(f.kind, 1, lang)} (${currency})`, `Price per ${stayUnit(f.kind, 1, lang)} (${currency})`)}<input className="input mt-1" inputMode="decimal" value={f.price} onChange={num("price")} /></label>
        <label className="block text-sm font-semibold">{l(`Frais par séjour (${currency})`, `Fee per stay (${currency})`)}<input className="input mt-1" inputMode="decimal" value={f.stayFee} onChange={num("stayFee")} /></label>
        <label className="block text-sm font-semibold">{l("Nombre de logements identiques", "Number of identical rooms")}<input className="input mt-1" inputMode="numeric" value={f.quantity} onChange={num("quantity")} /></label>
        <label className="block text-sm font-semibold">{l("Personnes au maximum", "Guests at most")}<input className="input mt-1" inputMode="numeric" value={f.maxGuests} onChange={num("maxGuests")} /></label>
        <label className="block text-sm font-semibold">{l("Lits", "Beds")}<input className="input mt-1" value={f.beds} onChange={(ev) => set("beds", ev.target.value)} /></label>
        <label className="block text-sm font-semibold">{l("Surface (m²)", "Size (m²)")}<input className="input mt-1" inputMode="numeric" value={f.sizeM2} onChange={num("sizeM2")} /></label>
        <label className="block text-sm font-semibold">{l(`${f.kind === "conference" ? "Jours" : "Nuits"} minimum`, `Minimum ${stayUnit(f.kind, 2, lang)}`)}<input className="input mt-1" inputMode="numeric" value={f.minNights} onChange={num("minNights")} /></label>
        <label className="block text-sm font-semibold">{l(`${f.kind === "conference" ? "Jours" : "Nuits"} maximum`, `Maximum ${stayUnit(f.kind, 2, lang)}`)}<input className="input mt-1" inputMode="numeric" value={f.maxNights} onChange={num("maxNights")} /></label>
      </div>
      <label className="block text-sm font-semibold">{l("Description", "Description")}<textarea className="input mt-1 min-h-20" value={f.description} onChange={(ev) => set("description", ev.target.value)} /></label>
      <div><p className="mb-1.5 text-sm font-semibold">{l("Équipements du logement", "Room amenities")}</p><AmenityPicker value={f.amenities} onChange={(v) => set("amenities", v)} /></div>
      <label className="flex items-center gap-2 text-sm font-semibold"><input type="checkbox" checked={f.active} onChange={(ev) => set("active", ev.target.checked)} />{l("Proposé à la réservation", "Open for booking")}</label>
      {msg && <Alert kind={msg.kind}>{msg.text}</Alert>}
      <div className="flex gap-2">
        <button type="button" className="btn-outline" onClick={onDone}>{l("Fermer", "Close")}</button>
        <button type="button" className="btn-primary" disabled={busy || f.name.trim().length < 2 || !Number(f.price)} onClick={save}>{l("Enregistrer", "Save")}</button>
      </div>
    </div>
  );
}

export function UnitsManager({ data, reload }: { data: ManagedData; reload: () => void }) {
  const { lang } = useI18n();
  const l = (fr: string, en: string) => (lang === "en" ? en : fr);
  const e = data.establishment;
  const [editing, setEditing] = useState<string | null>(null);
  const { msg, run } = usePlaceAction();
  const remove = (u: ManagedUnit) => {
    if (!confirm(l(`Retirer « ${u.name} » ?`, `Remove "${u.name}"?`))) return;
    run(async () => { await api.del(`/me/place/manage/${e.id}/units/${u.id}`); reload(); });
  };
  return (
    <div className="space-y-3">
      {msg && <Alert kind={msg.kind}>{msg.text}</Alert>}
      {data.units.map((u) => editing === u.id ? (
        <UnitForm key={u.id} establishmentId={e.id} currency={e.currency} unit={u} onDone={() => { setEditing(null); reload(); }} />
      ) : (
        <div key={u.id} className={`flex items-start justify-between gap-3 rounded-2xl border bg-white p-3 ${u.active ? "border-slate-200" : "border-dashed border-slate-300 opacity-70"}`}>
          <div className="min-w-0">
            <p className="font-bold">{u.name} <span className="text-sm font-normal text-slate-500">× {u.quantity}</span></p>
            <p className="text-sm text-slate-600">{formatMoney(u.priceNightMinor, e.currency, lang)} /{stayUnit(u.kind, 1, lang)} · {l(`${u.maxGuests} pers.`, `${u.maxGuests} guests`)}
              {u.minNights > 1 ? ` · ${u.minNights} ${stayUnit(u.kind, u.minNights, lang)} min.` : ""}{!u.active ? ` · ${l("fermé", "closed")}` : ""}</p>
          </div>
          <div className="flex shrink-0 gap-1">
            <button type="button" className="rounded-lg p-2 hover:bg-slate-100" onClick={() => setEditing(u.id)} aria-label={l("Modifier", "Edit")}><Pencil className="h-4 w-4" aria-hidden="true" /></button>
            <button type="button" className="rounded-lg p-2 text-red-700 hover:bg-red-50" onClick={() => remove(u)} aria-label={l("Retirer", "Remove")}><Trash2 className="h-4 w-4" aria-hidden="true" /></button>
          </div>
        </div>
      ))}
      {editing === "new" ? <UnitForm establishmentId={e.id} currency={e.currency} unit={null} onDone={() => { setEditing(null); reload(); }} />
        : <button type="button" className="btn-outline" onClick={() => setEditing("new")}><Plus className="h-4 w-4" aria-hidden="true" />{l("Ajouter une chambre ou un logement", "Add a room or a flat")}</button>}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Photos                                                              */
/* ------------------------------------------------------------------ */

export function PhotosManager({ data, reload, onApprove }: { data: ManagedData; reload: () => void; onApprove?: (photoId: string, status: "approved" | "rejected") => void }) {
  const { lang } = useI18n();
  const l = (fr: string, en: string) => (lang === "en" ? en : fr);
  const e = data.establishment;
  const input = useRef<HTMLInputElement>(null);
  const [target, setTarget] = useState<string>("");
  const { msg, busy, run } = usePlaceAction();
  const upload = (files: FileList | null) => run(async () => {
    for (const file of Array.from(files ?? [])) {
      const fd = new FormData();
      fd.set("file", await shrinkImage(file, 2000, 2000));
      await api.post(`/me/place/manage/${e.id}/photos${target ? `?unitId=${target}` : ""}`, fd);
    }
    reload();
  });
  const move = (list: ManagedPhoto[], i: number, dir: -1 | 1) => run(async () => {
    const ids = list.map((p) => p.id);
    const j = i + dir;
    if (j < 0 || j >= ids.length) return;
    [ids[i], ids[j]] = [ids[j], ids[i]];
    await api.post(`/me/place/manage/${e.id}/photos/order`, { ids });
    reload();
  });
  const del = (p: ManagedPhoto) => { if (confirm(l("Supprimer cette photo ?", "Delete this photo?"))) run(async () => { await api.del(`/me/place/manage/${e.id}/photos/${p.id}`); reload(); }); };
  const groups: [string | null, string][] = [[null, l("Établissement", "Property")], ...data.units.map((u) => [u.id, u.name] as [string, string])];
  const statusText: Record<string, string> = { pending: l("En attente de validation", "Waiting for approval"), approved: l("Visible", "Visible"), rejected: l("Refusée", "Rejected") };
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <select className="input max-w-xs" value={target} onChange={(ev) => setTarget(ev.target.value)} aria-label={l("Photos de", "Photos of")}>
          <option value="">{l("Photos de l'établissement", "Property photos")}</option>
          {data.units.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
        </select>
        <button type="button" className="btn-primary" disabled={busy} onClick={() => input.current?.click()}><ImagePlus className="h-4 w-4" aria-hidden="true" />{l("Ajouter des photos", "Add photos")}</button>
        <input ref={input} type="file" accept="image/jpeg,image/png,image/webp" multiple hidden onChange={(ev) => { upload(ev.target.files); ev.target.value = ""; }} />
      </div>
      {msg && <Alert kind={msg.kind}>{msg.text}</Alert>}
      {groups.map(([unitId, title]) => {
        const list = data.photos.filter((p) => p.unitId === unitId);
        if (!list.length) return null;
        return (
          <div key={unitId ?? "main"}>
            <p className="mb-2 text-sm font-bold">{title}</p>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {list.map((p, i) => (
                <figure key={p.id} className="overflow-hidden rounded-xl border border-slate-200 bg-white">
                  <img src={fileUrl(p.key)!} alt="" className="h-28 w-full object-cover" loading="lazy" />
                  <figcaption className="space-y-1 p-1.5">
                    <span className={`block text-[11px] font-bold ${p.status === "approved" ? "text-emerald-700" : p.status === "pending" ? "text-amber-700" : "text-red-700"}`}>{statusText[p.status]}</span>
                    <span className="flex justify-between">
                      <span className="flex">
                        <button type="button" className="rounded p-1 hover:bg-slate-100 disabled:opacity-30" disabled={i === 0} onClick={() => move(list, i, -1)} aria-label={l("Avant", "Earlier")}><ArrowUp className="h-3.5 w-3.5" aria-hidden="true" /></button>
                        <button type="button" className="rounded p-1 hover:bg-slate-100 disabled:opacity-30" disabled={i === list.length - 1} onClick={() => move(list, i, 1)} aria-label={l("Après", "Later")}><ArrowDown className="h-3.5 w-3.5" aria-hidden="true" /></button>
                      </span>
                      <button type="button" className="rounded p-1 text-red-700 hover:bg-red-50" onClick={() => del(p)} aria-label={l("Supprimer", "Delete")}><Trash2 className="h-3.5 w-3.5" aria-hidden="true" /></button>
                    </span>
                    {onApprove && p.status !== "approved" && <button type="button" className="w-full rounded bg-emerald-600 py-1 text-xs font-bold text-white" onClick={() => onApprove(p.id, "approved")}>Valider</button>}
                    {onApprove && p.status !== "rejected" && <button type="button" className="w-full rounded border border-red-300 py-1 text-xs font-bold text-red-700" onClick={() => onApprove(p.id, "rejected")}>Refuser</button>}
                  </figcaption>
                </figure>
              ))}
            </div>
          </div>
        );
      })}
      {data.photos.length === 0 && <p className="text-sm text-slate-600">{l("Pas encore de photo. Les photos mettent votre établissement en valeur.", "No photos yet. Photos show off your property.")}</p>}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Calendar, blocked dates and prices by period                        */
/* ------------------------------------------------------------------ */

interface CalDay { unitId: string; day: string; quantity: number; booked: number; blocked: number; priceMinor: number }

export function CalendarManager({ data, reload }: { data: ManagedData; reload: () => void }) {
  const { lang } = useI18n();
  const l = (fr: string, en: string) => (lang === "en" ? en : fr);
  const e = data.establishment;
  const units = data.units.filter((u) => u.active);
  const [from, setFrom] = useState(today());
  const [days, setDays] = useState<CalDay[] | null>(null);
  const [unit, setUnit] = useState(units[0]?.id ?? "");
  const [block, setBlock] = useState({ start: today(), end: addDays(today(), 1), quantity: "", reason: "" });
  const [rate, setRate] = useState({ start: today(), end: addDays(today(), 7), price: "", label: "" });
  const { msg, busy, run } = usePlaceAction();
  const load = () => api.get<{ days: CalDay[] }>(`/me/place/manage/${e.id}/calendar?from=${from}&days=28`).then((r) => setDays(r.days));
  useEffect(() => { load(); }, [from, data]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!units.length) return <p className="text-sm text-slate-600">{l("Ajoutez d'abord un logement.", "Add a room first.")}</p>;
  const mine = (days ?? []).filter((d) => d.unitId === unit);
  const u = units.find((x) => x.id === unit) ?? units[0];
  const addBlock = () => run(async () => {
    await api.post(`/me/place/manage/${e.id}/units/${u.id}/blocks`, { start: block.start, end: block.end, quantity: block.quantity ? Number(block.quantity) : undefined, reason: block.reason || undefined });
    reload();
  }, l("Dates bloquées.", "Dates blocked."));
  const addRate = () => run(async () => {
    await api.post(`/me/place/manage/${e.id}/units/${u.id}/rates`, { start: rate.start, end: rate.end, priceNightMinor: toMinor(Number(rate.price), e.currency), label: rate.label || undefined });
    reload();
  }, l("Tarif ajouté.", "Price added."));
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <select className="input max-w-xs" value={u.id} onChange={(ev) => setUnit(ev.target.value)}>{units.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select>
        <button type="button" className="btn-outline px-3" onClick={() => setFrom(addDays(from, -28))} disabled={from <= today()}>‹</button>
        <span className="text-sm font-semibold"><CalendarDays className="mr-1 inline h-4 w-4" aria-hidden="true" />{formatDay(from, lang)} → {formatDay(addDays(from, 27), lang)}</span>
        <button type="button" className="btn-outline px-3" onClick={() => setFrom(addDays(from, 28))}>›</button>
      </div>
      {!days ? <Spinner /> : (
        <div className="grid grid-cols-4 gap-1.5 sm:grid-cols-7">
          {mine.map((d) => {
            const free = d.quantity - d.booked - d.blocked;
            return (
              <div key={d.day} className={`rounded-lg border p-1.5 text-center text-xs ${free <= 0 ? "border-red-200 bg-red-50" : d.booked ? "border-gold-300 bg-gold-50" : "border-slate-200 bg-white"}`}>
                <div className="font-bold">{formatDay(d.day, lang)}</div>
                <div className="text-[11px] text-slate-600">{formatMoney(d.priceMinor, e.currency, lang)}</div>
                <div className="mt-0.5">{free <= 0 ? l("Complet", "Full") : l(`${free} libre${free > 1 ? "s" : ""}`, `${free} free`)}</div>
                {(d.booked > 0 || d.blocked > 0) && <div className="text-[10px] text-slate-500">{d.booked ? l(`${d.booked} rés.`, `${d.booked} bk.`) : ""}{d.blocked ? l(` ${d.blocked} bloq.`, ` ${d.blocked} bl.`) : ""}</div>}
              </div>
            );
          })}
        </div>
      )}
      {msg && <Alert kind={msg.kind}>{msg.text}</Alert>}
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-2 rounded-2xl border border-slate-200 bg-white p-3">
          <p className="flex items-center gap-1.5 font-bold"><Ban className="h-4 w-4" aria-hidden="true" />{l("Bloquer des dates", "Block dates")}</p>
          <div className="grid grid-cols-2 gap-2">
            <label className="text-xs font-semibold">{l("Du", "From")}<input type="date" className="input mt-1" value={block.start} min={today()} onChange={(ev) => setBlock({ ...block, start: ev.target.value })} /></label>
            <label className="text-xs font-semibold">{l("Au (exclu)", "To (excluded)")}<input type="date" className="input mt-1" value={block.end} min={addDays(block.start, 1)} onChange={(ev) => setBlock({ ...block, end: ev.target.value })} /></label>
          </div>
          <input className="input" inputMode="numeric" placeholder={l(`Nombre (tous les libres sur ${u.quantity})`, `How many (all free of ${u.quantity})`)} value={block.quantity} onChange={(ev) => setBlock({ ...block, quantity: ev.target.value.replace(/\D/g, "") })} />
          <input className="input" placeholder={l("Raison (facultatif)", "Reason (optional)")} value={block.reason} onChange={(ev) => setBlock({ ...block, reason: ev.target.value })} />
          <button type="button" className="btn-primary w-full" disabled={busy} onClick={addBlock}>{l("Bloquer", "Block")}</button>
          {data.blocks.filter((b) => b.unitId === u.id).map((b) => (
            <div key={b.id} className="flex items-center justify-between text-xs">
              <span>{formatDay(b.start, lang)} → {formatDay(b.end, lang)} · {b.quantity}{b.reason ? ` · ${b.reason}` : ""}</span>
              <button type="button" className="text-red-700" onClick={() => run(async () => { await api.del(`/me/place/manage/${e.id}/units/${u.id}/blocks/${b.id}`); reload(); })}>{l("Débloquer", "Unblock")}</button>
            </div>
          ))}
        </div>
        <div className="space-y-2 rounded-2xl border border-slate-200 bg-white p-3">
          <p className="font-bold">{l("Tarif sur une période", "Price for a period")}</p>
          <div className="grid grid-cols-2 gap-2">
            <label className="text-xs font-semibold">{l("Du", "From")}<input type="date" className="input mt-1" value={rate.start} onChange={(ev) => setRate({ ...rate, start: ev.target.value })} /></label>
            <label className="text-xs font-semibold">{l("Au (exclu)", "To (excluded)")}<input type="date" className="input mt-1" value={rate.end} min={addDays(rate.start, 1)} onChange={(ev) => setRate({ ...rate, end: ev.target.value })} /></label>
          </div>
          <input className="input" inputMode="decimal" placeholder={l(`Prix par nuit (${e.currency})`, `Price per night (${e.currency})`)} value={rate.price} onChange={(ev) => setRate({ ...rate, price: ev.target.value.replace(/[^\d.]/g, "") })} />
          <input className="input" placeholder={l("Nom (ex. Fêtes)", "Name (e.g. Holidays)")} value={rate.label} onChange={(ev) => setRate({ ...rate, label: ev.target.value })} />
          <button type="button" className="btn-primary w-full" disabled={busy || !Number(rate.price)} onClick={addRate}>{l("Ajouter le tarif", "Add the price")}</button>
          {data.rates.filter((r) => r.unitId === u.id).map((r) => (
            <div key={r.id} className="flex items-center justify-between text-xs">
              <span>{formatDay(r.start, lang)} → {formatDay(r.end, lang)} · {formatMoney(r.priceNightMinor, e.currency, lang)}{r.label ? ` · ${r.label}` : ""}</span>
              <button type="button" className="text-red-700" onClick={() => run(async () => { await api.del(`/me/place/manage/${e.id}/units/${u.id}/rates/${r.id}`); reload(); })}>{l("Retirer", "Remove")}</button>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
