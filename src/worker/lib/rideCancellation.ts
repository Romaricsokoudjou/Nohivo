import { sql } from "drizzle-orm";
import { getSetting } from "./money";
import { move, walletId, type Executor } from "./wallet";
import { cancelRewardsFor } from "./referrals";

/**
 * NOHIVO RIDE, annulations et retards (Romaric, 2026-12-20, « Utilise le document simplement pour améliorer »).
 * - Client cancels while the driver or rider comes: a price per km really driven since acceptance, paid to the driver,
 *   capped; free during the first minutes after acceptance, and free when the driver is excessively late.
 * - Driver or rider hands the ride back: nothing for the client; growing sanctions over a window of days.
 * - Excessive delay: the client may cancel for free and NOHIVO looks for another partner.
 * Every value is set per country and per service (GO = courses, FLASH = livraisons) in ADMIN.
 */
export interface CancelRules {
  /** Price of a km driven towards the client, in minor units of the country's currency. */
  perKmMinor: number;
  /** Highest cancellation fee, in minor units. */
  capMinor: number;
  /** Free cancellation during this many seconds after acceptance. */
  freeSeconds: number;
  /** Late when the approach takes longer than estimated × factor + extra minutes. */
  delayFactor: number;
  delayExtraMin: number;
  /** Late when the partner has not moved for this many minutes (and is not at the pickup point). */
  idleMin: number;
}
export interface SanctionRules {
  /** Hand-backs counted over this many days. */
  windowDays: number;
  /** 2nd hand-back in the window: suspended this many days (1st: until midnight; 3rd: out of service). */
  secondDays: number;
  /** A free cancellation for excessive delay counts as a hand-back. */
  countLate: boolean;
}
export interface CountryCancelSettings { go?: Partial<CancelRules>; flash?: Partial<CancelRules>; sanctions?: Partial<SanctionRules> }
export interface RideCancellationSettings { countries?: Record<string, CountryCancelSettings> }

/** Amounts proposed for FCFA (XAF and XOF have the same value). Other currencies: no fee until the administrator sets one. */
export const DEFAULT_CANCEL_RULES: CancelRules = { perKmMinor: 150, capMinor: 2000, freeSeconds: 120, delayFactor: 1.5, delayExtraMin: 5, idleMin: 5 };
export const DEFAULT_SANCTIONS: SanctionRules = { windowDays: 30, secondDays: 3, countLate: true };
const FCFA = new Set(["XAF", "XOF"]);

export const LATE_REASON = "Annulation pour retard excessif du chauffeur";
const AT_PICKUP_M = 150;
export const MOVED_M = 50;
/** Above this speed between two positions the km are not counted (GPS jump). */
export const APPROACH_MAX_KMH = 120;
/** Speed used to estimate the approach when the partner accepts. */
const APPROACH_KMH = 20;

export function metres(a: { lat: number; lng: number }, b: { lat: number; lng: number }) {
  const R = 6371000;
  const dLat = ((b.lat - a.lat) * Math.PI) / 180;
  const dLng = ((b.lng - a.lng) * Math.PI) / 180;
  const s = Math.sin(dLat / 2) ** 2 + Math.cos((a.lat * Math.PI) / 180) * Math.cos((b.lat * Math.PI) / 180) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(s));
}

export async function cancellationSettings(db: Executor) {
  return getSetting<RideCancellationSettings>(db, "ride_cancellation", {});
}

export function rulesFrom(s: RideCancellationSettings, country: string | null, service: string, currency: string): CancelRules {
  const set = (country && s.countries?.[country]?.[service === "flash" ? "flash" : "go"]) || {};
  const base = FCFA.has(currency) ? DEFAULT_CANCEL_RULES : { ...DEFAULT_CANCEL_RULES, perKmMinor: 0, capMinor: 0 };
  return { ...base, ...set };
}
export function sanctionsFrom(s: RideCancellationSettings, country: string | null): SanctionRules {
  return { ...DEFAULT_SANCTIONS, ...((country && s.countries?.[country]?.sanctions) || {}) };
}

export async function rideRules(db: Executor, ride: { cityId: string; service: string; currencyCode: string }) {
  const [ci] = (await db.execute(sql`SELECT country_code AS country FROM cities WHERE id = ${ride.cityId}`)) as unknown as { country: string }[];
  const s = await cancellationSettings(db);
  const country = ci?.country ?? null;
  return { country, rules: rulesFrom(s, country, ride.service, ride.currencyCode), sanctions: sanctionsFrom(s, country) };
}

