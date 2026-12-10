import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Link, useSearchParams } from "react-router";
import { Camera, CheckCircle2, Circle, ExternalLink, Package, Plus, Send, Trash2 } from "lucide-react";
import { Alert, Field, PageTitle, Spinner } from "../../components/ui";
import { api, ApiRequestError, fileUrl, formatMoney, toMinor } from "../../lib/api";
import { useI18n } from "../../lib/i18n";
import { formatDate, L, useAction } from "../../lib/jobs";
import {
  checkWhitePhoto, orderColor, shopLabel, useShopMeta,
  type PaymentMethod, type PhotoKind, type SellerTerms, type ShopCategory, type ShopMeta, type ShopOrder,
} from "../../lib/shop";

interface MyProduct {
  id: string;
  category: ShopCategory;
  brandCode: string;
  brand: string;
  model: string;
  specs: Record<string, string | number>;
  boxContents: string;
  description: string;
  serialNumber: string | null;
  warrantyMonths: number;
  warrantyType: "manufacturer" | "seller";
  warrantyTerms: string;
  priceMinor: number;
  currency: string;
  stock: number;
  newSealedConfirmed: boolean;
  status: "draft" | "pending" | "approved" | "rejected";
  reviewNote: string | null;
  photos: { id: string; kind: PhotoKind; objectKey: string; whiteScore: number }[];
}

interface Data {
  profile: boolean;
  published?: boolean;
  slug?: string;
  currency?: string;
  seller: SellerTerms | null;
  products: MyProduct[];
  orders: ShopOrder[];
}

const statusStyle = {
  draft: "bg-slate-100 text-slate-700",
  pending: "bg-amber-50 text-amber-800",
  approved: "bg-brand-50 text-brand-700",
  rejected: "bg-red-50 text-red-700",
};

const minorUnits = (currency: string) => (["XAF", "XOF", "GNF", "RWF"].includes(currency) ? 0 : 2);
const fromMinor = (v: number, currency: string) => String(v / 10 ** minorUnits(currency));

export function SellerSpacePage() {
  const { lang } = useI18n();
  const l = L(lang);
  const meta = useShopMeta();
  const [params, setParams] = useSearchParams();
  const tab = params.get("onglet") ?? "appareils";
  const [data, setData] = useState<Data | null>(null);
  const load = useCallback(() => api.get<Data>(`/me/shop?lang=${lang}`).then(setData), [lang]);
  useEffect(() => { load(); }, [load]);
  if (!data || !meta) return <Spinner />;
  if (!data.profile) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-10">
        <PageTitle>{l("Ma boutique", "My shop")}</PageTitle>
        <Alert kind="info">{l("Créez d'abord votre profil professionnel pour vendre des appareils.", "First create your professional profile to sell devices.")} <Link to="/pro" className="font-semibold underline">{l("Mon espace pro", "My pro space")}</Link></Alert>
      </div>
    );
  }
  const pendingOrders = data.orders.filter((o) => o.status === "pending").length;
  const tabs = [
    { key: "appareils", label: l(`Mes appareils (${data.products.length})`, `My devices (${data.products.length})`) },
    { key: "commandes", label: l(`Commandes${pendingOrders ? ` (${pendingOrders} à traiter)` : ""}`, `Orders${pendingOrders ? ` (${pendingOrders} to handle)` : ""}`) },
    { key: "conditions", label: l("Conditions de vente", "Terms of sale") },
  ];
  return (
    <div className="mx-auto max-w-5xl px-4 py-8">
      <PageTitle sub={l(
        "Vendez des téléphones, tablettes, ordinateurs et accessoires neufs. Chaque appareil est vérifié par l'administration avant d'être visible des clients.",
        "Sell new phones, tablets, computers and accessories. Each device is checked by the administration before clients can see it.",
      )}>{l("Ma boutique", "My shop")}</PageTitle>
      {!data.published && <div className="mb-4"><Alert kind="info">{l("Votre profil n'est pas encore publié : vos appareils validés n'apparaîtront qu'une fois le profil publié.", "Your profile is not published yet: approved devices will only show once it is published.")} <Link to="/pro" className="font-semibold underline">{l("Mon espace pro", "My pro space")}</Link></Alert></div>}
      <div className="mb-6 flex flex-wrap gap-2 border-b border-slate-200">
        {tabs.map((t) => (
          <button key={t.key} onClick={() => setParams({ onglet: t.key }, { replace: true })}
            className={`-mb-px border-b-2 px-4 py-2 text-sm font-semibold ${tab === t.key ? "border-gold-500 text-brand-800" : "border-transparent text-slate-500 hover:text-brand-700"}`}>
            {t.label}
          </button>
        ))}
      </div>
      {tab === "conditions" && <SellerTermsForm meta={meta} initial={data.seller} onSaved={load} />}
      {tab === "commandes" && <SellerOrders orders={data.orders} onChange={load} />}
      {tab === "appareils" && (
        <>
          {!data.seller && (
            <div className="mb-4"><Alert kind="info">
              {l("Avant d'envoyer un appareil, renseignez vos conditions de vente : elles sont affichées aux clients.", "Before sending a device, fill in your terms of sale: they are shown to clients.")}{" "}
              <button className="font-semibold underline" onClick={() => setParams({ onglet: "conditions" })}>{l("Mes conditions de vente", "My terms of sale")}</button>
            </Alert></div>
          )}
          <Products meta={meta} data={data} onChange={load} />
        </>
      )}
    </div>
  );
}

