import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { ArrowLeft, Paperclip, Star } from "lucide-react";
import { Alert, Field, Spinner } from "../../components/ui";
import { api, formatMoney } from "../../lib/api";
import { useI18n } from "../../lib/i18n";
import { formatDate, formatDateTime } from "../../lib/jobs";
import { percent, useStoreAction } from "../../lib/store";
import { Stars } from "./StoreProduct";

export type ClaimKind = "return" | "warranty" | "delivery" | "other";
export type ClaimStatus = "open" | "answered" | "escalated" | "accepted" | "refused" | "resolved";

export const CLAIM_KIND: Record<ClaimKind, { fr: string; en: string }> = {
  return: { fr: "Retour", en: "Return" }, warranty: { fr: "Garantie", en: "Warranty" },
  delivery: { fr: "Problème de livraison", en: "Delivery problem" }, other: { fr: "Réclamation", en: "Complaint" },
};
export const CLAIM_STATUS: Record<ClaimStatus, { fr: string; en: string; tone: string }> = {
  open: { fr: "Envoyée à la boutique", en: "Sent to the shop", tone: "bg-sky-100 text-sky-800" },
  answered: { fr: "La boutique a répondu", en: "The shop answered", tone: "bg-sky-100 text-sky-800" },
  escalated: { fr: "NOHIVO examine", en: "NOHIVO is reviewing", tone: "bg-amber-100 text-amber-900" },
  accepted: { fr: "Acceptée", en: "Accepted", tone: "bg-emerald-100 text-emerald-800" },
  refused: { fr: "Refusée", en: "Refused", tone: "bg-red-100 text-red-800" },
  resolved: { fr: "Réglée", en: "Settled", tone: "bg-slate-100 text-slate-700" },
};
export const isOpenClaim = (s: ClaimStatus) => s === "open" || s === "answered" || s === "escalated";

export interface Claim {
  id: string; number: string; kind: ClaimKind; reason: string; status: ClaimStatus; resolution: string | null; refundMinor: number; createdAt: string;
  updatedAt: string; closedAt: string | null; orderId: string; orderNumber: string; orderStatus: string; productName: string; variantLabel: string;
  totalMinor: number; itemsMinor: number; refundedMinor: number; currency: string; shopName: string | null; shopCode: string; shopId: string;
  receivedAt?: string | null; payoutDueAt?: string | null; orderClosedAt?: string | null;
}
export interface ClaimMessage { id: string; role: "client" | "seller" | "admin"; body: string; hasFile: boolean; createdAt: string; authorName: string }

export function ClaimChip({ status }: { status: ClaimStatus }) {
  const { lang } = useI18n();
  const s = CLAIM_STATUS[status];
  return <span className={`shrink-0 rounded-full px-2.5 py-1 text-xs font-semibold ${s.tone}`}>{lang === "en" ? s.en : s.fr}</span>;
}

/** Conversation of a request, shared by the client, the shop and NOHIVO. */
export function ClaimThread({ messages, apiBase, me, canWrite, onSent }: {
  messages: ClaimMessage[]; apiBase: string; me: "client" | "seller" | "admin"; canWrite: boolean; onSent: () => void;
}) {
  const { lang } = useI18n();
  const l = (fr: string, en: string) => (lang === "en" ? en : fr);
  const action = useStoreAction();
  const [body, setBody] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const who = (m: ClaimMessage) => m.role === "admin" ? "NOHIVO" : m.role === "seller" ? l("Boutique", "Shop") : l("Client", "Client");
  const send = (e: FormEvent) => {
    e.preventDefault();
    const form = new FormData();
    form.set("body", body.trim());
    if (file) form.set("file", file);
    action.run(() => api.post(`${apiBase}/messages`, form).then(() => { setBody(""); setFile(null); onSent(); }));
  };
  return (
    <section className="card space-y-3 p-5">
      <ul className="space-y-2">
        {messages.map((m) => (
          <li key={m.id} className={`max-w-[85%] rounded-2xl px-3 py-2 text-sm ${m.role === me ? "ml-auto bg-ink text-white" : m.role === "admin" ? "bg-gold-50 text-ink ring-1 ring-gold-300" : "bg-slate-100 text-ink"}`}>
            <p className={`text-[0.7rem] font-semibold ${m.role === me ? "text-white/70" : "text-slate-500"}`}>{who(m)} · {formatDateTime(m.createdAt, lang)}</p>
            <p className="whitespace-pre-wrap">{m.body}</p>
            {m.hasFile && <a href={`/api/v1${apiBase}/messages/${m.id}/file`} target="_blank" rel="noreferrer" className="mt-1 inline-flex items-center gap-1 text-xs font-semibold underline"><Paperclip className="h-3.5 w-3.5" aria-hidden="true" />{l("Pièce jointe", "Attachment")}</a>}
          </li>
        ))}
      </ul>
      {action.msg && <Alert kind={action.msg.kind}>{action.msg.text}</Alert>}
      {canWrite && (
        <form onSubmit={send} className="space-y-2 border-t border-slate-100 pt-3">
          <textarea className="input min-h-20" value={body} onChange={(e) => setBody(e.target.value)} maxLength={4000} placeholder={l("Votre message", "Your message")} />
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label className="inline-flex cursor-pointer items-center gap-1 text-sm font-semibold text-brand-700"><Paperclip className="h-4 w-4" aria-hidden="true" />
              {file ? file.name : l("Photo, vidéo ou PDF", "Photo, video or PDF")}
              <input type="file" className="hidden" accept="image/jpeg,image/png,image/webp,video/mp4,application/pdf" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
            </label>
            <button className="btn-primary" disabled={action.busy || (body.trim().length < 2 && !file)}>{l("Envoyer", "Send")}</button>
          </div>
        </form>
      )}
    </section>
  );
}