export interface ApproachState {
  acceptedAt: string | Date | null;
  approachM: number;
  approachEtaS: number | null;
  stillLat: number | null; stillLng: number | null; stillAt: string | Date | null;
  lastLat: number | null; lastLng: number | null;
  pickupLat: number; pickupLng: number;
}

/** Whether the partner is excessively late on the way to the client, and from when. */
export function lateness(r: ApproachState, rules: CancelRules, now = Date.now()) {
  if (!r.acceptedAt) return { late: false, lateAt: null as number | null };
  const accepted = new Date(r.acceptedAt).getTime();
  const pickup = { lat: Number(r.pickupLat), lng: Number(r.pickupLng) };
  if (r.lastLat != null && r.lastLng != null && metres({ lat: Number(r.lastLat), lng: Number(r.lastLng) }, pickup) <= AT_PICKUP_M) {
    return { late: false, lateAt: null };
  }
  const eta = Number(r.approachEtaS ?? 600);
  const slowAt = accepted + (eta * rules.delayFactor + rules.delayExtraMin * 60) * 1000;
  const stillSince = r.stillAt ? new Date(r.stillAt).getTime() : accepted;
  const idleAt = stillSince + rules.idleMin * 60_000;
  const lateAt = Math.min(slowAt, idleAt);
  return { late: now >= lateAt, lateAt };
}

/** Fee the client pays to cancel now, while the partner comes; 0 when free. */
export function cancelFee(r: ApproachState, rules: CancelRules, paidMinor: number, now = Date.now()) {
  if (!r.acceptedAt) return { feeMinor: 0, freeUntil: null as number | null };
  const freeUntil = new Date(r.acceptedAt).getTime() + rules.freeSeconds * 1000;
  if (now < freeUntil || lateness(r, rules, now).late) return { feeMinor: 0, freeUntil };
  const fee = Math.min(rules.capMinor, Math.round((Number(r.approachM) / 1000) * rules.perKmMinor), Math.max(0, paidMinor));
  return { feeMinor: Math.max(0, fee), freeUntil };
}

/** Estimated seconds to reach the client from the partner's position (10 min when the position is unknown). */
export function approachEta(from: { lat: number; lng: number } | null, pickup: { lat: number; lng: number }) {
  if (!from) return 600;
  return Math.max(180, Math.round(metres(from, pickup) / ((APPROACH_KMH * 1000) / 3600)));
}

/**
 * Wallet payment of a cancelled ride: the fee goes to the partner, the rest back to the client (from the main balance
 * first, then the bonus). Only while NOHIVO still holds the payment; returns the fee really paid.
 */
export async function refundWithFee(tx: Executor, rideId: string, feeMinor: number, courierUserId: string | null, actorId: string, note: string) {
  const rows = await tx.execute(sql`UPDATE rides SET payment_state = 'refunded', updated_at = now()
    WHERE id = ${rideId} AND payment_method = 'wallet' AND payment_state = 'held'
    RETURNING client_id AS "clientId", paid_minor::float8 AS "paidMinor", bonus_used_minor::float8 AS "bonusUsedMinor", currency_code AS currency`);
  const r = rows[0] as { clientId: string; paidMinor: number; bonusUsedMinor: number; currency: string } | undefined;
  if (!r) return 0;
  const paid = Number(r.paidMinor);
  const bonus = Number(r.bonusUsedMinor);
  const main = paid - bonus;
  const fee = courierUserId ? Math.min(Math.max(0, feeMinor), paid) : 0;
  const feeFromMain = Math.min(fee, main);
  const feeFromBonus = fee - feeFromMain;
  const wallet = await walletId(tx, r.clientId, r.currency);
  if (bonus - feeFromBonus > 0) await move(tx, wallet, bonus - feeFromBonus, "ride_refund", { bucket: "bonus", rideId, actorId, note: "Commande annulée" });
  if (main - feeFromMain > 0) await move(tx, wallet, main - feeFromMain, "ride_refund", { bucket: "main", rideId, actorId, note: "Commande annulée" });
  if (fee > 0 && courierUserId) {
    const pro = await walletId(tx, courierUserId, r.currency);
    await move(tx, pro, fee, "ride_earning", { bucket: "main", rideId, actorId, note });
  }
  await cancelRewardsFor(tx, "ride", rideId, "Commande annulée", actorId);
  return fee;
}

/**
 * Records a hand-back (or a free cancellation for excessive delay) and applies the sanction of its rank in the window:
 * 1st until midnight (city time), 2nd some days, 3rd and more out of service until an administrator reactivates.
 */
