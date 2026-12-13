import { useCallback, useEffect, useState } from "react";
import { Link, useParams, useSearchParams } from "react-router";
import { ArrowLeft } from "lucide-react";
import { Alert, Field, PageTitle, Spinner } from "../../components/ui";
import { api, formatMoney, toMinor } from "../../lib/api";
import { useAuth } from "../../lib/auth";
import { formatDate, formatDateTime } from "../../lib/jobs";
import { percent, useStoreAction } from "../../lib/store";
import { CLAIM_KIND, ClaimChip, ClaimThread, isOpenClaim, type Claim, type ClaimMessage, type ClaimStatus } from "../store/StoreAfterSales";
import { Stars } from "../store/StoreProduct";

const VIEWS: [string, string][] = [["open", "En cours"], ["escalated", "NOHIVO saisi"], ["closed", "Terminées"], ["all", "Toutes"]];

function Tabs() {
  return (
    <div className="flex flex-wrap gap-3 text-sm font-semibold text-brand-700">
      <Link to="/admin/store/sav">Demandes SAV</Link><Link to="/admin/store/avis">Avis</Link><Link to="/admin/store/promotions">Promotions</Link>
    </div>
  );
}

/** NOHIVO ADMIN > NOHIVO STORE > SAV: returns, warranty, delivery problems and complaints. */
export function AdminStoreClaims() {
  const [params, setParams] = useSearchParams();
  const view = params.get("vue") ?? "open";
  const [d, setD] = useState<{ claims: Claim[]; counts: { status: ClaimStatus; n: number }[] } | null>(null);
  useEffect(() => { setD(null); api.get<NonNullable<typeof d>>(`/admin/store/after-sales/claims?status=${view}`).then(setD).catch(() => setD({ claims: [], counts: [] })); }, [view]);
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2"><PageTitle>NOHIVO STORE · SAV</PageTitle><Tabs /></div>
      <div className="flex flex-wrap gap-1.5">
        {VIEWS.map(([v, t]) => (
          <button key={v} onClick={() => setParams({ vue: v })} className={`rounded-full px-3 py-1.5 text-sm font-semibold ${view === v ? "bg-ink text-white" : "bg-slate-100 text-slate-700"}`}>
            {t}{v === "escalated" ? ` · ${d?.counts.find((c) => c.status === "escalated")?.n ?? 0}` : ""}
          </button>
        ))}
      </div>
      {!d ? <Spinner /> : d.claims.length === 0 ? <p className="card p-8 text-center text-slate-600">Aucune demande.</p> : (
        <ul className="space-y-2">{d.claims.map((c) => (
          <li key={c.id}><Link to={`/admin/store/sav/${c.id}`} className="card flex items-center justify-between gap-3 p-3">
            <span className="min-w-0"><span className="block truncate font-semibold text-ink">{CLAIM_KIND[c.kind].fr} · {c.productName}</span>
              <span className="block text-xs text-slate-500">{c.number} · {c.orderNumber} · {c.shopName ?? c.shopCode} · {formatDate(c.updatedAt, "fr")}</span></span>
            <ClaimChip status={c.status} />
          </Link></li>
        ))}</ul>
      )}
    </div>
  );
}