/* ---------------- Terms of sale ---------------- */

function SellerTermsForm({ meta, initial, onSaved }: { meta: ShopMeta; initial: SellerTerms | null; onSaved: () => void }) {
  const { lang } = useI18n();
  const l = L(lang);
  const { msg, busy, run } = useAction();
  const [f, setF] = useState({
    saleTerms: initial?.saleTerms ?? "",
    returnDays: initial?.returnDays ?? 7,
    returnPolicy: initial?.returnPolicy ?? "",
    warrantyService: initial?.warrantyService ?? "",
    deliveryInfo: initial?.deliveryInfo ?? "",
    pickup: initial?.pickup ?? true,
    delivery: initial?.delivery ?? false,
    paymentMethods: initial?.paymentMethods ?? (["cash", "mobile_money"] as PaymentMethod[]),
    charterAccepted: false,
  });
  const togglePay = (m: PaymentMethod) => setF({ ...f, paymentMethods: f.paymentMethods.includes(m) ? f.paymentMethods.filter((x) => x !== m) : [...f.paymentMethods, m] });
  const submit = (e: FormEvent) => {
    e.preventDefault();
    run(async () => { await api.put("/me/shop/seller", { ...f, deliveryInfo: f.deliveryInfo.trim() || null }); onSaved(); }, l("Conditions de vente enregistrées.", "Terms of sale saved."));
  };
  return (
    <form onSubmit={submit} className="card space-y-4 p-6">
      <p className="text-sm text-slate-600">{l("Ces conditions sont lisibles par les clients sur chacun de vos appareils et sur votre profil.", "Clients can read these conditions on each of your devices and on your profile.")}</p>
      <Field label={l("Conditions de vente (au moins 50 caractères)", "Terms of sale (at least 50 characters)")} hint={l("Facture remise, paiement, ce qui est garanti, délais...", "Invoice given, payment, what is guaranteed, timescales...")}>
        <textarea className="input min-h-28" required minLength={50} maxLength={4000} value={f.saleTerms} onChange={(e) => setF({ ...f, saleTerms: e.target.value })} />
      </Field>
      <div className="grid gap-4 sm:grid-cols-[160px_1fr]">
        <Field label={l("Délai de retour (jours)", "Return period (days)")}>
          <input type="number" className="input" min={0} max={60} required value={f.returnDays} onChange={(e) => setF({ ...f, returnDays: Number(e.target.value) })} />
        </Field>
        <Field label={l("Conditions de retour", "Return conditions")}>
          <textarea className="input min-h-20" required minLength={20} maxLength={2000} value={f.returnPolicy} onChange={(e) => setF({ ...f, returnPolicy: e.target.value })} />
        </Field>
      </div>
      <Field label={l("Où et comment faire jouer la garantie", "Where and how to use the warranty")}>
        <textarea className="input min-h-20" required minLength={20} maxLength={2000} value={f.warrantyService} onChange={(e) => setF({ ...f, warrantyService: e.target.value })} />
      </Field>
      <fieldset>
        <legend className="label">{l("Remise de l'appareil", "Getting the device")}</legend>
        <label className="flex items-center gap-2 py-0.5 text-sm"><input type="checkbox" className="accent-brand-700" checked={f.pickup} onChange={(e) => setF({ ...f, pickup: e.target.checked })} />{shopLabel("pickup", lang)}</label>
        <label className="flex items-center gap-2 py-0.5 text-sm"><input type="checkbox" className="accent-brand-700" checked={f.delivery} onChange={(e) => setF({ ...f, delivery: e.target.checked })} />{shopLabel("delivery", lang)}</label>
      </fieldset>
      {f.delivery && (
        <Field label={l("Livraison : zones, délai et frais", "Delivery: areas, time and fees")}>
          <textarea className="input min-h-16" required maxLength={1000} value={f.deliveryInfo} onChange={(e) => setF({ ...f, deliveryInfo: e.target.value })} />
        </Field>
      )}
      <fieldset>
        <legend className="label">{l("Moyens de paiement acceptés à la remise", "Payment methods accepted on handover")}</legend>
        <div className="flex flex-wrap gap-4">
          {meta.paymentMethods.map((m) => (
            <label key={m} className="flex items-center gap-2 text-sm"><input type="checkbox" className="accent-brand-700" checked={f.paymentMethods.includes(m)} onChange={() => togglePay(m)} />{shopLabel(m, lang)}</label>
          ))}
        </div>
      </fieldset>
      <label className="flex items-start gap-2 rounded-xl bg-ivory p-4 text-sm">
        <input type="checkbox" className="mt-0.5 accent-brand-700" required checked={f.charterAccepted} onChange={(e) => setF({ ...f, charterAccepted: e.target.checked })} />
        <span>{l(
          "Je m'engage à ne vendre que des appareils neufs, authentiques, dans leur emballage d'origine, avec une garantie d'au moins 12 mois, et à remettre une facture à chaque client.",
          "I commit to selling only new, genuine devices in their original box, with a warranty of at least 12 months, and to give each client an invoice.",
        )}</span>
      </label>
      {msg && <Alert kind={msg.kind}>{msg.text}</Alert>}
      <button className="btn-primary" disabled={busy}>{l("Enregistrer mes conditions", "Save my terms")}</button>
    </form>
  );
}

