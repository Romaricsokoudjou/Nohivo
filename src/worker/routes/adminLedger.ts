import { Hono } from "hono";
import { sql } from "drizzle-orm";
import { z } from "zod";
import type { AppEnv } from "../env";
import { parseQuery } from "../lib/http";
import { adminZones, inAdminZone, requirePermission, requireSuperAdmin } from "../lib/session";

/**
 * ADMIN (Romaric, 2026-12-20): one table for all the money (top-ups, withdrawals, payments, commissions…) with filters and
 * statistics, and one journal that traces every action and every movement of anyone in NOHIVO.
 */
export const adminLedgerRoutes = new Hono<AppEnv>();

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const memberSchema = z.string().trim().toUpperCase().max(20);

async function userIdOf(db: AppEnv["Variables"]["db"], member: string | undefined) {
  if (!member) return undefined;
  const [u] = (await db.execute(sql`SELECT id FROM users WHERE member_id = ${member} OR upper(email) = ${member} OR phone = ${member} LIMIT 1`)) as unknown as { id: string }[];
  return u?.id ?? null;
}

/** Families of wallet movements, for the filter and the statistics. */
const FAMILY: Record<string, string[]> = {
  topup: ["topup"],
  withdrawal: ["withdrawal", "withdrawal_reversal"],
  payment: ["booking_payment", "ride_payment", "delivery_payment", "expedition_payment", "food_payment", "store_payment", "place_payment", "ad_payment", "subscription"],
  earning: ["booking_earning", "ride_earning", "food_earning", "store_earning", "place_earning"],
  refund: ["booking_refund", "ride_refund", "food_refund", "store_refund", "place_refund", "ad_refund", "claim_refund"],
  commission: ["commission", "store_commission", "place_commission", "platform_share", "user_referral", "driver_referral", "ride_bonus", "delivery_bonus", "performance_reward"],
  adjustment: ["adjustment", "reward_reversal", "place_reversal"],
};

