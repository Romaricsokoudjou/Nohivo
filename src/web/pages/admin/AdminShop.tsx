import { useCallback, useEffect, useState } from "react";
import { Link, useParams, useSearchParams } from "react-router";
import { AlertTriangle, CheckCircle2, Plus } from "lucide-react";
import { Alert, PageTitle, Spinner } from "../../components/ui";
import { api, fileUrl, formatMoney } from "../../lib/api";
import { useAuth } from "../../lib/auth";
import { formatDate, useAction } from "../../lib/jobs";
import { shopLabel, specValue, useShopMeta, type SellerTerms, type ShopCategory } from "../../lib/shop";
import { SellerTermsBox } from "../shop/Shop";

type Status = "pending" | "approved" | "rejected" | "draft";
const statusLabel: Record<Status, string> = { pending: "À vérifier", approved: "En vente", rejected: "Refusés", draft: "Brouillons" };

interface Row {
  id: string;
  category: ShopCategory;
  brand: string;
  model: string;
  status: Status;
  submittedAt: string | null;
  priceMinor: number;
  currency: string;
  warrantyMonths: number;
  stock: number;
  sellerName: string;
  sellerSlug: string;
  city: string;
  country: string;
  photos: number;
}

export function AdminShop() {
  const [params, setParams] = useSearchParams();
  const status = (params.get("statut") ?? "pending") as Status;
  const [rows, setRows] = useState<Row[] | null>(null);
  const { user } = useAuth();
  useEffect(() => {
    setRows(null);
    api.get<{ products: Row[] }>(`/admin/shop/products?status=${status}`).then((d) => setRows(d.products));
  }, [status]);
  return (
    <>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <PageTitle sub="Chaque appareil proposé par un professionnel est vérifié ici avant d'apparaître dans la boutique : fiche complète, IMEI ou numéro de série, photos sur fond blanc, garantie d'au moins 12 mois, conditions du vendeur.">Boutique</PageTitle>
        {user?.permissions.includes("catalog.manage") && <Link to="/admin/boutique/marques" className="btn-outline">Marques</Link>}
      </div>
      <div className="mb-4 flex flex-wrap gap-2">
        {(Object.keys(statusLabel) as Status[]).map((s) => (
          <button key={s} onClick={() => setParams({ statut: s })}
            className={`rounded-full border px-3 py-1.5 text-sm font-semibold ${status === s ? "border-brand-800 bg-brand-800 text-gold-100" : "border-slate-200 bg-white text-slate-700"}`}>
            {statusLabel[s]}
          </button>
        ))}
      </div>
      {!rows ? <Spinner /> : rows.length === 0 ? <p className="card p-8 text-center text-slate-600">Aucun appareil.</p> : (
        <div className="card overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-ivory text-left text-xs uppercase tracking-wide text-slate-500">
              <tr><th className="px-3 py-2">Appareil</th><th className="px-3 py-2">Vendeur</th><th className="px-3 py-2">Prix</th><th className="px-3 py-2">Garantie</th><th className="px-3 py-2">Photos</th><th className="px-3 py-2">Envoyé</th><th /></tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id} className="border-t border-slate-100">
                  <td className="px-3 py-2"><p className="font-semibold text-ink">{r.brand} {r.model}</p><p className="text-xs text-slate-500">{shopLabel(r.category, "fr")} · stock {r.stock}</p></td>
                  <td className="px-3 py-2">{r.sellerName}<p className="text-xs text-slate-500">{r.city}, {r.country}</p></td>
                  <td className="px-3 py-2">{formatMoney(r.priceMinor, r.currency, "fr")}</td>
                  <td className="px-3 py-2">{r.warrantyMonths} mois</td>
                  <td className="px-3 py-2">{r.photos}</td>
                  <td className="px-3 py-2">{r.submittedAt ? formatDate(r.submittedAt, "fr") : "-"}</td>
                  <td className="px-3 py-2 text-right"><Link to={`/admin/boutique/${r.id}`} className="font-semibold text-brand-700">Examiner</Link></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}

interface Detail {
  product: Row & {
    brandCode: string;
    specs: Record<string, string | number>;
    boxContents: string;
    description: string;
    serialNumber: string | null;
    warrantyType: string;
    warrantyTerms: string;
    newSealedConfirmed: boolean;
    reviewNote: string | null;
    sellerVerification: string;
    shopAddress: string | null;
    ownerName: string;
    email: string | null;
    phone: string | null;
    serialDuplicates: number;
    photos: { id: string; kind: string; objectKey: string; whiteScore: number; width: number; height: number }[];
  };
  seller: SellerTerms | null;
  missing: string[];
}

export function AdminShopDetail() {
  const { productId } = useParams();
  const meta = useShopMeta();
  const [data, setData] = useState<Detail | null>(null);
  const [note, setNote] = useState("");
  const { msg, busy, run } = useAction();
  const load = useCallback(() => api.get<Detail>(`/admin/shop/products/${productId}`).then(setData), [productId]);
  useEffect(() => { load(); }, [load]);
  if (!data || !meta) return <Spinner />;
  const p = data.product;
  const decide = (decision: "approved" | "rejected", done: string) =>
    run(async () => { await api.post(`/admin/shop/products/${p.id}/decision`, { decision, note: note.trim() || undefined }); setNote(""); await load(); }, done);
  const fields = meta.fields.filter((f) => f.in[p.category]);
  return (
    <>
      <Link to="/admin/boutique" className="text-sm text-brand-700">Retour à la liste</Link>
      <PageTitle sub={`${shopLabel(p.category, "fr")} · ${statusLabel[p.status]} · ${p.sellerName} (${p.city}, ${p.country})`}>{p.brand} {p.model}</PageTitle>
      {msg && <div className="mb-4"><Alert kind={msg.kind}>{msg.text}</Alert></div>}
      {data.missing.length > 0 && <div className="mb-4"><Alert kind="error">Fiche incomplète : {data.missing.join(", ")}</Alert></div>}

      <section className="card mb-6 p-6">
        <h2 className="mb-3 font-display text-lg font-bold text-ink">Photos ({p.photos.length})</h2>
        <p className="mb-3 text-sm text-slate-600">Vérifiez que le fond est blanc uni, que l'appareil correspond au modèle annoncé et que l'emballage est scellé.</p>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {p.photos.map((ph) => (
            <a key={ph.id} href={fileUrl(ph.objectKey)!} target="_blank" rel="noreferrer" className="block rounded-xl border border-slate-200 bg-white p-2">
              <img src={fileUrl(ph.objectKey)!} alt={shopLabel(ph.kind, "fr")} className="aspect-square w-full object-contain" />
              <p className="mt-1 text-xs font-semibold text-ink">{shopLabel(ph.kind, "fr")}</p>
              <p className="text-xs text-slate-500">Fond blanc {ph.whiteScore} % · {ph.width} × {ph.height}</p>
            </a>
          ))}
        </div>
      </section>

      <div className="mb-6 grid gap-6 lg:grid-cols-2">
        <section className="card p-6 text-sm">
          <h2 className="mb-3 font-display text-lg font-bold text-ink">Fiche de l'appareil</h2>
          <dl className="divide-y divide-slate-100">
            <div className="flex justify-between gap-4 py-1.5"><dt className="text-slate-500">{p.category === "phone" ? "IMEI" : "Numéro de série"}</dt>
              <dd className="font-mono font-medium text-ink">{p.serialNumber ?? "-"}</dd></div>
            {fields.map((f) => (
              <div key={f.key} className="flex justify-between gap-4 py-1.5"><dt className="text-slate-500">{f.fr}{f.in[p.category] === "required" ? " *" : ""}</dt>
                <dd className="text-right font-medium text-ink">{specValue(f, p.specs[f.key], "fr") ?? "-"}</dd></div>
            ))}
            <div className="flex justify-between gap-4 py-1.5"><dt className="text-slate-500">Prix</dt><dd className="font-medium text-ink">{formatMoney(p.priceMinor, p.currency, "fr")} · stock {p.stock}</dd></div>
            <div className="flex justify-between gap-4 py-1.5"><dt className="text-slate-500">Neuf et scellé certifié</dt><dd className="font-medium text-ink">{p.newSealedConfirmed ? "Oui" : "Non"}</dd></div>
          </dl>
          {p.serialDuplicates > 0 && (
            <p className="mt-3 flex items-center gap-2 font-semibold text-red-700"><AlertTriangle className="h-4 w-4" />Ce numéro figure déjà sur {p.serialDuplicates} autre(s) fiche(s).</p>
          )}
          <h3 className="mt-4 font-semibold text-ink">Contenu de la boîte</h3>
          <p className="whitespace-pre-line text-slate-700">{p.boxContents}</p>
          <h3 className="mt-4 font-semibold text-ink">Description</h3>
          <p className="whitespace-pre-line text-slate-700">{p.description}</p>
          <h3 className="mt-4 font-semibold text-ink">Garantie : {p.warrantyMonths} mois, {shopLabel(p.warrantyType, "fr").toLowerCase()}</h3>
          <p className="whitespace-pre-line text-slate-700">{p.warrantyTerms}</p>
        </section>
        <section className="card p-6 text-sm">
          <h2 className="mb-3 font-display text-lg font-bold text-ink">Vendeur</h2>
          <p className="font-semibold text-ink">{p.sellerName} <Link to={`/p/${p.sellerSlug}`} className="font-normal text-brand-700">profil public</Link></p>
          <p className="text-slate-600">{p.ownerName} · {p.email ?? "-"} · {p.phone ?? "-"}</p>
          <p className="text-slate-600">{p.shopAddress ? `${p.shopAddress}, ` : ""}{p.city}, {p.country}</p>
          <p className="mt-1 flex items-center gap-1">
            {p.sellerVerification === "approved"
              ? <><CheckCircle2 className="h-4 w-4 text-emerald-600" />Professionnel vérifié</>
              : <><AlertTriangle className="h-4 w-4 text-amber-600" />Dossier du professionnel non validé ({p.sellerVerification})</>}
          </p>
          <div className="mt-4 border-t border-slate-100 pt-4">{data.seller ? <SellerTermsBox terms={data.seller} /> : <p className="text-red-700">Conditions de vente non renseignées.</p>}</div>
        </section>
      </div>

      {(p.status === "pending" || p.status === "approved") && (
        <section className="card space-y-3 p-6">
          <h2 className="font-display text-lg font-bold text-ink">{p.status === "pending" ? "Décision" : "Retirer de la boutique"}</h2>
          <textarea className="input min-h-20" value={note} onChange={(e) => setNote(e.target.value)}
            placeholder={p.status === "pending" ? "Motif (obligatoire en cas de refus, transmis au vendeur)" : "Motif du retrait, transmis au vendeur"} />
          <div className="flex flex-wrap gap-2">
            {p.status === "pending" && (
              <button className="btn-primary" disabled={busy || data.missing.length > 0} onClick={() => decide("approved", "Appareil validé : il est visible dans la boutique.")}>Valider et mettre en vente</button>
            )}
            <button className="btn-danger" disabled={busy} onClick={() => decide("rejected", p.status === "pending" ? "Appareil refusé." : "Appareil retiré de la boutique.")}>
              {p.status === "pending" ? "Refuser" : "Retirer"}
            </button>
          </div>
        </section>
      )}
      {p.reviewNote && p.status !== "pending" && <p className="mt-4 text-sm text-slate-600">Note de décision : {p.reviewNote}</p>}
    </>
  );
}

interface BrandRow { code: string; name: string; sortOrder: number; active: boolean; products: number }

function BrandLine({ row, save }: { row: BrandRow; save: (b: BrandRow) => void }) {
  const [v, setV] = useState(row);
  return (
    <tr className="border-t border-slate-100">
      <td className="px-3 py-1.5 font-mono text-xs">{row.code}</td>
      <td className="px-3 py-1.5"><input className="input py-1" value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} /></td>
      <td className="px-3 py-1.5"><input type="number" className="input w-20 py-1" value={v.sortOrder} onChange={(e) => setV({ ...v, sortOrder: Number(e.target.value) })} /></td>
      <td className="px-3 py-1.5 text-center">{row.products}</td>
      <td className="px-3 py-1.5"><input type="checkbox" className="accent-brand-700" checked={v.active} aria-label="Active" onChange={(e) => { const next = { ...v, active: e.target.checked }; setV(next); save(next); }} /></td>
      <td className="px-3 py-1.5 text-right"><button className="font-semibold text-brand-700" onClick={() => save(v)}>Enregistrer</button></td>
    </tr>
  );
}

export function AdminShopBrands() {
  const [brands, setBrands] = useState<BrandRow[] | null>(null);
  const [name, setName] = useState("");
  const { msg, run } = useAction();
  const load = useCallback(() => api.get<{ brands: BrandRow[] }>("/admin/shop/brands").then((d) => setBrands(d.brands)), []);
  useEffect(() => { load(); }, [load]);
  if (!brands) return <Spinner />;
  const save = (b: BrandRow) => run(async () => { await api.patch(`/admin/shop/brands/${b.code}`, { name: b.name, sortOrder: Number(b.sortOrder), active: b.active }); await load(); }, "Marque enregistrée.");
  return (
    <>
      <Link to="/admin/boutique" className="text-sm text-brand-700">Retour à la boutique</Link>
      <PageTitle sub="Marques que les vendeurs peuvent choisir. Une marque désactivée disparaît de la boutique.">Marques</PageTitle>
      {msg && <div className="mb-4"><Alert kind={msg.kind}>{msg.text}</Alert></div>}
      <section className="card space-y-4 p-6">
        <form className="flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); run(async () => { await api.post("/admin/shop/brands", { name }); setName(""); await load(); }, "Marque ajoutée."); }}>
          <label><span className="label">Nouvelle marque</span><input className="input" required minLength={2} maxLength={80} value={name} onChange={(e) => setName(e.target.value)} placeholder="ex. Xiaomi" /></label>
          <button className="btn-primary"><Plus className="h-4 w-4" />Ajouter</button>
        </form>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-ivory text-left text-xs uppercase tracking-wide text-slate-500">
              <tr><th className="px-3 py-2">Code</th><th className="px-3 py-2">Nom</th><th className="px-3 py-2">Ordre</th><th className="px-3 py-2">En vente</th><th className="px-3 py-2">Active</th><th /></tr>
            </thead>
            <tbody>{brands.map((b) => <BrandLine key={b.code} row={b} save={save} />)}</tbody>
          </table>
        </div>
      </section>
    </>
  );
}
