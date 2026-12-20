import { useCallback, useEffect, useState } from "react";
import { Alert, PageTitle, Spinner } from "../../components/ui";
import { api, formatMoney } from "../../lib/api";
import { formatDateTime, useAction } from "../../lib/jobs";
import { flag } from "../../lib/ref";

interface Quote {
  id: string; state: string; quantity: number; feeMinor: number | null; currency: string; adminNote: string | null; expiresAt: string | null; createdAt: string;
  productName: string; unitPriceMinor: number; memberId: string; clientName: string; supplierCountries: string | null; quotedBy: string | null;
  delivery: { deliveryCountry: string; deliveryCity: string; deliveryAddress: string; deliveryName: string; deliveryPhone: string; deliveryNote?: string | null };
}
const STATE: Record<string, string> = { pending: "Prix à fixer", quoted: "Prix envoyé", expired: "Expiré", ordered: "Commandé", cancelled: "Annulé" };

/** STORE: delivery from another country, priced by the administration after looking at the order (Romaric, 2026-12-20). */
export function AdminStoreDeliveries() {
  const [status, setStatus] = useState<"pending" | "quoted" | "ordered" | "cancelled">("pending");
  const [rows, setRows] = useState<Quote[] | null>(null);
  const load = useCallback(() => { setRows(null); api.get<{ quotes: Quote[] }>(`/admin/store/sales/delivery-quotes?status=${status}`).then((r) => setRows(r.quotes)); }, [status]);
  useEffect(load, [load]);
  return (
    <>
      <PageTitle>Livraisons d'un autre pays</PageTitle>
      <div className="mb-3 flex flex-wrap gap-2 text-sm">
        {(["pending", "quoted", "ordered", "cancelled"] as const).map((k) => (
          <button key={k} className={`rounded-full px-3 py-1 ${status === k ? "bg-gold-100 font-semibold text-brand-900" : "text-slate-600 hover:bg-slate-100"}`} onClick={() => setStatus(k)}>{STATE[k]}</button>
        ))}
      </div>
      {!rows ? <Spinner /> : rows.length === 0 ? <p className="card p-6 text-sm text-slate-500">Aucune demande.</p> : (
        <ul className="space-y-3">{rows.map((q) => <QuoteCard key={q.id} q={q} onDone={load} />)}</ul>
      )}
    </>
  );
}

function QuoteCard({ q, onDone }: { q: Quote; onDone: () => void }) {
  const { msg, busy, run } = useAction();
  const factor = ["XAF", "XOF", "GNF", "RWF"].includes(q.currency) ? 1 : 100;
  const [fee, setFee] = useState(q.feeMinor != null ? String(q.feeMinor / factor) : "");
  const [note, setNote] = useState(q.adminNote ?? "");
  const d = q.delivery;
  return (
    <li className="card p-4 text-sm">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="font-semibold text-ink">{q.productName}{q.quantity > 1 ? ` × ${q.quantity}` : ""} · {formatMoney(q.unitPriceMinor * q.quantity, q.currency, "fr")}</p>
          <p>Vers {flag(d.deliveryCountry)} {d.deliveryCity} · {d.deliveryAddress}</p>
          <p className="text-slate-600">Fournisseurs en : {q.supplierCountries ?? "aucun pays renseigné"}</p>
          <p className="text-slate-600">{q.clientName} · <span className="font-mono text-xs">{q.memberId}</span> · {d.deliveryPhone}</p>
          <p className="text-xs text-slate-500">Demandé le {formatDateTime(q.createdAt, "fr")}{q.quotedBy ? ` · prix fixé par ${q.quotedBy}` : ""}{q.expiresAt && q.state === "quoted" ? ` · valable jusqu'au ${formatDateTime(q.expiresAt, "fr")}` : ""}</p>
        </div>
        <span className="badge bg-slate-100 text-slate-700">{STATE[q.state] ?? q.state}</span>
      </div>
      {(q.state === "pending" || q.state === "quoted") && (
        <form className="mt-3 flex flex-wrap gap-2" onSubmit={(e) => {
          e.preventDefault();
          run(() => api.post(`/admin/store/sales/delivery-quotes/${q.id}`, { feeMinor: Math.round(Number(fee) * factor), note: note || undefined })).then((ok) => ok && onDone());
        }}>
          <input className="input w-40" type="number" min={0} required placeholder={`Prix (${q.currency})`} value={fee} onChange={(e) => setFee(e.target.value)} />
          <input className="input min-w-[12rem] flex-1" maxLength={500} placeholder="Note pour le client (facultatif)" value={note} onChange={(e) => setNote(e.target.value)} />
          <button className="btn-primary" disabled={busy}>{q.state === "quoted" ? "Changer le prix" : "Envoyer le prix au client"}</button>
        </form>
      )}
      {msg && <div className="mt-2"><Alert kind={msg.kind}>{msg.text}</Alert></div>}
    </li>
  );
}
