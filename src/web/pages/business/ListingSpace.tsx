import { useCallback, useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router";
import { Camera, Pencil, Plus, Send, Trash2, X } from "lucide-react";
import { Alert, Field, Spinner } from "../../components/ui";
import { api, fileUrl, formatMoney } from "../../lib/api";
import { useI18n } from "../../lib/i18n";
import { L, useAction } from "../../lib/jobs";
import {
  fromMinor, fuels, periodLabel, propertyOffers, propertyTypes, requestStatusLabel, statusLabel, statusStyle, toMinorOrNull,
  vehicleCategories, whatsappLink, type ListingRequest, type Property, type Vehicle,
} from "../../lib/business";
import { SectionHeader, Segmented } from "./Listings";
import { localeOf } from "../../lib/lang";

type Kind = "vehicle" | "property";
const API = { vehicle: "vehicles", property: "properties" } as const;
const MIN_PHOTOS = { vehicle: 3, property: 4 } as const;

interface SpaceData {
  profile: { id: string; kind: string; name: string; slug: string; published: boolean; verification: string; memberId: string | null; currency: string; logoKey: string | null; ratingAvg: number } | null;
  wrongModel?: boolean;
  listings: (Vehicle | Property)[];
  requests: ListingRequest[];
}

/** Space of a rental company (/pro/location) or a real estate agency (/pro/immobilier): requests and listings. */
export function ListingSpacePage({ kind }: { kind: Kind }) {
  const { lang } = useI18n();
  const l = L(lang);
  const [params, setParams] = useSearchParams();
  const tab = params.get("onglet") === "annonces" ? "annonces" : "demandes";
  const editing = params.get("annonce");
  const [data, setData] = useState<SpaceData | null>(null);
  const { msg, busy, run } = useAction();
  const load = useCallback(() => api.get<SpaceData>(`/me/listings/${API[kind]}`).then(setData), [kind]);
  useEffect(() => { load(); }, [load]);
  const title = kind === "vehicle" ? "CAR RENTAL" : "REAL ESTATE";
  if (!data) return <Spinner />;
  if (!data.profile || data.wrongModel) {
    return (
      <div className="mx-auto max-w-2xl"><SectionHeader title={title} back="/pro" />
        <div className="space-y-3 p-6 text-center">
          <p className="text-sm text-slate-600">{kind === "vehicle"
            ? l("Cet espace est réservé aux entreprises de location de véhicules.", "This space is for vehicle rental companies.")
            : l("Cet espace est réservé aux agences immobilières.", "This space is for real estate agencies.")}</p>
          <Link to="/devenir-pro/inscription" className="btn-gold">{l("Inscrire mon entreprise", "Register my company")}</Link>
        </div>
      </div>
    );
  }
  const p = data.profile;
  const pending = data.requests.filter((r) => r.status === "pending").length;
  const live = data.listings.filter((x) => x.status === "approved").length;
  if (editing) {
    const current = editing === "nouvelle" ? null : data.listings.find((x) => x.id === editing) ?? null;
    return <ListingEditor kind={kind} currency={p.currency} listing={current} onClose={() => { setParams({ onglet: "annonces" }); load(); }} onSaved={load} />;
  }
  return (
    <div className="mx-auto max-w-2xl pb-10">
      <SectionHeader title={title} back="/pro" />
      <div className="space-y-3.5 bg-brand-950 px-4 pb-5 pt-1 text-white">
        <div className="flex items-center gap-3">
          <div className="flex h-13 w-13 items-center justify-center overflow-hidden rounded-2xl bg-gradient-to-b from-gold-300 to-gold-500 font-display font-extrabold text-brand-950" style={{ width: 52, height: 52 }}>
            {p.logoKey ? <img src={fileUrl(p.logoKey)!} alt="" className="h-full w-full object-cover" /> : p.name.slice(0, 2).toUpperCase()}
          </div>
          <div>
            <div className="font-display text-lg font-extrabold">{p.name}</div>
            <div className="text-[13px] text-brand-200">{[p.memberId, p.verification === "approved" ? l("Vérifiée", "Verified") : l("Vérification en attente", "Verification pending")].filter(Boolean).join(" · ")}</div>
          </div>
        </div>
        <div className="flex gap-2">
          {[[String(live), l("en ligne", "live")], [String(pending), l("demandes", "requests")], [p.ratingAvg ? p.ratingAvg.toFixed(1) : "–", l("note", "rating")]].map(([n, t]) => (
            <div key={t} className="flex-1 rounded-xl bg-white/10 p-3"><div className="font-display text-2xl font-extrabold text-gold-300">{n}</div><div className="text-xs">{t}</div></div>
          ))}
        </div>
      </div>
      <div className="space-y-3 p-4">
        {!p.published && <Alert kind="info">{l("Votre profil n'est pas encore publié : vos annonces ne seront visibles qu'après sa publication.", "Your profile is not published yet: your listings show only once it is.")} <Link to="/pro" className="font-semibold underline">{l("Espace pro", "Pro space")}</Link></Alert>}
        <Segmented items={[["demandes", `${l("Demandes", "Requests")}${pending ? ` (${pending})` : ""}`], ["annonces", l("Mes annonces", "My listings")]]} value={tab} onChange={(v) => setParams({ onglet: v })} />
        {msg && <Alert kind={msg.kind}>{msg.text}</Alert>}
        {tab === "demandes" ? (
          data.requests.length === 0 ? <p className="py-10 text-center text-sm text-slate-500">{l("Aucune demande pour le moment.", "No requests yet.")}</p> : (
            <ul className="space-y-2.5">
              {data.requests.map((r) => {
                const wa = whatsappLink(r.clientPhone);
                return (
                  <li key={r.id} className={`space-y-2.5 rounded-2xl border bg-white p-3.5 ${r.status === "pending" ? "border-gold-400" : "border-slate-200"}`}>
                    <div className="flex justify-between gap-2"><span className="font-extrabold">{r.clientName}</span>
                      {r.totalMinor != null && r.currency ? <span className="font-extrabold text-brand-700">{formatMoney(r.totalMinor, r.currency, lang)}</span>
                        : <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-bold">{requestStatusLabel(r.status, lang)}</span>}</div>
                    <div className="text-sm text-slate-600">{r.listingName} · {r.kind === "vehicle"
                      ? `${r.startDate} → ${r.endDate}${r.withDriver ? l(" · avec chauffeur", " · with driver") : ""}`
                      : r.visitAt ? new Date(r.visitAt).toLocaleString(localeOf(lang)) : l("Visite", "Visit")}</div>
                    {r.message && <p className="text-sm">{r.message}</p>}
                    {r.status === "pending" ? (
                      <div className="flex gap-2">
                        <button type="button" className="btn-primary h-12 flex-1" disabled={busy} onClick={() => run(() => api.post(`/me/listings/${API[kind]}/requests/${r.id}/accept`).then(load))}>{l("Accepter", "Accept")}</button>
                        <button type="button" className="btn-outline h-12 flex-1" disabled={busy} onClick={() => run(() => api.post(`/me/listings/${API[kind]}/requests/${r.id}/decline`).then(load))}>{l("Refuser", "Decline")}</button>
                      </div>
                    ) : (
                      <div className="flex items-center justify-between gap-2 text-sm"><span className="text-slate-600">{requestStatusLabel(r.status, lang)}</span>
                        {r.status === "accepted" && wa && <a href={wa} target="_blank" rel="noreferrer" className="btn-primary">WhatsApp</a>}</div>
                    )}
                  </li>
                );
              })}
            </ul>
          )
        ) : (
          <>
            {data.listings.length === 0 && <p className="py-6 text-center text-sm text-slate-500">{l("Aucune annonce pour le moment.", "No listings yet.")}</p>}
            <ul className="space-y-2.5">
              {data.listings.map((x) => {
                const name = kind === "vehicle" ? `${(x as Vehicle).brand} ${(x as Vehicle).model} ${(x as Vehicle).year}` : (x as Property).title;
                const price = kind === "vehicle"
                  ? `${formatMoney((x as Vehicle).priceDayMinor, x.currency, lang)} ${l("/ jour", "/ day")}`
                  : `${formatMoney((x as Property).priceMinor, x.currency, lang)} ${periodLabel((x as Property).period, lang)}`;
                const photo = x.photos?.[0]?.objectKey;
                return (
                  <li key={x.id}>
                    <button type="button" onClick={() => setParams({ onglet: "annonces", annonce: x.id })} className="flex w-full items-center gap-3 rounded-2xl border border-slate-200 bg-white p-2.5 text-left">
                      <div className="h-13 w-16 shrink-0 overflow-hidden rounded-xl bg-slate-100" style={{ height: 52 }}>{photo && <img src={fileUrl(photo)!} alt="" className="h-full w-full object-cover" />}</div>
                      <div className="min-w-0 flex-1"><div className="truncate font-bold">{name}</div><div className="text-[13px] text-slate-600">{price}</div></div>
                      <span className={`shrink-0 rounded-full px-2.5 py-1 text-xs font-bold ${x.booked ? "bg-slate-100 text-slate-600" : statusStyle[x.status]}`}>
                        {x.booked && kind === "vehicle" ? l("Réservé", "Booked") : statusLabel(x.status, lang)}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
            <button type="button" className="btn-gold h-12 w-full" onClick={() => setParams({ onglet: "annonces", annonce: "nouvelle" })}><Plus className="h-4 w-4" aria-hidden="true" />{l("Nouvelle annonce", "New listing")}</button>
          </>
        )}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Listing form                                                        */
/* ------------------------------------------------------------------ */

function Pills({ items, value, onChange }: { items: readonly (readonly [string, string])[]; value: string; onChange: (v: string) => void }) {
  return (
    <div className="flex flex-wrap gap-2">
      {items.map(([k, label]) => (
        <button key={k} type="button" onClick={() => onChange(k)} className={`h-9 rounded-full border px-3.5 text-sm font-semibold ${value === k ? "border-brand-700 bg-brand-700 text-white" : "border-slate-300 bg-white"}`}>{label}</button>
      ))}
    </div>
  );
}
function Toggle({ label, checked, onChange }: { label: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="flex min-h-11 items-center justify-between gap-3 font-semibold">
      <span>{label}</span>
      <input type="checkbox" role="switch" className="h-6 w-11 accent-brand-700" checked={checked} onChange={(e) => onChange(e.target.checked)} />
    </label>
  );
}

function ListingEditor({ kind, currency, listing, onClose, onSaved }: { kind: Kind; currency: string; listing: Vehicle | Property | null; onClose: () => void; onSaved: () => void }) {
  const { lang } = useI18n();
  const l = L(lang);
  const { msg, setMsg, busy, run } = useAction();
  const [id, setId] = useState(listing?.id ?? null);
  const [photos, setPhotos] = useState(listing?.photos ?? []);
  const [status, setStatus] = useState(listing?.status ?? "draft");
  const v = kind === "vehicle" ? (listing as Vehicle | null) : null;
  const pr = kind === "property" ? (listing as Property | null) : null;
  const m = (x: number | null | undefined) => fromMinor(x ?? null, currency);
  const [f, setF] = useState({
    brand: v?.brand ?? "", model: v?.model ?? "", year: v ? String(v.year) : "", category: v?.category ?? "city",
    transmission: v?.transmission ?? "automatic", seats: v ? String(v.seats) : "5", fuel: v?.fuel ?? "petrol",
    airConditioning: v?.airConditioning ?? true, withDriver: v?.withDriver ?? false, priceDay: m(v?.priceDayMinor), priceWeek: m(v?.priceWeekMinor),
    priceMonth: m(v?.priceMonthMinor), driverDay: m(v?.driverDayMinor), deposit: m(v?.depositMinor), kmPerDay: v?.kmPerDay ? String(v.kmPerDay) : "",
    conditions: v?.conditions ?? "",
    offer: pr?.offer ?? "rent", type: pr?.type ?? "house", title: pr?.title ?? "", district: pr?.district ?? "", price: m(pr?.priceMinor),
    period: pr?.period ?? "month", bedrooms: pr?.bedrooms != null ? String(pr.bedrooms) : "", bathrooms: pr?.bathrooms != null ? String(pr.bathrooms) : "",
    surface: pr?.surfaceM2 != null ? String(pr.surfaceM2) : "", furnished: pr?.furnished ?? false, depositText: pr?.deposit ?? "", agencyFee: pr?.agencyFee ?? "",
    description: pr?.description ?? "", videoUrl: pr?.videoUrl ?? "",
  });
  const set = <K extends keyof typeof f>(k: K, val: (typeof f)[K]) => setF((x) => ({ ...x, [k]: val }));
  const int = (s: string) => (s.trim() === "" ? null : Math.round(Number(s)));
  const unit = currency === "XAF" || currency === "XOF" ? "FCFA" : currency;

  const body = () => kind === "vehicle"
    ? {
        brand: f.brand, model: f.model, year: int(f.year), category: f.category, transmission: f.transmission, seats: int(f.seats), fuel: f.fuel,
        airConditioning: f.airConditioning, withDriver: f.withDriver, priceDayMinor: toMinorOrNull(f.priceDay, currency),
        priceWeekMinor: toMinorOrNull(f.priceWeek, currency), priceMonthMinor: toMinorOrNull(f.priceMonth, currency),
        driverDayMinor: f.withDriver ? toMinorOrNull(f.driverDay, currency) : null, depositMinor: toMinorOrNull(f.deposit, currency),
        kmPerDay: int(f.kmPerDay), conditions: f.conditions || null,
      }
    : {
        offer: f.offer, type: f.type, title: f.title, district: f.district, priceMinor: toMinorOrNull(f.price, currency),
        period: f.offer === "sale" ? null : f.period, bedrooms: int(f.bedrooms), bathrooms: int(f.bathrooms), surfaceM2: int(f.surface),
        furnished: f.furnished, deposit: f.depositText || null, agencyFee: f.agencyFee || null, description: f.description, videoUrl: f.videoUrl || null,
      };

  const save = async (): Promise<string> => {
    let target = id;
    if (target) {
      await api.put(`/me/listings/${API[kind]}/${target}`, body());
      if (status !== "draft") setStatus("pending");
    } else {
      const r = await api.post<{ listing: { id: string } }>(`/me/listings/${API[kind]}`, body());
      target = r.listing.id;
      setId(target);
    }
    onSaved();
    return target;
  };
  const addPhoto = async (file: File) => {
    let target = id;
    if (!target) {
      const r = await api.post<{ listing: { id: string } }>(`/me/listings/${API[kind]}`, body());
      target = r.listing.id;
      setId(target);
    }
    const fd = new FormData();
    fd.append("file", file);
    const r = await api.post<{ photo: { id: string; objectKey: string } }>(`/me/listings/${API[kind]}/${target}/photos`, fd);
    setPhotos((ps) => [...ps, r.photo]);
    onSaved();
  };
  const submit = async () => {
    const target = await save();
    await api.post(`/me/listings/${API[kind]}/${target}/submit`);
    setStatus("pending");
    onSaved();
  };

  const money = (label: string, k: "priceDay" | "priceWeek" | "priceMonth" | "driverDay" | "deposit" | "price") => (
    <Field label={`${label} (${unit})`}><input className="input" inputMode="decimal" value={f[k]} onChange={(e) => set(k, e.target.value)} /></Field>
  );

  return (
    <div className="mx-auto max-w-2xl pb-10">
      <SectionHeader title={kind === "vehicle" ? "CAR RENTAL" : "REAL ESTATE"} back={kind === "vehicle" ? "/pro/location" : "/pro/immobilier"} />
      <div className="space-y-4 p-4">
        <div className="flex items-center justify-between">
          <h1 className="font-display text-2xl font-extrabold">{listing ? l("Modifier l'annonce", "Edit listing") : kind === "vehicle" ? l("Nouveau véhicule", "New vehicle") : l("Nouveau bien", "New property")}</h1>
          <button type="button" onClick={onClose} aria-label={l("Fermer", "Close")} className="flex h-10 w-10 items-center justify-center rounded-full bg-slate-100"><X className="h-5 w-5" aria-hidden="true" /></button>
        </div>
        <span className={`inline-block rounded-full px-2.5 py-1 text-xs font-bold ${statusStyle[status]}`}>{statusLabel(status, lang)}</span>
        {listing?.reviewNote && status === "rejected" && <Alert>{listing.reviewNote}</Alert>}

        {kind === "property" && (
          <>
            <Segmented items={propertyOffers(lang)} value={f.offer} onChange={(x) => set("offer", x as typeof f.offer)} />
            <Pills items={propertyTypes(lang)} value={f.type} onChange={(x) => set("type", x)} />
          </>
        )}

        <div>
          <div className="mb-2 flex justify-between font-display font-extrabold"><span>{l("Photos", "Photos")}</span><span className="text-[13px] font-semibold text-slate-600">{photos.length} / {MIN_PHOTOS[kind]} minimum</span></div>
          <div className="grid grid-cols-3 gap-2">
            {photos.map((ph) => (
              <div key={ph.id} className="relative aspect-square overflow-hidden rounded-xl bg-slate-100">
                <img src={fileUrl(ph.objectKey)!} alt="" className="h-full w-full object-cover" />
                <button type="button" aria-label={l("Supprimer la photo", "Delete photo")} className="absolute right-1 top-1 flex h-8 w-8 items-center justify-center rounded-full bg-black/60 text-white"
                  onClick={() => run(() => api.del(`/me/listings/${API[kind]}/${id}/photos/${ph.id}`).then(() => setPhotos((ps) => ps.filter((x) => x.id !== ph.id))))}>
                  <Trash2 className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
            ))}
            <label className="flex aspect-square cursor-pointer items-center justify-center rounded-xl border border-dashed border-brand-300 bg-white text-brand-700">
              <Camera className="h-6 w-6" aria-hidden="true" /><span className="sr-only">{l("Ajouter une photo", "Add a photo")}</span>
              <input type="file" accept="image/jpeg,image/png,image/webp" multiple className="hidden" onChange={(e) => {
                const files = [...(e.target.files ?? [])];
                e.target.value = "";
                run(async () => { for (const file of files) await addPhoto(file); });
              }} />
            </label>
          </div>
        </div>

        {kind === "vehicle" ? (
          <>
            <div className="grid grid-cols-2 gap-3">
              <Field label={l("Marque", "Make")}><input className="input" value={f.brand} onChange={(e) => set("brand", e.target.value)} /></Field>
              <Field label={l("Modèle", "Model")}><input className="input" value={f.model} onChange={(e) => set("model", e.target.value)} /></Field>
              <Field label={l("Année", "Year")}><input className="input" inputMode="numeric" value={f.year} onChange={(e) => set("year", e.target.value)} /></Field>
              <Field label={l("Places", "Seats")}><input className="input" inputMode="numeric" value={f.seats} onChange={(e) => set("seats", e.target.value)} /></Field>
            </div>
            <Pills items={vehicleCategories(lang)} value={f.category} onChange={(x) => set("category", x)} />
            <Segmented items={[["automatic", l("Automatique", "Automatic")], ["manual", l("Manuelle", "Manual")]]} value={f.transmission} onChange={(x) => set("transmission", x as typeof f.transmission)} />
            <Pills items={fuels(lang)} value={f.fuel} onChange={(x) => set("fuel", x)} />
            <Toggle label={l("Climatisation", "Air conditioning")} checked={f.airConditioning} onChange={(x) => set("airConditioning", x)} />
            <Toggle label={l("Avec chauffeur possible", "Driver available")} checked={f.withDriver} onChange={(x) => set("withDriver", x)} />
            <h2 className="font-display font-extrabold">{l("Tarifs", "Prices")}</h2>
            <div className="grid grid-cols-2 gap-3">
              {money(l("Jour", "Day"), "priceDay")}
              {money(l("Semaine", "Week"), "priceWeek")}
              {money(l("Mois", "Month"), "priceMonth")}
              {f.withDriver && money(l("Chauffeur / jour", "Driver / day"), "driverDay")}
              {money(l("Caution", "Deposit"), "deposit")}
              <Field label={l("Km / jour", "Km / day")}><input className="input" inputMode="numeric" value={f.kmPerDay} onChange={(e) => set("kmPerDay", e.target.value)} placeholder={l("Illimité", "Unlimited")} /></Field>
            </div>
            <Field label={l("Conditions", "Conditions")}><input className="input" value={f.conditions} onChange={(e) => set("conditions", e.target.value)} /></Field>
          </>
        ) : (
          <>
            <Field label={l("Titre", "Title")}><input className="input" value={f.title} onChange={(e) => set("title", e.target.value)} /></Field>
            <Field label={l("Quartier", "District")}><input className="input" value={f.district} onChange={(e) => set("district", e.target.value)} /></Field>
            <div className="grid grid-cols-2 gap-3">
              {money(l("Prix", "Price"), "price")}
              {f.offer !== "sale" && (
                <Field label={l("Par", "Per")}>
                  <select className="input" value={f.period} onChange={(e) => set("period", e.target.value as typeof f.period)}>
                    <option value="night">{l("nuit", "night")}</option><option value="week">{l("semaine", "week")}</option><option value="month">{l("mois", "month")}</option>
                  </select>
                </Field>
              )}
            </div>
            <div className="grid grid-cols-3 gap-3">
              <Field label={l("Chambres", "Bedrooms")}><input className="input" inputMode="numeric" value={f.bedrooms} onChange={(e) => set("bedrooms", e.target.value)} /></Field>
              <Field label={l("Sdb", "Baths")}><input className="input" inputMode="numeric" value={f.bathrooms} onChange={(e) => set("bathrooms", e.target.value)} /></Field>
              <Field label="m²"><input className="input" inputMode="numeric" value={f.surface} onChange={(e) => set("surface", e.target.value)} /></Field>
            </div>
            {f.type !== "land" && <Toggle label={l("Meublé", "Furnished")} checked={f.furnished} onChange={(x) => set("furnished", x)} />}
            <div className="grid grid-cols-2 gap-3">
              <Field label={l("Caution", "Deposit")}><input className="input" value={f.depositText} onChange={(e) => set("depositText", e.target.value)} placeholder={l("3 mois", "3 months")} /></Field>
              <Field label={l("Frais d'agence", "Agency fee")}><input className="input" value={f.agencyFee} onChange={(e) => set("agencyFee", e.target.value)} placeholder={l("1 mois", "1 month")} /></Field>
            </div>
            <Field label={l("Description", "Description")}><textarea className="input" rows={4} value={f.description} onChange={(e) => set("description", e.target.value)} /></Field>
            <Field label={l("Vidéo de visite (lien)", "Video tour (link)")}><input className="input" type="url" value={f.videoUrl} onChange={(e) => set("videoUrl", e.target.value)} /></Field>
          </>
        )}

        {msg && <Alert kind={msg.kind}>{msg.text}</Alert>}
        <div className="flex gap-2">
          <button type="button" className="btn-outline h-12 flex-1" disabled={busy} onClick={() => run(save, l("Enregistrée.", "Saved."))}><Pencil className="h-4 w-4" aria-hidden="true" />{l("Enregistrer", "Save")}</button>
          {(status === "draft" || status === "rejected") && (
            <button type="button" className="btn-gold h-12 flex-1" disabled={busy}
              onClick={() => {
                if (photos.length < MIN_PHOTOS[kind]) return setMsg({ kind: "error", text: l("Ajoutez au moins {0} photos.", "Add at least {0} photos.", [MIN_PHOTOS[kind]]) });
                run(submit, l("Envoyée pour vérification.", "Sent for review."));
              }}>
              <Send className="h-4 w-4" aria-hidden="true" />{l("Envoyer pour vérification", "Send for review")}
            </button>
          )}
        </div>
        {id && (
          <button type="button" className="w-full py-2 text-sm font-semibold text-red-700" disabled={busy}
            onClick={() => { if (window.confirm(l("Supprimer cette annonce ?", "Delete this listing?"))) run(() => api.del(`/me/listings/${API[kind]}/${id}`).then(onClose)); }}>
            {l("Supprimer l'annonce", "Delete listing")}
          </button>
        )}
      </div>
    </div>
  );
}
