import { Hono, type Context } from "hono";
import { sql } from "drizzle-orm";
import { z } from "zod";
import type { AppEnv, Env } from "../env";
import type { Database } from "../db/client";
import { ApiError, parseBody, parseQuery } from "../lib/http";
import { adminWholeCountries, adminZoneCountries, assertAdminCountry, inAdminZone, requirePermission, requireUser } from "../lib/session";
import { notify } from "../lib/notify";
import { getObject, putObject } from "../lib/storage";
import { randomToken } from "../lib/crypto";
import { audit } from "../lib/audit";
import { requireLaunchedCity } from "../lib/launch";
import { addSubscription, canWork, coveredSql, planPrice, PLANS, subscriptionState, startTrial } from "../lib/subscriptions";
import { imeiSchema, serialSchema } from "../lib/device";
import { cancelRewardsFor, ensureReferralCode, linkReferral, unverifiedWorkerSql } from "../lib/referrals";
import { settleRide } from "../lib/settlement";
import { sendPushToUser } from "../lib/webpush";
import { move, platformWalletId, TOTAL_SQL, walletId, type Executor } from "../lib/wallet";
import { getSetting, setSetting } from "../lib/money";
import { proposeFromRide } from "./places";
import { onDeliveryRide } from "../lib/food";
import { adminsWith } from "../lib/place";
import {
  APPROACH_MAX_KMH, approachEta, MOVED_M, cancelFee, cancellationSettings, LATE_REASON, lateness, metres,
  nextSanction, refundWithFee, rideRules, rulesFrom, sanctionCourier, sanctionsFrom, type ApproachState, type RideCancellationSettings,
} from "../lib/rideCancellation";
import {
  canCarryPassengers, MAX_PASSENGERS, MAX_VEHICLES, missingVehicleDocs, useVehicle, VEHICLE_CATEGORIES, VEHICLE_DOC_KINDS, VEHICLE_REQUIRED_DOCS, vehicleColumns,
  type VehicleRow,
} from "../lib/rideVehicles";
import { expiredDocumentKinds, RIDE_DOC_KINDS, RIDE_EXPIRING_DOCS, RIDE_REQUIRED_DOCS, rideAccountStatus, rideAccountStatusSql } from "../lib/rideAccount";

/**
 * NOHIVO FLASH (parcel delivery) and NOHIVO GO (passenger transport).
 *
 * Flow: the client orders a ride with a pickup and a drop-off point. The price is computed
 * by the server from the country's tariff grid. Verified riders and drivers who are online
 * in that city see the order and the first to accept gets it. The ride then moves
 * accepted -> in_progress -> completed. For deliveries the rider must enter the code that
 * the recipient holds, which proves the parcel was handed over, and the client can rate the ride.
 * Riders and drivers pay NOHIVO a 30-day subscription (see lib/subscriptions.ts) rather than a share
 * of each ride; a share can still be set on a tariff, and is then recorded as due.
 */
export const mobilityRoutes = new Hono<AppEnv>();
export const mobilityAdminRoutes = new Hono<AppEnv>();

type Ctx = Context<AppEnv>;

const SERVICES = ["flash", "go"] as const;
const VEHICLES = VEHICLE_CATEGORIES;
const DOC_KINDS = RIDE_DOC_KINDS;
/** Documents that must be approved before a rider or driver can be verified. */
const REQUIRED_DOCS = RIDE_REQUIRED_DOCS;
/** NOHIVO RIDE, the drivers' and riders' application: every notification for them opens there. */
const RIDE_HOME = "/ride";
/** Pickup and drop-off must be within this distance of the city centre. */
const MAX_CITY_RADIUS_M = 80_000;
/** Straight-line distance is multiplied by this factor to approximate the road distance. */
const ROAD_FACTOR = 1.3;

const point = z.object({ lat: z.number().min(-90).max(90), lng: z.number().min(-180).max(180) });

