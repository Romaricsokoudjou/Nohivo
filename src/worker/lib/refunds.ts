import { sql, type SQL } from "drizzle-orm";
import type { Database } from "../db/client";
import { ApiError } from "./http";
import { convertMinor, getSetting } from "./money";
import { notify } from "./notify";
import { amountText, move, platformWalletId, refundHeldBooking, walletId, type Executor } from "./wallet";
import { applyRefund, loadBooking } from "./place";
import { refundRide } from "../routes/mobility";

/**
 * NOHIVO central refund system (Romaric, 16 December 2026: his specification « SYSTÈME DE REMBOURSEMENT NOHIVO » and the
 * mock-up he approved).
 *
 * - A client asks for a refund on something they paid: a ride (NOHIVO GO), a delivery (NOHIVO DELIVERY), a WORKERS
 *   appointment, a NOHIVO PLACE booking, a NOHIVO STORE order or a restaurant order. The amounts always come from the
 *   server: what was really paid, minus what the service itself already gave back and what earlier requests refunded.
 * - The administration reviews it, approves all or part of it, refuses it or asks for more information, always with a note.
 *   Automatic rules (set in ADMIN) may approve some requests; none is ever executed without an administrator's confirmation.
 * - Execution, once confirmed: to the NOHIVO wallet at once; to Mobile Money or another way, the administrator sends the money
 *   by hand and enters its reference (NOHIVO has no automatic payout). A payment still held by NOHIVO and refunded in full goes
 *   back through the service itself, so the professional is never paid for it; any other refund is paid by NOHIVO's own wallet.
 * - Every step is written to refund_request_events, which can never be changed or deleted.
 */

export const SOURCE_TYPES = ["ride", "booking", "lodging", "store", "food"] as const;
export type SourceType = (typeof SOURCE_TYPES)[number];
export type Service = "go" | "delivery" | "workers" | "place" | "store" | "food";
export const STATUSES = ["pending", "reviewing", "info_requested", "approved", "rejected", "processing", "refunded", "cancelled"] as const;
export type RefundStatus = (typeof STATUSES)[number];
export const OPEN_STATUSES: RefundStatus[] = ["pending", "reviewing", "info_requested", "approved", "processing"];

/** Reasons offered for each service (labels on the web side). */
export const REASONS: Record<Service, string[]> = {
  go: ["driver_absent", "ride_cancelled", "paid_not_done", "billing_error", "other"],
  delivery: ["not_delivered", "package_lost", "package_damaged", "wrong_delivery", "billing_error", "other"],
  workers: ["pro_absent", "not_done", "partially_done", "quality_dispute", "other"],
  place: ["booking_cancelled", "unavailable", "not_honoured", "not_compliant", "other"],
  store: ["not_delivered", "wrong_product", "damaged", "warranty_defect", "order_cancelled", "other"],
  food: ["not_delivered", "order_cancelled", "wrong_order", "other"],
};

export const SERVICE_NAME: Record<Service, string> = {
  go: "NOHIVO GO", delivery: "NOHIVO DELIVERY", workers: "NOHIVO WORKERS", place: "NOHIVO PLACE", store: "NOHIVO STORE", food: "NOHIVO RESTAURANTS",
};

export interface Source {
  type: SourceType;
  id: string;
  clientId: string;
  providerUserId: string | null;
  service: Service;
  ref: string;
  title: string;
  currency: string;
  /** What the client really paid (0 when nothing is confirmed). */
  paidMinor: number;
  /** What the service itself already gave back (automatic cancellation, after-sales, PLACE conditions). */
  moduleRefundedMinor: number;
  /** The payment is still held by NOHIVO: the professional has not been paid yet. */
  held: boolean;
  cancelled: boolean;
  createdAt: string;
}

