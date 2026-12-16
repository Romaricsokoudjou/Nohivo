import { sql, type SQL } from "drizzle-orm";
import type { Database } from "../db/client";
import type { Env } from "../env";
import { ApiError } from "./http";
import { move, walletId, type Executor } from "./wallet";
import { onSubscriptionPaid } from "./referrals";
import { convertMinor, getSetting } from "./money";
import { notify } from "./notify";
import { sendPushToUser } from "./webpush";
import { sendMail } from "./mailer";

/**
 * 30-day subscriptions of NOHIVO professionals: car drivers, motorbike drivers and delivery partners.
 *
 * Each plan has a base price in a reference currency (USD), set by the administration (plan_base_prices),
 * converted into the country's currency at the stored rate. A country can also have its own fixed price
 * (partner_plan_prices); a fixed price of 0 makes the plan free there.
 *
 * A period starts at the exact moment it is paid and lasts the configured number of days. The moment it ends,
 * the partner gets no new orders, cannot go online and is shown as inactive (red badge); their account,
 * history, ratings, documents and wallet stay, and they can still withdraw. Paying again (manually, after an
 * effective payment) reactivates them; an early renewal starts at the end of the current period, so no paid day is lost.
 *
 * Plans rank moto < delivery < car: a higher plan also covers the lower ones, and a partner offering several
 * services needs the highest plan among them (a motorbike driver who also delivers needs the delivery plan).
 */

export const PLANS = ["driver_moto", "delivery", "driver_car"] as const;
export type Plan = (typeof PLANS)[number];

interface Services {
  offersGo: boolean;
  offersFlash: boolean;
  vehicleType: string;
}

/** Plan a partner needs, from the services they offer and their vehicle. */
export function planFor(c: Services): Plan {
  const needed: Plan[] = [];
  if (c.offersGo) needed.push(c.vehicleType === "moto" || c.vehicleType === "moto_duo" ? "driver_moto" : "driver_car");
  if (c.offersFlash) needed.push("delivery");
  if (!needed.length) return "delivery";
  return needed.reduce((a, b) => (PLANS.indexOf(b) > PLANS.indexOf(a) ? b : a));
}

/** Plans whose subscription covers the given plan. */
export function coveringPlans(plan: Plan): Plan[] {
  return PLANS.slice(PLANS.indexOf(plan)) as Plan[];
}

const planList = (plans: Plan[]) => sql.join(plans.map((p) => sql`${p}`), sql`, `);

export interface PlanPrice {
  plan: Plan;
  /** Price in the country's currency; null when no exchange rate is known yet. */
  priceMinor: number | null;
  currencyCode: string;
  durationDays: number;
  /** "country": fixed price of the country; "base": converted base price. */
  source: "country" | "base";
  basePriceMinor: number | null;
  baseCurrency: string | null;
  rate: number | null;
}

/** Price of a plan in a country. */
export async function planPrice(db: Executor, countryCode: string, plan: Plan): Promise<PlanPrice> {
  const [row] = (await db.execute(sql`SELECT co.currency_code AS "countryCurrency",
      pp.price_minor::float8 AS "fixedMinor", pp.currency_code AS "fixedCurrency", pp.duration_days AS "fixedDays",
      bp.price_minor::float8 AS "baseMinor", bp.currency_code AS "baseCurrency", bp.duration_days AS "baseDays"
    FROM countries co
    LEFT JOIN partner_plan_prices pp ON pp.country_code = co.code AND pp.plan = ${plan}::partner_plan
    LEFT JOIN plan_base_prices bp ON bp.plan = ${plan}::partner_plan
    WHERE co.code = ${countryCode}`)) as unknown as {
    countryCurrency: string; fixedMinor: number | null; fixedCurrency: string | null; fixedDays: number | null;
    baseMinor: number | null; baseCurrency: string | null; baseDays: number | null;
  }[];
  if (!row) throw new ApiError(422, "country_unavailable");
  if (row.fixedMinor != null) {
    return { plan, priceMinor: Number(row.fixedMinor), currencyCode: row.fixedCurrency!, durationDays: Number(row.fixedDays ?? 30),
      source: "country", basePriceMinor: null, baseCurrency: null, rate: null };
  }
  const durationDays = Number(row.baseDays ?? 30);
  if (row.baseMinor == null || !row.baseCurrency || Number(row.baseMinor) === 0) {
    return { plan, priceMinor: 0, currencyCode: row.countryCurrency, durationDays, source: "base",
      basePriceMinor: row.baseMinor != null ? Number(row.baseMinor) : null, baseCurrency: row.baseCurrency, rate: null };
  }
  const converted = await convertMinor(db, Number(row.baseMinor), row.baseCurrency, row.countryCurrency);
  return { plan, priceMinor: converted?.amountMinor ?? null, currencyCode: row.countryCurrency, durationDays, source: "base",
    basePriceMinor: Number(row.baseMinor), baseCurrency: row.baseCurrency, rate: converted?.rate ?? null };
}