/** Great-circle distance in metres. */
export function haversineM(a: { lat: number; lng: number }, b: { lat: number; lng: number }) {
  const R = 6_371_000;
  const rad = (d: number) => (d * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

interface Tariff {
  id: string;
  baseMinor: number;
  perKmMinor: number;
  minMinor: number;
  perHourMinor: number | null;
  pausePerMinuteMinor: number | null;
  minDistanceM: number;
  feeBp: number;
  currencyCode: string;
}

/** Cash-friendly amounts: FCFA rounded up to the next 50, other currencies to the unit; then the platform fee. */
function finishPrice(t: Tariff, raw: number) {
  const step = ["XAF", "XOF"].includes(t.currencyCode) ? 50 : 1;
  const price = Math.ceil(raw / step) * step;
  const fee = Math.floor((price * Number(t.feeBp)) / 10000);
  return { priceMinor: price, feeMinor: fee };
}

/** Price and platform fee for a distance, from a tariff. */
export function priceFor(t: Tariff, distanceM: number) {
  const raw = Number(t.baseMinor) + Math.round((Number(t.perKmMinor) * distanceM) / 1000);
  return finishPrice(t, Math.max(raw, Number(t.minMinor)));
}

/** Price of a GO ride "à la durée": the hours booked times the hourly price. */
export function priceForHours(t: Tariff, hours: number) {
  return finishPrice(t, Number(t.perHourMinor) * hours);
}

/** Hours that can be booked for a ride "à la durée". */
export const MAX_HOURS = 12;

/** Largest minimum distance an admin can set: 50 km. */
const MAX_MIN_DISTANCE_M = 50_000;

async function findTariff(db: Database, cityId: string, service: string, vehicle: string) {
  const rows = await db.execute(sql`
    SELECT t.id, t.base_minor::float8 AS "baseMinor", t.per_km_minor::float8 AS "perKmMinor", t.min_minor::float8 AS "minMinor",
           t.per_hour_minor::float8 AS "perHourMinor", t.pause_per_minute_minor::float8 AS "pausePerMinuteMinor",
           t.min_distance_m AS "minDistanceM", t.fee_bp AS "feeBp", t.currency_code AS "currencyCode"
    FROM cities ci
    JOIN mobility_tariffs t ON t.country_code = ci.country_code AND (t.city_id = ci.id OR t.city_id IS NULL)
    WHERE ci.id = ${cityId} AND ci.active AND t.active AND t.service = ${service}::mobility_service AND t.vehicle_type = ${vehicle}::vehicle_type
    ORDER BY (t.city_id IS NOT NULL) DESC, t.created_at DESC
    LIMIT 1`);
  return rows[0] as unknown as Tariff | undefined;
}

const tripSchema = z.object({
  service: z.enum(SERVICES),
  cityId: z.string().uuid(),
  vehicleType: z.enum(VEHICLES),
  pickup: point,
  /** Required "à la distance"; optional "à la durée". */
  dropoff: point.optional(),
  /** GO only: "duration" books a driver for a number of hours. */
  billing: z.enum(["distance", "duration"]).default("distance"),
  hours: z.number().int().min(1).max(MAX_HOURS).optional(),
});

/** Checks the trip, then returns its distance, tariff and price. */
async function quoteTrip(db: Database, input: z.infer<typeof tripSchema>) {
  const byHours = input.billing === "duration";
  if (byHours && input.service !== "go") throw new ApiError(422, "duration_not_available");
  if (byHours && !input.hours) throw new ApiError(422, "hours_required");
  if (!byHours && !input.dropoff) throw new ApiError(422, "dropoff_required");
  await requireLaunchedCity(db, input.cityId);
  const tariff = await findTariff(db, input.cityId, input.service, input.vehicleType);
  if (!tariff) throw new ApiError(422, "service_not_available");
  if (byHours && !(Number(tariff.perHourMinor) > 0)) throw new ApiError(422, "duration_not_available");
  const [centre] = (await db.execute(sql`
    SELECT ST_Y(location::geometry)::float8 AS lat, ST_X(location::geometry)::float8 AS lng FROM cities WHERE id = ${input.cityId}`)) as unknown as {
    lat: number;
    lng: number;
  }[];
  if (haversineM(centre, input.pickup) > MAX_CITY_RADIUS_M || (input.dropoff && haversineM(centre, input.dropoff) > MAX_CITY_RADIUS_M)) {
    throw new ApiError(422, "outside_service_area");
  }
  const straight = input.dropoff ? haversineM(input.pickup, input.dropoff) : 0;
  if (!byHours && straight < 100) throw new ApiError(422, "trip_too_short");
  const distanceM = Math.round(straight * ROAD_FACTOR);
  if (!byHours && distanceM < Number(tariff.minDistanceM)) throw new ApiError(422, "trip_below_min_distance");
  return { tariff, distanceM, ...(byHours ? priceForHours(tariff, input.hours!) : priceFor(tariff, distanceM)) };
}

/* ------------------------------------------------------------------ */
/* Public                                                              */
/* ------------------------------------------------------------------ */

/** Services and vehicles offered in a country, with their prices. */
mobilityRoutes.get("/tariffs", async (c) => {
  const { country } = parseQuery(c, z.object({ country: z.string().length(2).toUpperCase() }));
  const rows = await c.var.db.execute(sql`
    SELECT id, city_id AS "cityId", service, vehicle_type AS "vehicleType", base_minor::float8 AS "baseMinor",
           per_km_minor::float8 AS "perKmMinor", min_minor::float8 AS "minMinor", per_hour_minor::float8 AS "perHourMinor",
           min_distance_m AS "minDistanceM", currency_code AS "currencyCode"
    FROM mobility_tariffs WHERE country_code = ${country} AND active
    ORDER BY service, base_minor`);
  return c.json({ tariffs: rows });
});

mobilityRoutes.post("/estimate", async (c) => {
  const input = await parseBody(c, tripSchema);
  const q = await quoteTrip(c.var.db, input);
  return c.json({ distanceM: q.distanceM, priceMinor: q.priceMinor, currencyCode: q.tariff.currencyCode });
});

/* ------------------------------------------------------------------ */
/* Client: orders                                                      */
/* ------------------------------------------------------------------ */

const phone = z.string().trim().regex(/^\+?[0-9 ]{6,20}$/);

const createRideSchema = tripSchema.extend({
  pickupAddress: z.string().trim().min(3).max(255),
  /** Required with a drop-off point. */
  dropoffAddress: z.string().trim().min(3).max(255).optional(),
  scheduledAt: z.string().datetime({ offset: true }).optional(),
  passengers: z.number().int().min(1).max(60).optional(),
  packageDescription: z.string().trim().min(2).max(255).optional(),
  recipientName: z.string().trim().min(2).max(120).optional(),
  recipientPhone: phone.optional(),
  note: z.string().trim().max(500).optional(),
  /**
   * NOHIVO RIDE (Romaric, 2026-12-20, 23:50 UTC): the ride is paid on arrival. "momo" (default): Mobile Money when the
   * partner finishes; "wallet": only with enough money on the wallet; "cash": to the partner. Mobile Money goes through
   * the wallet for an instant, so both are stored as "wallet".
   */
  paymentMethod: z.enum(["momo", "wallet", "cash"]).default("momo"),
  /** Place chosen in the search ("nohivo:<uuid>" or the provider's id); absent for a point chosen on the map. */
  pickupPlace: z.string().max(200).optional(),
  dropoffPlace: z.string().max(200).optional(),
});

/**
 * Takes the price of a ride from the client's wallet: earlier bonuses first, then the main balance.
 * NOHIVO keeps the amount until the ride is completed, then pays the partner (lib/referrals.ts onRideCompleted).
 */
async function payRideFromWallet(tx: Executor, ride: { id: string; service: string; clientId: string; priceMinor: number; currency: string }) {
  const fromBonus = await chargeClientWallet(tx, ride, ride.priceMinor);
  await tx.execute(sql`UPDATE rides SET payment_state = 'held', paid_minor = ${ride.priceMinor}, bonus_used_minor = ${fromBonus} WHERE id = ${ride.id}`);
}

/** Takes an amount from the client's wallet for a ride, bonuses first; returns the part taken from bonuses. */
async function chargeClientWallet(tx: Executor, ride: { id: string; service: string; clientId: string; currency: string }, amountMinor: number, note?: string) {
  const wallet = await walletId(tx, ride.clientId, ride.currency);
  const [w] = (await tx.execute(sql`SELECT bonus_minor::float8 AS bonus FROM wallets WHERE id = ${wallet} FOR UPDATE`)) as unknown as { bonus: number }[];
  const fromBonus = Math.min(Number(w?.bonus ?? 0), amountMinor);
  const fromMain = amountMinor - fromBonus;
  const kind = ride.service === "flash" ? "delivery_payment" : "ride_payment";
  if (fromBonus > 0) await move(tx, wallet, -fromBonus, kind, { bucket: "bonus", rideId: ride.id, actorId: ride.clientId, note });
  if (fromMain > 0) await move(tx, wallet, -fromMain, kind, { bucket: "main", rideId: ride.id, actorId: ride.clientId, note });
  return fromBonus;
}

/**
 * What a client still owes on NOHIVO GO and DELIVERY: completed rides not paid yet (Mobile Money or wallet) and
 * cancellation fees due. A new order waits until they are paid.
 */
export async function paymentsDue(db: Executor, clientId: string) {
  return (await db.execute(sql`SELECT id, service, CASE WHEN payment_state = 'fee_due' THEN 'fee' ELSE 'ride' END AS kind,
      (CASE WHEN payment_state = 'fee_due' THEN cancel_fee_minor ELSE price_minor END)::float8 AS "amountMinor", currency_code AS currency
    FROM rides WHERE client_id = ${clientId}
      AND ((status = 'completed' AND payment_method = 'wallet' AND payment_state = 'unpaid') OR payment_state = 'fee_due')
    ORDER BY created_at`)) as unknown as { id: string; service: string; kind: "ride" | "fee"; amountMinor: number; currency: string }[];
}

/** Sum still owed in one currency (rides not paid and cancellation fees due), shown as a negative wallet balance. */
export async function dueTotal(db: Executor, clientId: string, currency: string) {
  return (await paymentsDue(db, clientId)).filter((d) => d.currency === currency).reduce((s, d) => s + Number(d.amountMinor), 0);
}

/** Takes a cancellation fee from the client's wallet and pays it to the partner who came. Null when nothing is due. */
async function payCancelFee(tx: Executor, rideId: string, actorId: string) {
  const [r] = (await tx.execute(sql`SELECT r.service, r.client_id AS "clientId", r.cancel_fee_minor::float8 AS fee, r.currency_code AS currency,
      co.user_id AS "courierUserId"
    FROM rides r LEFT JOIN couriers co ON co.id = r.courier_id
    WHERE r.id = ${rideId} AND r.status = 'cancelled' AND r.payment_state = 'fee_due' FOR UPDATE OF r`)) as unknown as {
    service: string; clientId: string; fee: number; currency: string; courierUserId: string | null }[];
  if (!r) return null;
  const fee = Number(r.fee);
  if (fee > 0) {
    await chargeClientWallet(tx, { id: rideId, service: r.service, clientId: r.clientId, currency: r.currency }, fee, "Frais d'annulation");
    if (r.courierUserId) {
      await move(tx, await walletId(tx, r.courierUserId, r.currency), fee, "ride_earning", { bucket: "main", rideId, actorId, note: "Frais d'annulation" });
    }
  }
  await tx.execute(sql`UPDATE rides SET payment_state = 'fee_paid', updated_at = now() WHERE id = ${rideId}`);
  return { fee, courierUserId: r.courierUserId, currency: r.currency };
}

/** Takes the price of a completed, unpaid ride from the wallet and pays the partner at once. Null when not due. */
async function payDueRide(tx: Executor, rideId: string, actorId: string) {
  const [r] = (await tx.execute(sql`SELECT service, client_id AS "clientId", price_minor::float8 AS "priceMinor", currency_code AS currency,
      payment_method AS "paymentMethod", payment_state AS "paymentState", status
    FROM rides WHERE id = ${rideId} FOR UPDATE`)) as unknown as { service: string; clientId: string; priceMinor: number; currency: string;
    paymentMethod: string; paymentState: string; status: string }[];
  if (!r || r.status !== "completed" || r.paymentMethod !== "wallet") return null;
  if (r.paymentState === "unpaid") {
    await payRideFromWallet(tx, { id: rideId, service: r.service, clientId: r.clientId, priceMinor: Number(r.priceMinor), currency: r.currency });
  } else if (r.paymentState !== "held") return null;
  return settleRide(tx, rideId, actorId);
}

function moneyText(amountMinor: number, currency: string) {
  return `${Number(amountMinor).toLocaleString("fr-FR")} ${currency === "XAF" || currency === "XOF" ? "FCFA" : currency}`;
}

/**
 * Romaric, 2026-12-21 : « Il sera débité automatiquement sur le portefeuille a la prochaine recharge il marque ex -600 ».
 * Called after each top-up is credited: every debt the wallet now covers is paid, oldest first, and the partner is told.
 */
export async function settleDuesFromWallet(db: Database, clientId: string) {
  let paid = 0;
  for (const d of await paymentsDue(db, clientId)) {
    const out = await db.transaction(async (tx) => {
      const wallet = await walletId(tx, clientId, d.currency);
      const [w] = (await tx.execute(sql`SELECT ${TOTAL_SQL}::float8 AS total FROM wallets WHERE id = ${wallet} FOR UPDATE`)) as unknown as { total: number }[];
      if (Number(w?.total ?? 0) < Number(d.amountMinor)) return null;
      if (d.kind === "fee") {
        const f = await payCancelFee(tx, d.id, clientId);
        return f && f.courierUserId && f.fee > 0 ? { proUserId: f.courierUserId, fr: `Frais d'annulation de ${moneyText(f.fee, f.currency)} versés.` } : f ? { proUserId: null, fr: "" } : null;
      }
      const st = await payDueRide(tx, d.id, clientId);
      return st ? { proUserId: st.proUserId, fr: `Votre part est disponible dans votre portefeuille (${st.reference}).` } : null;
    });
    if (!out) break;
    paid++;
    if (out.proUserId) {
      await notify(db, out.proUserId, "ride.payment_confirmed", { fr: "Paiement reçu", en: "Payment received" },
        { fr: out.fr, en: "The client has paid. Your share is in your wallet." }, "/portefeuille");
    }
  }
  if (paid) {
    await notify(db, clientId, "wallet.debt_paid", { fr: "Dette réglée", en: "Debt paid" },
      { fr: "Votre recharge a réglé ce que vous deviez sur NOHIVO.", en: "Your top-up paid what you owed on NOHIVO." }, "/portefeuille");
  }
  return paid;
}

/**
 * Every 10 minutes: a ride finished and still not paid 30 minutes later is reported once to the administrators who
 * manage RIDE (the window 30–40 minutes matches the 10-minute schedule). The client stays unable to order until paid.
 */
export async function alertUnpaidRides(db: Database) {
  const rows = (await db.execute(sql`SELECT r.id, r.service, r.price_minor::float8 AS "priceMinor", r.currency_code AS currency,
      u.first_name || ' ' || u.last_name AS client
    FROM rides r JOIN users u ON u.id = r.client_id
    WHERE r.status = 'completed' AND r.payment_method = 'wallet' AND r.payment_state = 'unpaid'
      AND r.completed_at <= now() - interval '30 minutes' AND r.completed_at > now() - interval '40 minutes'`)) as unknown as {
    id: string; service: string; priceMinor: number; currency: string; client: string }[];
  if (!rows.length) return 0;
  const admins = await adminsWith(db, "ride.manage");
  for (const r of rows) {
    const money = `${Number(r.priceMinor).toLocaleString("fr-FR")} ${r.currency === "XAF" || r.currency === "XOF" ? "FCFA" : r.currency}`;
    for (const a of admins) {
      await notify(db, a.id, "ride.unpaid", { fr: `${serviceName(r.service)} non payée`, en: `${serviceName(r.service)} not paid` },
        { fr: `${r.client} n'a pas payé ${money} depuis 30 minutes.`, en: `${r.client} has not paid ${money} for 30 minutes.` }, "/admin/courses");
    }
  }
  return rows.length;
}

/* ---------------- Paid pauses (NOHIVO GO) ---------------- */

/** Longest single pause and longest total of pauses on one ride, in minutes. */
export const MAX_PAUSE_MINUTES = 60;
export const MAX_PAUSE_TOTAL_MINUTES = 120;
/** Price of a minute of pause when the administrator has not set one: 200 FCFA in Central Africa (XAF). */
const DEFAULT_PAUSE_RATE: Record<string, number> = { XAF: 200 };

/**
 * Price of one minute of pause for a ride: the one set on the current tariff of its city, service and vehicle,
 * else the default of its currency. Null: pauses are not offered there.
 */
async function pauseRateFor(db: Executor, ride: { cityId: string; service: string; vehicleType: string; currencyCode: string; billing: string }) {
  if (ride.service !== "go" || ride.billing !== "distance") return null;
  const t = await findTariff(db as Database, ride.cityId, ride.service, ride.vehicleType);
  const set = t && t.currencyCode === ride.currencyCode ? t.pausePerMinuteMinor : null;
  const rate = set != null ? Number(set) : DEFAULT_PAUSE_RATE[String(ride.currencyCode)] ?? null;
  return rate && rate > 0 ? rate : null;
}

/**
 * Gives a wallet payment back to the client, to the compartments it came from, as long as it is still held by NOHIVO
 * (order cancelled, or payment refused by the client and decided in their favour). Once the client has confirmed it,
 * the payment is final and has been split; a correction is then a separate adjustment line.
 */
export async function refundRide(tx: Executor, rideId: string, actorId: string | null, reason: string) {
  const rows = await tx.execute(sql`UPDATE rides SET payment_state = 'refunded', updated_at = now()
    WHERE id = ${rideId} AND payment_method = 'wallet' AND payment_state = 'held'
    RETURNING client_id AS "clientId", paid_minor::float8 AS "paidMinor", bonus_used_minor::float8 AS "bonusUsedMinor", currency_code AS currency`);
  const r = rows[0] as { clientId: string; paidMinor: number; bonusUsedMinor: number; currency: string } | undefined;
  if (!r) return null;
  const wallet = await walletId(tx, r.clientId, r.currency);
  const bonusPart = Number(r.bonusUsedMinor);
  const mainPart = Number(r.paidMinor) - bonusPart;
  if (bonusPart > 0) await move(tx, wallet, bonusPart, "ride_refund", { bucket: "bonus", rideId, actorId, note: reason });
  if (mainPart > 0) await move(tx, wallet, mainPart, "ride_refund", { bucket: "main", rideId, actorId, note: reason });
  await cancelRewardsFor(tx, "ride", rideId, reason, actorId);
  return r;
}

/** Price of a NOHIVO DELIVERY run by motorbike between two points of a city (used by restaurant orders). */
export async function estimateDelivery(db: Database, cityId: string, pickup: { lat: number; lng: number }, dropoff: { lat: number; lng: number }) {
  const q = await quoteTrip(db, { service: "flash", cityId, vehicleType: "moto", pickup, dropoff, billing: "distance" });
  return { priceMinor: q.priceMinor, currency: q.tariff.currencyCode, distanceM: q.distanceM };
}

/**
 * Creates a NOHIVO DELIVERY run for an order prepared elsewhere (a restaurant order) and tells the riders online.
 * With the wallet, `beforePay` runs in the same transaction just before the client pays the run.
 */
export async function createDeliveryRide(db: Database, env: Env | null, a: {
  clientId: string; cityId: string; pickup: { lat: number; lng: number }; pickupAddress: string;
  dropoff: { lat: number; lng: number }; dropoffAddress: string; packageDescription: string; recipientName: string; recipientPhone: string;
  note: string | null; paymentMethod: "cash" | "wallet"; beforePay?: (tx: Executor) => Promise<void>;
}) {
  const q = await quoteTrip(db, { service: "flash", cityId: a.cityId, vehicleType: "moto", pickup: a.pickup, dropoff: a.dropoff, billing: "distance" });
  const code = String(1000 + (crypto.getRandomValues(new Uint32Array(1))[0] % 9000));
  const id = await db.transaction(async (tx) => {
    const rows = await tx.execute(sql`
      INSERT INTO rides (service, client_id, city_id, vehicle_type, pickup_address, pickup_lat, pickup_lng,
                         dropoff_address, dropoff_lat, dropoff_lng, distance_m, tariff_id, price_minor, fee_minor, currency_code,
                         package_description, recipient_name, recipient_phone, delivery_code, note, payment_method, billing)
      VALUES ('flash', ${a.clientId}, ${a.cityId}, 'moto', ${a.pickupAddress}, ${a.pickup.lat}, ${a.pickup.lng},
              ${a.dropoffAddress}, ${a.dropoff.lat}, ${a.dropoff.lng}, ${q.distanceM}, ${q.tariff.id}, ${q.priceMinor}, ${q.feeMinor},
              ${q.tariff.currencyCode}, ${a.packageDescription.slice(0, 255)}, ${a.recipientName.slice(0, 120)}, ${a.recipientPhone}, ${code},
              ${a.note}, ${a.paymentMethod}, 'distance')
      RETURNING id`);
    const rideId = (rows[0] as { id: string }).id;
    if (a.paymentMethod === "wallet") {
      if (a.beforePay) await a.beforePay(tx);
      await payRideFromWallet(tx, { id: rideId, service: "flash", clientId: a.clientId, priceMinor: q.priceMinor, currency: q.tariff.currencyCode });
    }
    return rideId;
  });
  await alertNearest(db, env, {
    id, service: "flash", clientId: a.clientId, cityId: a.cityId, vehicleType: "moto", pickup: a.pickup,
    route: `${a.pickupAddress} > ${a.dropoffAddress}`, priceMinor: q.priceMinor, currency: q.tariff.currencyCode,
  });
  return { id, priceMinor: q.priceMinor, currency: q.tariff.currencyCode };
}

const rideLink = (id: string) => `/courses/${id}`;

/** How many riders or drivers ring for a new order, the nearest first. */
const ALERT_NEAREST = 5;
/** A position older than this does not count to find the nearest. */
const FRESH_POSITION_MINUTES = 15;

/**
 * Alerts the riders or drivers nearest to the pickup point who can take the order (verified, online, right vehicle and
 * service, subscription in order): an in-app notification and a ringing push that shows the route and the price.
 * Those whose position is recent come first, by distance; the others after them. Everyone eligible still sees the order
 * in the list of available rides; the first to accept takes it.
 */
async function alertNearest(db: Database, env: Env | null, o: {
  id: string; service: string; clientId: string; cityId: string; vehicleType: string; pickup: { lat: number; lng: number };
  route: string; priceMinor: number; currency: string;
}) {
  const rows = (await db.execute(sql`
    SELECT co.user_id AS "userId" FROM couriers co JOIN cities ci ON ci.id = co.city_id
    WHERE co.city_id = ${o.cityId} AND co.verification_status = 'approved' AND co.ride_status = 'active' AND co.available
      AND co.vehicle_type = ${o.vehicleType}::vehicle_type AND co.user_id <> ${o.clientId}
      AND ${o.service === "flash" ? sql`co.offers_flash` : sql`co.offers_go`} AND ${coveredSql()}
      AND NOT EXISTS (SELECT 1 FROM rides b WHERE b.courier_id = co.id AND b.status IN ('accepted', 'in_progress'))
    ORDER BY (co.located_at IS NOT NULL AND co.located_at > now() - make_interval(mins => ${FRESH_POSITION_MINUTES})) DESC,
      CASE WHEN co.last_lat IS NULL THEN NULL
        ELSE ST_Distance(ST_SetSRID(ST_MakePoint(co.last_lng, co.last_lat), 4326)::geography,
                         ST_SetSRID(ST_MakePoint(${o.pickup.lng}::float8, ${o.pickup.lat}::float8), 4326)::geography) END ASC NULLS LAST,
      random()
    LIMIT ${ALERT_NEAREST}`)) as unknown as { userId: string }[];
  const cur = o.currency === "XAF" || o.currency === "XOF" ? "FCFA" : o.currency;
  const price = `${Number(o.priceMinor).toLocaleString("fr-FR")} ${cur}`;
  const title = o.service === "flash" ? { fr: "Nouvelle livraison", en: "New delivery" } : { fr: "Nouvelle course", en: "New ride" };
  const body = { fr: `${o.route} · ${price}`, en: `${o.route} · ${price}` };
  for (const r of rows) {
    await notify(db, r.userId, "ride.offer", title, body, RIDE_HOME);
    if (env) {
      await sendPushToUser(env, db, r.userId, { kind: "ride", title: title.fr, body: body.fr, tag: `ride-offer-${o.id}`, url: RIDE_HOME },
        { ttl: 120, urgency: "high" }).catch(() => 0);
    }
  }
}
const serviceName = (s: string) => (s === "flash" ? "NOHIVO FLASH" : "NOHIVO GO");

mobilityRoutes.post("/rides", async (c) => {
  const user = requireUser(c);
  const input = await parseBody(c, createRideSchema);
  const db = c.var.db;
  if (input.service === "flash") {
    if (!input.packageDescription) throw new ApiError(422, "package_description_required");
    if (!input.recipientName || !input.recipientPhone) throw new ApiError(422, "recipient_required");
  } else {
    if (!canCarryPassengers(input.vehicleType)) throw new ApiError(422, "service_not_available");
    if ((input.passengers ?? 1) > (MAX_PASSENGERS[input.vehicleType] ?? 1)) throw new ApiError(422, "too_many_passengers");
    // GO ordered for someone else: their name and phone, both or neither.
    if (!input.recipientName !== !input.recipientPhone) throw new ApiError(422, "recipient_required");
  }
  if (input.dropoff && !input.dropoffAddress) throw new ApiError(422, "dropoff_required");
  // A ride or a cancellation fee not paid yet: paid first, then a new order (Romaric, 2026-12-20).
  const due = await paymentsDue(db, user.id);
  if (due.length) throw new ApiError(409, "ride_payment_due");
  let scheduledAt: Date | null = null;
  if (input.scheduledAt) {
    scheduledAt = new Date(input.scheduledAt);
    const ahead = scheduledAt.getTime() - Date.now();
    if (ahead < -5 * 60_000 || ahead > 7 * 86_400_000) throw new ApiError(422, "schedule_invalid");
    if (ahead < 15 * 60_000) scheduledAt = null;
  }
  const open = await db.execute(sql`SELECT count(*)::int AS n FROM rides
    WHERE client_id = ${user.id} AND status IN ('requested', 'accepted', 'in_progress')`);
  if (Number((open[0] as { n: number }).n) >= 5) throw new ApiError(429, "too_many_open_rides");

  const q = await quoteTrip(db, input);
  // Paying with the wallet: only with enough money on it (Romaric : « vous ne pouvez commander sauf si vous avez de l'argent sur le portefeuille »).
  if (input.paymentMethod === "wallet") {
    const [w] = (await db.execute(sql`SELECT coalesce(sum(balance_minor + bonus_minor + commission_minor + place_minor), 0)::float8 AS total
      FROM wallets WHERE user_id = ${user.id} AND owner = 'user' AND currency_code = ${q.tariff.currencyCode}`)) as unknown as { total: number }[];
    if (Number(w?.total ?? 0) < q.priceMinor) throw new ApiError(409, "insufficient_funds");
  }
  const storedMethod = input.paymentMethod === "cash" ? "cash" : "wallet";
  const code = input.service === "flash" ? String(1000 + (crypto.getRandomValues(new Uint32Array(1))[0] % 9000)) : null;
  const byHours = input.billing === "duration";
  // "À la durée" without a destination: the drop-off columns repeat the pickup point and the address stays empty.
  const dropoff = input.dropoff ?? input.pickup;
  const dropoffAddress = input.dropoff ? input.dropoffAddress! : "";
  const id = await db.transaction(async (tx) => {
    const rows = await tx.execute(sql`
      INSERT INTO rides (service, client_id, city_id, vehicle_type, pickup_address, pickup_lat, pickup_lng,
                         dropoff_address, dropoff_lat, dropoff_lng, distance_m, tariff_id, price_minor, fee_minor, currency_code,
                         scheduled_at, passengers, package_description, recipient_name, recipient_phone, delivery_code, note, payment_method,
                         billing, hours)
      VALUES (${input.service}, ${user.id}, ${input.cityId}, ${input.vehicleType}, ${input.pickupAddress}, ${input.pickup.lat}, ${input.pickup.lng},
              ${dropoffAddress}, ${dropoff.lat}, ${dropoff.lng}, ${q.distanceM}, ${q.tariff.id}, ${q.priceMinor}, ${q.feeMinor},
              ${q.tariff.currencyCode}, ${scheduledAt}, ${input.service === "go" ? (input.passengers ?? 1) : null},
              ${input.service === "flash" ? input.packageDescription! : null}, ${input.recipientName ?? null},
              ${input.recipientPhone ?? null}, ${code}, ${input.note ?? null}, ${storedMethod},
              ${byHours ? "duration" : "distance"}, ${byHours ? input.hours! : null})
      RETURNING id`);
    // Nothing is taken now: the client pays when the partner finishes the ride (POST /rides/:id/pay).
    return (rows[0] as { id: string }).id;
  });
  await db.execute(sql`INSERT INTO user_roles (user_id, role) VALUES (${user.id}, 'client') ON CONFLICT DO NOTHING`);

  // The nearest verified riders or drivers online in the city are alerted with a ringing notification.
  await alertNearest(db, c.env, {
    id, service: input.service, clientId: user.id, cityId: input.cityId, vehicleType: input.vehicleType, pickup: input.pickup,
    route: byHours ? `${input.pickupAddress} · ${input.hours} h` : `${input.pickupAddress} > ${dropoffAddress}`,
    priceMinor: q.priceMinor, currency: q.tariff.currencyCode,
  });
  // Names typed for points chosen on the map become proposals for the team (lieux NOHIVO).
  try {
    const [ci] = (await db.execute(sql`SELECT country_code AS "countryCode" FROM cities WHERE id = ${input.cityId}`)) as unknown as { countryCode: string }[];
    await proposeFromRide(db, {
      userId: user.id, countryCode: ci.countryCode, cityId: input.cityId,
      points: [
        { address: input.pickupAddress, ...input.pickup, place: input.pickupPlace },
        ...(input.dropoff ? [{ address: dropoffAddress, ...input.dropoff, place: input.dropoffPlace }] : []),
      ],
    });
  } catch (e) {
    console.error("places proposal failed", e);
  }
  return c.json({ ride: { id } }, 201);
});

const RIDE_COLUMNS = sql`
  r.id, r.service, r.status, r.vehicle_type AS "vehicleType", r.city_id AS "cityId", ci.name AS "cityName",
  r.pickup_address AS "pickupAddress", r.pickup_lat::float8 AS "pickupLat", r.pickup_lng::float8 AS "pickupLng",
  r.dropoff_address AS "dropoffAddress", r.dropoff_lat::float8 AS "dropoffLat", r.dropoff_lng::float8 AS "dropoffLng",
  r.distance_m AS "distanceM", r.price_minor::float8 AS "priceMinor", r.currency_code AS "currencyCode",
  r.billing, r.hours, r.scheduled_at AS "scheduledAt", r.passengers, r.package_description AS "packageDescription",
  r.recipient_name AS "recipientName", r.recipient_phone AS "recipientPhone", r.note,
  r.accepted_at AS "acceptedAt", r.started_at AS "startedAt", r.completed_at AS "completedAt",
  r.cancelled_at AS "cancelledAt", r.cancel_reason AS "cancelReason", r.cancel_fee_minor::float8 AS "cancelFeeMinor", r.rating, r.rating_comment AS "ratingComment",
  r.payment_method AS "paymentMethod", r.payment_state AS "paymentState", r.paid_minor::float8 AS "paidMinor",
  r.bonus_used_minor::float8 AS "bonusUsedMinor", r.created_at AS "createdAt",
  r.payment_requested_at AS "paymentRequestedAt", r.payment_request_count AS "paymentRequestCount",
  r.payment_declined_at AS "paymentDeclinedAt", r.payment_decline_reason AS "paymentDeclineReason", r.payment_confirmed_at AS "paymentConfirmedAt"`;

mobilityRoutes.get("/rides", async (c) => {
  const user = requireUser(c);
  const rows = await c.var.db.execute(sql`
    SELECT ${RIDE_COLUMNS} FROM rides r JOIN cities ci ON ci.id = r.city_id
    WHERE r.client_id = ${user.id} ORDER BY r.created_at DESC LIMIT 100`);
  return c.json({ rides: rows });
});

interface RideAccess {
  ride: Record<string, unknown> & { id: string; service: string; status: string; clientId: string; courierId: string | null; courierUserId: string | null };
  role: "client" | "courier";
}

async function loadRide(c: Ctx, id: string): Promise<RideAccess> {
  const user = requireUser(c);
  if (!z.string().uuid().safeParse(id).success) throw new ApiError(404, "ride_not_found");
  const [ride] = (await c.var.db.execute(sql`
    SELECT ${RIDE_COLUMNS}, r.client_id AS "clientId", r.courier_id AS "courierId", co.user_id AS "courierUserId",
           r.delivery_code AS "deliveryCode", r.fee_minor::float8 AS "feeMinor", r.fee_status AS "feeStatus"
    FROM rides r JOIN cities ci ON ci.id = r.city_id LEFT JOIN couriers co ON co.id = r.courier_id
    WHERE r.id = ${id}`)) as unknown as RideAccess["ride"][];
  if (!ride) throw new ApiError(404, "ride_not_found");
  if (ride.clientId === user.id) return { ride, role: "client" };
  if (ride.courierUserId === user.id) return { ride, role: "courier" };
  throw new ApiError(404, "ride_not_found");
}

/**
 * No phone number is shown between the client and the driver or courier (2026-12-21): they write and call each other in
 * NOHIVO, from the moment the ride or delivery is taken until it is over (POST /rides/:id/conversation).
 */
async function rideView(db: Database, { ride, role }: RideAccess) {
  const out: Record<string, unknown> = { ...ride, role };
  delete out.courierUserId;
  if (role === "client") {
    delete out.feeMinor;
    delete out.feeStatus;
  }
  // The rider only learns the code from the recipient at the door.
  if (role === "courier") delete out.deliveryCode;
  if (ride.courierId && ride.status !== "requested") {
    const [courier] = await db.execute(sql`
      SELECT co.id, u.first_name AS "firstName", u.last_name AS "lastName", co.vehicle_type AS "vehicleType",
             co.vehicle_label AS "vehicleLabel", co.plate, co.rating_avg::float8 AS "ratingAvg", co.rating_count AS "ratingCount",
             co.verification_status = 'approved' AS verified
      FROM couriers co JOIN users u ON u.id = co.user_id WHERE co.id = ${ride.courierId}`);
    out.courier = courier ?? null;
  }
  if (role === "courier") {
    const [client] = await db.execute(sql`SELECT first_name AS "firstName", last_name AS "lastName" FROM users WHERE id = ${ride.clientId}`);
    out.client = client ?? null;
  }
  // Messages and calls in NOHIVO: open while the ride is taken and not over; afterwards the conversation is only read.
  out.chatOpen = !!ride.courierId && ["accepted", "in_progress"].includes(String(ride.status));
  const [conv] = ride.courierUserId ? (await db.execute(sql`SELECT id FROM conversations
    WHERE ride_id = ${ride.id} AND partner_user_id = ${ride.courierUserId}`)) as unknown as { id: string }[] : [];
  out.conversationId = conv?.id ?? null;
  // Each side sees the reference of the split and its own share.
  const [st] = (await db.execute(sql`SELECT reference, total_minor::float8 AS "totalMinor", client_minor::float8 AS "clientMinor",
      pro_minor::float8 AS "proMinor", created_at AS "createdAt" FROM ride_settlements WHERE ride_id = ${ride.id}`)) as unknown as {
    reference: string; totalMinor: number; clientMinor: number; proMinor: number; createdAt: string;
  }[];
  out.settlement = st ? { reference: st.reference, totalMinor: st.totalMinor, createdAt: st.createdAt,
    ...(role === "client" ? { bonusMinor: st.clientMinor } : { earningMinor: st.proMinor }) } : null;
  const [dispute] = await db.execute(sql`SELECT reference, status, resolution, opener_role AS "openerRole", created_at AS "createdAt"
    FROM ride_disputes WHERE ride_id = ${ride.id} ORDER BY created_at DESC LIMIT 1`);
  out.dispute = dispute ?? null;
  // Paid pauses (GO): each side sees them; the client also sees the price of a minute while the ride is under way.
  out.pauses = await db.execute(sql`SELECT id, minutes, rate_minor::float8 AS "rateMinor", amount_minor::float8 AS "amountMinor",
      starts_at AS "startsAt", ends_at AS "endsAt" FROM ride_pauses WHERE ride_id = ${ride.id} ORDER BY starts_at`);
  out.pauseRateMinor = ride.status === "in_progress"
    ? await pauseRateFor(db, ride as unknown as { cityId: string; service: string; vehicleType: string; currencyCode: string; billing: string })
    : null;
  // While the partner comes: what cancelling costs now (client), whether they are excessively late, and what handing
  // the ride back would cost the partner.
  if (ride.status === "accepted") {
    const rr = ride as unknown as { cityId: string; service: string; currencyCode: string; paidMinor: number; courierId: string | null };
    const { rules, sanctions } = await rideRules(db, rr);
    const [st] = (await db.execute(sql`SELECT ${approachSql} FROM rides r WHERE r.id = ${ride.id}`)) as unknown as ApproachState[];
    if (st) {
      const late = lateness(st, rules);
      if (role === "client") {
        const held = ride.paymentMethod === "wallet" && ride.paymentState === "held";
        const fee = cancelFee(st, rules, held ? Number(rr.paidMinor) : Number(ride.priceMinor));
        out.cancelInfo = { feeMinor: fee.feeMinor, freeUntil: fee.freeUntil ? new Date(fee.freeUntil).toISOString() : null,
          approachM: Number(st.approachM), perKmMinor: rules.perKmMinor, capMinor: rules.capMinor, late: late.late,
          lateAt: late.lateAt ? new Date(late.lateAt).toISOString() : null };
      } else if (rr.courierId) {
        out.handBack = await nextSanction(db, rr.courierId, sanctions);
      }
    }
  }
  return out;

}

mobilityRoutes.get("/rides/:id", async (c) => {
  const access = await loadRide(c, c.req.param("id"));
  return c.json({ ride: await rideView(c.var.db, access) });
});

/** Where the partner stands on the way to the client, for the cancellation fee and the delay. */
const approachSql = sql`r.accepted_at AS "acceptedAt", r.approach_m AS "approachM", r.approach_eta_s AS "approachEtaS",
  r.approach_still_lat AS "stillLat", r.approach_still_lng AS "stillLng", r.approach_still_at AS "stillAt",
  r.approach_last_lat AS "lastLat", r.approach_last_lng AS "lastLng", r.pickup_lat::float8 AS "pickupLat", r.pickup_lng::float8 AS "pickupLng"`;
/** Columns reset when the ride goes back to the other partners. */
const resetApproachSql = sql`approach_m = 0, approach_eta_s = NULL, approach_last_lat = NULL, approach_last_lng = NULL, approach_last_at = NULL,
  approach_still_lat = NULL, approach_still_lng = NULL, approach_still_at = NULL`;

const SANCTION_TEXT: Record<string, { title: { fr: string; en: string }; body: { fr: string; en: string } }> = {
  midnight: {
    title: { fr: "Compte suspendu jusqu'à minuit", en: "Account suspended until midnight" },
    body: { fr: "Vous pourrez reprendre des courses demain.", en: "You can take rides again tomorrow." },
  },
  days: {
    title: { fr: "Compte suspendu plusieurs jours", en: "Account suspended for several days" },
    body: { fr: "C'est votre 2e annulation récente. Une 3e vous mettra hors service.", en: "This is your 2nd recent cancellation. A 3rd one puts you out of service." },
  },
  disabled: {
    title: { fr: "Compte mis hors service", en: "Account out of service" },
    body: { fr: "Trop d'annulations récentes. Contactez NOHIVO pour reprendre.", en: "Too many recent cancellations. Contact NOHIVO to work again." },
  },
};

/** Sends the order again to the nearest partners once it is back to « requested ». */
async function realert(db: Database, env: Env | null, rideId: string) {
  const [r] = (await db.execute(sql`SELECT id, service, client_id AS "clientId", city_id AS "cityId", vehicle_type AS "vehicleType",
      pickup_lat::float8 AS "pickupLat", pickup_lng::float8 AS "pickupLng", pickup_address AS "pickupAddress", dropoff_address AS "dropoffAddress",
      billing, hours, price_minor::float8 AS "priceMinor", currency_code AS currency
    FROM rides WHERE id = ${rideId} AND status = 'requested'`)) as unknown as {
    id: string; service: string; clientId: string; cityId: string; vehicleType: string; pickupLat: number; pickupLng: number;
    pickupAddress: string; dropoffAddress: string; billing: string; hours: number | null; priceMinor: number; currency: string }[];
  if (!r) return;
  await alertNearest(db, env, {
    id: r.id, service: r.service, clientId: r.clientId, cityId: r.cityId, vehicleType: r.vehicleType, pickup: { lat: r.pickupLat, lng: r.pickupLng },
    route: r.billing === "duration" ? `${r.pickupAddress} · ${r.hours} h` : `${r.pickupAddress} > ${r.dropoffAddress}`,
    priceMinor: r.priceMinor, currency: r.currency,
  }).catch((e) => console.error("realert failed", e));
}

mobilityRoutes.post("/rides/:id/cancel", async (c) => {
  const user = requireUser(c);
  const { ride, role } = await loadRide(c, c.req.param("id"));
  const { reason } = await parseBody(c, z.object({ reason: z.string().trim().max(500).optional() }));
  const db = c.var.db;
  const r = ride as unknown as { id: string; service: string; cityId: string; currencyCode: string; clientId: string; courierId: string | null;
    courierUserId: string | null; paymentMethod: string; paymentState: string | null; paidMinor: number };
  const { country, rules, sanctions } = await rideRules(db, r);
  if (role === "courier") {
    // A rider or driver who cannot go hands the ride back to the others; the client pays nothing (Romaric, 2026-12-20).
    const out = await db.transaction(async (tx) => {
      const rows = (await tx.execute(sql`SELECT r.approach_m AS "approachM" FROM rides r WHERE r.id = ${r.id} AND r.status = 'accepted'
        AND r.courier_id = ${r.courierId} FOR UPDATE`)) as unknown as { approachM: number }[];
      if (!rows.length) return null;
      await tx.execute(sql`UPDATE rides SET status = 'requested', courier_id = NULL, accepted_at = NULL, ${resetApproachSql}, updated_at = now()
        WHERE id = ${r.id}`);
      return sanctionCourier(tx, { rideId: r.id, kind: "courier", courierId: r.courierId!, clientId: r.clientId, service: r.service, country,
        approachM: Number(rows[0].approachM), currency: r.currencyCode, sanctions, reason: reason ?? "Course rendue par le chauffeur ou le livreur" });
    });
    if (!out) throw new ApiError(409, "ride_status_invalid");
    if (out.userId && out.sanction) {
      const t = SANCTION_TEXT[out.sanction];
      const title = out.sanction === "days" ? { fr: `Compte suspendu ${sanctions.secondDays} jours`, en: `Account suspended for ${sanctions.secondDays} days` } : t.title;
      await notify(db, out.userId, "ride.day_suspension", title, t.body, RIDE_HOME);
    }
    await onDeliveryRide(db, r.id, "released");
    await notify(db, r.clientId, "ride.released",
      { fr: `${serviceName(r.service)} : recherche de quelqu'un d'autre`, en: `${serviceName(r.service)}: looking for someone else` },
      { fr: "Vous ne payez rien pour ce changement.", en: "You pay nothing for this change." }, rideLink(r.id));
    await realert(db, c.env, r.id);
    return c.json({ ok: true, sanction: out.sanction, until: out.until });
  }
  const done = await db.transaction(async (tx) => {
    const [st] = (await tx.execute(sql`SELECT r.status, r.paid_minor::float8 AS "paidMinor", r.price_minor::float8 AS "priceMinor",
        r.payment_method AS "paymentMethod", r.payment_state AS "paymentState", ${approachSql}
      FROM rides r WHERE r.id = ${r.id} FOR UPDATE`)) as unknown as (ApproachState & { status: string; paidMinor: number; priceMinor: number;
      paymentMethod: string; paymentState: string | null })[];
    if (!st || !(st.status === "requested" || st.status === "accepted")) return null;
    const held = st.paymentMethod === "wallet" && st.paymentState === "held";
    // Cancelled while the partner comes: the km driven since acceptance are paid to them (free at first, and when late).
    // Paid in advance (held): taken from that payment. Paid on arrival (Mobile Money, wallet, cash): the fee is due and
    // the client pays it before any new order (Romaric, 2026-12-20).
    const { feeMinor } = st.status === "accepted" && r.courierUserId
      ? cancelFee(st, rules, held ? Number(st.paidMinor) : Number(st.priceMinor)) : { feeMinor: 0 };
    const due = !held && feeMinor > 0;
    await tx.execute(sql`UPDATE rides SET status = 'cancelled', cancelled_at = now(), cancelled_by = ${user.id},
        cancel_reason = ${reason ?? null}, cancel_fee_minor = ${feeMinor > 0 ? feeMinor : null},
        payment_state = CASE WHEN ${due}::boolean THEN 'fee_due' ELSE payment_state END, updated_at = now()
      WHERE id = ${r.id}`);
    const km = (Number(st.approachM) / 1000).toLocaleString("fr-FR", { maximumFractionDigits: 1 });
    const paid = held ? await refundWithFee(tx, r.id, feeMinor, st.status === "accepted" ? r.courierUserId : null, user.id, `Frais d'annulation : ${km} km parcourus`) : 0;
    if (st.status === "accepted") {
      await tx.execute(sql`INSERT INTO ride_cancellations (ride_id, kind, service, country_code, client_id, courier_id, approach_m, fee_minor, currency_code, reason)
        VALUES (${r.id}, 'client', ${r.service}, ${country}, ${r.clientId}, ${r.courierId}, ${Math.round(Number(st.approachM))}, ${due ? feeMinor : paid}, ${r.currencyCode}, ${reason ?? null})`);
    }
    return { feeMinor: due ? feeMinor : paid, km, due };
  });
  if (!done) throw new ApiError(409, "ride_status_invalid");
  await onDeliveryRide(db, r.id, "cancelled");
  if (r.courierUserId) {
    const money = `${done.feeMinor.toLocaleString("fr-FR")} ${r.currencyCode === "XAF" || r.currencyCode === "XOF" ? "FCFA" : r.currencyCode}`;
    await notify(db, r.courierUserId, "ride.cancelled", { fr: "Course annulée par le client", en: "Ride cancelled by the client" },
      done.feeMinor > 0
        ? done.due
          ? { fr: `${money} vous seront versés pour ${done.km} km parcourus, dès que le client les paiera.`, en: `${money} will be paid to you for ${done.km} km driven, as soon as the client pays.` }
          : { fr: `${money} vous sont versés pour ${done.km} km parcourus.`, en: `${money} paid to you for ${done.km} km driven.` }
        : null, RIDE_HOME);
  }
  return c.json({ ok: true, feeMinor: done.feeMinor, due: done.due });
});

/**
 * The partner is excessively late (Romaric, 2026-12-20): the client cancels without fees and NOHIVO looks for another
 * partner at once. The late partner is released from the order and the delay counts in their sanctions.
 */
mobilityRoutes.post("/rides/:id/release-late", async (c) => {
  const { ride, role } = await loadRide(c, c.req.param("id"));
  if (role !== "client") throw new ApiError(403, "forbidden");
  const db = c.var.db;
  const r = ride as unknown as { id: string; service: string; cityId: string; currencyCode: string; clientId: string; courierId: string | null };
  const { country, rules, sanctions } = await rideRules(db, r);
  const out = await db.transaction(async (tx) => {
    const [st] = (await tx.execute(sql`SELECT r.status, r.courier_id AS "courierId", ${approachSql}
      FROM rides r WHERE r.id = ${r.id} FOR UPDATE`)) as unknown as (ApproachState & { status: string; courierId: string | null })[];
    if (!st || st.status !== "accepted" || !st.courierId) throw new ApiError(409, "ride_status_invalid");
    if (!lateness(st, rules).late) throw new ApiError(409, "not_late_yet");
    await tx.execute(sql`UPDATE rides SET status = 'requested', courier_id = NULL, accepted_at = NULL, ${resetApproachSql}, updated_at = now()
      WHERE id = ${r.id}`);
    return sanctionCourier(tx, { rideId: r.id, kind: "late", courierId: st.courierId, clientId: r.clientId, service: r.service, country,
      approachM: Number(st.approachM), currency: r.currencyCode, sanctions, reason: LATE_REASON });
  });
  const courierUser = (ride as unknown as { courierUserId: string | null }).courierUserId;
  if (courierUser) {
    const t = out.sanction ? SANCTION_TEXT[out.sanction] : null;
    await notify(db, courierUser, "ride.cancelled", { fr: "Course retirée : retard excessif", en: "Ride withdrawn: excessive delay" },
      t ? t.body : { fr: LATE_REASON, en: "Cancelled for the driver's excessive delay" }, RIDE_HOME);
  }
  await onDeliveryRide(db, r.id, "released");
  await realert(db, c.env, r.id);
  return c.json({ ok: true });
});

/**
 * The client asks for a paid pause during a GO ride, for a number of minutes chosen now. The minutes are paid at the
 * price of a minute set by the administrator; they are added to the ride's price (taken at once from the wallet for a
 * wallet ride, collected by the driver for a cash ride) and shared like the rest of the ride. A pause asked while
 * another one runs starts when that one ends.
 */
mobilityRoutes.post("/rides/:id/pauses", async (c) => {
  const user = requireUser(c);
  const { ride, role } = await loadRide(c, c.req.param("id"));
  if (role !== "client") throw new ApiError(403, "forbidden");
  const { minutes } = await parseBody(c, z.object({ minutes: z.number().int().min(1).max(MAX_PAUSE_MINUTES) }));
  const db = c.var.db;
  const r = ride as unknown as { id: string; service: string; status: string; clientId: string; cityId: string; vehicleType: string;
    currencyCode: string; billing: string; paymentMethod: string; paymentState: string | null; courierUserId: string | null };
  if (r.service !== "go" || r.billing !== "distance") throw new ApiError(422, "pause_not_available");
  if (r.status !== "in_progress") throw new ApiError(409, "ride_status_invalid");
  const rate = await pauseRateFor(db, r);
  if (!rate) throw new ApiError(422, "pause_not_available");
  const tariff = await findTariff(db, r.cityId, r.service, r.vehicleType);
  const amount = minutes * rate;
  const fee = Math.floor((amount * Number(tariff?.feeBp ?? 0)) / 10000);

  const pause = await db.transaction(async (tx) => {
    const locked = await tx.execute(sql`SELECT payment_method AS "paymentMethod", payment_state AS "paymentState" FROM rides
      WHERE id = ${r.id} AND status = 'in_progress' FOR UPDATE`);
    const row = locked[0] as { paymentMethod: string; paymentState: string | null } | undefined;
    if (!row) throw new ApiError(409, "ride_status_invalid");
    const [sum] = (await tx.execute(sql`SELECT coalesce(sum(minutes), 0)::int AS total, max(ends_at) AS "lastEnd"
      FROM ride_pauses WHERE ride_id = ${r.id}`)) as unknown as { total: number; lastEnd: string | null }[];
    if (Number(sum.total) + minutes > MAX_PAUSE_TOTAL_MINUTES) throw new ApiError(422, "pause_limit_reached");
    // Paid on arrival (payment not taken yet): the pause is only added to the price. Paid in advance (held): taken now.
    const wallet = row.paymentMethod === "wallet" && row.paymentState === "held";
    if (row.paymentMethod === "wallet" && !["held", "unpaid"].includes(String(row.paymentState))) throw new ApiError(409, "ride_status_invalid");
    let fromBonus = 0;
    if (wallet) fromBonus = await chargeClientWallet(tx, { ...r, currency: r.currencyCode }, amount, `Pause de ${minutes} min`);
    await tx.execute(sql`UPDATE rides SET price_minor = price_minor + ${amount}::bigint, fee_minor = fee_minor + ${fee}::bigint,
        paid_minor = CASE WHEN ${wallet}::boolean THEN paid_minor + ${amount}::bigint ELSE paid_minor END,
        bonus_used_minor = CASE WHEN ${wallet}::boolean THEN bonus_used_minor + ${fromBonus}::bigint ELSE bonus_used_minor END, updated_at = now()
      WHERE id = ${r.id}`);
    const [p] = (await tx.execute(sql`INSERT INTO ride_pauses (ride_id, minutes, rate_minor, amount_minor, currency_code, starts_at, ends_at, created_by)
      SELECT ${r.id}::uuid, ${minutes}::int, ${rate}::bigint, ${amount}::bigint, ${r.currencyCode}::char(3), s.t,
        s.t + make_interval(mins => ${minutes}::int), ${user.id}::uuid
      FROM (SELECT greatest(now(), coalesce(max(ends_at), now())) AS t FROM ride_pauses WHERE ride_id = ${r.id}) s
      RETURNING id, minutes, amount_minor::float8 AS "amountMinor", starts_at AS "startsAt", ends_at AS "endsAt"`)) as unknown as {
      id: string; minutes: number; amountMinor: number; startsAt: string; endsAt: string }[];
    return p;
  });

  if (r.courierUserId) {
    const cur = String(r.currencyCode);
    const money = `${amount.toLocaleString("fr-FR")} ${cur === "XAF" || cur === "XOF" ? "FCFA" : cur}`;
    await notify(db, r.courierUserId, "ride.pause", { fr: `Pause de ${minutes} min demandée par le client`, en: `${minutes}-minute pause asked by the client` },
      { fr: `Ajoutée au prix de la course : ${money}.`, en: `Added to the ride price: ${money}.` }, rideLink(r.id));
  }
  return c.json({ pause }, 201);
});

mobilityRoutes.post("/rides/:id/rate", async (c) => {
  const { ride, role } = await loadRide(c, c.req.param("id"));
  if (role !== "client") throw new ApiError(403, "forbidden");
  const input = await parseBody(c, z.object({ rating: z.number().int().min(1).max(5), comment: z.string().trim().max(1000).optional() }));
  const rows = await c.var.db.execute(sql`UPDATE rides SET rating = ${input.rating}, rating_comment = ${input.comment ?? null}, updated_at = now()
    WHERE id = ${ride.id} AND status = 'completed' AND rating IS NULL RETURNING courier_id AS "courierId"`);
  const row = rows[0] as { courierId: string } | undefined;
  if (!row) throw new ApiError(409, "ride_not_ratable");
  await c.var.db.execute(sql`UPDATE couriers co SET
      rating_avg = s.avg, rating_count = s.n, updated_at = now()
    FROM (SELECT coalesce(avg(rating), 0)::numeric(3,2) AS avg, count(rating)::int AS n FROM rides WHERE courier_id = ${row.courierId}) s
    WHERE co.id = ${row.courierId}`);
  return c.json({ ok: true });
});

/* ------------------------------------------------------------------ */
/* Riders and drivers                                                  */
/* ------------------------------------------------------------------ */

interface CourierRow {
  id: string;
  userId: string;
  cityId: string;
  vehicleType: string;
  vehicleLabel: string;
  plate: string;
  offersFlash: boolean;
  offersGo: boolean;
  verificationStatus: "draft" | "pending" | "in_review" | "approved" | "rejected";
  rideStatus: "active" | "suspended" | "disabled";
  available: boolean;
  activeVehicleId: string | null;
  /** Status of the vehicle in use; null when the driver has none yet. */
  vehicleStatus: VehicleRow["status"] | null;
}

async function ownCourier(c: Ctx): Promise<CourierRow | null> {
  const user = requireUser(c);
  // A suspension with an end date (two complaints upheld) is lifted by itself once its 30 days are over.
  await c.var.db.execute(sql`UPDATE couriers SET ride_status = 'active', suspended_until = NULL, status_reason = NULL, status_changed_at = now(), updated_at = now()
    WHERE user_id = ${user.id} AND ride_status = 'suspended' AND suspended_until IS NOT NULL AND suspended_until <= now()`);
  const [row] = await c.var.db.execute(sql`
    SELECT id, user_id AS "userId", city_id AS "cityId", vehicle_type AS "vehicleType", vehicle_label AS "vehicleLabel", plate,
           offers_flash AS "offersFlash", offers_go AS "offersGo", verification_status AS "verificationStatus",
           ride_status AS "rideStatus", available, active_vehicle_id AS "activeVehicleId",
           (SELECT v.status FROM courier_vehicles v WHERE v.id = couriers.active_vehicle_id) AS "vehicleStatus"
    FROM couriers WHERE user_id = ${user.id}`);
  return (row as unknown as CourierRow) ?? null;
}

/**
 * The partner's own profile. With approved, only an account that may work right now passes:
 * file approved, driving activity neither suspended nor disabled, and no required document expired.
 * No unauthorised driver can therefore go online, see orders or accept one.
 */
async function requireCourier(c: Ctx, approved = false) {
  const courier = await ownCourier(c);
  if (!courier) throw new ApiError(404, "courier_not_found");
  if (approved) {
    if (courier.rideStatus === "disabled") throw new ApiError(403, "courier_disabled");
    if (courier.rideStatus === "suspended") throw new ApiError(403, "courier_suspended");
    if (courier.verificationStatus !== "approved") throw new ApiError(403, "courier_not_verified");
    // Every vehicle is checked by the team: only a validated vehicle can be used for missions.
    if (courier.vehicleStatus !== "approved") throw new ApiError(403, "vehicle_not_approved");
    if ((await expiredDocumentKinds(c.var.db, courier.id)).length) {
      if (courier.available) await c.var.db.execute(sql`UPDATE couriers SET available = false, updated_at = now() WHERE id = ${courier.id}`);
      throw new ApiError(409, "courier_documents_expired");
    }
  }
  return courier;
}

/** Active member found by identifier (AD, PR or UL number, which is also the referral code). */
async function memberByCode(db: Database, code: string) {
  const normal = code.trim().toUpperCase().replace(/\s+/g, "");
  if (!/^[A-Z0-9]{4,12}$/.test(normal)) return null;
  const [row] = (await db.execute(sql`SELECT u.id, u.member_id AS "memberId", u.first_name AS "firstName", u.last_name AS "lastName",
      EXISTS (SELECT 1 FROM couriers co WHERE co.user_id = u.id) AS "isDriver", ${unverifiedWorkerSql} AS unverified
    FROM users u WHERE (u.member_id = ${normal} OR u.referral_code = ${normal}) AND u.status = 'active' LIMIT 1`)) as unknown as {
    id: string; memberId: string; firstName: string; lastName: string; isDriver: boolean; unverified: boolean;
  }[];
  return row ?? null;
}

/**
 * A vehicle waiting for its own check (aliases v and co). The vehicle given with a file not yet approved is left out:
 * it is checked with the account.
 */
const vehicleToCheck = sql`v.status = 'pending' AND NOT (v.id = co.active_vehicle_id AND co.verification_status <> 'approved')`;

/** Statuses an administrator can filter the drivers and riders by. */
const RIDE_STATUS_FILTERS = ["pending", "rejected", "documents_incomplete", "active", "suspended", "disabled"] as const;


mobilityRoutes.get("/courier", async (c) => {
  const user = requireUser(c);
  const db = c.var.db;
  const [me] = (await db.execute(sql`SELECT u.member_id AS "memberId", u.avatar_key AS "avatarKey", u.status,
      (SELECT ru.member_id FROM referrals r JOIN users ru ON ru.id = r.referrer_id WHERE r.referee_id = u.id AND r.program = 'user' LIMIT 1) AS "intermediaryId"
    FROM users u WHERE u.id = ${user.id}`)) as unknown as { memberId: string; avatarKey: string | null; status: string; intermediaryId: string | null }[];
  const found = await ownCourier(c);
  // No profile yet: the person who introduced the account is proposed as the one who recommended the driver.
  if (!found) return c.json({ courier: null, memberId: me.memberId, suggestedReferral: me.intermediaryId });
  let courier = found;
  const subscription = await subscriptionState(db, courier);
  const expired = courier.verificationStatus === "approved" ? await expiredDocumentKinds(db, courier.id) : [];
  const accountStatus = rideAccountStatus({ verificationStatus: courier.verificationStatus, rideStatus: courier.rideStatus, userStatus: me.status });
  // A period that has run out, an expired document or a suspension takes the partner offline.
  if (courier.available && (!canWork(subscription) || expired.length || accountStatus !== "active" || courier.vehicleStatus !== "approved")) {
    await db.execute(sql`UPDATE couriers SET available = false, updated_at = now() WHERE id = ${courier.id}`);
    courier = { ...courier, available: false };
  }
  const [walletRow] = subscription.currencyCode
    ? await db.execute(sql`SELECT (balance_minor + bonus_minor + commission_minor + place_minor)::float8 AS balance FROM wallets WHERE user_id = ${courier.userId} AND currency_code = ${subscription.currencyCode}`)
    : [];
  const history = await db.execute(sql`SELECT id, plan, price_minor::float8 AS "priceMinor", currency_code AS "currencyCode", starts_at AS "startsAt",
      ends_at AS "endsAt", method FROM courier_subscriptions WHERE courier_id = ${courier.id} ORDER BY starts_at DESC LIMIT 12`);
  const [[details], documents, [stats], [active], vehicles] = await Promise.all([
    db.execute(sql`SELECT co.rejection_reason AS "rejectionReason", co.rating_avg::float8 AS "ratingAvg", co.rating_count AS "ratingCount",
                          ci.name AS "cityName", ci.country_code AS "countryCode", co.residence_area AS "residenceArea",
                          co.device_imei AS "deviceImei", co.device_serial AS "deviceSerial",
                          co.status_reason AS "statusReason", co.submitted_at AS "submittedAt", co.verified_at AS "verifiedAt",
                          co.info_request AS "infoRequest", co.info_requested_at AS "infoRequestedAt",
                          coalesce(co.info_request_documents, '{}') AS "infoRequestDocuments",
                          co.suspended_until AS "suspendedUntil", co.explanation_request AS "explanationRequest",
                          co.explanation_requested_at AS "explanationRequestedAt", co.explanation_reply AS "explanationReply",
                          co.explanation_replied_at AS "explanationRepliedAt",
                          ru.member_id AS "recommendedById", CASE WHEN ru.id IS NULL THEN NULL ELSE ru.first_name || ' ' || left(ru.last_name, 1) || '.' END AS "recommendedByName"
                   FROM couriers co JOIN cities ci ON ci.id = co.city_id LEFT JOIN users ru ON ru.id = co.recommended_by WHERE co.id = ${courier.id}`),
    db.execute(sql`SELECT id, kind, file_name AS "fileName", status, review_note AS "reviewNote", created_at AS "createdAt",
                          to_char(expires_at, 'YYYY-MM-DD') AS "expiresAt", vehicle_id AS "vehicleId"
                   FROM courier_documents WHERE courier_id = ${courier.id} ORDER BY created_at DESC`),
    db.execute(sql`SELECT count(*) FILTER (WHERE status = 'completed')::int AS completed,
                          coalesce(sum(price_minor) FILTER (WHERE status = 'completed'), 0)::float8 AS "earnedMinor",
                          coalesce(sum(fee_minor) FILTER (WHERE fee_status = 'due'), 0)::float8 AS "feesDueMinor",
                          coalesce(sum(fee_minor) FILTER (WHERE fee_status = 'paid'), 0)::float8 AS "feesPaidMinor",
                          (SELECT co.currency_code FROM cities ci JOIN countries co ON co.code = ci.country_code WHERE ci.id = ${courier.cityId}) AS "currencyCode"
                   FROM rides WHERE courier_id = ${courier.id}`),
    db.execute(sql`SELECT id FROM rides WHERE courier_id = ${courier.id} AND status IN ('accepted', 'in_progress') ORDER BY accepted_at LIMIT 1`),
    db.execute(sql`SELECT ${vehicleColumns} FROM courier_vehicles v WHERE v.courier_id = ${courier.id} AND v.status <> 'withdrawn'
                   ORDER BY (v.id = ${courier.activeVehicleId}) DESC NULLS LAST, v.created_at`),
  ]);
  return c.json({
    courier: {
      ...courier, ...details, documents, stats, activeRideId: (active as { id: string } | undefined)?.id ?? null,
      memberId: me.memberId, avatarKey: me.avatarKey, accountStatus, expiredDocuments: expired,
      requiredDocuments: REQUIRED_DOCS, expiringDocuments: RIDE_EXPIRING_DOCS,
      vehicles, vehicleDocuments: VEHICLE_DOC_KINDS, requiredVehicleDocuments: VEHICLE_REQUIRED_DOCS, maxVehicles: MAX_VEHICLES,
      subscription: { ...subscription, walletBalanceMinor: Number((walletRow as { balance: number } | undefined)?.balance ?? 0), history },
    },
  });
});

/** The driver's explanation, asked by NOHIVO after two complaints were upheld. One answer per request. */
mobilityRoutes.post("/courier/explanation", async (c) => {
  const courier = await requireCourier(c);
  const { text } = await parseBody(c, z.object({ text: z.string().trim().min(10).max(4000) }));
  const rows = await c.var.db.execute(sql`UPDATE couriers SET explanation_reply = ${text}, explanation_replied_at = now(), updated_at = now()
    WHERE id = ${courier.id} AND explanation_request IS NOT NULL AND explanation_reply IS NULL RETURNING id`);
  if (!rows.length) throw new ApiError(409, "explanation_not_requested");
  await audit(c, "courier.explanation_sent", "courier", courier.id);
  return c.json({ ok: true });
});

/** A vehicle as the driver declares it. The label shown to clients is built from make, model and colour. */
const vehicleSchema = z.object({
  category: z.enum(VEHICLES),
  brand: z.string().trim().min(1).max(60),
  model: z.string().trim().min(1).max(60),
  color: z.string().trim().min(2).max(40),
  // Checked at request time: in a Worker the clock is not running yet when the module loads.
  year: z.number().int().min(1970).refine((y) => y <= new Date().getFullYear() + 1, { message: "year_in_future" }).optional(),
  plate: z.string().trim().min(2).max(20).toUpperCase(),
  seats: z.number().int().min(1).max(60).optional(),
  capacityKg: z.number().int().min(1).max(60_000).optional(),
});
const vehicleLabelOf = (v: { brand: string; model: string; color: string }) => `${v.brand} ${v.model} ${v.color}`.slice(0, 120);

const courierSchema = z
  .object({
    cityId: z.string().uuid(),
    /** First registration: the first vehicle (later ones are added from "Mes véhicules"). Ignored afterwards. */
    vehicleType: z.enum(VEHICLES).optional(),
    vehicleLabel: z.string().trim().min(2).max(120).optional(),
    plate: z.string().trim().min(2).max(20).toUpperCase().optional(),
    offersFlash: z.boolean(),
    offersGo: z.boolean(),
    /** Address or area where the driver lives. */
    residenceArea: z.string().trim().min(2).max(160).optional(),
    /**
     * Identifier of the active member who recommended the driver (first registration only, mandatory).
     * When that member is a driver, they also become the driver's sponsor.
     */
    referralCode: z.string().trim().max(20).optional(),
    /** IMEI and serial number of the phone that carries NOHIVO RIDE (Romaric, 2026-12-16): required at registration. */
    deviceImei: imeiSchema.optional(),
    deviceSerial: serialSchema.optional(),
  })
  .refine((v) => v.offersFlash || v.offersGo, { message: "choose_a_service", path: ["offersFlash"] })
  .refine((v) => !v.offersGo || !v.vehicleType || canCarryPassengers(v.vehicleType), { message: "go_needs_moto_or_car", path: ["offersGo"] });

/**
 * Creates or updates the rider or driver profile, on the existing NOHIVO account: no second account is ever created.
 * The first vehicle is given at registration; vehicles are then added, checked and switched from "Mes véhicules".
 */
mobilityRoutes.put("/courier", async (c) => {
  const user = requireUser(c);
  const input = await parseBody(c, courierSchema);
  const db = c.var.db;
  const city = await db.execute(sql`SELECT 1 FROM cities WHERE id = ${input.cityId} AND active`);
  if (!city.length) throw new ApiError(422, "city_invalid");
  const existing = await ownCourier(c);
  if (!existing) {
    if (!input.vehicleType || !input.vehicleLabel || !input.plate) throw new ApiError(422, "vehicle_required");
    if (!input.residenceArea) throw new ApiError(422, "residence_area_required");
    if (!input.referralCode) throw new ApiError(422, "referral_code_required");
    if (!input.deviceImei || !input.deviceSerial) throw new ApiError(422, "device_required");
    const sponsor = await memberByCode(db, input.referralCode);
    if (!sponsor) throw new ApiError(422, "referral_code_invalid");
    if (sponsor.id === user.id) throw new ApiError(422, "referral_self");
    // A driver who has just signed up cannot recommend anyone before NOHIVO has verified them.
    if (sponsor.unverified) throw new ApiError(422, "referral_code_not_verified");
    await db.transaction(async (tx) => {
      const [created] = (await tx.execute(sql`INSERT INTO couriers (user_id, city_id, vehicle_type, vehicle_label, plate, offers_flash, offers_go, residence_area, recommended_by,
          device_imei, device_serial)
        VALUES (${user.id}, ${input.cityId}, ${input.vehicleType!}, ${input.vehicleLabel!}, ${input.plate!}, ${input.offersFlash}, ${input.offersGo},
                ${input.residenceArea!}, ${sponsor.id}, ${input.deviceImei!}, ${input.deviceSerial!}) RETURNING id`)) as unknown as { id: string }[];
      // The first vehicle is checked with the file: approving the account validates it too.
      const [vehicle] = (await tx.execute(sql`INSERT INTO courier_vehicles (courier_id, category, label, plate)
        VALUES (${created.id}, ${input.vehicleType!}, ${input.vehicleLabel!}, ${input.plate!}) RETURNING id`)) as unknown as { id: string }[];
      await tx.execute(sql`UPDATE couriers SET active_vehicle_id = ${vehicle.id} WHERE id = ${created.id}`);
      // A driver who recommends another driver earns the driver referral commission; one sponsor per driver, ever.
      if (sponsor.isDriver) {
        const linked = await tx.execute(sql`SELECT 1 FROM referrals WHERE program = 'driver' AND referee_id = ${user.id}`);
        if (!linked.length) {
          await linkReferral(tx, { program: "driver", code: sponsor.memberId, refereeId: user.id, ip: c.req.header("cf-connecting-ip") ?? null });
        }
      }
    });
    await ensureReferralCode(db, user.id);
  } else {
    // GO needs a vehicle that carries passengers: the vehicle in use decides.
    if (input.offersGo && !canCarryPassengers(existing.vehicleType)) throw new ApiError(422, "go_needs_moto_or_car");
    await db.execute(sql`UPDATE couriers SET city_id = ${input.cityId}, offers_flash = ${input.offersFlash}, offers_go = ${input.offersGo},
        residence_area = coalesce(${input.residenceArea ?? null}, residence_area),
        device_imei = coalesce(${input.deviceImei ?? null}, device_imei), device_serial = coalesce(${input.deviceSerial ?? null}, device_serial), updated_at = now()
      WHERE id = ${existing.id}`);
  }
  return c.json({ ok: true });
});

/* ---------------- Vehicles ---------------- */

async function ownVehicle(c: Ctx, courierId: string): Promise<VehicleRow> {
  const id = c.req.param("vehicleId");
  if (!id || !z.string().uuid().safeParse(id).success) throw new ApiError(404, "vehicle_not_found");
  const [row] = (await c.var.db.execute(sql`SELECT id, courier_id AS "courierId", category, label, plate, status FROM courier_vehicles
    WHERE id = ${id} AND courier_id = ${courierId} AND status <> 'withdrawn'`)) as unknown as VehicleRow[];
  if (!row) throw new ApiError(404, "vehicle_not_found");
  return row;
}

/** "Mes véhicules": every vehicle of the driver, with its documents. */
mobilityRoutes.get("/courier/vehicles", async (c) => {
  const courier = await requireCourier(c);
  const db = c.var.db;
  const [vehicles, documents] = await Promise.all([
    db.execute(sql`SELECT ${vehicleColumns} FROM courier_vehicles v WHERE v.courier_id = ${courier.id} AND v.status <> 'withdrawn' ORDER BY v.created_at`),
    db.execute(sql`SELECT id, vehicle_id AS "vehicleId", kind, file_name AS "fileName", status, review_note AS "reviewNote", created_at AS "createdAt",
        to_char(expires_at, 'YYYY-MM-DD') AS "expiresAt"
      FROM courier_documents WHERE courier_id = ${courier.id} AND vehicle_id IS NOT NULL ORDER BY created_at DESC`),
  ]);
  return c.json({ vehicles, documents, activeVehicleId: courier.activeVehicleId, required: VEHICLE_REQUIRED_DOCS, kinds: VEHICLE_DOC_KINDS, max: MAX_VEHICLES });
});

/** Adds a vehicle. It stays a draft until its papers are sent, then the team checks it. */
mobilityRoutes.post("/courier/vehicles", async (c) => {
  const courier = await requireCourier(c);
  if (courier.rideStatus !== "active") throw new ApiError(403, courier.rideStatus === "disabled" ? "courier_disabled" : "courier_suspended");
  const input = await parseBody(c, vehicleSchema);
  const db = c.var.db;
  const [count] = (await db.execute(sql`SELECT count(*)::int AS n FROM courier_vehicles WHERE courier_id = ${courier.id} AND status <> 'withdrawn'`)) as unknown as { n: number }[];
  if (count.n >= MAX_VEHICLES) throw new ApiError(422, "too_many_vehicles");
  const taken = await db.execute(sql`SELECT 1 FROM courier_vehicles WHERE courier_id = ${courier.id} AND plate = ${input.plate} AND status <> 'withdrawn'`);
  if (taken.length) throw new ApiError(409, "vehicle_plate_exists");
  const [vehicle] = await db.execute(sql`INSERT INTO courier_vehicles (courier_id, category, brand, model, color, year, label, plate, seats, capacity_kg)
    VALUES (${courier.id}, ${input.category}, ${input.brand}, ${input.model}, ${input.color}, ${input.year ?? null}, ${vehicleLabelOf(input)},
            ${input.plate}, ${input.seats ?? null}, ${input.capacityKg ?? null})
    RETURNING id, category, label, plate, status`);
  await audit(c, "courier.vehicle_added", "courier", courier.id, { vehicleId: (vehicle as { id: string }).id, plate: input.plate, category: input.category });
  return c.json({ vehicle }, 201);
});

/** Corrects a vehicle not yet validated. A validated vehicle cannot be changed: a new one is added instead. */
mobilityRoutes.patch("/courier/vehicles/:vehicleId", async (c) => {
  const courier = await requireCourier(c);
  const vehicle = await ownVehicle(c, courier.id);
  if (vehicle.status !== "draft" && vehicle.status !== "rejected") throw new ApiError(409, "vehicle_locked");
  const input = await parseBody(c, vehicleSchema);
  const taken = await c.var.db.execute(sql`SELECT 1 FROM courier_vehicles WHERE courier_id = ${courier.id} AND plate = ${input.plate}
    AND status <> 'withdrawn' AND id <> ${vehicle.id}`);
  if (taken.length) throw new ApiError(409, "vehicle_plate_exists");
  await c.var.db.execute(sql`UPDATE courier_vehicles SET category = ${input.category}, brand = ${input.brand}, model = ${input.model},
      color = ${input.color}, year = ${input.year ?? null}, label = ${vehicleLabelOf(input)}, plate = ${input.plate}, seats = ${input.seats ?? null},
      capacity_kg = ${input.capacityKg ?? null}, updated_at = now()
    WHERE id = ${vehicle.id}`);
  if (courier.activeVehicleId === vehicle.id) {
    await useVehicle(c.var.db, courier.id, { id: vehicle.id, category: input.category, label: vehicleLabelOf(input), plate: input.plate });
  }
  return c.json({ ok: true });
});

/** Sends a vehicle and its papers to the team. */
mobilityRoutes.post("/courier/vehicles/:vehicleId/submit", async (c) => {
  const courier = await requireCourier(c);
  if (courier.rideStatus !== "active") throw new ApiError(403, courier.rideStatus === "disabled" ? "courier_disabled" : "courier_suspended");
  const vehicle = await ownVehicle(c, courier.id);
  if (vehicle.status !== "draft" && vehicle.status !== "rejected") throw new ApiError(409, "already_submitted");
  const missing = await missingVehicleDocs(c.var.db, vehicle.id);
  if (missing.length) throw new ApiError(422, "vehicle_documents_missing", missing.join(","));
  await c.var.db.execute(sql`UPDATE courier_vehicles SET status = 'pending', submitted_at = now(), review_note = NULL, updated_at = now()
    WHERE id = ${vehicle.id}`);
  await audit(c, "courier.vehicle_submitted", "courier", courier.id, { vehicleId: vehicle.id, plate: vehicle.plate });
  return c.json({ ok: true });
});

/** Chooses the vehicle used for the next missions. Only a validated vehicle, and never during a mission. */
mobilityRoutes.post("/courier/vehicles/:vehicleId/use", async (c) => {
  const courier = await requireCourier(c);
  const vehicle = await ownVehicle(c, courier.id);
  if (courier.activeVehicleId === vehicle.id) return c.json({ ok: true });
  // Before the file is approved, the driver may still choose which vehicle goes with it.
  if (courier.verificationStatus === "approved" && vehicle.status !== "approved") throw new ApiError(409, "vehicle_not_approved");
  const busy = await c.var.db.execute(sql`SELECT 1 FROM rides WHERE courier_id = ${courier.id} AND status IN ('accepted', 'in_progress') LIMIT 1`);
  if (busy.length) throw new ApiError(409, "ride_in_progress");
  if (courier.offersGo && !canCarryPassengers(vehicle.category)) throw new ApiError(409, "vehicle_not_for_go");
  await useVehicle(c.var.db, courier.id, vehicle);
  await audit(c, "courier.vehicle_used", "courier", courier.id, { vehicleId: vehicle.id, plate: vehicle.plate });
  return c.json({ ok: true });
});

/** Withdraws a vehicle the driver no longer uses. It stays in the history; the vehicle in use cannot be withdrawn. */
mobilityRoutes.post("/courier/vehicles/:vehicleId/withdraw", async (c) => {
  const courier = await requireCourier(c);
  const vehicle = await ownVehicle(c, courier.id);
  if (courier.activeVehicleId === vehicle.id) throw new ApiError(409, "vehicle_in_use");
  await c.var.db.execute(sql`UPDATE courier_vehicles SET status = 'withdrawn', updated_at = now() WHERE id = ${vehicle.id}`);
  await audit(c, "courier.vehicle_withdrawn", "courier", courier.id, { vehicleId: vehicle.id, plate: vehicle.plate });
  return c.json({ ok: true });
});

const DOC_TYPES: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "application/pdf": "pdf" };

mobilityRoutes.post("/courier/documents", async (c) => {
  const courier = await requireCourier(c);
  const form = await c.req.formData().catch(() => null);
  const file = form?.get("file");
  if (!file || typeof file === "string") throw new ApiError(422, "file_required");
  const ext = DOC_TYPES[file.type];
  if (!ext) throw new ApiError(422, "file_type_not_allowed");
  if (file.size > 10 * 1024 * 1024) throw new ApiError(422, "file_too_large");
  const kind = z.enum(DOC_KINDS).safeParse(form!.get("kind"));
  if (!kind.success) throw new ApiError(422, "document_kind_invalid");
  // Identity, licence, insurance, registration and inspection carry their expiry date; an expired copy is refused.
  const rawExpiry = String(form!.get("expiresAt") ?? "").trim();
  const expiresAt = rawExpiry ? z.string().regex(/^\d{4}-\d{2}-\d{2}$/).safeParse(rawExpiry) : null;
  if (expiresAt && !expiresAt.success) throw new ApiError(422, "expiry_date_invalid");
  if (expiresAt?.success && expiresAt.data < new Date().toISOString().slice(0, 10)) throw new ApiError(422, "document_expired");
  // Registration, insurance, inspection and photo of a vehicle belong to that vehicle (the one in use when none is named).
  let vehicleId: string | null = null;
  if ((VEHICLE_DOC_KINDS as readonly string[]).includes(kind.data)) {
    const named = String(form!.get("vehicleId") ?? "").trim();
    if (named) {
      if (!z.string().uuid().safeParse(named).success) throw new ApiError(404, "vehicle_not_found");
      const own = await c.var.db.execute(sql`SELECT 1 FROM courier_vehicles WHERE id = ${named} AND courier_id = ${courier.id} AND status <> 'withdrawn'`);
      if (!own.length) throw new ApiError(404, "vehicle_not_found");
      vehicleId = named;
    } else vehicleId = courier.activeVehicleId;
  }
  const count = await c.var.db.execute(sql`SELECT count(*)::int AS n FROM courier_documents WHERE courier_id = ${courier.id}`);
  if (Number((count[0] as { n: number }).n) >= 80) throw new ApiError(422, "too_many_documents");
  const key = `private/couriers/${courier.id}/${randomToken(16)}.${ext}`;
  await putObject(c.env, c.var.db, key, file);
  const [doc] = await c.var.db.execute(sql`INSERT INTO courier_documents (courier_id, kind, object_key, file_name, expires_at, vehicle_id)
    VALUES (${courier.id}, ${kind.data}, ${key}, ${file.name.slice(0, 200) || "document"}, ${expiresAt?.success ? expiresAt.data : null}::date, ${vehicleId})
    RETURNING id, kind, status, to_char(expires_at, 'YYYY-MM-DD') AS "expiresAt", vehicle_id AS "vehicleId"`);
  return c.json({ document: doc }, 201);
});

/** Sends the file to the team for checking. */
mobilityRoutes.post("/courier/submit", async (c) => {
  const courier = await requireCourier(c);
  if (["approved", "pending", "in_review"].includes(courier.verificationStatus)) throw new ApiError(409, "already_submitted");
  if (courier.rideStatus !== "active") throw new ApiError(403, courier.rideStatus === "disabled" ? "courier_disabled" : "courier_suspended");
  const kinds = (await c.var.db.execute(sql`SELECT DISTINCT kind FROM courier_documents WHERE courier_id = ${courier.id} AND status <> 'rejected'`)) as unknown as {
    kind: string;
  }[];
  const have = new Set(kinds.map((k) => k.kind));
  if (!REQUIRED_DOCS.every((k) => have.has(k))) throw new ApiError(422, "courier_documents_missing");
  await c.var.db.execute(sql`UPDATE couriers SET verification_status = 'pending', rejection_reason = NULL, submitted_at = now(),
      info_request = NULL, info_requested_at = NULL, info_request_documents = NULL, updated_at = now() WHERE id = ${courier.id}`);
  // The vehicle in use goes with the file.
  await c.var.db.execute(sql`UPDATE courier_vehicles SET status = 'pending', submitted_at = now(), review_note = NULL, updated_at = now()
    WHERE id = ${courier.activeVehicleId} AND status IN ('draft', 'rejected')`);
  await audit(c, "courier.submitted", "courier", courier.id);
  return c.json({ ok: true });
});

/** The partner pays the next 30-day period from their NOHIVO wallet. */
mobilityRoutes.post("/courier/subscription", async (c) => {
  const user = requireUser(c);
  const courier = await requireCourier(c, true);
  const sub = await addSubscription(c.var.db, courier, "wallet", user.id);
  await audit(c, "courier_subscription.paid", "courier", courier.id, { method: "wallet", endsAt: sub.endsAt });
  return c.json({ subscription: sub }, 201);
});

/**
 * "Mes chauffeurs parrainés": the partner's code and their direct referees only, with the commission each one generated.
 * Referees of referees are never shown.
 */
mobilityRoutes.get("/courier/referrals", async (c) => {
  const courier = await requireCourier(c);
  const db = c.var.db;
  const code = await ensureReferralCode(db, courier.userId);
  const [own] = (await db.execute(sql`SELECT NOT ${unverifiedWorkerSql} AS active FROM users u WHERE u.id = ${courier.userId}`)) as unknown as { active: boolean }[];
  const referees = await db.execute(sql`
    SELECT r.id, u.first_name || ' ' || u.last_name AS name, u.referral_code AS "partnerCode", co.id AS "partnerId",
           r.created_at AS "joinedAt", co.verification_status AS verification,
           CASE WHEN u.status <> 'active' THEN 'suspended'
                WHEN co.available THEN 'online'
                WHEN EXISTS (SELECT 1 FROM rides x WHERE x.courier_id = co.id AND x.completed_at > now() - interval '30 days') THEN 'active'
                ELSE 'inactive' END AS activity,
           coalesce((SELECT sum(rr.amount_minor) FROM referral_rewards rr WHERE rr.referral_id = r.id AND rr.status = 'available'), 0)::float8 AS "earnedMinor",
           coalesce((SELECT sum(rr.amount_minor) FROM referral_rewards rr WHERE rr.referral_id = r.id AND rr.status IN ('pending', 'review')), 0)::float8 AS "pendingMinor",
           (SELECT rr.currency_code FROM referral_rewards rr WHERE rr.referral_id = r.id LIMIT 1) AS currency
    FROM referrals r JOIN users u ON u.id = r.referee_id LEFT JOIN couriers co ON co.user_id = u.id
    WHERE r.program = 'driver' AND r.referrer_id = ${courier.userId}
    ORDER BY r.created_at DESC`);
  const [country] = (await db.execute(sql`SELECT co.currency_code AS currency FROM cities ci JOIN countries co ON co.code = ci.country_code
    WHERE ci.id = ${courier.cityId}`)) as unknown as { currency: string }[];
  return c.json({ code, codeActive: !!own?.active, rateBp: 500, currency: country?.currency ?? null, referees });
});

mobilityRoutes.post("/courier/availability", async (c) => {
  const courier = await requireCourier(c, true);
  const { available } = await parseBody(c, z.object({ available: z.boolean() }));
  if (available && !canWork(await subscriptionState(c.var.db, courier))) throw new ApiError(409, "subscription_required");
  await c.var.db.execute(sql`UPDATE couriers SET available = ${available}, updated_at = now() WHERE id = ${courier.id}`);
  return c.json({ ok: true });
});

/** Position of a partner who is online, sent by NOHIVO RIDE about once a minute, to alert the nearest for new orders. */
/** Faster than this between two positions is not a vehicle in a city: the point is ignored (GPS jump or forged position). */
const MAX_SPEED_KMH = 250;

mobilityRoutes.post("/courier/position", async (c) => {
  const courier = await requireCourier(c, true);
  const p = await parseBody(c, point);
  if (p.lat === 0 && p.lng === 0) return c.json({ ok: true, ignored: "invalid" });
  const [prev] = (await c.var.db.execute(sql`SELECT last_lat::float8 AS lat, last_lng::float8 AS lng,
      extract(epoch FROM now() - located_at)::float8 AS seconds
    FROM couriers WHERE id = ${courier.id} AND located_at IS NOT NULL`)) as unknown as { lat: number; lng: number; seconds: number }[];
  if (prev && prev.seconds > 0 && prev.seconds < 120) {
    const kmh = (haversineM(prev, p) / 1000) / (prev.seconds / 3600);
    if (kmh > MAX_SPEED_KMH) return c.json({ ok: true, ignored: "jump" });
  }
  await c.var.db.execute(sql`UPDATE couriers SET last_lat = ${p.lat}, last_lng = ${p.lng}, located_at = now() WHERE id = ${courier.id}`);
  await trackApproach(c.var.db, courier.id, p);
  return c.json({ ok: true });
});

/**
 * Km really driven towards the client since acceptance (Romaric, 2026-12-20: the client who cancels pays them), and
 * the last time the partner moved, for the excessive delay. Points faster than 120 km/h are not counted.
 */
async function trackApproach(db: Database, courierId: string, p: { lat: number; lng: number }) {
  const [r] = (await db.execute(sql`SELECT id, approach_last_lat AS "lastLat", approach_last_lng AS "lastLng",
      extract(epoch FROM now() - approach_last_at)::float8 AS seconds, approach_still_lat AS "stillLat", approach_still_lng AS "stillLng"
    FROM rides WHERE courier_id = ${courierId} AND status = 'accepted' LIMIT 1`)) as unknown as {
    id: string; lastLat: number | null; lastLng: number | null; seconds: number | null; stillLat: number | null; stillLng: number | null }[];
  if (!r) return;
  let add = 0;
  if (r.lastLat != null && r.lastLng != null && r.seconds != null && r.seconds > 0) {
    const d = metres({ lat: Number(r.lastLat), lng: Number(r.lastLng) }, p);
    if ((d / 1000) / (r.seconds / 3600) <= APPROACH_MAX_KMH) add = Math.round(d);
  }
  const moved = r.stillLat == null || r.stillLng == null || metres({ lat: Number(r.stillLat), lng: Number(r.stillLng) }, p) > MOVED_M;
  await db.execute(sql`UPDATE rides SET approach_m = approach_m + ${add}::int, approach_last_lat = ${p.lat}, approach_last_lng = ${p.lng}, approach_last_at = now(),
      ${moved ? sql`approach_still_lat = ${p.lat}, approach_still_lng = ${p.lng}, approach_still_at = now(),` : sql``} updated_at = updated_at
    WHERE id = ${r.id} AND status = 'accepted'`);
}

/** Orders waiting for a rider or driver, in the partner's city, for their vehicle and services. */
mobilityRoutes.get("/courier/offers", async (c) => {
  const courier = await requireCourier(c, true);
  if (!canWork(await subscriptionState(c.var.db, courier))) throw new ApiError(409, "subscription_required");
  const services = [courier.offersFlash ? "flash" : null, courier.offersGo ? "go" : null].filter(Boolean) as string[];
  const rows = await c.var.db.execute(sql`
    SELECT r.id, r.service, r.vehicle_type AS "vehicleType", r.pickup_address AS "pickupAddress", r.dropoff_address AS "dropoffAddress",
           r.pickup_lat::float8 AS "pickupLat", r.pickup_lng::float8 AS "pickupLng", r.dropoff_lat::float8 AS "dropoffLat", r.dropoff_lng::float8 AS "dropoffLng",
           r.distance_m AS "distanceM", r.price_minor::float8 AS "priceMinor", r.fee_minor::float8 AS "feeMinor", r.currency_code AS "currencyCode",
           r.scheduled_at AS "scheduledAt", r.passengers, r.package_description AS "packageDescription", r.note, r.created_at AS "createdAt",
           r.billing, r.hours
    FROM rides r
    WHERE r.status = 'requested' AND r.city_id = ${courier.cityId} AND r.vehicle_type = ${courier.vehicleType}::vehicle_type
      AND r.service::text IN (${sql.join(services.map((s) => sql`${s}`), sql`, `)})
      AND r.client_id <> ${courier.userId}
      AND (r.scheduled_at IS NULL OR r.scheduled_at < now() + interval '1 day')
      AND r.created_at > now() - interval '2 days'
    ORDER BY coalesce(r.scheduled_at, r.created_at) ASC LIMIT 50`);
  return c.json({ offers: rows });
});

mobilityRoutes.get("/courier/rides", async (c) => {
  const courier = await requireCourier(c);
  const rows = await c.var.db.execute(sql`
    SELECT ${RIDE_COLUMNS}, r.fee_minor::float8 AS "feeMinor", r.fee_status AS "feeStatus"
    FROM rides r JOIN cities ci ON ci.id = r.city_id
    WHERE r.courier_id = ${courier.id} ORDER BY r.created_at DESC LIMIT 100`);
  return c.json({ rides: rows });
});

mobilityRoutes.post("/rides/:id/accept", async (c) => {
  const courier = await requireCourier(c, true);
  if (!courier.available) throw new ApiError(409, "courier_offline");
  if (!canWork(await subscriptionState(c.var.db, courier))) throw new ApiError(409, "subscription_required");
  const id = c.req.param("id");
  if (!z.string().uuid().safeParse(id).success) throw new ApiError(404, "ride_not_found");
  const db = c.var.db;
  const busy = await db.execute(sql`SELECT 1 FROM rides WHERE courier_id = ${courier.id} AND status IN ('accepted', 'in_progress') LIMIT 1`);
  if (busy.length) throw new ApiError(409, "courier_busy");
  // Atomic: only the first partner to accept gets the ride.
  const rows = await db.execute(sql`UPDATE rides SET status = 'accepted', courier_id = ${courier.id}, accepted_at = now(), updated_at = now()
    WHERE id = ${id} AND status = 'requested' AND city_id = ${courier.cityId} AND vehicle_type = ${courier.vehicleType}::vehicle_type
      AND client_id <> ${courier.userId}
      AND ((service = 'flash' AND ${courier.offersFlash}) OR (service = 'go' AND ${courier.offersGo}))
    RETURNING id, client_id AS "clientId", service`);
  const ride = rows[0] as { id: string; clientId: string; service: string } | undefined;
  if (!ride) throw new ApiError(409, "ride_already_taken");
  // Start of the approach: estimated time from the partner's recent position, distance counted from there.
  const [pos] = (await db.execute(sql`SELECT co.last_lat::float8 AS lat, co.last_lng::float8 AS lng, r.pickup_lat::float8 AS "pickupLat", r.pickup_lng::float8 AS "pickupLng"
    FROM couriers co, rides r WHERE co.id = ${courier.id} AND r.id = ${ride.id}
      AND co.located_at > now() - make_interval(mins => ${FRESH_POSITION_MINUTES})`)) as unknown as { lat: number; lng: number; pickupLat: number; pickupLng: number }[];
  const [pk] = pos ? [pos] : ((await db.execute(sql`SELECT pickup_lat::float8 AS "pickupLat", pickup_lng::float8 AS "pickupLng" FROM rides WHERE id = ${ride.id}`)) as unknown as { pickupLat: number; pickupLng: number }[]);
  const here = pos && pos.lat != null ? { lat: Number(pos.lat), lng: Number(pos.lng) } : null;
  await db.execute(sql`UPDATE rides SET approach_m = 0, approach_eta_s = ${approachEta(here, { lat: Number(pk.pickupLat), lng: Number(pk.pickupLng) })},
      approach_last_lat = ${here?.lat ?? null}, approach_last_lng = ${here?.lng ?? null}, approach_last_at = ${here ? sql`now()` : null},
      approach_still_lat = ${here?.lat ?? null}, approach_still_lng = ${here?.lng ?? null}, approach_still_at = now()
    WHERE id = ${ride.id}`);
  await notify(db, ride.clientId, "ride.accepted",
    ride.service === "flash" ? { fr: "Un livreur a accepté votre livraison", en: "A rider accepted your delivery" } : { fr: "Un chauffeur a accepté votre course", en: "A driver accepted your ride" },
    null, rideLink(ride.id));
  return c.json({ ok: true });
});

mobilityRoutes.post("/rides/:id/start", async (c) => {
  const { ride, role } = await loadRide(c, c.req.param("id"));
  if (role !== "courier") throw new ApiError(403, "forbidden");
  const rows = await c.var.db.execute(sql`UPDATE rides SET status = 'in_progress', started_at = now(), updated_at = now()
    WHERE id = ${ride.id} AND status = 'accepted' RETURNING id`);
  if (!rows.length) throw new ApiError(409, "ride_status_invalid");
  await onDeliveryRide(c.var.db, ride.id, "started");
  await notify(c.var.db, ride.clientId, "ride.started",
    ride.service === "flash" ? { fr: "Votre colis est en route", en: "Your parcel is on its way" } : { fr: "Votre course a commencé", en: "Your ride has started" },
    null, rideLink(ride.id));
  return c.json({ ok: true });
});

mobilityRoutes.post("/rides/:id/complete", async (c) => {
  const { ride, role } = await loadRide(c, c.req.param("id"));
  if (role !== "courier") throw new ApiError(403, "forbidden");
  const { code } = await parseBody(c, z.object({ code: z.string().trim().max(6).optional() }));
  if (ride.service === "flash" && ride.deliveryCode && code !== ride.deliveryCode) throw new ApiError(422, "delivery_code_invalid");
  const done = await c.var.db.transaction(async (tx) => {
    const rows = await tx.execute(sql`UPDATE rides SET status = 'completed', completed_at = now(),
        fee_status = CASE WHEN fee_minor > 0 THEN 'due'::commission_status ELSE 'waived'::commission_status END, updated_at = now()
      WHERE id = ${ride.id} AND status = 'in_progress' RETURNING id`);
    if (!rows.length) return false;
    // Paid with the wallet: the client is asked to confirm the payment before anything is split.
    await tx.execute(sql`UPDATE rides SET payment_requested_at = now(), payment_request_count = 1
      WHERE id = ${ride.id} AND payment_method = 'wallet' AND payment_state IN ('held', 'unpaid')`);
    return true;
  });
  if (!done) throw new ApiError(409, "ride_status_invalid");
  await onDeliveryRide(c.var.db, ride.id, "completed");
  if (ride.paymentMethod === "wallet" && (ride.paymentState === "held" || ride.paymentState === "unpaid")) {
    await askClientToPay(c, ride);
  } else {
    await notify(c.var.db, ride.clientId, "ride.completed",
      ride.service === "flash" ? { fr: "Colis livré", en: "Parcel delivered" } : { fr: "Course terminée", en: "Ride completed" },
      { fr: "Vous pouvez noter votre chauffeur ou livreur.", en: "You can now rate your driver or courier." }, rideLink(ride.id));
  }
  return c.json({ ok: true });
});

/* ------------------------------------------------------------------ */
/* Payment confirmation by the client                                  */
/* ------------------------------------------------------------------ */

/** Asks the client, in the app and by push, to confirm the payment of a completed wallet ride. */
async function askClientToPay(c: Ctx, ride: RideAccess["ride"]) {
  const cur = String(ride.currencyCode);
  const amount = `${Number(ride.priceMinor).toLocaleString("fr-FR")} ${cur === "XAF" || cur === "XOF" ? "FCFA" : cur}`;
  const held = ride.paymentState === "held";
  const title = held ? { fr: "Confirmez le paiement", en: "Confirm the payment" } : { fr: "Payez la course", en: "Pay for the ride" };
  const body = held
    ? { fr: `${serviceName(ride.service)} terminée : ${amount}. Touchez pour confirmer.`, en: `${serviceName(ride.service)} completed: ${amount}. Tap to confirm.` }
    : { fr: `${serviceName(ride.service)} terminée : ${amount}. Touchez pour payer.`, en: `${serviceName(ride.service)} completed: ${amount}. Tap to pay.` };
  await notify(c.var.db, ride.clientId, "ride.payment_request", title, body, rideLink(ride.id));
  await sendPushToUser(c.env, c.var.db, ride.clientId, { kind: "notice", title: title.fr, body: body.fr, tag: `pay-${ride.id}`, url: rideLink(ride.id) },
    { ttl: 3600, urgency: "high" }).catch(() => 0);
}

/**
 * The conversation between the client and the driver or courier of a ride (Romaric, 2026-12-21 : « sauf avec un
 * Chaufeur, ou un Livreur, et même possibilité d'appeler via l'application… Sauf quand il a déjà pris la course »).
 * Opened once the ride is taken; after the end it can only be read.
 */
mobilityRoutes.post("/rides/:id/conversation", async (c) => {
  const { ride } = await loadRide(c, c.req.param("id"));
  if (!ride.courierUserId) throw new ApiError(409, "conversation_closed");
  const db = c.var.db;
  const existing = await db.execute(sql`SELECT id FROM conversations WHERE ride_id = ${ride.id} AND partner_user_id = ${ride.courierUserId}`);
  if (existing.length) return c.json({ conversation: existing[0] });
  if (!["accepted", "in_progress"].includes(String(ride.status))) throw new ApiError(409, "conversation_closed");
  const rows = await db.execute(sql`INSERT INTO conversations (client_id, ride_id, partner_user_id)
    VALUES (${ride.clientId}, ${ride.id}, ${ride.courierUserId})
    ON CONFLICT (ride_id, partner_user_id) WHERE ride_id IS NOT NULL DO UPDATE SET last_message_at = conversations.last_message_at RETURNING id`);
  return c.json({ conversation: rows[0] });
});

/** The client confirms the amount: the payment becomes final and is split between the four wallets. */
mobilityRoutes.post("/rides/:id/confirm-payment", async (c) => {
  const user = requireUser(c);
  const { ride, role } = await loadRide(c, c.req.param("id"));
  if (role !== "client") throw new ApiError(403, "forbidden");
  const st = await c.var.db.transaction((tx) => settleRide(tx, ride.id, user.id));
  if (!st) throw new ApiError(409, "payment_not_awaiting_confirmation");
  await notify(c.var.db, st.proUserId, "ride.payment_confirmed", { fr: "Paiement confirmé par le client", en: "Payment confirmed by the client" },
    { fr: `Votre part est disponible dans votre portefeuille (${st.reference}).`, en: `Your share is available in your wallet (${st.reference}).` }, "/portefeuille");
  return c.json({ settlement: { reference: st.reference, totalMinor: st.totalMinor, bonusMinor: st.clientMinor, currency: st.currency } });
});

/**
 * The client pays a completed ride (Romaric, 2026-12-20 : « un doit s'afficher chez le client demandant de payer la
 * course, il va toucher, le compte du Chaufeur sera crédité »). With Mobile Money the app first tops up the wallet with
 * the price, then calls this; the price is taken from the wallet and split at once (partner, NOHIVO, bonuses).
 */
mobilityRoutes.post("/rides/:id/pay", async (c) => {
  const user = requireUser(c);
  const { ride, role } = await loadRide(c, c.req.param("id"));
  if (role !== "client") throw new ApiError(403, "forbidden");
  const st = await c.var.db.transaction((tx) => payDueRide(tx, ride.id, user.id));
  if (!st) {
    // A Mobile Money top-up may already have settled it (settleDuesFromWallet): the client sees it paid.
    const done = await c.var.db.execute(sql`SELECT 1 FROM rides WHERE id = ${ride.id} AND payment_state = 'paid'`);
    if (done.length) return c.json({ alreadyPaid: true });
    throw new ApiError(409, "payment_not_awaiting_confirmation");
  }
  await notify(c.var.db, st.proUserId, "ride.payment_confirmed", { fr: "Course payée par le client", en: "Ride paid by the client" },
    { fr: `Votre part est disponible dans votre portefeuille (${st.reference}).`, en: `Your share is available in your wallet (${st.reference}).` }, "/portefeuille");
  return c.json({ settlement: { reference: st.reference, totalMinor: st.totalMinor, bonusMinor: st.clientMinor, currency: st.currency } });
});

/** The client pays the cancellation fee of a ride cancelled while the partner came; the partner is paid at once. */
mobilityRoutes.post("/rides/:id/pay-fee", async (c) => {
  const user = requireUser(c);
  const { ride, role } = await loadRide(c, c.req.param("id"));
  if (role !== "client") throw new ApiError(403, "forbidden");
  const db = c.var.db;
  const out = await db.transaction((tx) => payCancelFee(tx, ride.id, user.id));
  if (!out) {
    const done = await db.execute(sql`SELECT 1 FROM rides WHERE id = ${ride.id} AND payment_state = 'fee_paid'`);
    if (done.length) return c.json({ ok: true, alreadyPaid: true });
    throw new ApiError(409, "cancel_fee_not_due");
  }
  if (out.courierUserId && out.fee > 0) {
    const money = `${out.fee.toLocaleString("fr-FR")} ${out.currency === "XAF" || out.currency === "XOF" ? "FCFA" : out.currency}`;
    await notify(db, out.courierUserId, "ride.payment_confirmed", { fr: "Frais d'annulation payés", en: "Cancellation fee paid" },
      { fr: `${money} vous sont versés.`, en: `${money} paid to you.` }, "/portefeuille");
  }
  return c.json({ ok: true, feeMinor: out.fee });
});

/** Rides and cancellation fees the client still has to pay (shown before a new order). */
mobilityRoutes.get("/payments-due", async (c) => {
  const user = requireUser(c);
  return c.json({ due: await paymentsDue(c.var.db, user.id) });
});

/** The client does not confirm (wrong amount, mistake...): the money stays held, the professional is told. */
mobilityRoutes.post("/rides/:id/decline-payment", async (c) => {
  const { ride, role } = await loadRide(c, c.req.param("id"));
  if (role !== "client") throw new ApiError(403, "forbidden");
  const { reason } = await parseBody(c, z.object({ reason: z.string().trim().max(255).optional() }));
  const rows = await c.var.db.execute(sql`UPDATE rides SET payment_declined_at = now(), payment_decline_reason = ${reason ?? null}, updated_at = now()
    WHERE id = ${ride.id} AND payment_method = 'wallet' AND payment_state IN ('held', 'unpaid') AND status = 'completed' RETURNING id`);
  if (!rows.length) throw new ApiError(409, "payment_not_awaiting_confirmation");
  if (ride.courierUserId) {
    await notify(c.var.db, ride.courierUserId, "ride.payment_declined", { fr: "Paiement non confirmé par le client", en: "Payment not confirmed by the client" },
      { fr: reason ? `Motif : ${reason}. Vous pouvez redemander le paiement.` : "Vous pouvez redemander le paiement.", en: "You can request the payment again." },
      rideLink(ride.id));
  }
  return c.json({ ok: true });
});

/** The professional asks again: the request reappears for the client until they confirm (at most once a minute). */
mobilityRoutes.post("/rides/:id/request-payment", async (c) => {
  const { ride, role } = await loadRide(c, c.req.param("id"));
  if (role !== "courier") throw new ApiError(403, "forbidden");
  const rows = await c.var.db.execute(sql`UPDATE rides SET payment_requested_at = now(), payment_request_count = payment_request_count + 1,
      payment_declined_at = NULL, payment_decline_reason = NULL, updated_at = now()
    WHERE id = ${ride.id} AND payment_method = 'wallet' AND payment_state IN ('held', 'unpaid') AND status = 'completed'
      AND (payment_requested_at IS NULL OR payment_requested_at < now() - interval '1 minute')
    RETURNING id`);
  if (!rows.length) {
    if ((ride.paymentState === "held" || ride.paymentState === "unpaid") && ride.status === "completed") throw new ApiError(429, "payment_request_too_soon");
    throw new ApiError(409, "payment_not_awaiting_confirmation");
  }
  await askClientToPay(c, ride);
  return c.json({ ok: true });
});

/* ---------------- Payment disputes ---------------- */

const EVIDENCE_TYPES: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "application/pdf": "pdf" };

