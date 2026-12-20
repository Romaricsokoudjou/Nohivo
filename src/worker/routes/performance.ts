import { Hono } from "hono";
import { sql } from "drizzle-orm";
import { z } from "zod";
import type { AppEnv } from "../env";
import { ApiError, parseBody, parseQuery } from "../lib/http";
import { requirePermission, requireUser } from "../lib/session";
import { audit } from "../lib/audit";
import { notify } from "../lib/notify";
import { move, platformWalletId, walletId } from "../lib/wallet";
import { coveredSql } from "../lib/subscriptions";
import {
  checkCriteria, getPerformanceSettings, performanceRanking, periodBounds, todayIn, type Period, type RewardCriteria,
} from "../lib/performance";

/**
 * Performance, rankings and rewards of NOHIVO professionals (mounted under /me/performance and /admin/performance),
 * and the administration's overview of the business model (/admin/performance/overview).
 */
export const performanceRoutes = new Hono<AppEnv>();
export const performanceAdminRoutes = new Hono<AppEnv>();

const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

/* ------------------------------------------------------------------ */
/* Professional                                                        */
/* ------------------------------------------------------------------ */

/** Today's counters against the daily goal, ranks of the day, week and month in the country, history and awards. */
performanceRoutes.get("/", async (c) => {
  const user = requireUser(c);
  const db = c.var.db;
  const [courier] = (await db.execute(sql`SELECT co.id, ci.country_code AS "countryCode", ci.timezone, co.rating_avg::float8 AS "ratingAvg",
      co.rating_count AS "ratingCount" FROM couriers co JOIN cities ci ON ci.id = co.city_id WHERE co.user_id = ${user.id}`)) as unknown as {
    id: string; countryCode: string; timezone: string; ratingAvg: number; ratingCount: number;
  }[];
  if (!courier) throw new ApiError(404, "courier_not_found");
  const { dailyPassengerGoal: goal } = await getPerformanceSettings(db);
  const today = todayIn(courier.timezone);
  const ranks: Record<string, { rank: number | null; of: number; passengers: number; rides: number; qualifyingDays: number }> = {};
  for (const period of ["day", "week", "month"] as Period[]) {
    const b = periodBounds(period, today);
    const all = await performanceRanking(db, { ...b, countryCode: courier.countryCode, goal });
    const mine = all.find((x) => x.courierId === courier.id);
    ranks[period] = { rank: mine?.rank ?? null, of: all.length, passengers: mine?.passengers ?? 0, rides: mine?.rides ?? 0, qualifyingDays: mine?.qualifyingDays ?? 0 };
  }
  const history = await db.execute(sql`SELECT (r.completed_at AT TIME ZONE ci.timezone)::date AS day,
      sum(CASE WHEN r.service = 'go' THEN coalesce(r.passengers, 1) ELSE 0 END)::int AS passengers, count(*)::int AS rides
    FROM rides r JOIN cities ci ON ci.id = r.city_id
    WHERE r.courier_id = ${courier.id} AND r.status = 'completed' AND (r.payment_method = 'cash' OR r.payment_state = 'paid')
      AND r.completed_at > now() - interval '31 days'
    GROUP BY 1 ORDER BY 1 DESC`);
  const [complaints] = await db.execute(sql`SELECT count(*) FILTER (WHERE status = 'resolved')::int AS confirmed, count(*)::int AS total
    FROM pro_complaints WHERE courier_id = ${courier.id}`);
  const awards = await db.execute(sql`SELECT a.period_start AS "periodStart", a.rank, a.amount_minor::float8 AS "amountMinor", a.currency_code AS currency,
      a.paid, p.name, p.reward_label AS "rewardLabel" FROM reward_awards a JOIN reward_programs p ON p.id = a.program_id
    WHERE a.courier_id = ${courier.id} ORDER BY a.created_at DESC LIMIT 12`);
  return c.json({
    goal, today: ranks.day, week: ranks.week, month: ranks.month, history,
    satisfaction: { ratingAvg: courier.ratingAvg, ratingCount: courier.ratingCount }, complaints, awards,
  });
});

/* ------------------------------------------------------------------ */
/* Administration                                                      */
/* ------------------------------------------------------------------ */