function StarPicker({ value, onChange, label }: { value: number; onChange: (v: number) => void; label: string }) {
  return (
    <div>
      <p className="text-sm font-semibold text-ink">{label}</p>
      <div className="flex gap-1">
        {[1, 2, 3, 4, 5].map((i) => (
          <button key={i} type="button" onClick={() => onChange(i)} aria-label={`${i}/5`}>
            <Star className={`h-8 w-8 ${i <= value ? "fill-gold-400 text-gold-400" : "text-slate-300"}`} aria-hidden="true" />
          </button>
        ))}
      </div>
    </div>
  );
}

interface AfterSales {
  review: { rating: number; shopRating: number; comment: string | null; status: string; sellerReply: string | null } | null;
  claims: { id: string; number: string; kind: ClaimKind; status: ClaimStatus; createdAt: string }[];
  can: Record<ClaimKind | "review", boolean>;
}

/** Block of the client's order page: review, and requests to the shop (return, warranty, delivery, other). */
export function OrderAfterSales({ orderId }: { orderId: string }) {
  const { lang } = useI18n();
  const l = (fr: string, en: string) => (lang === "en" ? en : fr);
  const navigate = useNavigate();
  const action = useStoreAction();
  const [d, setD] = useState<AfterSales | null>(null);
  const load = useCallback(() => api.get<AfterSales>(`/store/claims/orders/${orderId}`).then(setD).catch(() => setD(null)), [orderId]);
  useEffect(() => { load(); }, [load]);
  const [rating, setRating] = useState(0);
  const [shopRating, setShopRating] = useState(0);
  const [comment, setComment] = useState("");
  const [kind, setKind] = useState<ClaimKind | null>(null);
  const [reason, setReason] = useState("");
  const [file, setFile] = useState<File | null>(null);
  if (!d) return null;
  const kinds = (["return", "warranty", "delivery", "other"] as ClaimKind[]).filter((k) => d.can[k]);
  const sendClaim = (e: FormEvent) => {
    e.preventDefault();
    if (!kind) return;
    const form = new FormData();
    form.set("orderId", orderId);
    form.set("kind", kind);
    form.set("body", reason.trim());
    if (file) form.set("file", file);
    action.run(() => api.post<{ id: string }>("/store/claims", form).then((r) => navigate(`/boutique/sav/${r.id}`)));
  };
  return (
    <div className="space-y-4">
      {action.msg && <Alert kind={action.msg.kind}>{action.msg.text}</Alert>}
      {d.review ? (
        <div className="card space-y-1 p-5 text-sm">
          <p className="font-semibold text-ink">{l("Votre avis", "Your review")}</p>
          <p className="flex items-center gap-2"><Stars value={d.review.rating} />{l("Boutique", "Shop")} <Stars value={d.review.shopRating} /></p>
          {d.review.comment && <p className="text-slate-700">{d.review.comment}</p>}
          {d.review.sellerReply && <p className="rounded-xl bg-slate-50 p-2 text-slate-600">{d.review.sellerReply}</p>}
        </div>
      ) : d.can.review && (
        <form className="card space-y-3 p-5" onSubmit={(e) => {
          e.preventDefault();
          action.run(() => api.post(`/store/claims/orders/${orderId}/review`, { rating, shopRating, comment: comment.trim() || undefined }).then(load), l("Merci pour votre avis.", "Thank you for your review."));
        }}>
          <p className="font-display text-lg font-bold text-ink">{l("Donnez votre avis", "Leave a review")}</p>
          <StarPicker value={rating} onChange={setRating} label={l("Le produit", "The product")} />
          <StarPicker value={shopRating} onChange={setShopRating} label={l("La boutique", "The shop")} />
          <textarea className="input min-h-20" value={comment} onChange={(e) => setComment(e.target.value)} maxLength={2000} placeholder={l("Votre commentaire (facultatif)", "Your comment (optional)")} />
          <button className="btn-primary" disabled={action.busy || !rating || !shopRating}>{l("Publier mon avis", "Post my review")}</button>
        </form>
      )}
      {d.claims.length > 0 && (
        <ul className="card divide-y divide-slate-100 p-2">
          {d.claims.map((c) => (
            <li key={c.id}><Link to={`/boutique/sav/${c.id}`} className="flex items-center justify-between gap-2 p-2 text-sm">
              <span>{CLAIM_KIND[c.kind][lang === "en" ? "en" : "fr"]} · {c.number} · {formatDate(c.createdAt, lang)}</span><ClaimChip status={c.status} />
            </Link></li>
          ))}
        </ul>
      )}
      {kinds.length > 0 && (
        <div className="card space-y-3 p-5">
          <p className="font-display text-lg font-bold text-ink">{l("Un problème ?", "A problem?")}</p>
          <div className="flex flex-wrap gap-2">
            {kinds.map((k) => (
              <button key={k} type="button" onClick={() => setKind(k)} className={`rounded-full border px-3 py-1.5 text-sm font-semibold ${kind === k ? "border-ink bg-ink text-white" : "border-slate-200"}`}>
                {k === "return" ? l("Retourner le produit", "Return the product") : k === "warranty" ? l("Faire jouer la garantie", "Use the warranty") : CLAIM_KIND[k][lang === "en" ? "en" : "fr"]}
              </button>
            ))}
          </div>
          {kind && (
            <form onSubmit={sendClaim} className="space-y-2">
              <Field label={l("Décrivez le problème", "Describe the problem")}><textarea className="input min-h-24" required minLength={10} maxLength={4000} value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
              <label className="inline-flex cursor-pointer items-center gap-1 text-sm font-semibold text-brand-700"><Paperclip className="h-4 w-4" aria-hidden="true" />
                {file ? file.name : l("Ajouter une photo ou une vidéo", "Add a photo or a video")}
                <input type="file" className="hidden" accept="image/jpeg,image/png,image/webp,video/mp4,application/pdf" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
              </label>
              <button className="btn-primary w-full" disabled={action.busy || reason.trim().length < 10}>{l("Envoyer à la boutique", "Send to the shop")}</button>
            </form>
          )}
        </div>
      )}
    </div>
  );
}