/** One SELECT per kind of operation, with the same columns; `where` filters it. */
function sourceSelect(type: SourceType, where: SQL): SQL {
  switch (type) {
    case "ride":
      return sql`SELECT 'ride'::text AS type, r.id::text AS id, r.client_id::text AS "clientId", co.user_id::text AS "providerUserId",
          CASE WHEN r.service = 'go' THEN 'go' ELSE 'delivery' END AS service,
          (CASE WHEN r.service = 'go' THEN 'GO-' ELSE 'DL-' END) || upper(substr(r.id::text, 1, 8)) AS ref,
          coalesce(r.pickup_address, '') || ' → ' || coalesce(r.dropoff_address, '') AS title, r.currency_code AS currency,
          (CASE WHEN r.payment_method = 'wallet' AND r.payment_state IN ('held', 'paid', 'released', 'refunded') THEN coalesce(r.paid_minor, 0)
                WHEN r.payment_method = 'cash' AND (r.payment_state = 'paid' OR r.status = 'completed') THEN r.price_minor ELSE 0 END)::float8 AS "paidMinor",
          (CASE WHEN r.payment_state = 'refunded' THEN coalesce(r.paid_minor, 0) ELSE 0 END)::float8 AS "moduleRefundedMinor",
          (r.payment_method = 'wallet' AND r.payment_state = 'held') AS held, (r.status = 'cancelled') AS cancelled, r.created_at AS "createdAt"
        FROM rides r LEFT JOIN couriers co ON co.id = r.courier_id WHERE ${where}`;
    case "booking":
      return sql`SELECT 'booking'::text AS type, b.id::text AS id, b.client_id::text AS "clientId", pp.user_id::text AS "providerUserId",
          'workers'::text AS service, 'BK-' || upper(substr(b.id::text, 1, 8)) AS ref,
          coalesce((SELECT tt.name FROM trade_translations tt WHERE tt.trade_id = b.trade_id AND tt.language = 'fr' LIMIT 1), '') || ' · ' || coalesce(pp.display_name, '') AS title, b.currency_code AS currency,
          (CASE WHEN b.payment_state IN ('held', 'released', 'refunded') THEN coalesce(b.paid_minor, 0) ELSE 0 END)::float8 AS "paidMinor",
          (CASE WHEN b.payment_state = 'refunded' THEN coalesce(b.paid_minor, 0) ELSE 0 END)::float8 AS "moduleRefundedMinor",
          (b.payment_state = 'held') AS held, (b.status = 'cancelled') AS cancelled, b.created_at AS "createdAt"
        FROM bookings b JOIN pro_profiles pp ON pp.id = b.pro_id WHERE ${where}`;
    case "lodging":
      return sql`SELECT 'lodging'::text AS type, l.id::text AS id, l.client_id::text AS "clientId", e.owner_id::text AS "providerUserId",
          'place'::text AS service, 'PL-' || lpad(l.number::text, 6, '0') AS ref,
          coalesce(e.trade_name, '') || ' · ' || coalesce(l.unit_name, '') AS title, l.currency_code AS currency,
          l.total_minor::float8 AS "paidMinor", l.refunded_minor::float8 AS "moduleRefundedMinor",
          (l.payout_state = 'held') AS held, (l.status = 'cancelled') AS cancelled, l.created_at AS "createdAt"
        FROM lodging_bookings l JOIN lodging_establishments e ON e.id = l.establishment_id WHERE ${where}`;
    case "store":
      return sql`SELECT 'store'::text AS type, o.id::text AS id, o.client_id::text AS "clientId", s.owner_id::text AS "providerUserId",
          'store'::text AS service, o.number AS ref, coalesce(o.product_name, '') AS title, o.currency_code AS currency,
          (CASE WHEN EXISTS (SELECT 1 FROM store_installment_plans pl WHERE pl.order_id = o.id)
                THEN (SELECT coalesce(sum(p.amount_minor), 0) FROM store_installment_payments p JOIN store_installment_plans pl ON pl.id = p.plan_id
                      WHERE pl.order_id = o.id AND p.paid_at IS NOT NULL)
                WHEN o.paid_at IS NOT NULL THEN o.total_minor ELSE 0 END)::float8 AS "paidMinor",
          coalesce(o.refunded_minor, 0)::float8 AS "moduleRefundedMinor",
          (o.status <> 'closed') AS held, (o.status IN ('cancelled', 'returned')) AS cancelled, o.created_at AS "createdAt"
        FROM store_orders o LEFT JOIN store_shops s ON s.id = o.shop_id WHERE ${where}`;
    case "food":
      return sql`SELECT 'food'::text AS type, f.id::text AS id, f.client_id::text AS "clientId", pp.user_id::text AS "providerUserId",
          'food'::text AS service, 'FD-' || lpad(f.number::text, 6, '0') AS ref, coalesce(pp.display_name, '') AS title, f.currency_code AS currency,
          (CASE WHEN f.payment_method = 'wallet' AND f.payment_state IN ('held', 'released', 'refunded') THEN f.total_minor
                WHEN f.payment_method = 'cash' AND f.status = 'completed' THEN f.total_minor ELSE 0 END)::float8 AS "paidMinor",
          (CASE WHEN f.payment_state = 'refunded' THEN f.total_minor ELSE 0 END)::float8 AS "moduleRefundedMinor",
          (f.payment_state = 'held') AS held, (f.status IN ('cancelled', 'refused')) AS cancelled, f.created_at AS "createdAt"
        FROM food_orders f JOIN pro_profiles pp ON pp.id = f.pro_id WHERE ${where}`;
  }
}