/**
 * Either side reports a payment disagreement (the client says they paid, the professional disputes it, or the reverse).
 * Multipart form: reason, and up to 3 files (photos, screenshots, receipts) kept privately as evidence.
 */
mobilityRoutes.post("/rides/:id/disputes", async (c) => {
  const user = requireUser(c);
  const { ride, role } = await loadRide(c, c.req.param("id"));
  if (ride.status !== "completed") throw new ApiError(409, "ride_status_invalid");
  const form = await c.req.formData().catch(() => null);
  const reason = String(form?.get("reason") ?? "").trim();
  if (reason.length < 5 || reason.length > 2000) throw new ApiError(422, "reason_required");
  const files = (form?.getAll("files") ?? []).filter((f): f is File => typeof f !== "string").slice(0, 3);
  for (const f of files) {
    if (!EVIDENCE_TYPES[f.type]) throw new ApiError(422, "file_type_not_allowed");
    if (f.size > 8 * 1024 * 1024) throw new ApiError(422, "file_too_large");
  }
  const db = c.var.db;
  const rows = await db.execute(sql`INSERT INTO ride_disputes (ride_id, opened_by, opener_role, reason)
    VALUES (${ride.id}, ${user.id}, ${role}, ${reason}) ON CONFLICT DO NOTHING RETURNING id, reference`);
  const d = rows[0] as { id: string; reference: string } | undefined;
  if (!d) throw new ApiError(409, "dispute_already_open");
  for (const f of files) {
    const key = `private/disputes/${d.id}/${randomToken(16)}.${EVIDENCE_TYPES[f.type]}`;
    await putObject(c.env, db, key, f);
    await db.execute(sql`INSERT INTO ride_dispute_files (dispute_id, object_key, file_name, uploaded_by)
      VALUES (${d.id}, ${key}, ${f.name.slice(0, 200) || "piece"}, ${user.id})`);
  }
  const other = role === "client" ? ride.courierUserId : ride.clientId;
  if (other) {
    await notify(db, other, "ride.dispute", { fr: `Litige ouvert (${d.reference})`, en: `Dispute opened (${d.reference})` },
      { fr: "L'équipe NOHIVO examine la situation.", en: "The NOHIVO team is looking into it." }, rideLink(ride.id));
  }
  return c.json({ dispute: d }, 201);
});