function ClaimHeader({ c }: { c: Claim }) {
  const { lang } = useI18n();
  return (
    <div className="card space-y-1 p-5">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <p className="text-xs text-slate-500">{c.number} · {formatDateTime(c.createdAt, lang)} · {c.orderNumber}</p>
          <h1 className="font-display text-xl font-bold text-ink">{CLAIM_KIND[c.kind][lang === "en" ? "en" : "fr"]} · {c.productName}</h1>
          <p className="text-sm text-slate-600">{c.variantLabel} · {c.shopName ?? c.shopCode}</p>
        </div>
        <ClaimChip status={c.status} />
      </div>
      <p className="whitespace-pre-wrap pt-2 text-sm text-slate-700">{c.reason}</p>
      {c.resolution && <Alert kind={c.status === "refused" ? "error" : "success"}>{c.resolution}{c.refundMinor > 0 ? ` · ${lang === "en" ? "Refunded" : "Remboursé"} ${formatMoney(c.refundMinor, c.currency, lang)}` : ""}</Alert>}
    </div>
  );
}

export function StoreClaimsPage() {
  const { lang } = useI18n();
  const l = (fr: string, en: string) => (lang === "en" ? en : fr);
  const [rows, setRows] = useState<Claim[] | null>(null);
  useEffect(() => { api.get<{ claims: Claim[] }>("/store/claims").then((r) => setRows(r.claims)).catch(() => setRows([])); }, []);
  if (!rows) return <Spinner />;
  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <Link to="/boutique/commandes" className="inline-flex items-center gap-1 text-sm font-semibold text-brand-700"><ArrowLeft className="h-4 w-4" aria-hidden="true" />{l("Mes commandes", "My orders")}</Link>
      <h1 className="font-display text-2xl font-bold text-ink">{l("Service après-vente", "After-sales service")}</h1>
      {rows.length === 0 ? <p className="card p-8 text-center text-slate-600">{l("Aucune demande. Ouvrez une commande reçue pour en faire une.", "No request. Open a received order to make one.")}</p> : (
        <ul className="space-y-2">{rows.map((c) => (
          <li key={c.id}><Link to={`/boutique/sav/${c.id}`} className="card flex items-center justify-between gap-3 p-3">
            <span className="min-w-0"><span className="block truncate font-semibold text-ink">{c.productName}</span>
              <span className="block text-xs text-slate-500">{CLAIM_KIND[c.kind][lang === "en" ? "en" : "fr"]} · {c.number} · {formatDate(c.updatedAt, lang)}</span></span>
            <ClaimChip status={c.status} />
          </Link></li>
        ))}</ul>
      )}
    </div>
  );
}