/** Daily, weekly or monthly ranking of a country's professionals. */
performanceAdminRoutes.get("/rankings", async (c) => {
  requirePermission(c, "finance.read");
  const q = parseQuery(c, z.object({ period: z.enum(["day", "week", "month"]).default("day"), date: date.optional(), country: z.string().length(2).toUpperCase() }));
  const db = c.var.db;
  const [country] = (await db.execute(sql`SELECT timezone FROM countries WHERE code = ${q.country}`)) as unknown as { timezone: string }[];
  if (!country) throw new ApiError(422, "country_unavailable");
  const { dailyPassengerGoal: goal } = await getPerformanceSettings(db);
  const bounds = periodBounds(q.period, q.date ?? todayIn(country.timezone));
  const ranking = await performanceRanking(db, { ...bounds, countryCode: q.country, goal });
  return c.json({ ...bounds, goal, ranking });
});

const criteriaSchema = z.object({
  minQualifyingDays: z.number().int().min(0).max(31).optional(),
  minPassengers: z.number().int().min(0).max(100000).optional(),
  minRides: z.number().int().min(0).max(100000).optional(),
  minActiveDays: z.number().int().min(0).max(31).optional(),
  minRating: z.number().min(0).max(5).optional(),
  minRatingCount: z.number().int().min(0).max(10000).optional(),
  maxConfirmedComplaints: z.number().int().min(0).max(1000).optional(),
});
const programSchema = z.object({
  name: z.string().trim().min(3).max(120),
  countryCode: z.string().length(2).toUpperCase().nullable().optional(),
  criteria: criteriaSchema,
  winners: z.number().int().min(1).max(100),
  rewardLabel: z.string().trim().max(255).nullable().optional(),
  rewardMinor: z.number().int().positive().max(1e10).nullable().optional(),
  currencyCode: z.string().length(3).toUpperCase().nullable().optional(),
  active: z.boolean().default(true),
}).refine((v) => v.rewardMinor == null || !!v.currencyCode, { message: "currency_required", path: ["currencyCode"] });

performanceAdminRoutes.get("/programs", async (c) => {
  requirePermission(c, "finance.read");
  const [programs, settings] = await Promise.all([
    c.var.db.execute(sql`SELECT id, name, country_code AS "countryCode", criteria, winners, reward_label AS "rewardLabel",
        reward_minor::float8 AS "rewardMinor", currency_code AS "currencyCode", active, updated_at AS "updatedAt",
        (SELECT count(*) FROM reward_awards a WHERE a.program_id = reward_programs.id)::int AS awards
      FROM reward_programs ORDER BY active DESC, created_at DESC`),
    getPerformanceSettings(c.var.db),
  ]);
  return c.json({ programs, settings });
});

performanceAdminRoutes.post("/programs", async (c) => {
  const actor = requirePermission(c, "finance.manage");
  const p = await parseBody(c, programSchema);
  const [row] = await c.var.db.execute(sql`INSERT INTO reward_programs (name, country_code, criteria, winners, reward_label, reward_minor, currency_code, active, created_by)
    VALUES (${p.name}, ${p.countryCode ?? null}, ${JSON.stringify(p.criteria)}::jsonb, ${p.winners}, ${p.rewardLabel ?? null}, ${p.rewardMinor ?? null},
      ${p.rewardMinor ? p.currencyCode! : null}, ${p.active}, ${actor.id}) RETURNING id`);
  await audit(c, "reward_program.created", "reward_program", (row as { id: string }).id, p);
  return c.json({ program: row }, 201);
});

performanceAdminRoutes.put("/programs/:id", async (c) => {
  requirePermission(c, "finance.manage");
  const id = c.req.param("id");
  if (!z.string().uuid().safeParse(id).success) throw new ApiError(404, "program_not_found");
  const p = await parseBody(c, programSchema);
  const rows = await c.var.db.execute(sql`UPDATE reward_programs SET name = ${p.name}, country_code = ${p.countryCode ?? null},
      criteria = ${JSON.stringify(p.criteria)}::jsonb, winners = ${p.winners}, reward_label = ${p.rewardLabel ?? null},
      reward_minor = ${p.rewardMinor ?? null}, currency_code = ${p.rewardMinor ? p.currencyCode! : null}, active = ${p.active}, updated_at = now()
    WHERE id = ${id} RETURNING id`);
  if (!rows.length) throw new ApiError(404, "program_not_found");
  await audit(c, "reward_program.updated", "reward_program", id, p);
  return c.json({ ok: true });
});