export function AdminStoreClaimDetail() {
  const { claimId } = useParams();
  const { user } = useAuth();
  const perms = user?.permissions ?? [];
  const action = useStoreAction();
  const [d, setD] = useState<{ claim: Claim; messages: ClaimMessage[] } | null>(null);
  const load = useCallback(() => api.get<NonNullable<typeof d>>(`/admin/store/after-sales/claims/${claimId}`).then(setD), [claimId]);
  useEffect(() => { load(); }, [load]);
  const [resolution, setResolution] = useState("");
  const [refund, setRefund] = useState("");
  if (!d) return <Spinner />;
  const c = d.claim;
  const canRefund = perms.includes("store.finance") && c.orderStatus === "received";
  const decide = (decision: "accept" | "refuse" | "resolve") => {
    const refundMinor = decision === "accept" && refund.trim() ? toMinor(Number(refund.replace(",", ".")), c.currency) : undefined;
    action.run(() => api.post(`/admin/store/after-sales/claims/${c.id}/decide`, { decision, resolution: resolution.trim(), refundMinor }).then(load), "Décision enregistrée et envoyée au client et à la boutique.");
  };
  return (
    <div className="space-y-4">
      <Link to="/admin/store/sav" className="inline-flex items-center gap-1 text-sm font-semibold text-brand-700"><ArrowLeft className="h-4 w-4" aria-hidden="true" />SAV</Link>
      <div className="card space-y-2 p-5">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <PageTitle>{c.number} · {CLAIM_KIND[c.kind].fr}</PageTitle>
            <p className="text-sm text-slate-600">{formatDateTime(c.createdAt, "fr")} · <Link className="font-semibold text-brand-700" to={`/admin/store/commandes/${c.orderId}`}>{c.orderNumber}</Link> · <Link className="font-semibold text-brand-700" to={`/admin/store/${c.shopId}`}>{c.shopName ?? c.shopCode}</Link></p>
          </div>
          <ClaimChip status={c.status} />
        </div>
        <p className="text-sm">{c.productName} · {c.variantLabel} · payé {formatMoney(c.totalMinor, c.currency, "fr")}</p>
        <p className="whitespace-pre-wrap text-sm text-slate-700">{c.reason}</p>
        <p className="text-xs text-slate-500">
          {c.orderStatus === "received" ? `Vendeur pas encore payé${c.payoutDueAt ? ` (paiement prévu le ${formatDateTime(c.payoutDueAt, "fr")}, bloqué tant que la demande est ouverte)` : ""}.`
            : c.orderStatus === "closed" ? "Le vendeur a déjà été payé : pas de remboursement automatique, réglez par réparation ou échange avec la boutique."
            : `Statut de la commande : ${c.orderStatus}.`}
        </p>
        {c.resolution && <Alert kind={c.status === "refused" ? "error" : "success"}>{c.resolution}{c.refundMinor > 0 ? ` · Remboursé ${formatMoney(c.refundMinor, c.currency, "fr")}` : ""}</Alert>}
      </div>
      <ClaimThread messages={d.messages} apiBase={`/admin/store/after-sales/claims/${c.id}`} me="admin" canWrite={isOpenClaim(c.status) && perms.includes("store.support")} onSent={load} />
      {isOpenClaim(c.status) && perms.includes("store.support") && (
        <section className="card space-y-3 p-5">
          <h2 className="font-display text-lg font-bold text-ink">Décision</h2>
          {action.msg && <Alert kind={action.msg.kind}>{action.msg.text}</Alert>}
          <Field label="Décision expliquée au client et à la boutique"><textarea className="input min-h-20" value={resolution} onChange={(e) => setResolution(e.target.value)} maxLength={2000} /></Field>
          {canRefund && (
            <Field label={`Remboursement au portefeuille du client (${c.currency}, vide = aucun ; articles ${formatMoney(c.itemsMinor, c.currency, "fr")}, total ${formatMoney(c.totalMinor, c.currency, "fr")})`}>
              <input className="input" inputMode="decimal" value={refund} onChange={(e) => setRefund(e.target.value)} />
            </Field>
          )}
          <div className="flex flex-wrap gap-2">
            <button className="btn-primary" disabled={action.busy || resolution.trim().length < 3} onClick={() => decide("accept")}>{refund.trim() ? "Accepter et rembourser" : "Accepter"}</button>
            <button className="btn-outline" disabled={action.busy || resolution.trim().length < 3} onClick={() => decide("resolve")}>Marquer réglée</button>
            <button className="btn-outline text-red-700" disabled={action.busy || resolution.trim().length < 3} onClick={() => decide("refuse")}>Refuser</button>
          </div>
        </section>
      )}
    </div>
  );
}

interface AdminReview { id: string; rating: number; shopRating: number; comment: string | null; status: "visible" | "hidden"; hiddenReason: string | null; sellerReply: string | null; createdAt: string; orderNumber: string; productName: string; shopName: string | null; clientName: string }

