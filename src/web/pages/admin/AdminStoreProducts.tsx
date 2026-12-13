import { useCallback, useEffect, useState } from "react";
import { Link, useParams, useSearchParams } from "react-router";
import { ArrowLeft } from "lucide-react";
import { Alert, Field, PageTitle, Spinner } from "../../components/ui";
import { api, fileUrl, formatMoney } from "../../lib/api";
import { useAuth } from "../../lib/auth";
import { formatDate, formatDateTime } from "../../lib/jobs";
import { useStoreAction } from "../../lib/store";
import { PRODUCT_STATUS_LABELS, catName, useStoreMeta, variantLabel, type ProductStatus, type Variant } from "../../lib/storeCatalog";
import { ProductStatusChip } from "../store/StoreSellerCatalog";

const TABS: ProductStatus[] = ["pending", "approved", "hidden", "suspended", "rejected", "draft"];

interface Row {
  id: string; code: string; name: string; model: string; status: ProductStatus; category: string; brand: string; currency: string;
  warrantyMonths: number; submittedAt: string | null; shopName: string | null; shopCode: string; priceMinor: number | null; available: number; photos: number;
}

/** NOHIVO ADMIN > NOHIVO STORE · Produits: compliance check, hiding and suspension of products. */
export function AdminStoreProducts() {
  const [params, setParams] = useSearchParams();
  const status = (params.get("statut") ?? "pending") as ProductStatus;
  const [q, setQ] = useState("");
  const [rows, setRows] = useState<Row[] | null>(null);
  const [counts, setCounts] = useState<Record<string, number>>({});
  const meta = useStoreMeta();
  const { user } = useAuth();
  useEffect(() => {
    setRows(null);
    const t = setTimeout(() => api.get<{ products: Row[]; counts: { status: string; n: number }[] }>(`/admin/store/catalog/products?status=${status}${q ? `&q=${encodeURIComponent(q)}` : ""}`)
      .then((d) => { setRows(d.products); setCounts(Object.fromEntries(d.counts.map((c) => [c.status, c.n]))); }).catch(() => setRows([])), q ? 300 : 0);
    return () => clearTimeout(t);
  }, [status, q]);
  return (
    <>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <PageTitle sub="Contrôle de conformité avant publication : appareil neuf, fiche complète, garantie d'au moins 12 mois, photos, prix et stock.">NOHIVO STORE · Produits</PageTitle>
        {user?.permissions.includes("store.products") && <Link to="/admin/store/marques" className="btn-outline">Marques</Link>}
      </div>
      <div className="mb-4 flex flex-wrap gap-2">
        {TABS.map((s) => (
          <button key={s} onClick={() => setParams({ statut: s })}
            className={`rounded-full border px-3 py-1.5 text-sm font-semibold ${status === s ? "border-brand-800 bg-brand-800 text-gold-100" : "border-slate-200 bg-white text-slate-700"}`}>
            {PRODUCT_STATUS_LABELS[s].fr} <span className="opacity-70">{counts[s] ?? 0}</span>
          </button>
        ))}
      </div>
      <input className="input mb-4 max-w-sm" placeholder="Rechercher un produit, un code SP ou une boutique…" value={q} onChange={(e) => setQ(e.target.value)} />
      {!rows ? <Spinner /> : rows.length === 0 ? <p className="card p-8 text-center text-slate-600">Aucun produit.</p> : (
        <div className="card overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-ivory text-left text-xs uppercase tracking-wide text-slate-500">
              <tr><th className="px-3 py-2">Produit</th><th className="px-3 py-2">Boutique</th><th className="px-3 py-2">Prix dès</th><th className="px-3 py-2">Stock</th><th className="px-3 py-2">Envoyé</th><th /></tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id} className="border-t border-slate-100">
                  <td className="px-3 py-2"><p className="font-semibold text-ink">{r.name}</p><p className="text-xs text-slate-500">{r.code} · {r.brand} · {catName(meta?.categories.find((c) => c.code === r.category), "fr")} · {r.photos} photo(s) · {r.warrantyMonths} mois</p></td>
                  <td className="px-3 py-2">{r.shopName}<p className="text-xs text-slate-500">{r.shopCode}</p></td>
                  <td className="px-3 py-2">{r.priceMinor != null ? formatMoney(r.priceMinor, r.currency, "fr") : "—"}</td>
                  <td className="px-3 py-2">{r.available}</td>
                  <td className="px-3 py-2">{r.submittedAt ? formatDate(r.submittedAt, "fr") : "—"}</td>
                  <td className="px-3 py-2 text-right"><Link to={`/admin/store/produits/${r.id}`} className="font-semibold text-brand-700">Examiner</Link></td>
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
  product: {
    id: string; code: string; status: ProductStatus; name: string; model: string; description: string; specs: Record<string, string | number>;
    boxContents: string | null; category: string; subcategory: string | null; brand: string; currency: string; warrantyMonths: number;
    warrantyType: string; warrantyProvider: string; warrantyTerms: string; warrantyExclusions: string | null; returnDays: number; returnPolicy: string;
    deliveryDaysMin: number; deliveryDaysMax: number; newConfirmed: boolean; reviewNote: string | null; submittedAt: string | null; views: number;
    shopId: string; shopCode: string; shopName: string | null; shopStatus: string;
  };
  variants: Variant[];
  photos: { id: string; objectKey: string }[];
  serials: { id: string; variantId: string; kind: string; value: string; status: string }[];
  events: { id: string; fromStatus: string | null; toStatus: ProductStatus; note: string | null; createdAt: string; actorName: string }[];
  movements: { id: string; variantId: string; kind: string; quantity: number; onHandAfter: number; reason: string | null; createdAt: string }[];
  sameModel: { id: string; name: string; shopName: string; priceMinor: number | null; currency: string }[];
}

export function AdminStoreProductDetail() {
  const { productId } = useParams();
  const { user } = useAuth();
  const can = user?.permissions.includes("store.products");
  const meta = useStoreMeta();
  const [d, setD] = useState<Detail | null>(null);
  const [note, setNote] = useState("");
  const action = useStoreAction();
  const load = useCallback(() => api.get<Detail>(`/admin/store/catalog/products/${productId}`).then(setD), [productId]);
  useEffect(() => { load(); }, [load]);
  if (!d) return <Spinner />;
  const p = d.product;
  const decide = (a: string) => action.run(() => api.post(`/admin/store/catalog/products/${p.id}/decision`, { action: a, note: note.trim() || undefined }).then(() => { setNote(""); return load(); }), "Décision enregistrée.");
  const specs = (meta?.specFields ?? []).filter((f) => p.specs[f.key] !== undefined);
  return (
    <div className="space-y-5">
      <Link to="/admin/store/produits" className="inline-flex items-center gap-1 text-sm font-semibold text-brand-700"><ArrowLeft className="h-4 w-4" aria-hidden="true" />Produits</Link>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <PageTitle sub={<>{p.code} · {p.brand} · modèle {p.model} · <Link to={`/admin/store/${p.shopId}`} className="font-semibold text-brand-700">{p.shopName} ({p.shopCode})</Link></>}>{p.name}</PageTitle>
        <ProductStatusChip status={p.status} />
      </div>
      {action.msg && <Alert kind={action.msg.kind}>{action.msg.text}</Alert>}
      {p.shopStatus !== "active" && <Alert kind="info">La boutique n'est pas activée : le produit n'est pas visible des clients.</Alert>}
      {can && (
        <section className="card space-y-3 p-5">
          <h2 className="font-display text-lg font-bold">Décision</h2>
          <Field label="Message au vendeur (obligatoire pour refuser, masquer ou suspendre)"><textarea className="input min-h-16" value={note} onChange={(e) => setNote(e.target.value)} maxLength={2000} /></Field>
          <div className="flex flex-wrap gap-2">
            {p.status === "pending" && <button className="btn-primary" disabled={action.busy} onClick={() => decide("approve")}>Publier</button>}
            {p.status === "pending" && <button className="btn-outline text-red-700" disabled={action.busy} onClick={() => decide("reject")}>Refuser</button>}
            {p.status === "approved" && <button className="btn-outline" disabled={action.busy} onClick={() => decide("hide")}>Masquer</button>}
            {["approved", "pending", "hidden", "draft", "rejected"].includes(p.status) && <button className="btn-outline text-red-700" disabled={action.busy} onClick={() => decide("suspend")}>Suspendre (produit suspect)</button>}
            {["hidden", "suspended"].includes(p.status) && <button className="btn-primary" disabled={action.busy} onClick={() => decide("restore")}>Remettre en vente</button>}
          </div>
        </section>
      )}
      <section className="card grid gap-4 p-5 lg:grid-cols-2">
        <div className="grid grid-cols-3 gap-2">
          {d.photos.map((ph) => <a key={ph.id} href={fileUrl(ph.objectKey)!} target="_blank" rel="noreferrer" className="aspect-square overflow-hidden rounded-xl border border-slate-200 bg-white"><img src={fileUrl(ph.objectKey)!} alt="" className="h-full w-full object-contain" /></a>)}
        </div>
        <div className="space-y-2 text-sm">
          <p><span className="text-slate-500">Catégorie :</span> {catName(meta?.categories.find((c) => c.code === p.category), "fr")}{p.subcategory ? ` / ${catName(meta?.categories.find((c) => c.code === p.subcategory), "fr")}` : ""}</p>
          <p><span className="text-slate-500">Garantie :</span> {p.warrantyMonths} mois · {p.warrantyType === "manufacturer" ? "constructeur" : "commerciale"} · {p.warrantyProvider}</p>
          <p className="whitespace-pre-wrap text-slate-700">{p.warrantyTerms}</p>
          {p.warrantyExclusions && <p className="whitespace-pre-wrap text-xs text-slate-600">Exclusions : {p.warrantyExclusions}</p>}
          <p><span className="text-slate-500">Retour :</span> {p.returnDays} jours · <span className="text-slate-500">Livraison :</span> {p.deliveryDaysMin} à {p.deliveryDaysMax} jours</p>
          <p className={p.newConfirmed ? "text-emerald-700" : "font-semibold text-red-700"}>{p.newConfirmed ? "Neuf et authentique confirmé par le vendeur" : "Confirmation « neuf et authentique » absente"}</p>
        </div>
      </section>
      <section className="card space-y-2 p-5 text-sm">
        <h2 className="font-display text-lg font-bold">Description</h2>
        <p className="whitespace-pre-wrap text-slate-700">{p.description}</p>
        {p.boxContents && <p className="text-slate-600">Dans la boîte : {p.boxContents}</p>}
        {specs.length > 0 && (
          <dl className="mt-2 grid gap-1 sm:grid-cols-2">{specs.map((f) => <div key={f.key}><dt className="inline text-slate-500">{f.fr} : </dt><dd className="inline font-semibold">{String(p.specs[f.key])}{f.unit ? ` ${f.unit}` : ""}</dd></div>)}</dl>
        )}
      </section>
      <section className="card space-y-3 p-5 text-sm">
        <h2 className="font-display text-lg font-bold">Variantes, stock et numéros</h2>
        {d.variants.map((v) => {
          const serials = d.serials.filter((s) => s.variantId === v.id);
          return (
            <div key={v.id} className="rounded-xl border border-slate-200 p-3">
              <p className="font-semibold">{variantLabel(v, "fr")} · {formatMoney(v.priceMinor, p.currency, "fr")} {!v.active && <span className="text-xs text-slate-500">(désactivée)</span>}</p>
              <p className="text-slate-600">En boutique {v.onHand} · réservé {v.reserved} · seuil d'alerte {v.lowStockThreshold}</p>
              {serials.length > 0 && <p className="mt-1 break-all font-mono text-xs text-slate-600">{serials.map((s) => `${s.kind.toUpperCase()} ${s.value}${s.status !== "available" ? ` (${s.status})` : ""}`).join(" · ")}</p>}
            </div>
          );
        })}
        {d.sameModel.length > 0 && (
          <div>
            <p className="font-semibold text-ink">Même modèle dans d'autres boutiques</p>
            <ul className="text-slate-600">{d.sameModel.map((o) => <li key={o.id}><Link to={`/admin/store/produits/${o.id}`} className="text-brand-700">{o.name}</Link> · {o.shopName} · {o.priceMinor != null ? formatMoney(o.priceMinor, o.currency, "fr") : "—"}</li>)}</ul>
          </div>
        )}
        {d.movements.length > 0 && (
          <details><summary className="cursor-pointer font-semibold">Mouvements de stock ({d.movements.length})</summary>
            <ul className="mt-2 text-xs text-slate-600">{d.movements.map((m) => <li key={m.id}>{formatDateTime(m.createdAt, "fr")} · {m.kind} {m.quantity > 0 ? `+${m.quantity}` : m.quantity} → {m.onHandAfter}{m.reason ? ` · ${m.reason}` : ""}</li>)}</ul>
          </details>
        )}
      </section>
      <section className="card space-y-2 p-5 text-sm">
        <h2 className="font-display text-lg font-bold">Historique</h2>
        <ol className="space-y-1">{d.events.map((e) => (
          <li key={e.id} className="flex flex-wrap gap-2"><span className="text-xs text-slate-500">{formatDateTime(e.createdAt, "fr")}</span>
            <span className="font-semibold">{PRODUCT_STATUS_LABELS[e.toStatus].fr}</span>{e.note && <span className="text-slate-600">{e.note}</span>}{e.actorName && <span className="text-xs text-slate-500">· {e.actorName}</span>}</li>
        ))}</ol>
      </section>
    </div>
  );
}

export function AdminStoreBrands() {
  const [rows, setRows] = useState<{ code: string; name: string; active: boolean; products: number }[] | null>(null);
  const [name, setName] = useState("");
  const action = useStoreAction();
  const load = useCallback(() => api.get<{ brands: { code: string; name: string; active: boolean; products: number }[] }>("/admin/store/catalog/brands").then((r) => setRows(r.brands)), []);
  useEffect(() => { load(); }, [load]);
  if (!rows) return <Spinner />;
  return (
    <div className="space-y-4">
      <Link to="/admin/store/produits" className="inline-flex items-center gap-1 text-sm font-semibold text-brand-700"><ArrowLeft className="h-4 w-4" aria-hidden="true" />Produits</Link>
      <PageTitle>NOHIVO STORE · Marques</PageTitle>
      {action.msg && <Alert kind={action.msg.kind}>{action.msg.text}</Alert>}
      <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); action.run(() => api.post("/admin/store/catalog/brands", { name }).then(() => { setName(""); return load(); })); }}>
        <input className="input max-w-xs" value={name} onChange={(e) => setName(e.target.value)} placeholder="Nouvelle marque agréée" maxLength={80} required />
        <button className="btn-primary" disabled={action.busy}>Ajouter</button>
      </form>
      <div className="card divide-y divide-slate-100">
        {rows.map((b) => (
          <div key={b.code} className="flex items-center justify-between px-4 py-2 text-sm">
            <span className={b.active ? "font-semibold" : "text-slate-400"}>{b.name} <span className="text-xs text-slate-500">· {b.products} produit(s)</span></span>
            <button className="btn-outline px-3 py-1 text-xs" onClick={() => action.run(() => api.patch(`/admin/store/catalog/brands/${b.code}`, { active: !b.active }).then(load))}>{b.active ? "Désactiver" : "Activer"}</button>
          </div>
        ))}
      </div>
    </div>
  );
}
