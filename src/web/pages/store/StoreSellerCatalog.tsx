import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { AlertTriangle, ArrowLeft, ImagePlus, Plus, Star, Trash2 } from "lucide-react";
import { Alert, Field, Spinner } from "../../components/ui";
import { api, fileUrl, formatMoney, toMinor } from "../../lib/api";
import { useI18n } from "../../lib/i18n";
import { formatDateTime } from "../../lib/jobs";
import { useStoreAction } from "../../lib/store";
import { PRODUCT_STATUS_LABELS, catName, storageText, useStoreMeta, variantLabel, type ProductKind, type ProductStatus, type Variant } from "../../lib/storeCatalog";

function Section({ title, children, right }: { title: string; children: ReactNode; right?: ReactNode }) {
  return (
    <section className="card space-y-4 p-5">
      <div className="flex items-center justify-between gap-2"><h2 className="font-display text-lg font-bold text-ink">{title}</h2>{right}</div>
      {children}
    </section>
  );
}

export function ProductStatusChip({ status }: { status: ProductStatus }) {
  const { lang } = useI18n();
  const s = PRODUCT_STATUS_LABELS[status];
  return <span className={`inline-flex rounded-full px-2.5 py-1 text-xs font-bold ${s.tone}`}>{lang === "en" ? s.en : s.fr}</span>;
}

interface SellerRow {
  id: string; code: string; name: string; model: string; status: ProductStatus; category: string; brand: string; reviewNote: string | null;
  currency: string; views: number; photoKey: string | null; variants: number; priceMinor: number | null; onHand: number; reserved: number; lowVariants: number;
}