export interface SubscriptionState extends PlanPrice {
  /** False when the plan is free in the country. */
  required: boolean;
  /** A paid period covers right now. */
  active: boolean;
  /** End of the last paid period that covers the plan, past or future. */
  paidUntil: string | null;
  /** "active" (green badge) or "inactive" (red badge): may the partner receive orders right now. */
  status: "active" | "inactive";
  badge: "green" | "red";
  /** The period running now is the free trial given at approval. */
  trial: boolean;
}

interface CourierRef extends Services {
  id: string;
  cityId: string;
}

export async function subscriptionState(db: Executor, courier: CourierRef): Promise<SubscriptionState> {
  const plan = planFor(courier);
  const plans = coveringPlans(plan);
  const [row] = (await db.execute(sql`
    SELECT ci.country_code AS "countryCode",
           (SELECT max(s.ends_at) FROM courier_subscriptions s WHERE s.courier_id = ${courier.id} AND s.plan::text IN (${planList(plans)})) AS "paidUntil",
           EXISTS (SELECT 1 FROM courier_subscriptions s WHERE s.courier_id = ${courier.id} AND s.plan::text IN (${planList(plans)})
                   AND s.starts_at <= now() AND s.ends_at > now()) AS active,
           EXISTS (SELECT 1 FROM courier_subscriptions s WHERE s.courier_id = ${courier.id} AND s.method = 'trial'
                   AND s.starts_at <= now() AND s.ends_at > now()) AS trial
    FROM cities ci WHERE ci.id = ${courier.cityId}`)) as unknown as { countryCode: string; paidUntil: string | Date | null; active: boolean; trial: boolean }[];
  if (!row) throw new ApiError(422, "city_invalid");
  const price = await planPrice(db, row.countryCode, plan);
  const required = price.priceMinor !== 0;
  const active = Boolean(row.active);
  const works = !required || active;
  return {
    ...price,
    required,
    active,
    paidUntil: row.paidUntil ? new Date(row.paidUntil).toISOString() : null,
    status: works ? "active" : "inactive",
    badge: works ? "green" : "red",
    trial: Boolean(row.trial),
  };
}

export const DEFAULT_TRIAL_DAYS = 10;

/**
 * Free trial of a driver or delivery partner (Romaric, 2026-12-16): given once, when the file is first approved, as a
 * period at 0 that covers every plan (method "trial"). When it ends the partner goes offline by the usual rule, until the
 * monthly subscription is paid; reminders and the end notice are those of any period. The days are set in ADMIN
 * (courier_trial_days, 0 = no trial). Returns the end date in words, or null when no trial was given.
 */
export async function startTrial(db: Executor, courierId: string): Promise<{ fr: string; en: string } | null> {
  const days = await getSetting<number>(db, "courier_trial_days", DEFAULT_TRIAL_DAYS);
  if (!Number.isFinite(days) || days <= 0) return null;
  const rows = (await db.execute(sql`INSERT INTO courier_subscriptions (courier_id, plan, price_minor, currency_code, starts_at, ends_at, method, note)
    SELECT co.id, 'driver_car', 0, cn.currency_code, now(), now() + make_interval(days => ${Math.floor(days)}), 'trial', ${`Essai gratuit ${Math.floor(days)} jours`}
    FROM couriers co JOIN cities ci ON ci.id = co.city_id JOIN countries cn ON cn.code = ci.country_code
    WHERE co.id = ${courierId} AND NOT EXISTS (SELECT 1 FROM courier_subscriptions s WHERE s.courier_id = co.id AND s.method = 'trial')
    RETURNING ends_at AS "endsAt"`)) as unknown as { endsAt: string | Date }[];
  if (!rows.length) return null;
  const end = new Date(rows[0].endsAt);
  return { fr: fmtDate(end, "fr"), en: fmtDate(end, "en") };
}

