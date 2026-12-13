import { useCallback, useEffect, useState, type ReactNode } from "react";
import { Link, useParams, useSearchParams } from "react-router";
import { ArrowLeft, FileText } from "lucide-react";
import { Alert, Field, PageTitle, Spinner } from "../../components/ui";
import { api, formatMoney, toMinor } from "../../lib/api";
import { useAuth } from "../../lib/auth";
import { formatDate, formatDateTime } from "../../lib/jobs";
import { useCountries } from "../../lib/ref";
import { percent, useStoreAction } from "../../lib/store";
import { ORDER_STATUS, type StoreOrderStatus } from "../../lib/storeOrders";
import { OrderChip } from "../store/StoreOrders";

const STATUS_ORDER: StoreOrderStatus[] = ["paid", "confirmed", "prepared", "invoiced", "shipping", "received", "closed", "cancelled", "returned"];
const FINANCE_LABELS: Record<string, string> = {
  payment_received: "Paiement reçu", commission: "Commission NOHIVO", seller_due: "Dû au vendeur", seller_paid: "Versé au vendeur",
  delivery_fee: "Livraison payée par NOHIVO", refund: "Remboursement", cancellation: "Annulation", correction: "Correction",
};
const CARRIERS: [string, string][] = [["nohivo", "Livreurs NOHIVO"], ["carrier", "Transporteur partenaire"], ["seller", "Le vendeur lui-même"]];

function Box({ title, children, right }: { title: string; children: ReactNode; right?: ReactNode }) {
  return (
    <section className="card space-y-3 p-5">
      <div className="flex items-center justify-between gap-2"><h2 className="font-display text-lg font-bold text-ink">{title}</h2>{right}</div>
      {children}
    </section>
  );
}

interface Row {
  id: string; number: string; status: StoreOrderStatus; productName: string; variantLabel: string; quantity: number; totalMinor: number; currency: string;
  deliveryCity: string; createdAt: string; payoutDueAt: string | null; shopName: string | null; shopCode: string;
}