/* ---------------- Reviews and complaints ---------------- */

/** Latest reviews of the professional of a ride (for the client of that ride, and for the professional). */
mobilityRoutes.get("/rides/:id/reviews", async (c) => {
  const { ride } = await loadRide(c, c.req.param("id"));
  if (!ride.courierId) return c.json({ reviews: [] });
  const rows = await c.var.db.execute(sql`SELECT r.rating, r.rating_comment AS comment, r.completed_at AS "completedAt", r.service,
      u.first_name || ' ' || left(u.last_name, 1) || '.' AS author
    FROM rides r JOIN users u ON u.id = r.client_id
    WHERE r.courier_id = ${ride.courierId} AND r.rating IS NOT NULL ORDER BY r.completed_at DESC LIMIT 20`);
  return c.json({ reviews: rows });
});

const COMPLAINT_REASONS = ["behaviour", "fraud", "price", "driving", "harassment", "safety", "refusal", "other"] as const;

/** The ten categories of the NOHIVO RIDE report form, and the former reason each one is filed under. */
const REPORT_CATEGORIES: Record<string, (typeof COMPLAINT_REASONS)[number]> = {
  behaviour: "behaviour", vehicle: "other", driving: "driving", pickup: "refusal", trip: "other",
  payment: "price", safety: "safety", lost_items: "other", service: "other", other: "other",
};
const REPORT_URGENCY = ["normal", "important", "urgent"] as const;
const VIDEO_TYPES: Record<string, string> = { "video/mp4": "mp4", "video/quicktime": "mov", "video/webm": "webm", "video/3gpp": "3gp" };
/** Videos are kept in the database until R2 storage is switched on: a short clip only. */
const MAX_VIDEO_BYTES = 15 * 1024 * 1024;