/* ---------------- Devices ---------------- */

interface FormValue {
  category: ShopCategory;
  brandCode: string;
  model: string;
  specs: Record<string, string>;
  boxContents: string;
  description: string;
  serialNumber: string;
  warrantyMonths: number;
  warrantyType: "manufacturer" | "seller";
  warrantyTerms: string;
  price: string;
  stock: number;
  newSealedConfirmed: boolean;
}

const emptyForm = (brand: string): FormValue => ({
  category: "phone", brandCode: brand, model: "", specs: {}, boxContents: "", description: "", serialNumber: "",
  warrantyMonths: 12, warrantyType: "manufacturer", warrantyTerms: "", price: "", stock: 1, newSealedConfirmed: false,
});

const toForm = (p: MyProduct): FormValue => ({
  category: p.category, brandCode: p.brandCode, model: p.model,
  specs: Object.fromEntries(Object.entries(p.specs).map(([k, v]) => [k, String(v)])),
  boxContents: p.boxContents, description: p.description, serialNumber: p.serialNumber ?? "", warrantyMonths: p.warrantyMonths,
  warrantyType: p.warrantyType, warrantyTerms: p.warrantyTerms, price: fromMinor(p.priceMinor, p.currency), stock: p.stock,
  newSealedConfirmed: p.newSealedConfirmed,
});

function payload(meta: ShopMeta, v: FormValue, currency: string) {
  const specs: Record<string, string | number> = {};
  for (const f of meta.fields) {
    const raw = v.specs[f.key]?.trim();
    if (!f.in[v.category] || !raw) continue;
    specs[f.key] = f.kind === "number" ? Number(raw.replace(",", ".")) : raw;
  }
  return {
    category: v.category, brandCode: v.brandCode, model: v.model, specs, boxContents: v.boxContents, description: v.description,
    serialNumber: v.serialNumber.trim() || null, warrantyMonths: v.warrantyMonths, warrantyType: v.warrantyType, warrantyTerms: v.warrantyTerms,
    priceMinor: toMinor(Number(v.price), currency), stock: v.stock, newSealedConfirmed: v.newSealedConfirmed,
  };
}