async function loadProgram(c: { var: AppEnv["Variables"] }, id: string) {
  if (!z.string().uuid().safeParse(id).success) throw new ApiError(404, "program_not_found");
  const [p] = (await c.var.db.execute(sql`SELECT id, name, country_code AS "countryCode", criteria, winners, reward_label AS "rewardLabel",
      reward_minor::float8 AS "rewardMinor", currency_code AS "currencyCode", active FROM reward_programs WHERE id = ${id}`)) as unknown as {
    id: string; name: string; countryCode: string | null; criteria: RewardCriteria; winners: number; rewardLabel: string | null;
    rewardMinor: number | null; currencyCode: string | null; active: boolean;
  }[];
  if (!p) throw new ApiError(404, "program_not_found");
  return p;
}

/** Ranking of a month for a programme, each professional marked eligible or not with the conditions that fail. */
performanceAdminRoutes.get("/programs/:id/candidates", async (c) => {
  requirePermission(c, "finance.read");
  const { month } = parseQuery(c, z.object({ month: z.string().regex(/^\d{4}-\d{2}$/) }));
  const p = await loadProgram(c, c.req.param("id"));
  const db = c.var.db;
  const { dailyPassengerGoal: goal } = await getPerformanceSettings(db);
  const bounds = periodBounds("month", `${month}-01`);
  const ranking = await performanceRanking(db, { ...bounds, countryCode: p.countryCode ?? undefined, goal });
  const awarded = (await db.execute(sql`SELECT courier_id AS "courierId" FROM reward_awards WHERE program_id = ${p.id} AND period_start = ${bounds.from}::date`)) as unknown as { courierId: string }[];
  const done = new Set(awarded.map((a) => a.courierId));
  const candidates = ranking.map((r) => ({ ...r, ...checkCriteria(r, p.criteria), awarded: done.has(r.courierId) }));
  return c.json({ program: p, ...bounds, goal, candidates });
});

/**
 * Records the rewards of a month for the chosen professionals, who must meet the programme's conditions.
 * With pay = true and an amount set on the programme, the amount is paid from the NOHIVO wallet into each winner's wallet.
 */
performanceAdminRoutes.post("/programs/:id/awards", async (c) => {
  const actor = requirePermission(c, "finance.manage");
  const input = await parseBody(c, z.object({
    month: z.string().regex(/^\d{4}-\d{2}$/),
    courierIds: z.array(z.string().uuid()).min(1).max(100),
    pay: z.boolean().default(false),
    note: z.string().trim().max(500).optional(),
  }));
  const p = await loadProgram(c, c.req.param("id"));
  if (!p.active) throw new ApiError(409, "program_inactive");
  if (input.courierIds.length > p.winners) throw new ApiError(422, "too_many_winners");
  if (input.pay && !p.rewardMinor) throw new ApiError(422, "reward_amount_missing");
  const db = c.var.db;
  const { dailyPassengerGoal: goal } = await getPerformanceSettings(db);
  const bounds = periodBounds("month", `${input.month}-01`);
  if (new Date(`${bounds.to}T23:59:59Z`).getTime() > Date.now() + 86_400_000) throw new ApiError(409, "period_not_over");
  const ranking = await performanceRanking(db, { ...bounds, countryCode: p.countryCode ?? undefined, goal });
  const winners = input.courierIds.map((id) => {
    const r = ranking.find((x) => x.courierId === id);
    if (!r || !checkCriteria(r, p.criteria).eligible) throw new ApiError(422, "courier_not_eligible");
    return r;
  });
  const created = await db.transaction(async (tx) => {
    const out: { courierId: string; userId: string }[] = [];
    for (const w of winners) {
      const rows = await tx.execute(sql`INSERT INTO reward_awards (program_id, period_start, courier_id, rank, metrics, amount_minor, currency_code, paid, note, awarded_by)
        VALUES (${p.id}, ${bounds.from}::date, ${w.courierId}, ${w.rank}, ${JSON.stringify(w)}::jsonb, ${p.rewardMinor}, ${p.rewardMinor ? p.currencyCode : null},
          ${input.pay}, ${input.note ?? null}, ${actor.id})
        ON CONFLICT (program_id, period_start, courier_id) DO NOTHING RETURNING id`);
      if (!rows.length) throw new ApiError(409, "already_awarded");
      const [{ userId }] = (await tx.execute(sql`SELECT user_id AS "userId" FROM couriers WHERE id = ${w.courierId}`)) as unknown as { userId: string }[];
      if (input.pay && p.rewardMinor && p.currencyCode) {
        const note = `${p.name} · ${input.month}`;
        await move(tx, await platformWalletId(tx, p.currencyCode), -p.rewardMinor, "performance_reward", { actorId: actor.id, counterpartyId: userId, note });
        await move(tx, await walletId(tx, userId, p.currencyCode), p.rewardMinor, "performance_reward", { actorId: actor.id, note });
      }
      out.push({ courierId: w.courierId, userId });
    }
    return out;
  });
  await audit(c, "reward_awards.created", "reward_program", p.id, { month: input.month, courierIds: input.courierIds, pay: input.pay });
  for (const w of created) {
    await notify(db, w.userId, "performance.reward", { fr: "Récompense NOHIVO", en: "NOHIVO reward" },
      { fr: `${p.name} : félicitations !${p.rewardLabel ? ` ${p.rewardLabel}` : ""}`, en: `${p.name}: congratulations!${p.rewardLabel ? ` ${p.rewardLabel}` : ""}` }, "/ride");
  }
  return c.json({ awarded: created.length }, 201);
});