/**
 * NOHIVO RIDE report form: the client of a ride reports the driver to NOHIVO (multipart: category, motif, urgency,
 * optional comment, up to 3 photos or documents and one short video, anonymous towards the driver, request to be contacted).
 * One per ride. Nothing happens to the driver until NOHIVO has checked it.
 */
mobilityRoutes.post("/rides/:id/complaints", async (c) => {
  const user = requireUser(c);
  const { ride, role } = await loadRide(c, c.req.param("id"));
  if (role !== "client") throw new ApiError(403, "forbidden");
  if (!ride.courierId || (ride.status !== "completed" && ride.status !== "cancelled" && ride.status !== "in_progress")) throw new ApiError(409, "ride_status_invalid");
  const form = await c.req.formData().catch(() => null);
  const category = String(form?.get("category") ?? "");
  const motif = String(form?.get("motif") ?? "");
  // Earlier versions of the app send a reason only: it stays accepted.
  const legacy = z.enum(COMPLAINT_REASONS).safeParse(form?.get("reason"));
  if (!REPORT_CATEGORIES[category] && !legacy.success) throw new ApiError(422, "complaint_reason_invalid");
  if (REPORT_CATEGORIES[category] && !/^[a-z_]{2,60}$/.test(motif)) throw new ApiError(422, "complaint_reason_invalid");
  const reason = REPORT_CATEGORIES[category] ?? (legacy.success ? legacy.data : "other");
  const urgency = z.enum(REPORT_URGENCY).catch("normal").parse(form?.get("urgency"));
  const anonymous = form?.get("anonymous") === "true";
  const contactRequested = form?.get("contact") === "true";
  const description = String(form?.get("description") ?? "").trim();
  if (description.length > 4000) throw new ApiError(422, "description_too_long");
  const all = (form?.getAll("files") ?? []).filter((f): f is File => typeof f !== "string");
  const videos = all.filter((f) => VIDEO_TYPES[f.type]).slice(0, 1);
  const files = all.filter((f) => !VIDEO_TYPES[f.type]).slice(0, 3);
  for (const f of files) {
    if (!EVIDENCE_TYPES[f.type]) throw new ApiError(422, "file_type_not_allowed");
    if (f.size > 8 * 1024 * 1024) throw new ApiError(422, "file_too_large");
  }
  for (const v of videos) if (v.size > MAX_VIDEO_BYTES) throw new ApiError(422, "video_too_large");
  const db = c.var.db;
  const rows = await db.execute(sql`INSERT INTO pro_complaints (ride_id, client_id, courier_id, reason, description, category, motif, urgency, anonymous, contact_requested)
    VALUES (${ride.id}, ${user.id}, ${ride.courierId}, ${reason}, ${description}, ${REPORT_CATEGORIES[category] ? category : null},
      ${REPORT_CATEGORIES[category] ? motif : null}, ${urgency}, ${anonymous}, ${contactRequested})
    ON CONFLICT (ride_id, client_id) DO NOTHING RETURNING id, reference, status, created_at AS "createdAt"`);
  const complaint = rows[0] as { id: string; reference: string } | undefined;
  if (!complaint) throw new ApiError(409, "complaint_already_sent");
  await db.execute(sql`INSERT INTO pro_complaint_events (complaint_id, actor_id, status, note) VALUES (${complaint.id}, ${user.id}, 'received', NULL)`);
  for (const f of [...files, ...videos]) {
    const key = `private/complaints/${complaint.id}/${randomToken(16)}.${EVIDENCE_TYPES[f.type] ?? VIDEO_TYPES[f.type]}`;
    await putObject(c.env, db, key, f);
    await db.execute(sql`INSERT INTO pro_complaint_files (complaint_id, object_key, file_name) VALUES (${complaint.id}, ${key}, ${f.name.slice(0, 200) || "piece"})`);
  }
  await notify(db, user.id, "complaint.received", { fr: `Signalement reçu (${complaint.reference})`, en: `Report received (${complaint.reference})` },
    { fr: "L'équipe NOHIVO l'examine et vous répondra ici.", en: "The NOHIVO team will review it and reply here." }, "/mes-plaintes");
  await alertAdmins(c, ride.courierId);
  return c.json({ complaint }, 201);
});