function ProductForm({ meta, initial, currency, onSubmit, submitLabel }: {
  meta: ShopMeta; initial: FormValue; currency: string; onSubmit: (v: FormValue) => Promise<boolean>; submitLabel: string;
}) {
  const { lang } = useI18n();
  const l = L(lang);
  const [v, setV] = useState(initial);
  const fields = meta.fields.filter((f) => f.in[v.category]);
  const setSpec = (k: string, val: string) => setV({ ...v, specs: { ...v.specs, [k]: val } });
  const isPhone = v.category === "phone";
  return (
    <form onSubmit={(e) => { e.preventDefault(); onSubmit(v); }} className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-3">
        <Field label={l("Catégorie *", "Category *")}>
          <select className="input" value={v.category} onChange={(e) => setV({ ...v, category: e.target.value as ShopCategory })}>
            {meta.categories.map((c) => <option key={c} value={c}>{shopLabel(c, lang)}</option>)}
          </select>
        </Field>
        <Field label={l("Marque *", "Brand *")}>
          <select className="input" required value={v.brandCode} onChange={(e) => setV({ ...v, brandCode: e.target.value })}>
            {meta.brands.map((b) => <option key={b.code} value={b.code}>{b.name}</option>)}
          </select>
        </Field>
        <Field label={l("Modèle exact *", "Exact model *")}>
          <input className="input" required minLength={2} maxLength={120} value={v.model} onChange={(e) => setV({ ...v, model: e.target.value })}
            placeholder={l("Ex. iPhone 16 Pro, Galaxy S25 Ultra, MacBook Air 13\" M4", "E.g. iPhone 16 Pro, Galaxy S25 Ultra, MacBook Air 13\" M4")} />
        </Field>
      </div>

      <fieldset className="rounded-2xl border border-slate-200 p-4">
        <legend className="px-1 text-sm font-semibold text-ink">{l("Caractéristiques", "Specifications")}</legend>
        <div className="grid gap-4 sm:grid-cols-3">
          {fields.map((f) => {
            const required = f.in[v.category] === "required";
            const label = `${lang === "en" ? f.en : f.fr}${required ? " *" : ""}`;
            const value = v.specs[f.key] ?? "";
            return (
              <Field key={f.key} label={label}>
                {f.kind === "choice" ? (
                  <select className="input" value={value} onChange={(e) => setSpec(f.key, e.target.value)}>
                    <option value="">{l("Choisir", "Choose")}</option>
                    {f.options!.map((o) => <option key={o.value} value={o.value}>{lang === "en" ? o.en : o.fr}</option>)}
                  </select>
                ) : f.kind === "number" ? (
                  <input type="number" className="input" step="0.1" min={f.min} max={f.max} value={value} onChange={(e) => setSpec(f.key, e.target.value)} />
                ) : (
                  <input className="input" maxLength={f.max} value={value} onChange={(e) => setSpec(f.key, e.target.value)} />
                )}
              </Field>
            );
          })}
        </div>
      </fieldset>

      {v.category !== "accessory" && (
        <Field label={isPhone ? l("IMEI *", "IMEI *") : l("Numéro de série *", "Serial number *")}
          hint={isPhone
            ? l("15 chiffres (tapez *#06# sur le téléphone ou lisez l'étiquette de la boîte). Vu uniquement par l'administration.", "15 digits (dial *#06# on the phone or read the box label). Seen only by the administration.")
            : l("Sur l'étiquette de la boîte. Vu uniquement par l'administration.", "On the box label. Seen only by the administration.")}>
          <input className="input font-mono" inputMode={isPhone ? "numeric" : "text"} maxLength={isPhone ? 15 : 40} value={v.serialNumber} onChange={(e) => setV({ ...v, serialNumber: e.target.value })} />
        </Field>
      )}

      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={l("Contenu de la boîte *", "In the box *")}>
          <textarea className="input min-h-20" required minLength={5} maxLength={1000} value={v.boxContents} onChange={(e) => setV({ ...v, boxContents: e.target.value })}
            placeholder={l("Ex. Téléphone, câble USB-C, outil d'éjection SIM, documentation", "E.g. Phone, USB-C cable, SIM tool, documentation")} />
        </Field>
        <Field label={l("Description (au moins 30 caractères) *", "Description (at least 30 characters) *")}>
          <textarea className="input min-h-20" required minLength={30} maxLength={4000} value={v.description} onChange={(e) => setV({ ...v, description: e.target.value })} />
        </Field>
      </div>

      <fieldset className="rounded-2xl border border-gold-200 bg-gold-50 p-4">
        <legend className="px-1 text-sm font-semibold text-ink">{l("Garantie (12 mois minimum)", "Warranty (12 months minimum)")}</legend>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={l("Durée *", "Length *")}>
            <select className="input" value={v.warrantyMonths} onChange={(e) => setV({ ...v, warrantyMonths: Number(e.target.value) })}>
              {[12, 18, 24, 36, 48, 60].map((m) => <option key={m} value={m}>{l(`${m} mois`, `${m} months`)}</option>)}
            </select>
          </Field>
          <Field label={l("Assurée par *", "Provided by *")}>
            <select className="input" value={v.warrantyType} onChange={(e) => setV({ ...v, warrantyType: e.target.value as FormValue["warrantyType"] })}>
              <option value="manufacturer">{shopLabel("manufacturer", lang)}</option>
              <option value="seller">{shopLabel("seller", lang)}</option>
            </select>
          </Field>
          <div className="sm:col-span-2">
            <Field label={l("Ce que couvre la garantie (au moins 30 caractères) *", "What the warranty covers (at least 30 characters) *")}>
              <textarea className="input min-h-20" required minLength={30} maxLength={3000} value={v.warrantyTerms} onChange={(e) => setV({ ...v, warrantyTerms: e.target.value })} />
            </Field>
          </div>
        </div>
      </fieldset>

      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={`${l("Prix de vente *", "Sale price *")} · ${currency}`}>
          <input type="number" className="input" required min={minorUnits(currency) ? 0.01 : 1} step={minorUnits(currency) ? 0.01 : 1} value={v.price} onChange={(e) => setV({ ...v, price: e.target.value })} />
        </Field>
        <Field label={l("Quantité en stock *", "Quantity in stock *")}>
          <input type="number" className="input" required min={0} max={10000} value={v.stock} onChange={(e) => setV({ ...v, stock: Number(e.target.value) })} />
        </Field>
      </div>

      <label className="flex items-start gap-2 rounded-xl bg-ivory p-4 text-sm">
        <input type="checkbox" className="mt-0.5 accent-brand-700" checked={v.newSealedConfirmed} onChange={(e) => setV({ ...v, newSealedConfirmed: e.target.checked })} />
        <span>{l("Je certifie que cet appareil est neuf, authentique, jamais utilisé et dans son emballage d'origine scellé.", "I certify that this device is new, genuine, never used and in its original sealed box.")}</span>
      </label>
      <button className="btn-primary">{submitLabel}</button>
    </form>
  );
}