/* ------------------------------------------------------------------ */
/* Overview of the business model                                      */
/* ------------------------------------------------------------------ */

/** Subscriptions, money flows and professionals of a country over a period, for the administration's dashboard. */
performanceAdminRoutes.get("/overview", async (c) => {
  requirePermission(c, "finance.read");
  const q = parseQuery(c, z.object({ country: z.string().length(2).toUpperCase(), from: date.optional(), to: date.optional() }));
  const db = c.var.db;
  const to = q.to ?? new Date().toISOString().slice(0, 10);
  const from = q.from ?? new Date(Date.now() - 29 * 86_400_000).toISOString().slice(0, 10);
  const range = (col: string) => sql`${sql.raw(col)}::date BETWEEN ${from}::date AND ${to}::date`;
  const [subscriptions, money, cash, withdrawals, pros] = await Promise.all([
    db.execute(sql`SELECT
        count(*) FILTER (WHERE x.plan = 'driver_car' AND x.covered)::int AS "carActive",
        count(*) FILTER (WHERE x.plan = 'driver_moto' AND x.covered)::int AS "motoActive",
        count(*) FILTER (WHERE x.plan = 'delivery' AND x.covered)::int AS "deliveryActive",
        count(*) FILTER (WHERE NOT x.covered AND x.until IS NOT NULL)::int AS expired,
        count(*) FILTER (WHERE x.covered AND x.until < now() + interval '3 days')::int AS "toRenew",
        (SELECT count(*) FROM courier_subscriptions s JOIN couriers c2 ON c2.id = s.courier_id JOIN cities ci2 ON ci2.id = c2.city_id
          WHERE ci2.country_code = ${q.country} AND ${range("s.created_at")}
            AND s.method <> 'trial'
            AND EXISTS (SELECT 1 FROM courier_subscriptions p WHERE p.courier_id = s.courier_id AND p.created_at < s.created_at AND p.method <> 'trial'))::int AS renewals,
        (SELECT coalesce(sum(s.price_minor), 0) FROM courier_subscriptions s JOIN couriers c2 ON c2.id = s.courier_id JOIN cities ci2 ON ci2.id = c2.city_id
          WHERE ci2.country_code = ${q.country} AND ${range("s.created_at")})::float8 AS "revenueMinor"
      FROM (SELECT CASE WHEN co.offers_go AND co.vehicle_type NOT IN ('moto', 'moto_duo') THEN 'driver_car' WHEN co.offers_flash THEN 'delivery'
                        WHEN co.offers_go THEN 'driver_moto' ELSE 'delivery' END AS plan,
                   ${coveredSql()} AS covered, (SELECT max(s.ends_at) FROM courier_subscriptions s WHERE s.courier_id = co.id) AS until
            FROM couriers co JOIN cities ci ON ci.id = co.city_id WHERE ci.country_code = ${q.country} AND co.verification_status = 'approved') x`),
    db.execute(sql`SELECT s.currency_code AS currency, count(*)::int AS payments, sum(s.total_minor)::float8 AS "electronicMinor",
        sum(s.client_minor)::float8 AS "bonusMinor", sum(s.referrer_minor)::float8 AS "referralMinor",
        sum(s.platform_minor)::float8 AS "platformMinor", sum(s.pro_minor)::float8 AS "proMinor"
      FROM ride_settlements s JOIN rides r ON r.id = s.ride_id JOIN cities ci ON ci.id = r.city_id
      WHERE ci.country_code = ${q.country} AND ${range("s.created_at")} GROUP BY s.currency_code`),
    db.execute(sql`SELECT r.currency_code AS currency, count(*)::int AS rides, sum(r.price_minor)::float8 AS "cashMinor"
      FROM rides r JOIN cities ci ON ci.id = r.city_id
      WHERE ci.country_code = ${q.country} AND r.status = 'completed' AND r.payment_method = 'cash' AND ${range("r.completed_at")}
      GROUP BY r.currency_code`),
    db.execute(sql`SELECT w.currency_code AS currency, w.status, count(*)::int AS count, sum(w.amount_minor)::float8 AS "amountMinor"
      FROM withdrawals w JOIN users u ON u.id = w.user_id WHERE u.country_code = ${q.country} AND ${range("w.created_at")}
      GROUP BY w.currency_code, w.status`),
    db.execute(sql`SELECT co.id, u.first_name || ' ' || u.last_name AS name, u.member_id AS "memberId", co.plate, co.vehicle_type AS "vehicleType",
        co.offers_flash AS "offersFlash", co.offers_go AS "offersGo", co.available, ci.name AS city,
        ${coveredSql()} AS active, (SELECT max(s.ends_at) FROM courier_subscriptions s WHERE s.courier_id = co.id) AS "subscribedUntil",
        (SELECT count(*) FROM rides r WHERE r.courier_id = co.id AND r.status = 'completed')::int AS rides,
        (SELECT coalesce(sum(CASE WHEN r.service = 'go' THEN coalesce(r.passengers, 1) ELSE 0 END), 0) FROM rides r
          WHERE r.courier_id = co.id AND r.status = 'completed' AND (r.payment_method = 'cash' OR r.payment_state = 'paid')
            AND r.completed_at > now() - interval '30 days')::int AS "passengers30d",
        co.rating_avg::float8 AS "ratingAvg", co.rating_count AS "ratingCount",
        (SELECT count(*) FROM pro_complaints p WHERE p.courier_id = co.id)::int AS complaints,
        (SELECT count(*) FROM pro_complaints p WHERE p.courier_id = co.id AND p.status = 'resolved')::int AS "confirmedComplaints",
        (SELECT coalesce(sum(s.pro_minor), 0) FROM ride_settlements s WHERE s.pro_id = co.user_id)::float8 AS "earnedMinor"
      FROM couriers co JOIN users u ON u.id = co.user_id JOIN cities ci ON ci.id = co.city_id
      WHERE ci.country_code = ${q.country} AND co.verification_status = 'approved'
      ORDER BY active, name LIMIT 500`),
  ]);
  return c.json({ from, to, subscriptions: subscriptions[0], money, cash, withdrawals, pros });
});

/** Daily passenger goal for rewards. */
performanceAdminRoutes.put("/settings", async (c) => {
  const actor = requirePermission(c, "finance.manage", "rates.manage");
  const { dailyPassengerGoal } = await parseBody(c, z.object({ dailyPassengerGoal: z.number().int().min(1).max(500) }));
  const before = await getPerformanceSettings(c.var.db);
  await c.var.db.execute(sql`INSERT INTO platform_settings (key, value, updated_by) VALUES ('performance', ${JSON.stringify({ dailyPassengerGoal })}::jsonb, ${actor.id})
    ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_by = EXCLUDED.updated_by, updated_at = now()`);
  await audit(c, "finance.setting_updated", "setting", "performance", { before, after: { dailyPassengerGoal } });
  return c.json({ ok: true });
});