const idWhere: Record<SourceType, (id: string) => SQL> = {
  ride: (id) => sql`r.id = ${id}`,
  booking: (id) => sql`b.id = ${id}`,
  lodging: (id) => sql`l.id = ${id}`,
  store: (id) => sql`o.id = ${id}`,
  food: (id) => sql`f.id = ${id}`,
};
const clientWhere: Record<SourceType, (userId: string) => SQL> = {
  ride: (u) => sql`r.client_id = ${u}`,
  booking: (u) => sql`b.client_id = ${u}`,
  lodging: (u) => sql`l.client_id = ${u}`,
  store: (u) => sql`o.client_id = ${u}`,
  food: (u) => sql`f.client_id = ${u}`,
};

function toSource(r: Record<string, unknown>): Source {
  return {
    type: r.type as SourceType, id: String(r.id), clientId: String(r.clientId), providerUserId: (r.providerUserId as string | null) ?? null,
    service: r.service as Service, ref: String(r.ref), title: String(r.title ?? ""), currency: String(r.currency),
    paidMinor: Number(r.paidMinor ?? 0), moduleRefundedMinor: Number(r.moduleRefundedMinor ?? 0), held: !!r.held, cancelled: !!r.cancelled,
    createdAt: String(r.createdAt),
  };
}

export async function loadSource(db: Executor, type: SourceType, id: string): Promise<Source | null> {
  const rows = (await db.execute(sourceSelect(type, idWhere[type](id)))) as unknown as Record<string, unknown>[];
  return rows[0] ? toSource(rows[0]) : null;
}

/** What earlier requests already refunded on this operation. */
async function centralRefundedMinor(db: Executor, type: SourceType, id: string, exceptRequest?: string) {
  // A refund that went back through the service itself is already counted by the service (moduleRefundedMinor).
  const rows = await db.execute(sql`SELECT coalesce(sum(refunded_minor), 0)::float8 AS s FROM refund_requests
    WHERE source_type = ${type} AND source_id = ${id} AND executed_via IS DISTINCT FROM 'service' ${exceptRequest ? sql`AND id <> ${exceptRequest}` : sql``}`);
  return Number((rows[0] as { s: number }).s);
}

/** What can still be refunded on an operation: paid, minus what the service and earlier requests gave back. */
export async function refundableMinor(db: Executor, s: Source, exceptRequest?: string) {
  return Math.max(0, s.paidMinor - s.moduleRefundedMinor - (await centralRefundedMinor(db, s.type, s.id, exceptRequest)));
}

