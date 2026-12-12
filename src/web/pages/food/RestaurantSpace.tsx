import { useCallback, useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router";
import { Bike, Camera, Pencil, Plus, Trash2, X } from "lucide-react";
import { Alert, Field, Spinner } from "../../components/ui";
import { api, fileUrl, formatMoney } from "../../lib/api";
import { useI18n } from "../../lib/i18n";
import { L, useAction } from "../../lib/jobs";
import { foodStatusLabel, fromMinor, toMinorOrNull, type Dish, type FoodOrder } from "../../lib/business";
import { SectionHeader, Segmented } from "../business/Listings";

interface Settings { cuisine: string | null; isOpen: boolean; delivery: boolean; takeaway: boolean; prepMinutes: number }
interface SpaceData {
  profile: { id: string; kind: string; name: string; slug: string; published: boolean; verification: string; memberId: string | null; currency: string; logoKey: string | null; address: string | null; hasPosition: boolean } | null;
  wrongModel?: boolean;
  settings?: Settings;
  dishes?: Dish[];
  orders?: FoodOrder[];
}

const PREP = [15, 25, 35, 45];

/** Space of a restaurant (/pro/restaurant): orders received and the menu. */
export function RestaurantSpacePage() {
  const { lang } = useI18n();
  const l = L(lang);
  const [params, setParams] = useSearchParams();
  const tab = params.get("onglet") === "menu" ? "menu" : "commandes";
  const editing = params.get("plat");
  const [data, setData] = useState<SpaceData | null>(null);
  const [prep, setPrep] = useState<Record<string, number>>({});
  const { msg, busy, run } = useAction();
  const load = useCallback(() => api.get<SpaceData>("/me/restaurant").then(setData), []);
  useEffect(() => {
    load();
    const t = setInterval(load, 20000);
    return () => clearInterval(t);
  }, [load]);
  if (!data) return <Spinner />;
  if (!data.profile || data.wrongModel) {
    return (
      <div className="mx-auto max-w-2xl"><SectionHeader title="RESTAURANTS" back="/pro" />
        <div className="space-y-3 p-6 text-center">
          <p className="text-sm text-slate-600">{l("Cet espace est réservé aux restaurants.", "This space is for restaurants.")}</p>
          <Link to="/devenir-pro/inscription" className="btn-gold">{l("Inscrire mon restaurant", "Register my restaurant")}</Link>
        </div>
      </div>
    );
  }
  const p = data.profile;
  const s = data.settings!;
  const orders = data.orders ?? [];
  const pending = orders.filter((o) => o.status === "pending").length;
  const saveSettings = (next: Partial<Settings>) => run(() => api.put("/me/restaurant/settings", { ...s, ...next }).then(load));
  if (editing) {
    const dish = editing === "nouveau" ? null : data.dishes?.find((d) => d.id === editing) ?? null;
    return <DishEditor dish={dish} currency={p.currency} categories={[...new Set((data.dishes ?? []).map((d) => d.category))]} onClose={() => { setParams({ onglet: "menu" }); load(); }} />;
  }
  const active = orders.filter((o) => ["accepted", "ready", "picked_up"].includes(o.status));
  const done = orders.filter((o) => ["completed", "refused", "cancelled"].includes(o.status));
  return (
    <div className="mx-auto max-w-2xl pb-10">
      <SectionHeader title="RESTAURANTS" back="/pro" />
      <div className="flex items-center justify-between bg-brand-950 px-4 pb-5 pt-1 text-white">
        <div>
          <div className="font-display text-lg font-extrabold">{p.name}</div>
          <div className="text-[13px] text-brand-200">{[p.memberId, s.isOpen ? l("Ouvert", "Open") : l("Fermé", "Closed")].filter(Boolean).join(" · ")}</div>
        </div>
        <label className="flex items-center gap-2 text-sm font-semibold">
          <span className="sr-only">{l("Ouvert", "Open")}</span>
          <input type="checkbox" role="switch" className="h-7 w-12 accent-gold-500" checked={s.isOpen} disabled={busy} onChange={(e) => saveSettings({ isOpen: e.target.checked })} />
        </label>
      </div>
      <div className="space-y-3 p-4">
        {!p.published && <Alert kind="info">{l("Votre profil n'est pas encore publié : les clients ne voient pas encore votre restaurant.", "Your profile is not published yet: clients cannot see your restaurant yet.")} <Link to="/pro" className="font-semibold underline">{l("Espace pro", "Pro space")}</Link></Alert>}
        <Segmented items={[["commandes", `${l("Commandes", "Orders")}${pending ? ` (${pending})` : ""}`], ["menu", "Menu"]]} value={tab} onChange={(v) => setParams({ onglet: v })} />
        {msg && <Alert kind={msg.kind}>{msg.text}</Alert>}
        {tab === "commandes" ? (
          <>
            {orders.length === 0 && <p className="py-10 text-center text-sm text-slate-500">{l("Aucune commande pour le moment.", "No orders yet.")}</p>}
            {orders.filter((o) => o.status === "pending").map((o) => (
              <div key={o.id} className="space-y-2.5 rounded-2xl border-2 border-gold-500 bg-white p-3.5">
                <div className="flex justify-between"><span className="font-extrabold">{l("Nouvelle commande", "New order")} · n° {o.number}</span>
                  <span className="text-[13px] text-slate-600">{new Date(o.createdAt).toLocaleTimeString(lang === "en" ? "en-GB" : "fr-FR", { hour: "2-digit", minute: "2-digit" })}</span></div>
                <ul className="text-sm">{o.items.map((i, n) => <li key={n}>{i.quantity} × {i.name}{i.option ? ` (${i.option})` : ""}</li>)}</ul>
                {o.note && <p className="rounded-lg bg-slate-50 p-2 text-sm">{o.note}</p>}
                <div className="flex justify-between text-sm">
                  <span className="flex items-center gap-1 text-slate-600">{o.mode === "delivery" ? <><Bike className="h-3.5 w-3.5" aria-hidden="true" />{l("Livraison DELIVERY", "DELIVERY")}</> : l("À emporter", "Takeaway")} · {o.paymentMethod === "wallet" ? l("Portefeuille", "Wallet") : l("Espèces", "Cash")}</span>
                  <span className="font-extrabold">{formatMoney(o.subtotalMinor, o.currency, lang)}</span>
                </div>
                <div className="text-[13px] font-bold text-slate-600">{l("Prête dans", "Ready in")}</div>
                <div className="flex gap-2">
                  {PREP.map((m) => (
                    <button key={m} type="button" onClick={() => setPrep({ ...prep, [o.id]: m })}
                      className={`h-9 flex-1 rounded-full border text-sm font-semibold ${(prep[o.id] ?? s.prepMinutes) === m ? "border-brand-700 bg-brand-700 text-white" : "border-slate-300 bg-white"}`}>{m} min</button>
                  ))}
                </div>
                <div className="flex gap-2">
                  <button type="button" className="btn-primary h-12 flex-1" disabled={busy} onClick={() => run(() => api.post(`/me/restaurant/orders/${o.id}/accept`, { prepMinutes: prep[o.id] ?? s.prepMinutes }).then(load))}>{l("Accepter", "Accept")}</button>
                  <button type="button" className="btn-outline h-12 flex-1" disabled={busy} onClick={() => run(() => api.post(`/me/restaurant/orders/${o.id}/refuse`, {}).then(load))}>{l("Refuser", "Decline")}</button>
                </div>
              </div>
            ))}
            {active.length > 0 && <h2 className="pt-2 font-display font-extrabold">{l("En cours", "In progress")}</h2>}
            {active.map((o) => {
              const callAgain = o.mode === "delivery" && o.status === "ready" && (!o.rideId || o.rideStatus === "cancelled");
              return (
                <div key={o.id} className="space-y-2 rounded-2xl border border-slate-200 bg-white p-3.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold">n° {o.number} · {l(`${o.items.reduce((a, i) => a + i.quantity, 0)} article(s)`, `${o.items.reduce((a, i) => a + i.quantity, 0)} item(s)`)}</span>
                    <span className="rounded-full bg-amber-50 px-2.5 py-1 text-xs font-bold text-amber-800">{foodStatusLabel(o.status, o.mode, lang)}</span>
                  </div>
                  <div className="text-[13px] text-slate-600">{o.mode === "delivery" ? o.dropoffAddress : l("À emporter", "Takeaway")} · {o.clientName}</div>
                  {o.status === "accepted" && (
                    <button type="button" className="btn-gold h-12 w-full" disabled={busy} onClick={() => run(() => api.post(`/me/restaurant/orders/${o.id}/ready`).then(load))}>
                      {o.mode === "delivery" ? l("Prête : appeler un livreur", "Ready: call a rider") : l("Prête", "Ready")}
                    </button>
                  )}
                  {callAgain && (
                    <button type="button" className="btn-gold h-12 w-full" disabled={busy} onClick={() => run(() => api.post(`/me/restaurant/orders/${o.id}/ready`).then(load))}>{l("Appeler un autre livreur", "Call another rider")}</button>
                  )}
                  {o.mode === "takeaway" && (o.status === "accepted" || o.status === "ready") && (
                    <button type="button" className="btn-outline h-12 w-full" disabled={busy} onClick={() => run(() => api.post(`/me/restaurant/orders/${o.id}/handed-over`).then(load))}>{l("Remise au client", "Handed to the client")}</button>
                  )}
                </div>
              );
            })}
            {done.length > 0 && <h2 className="pt-2 font-display font-extrabold">{l("Terminées", "Finished")}</h2>}
            {done.map((o) => (
              <div key={o.id} className="flex justify-between rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm">
                <span>n° {o.number} · {formatMoney(o.subtotalMinor, o.currency, lang)}</span><span className="text-slate-600">{foodStatusLabel(o.status, o.mode, lang)}</span>
              </div>
            ))}
          </>
        ) : (
          <>
            <div className="space-y-3 rounded-2xl border border-slate-200 bg-white p-3.5">
              <Field label={l("Cuisine", "Cuisine")}>
                <input className="input" defaultValue={s.cuisine ?? ""} placeholder={l("Africain, grillades…", "African, grills…")}
                  onBlur={(e) => e.target.value !== (s.cuisine ?? "") && saveSettings({ cuisine: e.target.value })} />
              </Field>
              <div className="flex flex-wrap gap-4 text-sm font-semibold">
                <label className="flex items-center gap-2"><input type="checkbox" className="h-5 w-5 accent-brand-700" checked={s.delivery} onChange={(e) => saveSettings({ delivery: e.target.checked })} />{l("Livraison", "Delivery")}</label>
                <label className="flex items-center gap-2"><input type="checkbox" className="h-5 w-5 accent-brand-700" checked={s.takeaway} onChange={(e) => saveSettings({ takeaway: e.target.checked })} />{l("À emporter", "Takeaway")}</label>
              </div>
              {s.delivery && !p.hasPosition && <p className="text-[13px] text-amber-800">{l("Ajoutez la position du restaurant dans votre profil pro pour des livraisons précises.", "Add the restaurant's position in your pro profile for accurate deliveries.")}</p>}
            </div>
            {(data.dishes ?? []).length === 0 && <p className="py-6 text-center text-sm text-slate-500">{l("Aucun plat pour le moment.", "No dishes yet.")}</p>}
            <ul className="space-y-2">
              {(data.dishes ?? []).map((d) => (
                <li key={d.id} className="flex items-center gap-3 rounded-2xl border border-slate-200 bg-white p-2.5">
                  <div className="h-14 w-16 shrink-0 overflow-hidden rounded-xl bg-gold-100">{d.photoKey && <img src={fileUrl(d.photoKey)!} alt="" className="h-full w-full object-cover" />}</div>
                  <button type="button" className="min-w-0 flex-1 text-left" onClick={() => setParams({ onglet: "menu", plat: d.id })}>
                    <div className="truncate font-bold">{d.name}</div>
                    <div className="text-[13px] text-slate-600">{d.category} · {formatMoney(d.priceMinor, d.currency, lang)}</div>
                  </button>
                  <label className="flex flex-col items-center text-[11px] text-slate-600">
                    <input type="checkbox" role="switch" className="h-5 w-9 accent-brand-700" checked={!!d.available}
                      onChange={(e) => run(() => api.patch(`/me/restaurant/dishes/${d.id}/available`, { available: e.target.checked }).then(load))} />
                    {l("Dispo", "Avail.")}
                  </label>
                </li>
              ))}
            </ul>
            <button type="button" className="btn-gold h-12 w-full" onClick={() => setParams({ onglet: "menu", plat: "nouveau" })}><Plus className="h-4 w-4" aria-hidden="true" />{l("Nouveau plat", "New dish")}</button>
          </>
        )}
      </div>
    </div>
  );
}

function DishEditor({ dish, currency, categories, onClose }: { dish: Dish | null; currency: string; categories: string[]; onClose: () => void }) {
  const { lang } = useI18n();
  const l = L(lang);
  const { msg, busy, run } = useAction();
  const [id, setId] = useState(dish?.id ?? null);
  const [photoKey, setPhotoKey] = useState(dish?.photoKey ?? null);
  const [f, setF] = useState({
    name: dish?.name ?? "", category: dish?.category ?? categories[0] ?? l("Plats", "Dishes"), price: fromMinor(dish?.priceMinor, currency),
    description: dish?.description ?? "", available: dish?.available ?? true, delivery: dish?.delivery ?? true,
  });
  const [options, setOptions] = useState(dish?.options.map((o) => ({ name: o.name, extra: fromMinor(o.extraMinor, currency) })) ?? []);
  const [newCat, setNewCat] = useState("");
  const unit = currency === "XAF" || currency === "XOF" ? "FCFA" : currency;
  const cats = [...new Set([...categories, f.category, l("Plats", "Dishes"), l("Grillades", "Grills"), l("Boissons", "Drinks"), l("Desserts", "Desserts")])];
  const body = () => ({
    name: f.name, category: f.category, priceMinor: toMinorOrNull(f.price, currency), description: f.description || null,
    available: f.available, delivery: f.delivery,
    options: options.filter((o) => o.name.trim()).map((o) => ({ name: o.name.trim(), extraMinor: toMinorOrNull(o.extra, currency) ?? 0 })),
  });
  const save = async () => {
    if (id) await api.put(`/me/restaurant/dishes/${id}`, body());
    else {
      const r = await api.post<{ dish: { id: string } }>("/me/restaurant/dishes", body());
      setId(r.dish.id);
      return r.dish.id;
    }
    return id;
  };
  const upload = (file: File) => run(async () => {
    const target = await save();
    const fd = new FormData();
    fd.append("file", file);
    const r = await api.post<{ photoKey: string }>(`/me/restaurant/dishes/${target}/photo`, fd);
    setPhotoKey(r.photoKey);
  });
  return (
    <div className="mx-auto max-w-2xl pb-10">
      <SectionHeader title="RESTAURANTS" back="/pro/restaurant" />
      <div className="space-y-4 p-4">
        <div className="flex items-center justify-between">
          <h1 className="font-display text-2xl font-extrabold">{dish ? l("Modifier le plat", "Edit dish") : l("Nouveau plat", "New dish")}</h1>
          <button type="button" onClick={onClose} aria-label={l("Fermer", "Close")} className="flex h-10 w-10 items-center justify-center rounded-full bg-slate-100"><X className="h-5 w-5" aria-hidden="true" /></button>
        </div>
        <label className="relative block h-44 cursor-pointer overflow-hidden rounded-2xl border border-dashed border-brand-300 bg-gold-50">
          {photoKey && <img src={fileUrl(photoKey)!} alt="" className="h-full w-full object-cover" />}
          <span className="absolute bottom-2.5 right-2.5 flex h-11 w-11 items-center justify-center rounded-full bg-brand-700 text-white"><Camera className="h-5 w-5" aria-hidden="true" /></span>
          <span className="sr-only">{l("Photo du plat", "Dish photo")}</span>
          <input type="file" accept="image/jpeg,image/png,image/webp" className="hidden" onChange={(e) => { const file = e.target.files?.[0]; e.target.value = ""; if (file) upload(file); }} />
        </label>
        <Field label={l("Nom du plat", "Dish name")}><input className="input" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
        <div className="flex flex-wrap gap-2">
          {cats.map((c) => (
            <button key={c} type="button" onClick={() => setF({ ...f, category: c })} className={`h-9 rounded-full border px-3.5 text-sm font-semibold ${f.category === c ? "border-brand-700 bg-brand-700 text-white" : "border-slate-300 bg-white"}`}>{c}</button>
          ))}
          <span className="flex items-center gap-1">
            <input className="h-9 w-32 rounded-full border border-dashed border-brand-300 px-3 text-sm" value={newCat} onChange={(e) => setNewCat(e.target.value)} placeholder={l("+ Catégorie", "+ Category")} />
            {newCat.trim() && <button type="button" className="text-sm font-bold text-brand-700" onClick={() => { setF({ ...f, category: newCat.trim().slice(0, 40) }); setNewCat(""); }}>OK</button>}
          </span>
        </div>
        <Field label={`${l("Prix", "Price")} (${unit})`}><input className="input" inputMode="decimal" value={f.price} onChange={(e) => setF({ ...f, price: e.target.value })} /></Field>
        <Field label={l("Description", "Description")}><textarea className="input" rows={2} value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} /></Field>
        <div>
          <div className="mb-2 font-display font-extrabold">{l("Accompagnements", "Sides")}</div>
          <div className="space-y-2">
            {options.map((o, i) => (
              <div key={i} className="flex gap-2">
                <input className="input flex-1" value={o.name} onChange={(e) => setOptions(options.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))} placeholder={l("Plantain mûr", "Ripe plantain")} />
                <input className="input w-28" inputMode="decimal" value={o.extra} onChange={(e) => setOptions(options.map((x, j) => (j === i ? { ...x, extra: e.target.value } : x)))} placeholder={`+ ${unit}`} />
                <button type="button" aria-label={l("Retirer", "Remove")} className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-slate-100" onClick={() => setOptions(options.filter((_, j) => j !== i))}><Trash2 className="h-4 w-4" aria-hidden="true" /></button>
              </div>
            ))}
            <button type="button" className="text-sm font-bold text-brand-700" onClick={() => setOptions([...options, { name: "", extra: "" }])}>+ {l("Ajouter", "Add")}</button>
          </div>
        </div>
        <label className="flex min-h-11 items-center justify-between font-semibold">{l("Disponible aujourd'hui", "Available today")}<input type="checkbox" role="switch" className="h-6 w-11 accent-brand-700" checked={f.available} onChange={(e) => setF({ ...f, available: e.target.checked })} /></label>
        <label className="flex min-h-11 items-center justify-between font-semibold">{l("Livraison possible", "Can be delivered")}<input type="checkbox" role="switch" className="h-6 w-11 accent-brand-700" checked={f.delivery} onChange={(e) => setF({ ...f, delivery: e.target.checked })} /></label>
        {msg && <Alert kind={msg.kind}>{msg.text}</Alert>}
        <button type="button" className="btn-gold h-12 w-full" disabled={busy} onClick={() => run(async () => { await save(); onClose(); })}>
          <Pencil className="h-4 w-4" aria-hidden="true" />{dish ? l("Enregistrer", "Save") : l("Ajouter au menu", "Add to menu")}
        </button>
        {id && (
          <button type="button" className="w-full py-2 text-sm font-semibold text-red-700" disabled={busy}
            onClick={() => { if (window.confirm(l("Supprimer ce plat ?", "Delete this dish?"))) run(() => api.del(`/me/restaurant/dishes/${id}`).then(onClose)); }}>
            {l("Supprimer le plat", "Delete dish")}
          </button>
        )}
      </div>
    </div>
  );
}
