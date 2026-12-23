import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { Link, useLocation } from "react-router";
import { CheckCircle2, Clock, MapPin, Package } from "lucide-react";
import { Alert, Field, Spinner } from "../../components/ui";
import { api, fileUrl, formatMoney } from "../../lib/api";
import { useAuth } from "../../lib/auth";
import { useI18n } from "../../lib/i18n";
import { formatDateTime } from "../../lib/jobs";
import { useStoreAction } from "../../lib/store";
import { startOfferRing } from "../../lib/calls";
import { locate } from "../../lib/storeZone";

export interface Supplier {
  userId: string; nif: string; status: "active" | "suspended"; createdAt: string;
  lat?: number | null; lng?: number | null; city?: string | null; locatedAt?: string | null;
}
interface HouseProduct {
  id: string; name: string; brand: string; categoryCode: string; categoryFr: string; categoryEn: string; priceMinor: number | null;
  currency: string; photoKey: string | null; offered: boolean;
}
interface Request {
  id: string; number: string; productName: string; variantLabel: string; quantity: number; supplierMinor: number; currency: string;
  deliveryCity: string; createdAt: string; deadlineAt: string | null;
}
interface SuppliedOrder {
  id: string; number: string; status: string; productName: string; variantLabel: string; quantity: number; supplierMinor: number;
  currency: string; acceptedAt: string | null; paidAt: string | null;
}
export interface SupplierData { supplier: Supplier | null; products: HouseProduct[]; requests: Request[]; orders: SuppliedOrder[] }

/** The suppliers' application this page is in: NOHIVO STORE (/store) or NOHIVO LINGERIE (/lingerie). */
export function useSupplierApp() {
  const { pathname } = useLocation();
  const lingerie = pathname === "/lingerie" || pathname.startsWith("/lingerie/");
  return lingerie
    ? { app: "lingerie" as const, base: "/lingerie", query: "?app=lingerie" }
    : { app: "store" as const, base: "/store", query: "" };
}

export function useSupplier() {
  const { user } = useAuth();
  const { query } = useSupplierApp();
  const [data, setData] = useState<SupplierData | null>(null);
  const load = useCallback(() => api.get<SupplierData>(`/me/store/supplier${query}`).then(setData).catch(() => setData({ supplier: null, products: [], requests: [], orders: [] })), [query]);
  useEffect(() => { if (user) load(); else setData(null); }, [user, load]);
  return { data, load };
}

const ORDER_STATUS: Record<string, { fr: string; en: string }> = {
  confirmed: { fr: "À remettre à NOHIVO", en: "To hand to NOHIVO" },
  prepared: { fr: "À remettre à NOHIVO", en: "To hand to NOHIVO" },
  invoiced: { fr: "À remettre à NOHIVO", en: "To hand to NOHIVO" },
  shipping: { fr: "En livraison", en: "Being delivered" },
  delivered: { fr: "Livré", en: "Delivered" },
  received: { fr: "Reçu par le client", en: "Received by the client" },
  closed: { fr: "Payé", en: "Paid" },
  cancelled: { fr: "Annulée", en: "Cancelled" },
  returned: { fr: "Retournée", en: "Returned" },
};

function SignIn() {
  const { base } = useSupplierApp();
  const { lang } = useI18n();
  const l = (fr: string, en: string) => (lang === "en" ? en : fr);
  return (
    <div className="card mx-auto max-w-md space-y-4 p-6 text-center">
      <h1 className="font-display text-2xl font-bold text-ink">{l("Espace fournisseurs", "Suppliers' space")}</h1>
      <p className="text-slate-600">{l("Proposez vos produits à NOHIVO avec votre compte NOHIVO. NOHIVO vend et livre, vous êtes payé à la livraison.", "Offer your products to NOHIVO with your NOHIVO account. NOHIVO sells and delivers, you are paid at delivery.")}</p>
      <Link to={`/connexion?next=${base}`} className="btn-primary inline-flex">{l("Se connecter", "Sign in")}</Link>
      <p className="text-sm"><Link to={`/inscription?next=${base}`} className="font-semibold text-brand-700">{l("Créer un compte NOHIVO", "Create a NOHIVO account")}</Link></p>
    </div>
  );
}