/** The client's complaints and their follow-up. */
mobilityRoutes.get("/complaints", async (c) => {
  const user = requireUser(c);
  const rows = await c.var.db.execute(sql`SELECT p.id, p.reference, p.reason, p.category, p.motif, p.description, p.status, p.response, p.created_at AS "createdAt",
      p.updated_at AS "updatedAt", p.ride_id AS "rideId", r.service, u.first_name || ' ' || left(u.last_name, 1) || '.' AS "proName"
    FROM pro_complaints p JOIN rides r ON r.id = p.ride_id JOIN couriers co ON co.id = p.courier_id JOIN users u ON u.id = co.user_id
    WHERE p.client_id = ${user.id} ORDER BY p.created_at DESC LIMIT 100`);
  return c.json({ complaints: rows });
});

/* ------------------------------------------------------------------ */
/* Administration (mounted under /admin/mobility)                      */
/* ------------------------------------------------------------------ */

/** Drivers and riders by account status (one of the six NOHIVO RIDE statuses), or every one; search by name, e-mail, phone or identifier. */
mobilityAdminRoutes.get("/couriers", async (c) => {
  requirePermission(c, "pros.verify", "ride.manage");
  const { status, q } = parseQuery(c, z.object({
    status: z.enum([...RIDE_STATUS_FILTERS, "vehicles", "flagged", "approved", "draft", "all"]).default("pending"),
    q: z.string().trim().max(80).optional(),
  }));
  // "approved" and "draft" are the names used before NOHIVO RIDE.
  const wanted = status === "approved" ? "active" : status === "draft" ? "documents_incomplete" : status;
  const filters = [sql`TRUE`];
  if (wanted === "vehicles") filters.push(sql`EXISTS (SELECT 1 FROM courier_vehicles v WHERE v.courier_id = co.id AND ${vehicleToCheck})`);
  else if (wanted === "flagged") filters.push(sql`${reportsInAlertSql} >= ${REPORTS_BEFORE_ALERT}`);
  else if (wanted !== "all") filters.push(sql`${rideAccountStatusSql} = ${wanted}`);
  filters.push(inAdminZone(c, sql`u.country_code`, sql`u.city_id`));
  if (q) {
    const term = `%${q}%`;
    filters.push(sql`(u.member_id ILIKE ${term} OR u.email ILIKE ${term} OR u.phone ILIKE ${term} OR co.plate ILIKE ${term}
      OR (u.first_name || ' ' || u.last_name) ILIKE ${term})`);
  }
  const rows = await c.var.db.execute(sql`
    SELECT co.id, co.vehicle_type AS "vehicleType", co.vehicle_label AS "vehicleLabel", co.plate, co.offers_flash AS "offersFlash",
           co.offers_go AS "offersGo", co.verification_status AS "verificationStatus", ${rideAccountStatusSql} AS status,
           co.available, co.updated_at AS "updatedAt", co.submitted_at AS "submittedAt",
           ci.name AS city, u.first_name || ' ' || u.last_name AS name, u.email, u.phone, u.member_id AS "memberId",
           co.rating_avg::float8 AS "ratingAvg", co.rating_count AS "ratingCount",
           (SELECT count(*) FROM courier_documents d WHERE d.courier_id = co.id)::int AS documents,
           (SELECT count(*) FROM courier_vehicles v WHERE v.courier_id = co.id AND v.status <> 'withdrawn')::int AS vehicles,
           (SELECT count(*) FROM courier_vehicles v WHERE v.courier_id = co.id AND ${vehicleToCheck})::int AS "vehiclesPending",
           (SELECT min(d.expires_at) FROM courier_documents d WHERE d.courier_id = co.id AND d.status = 'approved' AND d.expires_at IS NOT NULL) AS "nextExpiry",
           (SELECT max(s.ends_at) FROM courier_subscriptions s WHERE s.courier_id = co.id) AS "subscribedUntil",
           ${coveredSql()} AS "canWork", ${reportsInAlertSql} AS "reportsInAlert"
    FROM couriers co JOIN users u ON u.id = co.user_id JOIN cities ci ON ci.id = co.city_id
    WHERE ${sql.join(filters, sql` AND `)}
    ORDER BY (${reportsInAlertSql} >= ${REPORTS_BEFORE_ALERT}) DESC, coalesce(co.submitted_at, co.updated_at) ASC LIMIT 200`);
  const counts = await c.var.db.execute(sql`SELECT ${rideAccountStatusSql} AS status, count(*)::int AS n
    FROM couriers co JOIN users u ON u.id = co.user_id GROUP BY 1
    UNION ALL
    SELECT 'vehicles', count(DISTINCT v.courier_id)::int FROM courier_vehicles v JOIN couriers co ON co.id = v.courier_id WHERE ${vehicleToCheck}
    UNION ALL
    SELECT 'flagged', count(*)::int FROM couriers co WHERE ${reportsInAlertSql} >= ${REPORTS_BEFORE_ALERT}`);
  return c.json({ couriers: rows, counts });
});

mobilityAdminRoutes.get("/couriers/:id", async (c) => {
  requirePermission(c, "pros.verify", "ride.manage");
  const id = c.req.param("id");
  if (!z.string().uuid().safeParse(id).success) throw new ApiError(404, "courier_not_found");
  const [courier] = await c.var.db.execute(sql`
    SELECT co.id, co.vehicle_type AS "vehicleType", co.vehicle_label AS "vehicleLabel", co.plate, co.offers_flash AS "offersFlash",
           co.offers_go AS "offersGo", co.verification_status AS "verificationStatus", ${rideAccountStatusSql} AS status,
           co.rejection_reason AS "rejectionReason", co.ride_status AS "rideStatus", co.status_reason AS "statusReason",
           co.status_changed_at AS "statusChangedAt", co.submitted_at AS "submittedAt", co.verified_at AS "verifiedAt",
           co.info_request AS "infoRequest", co.info_requested_at AS "infoRequestedAt", co.residence_area AS "residenceArea",
           co.device_imei AS "deviceImei", co.device_serial AS "deviceSerial",
           co.suspended_until AS "suspendedUntil", co.explanation_request AS "explanationRequest", co.explanation_requested_at AS "explanationRequestedAt",
           co.explanation_reply AS "explanationReply", co.explanation_replied_at AS "explanationRepliedAt",
           ${reportsInAlertSql} AS "reportsInAlert", ${REPORTS_BEFORE_ALERT}::int AS "alertThreshold",
           ru.member_id AS "recommendedById", CASE WHEN ru.id IS NULL THEN NULL ELSE ru.first_name || ' ' || ru.last_name END AS "recommendedByName",
           ci.name AS city, u.first_name || ' ' || u.last_name AS name, u.email, u.phone, u.member_id AS "memberId",
           u.phone_verified_at IS NOT NULL AS "phoneVerified", u.status AS "userStatus"
    FROM couriers co JOIN users u ON u.id = co.user_id JOIN cities ci ON ci.id = co.city_id LEFT JOIN users ru ON ru.id = co.recommended_by
    WHERE co.id = ${id}`);
  if (!courier) throw new ApiError(404, "courier_not_found");
  const documents = await c.var.db.execute(sql`SELECT id, kind, file_name AS "fileName", status, review_note AS "reviewNote", created_at AS "createdAt",
      to_char(expires_at, 'YYYY-MM-DD') AS "expiresAt", expires_at < current_date AS expired, vehicle_id AS "vehicleId"
    FROM courier_documents WHERE courier_id = ${id} ORDER BY created_at DESC`);
  const vehicles = await c.var.db.execute(sql`SELECT ${vehicleColumns}, (v.id = co.active_vehicle_id) AS active
    FROM courier_vehicles v JOIN couriers co ON co.id = v.courier_id WHERE v.courier_id = ${id} ORDER BY v.status = 'withdrawn', v.created_at`);
  const [ref] = (await c.var.db.execute(sql`SELECT id, city_id AS "cityId", offers_go AS "offersGo", offers_flash AS "offersFlash", vehicle_type AS "vehicleType" FROM couriers WHERE id = ${id}`)) as unknown as {
    id: string; cityId: string; offersGo: boolean; offersFlash: boolean; vehicleType: string;
  }[];
  const subscription = await subscriptionState(c.var.db, ref);
  const subscriptions = await c.var.db.execute(sql`SELECT s.id, s.plan, s.price_minor::float8 AS "priceMinor", s.currency_code AS "currencyCode",
      s.starts_at AS "startsAt", s.ends_at AS "endsAt", s.method, s.note, u.first_name || ' ' || u.last_name AS "recordedBy"
    FROM courier_subscriptions s LEFT JOIN users u ON u.id = s.recorded_by WHERE s.courier_id = ${id} ORDER BY s.starts_at DESC LIMIT 24`);
  const history = await c.var.db.execute(sql`SELECT a.action, a.created_at AS "createdAt", a.details,
      coalesce(u.first_name || ' ' || u.last_name, '') AS actor
    FROM audit_logs a LEFT JOIN users u ON u.id = a.actor_id
    WHERE a.entity_type = 'courier' AND a.entity_id = ${id} ORDER BY a.created_at DESC LIMIT 50`);
  const reports = await c.var.db.execute(sql`SELECT p.id, p.reference, p.reason, p.category, p.motif, p.urgency, p.status, p.description,
      p.created_at AS "createdAt", p.created_at > coalesce(co.complaints_counted_from, '-infinity'::timestamptz) AND p.status <> 'unfounded' AS "inAlert"
    FROM pro_complaints p JOIN couriers co ON co.id = p.courier_id WHERE p.courier_id = ${id} ORDER BY p.created_at DESC LIMIT 30`);
  return c.json({ courier, documents, vehicles, requiredVehicleDocuments: VEHICLE_REQUIRED_DOCS, subscription, subscriptions, history, reports,
    expiredDocuments: await expiredDocumentKinds(c.var.db, id) });
});

/** Records a subscription paid in cash to the NOHIVO team. */
mobilityAdminRoutes.post("/couriers/:id/subscription", async (c) => {
  const actor = requirePermission(c, "finance.manage", "cash.manage");
  const id = c.req.param("id");
  if (!z.string().uuid().safeParse(id).success) throw new ApiError(404, "courier_not_found");
  const { note } = await parseBody(c, z.object({ note: z.string().trim().max(255).optional() }));
  const [courier] = (await c.var.db.execute(sql`SELECT id, user_id AS "userId", city_id AS "cityId", offers_go AS "offersGo",
      offers_flash AS "offersFlash", vehicle_type AS "vehicleType", verification_status AS status FROM couriers WHERE id = ${id}`)) as unknown as {
    id: string; userId: string; cityId: string; offersGo: boolean; offersFlash: boolean; vehicleType: string; status: string;
  }[];
  if (!courier) throw new ApiError(404, "courier_not_found");
  if (courier.status !== "approved") throw new ApiError(403, "courier_not_verified");
  const sub = await addSubscription(c.var.db, courier, "cash", actor.id, note || null);
  await audit(c, "courier_subscription.paid", "courier", id, { method: "cash", endsAt: sub.endsAt, note });
  await notify(c.var.db, courier.userId, "courier.subscription",
    { fr: "Abonnement enregistré", en: "Subscription recorded" },
    { fr: "Votre paiement a été reçu. Vous pouvez passer en ligne.", en: "Your payment was received. You can go online." }, RIDE_HOME);
  return c.json({ subscription: sub }, 201);
});

/* ---------------- Subscriptions ---------------- */

const planMoney = z.number().int().min(0).max(1_000_000_000);

/**
 * Subscription dashboard of a country: base prices, the price each plan costs there, partners by state,
 * renewals to come, recent payments and the revenue collected.
 */
mobilityAdminRoutes.get("/subscriptions", async (c) => {
  requirePermission(c, "finance.read");
  const { country } = parseQuery(c, z.object({ country: z.string().length(2).toUpperCase() }));
  const db = c.var.db;
  const [base, fixed, recent, totals, partners] = await Promise.all([
    db.execute(sql`SELECT plan, price_minor::float8 AS "priceMinor", currency_code AS "currencyCode", duration_days AS "durationDays", updated_at AS "updatedAt"
      FROM plan_base_prices ORDER BY plan`),
    db.execute(sql`SELECT plan, price_minor::float8 AS "priceMinor", currency_code AS "currencyCode", duration_days AS "durationDays", updated_at AS "updatedAt"
      FROM partner_plan_prices WHERE country_code = ${country}`),
    db.execute(sql`SELECT s.id, s.plan, s.price_minor::float8 AS "priceMinor", s.currency_code AS "currencyCode", s.starts_at AS "startsAt",
        s.ends_at AS "endsAt", s.method, s.created_at AS "createdAt", u.first_name || ' ' || u.last_name AS name, co.plate, ci.name AS city,
        (SELECT count(*) FROM courier_subscriptions p WHERE p.courier_id = s.courier_id AND p.created_at < s.created_at AND p.method <> 'trial') > 0 AS renewal
      FROM courier_subscriptions s JOIN couriers co ON co.id = s.courier_id JOIN users u ON u.id = co.user_id JOIN cities ci ON ci.id = co.city_id
      WHERE ci.country_code = ${country} ORDER BY s.created_at DESC LIMIT 100`),
    db.execute(sql`SELECT s.currency_code AS "currencyCode",
        coalesce(sum(s.price_minor) FILTER (WHERE s.created_at > now() - interval '30 days'), 0)::float8 AS "last30Minor",
        coalesce(sum(s.price_minor), 0)::float8 AS "totalMinor",
        count(DISTINCT s.courier_id) FILTER (WHERE s.starts_at <= now() AND s.ends_at > now() AND s.method <> 'trial')::int AS "activePartners"
      FROM courier_subscriptions s JOIN couriers co ON co.id = s.courier_id JOIN cities ci ON ci.id = co.city_id
      WHERE ci.country_code = ${country} GROUP BY s.currency_code`),
    // Verified partners by plan: active, ending within 3 days, expired, never paid.
    db.execute(sql`SELECT x.plan,
        count(*) FILTER (WHERE x.covered)::int AS active,
        count(*) FILTER (WHERE x.covered AND x.until < now() + interval '3 days')::int AS "toRenew",
        count(*) FILTER (WHERE NOT x.covered AND x.until IS NOT NULL)::int AS expired,
        count(*) FILTER (WHERE NOT x.covered AND x.until IS NULL)::int AS "neverPaid"
      FROM (SELECT CASE WHEN co.offers_go AND co.vehicle_type NOT IN ('moto', 'moto_duo') THEN 'driver_car' WHEN co.offers_flash THEN 'delivery'
                        WHEN co.offers_go THEN 'driver_moto' ELSE 'delivery' END AS plan,
                   ${coveredSql()} AS covered,
                   (SELECT max(s.ends_at) FROM courier_subscriptions s WHERE s.courier_id = co.id) AS until
            FROM couriers co JOIN cities ci ON ci.id = co.city_id
            WHERE ci.country_code = ${country} AND co.verification_status = 'approved') x
      GROUP BY x.plan`),
  ]);
  const prices = await Promise.all(PLANS.map((p) => planPrice(db, country, p)));
  return c.json({ base, fixed, prices, recent, totals, partners });
});

/** Base price of a plan (reference currency, all countries without their own price) and its duration. */
mobilityAdminRoutes.put("/subscriptions/base-prices", async (c) => {
  const actor = requirePermission(c, "finance.manage", "rates.manage");
  const input = await parseBody(c, z.object({
    plan: z.enum(PLANS),
    priceMinor: planMoney,
    currencyCode: z.string().length(3).toUpperCase(),
    durationDays: z.number().int().min(1).max(366),
  }));
  const db = c.var.db;
  const cur = await db.execute(sql`SELECT 1 FROM currencies WHERE code = ${input.currencyCode}`);
  if (!cur.length) throw new ApiError(422, "currency_unavailable");
  const [before] = await db.execute(sql`SELECT price_minor::float8 AS "priceMinor", currency_code AS "currencyCode", duration_days AS "durationDays"
    FROM plan_base_prices WHERE plan = ${input.plan}::partner_plan`);
  await db.execute(sql`INSERT INTO plan_base_prices (plan, price_minor, currency_code, duration_days, updated_by)
    VALUES (${input.plan}, ${input.priceMinor}, ${input.currencyCode}, ${input.durationDays}, ${actor.id})
    ON CONFLICT (plan) DO UPDATE SET price_minor = EXCLUDED.price_minor, currency_code = EXCLUDED.currency_code,
      duration_days = EXCLUDED.duration_days, updated_by = EXCLUDED.updated_by, updated_at = now()`);
  await audit(c, "plan_base_price.updated", "plan", input.plan, { before: before ?? null, after: input });
  return c.json({ ok: true });
});

/**
 * Own price of a plan in a country, in its currency (null: back to the converted base price; 0: free in that country).
 */
mobilityAdminRoutes.put("/subscriptions/prices", async (c) => {
  const actor = requirePermission(c, "finance.manage", "rates.manage");
  const input = await parseBody(c, z.object({
    countryCode: z.string().length(2).toUpperCase(),
    plan: z.enum(PLANS),
    priceMinor: planMoney.nullable(),
    durationDays: z.number().int().min(1).max(366).optional(),
  }));
  const db = c.var.db;
  const [country] = (await db.execute(sql`SELECT currency_code AS "currencyCode" FROM countries WHERE code = ${input.countryCode}`)) as unknown as { currencyCode: string }[];
  if (!country) throw new ApiError(422, "country_unavailable");
  const [before] = await db.execute(sql`SELECT price_minor::float8 AS "priceMinor", currency_code AS "currencyCode", duration_days AS "durationDays"
    FROM partner_plan_prices WHERE country_code = ${input.countryCode} AND plan = ${input.plan}::partner_plan`);
  if (input.priceMinor == null) {
    await db.execute(sql`DELETE FROM partner_plan_prices WHERE country_code = ${input.countryCode} AND plan = ${input.plan}::partner_plan`);
  } else {
    await db.execute(sql`INSERT INTO partner_plan_prices (country_code, plan, price_minor, currency_code, duration_days, updated_by)
      VALUES (${input.countryCode}, ${input.plan}, ${input.priceMinor}, ${country.currencyCode}, ${input.durationDays ?? 30}, ${actor.id})
      ON CONFLICT (country_code, plan) DO UPDATE SET price_minor = EXCLUDED.price_minor, currency_code = EXCLUDED.currency_code,
        duration_days = EXCLUDED.duration_days, updated_by = EXCLUDED.updated_by, updated_at = now()`);
  }
  await audit(c, "partner_plan_price.updated", "country", input.countryCode, { before: before ?? null, after: input });
  return c.json({ ok: true });
});

mobilityAdminRoutes.get("/documents/:id/file", async (c) => {
  requirePermission(c, "pros.verify", "ride.manage");
  const id = c.req.param("id");
  if (!z.string().uuid().safeParse(id).success) throw new ApiError(404, "document_not_found");
  const [doc] = (await c.var.db.execute(sql`SELECT id, object_key AS "objectKey", file_name AS "fileName" FROM courier_documents WHERE id = ${id}`)) as unknown as {
    id: string;
    objectKey: string;
    fileName: string;
  }[];
  if (!doc) throw new ApiError(404, "document_not_found");
  const object = await getObject(c.env, c.var.db, doc.objectKey);
  if (!object) throw new ApiError(404, "file_missing");
  await audit(c, "courier_document.viewed", "courier_document", doc.id);
  return new Response(object.body, {
    headers: {
      "Content-Type": object.contentType,
      "Cache-Control": "private, no-store",
      "Content-Disposition": `inline; filename="${doc.fileName.replace(/"/g, "")}"`,
    },
  });
});

mobilityAdminRoutes.post("/documents/:id/review", async (c) => {
  const actor = requirePermission(c, "pros.verify", "ride.manage");
  const { status, note } = await parseBody(c, z.object({ status: z.enum(["approved", "rejected"]), note: z.string().trim().max(500).optional() }));
  const id = c.req.param("id");
  if (!z.string().uuid().safeParse(id).success) throw new ApiError(404, "document_not_found");
  const rows = await c.var.db.execute(sql`UPDATE courier_documents SET status = ${status}, review_note = ${note ?? null},
      reviewed_by = ${actor.id}, reviewed_at = now() WHERE id = ${id} RETURNING id`);
  if (!rows.length) throw new ApiError(404, "document_not_found");
  await audit(c, "courier_document." + status, "courier_document", id, { note });
  return c.json({ ok: true });
});

const decisionSchema = z.object({
  decision: z.enum(["approved", "rejected", "request_info", "suspend", "disable", "reactivate"]),
  reason: z.string().trim().max(1000).optional(),
  /** request_info: kinds of document asked for. */
  documents: z.array(z.enum(DOC_KINDS)).max(DOC_KINDS.length).optional(),
});

const DECISION_MESSAGES: Record<string, { fr: string; en: string }> = {
  approved: { fr: "Votre compte NOHIVO RIDE est vérifié et actif", en: "Your NOHIVO RIDE account is verified and active" },
  rejected: { fr: "Votre dossier NOHIVO RIDE a été refusé", en: "Your NOHIVO RIDE application was declined" },
  request_info: { fr: "Documents demandés pour votre dossier NOHIVO RIDE", en: "Documents requested for your NOHIVO RIDE file" },
  suspend: { fr: "Votre compte NOHIVO RIDE est suspendu", en: "Your NOHIVO RIDE account is suspended" },
  disable: { fr: "Votre compte NOHIVO RIDE est désactivé", en: "Your NOHIVO RIDE account is disabled" },
  reactivate: { fr: "Votre compte NOHIVO RIDE est réactivé", en: "Your NOHIVO RIDE account is active again" },
};

/**
 * Decisions of the administration on a driver or rider account, each recorded in the audit log:
 * approve or reject the file, ask for documents ("Documents incomplets"), suspend, disable, or reactivate.
 * Anything but an approval takes the partner offline at once.
 */