export async function sanctionCourier(tx: Executor, a: {
  rideId: string; kind: "courier" | "late"; courierId: string; clientId: string; service: string; country: string | null;
  approachM: number; currency: string; sanctions: SanctionRules; reason: string;
}) {
  const [row] = (await tx.execute(sql`INSERT INTO ride_cancellations (ride_id, kind, service, country_code, client_id, courier_id, approach_m, currency_code, reason)
    VALUES (${a.rideId}, ${a.kind}, ${a.service}, ${a.country}, ${a.clientId}, ${a.courierId}, ${Math.round(a.approachM)}, ${a.currency}, ${a.reason})
    RETURNING id`)) as unknown as { id: string }[];
  if (a.kind === "late" && !a.sanctions.countLate) return { sanction: null as string | null, until: null as string | null, rank: 0, userId: null as string | null };
  const kinds = a.sanctions.countLate ? sql`('courier', 'late')` : sql`('courier')`;
  const [n] = (await tx.execute(sql`SELECT count(*)::int AS n FROM ride_cancellations WHERE courier_id = ${a.courierId}
    AND kind IN ${kinds} AND created_at > now() - make_interval(days => ${a.sanctions.windowDays}::int)`)) as unknown as { n: number }[];
  const rank = Number(n?.n ?? 1);
  let upd: { userId: string; until: string | null }[];
  let sanction: string;
  if (rank <= 1) {
    sanction = "midnight";
    upd = (await tx.execute(sql`UPDATE couriers co SET ride_status = 'suspended', available = false,
        suspended_until = (date_trunc('day', now() AT TIME ZONE ci.timezone) + interval '1 day') AT TIME ZONE ci.timezone,
        status_reason = ${a.kind === "late" ? "Retard excessif : suspendu jusqu'à minuit." : "Course acceptée puis rendue : suspendu jusqu'à minuit."},
        status_changed_at = now(), updated_at = now()
      FROM cities ci WHERE ci.id = co.city_id AND co.id = ${a.courierId} AND co.ride_status = 'active'
      RETURNING co.user_id AS "userId", co.suspended_until AS until`)) as unknown as { userId: string; until: string | null }[];
  } else if (rank === 2) {
    sanction = "days";
    upd = (await tx.execute(sql`UPDATE couriers SET ride_status = 'suspended', available = false,
        suspended_until = now() + make_interval(days => ${a.sanctions.secondDays}::int),
        status_reason = ${`2e annulation en ${a.sanctions.windowDays} jours : suspendu ${a.sanctions.secondDays} jours.`},
        status_changed_at = now(), updated_at = now()
      WHERE id = ${a.courierId} AND ride_status <> 'disabled'
      RETURNING user_id AS "userId", suspended_until AS until`)) as unknown as { userId: string; until: string | null }[];
  } else {
    sanction = "disabled";
    upd = (await tx.execute(sql`UPDATE couriers SET ride_status = 'disabled', available = false, suspended_until = NULL,
        status_reason = ${`${rank}e annulation en ${a.sanctions.windowDays} jours : hors service.`},
        status_changed_at = now(), updated_at = now()
      WHERE id = ${a.courierId}
      RETURNING user_id AS "userId", NULL::timestamptz AS until`)) as unknown as { userId: string; until: string | null }[];
  }
  const u = upd[0];
  await tx.execute(sql`UPDATE ride_cancellations SET sanction = ${u ? sanction : null}, sanction_until = ${u?.until ?? null} WHERE id = ${row.id}`);
  return { sanction: u ? sanction : null, until: u?.until ?? null, rank, userId: u?.userId ?? null };
}

/** What handing back the ride now would cost the partner (shown before they confirm). */
export async function nextSanction(db: Executor, courierId: string, sanctions: SanctionRules) {
  const kinds = sanctions.countLate ? sql`('courier', 'late')` : sql`('courier')`;
  const [n] = (await db.execute(sql`SELECT count(*)::int AS n FROM ride_cancellations WHERE courier_id = ${courierId}
    AND kind IN ${kinds} AND created_at > now() - make_interval(days => ${sanctions.windowDays}::int)`)) as unknown as { n: number }[];
  const rank = Number(n?.n ?? 0) + 1;
  return { rank, sanction: rank <= 1 ? "midnight" : rank === 2 ? "days" : "disabled", days: sanctions.secondDays, windowDays: sanctions.windowDays };
}