/** The client's paid operations that can still be refunded and have no open request, newest first. */
export async function eligibleSources(db: Database, userId: string) {
  const parts = SOURCE_TYPES.map((t) => sourceSelect(t, clientWhere[t](userId)));
  const rows = (await db.execute(sql`SELECT x.*, (x."paidMinor" - x."moduleRefundedMinor" - coalesce((SELECT sum(rr.refunded_minor) FROM refund_requests rr
        WHERE rr.source_type = x.type AND rr.source_id::text = x.id AND rr.executed_via IS DISTINCT FROM 'service'), 0))::float8 AS "refundableMinor"
      FROM (${sql.join(parts, sql` UNION ALL `)}) x
      WHERE x."paidMinor" > 0
        AND NOT EXISTS (SELECT 1 FROM refund_requests rr WHERE rr.source_type = x.type AND rr.source_id::text = x.id
          AND rr.status IN ('pending', 'reviewing', 'info_requested', 'approved', 'processing'))
      ORDER BY x."createdAt" DESC LIMIT 60`)) as unknown as Record<string, unknown>[];
  return rows
    .map((r) => ({ ...toSource(r), refundableMinor: Number(r.refundableMinor) }))
    .filter((r) => r.refundableMinor > 0)
    .map(({ clientId: _c, providerUserId: _p, held: _h, ...rest }) => rest);
}

/** Automatic rules, set in ADMIN; they only approve: execution always waits for an administrator. */
export interface AutoRules {
  /** The operation was cancelled, paid and nothing was given back: approve the full amount. */
  cancelledUnrefunded: boolean;
  /** Small amounts: approve when the amount asked is at most this many US cents (converted). */
  smallAmount: boolean;
  smallAmountUsdCents: number;
}
export const DEFAULT_RULES: AutoRules = { cancelledUnrefunded: true, smallAmount: false, smallAmountUsdCents: 500 };

export async function autoRules(db: Executor): Promise<AutoRules> {
  return { ...DEFAULT_RULES, ...(await getSetting<Partial<AutoRules>>(db, "refund_auto_rules", DEFAULT_RULES)) };
}

/** Which rule, if any, approves a new request at once. */
export async function matchingRule(db: Executor, s: Source, requestedMinor: number, refundable: number) {
  const rules = await autoRules(db);
  if (rules.cancelledUnrefunded && s.cancelled && s.moduleRefundedMinor === 0 && requestedMinor === refundable) return "cancelled_unrefunded";
  if (rules.smallAmount && rules.smallAmountUsdCents > 0) {
    const limit = await convertMinor(db, rules.smallAmountUsdCents, "USD", s.currency);
    if (limit && requestedMinor <= limit.amountMinor) return "small_amount";
  }
  return null;
}

export async function addEvent(db: Executor, e: {
  requestId: string; actorId: string | null; role: "client" | "admin" | "system"; action: string;
  from?: string | null; to?: string | null; amountMinor?: number | null; method?: string | null; reference?: string | null; note?: string | null;
}) {
  await db.execute(sql`INSERT INTO refund_request_events (request_id, actor_id, actor_role, action, from_status, to_status, amount_minor, method, reference, note, created_at)
    VALUES (${e.requestId}, ${e.actorId}, ${e.role}, ${e.action}, ${e.from ?? null}, ${e.to ?? null}, ${e.amountMinor ?? null}, ${e.method ?? null},
      ${e.reference ?? null}, ${e.note ?? null}, clock_timestamp())`);
}

const STATUS_TEXT: Record<string, { fr: string; en: string }> = {
  pending: { fr: "Demande de remboursement reçue", en: "Refund request received" },
  reviewing: { fr: "Demande de remboursement en cours d'examen", en: "Refund request under review" },
  info_requested: { fr: "Informations complémentaires demandées", en: "More information requested" },
  approved: { fr: "Remboursement approuvé", en: "Refund approved" },
  rejected: { fr: "Remboursement refusé", en: "Refund refused" },
  processing: { fr: "Remboursement en cours", en: "Refund in progress" },
  refunded: { fr: "Remboursement effectué", en: "Refund completed" },
  failed: { fr: "Échec du remboursement", en: "Refund failed" },
};

