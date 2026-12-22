import { useCallback, useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router";
import { Alert, PageTitle, Spinner } from "../../components/ui";
import { api, fileUrl, formatMoney, toMinor } from "../../lib/api";
import { useAuth } from "../../lib/auth";
import { formatDate } from "../../lib/jobs";
import { useStoreAction } from "../../lib/store";
import { PanelChevron, ProPanel } from "./ProPanel";

interface SupplierRow {
  userId: string; nif: string; status: "active" | "suspended"; createdAt: string; name: string; memberId: string | null; phone: string | null; email: string | null;
  products: number; orders: number;
}
interface Variant { id: string; color: string | null; size: string | null; storage: string | null; ram: string | null; config: string | null; priceMinor: number }
interface HouseProduct {
  id: string; name: string; status: string; brand: string; category: string; currency: string; variants: Variant[];
  description: string; brandCode: string; categoryCode: string; warrantyMonths: number;
  suppliers: { userId: string; name: string; memberId: string | null; phone: string | null }[];
  photos: { id: string; objectKey: string; color: string | null }[];
}

const variantLabel = (v: Variant) => [v.color, v.size, v.storage, v.ram ? `${v.ram} RAM` : null, v.config].filter(Boolean).join(" · ") || "Modèle unique";

/** NOHIVO ADMIN > NOHIVO STORE > Fournisseurs : les fournisseurs et le catalogue que NOHIVO publie lui-même. */
export function AdminStoreSuppliers() {
  const [params, setParams] = useSearchParams();
  const tab = params.get("onglet") === "catalogue" ? "catalogue" : "fournisseurs";
  return (
    <div className="space-y-4">
      <PageTitle>NOHIVO STORE · Fournisseurs</PageTitle>
      <div className="flex gap-1.5">
        {([["fournisseurs", "Fournisseurs"], ["catalogue", "Catalogue NOHIVO"]] as const).map(([k, t]) => (
          <button key={k} className={`rounded-full px-3 py-1.5 text-sm font-semibold ${tab === k ? "bg-ink text-white" : "bg-slate-100 text-slate-700"}`}
            onClick={() => setParams(k === "catalogue" ? { onglet: k } : {})}>{t}</button>
        ))}
      </div>
      {tab === "fournisseurs" ? <SuppliersTab /> : <CatalogueTab />}
    </div>
  );
}

function SuppliersTab() {
  const { user } = useAuth();
  const canEdit = (user?.permissions ?? []).includes("store.sellers");
  const action = useStoreAction();
  const [rows, setRows] = useState<SupplierRow[] | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const load = useCallback(() => api.get<{ suppliers: SupplierRow[] }>("/admin/store/suppliers").then((d) => setRows(d.suppliers)).catch(() => setRows([])), []);
  useEffect(() => { load(); }, [load]);
  if (!rows) return <Spinner />;
  return (
    <div className="space-y-3">
      {action.msg && <Alert kind={action.msg.kind}>{action.msg.text}</Alert>}
      {rows.length === 0 ? <p className="card p-8 text-center text-slate-600">Aucun fournisseur pour l'instant.</p> : (
        <ul className="space-y-2">
          {rows.map((s) => (
            <li key={s.userId} className="card overflow-hidden p-0">
              <button type="button" className="flex w-full items-center justify-between gap-3 p-3 text-left hover:bg-brand-50" aria-expanded={openId === s.userId}
                onClick={() => setOpenId(openId === s.userId ? null : s.userId)}>
                <span className="min-w-0">
                  <span className="block font-semibold text-ink">{s.name || s.memberId}{s.status === "suspended" && <span className="ml-2 rounded-full bg-red-100 px-2 py-0.5 text-xs text-red-700">Suspendu</span>}</span>
                  <span className="block text-xs text-slate-500">{s.memberId} · NIF {s.nif} · depuis le {formatDate(s.createdAt, "fr")}</span>
                  <span className="block text-xs text-slate-500">{s.products} produit{s.products > 1 ? "s" : ""} coché{s.products > 1 ? "s" : ""} · {s.orders} commande{s.orders > 1 ? "s" : ""}</span>
                </span>
                <PanelChevron open={openId === s.userId} />
              </button>
              {openId === s.userId && canEdit && (
                <ProPanel kind="supplier" id={s.userId} pending={s.status === "suspended"} onChanged={load}
                  onApprove={() => api.put(`/admin/store/suppliers/${s.userId}/status`, { status: "active" })}>
                  {s.phone && <p className="text-sm">Téléphone : <a className="text-brand-700" href={`tel:${s.phone}`}>{s.phone}</a></p>}
                  {s.status === "suspended" && <p className="text-xs text-slate-500">Valider le remet en service.</p>}
                </ProPanel>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

const STORAGES = ["", "32GB", "64GB", "128GB", "256GB", "512GB", "1TB", "2TB"];
const RAMS = ["", "4GB", "6GB", "8GB", "12GB", "16GB", "24GB", "32GB"];
interface Options { categories: { code: string; name: string; parent: string | null }[]; brands: { code: string; name: string }[] }
interface VariantDraft { color: string; size: string; storage: string; ram: string; config: string; price: string }
const emptyVariant = (): VariantDraft => ({ color: "", size: "", storage: "", ram: "", config: "", price: "" });
const draftOf = (v: Variant, currency: string): VariantDraft => ({ color: v.color ?? "", size: v.size ?? "", storage: v.storage ?? "", ram: v.ram ?? "", config: v.config ?? "", price: String(["XAF", "XOF", "GNF", "RWF"].includes(currency) ? v.priceMinor : v.priceMinor / 100) });
const bodyOf = (v: VariantDraft, currency: string) => ({ color: v.color.trim(), size: v.size.trim(), storage: v.storage, ram: v.ram, config: v.config.trim(), priceMinor: toMinor(amountOf(v.price), currency) });
const amountOf = (v: string) => Number(v.replace(/\s/g, "").replace(",", "."));

function VariantFields({ v, onChange }: { v: VariantDraft; onChange: (v: VariantDraft) => void }) {
  return (
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
      <input className="input" placeholder="Couleur (ex. : Noir)" maxLength={40} value={v.color} onChange={(e) => onChange({ ...v, color: e.target.value })} aria-label="Couleur" />
      <input className="input" placeholder="Taille ou pointure" maxLength={20} value={v.size} onChange={(e) => onChange({ ...v, size: e.target.value })} aria-label="Taille ou pointure" />
      <select className="input" value={v.storage} onChange={(e) => onChange({ ...v, storage: e.target.value })} aria-label="Stockage">
        {STORAGES.map((x) => <option key={x} value={x}>{x || "Stockage"}</option>)}
      </select>
      <select className="input" value={v.ram} onChange={(e) => onChange({ ...v, ram: e.target.value })} aria-label="RAM">
        {RAMS.map((x) => <option key={x} value={x}>{x ? `${x} RAM` : "RAM"}</option>)}
      </select>
      <input className="input" placeholder="Modèle, autre précision" maxLength={120} value={v.config} onChange={(e) => onChange({ ...v, config: e.target.value })} />
      <input className="input" placeholder="Prix (FCFA)" inputMode="numeric" value={v.price} onChange={(e) => onChange({ ...v, price: e.target.value })} />
    </div>
  );
}

function AddProduct({ onDone }: { onDone: () => void }) {
  const action = useStoreAction();
  const [open, setOpen] = useState(false);
  const [opts, setOpts] = useState<Options | null>(null);
  const [f, setF] = useState({ categoryCode: "", brandCode: "", name: "", description: "", warrantyMonths: "12" });
  const [variants, setVariants] = useState<VariantDraft[]>([emptyVariant()]);
  const [photo, setPhoto] = useState<File | null>(null);
  useEffect(() => { if (open && !opts) api.get<Options>("/admin/store/suppliers/options").then(setOpts).catch(() => undefined); }, [open, opts]);
  if (!open) return <button className="btn-primary" onClick={() => setOpen(true)}>Ajouter un produit</button>;
  const parents = opts?.categories.filter((c) => !c.parent) ?? [];
  const ok = f.categoryCode && f.brandCode && f.name.trim().length >= 2 && variants.every((v) => amountOf(v.price) > 0);
  const submit = () => action.run(async () => {
    const r = await api.post<{ id: string }>("/admin/store/suppliers/products", {
      categoryCode: f.categoryCode, brandCode: f.brandCode, name: f.name.trim(), description: f.description.trim(), warrantyMonths: Number(f.warrantyMonths) || 0,
      variants: variants.map((v) => bodyOf(v, "XAF")),
    });
    if (photo) { const form = new FormData(); form.set("file", photo); await api.post(`/admin/store/suppliers/products/${r.id}/photos`, form); }
    setOpen(false); setF({ categoryCode: "", brandCode: "", name: "", description: "", warrantyMonths: "12" }); setVariants([emptyVariant()]); setPhoto(null);
    onDone();
  }, "Produit ajouté et en vente.");
  return (
    <section className="card space-y-3 p-4">
      <h2 className="font-display text-lg font-bold text-ink">Nouveau produit</h2>
      {action.msg && <Alert kind={action.msg.kind}>{action.msg.text}</Alert>}
      {!opts ? <Spinner /> : (
        <>
          <input className="input" placeholder="Nom (ex. : iPhone 17 Pro Max)" maxLength={160} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
          <div className="grid grid-cols-2 gap-2">
            <select className="input" value={f.categoryCode} onChange={(e) => setF({ ...f, categoryCode: e.target.value })}>
              <option value="">Catégorie</option>
              {parents.map((p) => (
                <optgroup key={p.code} label={p.name}>
                  <option value={p.code}>{p.name}</option>
                  {opts.categories.filter((c) => c.parent === p.code).map((c) => <option key={c.code} value={c.code}>{c.name}</option>)}
                </optgroup>
              ))}
            </select>
            <select className="input" value={f.brandCode} onChange={(e) => setF({ ...f, brandCode: e.target.value })}>
              <option value="">Marque</option>
              {opts.brands.map((b) => <option key={b.code} value={b.code}>{b.name}</option>)}
            </select>
          </div>
          <textarea className="input min-h-20" placeholder="Description (écran, puce, caméra…)" maxLength={6000} value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} />
          <label className="flex items-center gap-2 text-sm text-slate-700">Garantie (mois)
            <input className="input w-24" inputMode="numeric" value={f.warrantyMonths} onChange={(e) => setF({ ...f, warrantyMonths: e.target.value.replace(/\D/g, "") })} />
          </label>
          <div className="space-y-2">
            <p className="text-sm font-semibold text-ink">Versions et prix</p>
            {variants.map((v, i) => (
              <div key={i} className="space-y-1">
                <VariantFields v={v} onChange={(nv) => setVariants(variants.map((x, j) => (j === i ? nv : x)))} />
                {variants.length > 1 && <button className="text-xs text-red-700" onClick={() => setVariants(variants.filter((_, j) => j !== i))}>Retirer cette version</button>}
              </div>
            ))}
            <button className="text-sm font-semibold text-brand-700" onClick={() => setVariants([...variants, emptyVariant()])}>+ Une autre version</button>
          </div>
          <label className="block text-sm text-slate-700">Photo
            <input className="mt-1 block text-sm" type="file" accept="image/jpeg,image/png,image/webp" onChange={(e) => setPhoto(e.target.files?.[0] ?? null)} />
          </label>
          <div className="flex gap-2">
            <button className="btn-primary" disabled={action.busy || !ok} onClick={submit}>Publier</button>
            <button className="btn-outline" onClick={() => setOpen(false)}>Annuler</button>
          </div>
        </>
      )}
    </section>
  );
}

function CatalogueTab() {
  const { user } = useAuth();
  const canEdit = (user?.permissions ?? []).includes("store.products");
  const action = useStoreAction();
  const [rows, setRows] = useState<HouseProduct[] | null>(null);
  const [q, setQ] = useState("");
  const [edit, setEdit] = useState<{ id: string; value: string } | null>(null);
  const [adding, setAdding] = useState<{ productId: string; v: VariantDraft } | null>(null);
  const [editVariant, setEditVariant] = useState<{ id: string; v: VariantDraft } | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [photoColor, setPhotoColor] = useState<Record<string, string>>({});
  const load = useCallback(() => api.get<{ products: HouseProduct[] }>("/admin/store/suppliers/products").then((d) => setRows(d.products)).catch(() => setRows([])), []);
  useEffect(() => { load(); }, [load]);
  if (!rows) return <Spinner />;
  const term = q.trim().toLowerCase();
  const shown = term ? rows.filter((p) => `${p.name} ${p.brand} ${p.category}`.toLowerCase().includes(term)) : rows;
  const savePrice = (p: HouseProduct) => {
    if (!edit) return;
    const amount = amountOf(edit.value);
    if (!amount || amount <= 0) return;
    action.run(() => api.put(`/admin/store/suppliers/variants/${edit.id}/price`, { priceMinor: toMinor(amount, p.currency) }).then(() => { setEdit(null); return load(); }), "Prix modifié.");
  };
  const removeProduct = (p: HouseProduct) => {
    if (!window.confirm(`Supprimer « ${p.name} » du catalogue ? Les commandes déjà passées ne changent pas.`)) return;
    action.run(() => api.del(`/admin/store/suppliers/products/${p.id}`).then(load), "Produit supprimé du catalogue.");
  };
  const removeVariant = (v: Variant) => {
    if (!window.confirm(`Supprimer la version ${variantLabel(v)} ?`)) return;
    action.run(() => api.del(`/admin/store/suppliers/variants/${v.id}`).then(load), "Version supprimée.");
  };
  const addVariant = (p: HouseProduct) => {
    if (!adding) return;
    const amount = amountOf(adding.v.price);
    if (!amount || amount <= 0) return;
    action.run(() => api.post(`/admin/store/suppliers/products/${p.id}/variants`, bodyOf(adding.v, p.currency))
      .then(() => { setAdding(null); return load(); }), "Version ajoutée.");
  };
  const addPhoto = (p: HouseProduct, file: File | undefined) => {
    if (!file) return;
    const form = new FormData();
    form.set("file", file);
    const color = photoColor[p.id] ?? "";
    action.run(() => api.post(`/admin/store/suppliers/products/${p.id}/photos${color ? `?color=${encodeURIComponent(color)}` : ""}`, form).then(load), "Photo ajoutée.");
  };
  const saveVariant = (p: HouseProduct) => {
    if (!editVariant || !(amountOf(editVariant.v.price) > 0)) return;
    action.run(() => api.put(`/admin/store/suppliers/variants/${editVariant.id}`, bodyOf(editVariant.v, p.currency))
      .then(() => { setEditVariant(null); return load(); }), "Version modifiée.");
  };
  const setPhoto = (p: HouseProduct, photoId: string, body: { color?: string | null; first?: boolean }) =>
    action.run(() => api.put(`/admin/store/suppliers/products/${p.id}/photos/${photoId}`, body).then(load), body.first ? "Photo mise en premier." : "Couleur de la photo enregistrée.");
  const removePhoto = (p: HouseProduct, photoId: string) => {
    if (!window.confirm("Supprimer cette photo ?")) return;
    action.run(() => api.del(`/admin/store/suppliers/products/${p.id}/photos/${photoId}`).then(load), "Photo supprimée.");
  };
  return (
    <div className="space-y-3">
      <p className="text-sm text-slate-600">{rows.length} produits publiés par NOHIVO. Le fournisseur reçoit 90 % du prix, NOHIVO garde 10 %.</p>
      {canEdit && <AddProduct onDone={load} />}
      {action.msg && <Alert kind={action.msg.kind}>{action.msg.text}</Alert>}
      <input className="input" placeholder="Produit, marque, catégorie" value={q} onChange={(e) => setQ(e.target.value)} />
      <ul className="space-y-2">
        {shown.map((p) => (
          <li key={p.id} className="card space-y-2 p-3">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <Link to={`/admin/store/produits/${p.id}`} className="font-semibold text-ink">{p.name}</Link>
              <span className="text-xs text-slate-500">{p.category} · {p.brand}{p.status === "hidden" ? " · masqué" : ""}</span>
            </div>
            {editing === p.id && <EditProduct p={p} onDone={() => { setEditing(null); load(); }} />}
            <div className="flex flex-wrap items-center gap-2">
              {p.photos.map((ph, i) => {
                const colors = [...new Set(p.variants.map((v) => v.color).filter((c): c is string => !!c))];
                return (
                  <span key={ph.id} className="flex w-20 flex-col items-center gap-1">
                    <span className="relative">
                      <img src={fileUrl(ph.objectKey) ?? ""} alt="" className="h-16 w-16 rounded-lg object-cover" loading="lazy" />
                      {canEdit && p.photos.length > 1 && (
                        <button className="absolute -right-1 -top-1 rounded-full bg-white px-1.5 text-xs font-bold text-red-700 shadow" aria-label="Supprimer la photo" onClick={() => removePhoto(p, ph.id)}>×</button>
                      )}
                    </span>
                    {canEdit && colors.length > 0 ? (
                      <select className="w-full rounded border border-slate-200 bg-white px-1 py-0.5 text-[11px]" aria-label="Couleur de la photo" value={ph.color ?? ""}
                        onChange={(e) => setPhoto(p, ph.id, { color: e.target.value || null })}>
                        <option value="">Toutes</option>
                        {colors.map((c) => <option key={c} value={c}>{c}</option>)}
                      </select>
                    ) : ph.color ? <span className="text-[11px] text-slate-600">{ph.color}</span> : null}
                    {canEdit && i > 0 && <button className="text-[11px] font-semibold text-brand-700" onClick={() => setPhoto(p, ph.id, { first: true })}>En premier</button>}
                  </span>
                );
              })}
              {canEdit && (
                <span className="flex flex-col items-center gap-1">
                  <label className="flex h-16 w-16 cursor-pointer items-center justify-center rounded-lg border border-dashed border-slate-300 text-xl text-slate-400" aria-label="Ajouter une photo">
                    +<input type="file" accept="image/jpeg,image/png,image/webp" className="hidden" onChange={(e) => addPhoto(p, e.target.files?.[0])} />
                  </label>
                  {p.variants.some((v) => v.color) && (
                    <select className="w-20 rounded border border-slate-200 bg-white px-1 py-0.5 text-[11px]" aria-label="Couleur de la nouvelle photo" value={photoColor[p.id] ?? ""}
                      onChange={(e) => setPhotoColor({ ...photoColor, [p.id]: e.target.value })}>
                      <option value="">Toutes</option>
                      {[...new Set(p.variants.map((v) => v.color).filter((c): c is string => !!c))].map((c) => <option key={c} value={c}>{c}</option>)}
                    </select>
                  )}
                </span>
              )}
            </div>
            <ul className="divide-y divide-slate-100 text-sm">
              {p.variants.map((v) => (
                <li key={v.id} className="flex flex-wrap items-center justify-between gap-2 py-1.5">
                  {editVariant?.id === v.id ? (
                    <div className="w-full space-y-2">
                      <VariantFields v={editVariant.v} onChange={(nv) => setEditVariant({ id: v.id, v: nv })} />
                      <div className="flex gap-2">
                        <button className="btn-primary" disabled={action.busy || !(amountOf(editVariant.v.price) > 0)} onClick={() => saveVariant(p)}>Enregistrer</button>
                        <button className="btn-outline" onClick={() => setEditVariant(null)}>Annuler</button>
                      </div>
                    </div>
                  ) : <span className="text-slate-700">{variantLabel(v)}</span>}
                  {editVariant?.id === v.id ? null : edit?.id === v.id ? (
                    <span className="flex items-center gap-2">
                      <input className="input w-36" inputMode="numeric" value={edit.value} onChange={(e) => setEdit({ id: v.id, value: e.target.value })} autoFocus />
                      <button className="btn-primary" disabled={action.busy} onClick={() => savePrice(p)}>Enregistrer</button>
                      <button className="text-sm text-slate-500" onClick={() => setEdit(null)}>Annuler</button>
                    </span>
                  ) : (
                    <span className="flex items-center gap-3">
                      <span className="font-semibold">{formatMoney(v.priceMinor, p.currency, "fr")}</span>
                      {canEdit && <button className="text-sm font-semibold text-brand-700" onClick={() => setEdit({ id: v.id, value: String(v.priceMinor) })}>Prix</button>}
                      {canEdit && <button className="text-sm font-semibold text-brand-700" onClick={() => setEditVariant({ id: v.id, v: draftOf(v, p.currency) })}>Modifier</button>}
                      {canEdit && p.variants.length > 1 && <button className="text-sm text-red-700" onClick={() => removeVariant(v)}>Supprimer</button>}
                    </span>
                  )}
                </li>
              ))}
            </ul>
            {adding?.productId === p.id && (
              <div className="space-y-2">
                <VariantFields v={adding.v} onChange={(v) => setAdding({ productId: p.id, v })} />
                <div className="flex gap-2">
                  <button className="btn-primary" disabled={action.busy || !(amountOf(adding.v.price) > 0)} onClick={() => addVariant(p)}>Ajouter la version</button>
                  <button className="btn-outline" onClick={() => setAdding(null)}>Annuler</button>
                </div>
              </div>
            )}
            <p className="text-xs text-slate-500">
              {p.suppliers.length === 0 ? "Aucun fournisseur ne l'a coché." : `Fournisseurs : ${p.suppliers.map((s) => s.name || s.memberId).join(", ")}`}
            </p>
            {canEdit && (
              <div className="flex flex-wrap gap-3 text-sm">
                {adding?.productId !== p.id && <button className="font-semibold text-brand-700" onClick={() => setAdding({ productId: p.id, v: emptyVariant() })}>+ Une version</button>}
                {editing !== p.id && <button className="font-semibold text-brand-700" onClick={() => setEditing(p.id)}>Modifier le produit</button>}
                <button className="text-red-700" onClick={() => removeProduct(p)}>Supprimer le produit</button>
              </div>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Name, description, brand, category, warranty, on sale or hidden (Romaric, 2026-12-22 : « contrôle total … Description, changement de prix et tout »). */
function EditProduct({ p, onDone }: { p: HouseProduct; onDone: () => void }) {
  const action = useStoreAction();
  const [opts, setOpts] = useState<Options | null>(null);
  const [f, setF] = useState({ name: p.name, description: p.description, brandCode: p.brandCode, categoryCode: p.categoryCode, warrantyMonths: String(p.warrantyMonths), visible: p.status !== "hidden" });
  useEffect(() => { api.get<Options>("/admin/store/suppliers/options").then(setOpts).catch(() => undefined); }, []);
  if (!opts) return <Spinner />;
  const parents = opts.categories.filter((c) => !c.parent);
  const save = () => action.run(() => api.put(`/admin/store/suppliers/products/${p.id}`, {
    name: f.name.trim(), description: f.description.trim(), brandCode: f.brandCode, categoryCode: f.categoryCode,
    warrantyMonths: Number(f.warrantyMonths) || 0, visible: f.visible,
  }).then(onDone), "Produit modifié.");
  return (
    <div className="space-y-2 rounded-xl bg-slate-50 p-3">
      {action.msg && <Alert kind={action.msg.kind}>{action.msg.text}</Alert>}
      <input className="input" aria-label="Nom" maxLength={160} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
      <div className="grid grid-cols-2 gap-2">
        <select className="input" aria-label="Catégorie" value={f.categoryCode} onChange={(e) => setF({ ...f, categoryCode: e.target.value })}>
          {parents.map((c) => (
            <optgroup key={c.code} label={c.name}>
              <option value={c.code}>{c.name}</option>
              {opts.categories.filter((x) => x.parent === c.code).map((x) => <option key={x.code} value={x.code}>{x.name}</option>)}
            </optgroup>
          ))}
        </select>
        <select className="input" aria-label="Marque" value={f.brandCode} onChange={(e) => setF({ ...f, brandCode: e.target.value })}>
          {opts.brands.map((b) => <option key={b.code} value={b.code}>{b.name}</option>)}
        </select>
      </div>
      <textarea className="input min-h-24" aria-label="Description" maxLength={6000} value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} />
      <div className="flex flex-wrap items-center gap-4 text-sm text-slate-700">
        <label className="flex items-center gap-2">Garantie (mois)
          <input className="input w-20" inputMode="numeric" value={f.warrantyMonths} onChange={(e) => setF({ ...f, warrantyMonths: e.target.value.replace(/\D/g, "") })} />
        </label>
        <label className="flex items-center gap-2"><input type="checkbox" checked={f.visible} onChange={(e) => setF({ ...f, visible: e.target.checked })} />En vente</label>
      </div>
      <div className="flex gap-2">
        <button className="btn-primary" disabled={action.busy || f.name.trim().length < 2} onClick={save}>Enregistrer</button>
        <button className="btn-outline" onClick={onDone}>Annuler</button>
      </div>
    </div>
  );
}