const missingText = (m: string, meta: ShopMeta, lang: string) => {
  const l = L(lang);
  if (m.startsWith("spec:")) {
    const f = meta.fields.find((x) => x.key === m.slice(5));
    return f ? (lang === "en" ? f.en : f.fr) : m;
  }
  if (m.startsWith("photo:")) return l(`Photo : ${shopLabel(m.slice(6), lang).toLowerCase()}`, `Photo: ${shopLabel(m.slice(6), lang).toLowerCase()}`);
  return ({
    serial: l("IMEI ou numéro de série", "IMEI or serial number"),
    new_sealed: l("Certification « neuf et scellé »", "\"New and sealed\" statement"),
    seller_terms: l("Conditions de vente", "Terms of sale"),
  } as Record<string, string>)[m] ?? m;
};

function PhotoSlots({ meta, product, onChange }: { meta: ShopMeta; product: MyProduct; onChange: () => void }) {
  const { lang, errorText } = useI18n();
  const l = L(lang);
  const [error, setError] = useState<{ text: string; preview?: string } | null>(null);
  const [busy, setBusy] = useState<PhotoKind | null>(null);
  const editable = product.status === "draft" || product.status === "rejected";
  const upload = (kind: PhotoKind) => async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setError(null);
    setBusy(kind);
    try {
      const checked = await checkWhitePhoto(file);
      if (Math.min(checked.width, checked.height) < meta.minPhotoSide) {
        setError({ text: l(`Photo trop petite (${checked.width} × ${checked.height}). Au moins ${meta.minPhotoSide} pixels de côté.`, `Photo too small (${checked.width} × ${checked.height}). At least ${meta.minPhotoSide} pixels per side.`), preview: checked.preview });
        return;
      }
      if (checked.whiteScore < meta.minWhiteScore) {
        setError({ text: l(
          `Le fond n'est pas assez blanc (${checked.whiteScore} % des bords). Photographiez l'appareil sur un fond blanc uni, bien éclairé, sans objet autour.`,
          `The background is not white enough (${checked.whiteScore}% of the edges). Shoot the device on a plain white background, well lit, with nothing around it.`,
        ), preview: checked.preview });
        return;
      }
      const fd = new FormData();
      fd.set("file", checked.file);
      fd.set("kind", kind);
      fd.set("whiteScore", String(checked.whiteScore));
      fd.set("width", String(checked.width));
      fd.set("height", String(checked.height));
      await api.post(`/me/shop/products/${product.id}/photos`, fd);
      onChange();
    } catch (err) {
      setError({ text: err instanceof ApiRequestError ? errorText(err.code) : l("Image illisible.", "Unreadable image.") });
    } finally {
      setBusy(null);
    }
  };
  const kinds = meta.photoKinds;
  return (
    <div>
      <p className="mb-2 text-sm text-slate-600">{l(
        "Photos sur fond blanc uni, obligatoires : face avant, dos et emballage d'origine. Le fond est contrôlé automatiquement.",
        "Photos on a plain white background, required: front, back and original box. The background is checked automatically.",
      )}</p>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
        {kinds.map((k) => {
          const photos = product.photos.filter((p) => p.kind === k);
          const required = meta.requiredPhotos.includes(k);
          return (
            <div key={k} className="space-y-2">
              <p className="text-xs font-semibold text-slate-600">{shopLabel(k, lang)}{required ? " *" : ""}</p>
              {photos.map((p) => (
                <div key={p.id} className="relative aspect-square overflow-hidden rounded-xl border border-slate-200 bg-white">
                  <img src={fileUrl(p.objectKey)!} alt={shopLabel(k, lang)} className="h-full w-full object-contain p-1" />
                  {editable && (
                    <button className="absolute right-1 top-1 rounded-full bg-white/90 p-1 text-red-600 shadow" aria-label={l("Supprimer", "Delete")}
                      onClick={async () => { await api.del(`/me/shop/products/${product.id}/photos/${p.id}`); onChange(); }}>
                      <Trash2 className="h-4 w-4" />
                    </button>
                  )}
                </div>
              ))}
              {editable && product.photos.length < meta.maxPhotos && (photos.length === 0 || !required) && (
                <label className={`flex aspect-square cursor-pointer flex-col items-center justify-center gap-1 rounded-xl border-2 border-dashed text-xs font-semibold ${required && !photos.length ? "border-gold-400 text-gold-700" : "border-slate-200 text-slate-500"} hover:border-brand-400`}>
                  <Camera className="h-5 w-5" aria-hidden="true" />
                  {busy === k ? l("Contrôle...", "Checking...") : l("Ajouter", "Add")}
                  <input type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" disabled={!!busy} onChange={upload(k)} />
                </label>
              )}
            </div>
          );
        })}
      </div>
      {error && (
        <div className="mt-3 flex gap-3">
          {error.preview && <img src={error.preview} alt="" className="h-20 w-20 rounded-lg border border-red-200 object-contain" />}
          <Alert kind="error">{error.text}</Alert>
        </div>
      )}
    </div>
  );
}

