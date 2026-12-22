import { sql } from "drizzle-orm";
import type { Env } from "../env";
import type { Database } from "../db/client";
import { ApiError } from "./http";
import { notify } from "./notify";
import { sendMail } from "./mailer";
import { sendPushToUser } from "./webpush";
import { getSetting } from "./money";
import { move, platformWalletId, walletId, type Executor } from "./wallet";

/**
 * NOHIVO PLACE: bookings of hotels, residences, furnished flats, studios, villas and houses.
 *
 * Money (Romaric's specification, 2026-12-14):
 * - The client pays the whole stay from the NOHIVO wallet when booking (the debit is checked by the server, never trusted
 *   from the screen; a request key sent with each attempt means a double tap never pays twice).
 * - NOHIVO's 15 % (the establishment's rate, frozen on the booking) goes to the NOHIVO wallet at once.
 * - The owner's 85 % is held, then credited to the owner's PLACE earnings (withdrawable only) 24 hours after the check-in
 *   time, unless the stay is cancelled or a serious report (urgent or critical) is open.
 * - A refund recalculates both shares on what is really kept: NOHIVO's share is always 15 % of the amount kept.
 * - Payment provider fees are recorded apart and paid by NOHIVO: they never change the 15 %.
 */

export const LODGING_TYPES = ["hotel", "residence", "apartment", "studio", "villa", "house", "guesthouse", "lodge", "hostel", "other"] as const;
export const UNIT_KINDS = ["room", "suite", "apartment", "studio", "villa", "house", "dorm", "conference", "other"] as const;
export const AMENITIES = [
  "wifi", "air_conditioning", "parking", "pool", "restaurant", "security", "hot_water", "kitchen", "tv", "gym", "cleaning",
  "reception_24h", "breakfast", "airport_shuttle", "laundry", "generator", "balcony", "sea_view", "family", "pets", "accessible", "workspace",
] as const;
export const POLICIES = ["flexible", "moderate", "strict", "non_refundable"] as const;
export type Policy = (typeof POLICIES)[number];

/**
 * Share of the paid amount given back when the client cancels, in basis points, from the hours left before the check-in time.
 * flexible: everything until 24 h before, then all but the first night (handled by the caller: firstNightBp).
 * moderate: everything until 5 days before, then half. strict: half until 7 days before, then nothing. non_refundable: nothing.
 */
export function refundBp(policy: Policy, hoursBefore: number, firstNightShareBp: number) {
  if (policy === "flexible") return hoursBefore >= 24 ? 10000 : Math.max(0, 10000 - firstNightShareBp);
  if (policy === "moderate") return hoursBefore >= 5 * 24 ? 10000 : 5000;
  if (policy === "strict") return hoursBefore >= 7 * 24 ? 5000 : 0;
  return 0;
}

export const commissionOf = (amount: number, bp: number) => Math.floor((amount * bp) / 10000);

export const bookingRef = (n: number | string) => `NP-${n}`;

/* ------------------------------------------------------------------ */
/* Messages                                                            */
/* ------------------------------------------------------------------ */

type Text = { fr: string; en: string };

/** In-app notification, push on the phone, and an e-mail when asked (booking and payment matters). Never throws. */
export async function tell(env: Env, db: Database, userId: string, type: string, title: Text, body: Text | null, link: string, opts: { email?: boolean; urgent?: boolean } = {}) {
  try {
    await notify(db, userId, type, title, body, link);
    const [u] = (await db.execute(sql`SELECT email, language, first_name AS "firstName" FROM users WHERE id = ${userId}`)) as unknown as
      { email: string | null; language: string; firstName: string }[];
    if (!u) return;
    const en = u.language === "en";
    await sendPushToUser(env, db, userId, { kind: "notice", title: en ? title.en : title.fr, body: (en ? body?.en : body?.fr) ?? "", tag: `place-${type}`, url: link },
      { ttl: 86400, urgency: opts.urgent ? "high" : "normal" });
    if (opts.email && u.email) {
      const url = `${env.APP_URL}${link}`;
      await sendMail(env, {
        to: u.email,
        subject: `NOHIVO PLACE · ${en ? title.en : title.fr}`,
        text: `${en ? "Hello" : "Bonjour"} ${u.firstName},\n\n${en ? title.en : title.fr}\n${(en ? body?.en : body?.fr) ?? ""}\n\n${url}\n\n${en ? "The NOHIVO team" : "L'équipe NOHIVO"}`,
      });
    }
  } catch (e) {
    console.error("place notice failed", (e as Error).message);
  }
}