/** Tells the client about a step of their request, in their language. */
export async function tellClient(db: Database, userId: string, requestId: string, number: string, what: keyof typeof STATUS_TEXT,
  amount?: { minor: number; currency: string } | null, note?: string | null) {
  const t = STATUS_TEXT[what];
  const a = amount ? await amountText(db, amount.minor, amount.currency) : null;
  const body = {
    fr: [number, a ? a.fr : null, note].filter(Boolean).join(" · "),
    en: [number, a ? a.en : null, note].filter(Boolean).join(" · "),
  };
  await notify(db, userId, "refund." + what, t, body, `/mes-remboursements/${requestId}`);
}

export interface RequestRow {
  id: string; number: string; userId: string; sourceType: SourceType; sourceId: string; service: Service; currency: string;
  paidMinor: number; requestedMinor: number; approvedMinor: number | null; refundedMinor: number; status: RefundStatus;
  method: string | null; executionKey: string | null; decidedBy: string | null;
}

export async function lockRequest(tx: Executor, id: string): Promise<RequestRow> {
  const [r] = (await tx.execute(sql`SELECT id, number, user_id AS "userId", source_type AS "sourceType", source_id AS "sourceId", service,
      currency_code AS currency, paid_minor::float8 AS "paidMinor", requested_minor::float8 AS "requestedMinor", approved_minor::float8 AS "approvedMinor",
      refunded_minor::float8 AS "refundedMinor", status, method, execution_key AS "executionKey", decided_by AS "decidedBy"
    FROM refund_requests WHERE id = ${id} FOR UPDATE`)) as unknown as RequestRow[];
  if (!r) throw new ApiError(404, "refund_not_found");
  return { ...r, paidMinor: Number(r.paidMinor), requestedMinor: Number(r.requestedMinor),
    approvedMinor: r.approvedMinor == null ? null : Number(r.approvedMinor), refundedMinor: Number(r.refundedMinor) };
}

/**
 * Credits the client's NOHIVO wallet with `amount`, inside the caller's transaction.
 * A payment still held by NOHIVO and refunded in full goes back through its own service (the professional is then never
 * paid for it); everything else is paid from NOHIVO's own wallet. Returns how it was done, for the history.
 */
export async function creditWallet(tx: Executor, r: RequestRow, s: Source, amount: number, actorId: string): Promise<"service" | "nohivo"> {
  const note = `${r.number} · ${SERVICE_NAME[s.service]} ${s.ref}`;
  const fullHeld = s.held && s.moduleRefundedMinor === 0 && amount === s.paidMinor;
  if (fullHeld && s.type === "ride") {
    if (await refundRide(tx, s.id, actorId, note)) return "service";
  }
  if (fullHeld && s.type === "booking") {
    if (await refundHeldBooking(tx, s.id, actorId, note)) return "service";
  }
  if (s.held && s.type === "lodging") {
    const b = await loadBooking(tx, s.id, true);
    if (b.payoutState === "held") {
      await applyRefund(tx, b, b.refundedMinor + amount, actorId, note);
      return "service";
    }
  }
  await move(tx, await platformWalletId(tx, s.currency), -amount, "claim_refund", { actorId, counterpartyId: s.clientId, note });
  await move(tx, await walletId(tx, s.clientId, s.currency), amount, "claim_refund", { actorId, note });
  return "nohivo";
}

/** Records money sent by hand (Mobile Money or another way) as paid out by NOHIVO's own wallet. */
export async function recordManualPayout(tx: Executor, r: RequestRow, s: Source, amount: number, actorId: string, reference: string) {
  const note = `${r.number} · ${SERVICE_NAME[s.service]} ${s.ref} · ${r.method === "mobile_money" ? "Mobile Money" : "Autre moyen"} ${reference}`.slice(0, 255);
  await move(tx, await platformWalletId(tx, s.currency), -amount, "claim_refund", { actorId, counterpartyId: s.clientId, note });
}