/** True when the partner may go online and take rides. */
export function canWork(s: SubscriptionState) {
  return !s.required || s.active;
}

const PLAN_SQL = sql`(CASE WHEN co.offers_go AND co.vehicle_type NOT IN ('moto', 'moto_duo') THEN 'driver_car'
  WHEN co.offers_flash THEN 'delivery' WHEN co.offers_go THEN 'driver_moto' ELSE 'delivery' END)`;
const ORDER_SQL = sql`ARRAY['driver_moto', 'delivery', 'driver_car']`;

/**
 * SQL condition, for a couriers row aliased `co` joined to its city `ci`,
 * that is true when the partner owes no subscription or has one running at this very moment.
 */
export function coveredSql(): SQL {
  return sql`(coalesce(
      (SELECT pp.price_minor FROM partner_plan_prices pp WHERE pp.country_code = ci.country_code AND pp.plan::text = ${PLAN_SQL}),
      (SELECT bp.price_minor FROM plan_base_prices bp WHERE bp.plan::text = ${PLAN_SQL}), 0) = 0
    OR EXISTS (SELECT 1 FROM courier_subscriptions s WHERE s.courier_id = co.id AND s.starts_at <= now() AND s.ends_at > now()
               AND array_position(${ORDER_SQL}, s.plan::text) >= array_position(${ORDER_SQL}, ${PLAN_SQL})))`;
}

/**
 * Records one paid period, starting at the end of the current one so that an early renewal loses nothing.
 * A partner may pay ahead while at most one period remains. With method "wallet" the price is taken from the
 * partner's wallet in the same transaction; "cash" is a payment received by the NOHIVO team.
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
    if (!state.required) throw new ApiError(409, "subscription_not_required");
    if (state.priceMinor == null) throw new ApiError(409, "exchange_rate_unavailable");
    const now = Date.now();
    const from = state.paidUntil && new Date(state.paidUntil).getTime() > now ? new Date(state.paidUntil) : new Date(now);
    if (from.getTime() - now > state.durationDays * 86_400_000) throw new ApiError(409, "subscription_already_paid");
    const to = new Date(from.getTime() + state.durationDays * 86_400_000);
    if (method === "wallet") {
      const wallet = await walletId(tx, courier.userId, state.currencyCode);
      await move(tx, wallet, -state.priceMinor, "subscription", { actorId, note: `Abonnement ${state.durationDays} jours` });
    }
    const [row] = await tx.execute(sql`INSERT INTO courier_subscriptions (courier_id, plan, price_minor, currency_code, starts_at, ends_at, method,
        recorded_by, note, base_price_minor, base_currency, exchange_rate)
      VALUES (${courier.id}, ${state.plan}, ${state.priceMinor}, ${state.currencyCode}, ${from.toISOString()}, ${to.toISOString()}, ${method},
        ${actorId}, ${note ?? null}, ${state.basePriceMinor}, ${state.baseCurrency}, ${state.rate})
      RETURNING id, starts_at AS "startsAt", ends_at AS "endsAt"`);
    const sub = row as { id: string; startsAt: string; endsAt: string };
    // The payment is confirmed: the partner's direct sponsor earns their commission.
    await onSubscriptionPaid(tx, { id: sub.id, partnerUserId: courier.userId, priceMinor: state.priceMinor, currency: state.currencyCode });
    return sub;
  });
}

/* ------------------------------------------------------------------ */
/* Reminders                                                           */
/* ------------------------------------------------------------------ */

const DEFAULT_REMINDER_HOURS = [48, 24];

function fmtDate(d: Date, lang: string) {
  return d.toLocaleString(lang === "en" ? "en-GB" : "fr-FR", { dateStyle: "long", timeStyle: "short", timeZone: "Africa/Douala" });
}