export async function adminsWith(db: Executor, permission: string) {
  return (await db.execute(sql`SELECT DISTINCT u.id FROM users u JOIN admin_roles ar ON ar.id = u.admin_role_id
    WHERE u.status = 'active' AND (EXISTS (SELECT 1 FROM admin_role_permissions p WHERE p.role_id = u.admin_role_id AND p.permission = ${permission})
      OR (ar.key = 'delegate_admin' AND ${permission} NOT IN ('admins.manage', 'security.manage')))`)) as unknown as { id: string }[];
}

/* ------------------------------------------------------------------ */
/* Availability and price                                              */
/* ------------------------------------------------------------------ */

export interface StayQuote {
  unitId: string; unitName: string; establishmentId: string; establishmentName: string; ownerId: string;
  nights: number; nightly: { date: string; priceMinor: number }[]; nightsMinor: number; stayFeeMinor: number; totalMinor: number;
  currency: string; commissionBp: number; policy: Policy; available: number; maxGuests: number;
}

/** Nights between two dates (YYYY-MM-DD), 0 or less when the dates are not in order. */
export function nightsBetween(checkin: string, checkout: string) {
  return Math.round((Date.parse(`${checkout}T00:00:00Z`) - Date.parse(`${checkin}T00:00:00Z`)) / 86400000);
}

/**
 * Smallest number of free units of this category over every night of the stay: the unit count, minus active bookings,
 * minus dates blocked by the owner.
 */
export async function freeUnits(db: Executor, unitId: string, checkin: string, checkout: string) {
  const [r] = (await db.execute(sql`
    SELECT min(u.quantity - coalesce(b.n, 0) - coalesce(k.n, 0))::int AS free
    FROM lodging_units u
    CROSS JOIN generate_series(${checkin}::date, ${checkout}::date - 1, interval '1 day') AS d(day)
    LEFT JOIN LATERAL (SELECT count(*)::int AS n FROM lodging_bookings bk WHERE bk.unit_id = u.id AND bk.status IN ('confirmed', 'checked_in')
      AND bk.checkin_date <= d.day::date AND bk.checkout_date > d.day::date) b ON true
    LEFT JOIN LATERAL (SELECT sum(bl.quantity)::int AS n FROM lodging_blocks bl WHERE bl.unit_id = u.id
      AND bl.start_date <= d.day::date AND bl.end_date > d.day::date) k ON true
    WHERE u.id = ${unitId}`)) as unknown as { free: number | null }[];
  return Math.max(0, Number(r?.free ?? 0));
}

/**
 * Price and availability of a stay. Throws a readable error when the stay is not possible.
 * `forUpdate` locks the unit row: two bookings of the last free room are then checked one after the other.
 */
export async function quoteStay(db: Executor, unitId: string, checkin: string, checkout: string, guests: number, forUpdate = false): Promise<StayQuote> {
  const nights = nightsBetween(checkin, checkout);
  if (!(nights >= 1)) throw new ApiError(422, "place_dates_invalid");
  const today = new Date().toISOString().slice(0, 10);
  if (checkin < today) throw new ApiError(422, "place_dates_past");
  const [u] = (await db.execute(sql`SELECT u.id, u.name, u.max_guests AS "maxGuests", u.min_nights AS "minNights", u.max_nights AS "maxNights",
      u.stay_fee_minor::float8 AS "stayFee", u.active, e.id AS "establishmentId", e.trade_name AS "establishmentName", e.owner_id AS "ownerId",
      e.currency_code AS currency, e.commission_bp AS "commissionBp", e.cancellation_policy AS policy, e.status
    FROM lodging_units u JOIN lodging_establishments e ON e.id = u.establishment_id
    WHERE u.id = ${unitId} ${forUpdate ? sql`FOR UPDATE OF u` : sql``}`)) as unknown as {
      id: string; name: string; maxGuests: number; minNights: number; maxNights: number; stayFee: number; active: boolean;
      establishmentId: string; establishmentName: string; ownerId: string; currency: string; commissionBp: number; policy: Policy; status: string;
    }[];
  if (!u || !u.active || u.status !== "verified") throw new ApiError(404, "place_unit_not_found");
  if (guests > u.maxGuests) throw new ApiError(422, "place_too_many_guests");
  if (nights < u.minNights) throw new ApiError(422, "place_min_nights");
  if (nights > u.maxNights) throw new ApiError(422, "place_max_nights");
  const nightly = (await db.execute(sql`
    SELECT to_char(d.day, 'YYYY-MM-DD') AS date,
      coalesce((SELECT r.price_night_minor FROM lodging_rates r WHERE r.unit_id = ${unitId} AND r.start_date <= d.day::date AND r.end_date > d.day::date
        ORDER BY r.created_at DESC LIMIT 1), (SELECT price_night_minor FROM lodging_units WHERE id = ${unitId}))::float8 AS "priceMinor"
    FROM generate_series(${checkin}::date, ${checkout}::date - 1, interval '1 day') AS d(day) ORDER BY d.day`)) as unknown as { date: string; priceMinor: number }[];
  const nightsMinor = nightly.reduce((s, n) => s + Number(n.priceMinor), 0);
  const available = await freeUnits(db, unitId, checkin, checkout);
  return {
    unitId: u.id, unitName: u.name, establishmentId: u.establishmentId, establishmentName: u.establishmentName, ownerId: u.ownerId,
    nights, nightly: nightly.map((n) => ({ date: n.date, priceMinor: Number(n.priceMinor) })), nightsMinor, stayFeeMinor: Number(u.stayFee),
    totalMinor: nightsMinor + Number(u.stayFee), currency: u.currency, commissionBp: Number(u.commissionBp), policy: u.policy, available,
    maxGuests: u.maxGuests,
  };
}