/** Becoming a supplier: the NOHIVO account and the tax number (NIF). */
function BecomeSupplier({ onDone, initial }: { onDone: () => void; initial?: string }) {
  const { lang } = useI18n();
  const l = (fr: string, en: string) => (lang === "en" ? en : fr);
  const action = useStoreAction();
  const [nif, setNif] = useState(initial ?? "");
  const submit = (e: FormEvent) => { e.preventDefault(); action.run(() => api.post("/me/store/supplier", { nif }).then(onDone)); };
  return (
    <form onSubmit={submit} className="card mx-auto max-w-md space-y-4 p-6">
      <h1 className="font-display text-2xl font-bold text-ink">{l("Devenir fournisseur NOHIVO", "Become a NOHIVO supplier")}</h1>
      <ul className="space-y-2 text-sm text-slate-700">
        <li className="flex gap-2"><CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-600" aria-hidden="true" />{l("Cochez les produits que vous pouvez fournir en moins de 2 heures", "Tick the products you can supply within 2 hours")}</li>
        <li className="flex gap-2"><CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-600" aria-hidden="true" />{l("NOHIVO vend, récupère le produit et livre le client", "NOHIVO sells, collects the product and delivers the client")}</li>
        <li className="flex gap-2"><CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-600" aria-hidden="true" />{l("Payé dans votre portefeuille dès que le client confirme la livraison (90 % du prix)", "Paid in your wallet as soon as the client confirms delivery (90 % of the price)")}</li>
      </ul>
      <Field label={l("Votre NIF (numéro d'identifiant fiscal)", "Your tax number (NIF)")}>
        <input className="input uppercase" value={nif} onChange={(e) => setNif(e.target.value)} placeholder="Ex. : M012345678901A" required minLength={6} maxLength={40} />
      </Field>
      {action.msg && <Alert kind={action.msg.kind}>{action.msg.text}</Alert>}
      <button className="btn-primary w-full" disabled={action.busy || nif.trim().length < 6}>{l("Devenir fournisseur", "Become a supplier")}</button>
    </form>
  );
}

/** Supplier home: requests to confirm and orders taken. */
export function StoreSupplierPage() {
  const { base } = useSupplierApp();
  const { user, loading } = useAuth();
  const { data, load } = useSupplier();
  if (loading) return <Spinner />;
  if (!user) return <SignIn />;
  if (!data) return <Spinner />;
  if (!data.supplier) return <BecomeSupplier onDone={() => window.location.assign(`${base}/produits`)} />;
  const ticked = data.products.filter((p) => p.offered).length;
  return (
    <SupplierHome data={data as SupplierData & { supplier: Supplier }} load={load} ticked={ticked} />
  );
}