export function AdminStoreReviews() {
  const { user } = useAuth();
  const perms = user?.permissions ?? [];
  const action = useStoreAction();
  const [rows, setRows] = useState<AdminReview[] | null>(null);
  const [reasons, setReasons] = useState<Record<string, string>>({});
  const load = useCallback(() => api.get<{ reviews: AdminReview[] }>("/admin/store/after-sales/reviews").then((r) => setRows(r.reviews)), []);
  useEffect(() => { load(); }, [load]);
  if (!rows) return <Spinner />;
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2"><PageTitle>NOHIVO STORE · Avis</PageTitle><Tabs /></div>
      {action.msg && <Alert kind={action.msg.kind}>{action.msg.text}</Alert>}
      {rows.length === 0 ? <p className="card p-8 text-center text-slate-600">Aucun avis.</p> : rows.map((r) => (
        <div key={r.id} className={`card space-y-2 p-4 text-sm ${r.status === "hidden" ? "opacity-70" : ""}`}>
          <p className="flex flex-wrap items-center gap-2"><Stars value={r.rating} /><span className="font-semibold text-ink">{r.productName}</span>
            <span className="text-xs text-slate-500">{r.shopName} · boutique {r.shopRating}/5 · {r.clientName} · {r.orderNumber} · {formatDate(r.createdAt, "fr")}</span></p>
          {r.comment && <p className="whitespace-pre-wrap text-slate-700">{r.comment}</p>}
          {r.sellerReply && <p className="rounded-xl bg-slate-50 p-2 text-slate-600">Boutique : {r.sellerReply}</p>}
          {r.status === "hidden" && <p className="text-xs text-red-700">Masqué : {r.hiddenReason}</p>}
          {perms.includes("store.support") && (r.status === "visible" ? (
            <div className="flex gap-2">
              <input className="input" placeholder="Raison du masquage" value={reasons[r.id] ?? ""} onChange={(e) => setReasons({ ...reasons, [r.id]: e.target.value })} maxLength={500} />
              <button className="btn-outline text-red-700" disabled={action.busy || (reasons[r.id] ?? "").trim().length < 3}
                onClick={() => action.run(() => api.post(`/admin/store/after-sales/reviews/${r.id}/moderate`, { hide: true, reason: reasons[r.id].trim() }).then(load))}>Masquer</button>
            </div>
          ) : (
            <button className="btn-outline" disabled={action.busy} onClick={() => action.run(() => api.post(`/admin/store/after-sales/reviews/${r.id}/moderate`, { hide: false }).then(load))}>Afficher de nouveau</button>
          ))}
        </div>
      ))}
    </div>
  );
}

interface AdminPromotion { id: string; title: string; percentBp: number; startsAt: string; endsAt: string; status: string; reviewNote: string | null; createdAt: string; productName: string | null; productId: string | null; shopName: string | null; shopId: string; live: boolean }
const PROMO_STATUS: Record<string, string> = { pending: "À valider", approved: "Approuvée", rejected: "Refusée", stopped: "Arrêtée" };

export function AdminStorePromotions() {
  const { user } = useAuth();
  const perms = user?.permissions ?? [];
  const action = useStoreAction();
  const [rows, setRows] = useState<AdminPromotion[] | null>(null);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const load = useCallback(() => api.get<{ promotions: AdminPromotion[] }>("/admin/store/after-sales/promotions").then((r) => setRows(r.promotions)), []);
  useEffect(() => { load(); }, [load]);
  if (!rows) return <Spinner />;
  const decide = (id: string, decision: "approve" | "reject" | "stop") =>
    action.run(() => api.post(`/admin/store/after-sales/promotions/${id}/decide`, { decision, note: notes[id]?.trim() || undefined }).then(load));
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2"><PageTitle>NOHIVO STORE · Promotions</PageTitle><Tabs /></div>
      {action.msg && <Alert kind={action.msg.kind}>{action.msg.text}</Alert>}
      {rows.length === 0 ? <p className="card p-8 text-center text-slate-600">Aucune promotion demandée.</p> : rows.map((p) => (
        <div key={p.id} className="card space-y-2 p-4 text-sm">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <span>
              <span className="block font-semibold text-ink">{p.title} · −{percent(p.percentBp)} %</span>
              <span className="block text-xs text-slate-500">
                <Link className="font-semibold text-brand-700" to={`/admin/store/${p.shopId}`}>{p.shopName}</Link> · {p.productId ? <Link className="text-brand-700" to={`/admin/store/produits/${p.productId}`}>{p.productName}</Link> : "toute la boutique"} · {formatDate(p.startsAt, "fr")} → {formatDate(p.endsAt, "fr")}
              </span>
              {p.reviewNote && <span className="block text-xs text-slate-600">{p.reviewNote}</span>}
            </span>
            <span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-semibold">{p.live ? "En cours" : PROMO_STATUS[p.status]}</span>
          </div>
          {perms.includes("store.products") && (p.status === "pending" || p.status === "approved") && (
            <div className="flex flex-wrap gap-2">
              <input className="input max-w-sm" placeholder="Note (obligatoire pour refuser ou arrêter)" value={notes[p.id] ?? ""} onChange={(e) => setNotes({ ...notes, [p.id]: e.target.value })} maxLength={500} />
              {p.status === "pending" && <button className="btn-primary" disabled={action.busy} onClick={() => decide(p.id, "approve")}>Approuver</button>}
              {p.status === "pending" && <button className="btn-outline text-red-700" disabled={action.busy || (notes[p.id] ?? "").trim().length < 3} onClick={() => decide(p.id, "reject")}>Refuser</button>}
              {p.status === "approved" && <button className="btn-outline text-red-700" disabled={action.busy || (notes[p.id] ?? "").trim().length < 3} onClick={() => decide(p.id, "stop")}>Arrêter</button>}
            </div>
          )}
        </div>
      ))}
    </div>
  );
}