/**
 * Scheduled task: reminds partners before their period ends (by default 48 h and 24 h before) and tells them
 * when it has ended, in the app, by push notification and by e-mail. Each notice is sent once per period end.
 * An ended period also takes the partner offline (they already receive no order from that very second).
 */
export async function sendSubscriptionNotices(env: Env, db: Database) {
  const hours = (await getSetting<number[]>(db, "subscription_reminder_hours", DEFAULT_REMINDER_HOURS))
    .filter((h) => Number.isFinite(h) && h > 0).sort((a, b) => a - b);
  const maxH = hours.length ? hours[hours.length - 1] : 0;
  const rows = (await db.execute(sql`
    WITH last AS (SELECT s.courier_id, max(s.ends_at) AS ends_at FROM courier_subscriptions s GROUP BY s.courier_id)
    SELECT co.id, co.user_id AS "userId", l.ends_at AS "endsAt", u.email, u.language,
           (SELECT s.method FROM courier_subscriptions s WHERE s.courier_id = co.id ORDER BY s.ends_at DESC LIMIT 1) = 'trial' AS trial
    FROM last l JOIN couriers co ON co.id = l.courier_id JOIN users u ON u.id = co.user_id
    WHERE l.ends_at > now() - interval '3 days' AND l.ends_at <= now() + make_interval(hours => ${maxH})`)) as unknown as {
    id: string; userId: string; endsAt: string | Date; email: string | null; language: string; trial: boolean;
  }[];
  let sent = 0;
  for (const r of rows) {
    const end = new Date(r.endsAt);
    const left = (end.getTime() - Date.now()) / 3_600_000;
    const kind = left <= 0 ? "expired" : (() => { const h = hours.find((x) => left <= x); return h ? `h${h}` : null; })();
    if (!kind) continue;
    const inserted = await db.execute(sql`INSERT INTO subscription_notices (courier_id, period_end, kind)
      VALUES (${r.id}, ${end.toISOString()}, ${kind}) ON CONFLICT DO NOTHING RETURNING id`);
    if (!inserted.length) continue;
    sent++;
    const when = fmtDate(end, r.language);
    const expired = kind === "expired";
    if (expired) await db.execute(sql`UPDATE couriers SET available = false, updated_at = now() WHERE id = ${r.id} AND available`);
    const title = r.trial
      ? (expired ? { fr: "Essai gratuit terminé", en: "Free trial ended" } : { fr: "Votre essai gratuit se termine bientôt", en: "Your free trial ends soon" })
      : expired
      ? { fr: "Abonnement expiré", en: "Subscription expired" }
      : { fr: "Votre abonnement se termine bientôt", en: "Your subscription ends soon" };
    const body = expired
      ? (r.trial
        ? { fr: "Vous êtes hors service. Payez votre abonnement mensuel pour revenir en ligne.", en: "You are out of service. Pay your monthly subscription to go back online." }
        : { fr: "Vous ne recevez plus de commandes. Renouvelez pour revenir en ligne.", en: "You no longer receive orders. Renew to go back online." })
      : r.trial
      ? { fr: `Fin le ${when}. Payez votre abonnement mensuel pour continuer à recevoir des commandes.`, en: `Ends on ${when}. Pay your monthly subscription to keep receiving orders.` }
      : { fr: `Fin le ${when}. Renouvelez pour continuer à recevoir des commandes.`, en: `Ends on ${when}. Renew to keep receiving orders.` };
    await notify(db, r.userId, expired ? "courier.subscription_expired" : "courier.subscription_reminder", title, body, "/ride");
    const en = r.language === "en";
    await sendPushToUser(env, db, r.userId, { kind: "notice", title: en ? title.en : title.fr, body: en ? body.en : body.fr,
      tag: `subscription-${r.id}`, url: "/ride" }, { ttl: 86_400, urgency: "normal" }).catch(() => 0);
    if (r.email) {
      await sendMail(env, { to: r.email, subject: `NOHIVO : ${en ? title.en : title.fr}`, text: `${en ? body.en : body.fr}\n\nhttps://nohivo.space/ride` })
        .catch((e) => console.error("subscription mail failed", e));
    }
  }
  return sent;
}