/** NOHIVO ADMIN > NOHIVO STORE > Commandes. */
export function AdminStoreOrders() {
  const [params, setParams] = useSearchParams();
  const status = params.get("statut") ?? "";
  const [q, setQ] = useState("");
  const [d, setD] = useState<{ orders: Row[]; counts: { status: StoreOrderStatus; n: number }[] } | null>(null);
  useEffect(() => {
    const t = setTimeout(() => {
      api.get<NonNullable<typeof d>>(`/admin/store/sales/orders?${new URLSearchParams({ ...(status ? { status } : {}), ...(q ? { q } : {}) })}`).then(setD).catch(() => setD({ orders: [], counts: [] }));
    }, 250);
    return () => clearTimeout(t);
  }, [status, q]);
  const n = (s: string) => d?.counts.find((c) => c.status === s)?.n ?? 0;
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <PageTitle>NOHIVO STORE · Commandes</PageTitle>
        <div className="flex gap-3 text-sm font-semibold text-brand-700">
          <Link to="/admin/store/finance">Finance</Link><Link to="/admin/store/ventes">Livraison et factures</Link>
        </div>
      </div>
      <div className="flex flex-wrap gap-1.5">
        <button className={`rounded-full px-3 py-1.5 text-sm font-semibold ${!status ? "bg-ink text-white" : "bg-slate-100 text-slate-700"}`} onClick={() => setParams({})}>Toutes</button>
        {STATUS_ORDER.map((s) => (
          <button key={s} className={`rounded-full px-3 py-1.5 text-sm font-semibold ${status === s ? "bg-ink text-white" : "bg-slate-100 text-slate-700"}`} onClick={() => setParams({ statut: s })}>
            {ORDER_STATUS[s].fr} · {n(s)}
          </button>
        ))}
      </div>
      <input className="input" placeholder="N° de commande, produit, boutique, client" value={q} onChange={(e) => setQ(e.target.value)} />
      {!d ? <Spinner /> : d.orders.length === 0 ? <p className="card p-8 text-center text-slate-600">Aucune commande.</p> : (
        <ul className="space-y-2">
          {d.orders.map((o) => (
            <li key={o.id}>
              <Link to={`/admin/store/commandes/${o.id}`} className="card flex items-center justify-between gap-3 p-3">
                <span className="min-w-0">
                  <span className="block truncate font-semibold text-ink">{o.productName}{o.quantity > 1 ? ` × ${o.quantity}` : ""}</span>
                  <span className="block text-xs text-slate-500">{o.number} · {o.shopName ?? o.shopCode} · {o.deliveryCity} · {formatDate(o.createdAt, "fr")} · {formatMoney(o.totalMinor, o.currency, "fr")}</span>
                </span>
                <OrderChip status={o.status} />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

interface Detail {
  order: {
    id: string; number: string; status: StoreOrderStatus; productId: string; productName: string; brand: string; model: string; variantLabel: string; quantity: number;
    unitPriceMinor: number; itemsMinor: number; deliveryMinor: number; totalMinor: number; currency: string; commissionBp: number; commissionMinor: number; sellerMinor: number;
    taxBp: number; paymentRef: string | null; deliveryName: string; deliveryPhone: string; deliveryCountry: string; deliveryCity: string; deliveryAddress: string;
    deliveryNote: string | null; carrierKind: string | null; carrierName: string | null; carrierPhone: string | null; trackingRef: string | null; deliveryProof: string | null;
    sellerInvoiceNumber: string | null; sellerInvoiceDate: string | null; sellerInvoiceAmountMinor: number | null; hasSellerInvoice: boolean; invoiceNumber: string | null;
    refusalReason: string | null; cancelReason: string | null; createdAt: string; receivedAt: string | null; payoutDueAt: string | null; closedAt: string | null;
    shopId: string; shopCode: string; shopName: string | null; shopPhone: string | null; shopAddress: string | null; shopCity: string | null; clientMemberId: string | null;
    isHouse: boolean; supplierId: string | null; supplierDeadlineAt: string | null; supplierAcceptedAt: string | null; supplierNif: string | null;
    supplierMemberId: string | null; supplierPhone: string | null; supplierName: string | null;
  };
  candidates?: { userId: string; nif: string; memberId: string | null; phone: string | null; name: string }[];
  events: { status: StoreOrderStatus; note: string | null; createdAt: string; actorName: string }[];
  serials: { kind: string; value: string; status: string }[];
  finance: { kind: string; amountMinor: number; currency: string; note: string | null; createdAt: string }[];
}

export function AdminStoreOrderDetail() {
  const { orderId } = useParams();
  const { user } = useAuth();
  const perms = user?.permissions ?? [];
  const action = useStoreAction();
  const [d, setD] = useState<Detail | null>(null);
  const load = useCallback(() => api.get<Detail>(`/admin/store/sales/orders/${orderId}`).then(setD), [orderId]);
  useEffect(() => { load(); }, [load]);
  const [ship, setShip] = useState({ carrierKind: "nohivo", carrierName: "", carrierPhone: "", trackingRef: "" });
  const [code, setCode] = useState("");
  const [reason, setReason] = useState("");
  if (!d) return <Spinner />;
  const o = d.order;
  const m = (v: number | null) => formatMoney(v, o.currency, "fr");
  const post = (path: string, body: unknown, ok: string) => action.run(() => api.post(`/admin/store/sales/orders/${o.id}/${path}`, body).then(load), ok);
  const dueOver = o.payoutDueAt ? new Date(o.payoutDueAt).getTime() <= Date.now() : false;
  return (
    <div className="space-y-4">
      <Link to="/admin/store/commandes" className="inline-flex items-center gap-1 text-sm font-semibold text-brand-700"><ArrowLeft className="h-4 w-4" aria-hidden="true" />Commandes</Link>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <PageTitle>{o.number}</PageTitle>
          <p className="text-sm text-slate-600">{formatDateTime(o.createdAt, "fr")} · <Link className="font-semibold text-brand-700" to={`/admin/store/${o.shopId}`}>{o.shopName ?? o.shopCode}</Link></p>
        </div>
        <OrderChip status={o.status} />
      </div>
      {action.msg && <Alert kind={action.msg.kind}>{action.msg.text}</Alert>}

      <Box title="Produit et montants">
        <p className="font-semibold text-ink"><Link to={`/admin/store/produits/${o.productId}`}>{o.productName}</Link></p>
        <p className="text-sm text-slate-600">{o.brand} · {o.model} · {o.variantLabel} × {o.quantity}</p>
        <div className="space-y-1 border-t border-slate-100 pt-2 text-sm">
          <div className="flex justify-between"><span>Articles</span><span>{m(o.itemsMinor)}</span></div>
          <div className="flex justify-between"><span>Livraison</span><span>{o.deliveryMinor ? m(o.deliveryMinor) : "Offerte par NOHIVO"}</span></div>
          <div className="flex justify-between font-semibold"><span>Payé par le client</span><span>{m(o.totalMinor)}</span></div>
          <div className="flex justify-between text-slate-600"><span>Commission NOHIVO ({percent(o.commissionBp)} %)</span><span>{m(o.commissionMinor)}</span></div>
          <div className="flex justify-between text-slate-600"><span>{o.isHouse ? "Part du fournisseur (90 %)" : "Part du vendeur"}</span><span>{m(o.sellerMinor)}</span></div>
          {o.payoutDueAt && <p className="text-xs text-slate-500">{o.isHouse ? "Paiement du fournisseur" : "Paiement du vendeur"} à partir du {formatDateTime(o.payoutDueAt, "fr")}{o.closedAt ? `, versé le ${formatDateTime(o.closedAt, "fr")}` : ""}</p>}
        </div>
      </Box>

      {o.isHouse && (
        <Box title="Fournisseur">
          {o.supplierId ? (
            <>
              <p className="text-sm font-semibold text-ink">{o.supplierName || o.supplierMemberId} · NIF {o.supplierNif}</p>
              <p className="text-sm text-slate-600">{o.supplierMemberId}{o.supplierPhone ? <> · <a className="font-semibold text-brand-700" href={`tel:${o.supplierPhone}`}>{o.supplierPhone}</a></> : null}
                {o.supplierAcceptedAt ? ` · a confirmé le ${formatDateTime(o.supplierAcceptedAt, "fr")}` : ""}</p>
              <p className="text-xs text-slate-500">Le livreur récupère le produit chez le fournisseur. Il est payé automatiquement dès que le client confirme la réception.</p>
            </>
          ) : (
            <>
              <p className="text-sm text-slate-600">
                {o.status === "paid" ? `Aucun fournisseur n'a encore confirmé${o.supplierDeadlineAt ? ` (délai : ${formatDateTime(o.supplierDeadlineAt, "fr")})` : ""}.` : "Aucun fournisseur."}
              </p>
              {o.status === "paid" && (d.candidates?.length ? (
                <ul className="divide-y divide-slate-100 text-sm">
                  {d.candidates.map((s) => (
                    <li key={s.userId} className="flex flex-wrap items-center justify-between gap-2 py-1.5">
                      <span>{s.name || s.memberId} · NIF {s.nif}{s.phone ? <> · <a className="text-brand-700" href={`tel:${s.phone}`}>{s.phone}</a></> : null}</span>
                      {perms.includes("store.orders") && (
                        <button className="btn-outline" disabled={action.busy}
                          onClick={() => action.run(() => api.post(`/admin/store/suppliers/orders/${o.id}/assign`, { userId: s.userId }).then(load), "Commande confiée au fournisseur.")}>Confier</button>
                      )}
                    </li>
                  ))}
                </ul>
              ) : <p className="text-sm text-amber-700">Aucun fournisseur n'a coché ce produit.</p>)}
            </>
          )}
        </Box>
      )}

      <Box title="Livraison">
        <p className="text-sm">{o.deliveryName} · <a className="font-semibold text-brand-700" href={`tel:${o.deliveryPhone}`}>{o.deliveryPhone}</a>{o.clientMemberId ? ` · ${o.clientMemberId}` : ""}</p>
        <p className="text-sm text-slate-600">{o.deliveryAddress}, {o.deliveryCity} ({o.deliveryCountry}){o.deliveryNote ? ` · ${o.deliveryNote}` : ""}</p>
        {!o.isHouse && <p className="text-sm text-slate-600">Retrait chez le vendeur : {[o.shopAddress, o.shopCity].filter(Boolean).join(", ")}{o.shopPhone ? ` · ${o.shopPhone}` : ""}</p>}
        {o.carrierName && <p className="text-sm">{CARRIERS.find((c) => c[0] === o.carrierKind)?.[1]} : {o.carrierName}{o.carrierPhone ? ` · ${o.carrierPhone}` : ""}{o.trackingRef ? ` · ${o.trackingRef}` : ""}</p>}
        {o.deliveryProof && <p className="text-sm text-emerald-700">{o.deliveryProof}</p>}
        {d.serials.length > 0 && <p className="font-mono text-xs text-slate-600">{d.serials.map((s) => `${s.kind.toUpperCase()} ${s.value} (${s.status})`).join(" · ")}</p>}
      </Box>

      <Box title="Factures">
        <div className="flex flex-wrap gap-2">
          {o.hasSellerInvoice && perms.includes("store.orders") && (
            <a className="btn-outline" target="_blank" rel="noreferrer" href={`/api/v1/admin/store/sales/orders/${o.id}/seller-invoice`}>
              <FileText className="h-4 w-4" aria-hidden="true" />Facture du vendeur {o.sellerInvoiceNumber}
            </a>
          )}
          {o.invoiceNumber && (
            <a className="btn-outline" target="_blank" rel="noreferrer" href={`/api/v1/store/orders/${o.id}/invoice`}><FileText className="h-4 w-4" aria-hidden="true" />Facture client {o.invoiceNumber}</a>
          )}
        </div>
        {o.sellerInvoiceAmountMinor != null && (
          <p className={`text-sm ${o.sellerInvoiceAmountMinor === o.itemsMinor || o.sellerInvoiceAmountMinor === o.sellerMinor ? "text-slate-600" : "text-amber-700"}`}>
            Montant de la facture du vendeur : {m(o.sellerInvoiceAmountMinor)}{o.sellerInvoiceDate ? ` du ${formatDate(o.sellerInvoiceDate, "fr")}` : ""}
          </p>
        )}
        {o.status === "prepared" && perms.includes("store.orders") && (
          <button className="btn-primary" disabled={action.busy} onClick={() => post("invoice", {}, "Facture client émise et envoyée.")}>Facture du vendeur vérifiée : émettre la facture client</button>
        )}
      </Box>

      {(o.status === "invoiced" || (o.isHouse && o.supplierId && ["confirmed", "prepared"].includes(o.status))) && perms.includes("store.logistics") && (
        <Box title="Remettre au livreur">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Qui livre"><select className="input" value={ship.carrierKind} onChange={(e) => setShip({ ...ship, carrierKind: e.target.value })}>
              {CARRIERS.map(([v, t]) => <option key={v} value={v}>{t}</option>)}
            </select></Field>
            <Field label="Nom du livreur ou du transporteur"><input className="input" value={ship.carrierName} onChange={(e) => setShip({ ...ship, carrierName: e.target.value })} maxLength={160} /></Field>
            <Field label="Téléphone"><input className="input" value={ship.carrierPhone} onChange={(e) => setShip({ ...ship, carrierPhone: e.target.value })} maxLength={30} /></Field>
            <Field label="N° de suivi"><input className="input" value={ship.trackingRef} onChange={(e) => setShip({ ...ship, trackingRef: e.target.value })} maxLength={80} /></Field>
          </div>
          <button className="btn-primary" disabled={action.busy || ship.carrierName.trim().length < 2} onClick={() => post("ship", ship, "Commande en livraison.")}>En livraison</button>
        </Box>
      )}

      {o.status === "shipping" && perms.includes("store.logistics") && (
        <Box title="Remise au client">
          <Field label="Code à 6 chiffres donné par le client"><input className="input font-mono tracking-widest" inputMode="numeric" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))} /></Field>
          <button className="btn-primary" disabled={action.busy || code.length !== 6} onClick={() => post("deliver", { code }, "Remise confirmée.")}>Confirmer la remise</button>
        </Box>
      )}

      {o.status === "received" && perms.includes("store.finance") && (
        <Box title={o.isHouse ? "Paiement du fournisseur" : "Paiement du vendeur"}>
          <p className="text-sm text-slate-600">{dueOver ? "Le délai de retour est passé." : `Possible après le délai de retour (${o.payoutDueAt ? formatDateTime(o.payoutDueAt, "fr") : ""}). Il se fait aussi automatiquement.`}</p>
          <button className="btn-primary" disabled={action.busy || !dueOver} onClick={() => post("close", {}, "Commande clôturée et vendeur payé.")}>Clôturer et payer le vendeur</button>
        </Box>
      )}

      {["paid", "confirmed", "prepared", "invoiced"].includes(o.status) && perms.includes("store.orders") && (
        <Box title="Annuler la commande">
          <Field label="Raison (le client est remboursé en entier)"><input className="input" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} /></Field>
          <button className="btn-outline text-red-700" disabled={action.busy || reason.trim().length < 3} onClick={() => post("cancel", { reason: reason.trim() }, "Commande annulée et client remboursé.")}>Annuler et rembourser</button>
        </Box>
      )}
      {(o.refusalReason || o.cancelReason) && <Alert kind="info">{o.refusalReason || o.cancelReason}</Alert>}

      {d.finance.length > 0 && (
        <Box title="Historique financier">
          <ul className="divide-y divide-slate-100 text-sm">
            {d.finance.map((f, i) => (
              <li key={i} className="flex justify-between gap-2 py-1.5"><span>{FINANCE_LABELS[f.kind] ?? f.kind}<span className="block text-xs text-slate-500">{formatDateTime(f.createdAt, "fr")}</span></span>
                <span className="font-semibold">{formatMoney(f.amountMinor, f.currency, "fr")}</span></li>
            ))}
          </ul>
        </Box>
      )}
      <Box title="Suivi">
        <ol className="space-y-1.5 text-sm">
          {d.events.map((e, i) => (
            <li key={i} className="flex flex-wrap gap-2"><span className="text-xs text-slate-500">{formatDateTime(e.createdAt, "fr")}</span>
              <span className="font-semibold text-ink">{ORDER_STATUS[e.status]?.fr ?? e.status}</span>{e.note && <span className="text-slate-600">{e.note}</span>}
              {e.actorName && <span className="text-xs text-slate-500">· {e.actorName}</span>}</li>
          ))}
        </ol>
      </Box>
    </div>
  );
}

interface Sums { currency: string; orders: number; salesMinor: number; commissionMinor: number; deliveryMinor: number; sellerPendingMinor: number; sellerPaidMinor: number; refundedMinor: number; name?: string; code?: string }

/** Finance: real orders only, by period, shop, country and category. */
export function AdminStoreFinance() {
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [d, setD] = useState<{ total: Sums[]; byShop: Sums[]; byCountry: Sums[]; byCategory: Sums[] } | null>(null);
  useEffect(() => {
    api.get<NonNullable<typeof d>>(`/admin/store/sales/finance?${new URLSearchParams({ ...(from ? { from } : {}), ...(to ? { to } : {}) })}`).then(setD).catch(() => setD(null));
  }, [from, to]);
  const table = (title: string, rows: Sums[]) => (
    <Box title={title}>
      {rows.length === 0 ? <p className="text-sm text-slate-500">Aucune vente sur la période.</p> : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead><tr className="text-left text-xs text-slate-500"><th className="py-1 pr-3">Nom</th><th className="pr-3">Ventes</th><th className="pr-3">Montant</th><th className="pr-3">Commission</th><th>Dû aux vendeurs</th></tr></thead>
            <tbody>{rows.map((r, i) => (
              <tr key={i} className="border-t border-slate-100"><td className="py-1.5 pr-3">{r.name ?? "—"}{r.code ? ` (${r.code})` : ""}</td><td className="pr-3">{r.orders}</td>
                <td className="pr-3">{formatMoney(r.salesMinor, r.currency, "fr")}</td><td className="pr-3">{formatMoney(r.commissionMinor, r.currency, "fr")}</td>
                <td>{formatMoney(r.sellerPendingMinor, r.currency, "fr")}</td></tr>
            ))}</tbody>
          </table>
        </div>
      )}
    </Box>
  );
  return (
    <div className="space-y-4">
      <Link to="/admin/store/commandes" className="inline-flex items-center gap-1 text-sm font-semibold text-brand-700"><ArrowLeft className="h-4 w-4" aria-hidden="true" />Commandes</Link>
      <PageTitle>NOHIVO STORE · Finance</PageTitle>
      <div className="grid max-w-md grid-cols-2 gap-3">
        <Field label="Du"><input type="date" className="input" value={from} onChange={(e) => setFrom(e.target.value)} /></Field>
        <Field label="Au"><input type="date" className="input" value={to} onChange={(e) => setTo(e.target.value)} /></Field>
      </div>
      {!d ? <Spinner /> : (
        <>
          {d.total.length === 0 ? <p className="card p-6 text-center text-slate-600">Aucune vente sur la période.</p> : d.total.map((t) => (
            <div key={t.currency} className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {([["Ventes", String(t.orders)], ["Montant des ventes", formatMoney(t.salesMinor, t.currency, "fr")], ["Commission NOHIVO", formatMoney(t.commissionMinor, t.currency, "fr")],
                ["Livraisons payées par NOHIVO", formatMoney(t.deliveryMinor, t.currency, "fr")], ["À payer aux vendeurs", formatMoney(t.sellerPendingMinor, t.currency, "fr")],
                ["Payé aux vendeurs", formatMoney(t.sellerPaidMinor, t.currency, "fr")], ["Remboursé", formatMoney(t.refundedMinor, t.currency, "fr")]] as [string, string][]).map(([k, v]) => (
                <div key={k} className="card p-3"><p className="font-display text-lg font-bold text-ink">{v}</p><p className="text-xs text-slate-500">{k}</p></div>
              ))}
            </div>
          ))}
          {table("Par boutique", d.byShop)}
          {table("Par pays", d.byCountry)}
          {table("Par catégorie", d.byCategory)}
        </>
      )}
    </div>
  );
}

interface Zone { id: string; countryCode: string; countryName: string; currency: string; city: string | null; feeMinor: number; active: boolean }
interface Billing { mode: "agent" | "reseller"; identity: { name: string; address: string; taxId: string; email: string }; taxRates: Record<string, number> }

/** Delivery fees by zone, invoicing mode, NOHIVO's identity on the invoices and tax rates by country. */
export function AdminStoreSalesSettings() {
  const { user } = useAuth();
  const perms = user?.permissions ?? [];
  const countries = useCountries();
  const action = useStoreAction();
  const [zones, setZones] = useState<Zone[] | null>(null);
  const [billing, setBilling] = useState<Billing | null>(null);
  const [zone, setZone] = useState({ countryCode: "CM", city: "", fee: "", active: true });
  const [tax, setTax] = useState({ country: "CM", pct: "" });
  const load = useCallback(() => Promise.all([
    api.get<{ zones: Zone[] }>("/admin/store/sales/delivery-zones").then((r) => setZones(r.zones)),
    api.get<Billing>("/admin/store/sales/billing").then(setBilling),
  ]), []);
  useEffect(() => { load(); }, [load]);
  if (!zones || !billing) return <Spinner />;
  const zoneCurrency = countries.find((c) => c.code === zone.countryCode)?.currencyCode ?? "XAF";
  const saveBilling = (b: Billing, ok: string) => action.run(() => api.put("/admin/store/sales/billing", b).then(load), ok);
  return (
    <div className="space-y-4">
      <Link to="/admin/store/commandes" className="inline-flex items-center gap-1 text-sm font-semibold text-brand-700"><ArrowLeft className="h-4 w-4" aria-hidden="true" />Commandes</Link>
      <PageTitle>NOHIVO STORE · Livraison et factures</PageTitle>
      {action.msg && <Alert kind={action.msg.kind}>{action.msg.text}</Alert>}

      <Box title="Coût de livraison payé par NOHIVO">
        <p className="text-sm text-slate-600">La livraison est offerte : ni le client ni le vendeur ne la paient. Ces montants servent seulement à suivre ce qu'elle coûte à NOHIVO (facultatif).</p>
        <ul className="divide-y divide-slate-100 text-sm">
          {zones.map((z) => (
            <li key={z.id} className="flex justify-between gap-2 py-1.5">
              <span>{z.countryName}{z.city ? ` · ${z.city}` : " · tout le pays"}{!z.active && <span className="ml-1 text-xs text-red-700">(fermée)</span>}</span>
              <span className="font-semibold">{formatMoney(z.feeMinor, z.currency, "fr")}</span>
            </li>
          ))}
        </ul>
        {perms.includes("store.logistics") && (
          <div className="grid gap-3 sm:grid-cols-[1fr_1fr_8rem_auto] sm:items-end">
            <Field label="Pays"><select className="input" value={zone.countryCode} onChange={(e) => setZone({ ...zone, countryCode: e.target.value })}>
              {countries.map((c) => <option key={c.code} value={c.code}>{c.name}</option>)}
            </select></Field>
            <Field label="Ville (vide = tout le pays)"><input className="input" value={zone.city} onChange={(e) => setZone({ ...zone, city: e.target.value })} maxLength={120} /></Field>
            <Field label={`Coût (${zoneCurrency})`}><input className="input" inputMode="decimal" value={zone.fee} onChange={(e) => setZone({ ...zone, fee: e.target.value })} /></Field>
            <label className="flex items-center gap-2 pb-2 text-sm"><input type="checkbox" checked={zone.active} onChange={(e) => setZone({ ...zone, active: e.target.checked })} />Ouverte</label>
            <button className="btn-primary sm:col-span-4" disabled={action.busy || zone.fee.trim() === ""}
              onClick={() => action.run(() => api.post("/admin/store/sales/delivery-zones", {
                countryCode: zone.countryCode, city: zone.city.trim() || undefined, feeMinor: toMinor(Number(zone.fee.replace(",", ".")), zoneCurrency), active: zone.active,
              }).then(() => { setZone({ ...zone, city: "", fee: "" }); return load(); }), "Zone enregistrée.")}>Enregistrer la zone</button>
          </div>
        )}
      </Box>

      <Box title="Factures clients">
        <Alert kind="info">À valider par votre comptable ou un juriste : la manière de facturer change les mentions et les taxes.</Alert>
        <div className="flex flex-wrap gap-2">
          {([["agent", "NOHIVO vend pour le compte du vendeur (intermédiaire)"], ["reseller", "NOHIVO revend en son nom"]] as const).map(([v, t]) => (
            <button key={v} disabled={!perms.includes("store.finance") || action.busy}
              className={`rounded-xl border px-3 py-2 text-left text-sm ${billing.mode === v ? "border-ink bg-ink text-white" : "border-slate-200"}`}
              onClick={() => setBilling({ ...billing, mode: v })}>{t}</button>
          ))}
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Nom légal"><input className="input" value={billing.identity.name} onChange={(e) => setBilling({ ...billing, identity: { ...billing.identity, name: e.target.value } })} /></Field>
          <Field label="N° d'identifiant fiscal"><input className="input" value={billing.identity.taxId} onChange={(e) => setBilling({ ...billing, identity: { ...billing.identity, taxId: e.target.value } })} /></Field>
          <Field label="Adresse"><input className="input" value={billing.identity.address} onChange={(e) => setBilling({ ...billing, identity: { ...billing.identity, address: e.target.value } })} /></Field>
          <Field label="E-mail"><input className="input" value={billing.identity.email} onChange={(e) => setBilling({ ...billing, identity: { ...billing.identity, email: e.target.value } })} /></Field>
        </div>
        <div className="space-y-2">
          <p className="text-sm font-semibold text-ink">Taxes comprises dans les prix, par pays</p>
          {Object.keys(billing.taxRates).length === 0 ? <p className="text-sm text-slate-500">Aucune taxe indiquée.</p> : (
            <ul className="flex flex-wrap gap-1.5 text-sm">
              {Object.entries(billing.taxRates).map(([cc, bp]) => (
                <li key={cc} className="rounded-full bg-slate-100 px-2.5 py-1">{countries.find((c) => c.code === cc)?.name ?? cc} · {percent(bp)} %
                  {perms.includes("store.finance") && <button className="ml-1 text-red-700" aria-label="Retirer" onClick={() => {
                    const next = { ...billing.taxRates }; delete next[cc]; setBilling({ ...billing, taxRates: next });
                  }}>×</button>}
                </li>
              ))}
            </ul>
          )}
          {perms.includes("store.finance") && (
            <div className="grid grid-cols-[1fr_7rem_auto] items-end gap-2">
              <Field label="Pays"><select className="input" value={tax.country} onChange={(e) => setTax({ ...tax, country: e.target.value })}>
                {countries.map((c) => <option key={c.code} value={c.code}>{c.name}</option>)}
              </select></Field>
              <Field label="Taux (%)"><input className="input" inputMode="decimal" value={tax.pct} onChange={(e) => setTax({ ...tax, pct: e.target.value })} /></Field>
              <button className="btn-outline" disabled={tax.pct.trim() === ""} onClick={() => {
                const bp = Math.round(Number(tax.pct.replace(",", ".")) * 100);
                if (Number.isFinite(bp) && bp >= 0 && bp <= 5000) setBilling({ ...billing, taxRates: { ...billing.taxRates, [tax.country]: bp } });
                setTax({ ...tax, pct: "" });
              }}>Ajouter</button>
            </div>
          )}
        </div>
        {perms.includes("store.finance") && (
          <button className="btn-primary" disabled={action.busy || billing.identity.name.trim().length < 2} onClick={() => saveBilling(billing, "Réglages des factures enregistrés.")}>Enregistrer</button>
        )}
      </Box>
    </div>
  );
}