/** Rings loudly (like a call) when a client's order arrives, until the supplier looks at it or for 30 seconds. */
function useRequestRing(ids: string[], load: () => unknown) {
  const seen = useRef<Set<string> | null>(null);
  const stop = useRef<(() => void) | null>(null);
  const key = ids.join(",");
  useEffect(() => {
    const fresh = seen.current ? ids.filter((id) => !seen.current!.has(id)) : [];
    seen.current = new Set(ids);
    if (fresh.length && !stop.current) {
      const s = startOfferRing(30);
      stop.current = s;
      setTimeout(() => { if (stop.current === s) stop.current = null; }, 30_000);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  useEffect(() => {
    const t = setInterval(() => { if (document.visibilityState === "visible") void load(); }, 8000);
    const silence = () => { stop.current?.(); stop.current = null; };
    window.addEventListener("pointerdown", silence);
    return () => { clearInterval(t); window.removeEventListener("pointerdown", silence); silence(); };
  }, [load]);
}

function SupplierHome({ data, load, ticked }: { data: SupplierData & { supplier: Supplier }; load: () => unknown; ticked: number }) {
  const { base } = useSupplierApp();
  const { lang } = useI18n();
  const l = (fr: string, en: string) => (lang === "en" ? en : fr);
  const action = useStoreAction();
  useRequestRing(data.requests.map((r) => r.id), load);
  const located = data.supplier.lat != null && data.supplier.lng != null;
  const saveLocation = () => action.run(async () => {
    const p = await locate().catch(() => { throw new Error(l("Autorisez la position du téléphone pour enregistrer l'emplacement.", "Allow the phone's location to save the place.")); });
    await api.put("/me/store/supplier/location", { lat: p.lat, lng: p.lng });
    await load();
  }, l("Emplacement de votre boutique enregistré.", "Your shop's location is saved."));
  return (
    <div className="mx-auto max-w-3xl space-y-5">
      {data.supplier.status === "suspended" && <Alert>{l("Votre compte fournisseur est suspendu : vous ne recevez plus de demandes.", "Your supplier account is suspended: you no longer receive requests.")}</Alert>}
      <Link to={`${base}/produits`} className="card flex items-center justify-between gap-4 p-5 transition hover:shadow-md">
        <span>
          <span className="block font-display text-lg font-bold text-ink">{l("Mes produits", "My products")}</span>
          <span className="block text-sm text-slate-600">{ticked
            ? l(`${ticked} produit${ticked > 1 ? "s" : ""} coché${ticked > 1 ? "s" : ""} sur ${data.products.length}`, `${ticked} of ${data.products.length} products ticked`)
            : l("Cochez les produits que vous pouvez fournir en moins de 2 heures", "Tick the products you can supply within 2 hours")}</span>
        </span>
        <Package className="h-6 w-6 shrink-0 text-gold-600" aria-hidden="true" />
      </Link>

      <div className="card flex items-center justify-between gap-4 p-5">
        <span>
          <span className="block font-display text-lg font-bold text-ink">{l("Emplacement de ma boutique", "My shop's location")}</span>
          <span className="block text-sm text-slate-600">{located
            ? l("Enregistré", "Saved")
            : l("Les clients proches de vous ne voient vos produits qu'une fois l'emplacement enregistré", "Clients near you see your products once the location is saved")}</span>
        </span>
        <button type="button" className={located ? "btn-outline shrink-0 px-3" : "btn-primary shrink-0 px-3"} disabled={action.busy} onClick={saveLocation}>
          <MapPin className="h-4 w-4" aria-hidden="true" />{located ? l("Mettre à jour", "Update") : l("Ici", "Here")}
        </button>
      </div>

      <section className="space-y-3">
        <h2 className="font-display text-xl font-bold text-ink">{l("Demandes à confirmer", "Requests to confirm")}</h2>
        {action.msg && <Alert kind={action.msg.kind}>{action.msg.text}</Alert>}
        {data.requests.length === 0 ? (
          <p className="text-sm text-slate-600">{l("Aucune demande pour l'instant. Votre téléphone sonne à chaque commande d'un produit coché.", "No request right now. Your phone rings for each order of a ticked product.")}</p>
        ) : data.requests.map((r) => (
          <div key={r.id} className="card space-y-3 p-4">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <p className="font-semibold text-ink">{r.productName}</p>
                <p className="text-sm text-slate-600">{r.variantLabel} · {r.quantity} × · {r.deliveryCity}</p>
              </div>
              <p className="text-right">
                <span className="block font-display text-lg font-bold text-ink">{formatMoney(r.supplierMinor, r.currency, lang)}</span>
                <span className="block text-xs text-slate-500">{l("pour vous", "for you")}</span>
              </p>
            </div>
            {r.deadlineAt && (
              <p className="flex items-center gap-1 text-sm text-amber-800"><Clock className="h-4 w-4" aria-hidden="true" />{l("À mettre à disposition avant", "To make available before")} {formatDateTime(r.deadlineAt, lang)}</p>
            )}
            <button className="btn-primary w-full" disabled={action.busy}
              onClick={() => action.run(() => api.post(`/me/store/supplier/requests/${r.id}/accept`).then(load), l("Confirmé : NOHIVO vient récupérer le produit.", "Confirmed: NOHIVO will collect the product."))}>
              {l("Je l'ai, je confirme", "I have it, I confirm")}
            </button>
          </div>
        ))}
      </section>

      <section className="space-y-3">
        <h2 className="font-display text-xl font-bold text-ink">{l("Mes commandes", "My orders")}</h2>
        {data.orders.length === 0 ? <p className="text-sm text-slate-600">{l("Aucune commande pour l'instant.", "No order yet.")}</p> : (
          <ul className="space-y-2">
            {data.orders.map((o) => (
              <li key={o.id} className="card flex items-center justify-between gap-3 p-3">
                <span className="min-w-0">
                  <span className="block truncate font-semibold text-ink">{o.productName}</span>
                  <span className="block text-xs text-slate-500">{o.number} · {o.variantLabel} · {(ORDER_STATUS[o.status] ?? { fr: o.status, en: o.status })[lang === "en" ? "en" : "fr"]}</span>
                </span>
                <span className="shrink-0 font-semibold text-ink">{formatMoney(o.supplierMinor, o.currency, lang)}</span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

/** The products the supplier can make available to NOHIVO within 2 hours of a client's order. */
export function StoreSupplierProductsPage() {
  const { user, loading } = useAuth();
  const { lang } = useI18n();
  const l = (fr: string, en: string) => (lang === "en" ? en : fr);
  const { data, load } = useSupplier();
  const { query } = useSupplierApp();
  const action = useStoreAction();
  const [picked, setPicked] = useState<Set<string> | null>(null);
  useEffect(() => { if (data) setPicked(new Set(data.products.filter((p) => p.offered).map((p) => p.id))); }, [data]);
  const groups = useMemo(() => {
    const m = new Map<string, HouseProduct[]>();
    for (const p of data?.products ?? []) {
      const k = lang === "en" ? p.categoryEn : p.categoryFr;
      m.set(k, [...(m.get(k) ?? []), p]);
    }
    return [...m.entries()];
  }, [data, lang]);
  if (loading) return <Spinner />;
  if (!user) return <SignIn />;
  if (!data || !picked) return <Spinner />;
  if (!data.supplier) return <BecomeSupplier onDone={load} />;
  const toggle = (id: string) => setPicked((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const toggleGroup = (items: HouseProduct[], on: boolean) => setPicked((s) => { const n = new Set(s); for (const p of items) { if (on) n.add(p.id); else n.delete(p.id); } return n; });
  const save = () => action.run(() => api.put(`/me/store/supplier/offers${query}`, { productIds: [...picked] }).then(load), l("Enregistré.", "Saved."));
  return (
    <div className="mx-auto max-w-3xl space-y-5 pb-24">
      <div>
        <h1 className="font-display text-2xl font-bold text-ink">{l("Mes produits", "My products")}</h1>
        <p className="text-sm text-slate-600">{l("Cochez ce que vous pouvez mettre à disposition de NOHIVO en moins de 2 heures après la commande d'un client.", "Tick what you can make available to NOHIVO within 2 hours of a client's order.")}</p>
      </div>
      {groups.map(([name, items]) => {
        const all = items.every((p) => picked.has(p.id));
        return (
          <section key={name} className="card p-4">
            <div className="mb-2 flex items-center justify-between gap-2">
              <h2 className="font-display text-lg font-bold text-ink">{name}</h2>
              <button type="button" className="text-sm font-semibold text-brand-700" onClick={() => toggleGroup(items, !all)}>{all ? l("Tout décocher", "Untick all") : l("Tout cocher", "Tick all")}</button>
            </div>
            <ul className="divide-y divide-slate-100">
              {items.map((p) => (
                <li key={p.id}>
                  <label className="flex cursor-pointer items-center gap-3 py-2">
                    <input type="checkbox" className="h-5 w-5" checked={picked.has(p.id)} onChange={() => toggle(p.id)} />
                    {p.photoKey ? <img src={fileUrl(p.photoKey)!} alt="" className="h-10 w-10 shrink-0 rounded-lg object-cover" /> : <span className="h-10 w-10 shrink-0 rounded-lg bg-slate-100" />}
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-semibold text-ink">{p.name}</span>
                      <span className="block text-xs text-slate-500">{p.brand}{p.priceMinor != null ? ` · ${l("dès", "from")} ${formatMoney(p.priceMinor, p.currency, lang)}` : ""}</span>
                    </span>
                  </label>
                </li>
              ))}
            </ul>
          </section>
        );
      })}
      <div className="fixed inset-x-0 bottom-16 z-20 border-t border-slate-200 bg-white/95 p-3 backdrop-blur sm:bottom-0">
        <div className="mx-auto flex max-w-3xl items-center gap-3">
          <span className="flex-1 text-sm text-slate-600">{l(`${picked.size} coché${picked.size > 1 ? "s" : ""}`, `${picked.size} ticked`)}</span>
          {action.msg && <span className={`text-sm ${action.msg.kind === "error" ? "text-red-700" : "text-emerald-700"}`}>{action.msg.text}</span>}
          <button className="btn-primary" disabled={action.busy} onClick={save}>{l("Enregistrer", "Save")}</button>
        </div>
      </div>
    </div>
  );
}