/** Seller's products: status, price, stock and stock alerts. */
export function StoreSellerProductsPage() {
  const { lang } = useI18n();
  const l = (fr: string, en: string) => (lang === "en" ? en : fr);
  const [d, setD] = useState<{ shop: { status: string; currency: string }; products: SellerRow[] } | null | false>(null);
  useEffect(() => { api.get<{ shop: { status: string; currency: string }; products: SellerRow[] }>("/me/store/catalog/products").then(setD).catch(() => setD(false)); }, []);
  if (d === null) return <Spinner />;
  if (d === false) return <p className="card p-8 text-center text-slate-600">{l("Votre boutique doit d'abord être acceptée.", "Your shop must be accepted first.")}</p>;
  const out = d.products.filter((p) => p.status === "approved" && p.onHand - p.reserved <= 0).length;
  const low = d.products.filter((p) => p.lowVariants > 0 && p.onHand - p.reserved > 0).length;
  const inStock = d.products.filter((p) => p.onHand - p.reserved > 0).length;
  return (
    <div className="mx-auto max-w-4xl space-y-5">
      <Link to="/store/boutique-vendeur" className="inline-flex items-center gap-1 text-sm font-semibold text-brand-700"><ArrowLeft className="h-4 w-4" aria-hidden="true" />{l("Espace vendeur", "Seller space")}</Link>
      <div className="flex items-center justify-between gap-3">
        <h1 className="font-display text-2xl font-bold text-ink">{l("Mes produits", "My products")}</h1>
        <Link to="/store/vendeur/produits/nouveau" className="btn-primary"><Plus className="h-4 w-4" aria-hidden="true" />{l("Ajouter", "Add")}</Link>
      </div>
      <div className="grid grid-cols-3 gap-3 text-center">
        <div className="card p-3"><p className="font-display text-2xl font-bold">{inStock}</p><p className="text-xs text-slate-500">{l("En stock", "In stock")}</p></div>
        <div className="card p-3"><p className="font-display text-2xl font-bold text-amber-700">{low}</p><p className="text-xs text-slate-500">{l("Stock faible", "Low stock")}</p></div>
        <div className="card p-3"><p className="font-display text-2xl font-bold text-red-700">{out}</p><p className="text-xs text-slate-500">{l("Rupture", "Out of stock")}</p></div>
      </div>
      {d.shop.status !== "active" && <Alert kind="info">{l("Vous pouvez préparer vos produits. Ils seront envoyés au contrôle une fois la boutique activée.", "You can prepare your products. They can be sent for checking once the shop is activated.")}</Alert>}
      {d.products.length === 0 ? <p className="card p-8 text-center text-slate-600">{l("Aucun produit pour l'instant.", "No product yet.")}</p> : (
        <ul className="space-y-2">
          {d.products.map((p) => (
            <li key={p.id}>
              <Link to={`/store/vendeur/produits/${p.id}`} className="card flex items-center gap-3 p-3">
                <span className="h-14 w-14 shrink-0 overflow-hidden rounded-xl bg-white">{p.photoKey && <img src={fileUrl(p.photoKey)!} alt="" className="h-full w-full object-contain" />}</span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-semibold text-ink">{p.name}</span>
                  <span className="block text-xs text-slate-500">{p.brand} · {p.code} · {p.priceMinor != null ? formatMoney(p.priceMinor, p.currency, lang) : "—"} · {l("stock", "stock")} {p.onHand - p.reserved}</span>
                  {p.lowVariants > 0 && <span className="flex items-center gap-1 text-xs font-semibold text-amber-700"><AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />{l("Stock faible", "Low stock")}</span>}
                </span>
                <ProductStatusChip status={p.status} />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

interface FullProduct {
  id: string; code: string; status: ProductStatus; categoryCode: string; subcategoryCode: string | null; brandCode: string; name: string; model: string;
  description: string; specs: Record<string, string | number>; boxContents: string | null; currency: string; warrantyMonths: number;
  warrantyType: "manufacturer" | "commercial"; warrantyProvider: string; warrantyTerms: string; warrantyExclusions: string | null;
  returnDays: number; returnPolicy: string; deliveryDaysMin: number; deliveryDaysMax: number; newConfirmed: boolean; reviewNote: string | null; views: number;
}
interface Detail {
  product: FullProduct; variants: Variant[]; photos: { id: string; objectKey: string }[];
  serials: { id: string; variantId: string; kind: "imei" | "serial"; value: string; status: string }[];
  movements: { id: string; variantId: string; kind: string; quantity: number; onHandAfter: number; reservedAfter: number; reason: string | null; createdAt: string }[];
  events: { id: string; fromStatus: string | null; toStatus: ProductStatus; note: string | null; createdAt: string }[];
  missing: string[];
}

const EMPTY = {
  categoryCode: "", subcategoryCode: "", brandCode: "", name: "", model: "", description: "", boxContents: "",
  warrantyMonths: "12", warrantyType: "manufacturer", warrantyProvider: "", warrantyTerms: "", warrantyExclusions: "",
  returnDays: "7", returnPolicy: "", deliveryDaysMin: "1", deliveryDaysMax: "3", newConfirmed: false,
};

/** Creating or editing a product: sheet, photos, variants with price and stock, serial numbers, sending to the check. */
export function StoreSellerProductPage() {
  const { productId } = useParams();
  const isNew = productId === "nouveau";
  const navigate = useNavigate();
  const { lang } = useI18n();
  const l = (fr: string, en: string) => (lang === "en" ? en : fr);
  const meta = useStoreMeta();
  const action = useStoreAction();
  const [d, setD] = useState<Detail | null>(null);
  const [f, setF] = useState(EMPTY);
  const [specs, setSpecs] = useState<Record<string, string>>({});
  const load = useCallback(() => {
    if (isNew) return Promise.resolve();
    return api.get<Detail>(`/me/store/catalog/products/${productId}`).then((r) => {
      setD(r);
      const p = r.product;
      setF({
        categoryCode: p.categoryCode, subcategoryCode: p.subcategoryCode ?? "", brandCode: p.brandCode, name: p.name, model: p.model,
        description: p.description, boxContents: p.boxContents ?? "", warrantyMonths: String(p.warrantyMonths), warrantyType: p.warrantyType,
        warrantyProvider: p.warrantyProvider, warrantyTerms: p.warrantyTerms, warrantyExclusions: p.warrantyExclusions ?? "",
        returnDays: String(p.returnDays), returnPolicy: p.returnPolicy, deliveryDaysMin: String(p.deliveryDaysMin), deliveryDaysMax: String(p.deliveryDaysMax),
        newConfirmed: p.newConfirmed,
      });
      setSpecs(Object.fromEntries(Object.entries(p.specs).map(([k, v]) => [k, String(v)])));
    });
  }, [isNew, productId]);
  useEffect(() => { load(); }, [load]);
  if (!meta || (!isNew && !d)) return <Spinner />;
  const mains = meta.categories.filter((c) => !c.parent);
  const kind = mains.find((c) => c.code === f.categoryCode)?.kind as ProductKind | undefined;
  const subs = meta.categories.filter((c) => c.parent === f.categoryCode);
  const fields = kind ? meta.specFields.filter((s) => s.in[kind]) : [];
  const set = (k: keyof typeof EMPTY) => (e: { target: { value: string } }) => setF((p) => ({ ...p, [k]: e.target.value }));
  const locked = d && (d.product.status === "suspended" || d.product.status === "hidden" || d.product.status === "archived");

  const save = (e: FormEvent) => {
    e.preventDefault();
    const body = {
      ...f, subcategoryCode: f.subcategoryCode || null, specs,
      warrantyMonths: Number(f.warrantyMonths), returnDays: Number(f.returnDays), deliveryDaysMin: Number(f.deliveryDaysMin), deliveryDaysMax: Number(f.deliveryDaysMax),
    };
    if (isNew) {
      action.run(() => api.post<{ id: string }>("/me/store/catalog/products", body).then((r) => navigate(`/store/vendeur/produits/${r.id}`, { replace: true })));
    } else {
      action.run(() => api.put(`/me/store/catalog/products/${productId}`, body).then(load),
        d?.product.status === "approved" ? l("Enregistré. Le produit repasse au contrôle avant de revenir en vente.", "Saved. The product goes back to the check before returning to sale.") : l("Enregistré.", "Saved."));
    }
  };

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <Link to="/store/vendeur/produits" className="inline-flex items-center gap-1 text-sm font-semibold text-brand-700"><ArrowLeft className="h-4 w-4" aria-hidden="true" />{l("Mes produits", "My products")}</Link>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="font-display text-2xl font-bold text-ink">{isNew ? l("Nouveau produit", "New product") : d!.product.name}</h1>
        {d && <ProductStatusChip status={d.product.status} />}
      </div>
      {d?.product.reviewNote && <Alert kind={d.product.status === "approved" ? "info" : "error"}>{d.product.reviewNote}</Alert>}
      {d?.product.status === "approved" && <Alert kind="info">{l("En vente. Toute modification de la fiche, des photos, des variantes ou des prix retire le produit de la vente jusqu'à la validation de NOHIVO. Le stock et les IMEI se mettent à jour sans contrôle.", "On sale. Any change to the sheet, photos, variants or prices takes the product off sale until NOHIVO approves it. Stock and IMEI update without a check.")}</Alert>}
      {d?.product.status === "pending" && <Alert kind="info">{l("En cours de contrôle par NOHIVO : le produit sera mis en ligne après validation.", "Being checked by NOHIVO: the product goes online once approved.")}</Alert>}

      <form onSubmit={save} className="space-y-5">
        <Section title={l("Produit", "Product")}>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label={l("Catégorie", "Category")}>
              <select className="input" required value={f.categoryCode} onChange={(e) => { setF((p) => ({ ...p, categoryCode: e.target.value, subcategoryCode: "" })); }} disabled={!!locked}>
                <option value="">—</option>
                {mains.map((c) => <option key={c.code} value={c.code}>{catName(c, lang)}</option>)}
              </select>
            </Field>
            <Field label={l("Sous-catégorie", "Sub-category")}>
              <select className="input" value={f.subcategoryCode} onChange={set("subcategoryCode")} disabled={!subs.length || !!locked}>
                <option value="">—</option>
                {subs.map((c) => <option key={c.code} value={c.code}>{catName(c, lang)}</option>)}
              </select>
            </Field>
            <Field label={l("Marque", "Brand")}>
              <select className="input" required value={f.brandCode} onChange={set("brandCode")} disabled={!!locked}>
                <option value="">—</option>
                {meta.brands.map((b) => <option key={b.code} value={b.code}>{b.name}</option>)}
              </select>
            </Field>
            <Field label={l("Modèle exact", "Exact model")}><input className="input" required value={f.model} onChange={set("model")} maxLength={120} disabled={!!locked} /></Field>
          </div>
          <Field label={l("Nom commercial", "Commercial name")}><input className="input" required value={f.name} onChange={set("name")} maxLength={160} placeholder="iPhone 16 Pro" disabled={!!locked} /></Field>
          <Field label={l("Description complète", "Full description")}><textarea className="input min-h-28" required minLength={20} value={f.description} onChange={set("description")} maxLength={6000} disabled={!!locked} /></Field>
          <Field label={l("Contenu de la boîte", "In the box")}><input className="input" value={f.boxContents} onChange={set("boxContents")} maxLength={1000} disabled={!!locked} /></Field>
        </Section>

        {fields.length > 0 && (
          <Section title={l("Caractéristiques techniques", "Technical specifications")}>
            <div className="grid gap-3 sm:grid-cols-2">
              {fields.map((s) => (
                <Field key={s.key} label={`${lang === "en" ? s.en : s.fr}${s.unit ? ` (${s.unit})` : ""}${s.in[kind!] === "required" ? " *" : ""}`}>
                  {s.type === "choice" ? (
                    <select className="input" value={specs[s.key] ?? ""} onChange={(e) => setSpecs((p) => ({ ...p, [s.key]: e.target.value }))} disabled={!!locked}>
                      <option value="">—</option>
                      {s.options!.map((o) => <option key={o} value={o}>{o}</option>)}
                    </select>
                  ) : (
                    <input className="input" inputMode={s.type === "number" ? "decimal" : undefined} value={specs[s.key] ?? ""} disabled={!!locked}
                      onChange={(e) => setSpecs((p) => ({ ...p, [s.key]: e.target.value }))} maxLength={s.max && s.type === "text" ? s.max : 20} />
                  )}
                </Field>
              ))}
            </div>
          </Section>
        )}

        <Section title={l("Garantie, livraison et retours", "Warranty, delivery and returns")}>
          <div className="grid gap-3 sm:grid-cols-3">
            <Field label={l("Garantie (mois, 12 minimum)", "Warranty (months, 12 minimum)")}><input className="input" type="number" min={12} max={120} required value={f.warrantyMonths} onChange={set("warrantyMonths")} disabled={!!locked} /></Field>
            <Field label={l("Type de garantie", "Warranty type")}>
              <select className="input" value={f.warrantyType} onChange={set("warrantyType")} disabled={!!locked}>
                <option value="manufacturer">{l("Constructeur", "Manufacturer")}</option>
                <option value="commercial">{l("Commerciale", "Commercial")}</option>
              </select>
            </Field>
            <Field label={l("Fournisseur de la garantie", "Warranty provider")}><input className="input" required value={f.warrantyProvider} onChange={set("warrantyProvider")} maxLength={160} disabled={!!locked} /></Field>
          </div>
          <Field label={l("Conditions de prise en charge", "Coverage terms")}><textarea className="input min-h-20" required minLength={10} value={f.warrantyTerms} onChange={set("warrantyTerms")} maxLength={4000} disabled={!!locked} /></Field>
          <Field label={l("Exclusions", "Exclusions")}><textarea className="input min-h-16" value={f.warrantyExclusions} onChange={set("warrantyExclusions")} maxLength={2000} disabled={!!locked} /></Field>
          <div className="grid gap-3 sm:grid-cols-3">
            <Field label={l("Délai de retour (jours)", "Return period (days)")}><input className="input" type="number" min={0} max={60} required value={f.returnDays} onChange={set("returnDays")} disabled={!!locked} /></Field>
            <Field label={l("Livraison min. (jours)", "Delivery min. (days)")}><input className="input" type="number" min={0} max={60} required value={f.deliveryDaysMin} onChange={set("deliveryDaysMin")} disabled={!!locked} /></Field>
            <Field label={l("Livraison max. (jours)", "Delivery max. (days)")}><input className="input" type="number" min={0} max={90} required value={f.deliveryDaysMax} onChange={set("deliveryDaysMax")} disabled={!!locked} /></Field>
          </div>
          <Field label={l("Politique de retour", "Return policy")}><textarea className="input min-h-20" required minLength={10} value={f.returnPolicy} onChange={set("returnPolicy")} maxLength={4000} disabled={!!locked} /></Field>
          <label className="flex items-start gap-2 text-sm font-semibold text-ink">
            <input type="checkbox" className="mt-1" checked={f.newConfirmed} onChange={(e) => setF((p) => ({ ...p, newConfirmed: e.target.checked }))} disabled={!!locked} />
            {l("Je confirme que ce produit est neuf, authentique, de provenance vérifiable, et ni d'occasion, ni reconditionné.", "I confirm this product is new, authentic, of verifiable origin, and neither used nor refurbished.")}
          </label>
        </Section>
        {action.msg && <Alert kind={action.msg.kind}>{action.msg.text}</Alert>}
        {!locked && <button className="btn-primary w-full" disabled={action.busy}>{isNew ? l("Créer le produit", "Create the product") : l("Enregistrer", "Save")}</button>}
      </form>

      {d && <Photos d={d} onChange={load} locked={!!locked} />}
      {d && <Variants d={d} onChange={load} locked={!!locked} />}
      {d && (d.product.status === "draft" || d.product.status === "rejected") && <Submit d={d} onDone={load} />}
      {d && (
        <Section title={l("Historique", "History")}>
          <ol className="space-y-1 text-sm">
            {d.events.map((e) => (
              <li key={e.id} className="flex flex-wrap gap-2">
                <span className="text-xs text-slate-500">{formatDateTime(e.createdAt, lang)}</span>
                <span className="font-semibold">{PRODUCT_STATUS_LABELS[e.toStatus][lang === "en" ? "en" : "fr"]}</span>
                {e.note && <span className="text-slate-600">{e.note}</span>}
              </li>
            ))}
          </ol>
          {d.product.status !== "archived" && d.product.status !== "suspended" && (
            <button className="btn-outline text-red-700" onClick={() => action.run(() => api.post(`/me/store/catalog/products/${d.product.id}/archive`).then(() => navigate("/store/vendeur/produits")))}>
              {l("Retirer de la vente (archiver)", "Remove from sale (archive)")}
            </button>
          )}
        </Section>
      )}
    </div>
  );
}

function Photos({ d, onChange, locked }: { d: Detail; onChange: () => void; locked: boolean }) {
  const { lang } = useI18n();
  const l = (fr: string, en: string) => (lang === "en" ? en : fr);
  const action = useStoreAction();
  const upload = (files: FileList | null) => {
    if (!files?.length) return;
    action.run(async () => {
      for (const file of Array.from(files)) {
        const form = new FormData();
        form.set("file", file);
        await api.post(`/me/store/catalog/products/${d.product.id}/photos`, form);
      }
      onChange();
    });
  };
  return (
    <Section title={l("Photos haute résolution", "High-resolution photos")} right={!locked && (
      <label className="btn-outline cursor-pointer px-3 py-1.5 text-sm"><ImagePlus className="h-4 w-4" aria-hidden="true" />{l("Ajouter", "Add")}
        <input type="file" accept="image/jpeg,image/png,image/webp" multiple className="hidden" onChange={(e) => { upload(e.target.files); e.target.value = ""; }} />
      </label>
    )}>
      {action.msg && <Alert kind={action.msg.kind}>{action.msg.text}</Alert>}
      {d.photos.length === 0 ? <p className="text-sm text-slate-500">{l("Aucune photo.", "No photo.")}</p> : (
        <div className="grid grid-cols-3 gap-2 sm:grid-cols-5">
          {d.photos.map((ph, i) => (
            <div key={ph.id} className="relative aspect-square overflow-hidden rounded-xl border border-slate-200 bg-white">
              <img src={fileUrl(ph.objectKey)!} alt="" className="h-full w-full object-contain" />
              {!locked && (
                <div className="absolute inset-x-0 bottom-0 flex justify-between bg-black/50 p-1">
                  <button className="rounded p-1 text-white" aria-label={l("Mettre en premier", "Make first")} disabled={i === 0}
                    onClick={() => action.run(() => api.post(`/me/store/catalog/products/${d.product.id}/photos/${ph.id}/first`).then(onChange))}>
                    <Star className={`h-4 w-4 ${i === 0 ? "fill-gold-300 text-gold-300" : ""}`} aria-hidden="true" />
                  </button>
                  <button className="rounded p-1 text-white" aria-label={l("Supprimer", "Delete")}
                    onClick={() => action.run(() => api.del(`/me/store/catalog/products/${d.product.id}/photos/${ph.id}`).then(onChange))}>
                    <Trash2 className="h-4 w-4" aria-hidden="true" />
                  </button>
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </Section>
  );
}

function Variants({ d, onChange, locked }: { d: Detail; onChange: () => void; locked: boolean }) {
  const { lang } = useI18n();
  const l = (fr: string, en: string) => (lang === "en" ? en : fr);
  const meta = useStoreMeta();
  const action = useStoreAction();
  const cur = d.product.currency;
  // Bags and shoes: colour and size only, no storage, memory or configuration.
  const fashion = meta?.categories.find((c) => c.code === d.product.categoryCode)?.kind === "fashion";
  const blank = { color: "", storage: "", ram: "", size: "", config: "", price: "", lowStockThreshold: "2" };
  const [nv, setNv] = useState(blank);
  const add = (e: FormEvent) => {
    e.preventDefault();
    action.run(() => api.post(`/me/store/catalog/products/${d.product.id}/variants`, {
      color: nv.color, storage: nv.storage || null, ram: nv.ram || null, size: nv.size, config: nv.config,
      priceMinor: toMinor(Number(nv.price.replace(",", ".")), cur), lowStockThreshold: Number(nv.lowStockThreshold) || 0,
    }).then(() => { setNv(blank); onChange(); }));
  };
  return (
    <Section title={l("Variantes, prix et stock", "Variants, price and stock")}>
      {action.msg && <Alert kind={action.msg.kind}>{action.msg.text}</Alert>}
      <div className="space-y-3">
        {d.variants.map((v) => <VariantRow key={v.id} v={v} d={d} onChange={onChange} locked={locked} />)}
      </div>
      {!locked && (
        <form onSubmit={add} className="space-y-3 rounded-2xl border border-dashed border-slate-300 p-4">
          <p className="text-sm font-semibold text-ink">{l("Nouvelle variante", "New variant")}</p>
          <div className="grid gap-2 sm:grid-cols-3">
            <Field label={l("Couleur", "Colour")}><input className="input" value={nv.color} onChange={(e) => setNv({ ...nv, color: e.target.value })} maxLength={40} /></Field>
            {!fashion && (
              <Field label={l("Stockage", "Storage")}>
                <select className="input" value={nv.storage} onChange={(e) => setNv({ ...nv, storage: e.target.value })}>
                  <option value="">—</option>{(meta?.storageOptions ?? []).map((s) => <option key={s} value={s}>{storageText(s, lang)}</option>)}
                </select>
              </Field>
            )}
            {!fashion && (
              <Field label="RAM">
                <select className="input" value={nv.ram} onChange={(e) => setNv({ ...nv, ram: e.target.value })}>
                  <option value="">—</option>{(meta?.ramOptions ?? []).map((s) => <option key={s} value={s}>{storageText(s, lang)}</option>)}
                </select>
              </Field>
            )}
            <Field label={fashion ? l("Taille ou pointure", "Size") : l("Taille", "Size")}><input className="input" value={nv.size} onChange={(e) => setNv({ ...nv, size: e.target.value })} maxLength={20} /></Field>
            {!fashion && <Field label={l("Configuration", "Configuration")}><input className="input" value={nv.config} onChange={(e) => setNv({ ...nv, config: e.target.value })} maxLength={120} /></Field>}
            <Field label={`${l("Prix", "Price")} (${cur === "XAF" || cur === "XOF" ? "FCFA" : cur})`}><input className="input" inputMode="decimal" required value={nv.price} onChange={(e) => setNv({ ...nv, price: e.target.value })} /></Field>
          </div>
          <button className="btn-outline" disabled={action.busy}><Plus className="h-4 w-4" aria-hidden="true" />{l("Ajouter la variante", "Add the variant")}</button>
        </form>
      )}
    </Section>
  );
}

function VariantRow({ v, d, onChange, locked }: { v: Variant; d: Detail; onChange: () => void; locked: boolean }) {
  const { lang } = useI18n();
  const l = (fr: string, en: string) => (lang === "en" ? en : fr);
  const action = useStoreAction();
  const cur = d.product.currency;
  const [price, setPrice] = useState("");
  const [qty, setQty] = useState("");
  const [reason, setReason] = useState("");
  const [serialKind, setSerialKind] = useState<"imei" | "serial">("imei");
  const [serialText, setSerialText] = useState("");
  const [open, setOpen] = useState(false);
  const available = (v.onHand ?? 0) - (v.reserved ?? 0);
  const serials = d.serials.filter((s) => s.variantId === v.id);
  const moves = d.movements.filter((m) => m.variantId === v.id).slice(0, 10);
  const stock = (kind: "in" | "out" | "adjust") => action.run(() => api.post(`/me/store/catalog/variants/${v.id}/stock`, { kind, quantity: Number(qty) || 0, reason: reason || undefined })
    .then(() => { setQty(""); setReason(""); onChange(); }));
  const update = (patch: Partial<{ priceMinor: number; active: boolean }>) => action.run(() => api.put(`/me/store/catalog/variants/${v.id}`, {
    sku: v.sku ?? "", color: v.color ?? "", storage: v.storage, ram: v.ram, size: v.size ?? "", config: v.config ?? "",
    priceMinor: v.priceMinor, lowStockThreshold: v.lowStockThreshold ?? 2, active: v.active ?? true, ...patch,
  }).then(() => { setPrice(""); onChange(); }));
  const addSerials = () => action.run(() => api.post(`/me/store/catalog/variants/${v.id}/serials`, {
    kind: serialKind, values: serialText.split(/[\s,;]+/).filter(Boolean),
  }).then(() => { setSerialText(""); onChange(); }));
  return (
    <div className={`rounded-2xl border p-4 ${v.active ? "border-slate-200" : "border-slate-200 opacity-60"}`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="font-semibold text-ink">{variantLabel(v, lang)}</p>
          <p className="text-sm text-slate-600">{formatMoney(v.priceMinor, cur, lang)} · {l("disponible", "available")} <strong className={available <= (v.lowStockThreshold ?? 0) ? "text-amber-700" : "text-ink"}>{available}</strong>
            {(v.reserved ?? 0) > 0 && <> · {l("réservé", "reserved")} {v.reserved}</>}</p>
        </div>
        <button className="text-sm font-semibold text-brand-700" onClick={() => setOpen(!open)}>{open ? l("Fermer", "Close") : l("Gérer", "Manage")}</button>
      </div>
      {action.msg && <div className="mt-2"><Alert kind={action.msg.kind}>{action.msg.text}</Alert></div>}
      {open && !locked && (
        <div className="mt-3 space-y-4 border-t border-slate-100 pt-3">
          <div className="flex flex-wrap items-end gap-2">
            <Field label={`${l("Nouveau prix", "New price")} (${cur === "XAF" || cur === "XOF" ? "FCFA" : cur})`}><input className="input w-40" inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value)} /></Field>
            <button className="btn-outline" disabled={!price || action.busy} onClick={() => update({ priceMinor: toMinor(Number(price.replace(",", ".")), cur) })}>{l("Changer le prix", "Change price")}</button>
            <button className="btn-outline" onClick={() => update({ active: !v.active })}>{v.active ? l("Désactiver", "Deactivate") : l("Réactiver", "Reactivate")}</button>
          </div>
          <div className="flex flex-wrap items-end gap-2">
            <Field label={l("Quantité", "Quantity")}><input className="input w-24" inputMode="numeric" value={qty} onChange={(e) => setQty(e.target.value.replace(/\D/g, ""))} /></Field>
            <Field label={l("Motif", "Reason")}><input className="input w-44" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={255} /></Field>
            <button className="btn-outline" disabled={!qty || action.busy} onClick={() => stock("in")}>{l("Entrée", "Stock in")}</button>
            <button className="btn-outline" disabled={!qty || action.busy} onClick={() => stock("out")}>{l("Sortie", "Stock out")}</button>
            <button className="btn-outline" disabled={qty === "" || action.busy} onClick={() => stock("adjust")}>{l("Inventaire", "Count")}</button>
          </div>
          {moves.length > 0 && (
            <ul className="text-xs text-slate-600">
              {moves.map((m) => (
                <li key={m.id}>{formatDateTime(m.createdAt, lang)} · {m.kind} {m.quantity > 0 ? `+${m.quantity}` : m.quantity} → {m.onHandAfter}{m.reason ? ` · ${m.reason}` : ""}</li>
              ))}
            </ul>
          )}
          <div className="space-y-2">
            <p className="text-sm font-semibold text-ink">{l("Numéros IMEI ou de série", "IMEI or serial numbers")} ({serials.length})</p>
            {serials.length > 0 && (
              <ul className="flex flex-wrap gap-1.5">
                {serials.map((s) => (
                  <li key={s.id} className="flex items-center gap-1 rounded-full bg-ivory px-2.5 py-1 font-mono text-xs">
                    {s.value}<span className="text-slate-400">{s.status !== "available" ? ` · ${s.status}` : ""}</span>
                    {s.status === "available" && (
                      <button aria-label={l("Supprimer", "Delete")} onClick={() => action.run(() => api.del(`/me/store/catalog/serials/${s.id}`).then(onChange))}>
                        <Trash2 className="h-3 w-3 text-slate-500" aria-hidden="true" />
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            )}
            <div className="flex flex-wrap items-end gap-2">
              <select className="input w-28" value={serialKind} onChange={(e) => setSerialKind(e.target.value as "imei" | "serial")} aria-label={l("Type", "Type")}>
                <option value="imei">IMEI</option><option value="serial">{l("N° de série", "Serial")}</option>
              </select>
              <textarea className="input min-h-10 flex-1 font-mono text-xs" value={serialText} onChange={(e) => setSerialText(e.target.value)}
                placeholder={l("Un numéro par ligne", "One number per line")} />
              <button className="btn-outline" disabled={!serialText.trim() || action.busy} onClick={addSerials}>{l("Déclarer", "Declare")}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

const MISSING_FR: Record<string, [string, string]> = {
  photos: ["Au moins une photo", "At least one photo"],
  variants: ["Au moins une variante avec son prix", "At least one variant with its price"],
  newConfirmed: ["La confirmation produit neuf et authentique", "The new and authentic confirmation"],
};

function Submit({ d, onDone }: { d: Detail; onDone: () => void }) {
  const { lang } = useI18n();
  const l = (fr: string, en: string) => (lang === "en" ? en : fr);
  const meta = useStoreMeta();
  const action = useStoreAction();
  const label = (m: string) => {
    if (m.startsWith("spec:")) {
      const f = meta?.specFields.find((s) => s.key === m.slice(5));
      return f ? (lang === "en" ? f.en : f.fr) : m;
    }
    const t = MISSING_FR[m];
    return t ? (lang === "en" ? t[1] : t[0]) : m;
  };
  return (
    <Section title={l("Envoyer au contrôle", "Send for checking")}>
      {d.missing.length > 0 && <ul className="space-y-1 text-sm text-amber-900">{d.missing.map((m) => <li key={m}>• {label(m)}</li>)}</ul>}
      {action.msg && <Alert kind={action.msg.kind}>{action.msg.text}</Alert>}
      <button className="btn-primary w-full" disabled={action.busy || d.missing.length > 0}
        onClick={() => action.run(() => api.post(`/me/store/catalog/products/${d.product.id}/submit`).then(onDone), l("Envoyé au contrôle de conformité.", "Sent for compliance check."))}>
        {l("Envoyer au contrôle", "Send for checking")}
      </button>
    </Section>
  );
}
