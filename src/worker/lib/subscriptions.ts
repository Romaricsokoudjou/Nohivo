import { sql, type SQL } from "drizzle-orm";
import type { Database } from "../db/client";
import { ApiError } from "./http";
import { move, walletId, type Executor } from "./wallet";
import { onSubscriptionPaid } from "./referrals";

/**
 * 30-day subscriptions of NOHIVO FLASH riders and NOHIVO GO drivers.
 *
 * Partners pay a fixed price per period instead of a share of each ride:
 * car drivers, motorbike drivers and delivery riders each have their own price, set per country.
 * A country without a price for a plan does not charge it: its partners work for free.
 * A higher plan also covers the lower ones (a car driver who also delivers pays only the car price).
 */

export const PLANS = ["delivery", "driver_moto", "driver_car"] as const;
export type Plan = (typeof PLANS)[number];

/** Plan a partner needs, from the services they offer and their vehicle. */
export function planFor(c: { offersGo: boolean; vehicleType: string }): Plan {
  if (c.offersGo) return c.vehicleType === "car" ? "driver_car" : "driver_moto";
  return "delivery";
}

/** Plans whose subscription covers the given plan. */
export function coveringPlans(plan: Plan): Plan[] {
  return PLANS.slice(PLANS.indexOf(plan)) as Plan[];
}

const planList = (plans: Plan[]) => sql.join(plans.map((p) => sql`${p}`), sql`, `);

export interface SubscriptionState {
  plan: Plan;
  /** False when the country has no price for this plan. */
  required: boolean;
  priceMinor: number | null;
  currencyCode: string | null;
  durationDays: number;
  /** A paid period covers right now. */
  active: boolean;
  /** End of the last paid period that covers the plan, past or future. */
  paidUntil: string | null;
}

interface CourierRef {
  id: string;
  cityId: string;
  offersGo: boolean;
  vehicleType: string;
}

export async function subscriptionState(db: Executor, courier: CourierRef): Promise<SubscriptionState> {
  const plan = planFor(courier);
  const plans = coveringPlans(plan);
  const [row] = (await db.execute(sql`
    SELECT p.price_minor::float8 AS "priceMinor", p.currency_code AS "currencyCode", p.duration_days AS "durationDays",
           (SELECT max(s.ends_at) FROM courier_subscriptions s WHERE s.courier_id = ${courier.id} AND s.plan::text IN (${planList(plans)})) AS "paidUntil",
           EXISTS (SELECT 1 FROM courier_subscriptions s WHERE s.courier_id = ${courier.id} AND s.plan::text IN (${planList(plans)})
                   AND s.starts_at <= now() AND s.ends_at > now()) AS active
    FROM cities ci
    LEFT JOIN partner_plan_prices p ON p.country_code = ci.country_code AND p.plan = ${plan}::partner_plan
    WHERE ci.id = ${courier.cityId}`)) as unknown as {
    priceMinor: number | null;
    currencyCode: string | null;
    durationDays: number | null;
    paidUntil: string | Date | null;
    active: boolean;
  }[];
  const required = row?.priceMinor != null && Number(row.priceMinor) > 0;
  const paidUntil = row?.paidUntil ? new Date(row.paidUntil).toISOString() : null;
  return {
    plan,
    required,
    priceMinor: row?.priceMinor != null ? Number(row.priceMinor) : null,
    currencyCode: row?.currencyCode ?? null,
    durationDays: Number(row?.durationDays ?? 30),
    active: Boolean(row?.active),
    paidUntil,
  };
}

/** True when the partner may go online and take rides. */
export function canWork(s: SubscriptionState) {
  return !s.required || s.active;
}

/**
 * SQL condition, for a couriers row aliased `co` joined to its city `ci`,
 * that is true when the partner owes no subscription or has one running now.
 */
export function coveredSql(): SQL {
  const plan = sql`(CASE WHEN co.offers_go THEN (CASE WHEN co.vehicle_type = 'car' THEN 'driver_car' ELSE 'driver_moto' END) ELSE 'delivery' END)`;
  const order = sql`ARRAY['delivery', 'driver_moto', 'driver_car']`;
  return sql`(NOT EXISTS (SELECT 1 FROM partner_plan_prices pp WHERE pp.country_code = ci.country_code AND pp.plan::text = ${plan} AND pp.price_minor > 0)
    OR EXISTS (SELECT 1 FROM courier_subscriptions s WHERE s.courier_id = co.id AND s.starts_at <= now() AND s.ends_at > now()
               AND array_position(${order}, s.plan::text) >= array_position(${order}, ${plan})))`;
}

/** A partner may pay ahead, but not for more than one extra period. */
const MAX_AHEAD_DAYS = 3;

/**
 * Records one paid period, starting at the end of the current one so that an early renewal loses nothing.
 * With method "wallet" the price is taken from the partner's wallet in the same transaction.
 */
export async function addSubscription(
  db: Database,
  courier: CourierRef & { userId: string },
  method: "wallet" | "cash",
  actorId: string,
  note?: string | null,
) {
  return db.transaction(async (tx) => {
    // One payment at a time per partner.
    await tx.execute(sql`SELECT id FROM couriers WHERE id = ${courier.id} FOR UPDATE`);
    const state = await subscriptionState(tx, courier);
    if (!state.required || state.priceMinor == null || !state.currencyCode) throw new ApiError(409, "subscription_not_required");
    const now = Date.now();
    const from = state.paidUntil && new Date(state.paidUntil).getTime() > now ? new Date(state.paidUntil) : new Date(now);
    if (from.getTime() - now > MAX_AHEAD_DAYS * 86_400_000) throw new ApiError(409, "subscription_already_paid");
    const to = new Date(from.getTime() + state.durationDays * 86_400_000);
    if (method === "wallet") {
      const wallet = await walletId(tx, courier.userId, state.currencyCode);
      await move(tx, wallet, -state.priceMinor, "subscription", { actorId, note: `Abonnement ${state.durationDays} jours` });
    }
    const [row] = await tx.execute(sql`INSERT INTO courier_subscriptions (courier_id, plan, price_minor, currency_code, starts_at, ends_at, method, recorded_by, note)
      VALUES (${courier.id}, ${state.plan}, ${state.priceMinor}, ${state.currencyCode}, ${from.toISOString()}, ${to.toISOString()}, ${method}, ${actorId}, ${note ?? null})
      RETURNING id, starts_at AS "startsAt", ends_at AS "endsAt"`);
    const sub = row as { id: string; startsAt: string; endsAt: string };
    // The payment is confirmed: the partner's direct sponsor earns their commission.
    await onSubscriptionPaid(tx, { id: sub.id, partnerUserId: courier.userId, priceMinor: state.priceMinor, currency: state.currencyCode });
    return sub;
  });
}