adminLedgerRoutes.get("/finances", async (c) => {
  // « Je suis le seul à visualiser et contrôler le compte de l'entreprise » (Romaric, 2026-12-22).
  requireSuperAdmin(c);
  const f = parseQuery(c, z.object({
    from: day.optional(), to: day.optional(), family: z.enum(Object.keys(FAMILY) as [string, ...string[]]).optional(),
    member: memberSchema.optional(), currency: z.string().length(3).toUpperCase().optional(),
    min: z.coerce.number().min(0).optional(), max: z.coerce.number().min(0).optional(),
    page: z.coerce.number().int().min(1).max(500).default(1),
  }));
  const db = c.var.db;
  const userId = await userIdOf(db, f.member);
  if (userId === null) return c.json({ rows: [], more: false, stats: [], unknownMember: true });
  const kinds = f.family ? FAMILY[f.family] : null;
  const where = sql`(${f.from ?? null}::date IS NULL OR t.created_at >= ${f.from ?? null}::date)
    AND (${f.to ?? null}::date IS NULL OR t.created_at < ${f.to ?? null}::date + 1)
    AND (${kinds ? `{${kinds.join(",")}}` : null}::text[] IS NULL OR t.kind::text = ANY(${kinds ? `{${kinds.join(",")}}` : null}::text[]))
    AND (${userId ?? null}::uuid IS NULL OR w.user_id = ${userId ?? null}::uuid OR t.counterparty_id = ${userId ?? null}::uuid)
    AND (${f.currency ?? null}::text IS NULL OR w.currency_code = ${f.currency ?? null})
    AND (${f.min ?? null}::numeric IS NULL OR abs(t.amount_minor) >= ${f.min ?? null})
    AND (${f.max ?? null}::numeric IS NULL OR abs(t.amount_minor) <= ${f.max ?? null})
    AND (${adminZones(c).length === 0} OR EXISTS (SELECT 1 FROM users cu WHERE cu.id = w.user_id AND ${inAdminZone(c, sql`cu.country_code`, sql`cu.city_id`)}))`;
  const rows = await db.execute(sql`SELECT t.id, t.created_at AS "createdAt", t.kind, t.bucket, t.amount_minor::float8 AS "amountMinor",
      t.balance_after_minor::float8 AS "balanceAfterMinor", w.currency_code AS currency, t.note,
      w.user_id IS NULL AS platform, u.member_id AS "memberId", trim(coalesce(u.first_name, '') || ' ' || coalesce(u.last_name, '')) AS name,
      cp.member_id AS "counterpartyMemberId"
    FROM wallet_transactions t JOIN wallets w ON w.id = t.wallet_id LEFT JOIN users u ON u.id = w.user_id LEFT JOIN users cp ON cp.id = t.counterparty_id
    WHERE ${where} ORDER BY t.created_at DESC LIMIT 101 OFFSET ${(f.page - 1) * 100}`);
  // Statistics over the same filters, per currency: today, last 7 days, last 30 days.
  const fam = (name: string) => sql`t.kind::text = ANY(${`{${FAMILY[name].join(",")}}`}::text[])`;
  const stats = await db.execute(sql`SELECT w.currency_code AS currency, p.period,
      coalesce(sum(t.amount_minor) FILTER (WHERE ${fam("topup")} AND t.amount_minor > 0), 0)::float8 AS "topupsMinor",
      coalesce(-sum(t.amount_minor) FILTER (WHERE ${fam("withdrawal")}), 0)::float8 AS "withdrawalsMinor",
      coalesce(-sum(t.amount_minor) FILTER (WHERE ${fam("payment")} AND w.user_id IS NOT NULL), 0)::float8 AS "paymentsMinor",
      coalesce(sum(t.amount_minor) FILTER (WHERE w.user_id IS NULL), 0)::float8 AS "nohivoMinor",
      coalesce(sum(t.amount_minor) FILTER (WHERE ${fam("refund")} AND w.user_id IS NOT NULL), 0)::float8 AS "refundsMinor",
      count(*)::int AS movements
    FROM (VALUES ('day', 1), ('week', 7), ('month', 30)) AS p(period, days)
    JOIN wallet_transactions t ON t.created_at >= date_trunc('day', now()) - make_interval(days => p.days - 1)
    JOIN wallets w ON w.id = t.wallet_id
    WHERE ${where}
    GROUP BY w.currency_code, p.period ORDER BY w.currency_code, p.period`);
  return c.json({ rows: rows.slice(0, 100), more: rows.length > 100, stats, families: Object.keys(FAMILY) });
});

/** Sources of the journal: who did what, when. */
const SOURCES = ["action", "money", "security", "booking", "store", "stay", "refund", "ride"] as const;