/* ------------------------------------------------------------------ */
/* Booking                                                             */
/* ------------------------------------------------------------------ */

export async function bookingEvent(db: Executor, bookingId: string, event: string, actorId: string | null, note: string | null = null) {
  await db.execute(sql`INSERT INTO lodging_booking_events (booking_id, event, actor_id, note) VALUES (${bookingId}, ${event}, ${actorId}, ${note})`);
}

export async function financeEntry(db: Executor, b: { id: string | null; establishmentId: string; currency: string }, kind: string, amount: number, actorId: string | null, note: string | null = null) {
  await db.execute(sql`INSERT INTO lodging_finance_entries (booking_id, establishment_id, kind, amount_minor, currency_code, note, actor_id)
    VALUES (${b.id}, ${b.establishmentId}, ${kind}, ${amount}, ${b.currency}, ${note}, ${actorId})`);
}

export interface NewBooking {
  unitId: string; checkin: string; checkout: string; guests: number; guestName: string; guestPhone?: string | null; note?: string | null; requestKey: string;
}

/**
 * Books and pays a stay in one database transaction: availability checked on the locked unit, wallet debited (a balance too
 * low cancels everything), NOHIVO's share credited, the owner's share held. Calling it twice with the same request key
 * returns the first booking and pays nothing more.
 */