export function StoreClaimPage() {
  const { id } = useParams();
  const { lang } = useI18n();
  const l = (fr: string, en: string) => (lang === "en" ? en : fr);
  const action = useStoreAction();
  const [d, setD] = useState<{ claim: Claim; messages: ClaimMessage[] } | null>(null);
  const load = useCallback(() => api.get<NonNullable<typeof d>>(`/store/claims/${id}`).then(setD), [id]);
  useEffect(() => { load(); }, [load]);
  if (!d) return <Spinner />;
  const c = d.claim;
  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <Link to={`/boutique/commandes/${c.orderId}`} className="inline-flex items-center gap-1 text-sm font-semibold text-brand-700"><ArrowLeft className="h-4 w-4" aria-hidden="true" />{c.orderNumber}</Link>
      <ClaimHeader c={c} />
      <ClaimThread messages={d.messages} apiBase={`/store/claims/${c.id}`} me="client" canWrite={isOpenClaim(c.status)} onSent={load} />
      {action.msg && <Alert kind={action.msg.kind}>{action.msg.text}</Alert>}
      {isOpenClaim(c.status) && (
        <div className="flex flex-wrap gap-2">
          {c.status !== "escalated" && (
            <button className="btn-outline" disabled={action.busy} onClick={() => action.run(() => api.post(`/store/claims/${c.id}/escalate`).then(load), l("NOHIVO a été prévenu et va examiner votre demande.", "NOHIVO was told and will review your request."))}>
              {l("Demander l'aide de NOHIVO", "Ask NOHIVO for help")}
            </button>
          )}
          <button className="btn-outline" disabled={action.busy} onClick={() => action.run(() => api.post(`/store/claims/${c.id}/close`).then(load))}>{l("Mon problème est réglé", "My problem is solved")}</button>
        </div>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Seller                                                              */
/* ------------------------------------------------------------------ */

export function StoreSellerClaimsPage() {
  const { lang } = useI18n();
  const l = (fr: string, en: string) => (lang === "en" ? en : fr);
  const [rows, setRows] = useState<Claim[] | null>(null);
  useEffect(() => { api.get<{ claims: Claim[] }>("/me/store/after-sales/claims").then((r) => setRows(r.claims)).catch(() => setRows([])); }, []);
  if (!rows) return <Spinner />;
  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <Link to="/store/boutique-vendeur" className="inline-flex items-center gap-1 text-sm font-semibold text-brand-700"><ArrowLeft className="h-4 w-4" aria-hidden="true" />{l("Espace vendeur", "Seller space")}</Link>
      <h1 className="font-display text-2xl font-bold text-ink">{l("Service après-vente", "After-sales service")}</h1>
      {rows.length === 0 ? <p className="card p-8 text-center text-slate-600">{l("Aucune demande.", "No request.")}</p> : (
        <ul className="space-y-2">{rows.map((c) => (
          <li key={c.id}><Link to={`/store/vendeur/sav/${c.id}`} className="card flex items-center justify-between gap-3 p-3">
            <span className="min-w-0"><span className="block truncate font-semibold text-ink">{c.productName}</span>
              <span className="block text-xs text-slate-500">{CLAIM_KIND[c.kind][lang === "en" ? "en" : "fr"]} · {c.number} · {c.orderNumber} · {formatDate(c.updatedAt, lang)}</span></span>
            <ClaimChip status={c.status} />
          </Link></li>
        ))}</ul>
      )}
    </div>
  );
}

export function StoreSellerClaimPage() {
  const { id } = useParams();
  const { lang } = useI18n();
  const l = (fr: string, en: string) => (lang === "en" ? en : fr);
  const [d, setD] = useState<{ claim: Claim; messages: ClaimMessage[] } | null>(null);
  const load = useCallback(() => api.get<NonNullable<typeof d>>(`/me/store/after-sales/claims/${id}`).then(setD), [id]);
  useEffect(() => { load(); }, [load]);
  if (!d) return <Spinner />;
  const c = d.claim;
  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <Link to="/store/vendeur/sav" className="inline-flex items-center gap-1 text-sm font-semibold text-brand-700"><ArrowLeft className="h-4 w-4" aria-hidden="true" />{l("Service après-vente", "After-sales service")}</Link>
      <ClaimHeader c={c} />
      {isOpenClaim(c.status) && <Alert kind="info">{l("Votre paiement pour cette commande attend que la demande soit réglée.", "Your payout for this order waits until the request is settled.")}</Alert>}
      <ClaimThread messages={d.messages} apiBase={`/me/store/after-sales/claims/${c.id}`} me="seller" canWrite={isOpenClaim(c.status)} onSent={load} />
    </div>
  );
}

export function StoreSellerReviewsPage() {
  const { lang } = useI18n();
  const l = (fr: string, en: string) => (lang === "en" ? en : fr);
  const action = useStoreAction();
  const [rows, setRows] = useState<{ id: string; rating: number; shopRating: number; comment: string | null; status: string; sellerReply: string | null; createdAt: string; orderNumber: string; productName: string; variantLabel: string }[] | null>(null);
  const [replies, setReplies] = useState<Record<string, string>>({});
  const load = useCallback(() => api.get<{ reviews: NonNullable<typeof rows> }>("/me/store/after-sales/reviews").then((r) => setRows(r.reviews)), []);
  useEffect(() => { load(); }, [load]);
  if (!rows) return <Spinner />;
  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <Link to="/store/boutique-vendeur" className="inline-flex items-center gap-1 text-sm font-semibold text-brand-700"><ArrowLeft className="h-4 w-4" aria-hidden="true" />{l("Espace vendeur", "Seller space")}</Link>
      <h1 className="font-display text-2xl font-bold text-ink">{l("Avis clients", "Client reviews")}</h1>
      {action.msg && <Alert kind={action.msg.kind}>{action.msg.text}</Alert>}
      {rows.length === 0 ? <p className="card p-8 text-center text-slate-600">{l("Aucun avis pour l'instant.", "No review yet.")}</p> : rows.map((r) => (
        <div key={r.id} className="card space-y-2 p-4 text-sm">
          <p className="flex flex-wrap items-center gap-2"><Stars value={r.rating} /><span className="font-semibold text-ink">{r.productName}</span>
            <span className="text-xs text-slate-500">{r.orderNumber} · {formatDate(r.createdAt, lang)}{r.status === "hidden" ? l(" · masqué par NOHIVO", " · hidden by NOHIVO") : ""}</span></p>
          {r.comment && <p className="whitespace-pre-wrap text-slate-700">{r.comment}</p>}
          {r.sellerReply ? <p className="rounded-xl bg-slate-50 p-2 text-slate-600">{r.sellerReply}</p> : (
            <div className="flex gap-2">
              <input className="input" value={replies[r.id] ?? ""} onChange={(e) => setReplies({ ...replies, [r.id]: e.target.value })} maxLength={1500} placeholder={l("Répondre", "Reply")} />
              <button className="btn-outline" disabled={action.busy || (replies[r.id] ?? "").trim().length < 2}
                onClick={() => action.run(() => api.post(`/me/store/after-sales/reviews/${r.id}/reply`, { reply: replies[r.id].trim() }).then(load))}>{l("Envoyer", "Send")}</button>
            </div>
          )}
        </div>
      ))}
    </div>
  );
}