mobilityAdminRoutes.post("/couriers/:id/decision", async (c) => {
  const actor = requirePermission(c, "pros.verify", "ride.manage");
  const id = c.req.param("id");
  if (!z.string().uuid().safeParse(id).success) throw new ApiError(404, "courier_not_found");
  await assertAdminCountry(c, sql`SELECT user_id FROM couriers WHERE id = ${id}`);
  const { decision, reason, documents } = await parseBody(c, decisionSchema);
  const db = c.var.db;
  if (decision !== "approved" && decision !== "reactivate" && !reason) throw new ApiError(422, "reason_required");
  if (decision === "approved") {
    const kinds = (await db.execute(sql`SELECT DISTINCT kind FROM courier_documents WHERE courier_id = ${id} AND status = 'approved'
      AND (expires_at IS NULL OR expires_at >= current_date)`)) as unknown as { kind: string }[];
    const have = new Set(kinds.map((k) => k.kind));
    if (!REQUIRED_DOCS.every((k) => have.has(k))) throw new ApiError(422, "courier_documents_not_approved");
  }
  let update;
  switch (decision) {
    case "approved":
      update = sql`UPDATE couriers SET verification_status = 'approved', verified_at = now(), verified_by = ${actor.id}, rejection_reason = NULL,
          info_request = NULL, info_requested_at = NULL, info_request_documents = NULL, updated_at = now()
        WHERE id = ${id} AND verification_status IN ('pending', 'in_review') RETURNING user_id AS "userId"`;
      break;
    case "rejected":
      update = sql`UPDATE couriers SET verification_status = 'rejected', verified_at = NULL, verified_by = NULL, rejection_reason = ${reason!},
          available = false, updated_at = now()
        WHERE id = ${id} AND verification_status IN ('pending', 'in_review', 'approved') RETURNING user_id AS "userId"`;
      break;
    case "request_info": {
      const kinds = documents?.length ? sql`${`{${documents.join(",")}}`}::text[]` : sql`NULL`;
      update = sql`UPDATE couriers SET verification_status = 'draft', verified_at = NULL, info_request = ${reason!}, info_requested_at = now(),
          info_request_documents = ${kinds}, available = false, updated_at = now()
        WHERE id = ${id} AND verification_status IN ('pending', 'in_review', 'approved') RETURNING user_id AS "userId"`;
      break;
    }
    case "suspend":
    case "disable":
      update = sql`UPDATE couriers SET ride_status = ${decision === "suspend" ? "suspended" : "disabled"}, status_reason = ${reason!},
          status_changed_at = now(), status_changed_by = ${actor.id}, available = false, updated_at = now()
        WHERE id = ${id} AND ride_status <> ${decision === "suspend" ? "suspended" : "disabled"} RETURNING user_id AS "userId"`;
      break;
    case "reactivate":
      update = sql`UPDATE couriers SET ride_status = 'active', status_reason = NULL, status_changed_at = now(), status_changed_by = ${actor.id},
          updated_at = now()
        WHERE id = ${id} AND ride_status <> 'active' RETURNING user_id AS "userId"`;
      break;
  }
  const rows = await db.execute(update);
  const row = rows[0] as { userId: string } | undefined;
  if (!row) throw new ApiError(409, decision === "approved" ? "not_pending" : "courier_status_unchanged");
  // First approval: the free trial (10 days by default, set in ADMIN), then the monthly subscription (Romaric, 2026-12-16).
  const trialEnds = decision === "approved" ? await startTrial(db, id) : null;
  // The vehicle given with the file is checked with it.
  if (decision === "approved") {
    await db.execute(sql`UPDATE courier_vehicles v SET status = 'approved', reviewed_at = now(), reviewed_by = ${actor.id}, review_note = NULL, updated_at = now()
      FROM couriers co WHERE co.id = ${id} AND v.id = co.active_vehicle_id AND v.status IN ('draft', 'pending')`);
  }
  await audit(c, `courier.${decision}`, "courier", id, { reason, documents });
  const body = decision === "approved"
    ? (trialEnds
      ? { fr: `Essai gratuit jusqu'au ${trialEnds.fr}. Passez en ligne pour recevoir des missions.`, en: `Free trial until ${trialEnds.en}. Go online to receive missions.` }
      : { fr: "Passez en ligne pour recevoir des missions.", en: "Go online to receive missions." })
    : decision === "reactivate"
    ? { fr: "Vous pouvez de nouveau recevoir des missions.", en: "You can receive missions again." }
    : { fr: reason!, en: reason! };
  await notify(db, row.userId, `courier.${decision}`, DECISION_MESSAGES[decision], body, RIDE_HOME);
  await sendPushToUser(c.env, db, row.userId, { kind: "notice", title: DECISION_MESSAGES[decision].fr, body: body.fr, tag: `ride-account-${id}`, url: RIDE_HOME },
    { ttl: 86_400, urgency: "normal" }).catch(() => 0);
  return c.json({ ok: true });
});

/**
 * Decision on one vehicle: validate it (its registration, insurance and photo must be approved and valid) or refuse it with a reason.
 * Refusing the vehicle in use takes the driver offline until another validated vehicle is chosen.
 */
mobilityAdminRoutes.post("/vehicles/:vehicleId/decision", async (c) => {
  const actor = requirePermission(c, "pros.verify", "ride.manage");
  const vehicleId = c.req.param("vehicleId");
  if (!z.string().uuid().safeParse(vehicleId).success) throw new ApiError(404, "vehicle_not_found");
  const { decision, reason } = await parseBody(c, z.object({ decision: z.enum(["approved", "rejected"]), reason: z.string().trim().max(1000).optional() }));
  const db = c.var.db;
  const [vehicle] = (await db.execute(sql`SELECT v.id, v.courier_id AS "courierId", v.plate, v.label, v.status, co.user_id AS "userId",
      (co.active_vehicle_id = v.id) AS active
    FROM courier_vehicles v JOIN couriers co ON co.id = v.courier_id WHERE v.id = ${vehicleId}`)) as unknown as {
    id: string; courierId: string; plate: string; label: string; status: string; userId: string; active: boolean;
  }[];
  if (!vehicle || vehicle.status === "withdrawn") throw new ApiError(404, "vehicle_not_found");
  if (decision === "rejected" && !reason) throw new ApiError(422, "reason_required");
  if (decision === "approved") {
    if (vehicle.status === "approved") throw new ApiError(409, "vehicle_status_unchanged");
    if ((await missingVehicleDocs(db, vehicle.id, true)).length) throw new ApiError(422, "vehicle_documents_not_approved");
  } else if (vehicle.status === "rejected") throw new ApiError(409, "vehicle_status_unchanged");
  await db.execute(sql`UPDATE courier_vehicles SET status = ${decision}, review_note = ${decision === "rejected" ? reason! : null},
      reviewed_at = now(), reviewed_by = ${actor.id}, updated_at = now() WHERE id = ${vehicle.id}`);
  if (decision === "rejected" && vehicle.active) {
    await db.execute(sql`UPDATE couriers SET available = false, updated_at = now() WHERE id = ${vehicle.courierId}`);
  }
  await audit(c, `courier.vehicle_${decision}`, "courier", vehicle.courierId, { vehicleId: vehicle.id, plate: vehicle.plate, reason });
  const title = decision === "approved"
    ? { fr: `Véhicule ${vehicle.plate} validé`, en: `Vehicle ${vehicle.plate} approved` }
    : { fr: `Véhicule ${vehicle.plate} refusé`, en: `Vehicle ${vehicle.plate} declined` };
  const body = decision === "approved"
    ? { fr: "Vous pouvez l'utiliser pour vos prochaines missions.", en: "You can use it for your next missions." }
    : { fr: reason!, en: reason! };
  await notify(db, vehicle.userId, `courier.vehicle_${decision}`, title, body, RIDE_HOME);
  await sendPushToUser(c.env, db, vehicle.userId, { kind: "notice", title: title.fr, body: body.fr, tag: `ride-vehicle-${vehicle.id}`, url: RIDE_HOME },
    { ttl: 86_400, urgency: "normal" }).catch(() => 0);
  return c.json({ ok: true });
});

mobilityAdminRoutes.get("/tariffs", async (c) => {
  requirePermission(c, "finance.read");
  const { country } = parseQuery(c, z.object({ country: z.string().length(2).toUpperCase() }));
  const rows = await c.var.db.execute(sql`
    SELECT t.id, t.city_id AS "cityId", ci.name AS "cityName", t.service, t.vehicle_type AS "vehicleType",
           t.base_minor::float8 AS "baseMinor", t.per_km_minor::float8 AS "perKmMinor", t.min_minor::float8 AS "minMinor",
           t.per_hour_minor::float8 AS "perHourMinor", t.pause_per_minute_minor::float8 AS "pausePerMinuteMinor",
           t.min_distance_m AS "minDistanceM", t.fee_bp AS "feeBp", t.currency_code AS "currencyCode", t.active
    FROM mobility_tariffs t LEFT JOIN cities ci ON ci.id = t.city_id
    WHERE t.country_code = ${country} ORDER BY t.service, t.vehicle_type, ci.name NULLS FIRST`);
  return c.json({ tariffs: rows });
});

const money = z.number().int().min(0).max(1_000_000_000);

mobilityAdminRoutes.post("/tariffs", async (c) => {
  requirePermission(c, "finance.manage", "rates.manage");
  const input = await parseBody(c, z.object({
    countryCode: z.string().length(2).toUpperCase(),
    cityId: z.string().uuid().nullable().optional(),
    service: z.enum(SERVICES),
    vehicleType: z.enum(VEHICLES),
    baseMinor: money,
    perKmMinor: money,
    minMinor: money,
    /** GO "à la durée". Null or absent: not offered. */
    perHourMinor: money.nullable().optional(),
    /** GO: price of one minute of pause. Null or absent: the default (200 for XAF), 0: no pause. */
    pausePerMinuteMinor: money.nullable().optional(),
    /** Shortest ride "à la distance", in metres. 0: no minimum. */
    minDistanceM: z.number().int().min(0).max(MAX_MIN_DISTANCE_M).default(0),
    feeBp: z.number().int().min(0).max(5000),
  }));
  const db = c.var.db;
  const [country] = (await db.execute(sql`SELECT currency_code AS "currencyCode" FROM countries WHERE code = ${input.countryCode}`)) as unknown as { currencyCode: string }[];
  if (!country) throw new ApiError(422, "country_unavailable");
  // GO prices only for vehicles that carry passengers (moto, voiture, berline, SUV, minibus).
  if (input.service === "go" && !canCarryPassengers(input.vehicleType)) throw new ApiError(422, "vehicle_not_for_go");
  if (input.cityId) {
    const ok = await db.execute(sql`SELECT 1 FROM cities WHERE id = ${input.cityId} AND country_code = ${input.countryCode}`);
    if (!ok.length) throw new ApiError(422, "city_invalid");
  }
  // One active price per place, service and vehicle: the new one replaces the old one.
  await db.execute(sql`UPDATE mobility_tariffs SET active = false WHERE country_code = ${input.countryCode}
    AND city_id IS NOT DISTINCT FROM ${input.cityId ?? null}::uuid AND service = ${input.service}::mobility_service
    AND vehicle_type = ${input.vehicleType}::vehicle_type AND active`);
  const [row] = await db.execute(sql`INSERT INTO mobility_tariffs (country_code, city_id, service, vehicle_type, base_minor, per_km_minor, min_minor,
                                                                   per_hour_minor, pause_per_minute_minor, min_distance_m, fee_bp, currency_code)
    VALUES (${input.countryCode}, ${input.cityId ?? null}, ${input.service}, ${input.vehicleType}, ${input.baseMinor}, ${input.perKmMinor},
            ${input.minMinor}, ${input.service === "go" && input.perHourMinor ? input.perHourMinor : null},
            ${input.service === "go" && input.pausePerMinuteMinor != null ? input.pausePerMinuteMinor : null}, ${input.minDistanceM},
            ${input.feeBp}, ${country.currencyCode}) RETURNING id`);
  await audit(c, "mobility_tariff.created", "mobility_tariff", (row as { id: string }).id, input);
  return c.json({ tariff: row }, 201);
});

mobilityAdminRoutes.patch("/tariffs/:id", async (c) => {
  requirePermission(c, "finance.manage", "rates.manage");
  const id = c.req.param("id");
  if (!z.string().uuid().safeParse(id).success) throw new ApiError(404, "tariff_not_found");
  // Switch the tariff on or off, set its hourly price (GO only; 0 or null removes it) or its minimum distance.
  const input = await parseBody(c, z.object({
    active: z.boolean().optional(),
    perHourMinor: money.nullable().optional(),
    minDistanceM: z.number().int().min(0).max(MAX_MIN_DISTANCE_M).optional(),
    /** GO: price of one minute of pause; null goes back to the default (200 for XAF), 0 removes pauses. */
    pausePerMinuteMinor: money.nullable().optional(),
  }).refine((v) => v.active !== undefined || v.perHourMinor !== undefined || v.minDistanceM !== undefined || v.pausePerMinuteMinor !== undefined));
  const db = c.var.db;
  const rows = input.active !== undefined
    ? await db.execute(sql`UPDATE mobility_tariffs SET active = ${input.active} WHERE id = ${id} RETURNING id`)
    : input.pausePerMinuteMinor !== undefined
      ? await db.execute(sql`UPDATE mobility_tariffs SET pause_per_minute_minor = ${input.pausePerMinuteMinor}
          WHERE id = ${id} AND service = 'go' RETURNING id`)
    : input.minDistanceM !== undefined
      ? await db.execute(sql`UPDATE mobility_tariffs SET min_distance_m = ${input.minDistanceM} WHERE id = ${id} RETURNING id`)
      : await db.execute(sql`UPDATE mobility_tariffs SET per_hour_minor = ${input.perHourMinor || null}
          WHERE id = ${id} AND service = 'go' RETURNING id`);
  if (!rows.length) throw new ApiError(404, "tariff_not_found");
  await audit(c, "mobility_tariff.updated", "mobility_tariff", id, input);
  return c.json({ ok: true });
});

mobilityAdminRoutes.get("/rides", async (c) => {
  requirePermission(c, "bookings.read");
  const { status, service } = parseQuery(c, z.object({
    status: z.enum(["requested", "accepted", "in_progress", "completed", "cancelled", "fee_due"]).optional(),
    service: z.enum(SERVICES).optional(),
  }));
  const db = c.var.db;
  const where = sql.join([
    sql`true`,
    status === "fee_due" ? sql`r.fee_status = 'due'` : status ? sql`r.status = ${status}::ride_status` : sql`true`,
    service ? sql`r.service = ${service}::mobility_service` : sql`true`,
  ], sql` AND `);
  const [rows, totals] = await Promise.all([
    db.execute(sql`
      SELECT ${RIDE_COLUMNS}, r.fee_minor::float8 AS "feeMinor", r.fee_status AS "feeStatus",
             cu.first_name || ' ' || cu.last_name AS "clientName",
             cou.first_name || ' ' || cou.last_name AS "courierName", co.plate
      FROM rides r JOIN cities ci ON ci.id = r.city_id JOIN users cu ON cu.id = r.client_id
      LEFT JOIN couriers co ON co.id = r.courier_id LEFT JOIN users cou ON cou.id = co.user_id
      WHERE ${where} ORDER BY r.created_at DESC LIMIT 200`),
    db.execute(sql`
      SELECT r.currency_code AS "currencyCode",
             count(*) FILTER (WHERE r.status = 'completed')::int AS completed,
             coalesce(sum(r.price_minor) FILTER (WHERE r.status = 'completed'), 0)::float8 AS "volumeMinor",
             coalesce(sum(r.fee_minor) FILTER (WHERE r.fee_status = 'due'), 0)::float8 AS "feesDueMinor",
             coalesce(sum(r.fee_minor) FILTER (WHERE r.fee_status = 'paid'), 0)::float8 AS "feesPaidMinor"
      FROM rides r GROUP BY r.currency_code`),
  ]);
  return c.json({ rides: rows, totals });
});

/** Refunds a ride paid with the wallet (cancelled after the fact or complaint decided for the client). */
mobilityAdminRoutes.post("/rides/:id/refund", async (c) => {
  const actor = requirePermission(c, "finance.manage", "refunds.manage");
  const id = c.req.param("id");
  if (!z.string().uuid().safeParse(id).success) throw new ApiError(404, "ride_not_found");
  const { reason } = await parseBody(c, z.object({ reason: z.string().trim().min(3).max(255) }));
  const r = await c.var.db.transaction(async (tx) => {
    const done = await refundRide(tx, id, actor.id, reason);
    if (!done) throw new ApiError(409, "ride_not_refundable");
    await tx.execute(sql`UPDATE rides SET status = 'cancelled', cancelled_at = coalesce(cancelled_at, now()), cancelled_by = ${actor.id},
        cancel_reason = ${reason}, updated_at = now()
      WHERE id = ${id} AND status IN ('requested', 'accepted', 'in_progress')`);
    return done;
  });
  await audit(c, "ride.refunded", "ride", id, { reason, amountMinor: r.paidMinor, currency: r.currency });
  await notify(c.var.db, r.clientId, "wallet.refund", { fr: "Remboursement sur votre portefeuille", en: "Refund to your wallet" },
    { fr: reason, en: reason }, "/portefeuille");
  return c.json({ ok: true });
});

/* ---------------- Payment disputes ---------------- */

mobilityAdminRoutes.get("/disputes", async (c) => {
  requirePermission(c, "finance.read", "ride.manage");
  const { status } = parseQuery(c, z.object({ status: z.enum(["open", "resolved"]).default("open") }));
  const rows = await c.var.db.execute(sql`
    SELECT d.id, d.reference, d.status, d.resolution, d.opener_role AS "openerRole", d.reason, d.created_at AS "createdAt", d.resolved_at AS "resolvedAt",
           r.id AS "rideId", r.service, r.price_minor::float8 AS "priceMinor", r.currency_code AS "currencyCode", r.payment_method AS "paymentMethod",
           r.payment_state AS "paymentState", cu.first_name || ' ' || cu.last_name AS "clientName", pu.first_name || ' ' || pu.last_name AS "proName"
    FROM ride_disputes d JOIN rides r ON r.id = d.ride_id JOIN users cu ON cu.id = r.client_id
    LEFT JOIN couriers co ON co.id = r.courier_id LEFT JOIN users pu ON pu.id = co.user_id
    WHERE d.status = ${status} ORDER BY d.created_at ${status === "open" ? sql`ASC` : sql`DESC`} LIMIT 200`);
  return c.json({ disputes: rows });
});

/** Everything needed to decide: both parties, the ride, the payment request history, the split and ledger lines, the evidence. */
mobilityAdminRoutes.get("/disputes/:id", async (c) => {
  requirePermission(c, "finance.read", "ride.manage");
  const id = c.req.param("id");
  if (!z.string().uuid().safeParse(id).success) throw new ApiError(404, "dispute_not_found");
  const db = c.var.db;
  const [dispute] = (await db.execute(sql`SELECT d.*, u.first_name || ' ' || u.last_name AS "openedByName"
    FROM ride_disputes d JOIN users u ON u.id = d.opened_by WHERE d.id = ${id}`)) as unknown as { ride_id: string }[];
  if (!dispute) throw new ApiError(404, "dispute_not_found");
  const rideId = dispute.ride_id;
  const [[ride], settlement, ledger, files] = await Promise.all([
    db.execute(sql`SELECT ${RIDE_COLUMNS}, r.client_id AS "clientId", cu.first_name || ' ' || cu.last_name AS "clientName", cu.phone AS "clientPhone",
        cu.member_id AS "clientMemberId", pu.id AS "proUserId", pu.first_name || ' ' || pu.last_name AS "proName", pu.phone AS "proPhone",
        pu.member_id AS "proMemberId", co.plate
      FROM rides r JOIN cities ci ON ci.id = r.city_id JOIN users cu ON cu.id = r.client_id
      LEFT JOIN couriers co ON co.id = r.courier_id LEFT JOIN users pu ON pu.id = co.user_id WHERE r.id = ${rideId}`),
    db.execute(sql`SELECT * FROM ride_settlements WHERE ride_id = ${rideId}`),
    db.execute(sql`SELECT t.id, t.kind, t.bucket, t.amount_minor::float8 AS "amountMinor", t.note, t.created_at AS "createdAt",
        coalesce(u.first_name || ' ' || u.last_name, 'NOHIVO') AS holder
      FROM wallet_transactions t JOIN wallets w ON w.id = t.wallet_id LEFT JOIN users u ON u.id = w.user_id
      WHERE t.ride_id = ${rideId} ORDER BY t.created_at`),
    db.execute(sql`SELECT id, file_name AS "fileName", created_at AS "createdAt" FROM ride_dispute_files WHERE dispute_id = ${id} ORDER BY created_at`),
  ]);
  return c.json({ dispute, ride, settlement: settlement[0] ?? null, ledger, files });
});

mobilityAdminRoutes.get("/dispute-files/:id", async (c) => {
  requirePermission(c, "finance.read", "ride.manage");
  const id = c.req.param("id");
  if (!z.string().uuid().safeParse(id).success) throw new ApiError(404, "file_not_found");
  const [f] = (await c.var.db.execute(sql`SELECT id, object_key AS "objectKey", file_name AS "fileName" FROM ride_dispute_files WHERE id = ${id}`)) as unknown as {
    id: string; objectKey: string; fileName: string;
  }[];
  if (!f) throw new ApiError(404, "file_not_found");
  const object = await getObject(c.env, c.var.db, f.objectKey);
  if (!object) throw new ApiError(404, "file_missing");
  await audit(c, "ride_dispute_file.viewed", "ride_dispute_file", f.id);
  return new Response(object.body, {
    headers: { "Content-Type": object.contentType, "Cache-Control": "private, no-store", "Content-Disposition": `inline; filename="${f.fileName.replace(/"/g, "")}"` },
  });
});

/**
 * Decision on a dispute. Wallet payment still held: "release" confirms it for the client (and splits it), "refund" gives it back.
 * Cash: "cash_paid" or "cash_unpaid" records what was established. "dismissed" closes it with no money moved.
 */
mobilityAdminRoutes.post("/disputes/:id", async (c) => {
  const actor = requirePermission(c, "finance.manage", "refunds.manage");
  const id = c.req.param("id");
  if (!z.string().uuid().safeParse(id).success) throw new ApiError(404, "dispute_not_found");
  const input = await parseBody(c, z.object({
    action: z.enum(["release", "refund", "cash_paid", "cash_unpaid", "dismissed"]),
    note: z.string().trim().min(3).max(2000),
  }));
  const db = c.var.db;
  const out = await db.transaction(async (tx) => {
    const rows = await tx.execute(sql`UPDATE ride_disputes SET status = 'resolved', resolution = ${input.action}, decision_note = ${input.note},
        resolved_by = ${actor.id}, resolved_at = now()
      WHERE id = ${id} AND status = 'open' RETURNING ride_id AS "rideId", reference`);
    const d = rows[0] as { rideId: string; reference: string } | undefined;
    if (!d) throw new ApiError(409, "dispute_not_open");
    const [ride] = (await tx.execute(sql`SELECT r.payment_method AS "paymentMethod", r.client_id AS "clientId", co.user_id AS "proUserId"
      FROM rides r LEFT JOIN couriers co ON co.id = r.courier_id WHERE r.id = ${d.rideId}`)) as unknown as { paymentMethod: string; clientId: string; proUserId: string | null }[];
    const cash = ride.paymentMethod === "cash";
    if ((input.action === "release" || input.action === "refund") && cash) throw new ApiError(409, "dispute_action_invalid");
    if ((input.action === "cash_paid" || input.action === "cash_unpaid") && !cash) throw new ApiError(409, "dispute_action_invalid");
    if (input.action === "release" && !(await settleRide(tx, d.rideId, actor.id))) throw new ApiError(409, "payment_not_awaiting_confirmation");
    if (input.action === "refund" && !(await refundRide(tx, d.rideId, actor.id, `Litige ${d.reference} : ${input.note}`.slice(0, 255)))) {
      throw new ApiError(409, "ride_not_refundable");
    }
    return { ...d, ...ride };
  });
  await audit(c, "ride_dispute.resolved", "ride_dispute", id, { action: input.action, note: input.note, rideId: out.rideId });
  for (const u of [out.clientId, out.proUserId]) {
    if (u) await notify(db, u, "ride.dispute_resolved", { fr: `Litige ${out.reference} traité`, en: `Dispute ${out.reference} resolved` },
      { fr: input.note, en: input.note }, rideLink(out.rideId));
  }
  return c.json({ ok: true });
});