export async function createBooking(db: Database, clientId: string, input: NewBooking) {
  return db.transaction(async (tx) => {
    const existing = (await tx.execute(sql`SELECT id, number FROM lodging_bookings WHERE client_id = ${clientId} AND request_key = ${input.requestKey}`)) as unknown as
      { id: string; number: string }[];
    if (existing[0]) return { ...existing[0], replay: true };
    const q = await quoteStay(tx, input.unitId, input.checkin, input.checkout, input.guests, true);
    if (q.ownerId === clientId) throw new ApiError(422, "place_own_establishment");
    if (q.available < 1) throw new ApiError(409, "place_not_available");
    const commission = commissionOf(q.totalMinor, q.commissionBp);
    const owner = q.totalMinor - commission;
    const releaseHours = Number(await getSetting<number>(tx, "place_release_hours", 24));
    const [b] = (await tx.execute(sql`
      INSERT INTO lodging_bookings (establishment_id, unit_id, client_id, request_key, checkin_date, checkout_date, nights, guests, guest_name, guest_phone,
        note, unit_name, nightly, nights_minor, stay_fee_minor, total_minor, currency_code, settlement_currency, commission_bp, commission_minor, owner_minor,
        cancellation_policy, checkin_at, checkout_at, release_at)
      SELECT e.id, ${q.unitId}, ${clientId}, ${input.requestKey}, ${input.checkin}::date, ${input.checkout}::date, ${q.nights}, ${input.guests},
        ${input.guestName}, ${input.guestPhone ?? null}, ${input.note ?? null}, ${q.unitName}, ${JSON.stringify(q.nightly)}::jsonb, ${q.nightsMinor},
        ${q.stayFeeMinor}, ${q.totalMinor}, e.currency_code, e.currency_code, ${q.commissionBp}, ${commission}, ${owner}, e.cancellation_policy,
        ((${input.checkin}::date + e.checkin_from) AT TIME ZONE ci.timezone),
        ((${input.checkout}::date + e.checkout_until) AT TIME ZONE ci.timezone),
        ((${input.checkin}::date + e.checkin_from) AT TIME ZONE ci.timezone) + make_interval(hours => ${releaseHours})
      FROM lodging_establishments e JOIN cities ci ON ci.id = e.city_id WHERE e.id = ${q.establishmentId}
      ON CONFLICT (client_id, request_key) DO NOTHING
      RETURNING id, number`)) as unknown as { id: string; number: string }[];
    if (!b) throw new ApiError(409, "place_booking_retry");
    const ref = bookingRef(b.number);
    // The client's wallet is debited now. Too low a balance throws and nothing at all is recorded.
    await move(tx, await walletId(tx, clientId, q.currency), -q.totalMinor, "place_payment", { actorId: clientId, note: `NOHIVO PLACE ${ref}` });
    if (commission > 0) {
      await move(tx, await platformWalletId(tx, q.currency), commission, "place_commission", { actorId: null, counterpartyId: clientId, note: `NOHIVO PLACE ${ref}` });
    }
    await tx.execute(sql`UPDATE lodging_bookings SET payment_ref = ${`wallet:${ref}`} WHERE id = ${b.id}`);
    const core = { id: b.id, establishmentId: q.establishmentId, currency: q.currency };
    await financeEntry(tx, core, "payment_received", q.totalMinor, clientId, "Portefeuille NOHIVO");
    await financeEntry(tx, core, "commission", commission, null, `${q.commissionBp / 100} %`);
    await financeEntry(tx, core, "commission_paid", commission, null, "Compte NOHIVO");
    await financeEntry(tx, core, "owner_due", owner, null, "En attente de validation");
    await bookingEvent(tx, b.id, "paid", clientId, ref);
    await tx.execute(sql`INSERT INTO user_roles (user_id, role) VALUES (${clientId}, 'client') ON CONFLICT DO NOTHING`);
    return { ...b, replay: false, quote: q };
  });
}

export interface BookingCore {
  id: string; number: string; establishmentId: string; establishmentName: string; ownerId: string; clientId: string; unitName: string;
  status: string; payoutState: string; totalMinor: number; refundedMinor: number; commissionBp: number; commissionMinor: number; ownerMinor: number;
  currency: string; policy: Policy; checkinAt: string; checkoutAt: string; hoursBefore: number; firstNightMinor: number;
  checkinDate: string; checkoutDate: string;
}

export async function loadBooking(db: Executor, id: string, lock = false): Promise<BookingCore> {
  const [b] = (await db.execute(sql`SELECT b.id, b.number, b.establishment_id AS "establishmentId", e.trade_name AS "establishmentName", e.owner_id AS "ownerId",
      b.client_id AS "clientId", b.unit_name AS "unitName", b.status, b.payout_state AS "payoutState", b.total_minor::float8 AS "totalMinor",
      b.refunded_minor::float8 AS "refundedMinor", b.commission_bp AS "commissionBp", b.commission_minor::float8 AS "commissionMinor",
      b.owner_minor::float8 AS "ownerMinor", b.currency_code AS currency, b.cancellation_policy AS policy, b.checkin_at AS "checkinAt", b.checkout_at AS "checkoutAt",
      extract(epoch FROM (b.checkin_at - now()))::float8 / 3600 AS "hoursBefore", (b.nightly -> 0 ->> 'priceMinor')::float8 AS "firstNightMinor",
      to_char(b.checkin_date, 'YYYY-MM-DD') AS "checkinDate", to_char(b.checkout_date, 'YYYY-MM-DD') AS "checkoutDate"
    FROM lodging_bookings b JOIN lodging_establishments e ON e.id = b.establishment_id
    WHERE b.id = ${id} ${lock ? sql`FOR UPDATE OF b` : sql``}`)) as unknown as BookingCore[];
  if (!b) throw new ApiError(404, "place_booking_not_found");
  return { ...b, totalMinor: Number(b.totalMinor), refundedMinor: Number(b.refundedMinor), commissionMinor: Number(b.commissionMinor),
    ownerMinor: Number(b.ownerMinor), commissionBp: Number(b.commissionBp), hoursBefore: Number(b.hoursBefore), firstNightMinor: Number(b.firstNightMinor) };
}