interface SellerPromotion { id: string; title: string; percentBp: number; startsAt: string; endsAt: string; status: string; reviewNote: string | null; productId: string | null; productName: string | null; live: boolean }
const PROMO_STATUS: Record<string, { fr: string; en: string }> = {
  pending: { fr: "En attente de NOHIVO", en: "Waiting for NOHIVO" }, approved: { fr: "Approuvée", en: "Approved" },
  rejected: { fr: "Refusée", en: "Refused" }, stopped: { fr: "Arrêtée", en: "Stopped" },
};

export function StoreSellerPromotionsPage() {
  const { lang } = useI18n();
  const l = (fr: string, en: string) => (lang === "en" ? en : fr);
  const action = useStoreAction();
  const [d, setD] = useState<{ promotions: SellerPromotion[]; products: { id: string; name: string }[] } | null>(null);
  const load = useCallback(() => api.get<NonNullable<typeof d>>("/me/store/after-sales/promotions").then(setD), []);
  useEffect(() => { load(); }, [load]);
  const today = new Date().toISOString().slice(0, 10);
  const [f, setF] = useState({ productId: "", title: "", pct: "", start: today, end: "" });
  if (!d) return <Spinner />;
  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <Link to="/store/boutique-vendeur" className="inline-flex items-center gap-1 text-sm font-semibold text-brand-700"><ArrowLeft className="h-4 w-4" aria-hidden="true" />{l("Espace vendeur", "Seller space")}</Link>
      <h1 className="font-display text-2xl font-bold text-ink">{l("Promotions", "Promotions")}</h1>
      {action.msg && <Alert kind={action.msg.kind}>{action.msg.text}</Alert>}
      <form className="card grid gap-3 p-5 sm:grid-cols-2" onSubmit={(e) => {
        e.preventDefault();
        action.run(() => api.post("/me/store/after-sales/promotions", {
          productId: f.productId || null, title: f.title.trim(), percent: Number(f.pct.replace(",", ".")),
          startsAt: new Date(`${f.start}T00:00:00`).toISOString(), endsAt: new Date(`${f.end}T23:59:59`).toISOString(),
        }).then(() => { setF({ productId: "", title: "", pct: "", start: today, end: "" }); return load(); }), l("Promotion envoyée à NOHIVO pour validation.", "Promotion sent to NOHIVO for approval."));
      }}>
        <Field label={l("Produit", "Product")}><select className="input" value={f.productId} onChange={(e) => setF({ ...f, productId: e.target.value })}>
          <option value="">{l("Toute la boutique", "Whole shop")}</option>
          {d.products.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select></Field>
        <Field label={l("Nom de la promotion", "Promotion name")}><input className="input" required minLength={3} maxLength={120} value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} /></Field>
        <Field label={l("Remise (%)", "Discount (%)")}><input className="input" inputMode="decimal" required value={f.pct} onChange={(e) => setF({ ...f, pct: e.target.value })} /></Field>
        <div className="grid grid-cols-2 gap-2">
          <Field label={l("Du", "From")}><input type="date" className="input" required value={f.start} onChange={(e) => setF({ ...f, start: e.target.value })} /></Field>
          <Field label={l("Au", "To")}><input type="date" className="input" required min={f.start} value={f.end} onChange={(e) => setF({ ...f, end: e.target.value })} /></Field>
        </div>
        <button className="btn-primary sm:col-span-2" disabled={action.busy}>{l("Demander la promotion", "Ask for the promotion")}</button>
      </form>
      <ul className="space-y-2">
        {d.promotions.map((p) => (
          <li key={p.id} className="card flex flex-wrap items-center justify-between gap-2 p-3 text-sm">
            <span className="min-w-0">
              <span className="block font-semibold text-ink">{p.title} · −{percent(p.percentBp)} %</span>
              <span className="block text-xs text-slate-500">{p.productName ?? l("Toute la boutique", "Whole shop")} · {formatDate(p.startsAt, lang)} → {formatDate(p.endsAt, lang)} · {p.live ? l("En cours", "Running") : PROMO_STATUS[p.status]?.[lang === "en" ? "en" : "fr"]}</span>
              {p.reviewNote && <span className="block text-xs text-slate-600">{p.reviewNote}</span>}
            </span>
            {(p.status === "pending" || p.status === "approved") && (
              <button className="btn-outline" disabled={action.busy} onClick={() => action.run(() => api.post(`/me/store/after-sales/promotions/${p.id}/stop`).then(load))}>{l("Arrêter", "Stop")}</button>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}