/* ---------------- Complaints against professionals ---------------- */

mobilityAdminRoutes.get("/complaints", async (c) => {
  requirePermission(c, "disputes.manage", "ride.manage");
  const { status } = parseQuery(c, z.object({ status: z.enum(["received", "in_review", "resolved", "unfounded", "open"]).default("open") }));
  const rows = await c.var.db.execute(sql`SELECT p.id, p.reference, p.reason, p.status, p.created_at AS "createdAt", p.updated_at AS "updatedAt",
      p.category, p.motif, p.urgency, p.anonymous, p.contact_requested AS "contactRequested",
      cu.first_name || ' ' || cu.last_name AS "clientName", pu.first_name || ' ' || pu.last_name AS "proName", co.plate,
      (SELECT count(*) FROM pro_complaints x WHERE x.courier_id = p.courier_id AND x.status = 'resolved')::int AS "proConfirmedComplaints",
      ${reportsInAlertSql} AS "reportsInAlert"
    FROM pro_complaints p JOIN users cu ON cu.id = p.client_id JOIN couriers co ON co.id = p.courier_id JOIN users pu ON pu.id = co.user_id
    WHERE ${status === "open" ? sql`p.status IN ('received', 'in_review')` : sql`p.status = ${status}`}
    ORDER BY ${status === "open" ? sql`CASE p.urgency WHEN 'urgent' THEN 0 WHEN 'important' THEN 1 ELSE 2 END, p.created_at ASC` : sql`p.created_at DESC`} LIMIT 200`);
  return c.json({ complaints: rows });
});

mobilityAdminRoutes.get("/complaints/:id", async (c) => {
  requirePermission(c, "disputes.manage", "ride.manage");
  const id = c.req.param("id");
  if (!z.string().uuid().safeParse(id).success) throw new ApiError(404, "complaint_not_found");
  const db = c.var.db;
  const [complaint] = (await db.execute(sql`SELECT p.*, cu.first_name || ' ' || cu.last_name AS "clientName", cu.member_id AS "clientMemberId",
      cu.phone AS "clientPhone", cu.email AS "clientEmail", pu.first_name || ' ' || pu.last_name AS "proName", pu.member_id AS "proMemberId",
      pu.phone AS "proPhone", co.plate, co.vehicle_label AS "vehicleLabel", co.rating_avg::float8 AS "proRating", co.rating_count AS "proRatingCount"
    FROM pro_complaints p JOIN users cu ON cu.id = p.client_id JOIN couriers co ON co.id = p.courier_id JOIN users pu ON pu.id = co.user_id
    WHERE p.id = ${id}`)) as unknown as { ride_id: string; courier_id: string }[];
  if (!complaint) throw new ApiError(404, "complaint_not_found");
  const [[ride], files, events, history] = await Promise.all([
    db.execute(sql`SELECT ${RIDE_COLUMNS} FROM rides r JOIN cities ci ON ci.id = r.city_id WHERE r.id = ${complaint.ride_id}`),
    db.execute(sql`SELECT id, file_name AS "fileName", created_at AS "createdAt" FROM pro_complaint_files WHERE complaint_id = ${id}`),
    db.execute(sql`SELECT e.status, e.note, e.measures, e.created_at AS "createdAt", u.first_name || ' ' || u.last_name AS actor
      FROM pro_complaint_events e LEFT JOIN users u ON u.id = e.actor_id WHERE e.complaint_id = ${id} ORDER BY e.created_at`),
    db.execute(sql`SELECT reference, reason, status, created_at AS "createdAt" FROM pro_complaints
      WHERE courier_id = ${complaint.courier_id} AND id <> ${id} ORDER BY created_at DESC LIMIT 20`),
  ]);
  return c.json({ complaint, ride: ride ?? null, files, events, history });
});

mobilityAdminRoutes.get("/complaint-files/:id", async (c) => {
  requirePermission(c, "disputes.manage", "ride.manage");
  const id = c.req.param("id");
  if (!z.string().uuid().safeParse(id).success) throw new ApiError(404, "file_not_found");
  const [f] = (await c.var.db.execute(sql`SELECT id, object_key AS "objectKey", file_name AS "fileName" FROM pro_complaint_files WHERE id = ${id}`)) as unknown as {
    id: string; objectKey: string; fileName: string;
  }[];
  if (!f) throw new ApiError(404, "file_not_found");
  const object = await getObject(c.env, c.var.db, f.objectKey);
  if (!object) throw new ApiError(404, "file_missing");
  await audit(c, "pro_complaint_file.viewed", "pro_complaint_file", f.id);
  return new Response(object.body, {
    headers: { "Content-Type": object.contentType, "Cache-Control": "private, no-store", "Content-Disposition": `inline; filename="${f.fileName.replace(/"/g, "")}"` },
  });
});

/**
 * Handling of a complaint: in review, resolved (founded) or unfounded, with a reply to the client and the measures taken.
 * Nothing is applied to the professional automatically: a measure is a decision written here by a person, after checking.
 */
mobilityAdminRoutes.post("/complaints/:id", async (c) => {
  const actor = requirePermission(c, "disputes.manage", "ride.manage");
  const id = c.req.param("id");
  if (!z.string().uuid().safeParse(id).success) throw new ApiError(404, "complaint_not_found");
  const input = await parseBody(c, z.object({
    status: z.enum(["in_review", "resolved", "unfounded"]),
    response: z.string().trim().min(3).max(4000),
    measures: z.string().trim().max(2000).optional(),
    warnPro: z.boolean().optional(),
  }));
  const db = c.var.db;
  const out = await db.transaction(async (tx) => {
    const rows = await tx.execute(sql`UPDATE pro_complaints SET status = ${input.status}, response = ${input.response},
        measures = coalesce(${input.measures ?? null}, measures), handled_by = ${actor.id}, updated_at = now()
      WHERE id = ${id} AND status IN ('received', 'in_review')
      RETURNING reference, client_id AS "clientId", courier_id AS "courierId", ride_id AS "rideId"`);
    const p = rows[0] as { reference: string; clientId: string; courierId: string; rideId: string } | undefined;
    if (!p) throw new ApiError(409, "complaint_closed");
    await tx.execute(sql`INSERT INTO pro_complaint_events (complaint_id, actor_id, status, note, measures)
      VALUES (${id}, ${actor.id}, ${input.status}, ${input.response}, ${input.measures ?? null})`);
    return p;
  });
  await audit(c, "pro_complaint." + input.status, "pro_complaint", id, { measures: input.measures ?? null, warnPro: input.warnPro ?? false });
  const label = { in_review: { fr: "en cours d'examen", en: "under review" }, resolved: { fr: "traitée", en: "resolved" }, unfounded: { fr: "classée non fondée", en: "closed as unfounded" } }[input.status];
  await notify(db, out.clientId, "complaint.updated", { fr: `Plainte ${out.reference} ${label.fr}`, en: `Complaint ${out.reference} ${label.en}` },
    { fr: input.response, en: input.response }, "/mes-plaintes");
  if (input.status === "resolved" && input.warnPro) {
    const [pro] = (await db.execute(sql`SELECT user_id AS "userId" FROM couriers WHERE id = ${out.courierId}`)) as unknown as { userId: string }[];
    if (pro) await notify(db, pro.userId, "complaint.warning", { fr: "Avertissement de NOHIVO", en: "Warning from NOHIVO" },
      { fr: input.measures || "Une plainte à votre sujet a été vérifiée et retenue.", en: input.measures || "A complaint about you was checked and upheld." }, RIDE_HOME);
  }
  return c.json({ ok: true });
});

/**
 * Reports that put a driver's account on alert (in red for the administration). Nothing happens to the driver automatically:
 * the administrator reads the reports and decides (ask for an explanation, warn by phone, suspend 30 days, take out of service,
 * pass the file to the police, or close the alert). Reports classed unfounded do not count; a closing decision restarts the count.
 */
const REPORTS_BEFORE_ALERT = 2;
const SUSPENSION_DAYS = 30;
const reportsInAlertSql = sql`(SELECT count(*) FROM pro_complaints p WHERE p.courier_id = co.id AND p.status <> 'unfounded'
  AND p.created_at > coalesce(co.complaints_counted_from, '-infinity'::timestamptz))::int`;

/** Tells the administrators who handle reports that a driver's account has just been put on alert. */
async function alertAdmins(c: Ctx, courierId: string): Promise<void> {
  const db = c.var.db;
  const [row] = (await db.execute(sql`SELECT ${reportsInAlertSql} AS n, u.first_name || ' ' || u.last_name AS name, co.plate
    FROM couriers co JOIN users u ON u.id = co.user_id WHERE co.id = ${courierId}`)) as unknown as { n: number; name: string; plate: string }[];
  if (!row || row.n < REPORTS_BEFORE_ALERT) return;
  const admins = (await db.execute(sql`SELECT DISTINCT u.id FROM users u JOIN admin_role_permissions p ON p.role_id = u.admin_role_id
    WHERE p.permission = 'disputes.manage' AND u.status = 'active'`)) as unknown as { id: string }[];
  for (const a of admins) {
    await notify(db, a.id, "courier.flagged", { fr: `Chauffeur signalé ${row.n} fois`, en: `Driver reported ${row.n} times` },
      { fr: `${row.name} (${row.plate}) : compte en rouge, à examiner.`, en: `${row.name} (${row.plate}): account flagged, to review.` }, "/admin/livreurs");
  }
}

const caseLabels = {
  explain: { fr: "Demande d'explication de NOHIVO", en: "NOHIVO asks for an explanation" },
  warn_call: null,
  suspend: { fr: `Compte suspendu ${SUSPENSION_DAYS} jours`, en: `Account suspended for ${SUSPENSION_DAYS} days` },
  disable: { fr: "Compte mis hors service", en: "Account taken out of service" },
  police: null,
  close: null,
} as const;

/**
 * Decision of the administrator on a driver whose account is on alert, recorded in the file's history. Only "explain",
 * "suspend" and "disable" reach the driver; a phone warning and a referral to the police are records, nothing is sent.
 * "suspend", "disable" and "close" end the alert.
 */
mobilityAdminRoutes.post("/couriers/:id/case", async (c) => {
  const actor = requirePermission(c, "disputes.manage", "ride.manage");
  const id = c.req.param("id");
  if (!z.string().uuid().safeParse(id).success) throw new ApiError(404, "courier_not_found");
  const { action, note } = await parseBody(c, z.object({
    action: z.enum(["explain", "warn_call", "suspend", "disable", "police", "close"]),
    note: z.string().trim().max(2000).optional(),
  }));
  if (action !== "close" && !note) throw new ApiError(422, "reason_required");
  const db = c.var.db;
  const ask = action === "explain" || action === "suspend" || action === "disable";
  const ends = action === "suspend" || action === "disable" || action === "close";
  const [row] = (await db.execute(sql`UPDATE couriers SET
      ${action === "suspend" ? sql`ride_status = 'suspended', available = false, suspended_until = now() + make_interval(days => ${SUSPENSION_DAYS}),
        status_reason = ${note!}, status_changed_at = now(), status_changed_by = ${actor.id},`
      : action === "disable" ? sql`ride_status = 'disabled', available = false, suspended_until = NULL,
        status_reason = ${note!}, status_changed_at = now(), status_changed_by = ${actor.id},` : sql``}
      ${ask ? sql`explanation_request = ${note!}, explanation_requested_at = now(), explanation_reply = NULL, explanation_replied_at = NULL,` : sql``}
      ${ends ? sql`complaints_counted_from = now(),` : sql``}
      updated_at = now()
    WHERE id = ${id} RETURNING user_id AS "userId", suspended_until AS "suspendedUntil"`)) as unknown as { userId: string; suspendedUntil: string | null }[];
  if (!row) throw new ApiError(404, "courier_not_found");
  await audit(c, `courier.case_${action}`, "courier", id, { reason: note ?? null });
  const title = caseLabels[action];
  if (title) {
    await notify(db, row.userId, `courier.case_${action}`, title,
      { fr: `${note} Répondez depuis NOHIVO RIDE.`, en: `${note} Reply from NOHIVO RIDE.` }, RIDE_HOME);
  }
  return c.json({ ok: true, suspendedUntil: action === "suspend" ? row.suspendedUntil : null });
});

/* ---------------- Surprise bonus of the month ---------------- */

/** Positive ratings (4 or 5 stars) a driver needs in a month for the surprise bonus. Set in the administration. */
const BONUS_THRESHOLD_KEY = "monthly_bonus_threshold";
const DEFAULT_BONUS_THRESHOLD = 150;

/** Drivers with at least the threshold of positive ratings in the month (YYYY-MM), and the bonus already paid. */
mobilityAdminRoutes.get("/bonuses", async (c) => {
  requirePermission(c, "finance.read");
  const { month } = parseQuery(c, z.object({ month: z.string().regex(/^\d{4}-\d{2}$/).optional() }));
  const m = month ?? new Date().toISOString().slice(0, 7);
  const threshold = await getSetting<number>(c.var.db, BONUS_THRESHOLD_KEY, DEFAULT_BONUS_THRESHOLD);
  const rows = await c.var.db.execute(sql`
    SELECT co.id AS "courierId", u.first_name || ' ' || u.last_name AS name, u.member_id AS "memberId", co.plate, ci.name AS city,
           cn.currency_code AS currency, count(*)::int AS positive,
           b.amount_minor::float8 AS "paidMinor", b.currency_code AS "paidCurrency", b.created_at AS "paidAt"
    FROM rides r JOIN couriers co ON co.id = r.courier_id JOIN users u ON u.id = co.user_id
      JOIN cities ci ON ci.id = co.city_id JOIN countries cn ON cn.code = ci.country_code
      LEFT JOIN courier_monthly_bonuses b ON b.courier_id = co.id AND b.month = ${m + "-01"}::date
    WHERE r.rating >= 4 AND r.status = 'completed'
      AND r.completed_at >= ${m + "-01"}::date AND r.completed_at < (${m + "-01"}::date + interval '1 month')
    GROUP BY co.id, u.first_name, u.last_name, u.member_id, co.plate, ci.name, cn.currency_code, b.amount_minor, b.currency_code, b.created_at
    HAVING count(*) >= ${threshold}
    ORDER BY count(*) DESC`);
  return c.json({ month: m, threshold, drivers: rows });
});

mobilityAdminRoutes.put("/bonuses/threshold", async (c) => {
  const actor = requirePermission(c, "finance.manage", "rates.manage");
  const { threshold } = await parseBody(c, z.object({ threshold: z.number().int().min(1).max(100000) }));
  await setSetting(c.var.db, BONUS_THRESHOLD_KEY, threshold, actor.id);
  await audit(c, "courier.bonus_threshold_updated", "setting", BONUS_THRESHOLD_KEY, { threshold });
  return c.json({ ok: true });
});

/** Pays the surprise bonus of a month from the NOHIVO wallet to the driver's wallet. Once per driver and month. */
mobilityAdminRoutes.post("/bonuses", async (c) => {
  const actor = requirePermission(c, "finance.manage");
  const input = await parseBody(c, z.object({
    courierId: z.string().uuid(),
    month: z.string().regex(/^\d{4}-\d{2}$/),
    amountMinor: z.number().int().positive().max(1e12),
    currency: z.string().length(3).toUpperCase(),
  }));
  const db = c.var.db;
  const threshold = await getSetting<number>(db, BONUS_THRESHOLD_KEY, DEFAULT_BONUS_THRESHOLD);
  const [co] = (await db.execute(sql`SELECT co.user_id AS "userId",
      (SELECT count(*) FROM rides r WHERE r.courier_id = co.id AND r.rating >= 4 AND r.status = 'completed'
        AND r.completed_at >= ${input.month + "-01"}::date AND r.completed_at < (${input.month + "-01"}::date + interval '1 month'))::int AS positive
    FROM couriers co WHERE co.id = ${input.courierId}`)) as unknown as { userId: string; positive: number }[];
  if (!co) throw new ApiError(404, "courier_not_found");
  if (co.positive < threshold) throw new ApiError(409, "bonus_not_reached");
  await db.transaction(async (tx) => {
    const ins = await tx.execute(sql`INSERT INTO courier_monthly_bonuses (courier_id, month, positive_ratings, amount_minor, currency_code, awarded_by)
      VALUES (${input.courierId}, ${input.month + "-01"}::date, ${co.positive}, ${input.amountMinor}, ${input.currency}, ${actor.id})
      ON CONFLICT (courier_id, month) DO NOTHING RETURNING id`);
    if (!ins.length) throw new ApiError(409, "bonus_already_paid");
    const exists = await tx.execute(sql`SELECT 1 FROM wallets WHERE owner = 'platform' AND currency_code = ${input.currency}`);
    if (!exists.length) throw new ApiError(409, "insufficient_funds");
    const note = `Prime surprise ${input.month}`;
    await move(tx, await platformWalletId(tx, input.currency), -input.amountMinor, "performance_reward", { actorId: actor.id, counterpartyId: co.userId, note });
    await move(tx, await walletId(tx, co.userId, input.currency), input.amountMinor, "performance_reward", { actorId: actor.id, note });
  });
  await notify(db, co.userId, "courier.bonus", { fr: "Prime surprise NOHIVO", en: "NOHIVO surprise bonus" },
    { fr: "Merci pour vos excellentes notes ce mois-ci : une prime vient d'être versée sur votre portefeuille.", en: "Thank you for your excellent ratings this month: a bonus was paid to your wallet." }, "/portefeuille");
  await audit(c, "courier.bonus_paid", "courier", input.courierId, input);
  return c.json({ ok: true });
});

/** Records that the platform fee of a ride was paid by the partner, or waives it. */
mobilityAdminRoutes.post("/rides/:id/fee", async (c) => {
  requirePermission(c, "finance.manage", "cash.manage");
  const id = c.req.param("id");
  if (!z.string().uuid().safeParse(id).success) throw new ApiError(404, "ride_not_found");
  const { status } = await parseBody(c, z.object({ status: z.enum(["paid", "waived"]) }));
  const rows = await c.var.db.execute(sql`UPDATE rides SET fee_status = ${status}::commission_status,
      fee_paid_at = ${status === "paid" ? sql`now()` : sql`NULL`}, updated_at = now()
    WHERE id = ${id} AND fee_status = 'due' RETURNING id`);
  if (!rows.length) throw new ApiError(409, "fee_not_due");
  await audit(c, "ride_fee." + status, "ride", id);
  return c.json({ ok: true });
});

/* ---------------- ADMIN › Portefeuilles et annulations (RIDE) ---------------- */

const cancelRulesSchema = z.object({
  perKmMinor: z.number().int().min(0).max(1_000_000),
  capMinor: z.number().int().min(0).max(100_000_000),
  freeSeconds: z.number().int().min(0).max(3600),
  delayFactor: z.number().min(1).max(5),
  delayExtraMin: z.number().int().min(0).max(120),
  idleMin: z.number().int().min(1).max(120),
});
const sanctionsSchema = z.object({
  windowDays: z.number().int().min(1).max(365),
  secondDays: z.number().int().min(1).max(90),
  countLate: z.boolean(),
});

/** Rules of each country: courses (GO) and livraisons (FLASH), and the partners' sanctions. */
mobilityAdminRoutes.get("/cancellations/settings", async (c) => {
  requirePermission(c, "ride.manage", "rates.manage", "finance.read");
  const only = adminZoneCountries(c);
  const countries = (await c.var.db.execute(sql`SELECT code, name_fr AS name, currency_code AS currency FROM countries
    WHERE (active OR launched) ${only ? sql`AND code = ANY(${`{${only.join(",")}}`}::text[])` : sql``} ORDER BY launched DESC, name_fr`)) as unknown as { code: string; name: string; currency: string }[];
  const s = await cancellationSettings(c.var.db);
  const out = countries.map((k) => ({ ...k, go: rulesFrom(s, k.code, "go", k.currency), flash: rulesFrom(s, k.code, "flash", k.currency),
    sanctions: sanctionsFrom(s, k.code) }));
  return c.json({ countries: out });
});

mobilityAdminRoutes.put("/cancellations/settings/:country", async (c) => {
  const admin = requirePermission(c, "ride.manage", "rates.manage");
  const code = c.req.param("country").toUpperCase();
  const only = adminWholeCountries(c);
  if (only && !only.includes(code)) throw new ApiError(403, "admin_other_country");
  const input = await parseBody(c, z.object({ go: cancelRulesSchema, flash: cancelRulesSchema, sanctions: sanctionsSchema }));
  const [k] = await c.var.db.execute(sql`SELECT code FROM countries WHERE code = ${code}`);
  if (!k) throw new ApiError(404, "country_not_found");
  const s: RideCancellationSettings = await cancellationSettings(c.var.db);
  const before = s.countries?.[code] ?? null;
  const next: RideCancellationSettings = { ...s, countries: { ...(s.countries ?? {}), [code]: input } };
  await setSetting(c.var.db, "ride_cancellation", next, admin.id);
  await audit(c, "ride.cancellation_rules", "country", null, { country: code, before, after: input });
  return c.json({ ok: true });
});

/** Every cancellation while a partner was on the way: who, why, km driven, fee paid to the partner, sanction. */
mobilityAdminRoutes.get("/cancellations", async (c) => {
  requirePermission(c, "ride.manage", "rates.manage", "finance.read");
  const q = parseQuery(c, z.object({
    country: z.string().length(2).toUpperCase().optional(),
    kind: z.enum(["client", "courier", "late"]).optional(),
    service: z.enum(["go", "flash"]).optional(),
    days: z.coerce.number().int().min(1).max(365).default(30),
  }));
  const only = adminZoneCountries(c);
  const country = q.country ?? null;
  if (only && country && !only.includes(country)) throw new ApiError(403, "admin_other_country");
  const where = sql`x.created_at > now() - make_interval(days => ${q.days}::int)
    ${country ? sql`AND x.country_code = ${country}` : sql``} ${only ? sql`AND x.country_code = ANY(${`{${only.join(",")}}`}::text[])` : sql``} ${q.kind ? sql`AND x.kind = ${q.kind}` : sql``} ${q.service ? sql`AND x.service = ${q.service}` : sql``}`;
  const rows = await c.var.db.execute(sql`SELECT x.id, x.ride_id AS "rideId", x.kind, x.service, x.country_code AS country,
      x.approach_m AS "approachM", x.fee_minor::float8 AS "feeMinor", x.currency_code AS currency, x.sanction, x.sanction_until AS "sanctionUntil",
      x.reason, x.created_at AS "createdAt",
      cu.first_name || ' ' || cu.last_name AS "clientName", cu.member_id AS "clientMemberId",
      co.id AS "courierId", pu.first_name || ' ' || pu.last_name AS "courierName", pu.member_id AS "courierMemberId"
    FROM ride_cancellations x LEFT JOIN users cu ON cu.id = x.client_id LEFT JOIN couriers co ON co.id = x.courier_id LEFT JOIN users pu ON pu.id = co.user_id
    WHERE ${where} ORDER BY x.created_at DESC LIMIT 300`);
  const totals = await c.var.db.execute(sql`SELECT x.kind, x.currency_code AS currency, count(*)::int AS n, coalesce(sum(x.fee_minor), 0)::float8 AS "feeMinor"
    FROM ride_cancellations x WHERE ${where} GROUP BY x.kind, x.currency_code`);
  return c.json({ cancellations: rows, totals });
});