function ProductItem({ meta, product, currency, onChange }: { meta: ShopMeta; product: MyProduct; currency: string; onChange: () => void }) {
  const { lang } = useI18n();
  const l = L(lang);
  const [open, setOpen] = useState(product.status === "draft" || product.status === "rejected");
  const [missing, setMissing] = useState<string[]>([]);
  const [stock, setStock] = useState({ price: fromMinor(product.priceMinor, product.currency), stock: product.stock });
  const { msg, busy, run } = useAction();
  const editable = product.status === "draft" || product.status === "rejected";
  const cover = product.photos.find((p) => p.kind === "front") ?? product.photos[0];

  const submitForReview = () => run(async () => {
    setMissing([]);
    try {
      await api.post(`/me/shop/products/${product.id}/submit`);
      onChange();
    } catch (e) {
      if (e instanceof ApiRequestError && e.code === "product_incomplete") setMissing((e.data?.missing as string[]) ?? []);
      throw e;
    }
  }, l("Appareil envoyé pour vérification.", "Device sent for review."));

  return (
    <li className="card p-4">
      <div className="flex flex-wrap items-center gap-4">
        <div className="h-16 w-16 shrink-0 overflow-hidden rounded-xl border border-slate-100 bg-white">
          {cover ? <img src={fileUrl(cover.objectKey)!} alt="" className="h-full w-full object-contain p-1" /> : <Package className="m-4 h-8 w-8 text-slate-300" />}
        </div>
        <div className="min-w-0 flex-1">
          <p className="font-semibold text-ink">{product.brand} {product.model}</p>
          <p className="text-sm text-slate-600">{shopLabel(product.category, lang)} · {formatMoney(product.priceMinor, product.currency, lang)} · {l(`Stock ${product.stock}`, `Stock ${product.stock}`)} · {l(`Garantie ${product.warrantyMonths} mois`, `${product.warrantyMonths}-month warranty`)}</p>
        </div>
        <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${statusStyle[product.status]}`}>
          {{ draft: l("Brouillon", "Draft"), pending: l("En vérification", "Under review"), approved: l("En vente", "On sale"), rejected: l("Refusé", "Declined") }[product.status]}
        </span>
        {product.status === "approved" && <Link to={`/boutique/${product.id}`} className="text-brand-700" aria-label={l("Voir dans la boutique", "See in the shop")}><ExternalLink className="h-4 w-4" /></Link>}
        <button className="text-sm font-semibold text-brand-700" onClick={() => setOpen(!open)}>{open ? l("Fermer", "Close") : l("Ouvrir", "Open")}</button>
      </div>
      {product.status === "rejected" && product.reviewNote && <div className="mt-3"><Alert kind="error">{l("Motif du refus", "Reason")} : {product.reviewNote}</Alert></div>}
      {open && (
        <div className="mt-4 space-y-6 border-t border-slate-100 pt-4">
          {editable ? (
            <>
              <ProductForm meta={meta} initial={toForm(product)} currency={currency} submitLabel={l("Enregistrer la fiche", "Save the sheet")}
                onSubmit={(v) => run(async () => { await api.put(`/me/shop/products/${product.id}`, payload(meta, v, currency)); onChange(); }, l("Fiche enregistrée.", "Sheet saved."))} />
              <PhotoSlots meta={meta} product={product} onChange={onChange} />
              <div className="flex flex-wrap gap-2 border-t border-slate-100 pt-4">
                <button className="btn-gold" disabled={busy} onClick={submitForReview}><Send className="h-4 w-4" aria-hidden="true" />{l("Envoyer pour vérification", "Send for review")}</button>
                <button className="btn-outline text-red-700" disabled={busy}
                  onClick={() => run(async () => { await api.del(`/me/shop/products/${product.id}`); onChange(); })}>
                  <Trash2 className="h-4 w-4" aria-hidden="true" />{l("Supprimer", "Delete")}
                </button>
              </div>
              {missing.length > 0 && (
                <ul className="space-y-1 text-sm">
                  {missing.map((m) => <li key={m} className="flex items-center gap-2 text-red-700"><Circle className="h-3.5 w-3.5" aria-hidden="true" />{missingText(m, meta, lang)}</li>)}
                </ul>
              )}
            </>
          ) : (
            <>
              {product.status === "pending" && <Alert kind="info">{l("L'administration vérifie la fiche et les photos. Vous serez prévenu de sa décision.", "The administration is checking the sheet and photos. You will be told of the decision.")}</Alert>}
              <form className="flex flex-wrap items-end gap-3" onSubmit={(e) => { e.preventDefault(); run(async () => { await api.patch(`/me/shop/products/${product.id}/stock`, { priceMinor: toMinor(Number(stock.price), product.currency), stock: stock.stock }); onChange(); }, l("Prix et stock mis à jour.", "Price and stock updated.")); }}>
                <Field label={`${l("Prix", "Price")} · ${product.currency}`}><input type="number" className="input w-40" min={1} step={minorUnits(product.currency) ? 0.01 : 1} required value={stock.price} onChange={(e) => setStock({ ...stock, price: e.target.value })} /></Field>
                <Field label={l("Stock", "Stock")}><input type="number" className="input w-28" min={0} required value={stock.stock} onChange={(e) => setStock({ ...stock, stock: Number(e.target.value) })} /></Field>
                <button className="btn-primary" disabled={busy}>{l("Mettre à jour", "Update")}</button>
              </form>
              <div className="flex flex-wrap items-center gap-3 text-sm text-slate-600">
                <CheckCircle2 className="h-4 w-4 text-brand-600" aria-hidden="true" />
                {l("Pour modifier la fiche ou les photos, retirez l'appareil de la vente : il sera vérifié à nouveau.", "To change the sheet or photos, take the device off sale: it will be checked again.")}
                <button className="btn-outline" disabled={busy} onClick={() => run(async () => { await api.post(`/me/shop/products/${product.id}/withdraw`); onChange(); })}>{l("Retirer de la vente", "Take off sale")}</button>
              </div>
            </>
          )}
          {msg && <Alert kind={msg.kind}>{msg.text}</Alert>}
        </div>
      )}
    </li>
  );
}

function Products({ meta, data, onChange }: { meta: ShopMeta; data: Data; onChange: () => void }) {
  const { lang } = useI18n();
  const l = L(lang);
  const [adding, setAdding] = useState(false);
  const { msg, run } = useAction();
  const currency = data.currency ?? "XAF";
  return (
    <div className="space-y-4">
      {adding ? (
        <section className="card p-6">
          <h2 className="mb-4 font-display text-lg font-bold text-ink">{l("Nouvel appareil", "New device")}</h2>
          <ProductForm meta={meta} initial={emptyForm(meta.brands[0]?.code ?? "")} currency={currency} submitLabel={l("Créer la fiche, puis ajouter les photos", "Create the sheet, then add photos")}
            onSubmit={(v) => run(async () => { await api.post("/me/shop/products", payload(meta, v, currency)); setAdding(false); onChange(); })} />
          {msg && <div className="mt-3"><Alert kind={msg.kind}>{msg.text}</Alert></div>}
          <button className="mt-3 text-sm text-slate-500" onClick={() => setAdding(false)}>{l("Annuler", "Cancel")}</button>
        </section>
      ) : (
        <button className="btn-primary" onClick={() => setAdding(true)}><Plus className="h-4 w-4" aria-hidden="true" />{l("Ajouter un appareil", "Add a device")}</button>
      )}
      {data.products.length === 0 && !adding && <p className="card p-8 text-center text-slate-600">{l("Aucun appareil pour le moment.", "No device yet.")}</p>}
      <ul className="space-y-3">
        {data.products.map((p) => <ProductItem key={p.id} meta={meta} product={p} currency={currency} onChange={onChange} />)}
      </ul>
    </div>
  );
}

/* ---------------- Orders received ---------------- */

function SellerOrders({ orders, onChange }: { orders: ShopOrder[]; onChange: () => void }) {
  const { lang } = useI18n();
  const l = L(lang);
  const { msg, busy, run } = useAction();
  const [refusing, setRefusing] = useState<string | null>(null);
  const [reason, setReason] = useState("");
  if (!orders.length) return <p className="card p-8 text-center text-slate-600">{l("Aucune commande pour le moment.", "No order yet.")}</p>;
  return (
    <div className="space-y-3">
      {msg && <Alert kind={msg.kind}>{msg.text}</Alert>}
      <ul className="space-y-3">
        {orders.map((o) => (
          <li key={o.id} className="card p-4">
            <div className="flex flex-wrap items-start gap-4">
              <div className="h-16 w-16 shrink-0 overflow-hidden rounded-xl border border-slate-100 bg-white">
                {o.photoKey && <img src={fileUrl(o.photoKey)!} alt="" className="h-full w-full object-contain p-1" />}
              </div>
              <div className="min-w-0 flex-1 space-y-1 text-sm">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold text-ink">{o.brand} {o.model}</span>
                  <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${orderColor(o.status)}`}>{shopLabel(o.status, lang)}</span>
                </div>
                <p className="text-slate-600">{o.quantity} × {formatMoney(o.unitPriceMinor, o.currency, lang)} = <span className="font-semibold text-ink">{formatMoney(o.totalMinor, o.currency, lang)}</span></p>
                <p className="text-slate-600">{o.clientName} · <a href={`tel:${o.phone.replace(/[^\d+]/g, "")}`} className="text-brand-700">{o.phone}</a> · {formatDate(o.createdAt, lang)}</p>
                <p className="text-slate-600">{shopLabel(o.mode, lang)}{o.mode === "delivery" ? ` : ${o.address}, ${o.city}` : ""}</p>
                {o.note && <p className="text-slate-500">« {o.note} »</p>}
                {o.warrantyUntil && <p className="font-semibold text-brand-700">{l(`Garantie jusqu'au ${formatDate(o.warrantyUntil, lang)}`, `Warranty until ${formatDate(o.warrantyUntil, lang)}`)}</p>}
              </div>
              <div className="flex flex-col items-end gap-2">
                {o.status === "pending" && (
                  <>
                    <button className="btn-primary" disabled={busy} onClick={() => run(async () => { await api.post(`/me/shop/orders/${o.id}/accept`); onChange(); }, l("Commande acceptée, stock mis à jour.", "Order accepted, stock updated."))}>{l("Accepter", "Accept")}</button>
                    <button className="btn-outline" onClick={() => { setRefusing(refusing === o.id ? null : o.id); setReason(""); }}>{l("Refuser", "Decline")}</button>
                  </>
                )}
                {o.status === "accepted" && (
                  <button className="btn-primary" disabled={busy} onClick={() => run(async () => { await api.post(`/me/shop/orders/${o.id}/handed-over`); onChange(); }, l("Remise enregistrée.", "Handover recorded."))}>{l("Appareil remis au client", "Device handed over")}</button>
                )}
              </div>
            </div>
            {refusing === o.id && (
              <form className="mt-3 flex flex-wrap gap-2 border-t border-slate-100 pt-3" onSubmit={(e) => { e.preventDefault(); run(async () => { await api.post(`/me/shop/orders/${o.id}/refuse`, { reason }); setRefusing(null); onChange(); }, l("Commande refusée.", "Order declined.")); }}>
                <input className="input flex-1" required minLength={3} maxLength={1000} value={reason} onChange={(e) => setReason(e.target.value)} placeholder={l("Motif communiqué au client", "Reason given to the client")} />
                <button className="btn-danger" disabled={busy}>{l("Confirmer le refus", "Confirm")}</button>
              </form>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