adminLedgerRoutes.get("/journal", async (c) => {
  requirePermission(c, "audit.read");
  const f = parseQuery(c, z.object({
    from: day.optional(), to: day.optional(), source: z.enum(SOURCES).optional(), member: memberSchema.optional(),
    q: z.string().trim().max(60).optional(), page: z.coerce.number().int().min(1).max(500).default(1),
  }));
  const db = c.var.db;
  const userId = await userIdOf(db, f.member);
  if (userId === null) return c.json({ entries: [], more: false, unknownMember: true });
  const from = f.from ?? null;
  const to = f.to ?? null;
  const uid = userId ?? null;
  const when = (col: string) => sql`(${from}::date IS NULL OR ${sql.raw(col)} >= ${from}::date) AND (${to}::date IS NULL OR ${sql.raw(col)} < ${to}::date + 1)`;
  const who = (...cols: string[]) => sql`(${uid}::uuid IS NULL OR ${sql.join(cols.map((col) => sql`${sql.raw(col)} = ${uid}::uuid`), sql` OR `)})`;
  const want = (s: (typeof SOURCES)[number]) => !f.source || f.source === s;
  const parts = [
    want("action") && sql`SELECT a.created_at AS at, 'action' AS source, a.actor_id AS actor, a.action, a.entity_type || coalesce(' ' || a.entity_id, '') AS subject,
        a.details::text AS detail, NULL::numeric AS amount, NULL::text AS currency, a.ip
      FROM audit_logs a WHERE ${when("a.created_at")} AND ${who("a.actor_id")}`,
    want("money") && sql`SELECT t.created_at, 'money', coalesce(t.actor_id, w.user_id), 'wallet.' || t.kind::text,
        CASE WHEN w.user_id IS NULL THEN 'NOHIVO' ELSE 'wallet' END, t.note, t.amount_minor, w.currency_code, NULL
      FROM wallet_transactions t JOIN wallets w ON w.id = t.wallet_id WHERE ${when("t.created_at")} AND ${who("w.user_id", "t.actor_id", "t.counterparty_id")}`,
    want("security") && sql`SELECT s.created_at, 'security', s.user_id, 'security.' || s.kind, 'user', left(s.user_agent, 120), NULL, NULL, s.ip
      FROM security_events s WHERE ${when("s.created_at")} AND ${who("s.user_id")}`,
    want("booking") && sql`SELECT h.created_at, 'booking', h.actor_id, 'booking.' || h.to_status::text, 'booking ' || h.booking_id, h.note, NULL, NULL, NULL
      FROM booking_status_history h WHERE ${when("h.created_at")} AND ${who("h.actor_id")}`,
    want("store") && sql`SELECT e.created_at, 'store', e.actor_id, 'store_order.' || e.to_status, 'store_order ' || e.order_id, e.note, NULL, NULL, NULL
      FROM store_order_events e WHERE ${when("e.created_at")} AND ${who("e.actor_id")}`,
    want("stay") && sql`SELECT e.created_at, 'stay', e.actor_id, 'stay.' || e.event, 'stay ' || e.booking_id, e.note, NULL, NULL, NULL
      FROM lodging_booking_events e WHERE ${when("e.created_at")} AND ${who("e.actor_id")}`,
    want("refund") && sql`SELECT e.created_at, 'refund', e.actor_id, 'refund.' || e.action, 'refund ' || e.request_id, e.note, e.amount_minor, rq.currency_code, NULL
      FROM refund_request_events e JOIN refund_requests rq ON rq.id = e.request_id WHERE ${when("e.created_at")} AND ${who("e.actor_id")}`,
    want("ride") && sql`SELECT r.created_at, 'ride', r.client_id, 'ride.' || r.status::text, 'ride ' || r.id, NULL, NULL, NULL, NULL
      FROM rides r WHERE ${when("r.created_at")} AND ${who("r.client_id")}`,
  ].filter(Boolean) as ReturnType<typeof sql>[];
  const like = f.q ? `%${f.q.toLowerCase()}%` : null;
  const rows = await db.execute(sql`SELECT j.at AS "createdAt", j.source, j.action, j.subject, j.detail, j.amount::float8 AS "amountMinor", j.currency, j.ip,
      u.member_id AS "memberId", trim(coalesce(u.first_name, '') || ' ' || coalesce(u.last_name, '')) AS name
    FROM (${sql.join(parts, sql` UNION ALL `)}) AS j(at, source, actor, action, subject, detail, amount, currency, ip)
    LEFT JOIN users u ON u.id = j.actor
    WHERE (${like}::text IS NULL OR lower(j.action || ' ' || coalesce(j.subject, '') || ' ' || coalesce(j.detail, '')) LIKE ${like})
      AND (${adminZones(c).length === 0} OR ${inAdminZone(c, sql`u.country_code`, sql`u.city_id`)})
    ORDER BY j.at DESC LIMIT 101 OFFSET ${(f.page - 1) * 100}`);
  return c.json({ entries: rows.slice(0, 100), more: rows.length > 100, sources: SOURCES });
});