/**
 * Raises the refunded amount of a booking to `refundedTotal` and recalculates both shares on what is kept:
 * the client's wallet gets the difference, NOHIVO gives back the commission on it, and the owner's share shrinks
 * (taken back from the owner's PLACE earnings when already paid; refused when they no longer cover it).
 */
export async function applyRefund(tx: Executor, b: BookingCore, refundedTotal: number, actorId: string | null, note: string) {
  const delta = refundedTotal - b.refundedMinor;
  if (delta <= 0) return 0;
  if (refundedTotal > b.totalMinor) throw new ApiError(422, "place_refund_too_high");
  const kept = b.totalMinor - refundedTotal;
  const newCommission = commissionOf(kept, b.commissionBp);
  const newOwner = kept - newCommission;
  const commissionBack = b.commissionMinor - newCommission;
  const ownerBack = b.ownerMinor - newOwner;
  const ref = bookingRef(b.number);
  if (commissionBack > 0) {
    await move(tx, await platformWalletId(tx, b.currency), -commissionBack, "place_reversal", { actorId, counterpartyId: b.clientId, note: `NOHIVO PLACE ${ref}` });
  }
  if (ownerBack > 0 && b.payoutState === "released") {
    try {
      await move(tx, await walletId(tx, b.ownerId, b.currency), -ownerBack, "place_reversal", { actorId, bucket: "place", note: `NOHIVO PLACE ${ref}` });
    } catch (e) {
      if (e instanceof ApiError && e.code === "insufficient_funds") throw new ApiError(409, "place_clawback_insufficient");
      throw e;
    }
  }
  await move(tx, await walletId(tx, b.clientId, b.currency), delta, "place_refund", { actorId, note: `NOHIVO PLACE ${ref}` });
  const payout = b.payoutState === "released" ? "released" : kept === 0 ? "refunded" : "held";
  await tx.execute(sql`UPDATE lodging_bookings SET refunded_minor = ${refundedTotal}, commission_minor = ${newCommission}, owner_minor = ${newOwner},
      payout_state = ${payout}, updated_at = now() WHERE id = ${b.id}`);
  const core = { id: b.id, establishmentId: b.establishmentId, currency: b.currency };
  await financeEntry(tx, core, "refund", -delta, actorId, note);
  if (commissionBack) await financeEntry(tx, core, "commission_adjusted", -commissionBack, actorId, `${b.commissionBp / 100} % du montant gardé`);
  if (ownerBack) await financeEntry(tx, core, b.payoutState === "released" ? "clawback" : "owner_adjusted", -ownerBack, actorId, null);
  Object.assign(b, { refundedMinor: refundedTotal, commissionMinor: newCommission, ownerMinor: newOwner, payoutState: payout });
  return delta;
}

/** Amount given back if the client cancels now, under the booking's policy. */
export function clientRefundNow(b: BookingCore) {
  const firstNightBp = b.totalMinor ? Math.round((b.firstNightMinor * 10000) / b.totalMinor) : 0;
  const bp = refundBp(b.policy, b.hoursBefore, firstNightBp);
  return Math.floor(((b.totalMinor - b.refundedMinor) * bp) / 10000);
}

/**
 * Cancels a booking. The client gets what the policy gives back; when the owner or NOHIVO cancels, everything is given back
 * unless NOHIVO sets another amount. The night(s) become free again at once; what is kept goes to the owner straight away.
 */
export async function cancelBooking(db: Database, id: string, by: "client" | "owner" | "admin", actorId: string, reason: string, refundOverride?: number) {
  return db.transaction(async (tx) => {
    const b = await loadBooking(tx, id, true);
    if (by === "client" && b.status !== "confirmed") throw new ApiError(409, "place_cancel_not_allowed");
    if (by === "client" && b.hoursBefore <= 0) throw new ApiError(409, "place_cancel_too_late");
    if (by === "owner" && !["confirmed"].includes(b.status)) throw new ApiError(409, "place_cancel_not_allowed");
    if (by === "admin" && ["cancelled"].includes(b.status)) throw new ApiError(409, "place_cancel_not_allowed");
    const refund = by === "client" ? clientRefundNow(b) : Math.min(refundOverride ?? b.totalMinor - b.refundedMinor, b.totalMinor - b.refundedMinor);
    if (refund > 0) await applyRefund(tx, b, b.refundedMinor + refund, actorId, `Annulation (${by})`);
    await tx.execute(sql`UPDATE lodging_bookings SET status = 'cancelled', cancelled_at = now(), cancelled_by = ${by}, cancel_reason = ${reason},
        release_at = least(release_at, now()), payout_state = CASE WHEN payout_state = 'held' AND owner_minor = 0 THEN 'refunded' ELSE payout_state END,
        updated_at = now() WHERE id = ${id}`);
    await bookingEvent(tx, id, "cancelled", actorId, `${by} · ${reason}`);
    return { booking: b, refund };
  });
}

/** Credits the owner's share to the owner's PLACE earnings. Returns null when the booking is not due. */
export async function releaseBooking(db: Database, id: string, actorId: string | null, force = false) {
  return db.transaction(async (tx) => {
    const b = await loadBooking(tx, id, true);
    if (b.payoutState !== "held") return null;
    if (!force) {
      const [due] = (await tx.execute(sql`SELECT release_at <= now() AS due FROM lodging_bookings WHERE id = ${id}`)) as unknown as { due: boolean }[];
      if (!due?.due) return null;
      const blocking = await tx.execute(sql`SELECT 1 FROM lodging_reports WHERE booking_id = ${id} AND status IN ('open', 'in_progress')
        AND priority IN ('urgent', 'critical')`);
      if (blocking.length) return null;
    }
    if (b.ownerMinor > 0) {
      await move(tx, await walletId(tx, b.ownerId, b.currency), b.ownerMinor, "place_earning", { actorId, counterpartyId: b.clientId, bucket: "place",
        note: `NOHIVO PLACE ${bookingRef(b.number)}` });
    }
    await tx.execute(sql`UPDATE lodging_bookings SET payout_state = ${b.ownerMinor > 0 ? "released" : "refunded"}, released_at = now(), updated_at = now() WHERE id = ${id}`);
    await financeEntry(tx, { id: b.id, establishmentId: b.establishmentId, currency: b.currency }, "owner_paid", b.ownerMinor, actorId, "Disponible au retrait");
    await bookingEvent(tx, id, "owner_paid", actorId, null);
    return b;
  });
}

/** Display state of a stay, from its dates and what the owner marked. */
export type StayState = "confirmed" | "arrival_expected" | "in_stay" | "departing" | "finished" | "cancelled" | "no_show";

export function stayState(status: string, checkinAt: string | Date, checkoutAt: string | Date, now = Date.now()): { state: StayState; progress: number } {
  const start = new Date(checkinAt).getTime();
  const end = new Date(checkoutAt).getTime();
  const progress = Math.max(0, Math.min(1, (now - start) / Math.max(1, end - start)));
  if (status === "cancelled") return { state: "cancelled", progress: 0 };
  if (status === "no_show") return { state: "no_show", progress: 0 };
  if (status === "completed" || now >= end) return { state: "finished", progress: 1 };
  if (status === "confirmed") {
    if (now < start - 24 * 3600_000) return { state: "confirmed", progress: 0 };
    if (now < start + 12 * 3600_000) return { state: "arrival_expected", progress };
  }
  return { state: now >= end - 24 * 3600_000 ? "departing" : "in_stay", progress };
}

/**
 * Every 10 minutes: stays whose departure time is over are completed, and owners' shares whose waiting time is over are credited.
 * Follow-up messages of the stays are sent from routes/placeSupport.ts.
 */
export async function runPlaceJobs(db: Database) {
  await db.execute(sql`UPDATE lodging_bookings SET status = 'completed', checked_out_at = coalesce(checked_out_at, checkout_at), updated_at = now()
    WHERE status IN ('confirmed', 'checked_in') AND checkout_at <= now()`);
  const due = (await db.execute(sql`SELECT id FROM lodging_bookings WHERE payout_state = 'held' AND release_at <= now() ORDER BY release_at LIMIT 50`)) as unknown as { id: string }[];
  let n = 0;
  for (const d of due) {
    try {
      const b = await releaseBooking(db, d.id, null);
      if (b && b.ownerMinor > 0) {
        n++;
        await notify(db, b.ownerId, "place.owner.paid", { fr: "NOHIVO PLACE : revenu disponible", en: "NOHIVO PLACE: earnings available" },
          { fr: `${bookingRef(b.number)} · ${b.unitName}`, en: `${bookingRef(b.number)} · ${b.unitName}` }, "/place/finances");
      }
    } catch (e) {
      console.error("place release failed", d.id, (e as Error).message);
    }
  }
  return n;
}
