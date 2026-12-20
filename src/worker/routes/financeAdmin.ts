import { Hono } from "hono";
import { SECOND_APPROVAL_DEFAULT } from "../lib/secondApproval";
import { sql } from "drizzle-orm";
import { z } from "zod";
import type { AppEnv } from "../env";
import { confirmPayoutDetails } from "../lib/payoutCode";
import { ApiError, parseBody, parseQuery } from "../lib/http";
import { requirePermission } from "../lib/session";
import { audit } from "../lib/audit";
import { move, walletId } from "../lib/wallet";
import { RATES_BP, releaseReward } from "../lib/referrals";
import { getSetting, setSetting } from "../lib/money";
import { DEFAULT_SPLIT, getSplit } from "../lib/settlement";
import { DEFAULT_WITHDRAWAL_MINIMUMS } from "../lib/referrals";

/**
 * Administration of referrals, bonuses and the financial ledger (mounted under /admin/finance).
 * Every change made here is written to the audit log; ledger lines themselves can never be changed or deleted
 * (database trigger), so a correction is always a new "adjustment" line.
 */
export const financeAdminRoutes = new Hono<AppEnv>();

const uuid = z.string().uuid();

financeAdminRoutes.get("/overview", async (c) => {
  requirePermission(c, "finance.read");
  const db = c.var.db;
  const [rewards, referrals, ledger, alerts] = await Promise.all([
    db.execute(sql`SELECT currency_code AS currency, kind, status, count(*)::int AS count, sum(amount_minor)::float8 AS "amountMinor"
      FROM referral_rewards GROUP BY currency_code, kind, status ORDER BY currency_code, kind, status`),
    db.execute(sql`SELECT program, count(*)::int AS total, count(*) FILTER (WHERE status = 'blocked')::int AS blocked,
        count(*) FILTER (WHERE cardinality(flags) > 0)::int AS flagged, count(DISTINCT referrer_id)::int AS sponsors
      FROM referrals GROUP BY program`),
    db.execute(sql`SELECT w.currency_code AS currency, t.kind::text AS kind, count(*)::int AS count, sum(t.amount_minor)::float8 AS "amountMinor"
      FROM wallet_transactions t JOIN wallets w ON w.id = t.wallet_id
      WHERE t.created_at > now() - interval '30 days' GROUP BY w.currency_code, t.kind ORDER BY w.currency_code, t.kind`),
    db.execute(sql`SELECT
        (SELECT count(*) FROM referral_rewards WHERE status = 'review')::int AS "rewardsToReview",
        (SELECT count(*) FROM referrals WHERE cardinality(flags) > 0 AND status = 'active')::int AS "flaggedReferrals",
        (SELECT count(*) FROM withdrawals WHERE status = 'pending')::int AS "pendingWithdrawals"`),
  ]);
  const split = await getSplit(db);
  return c.json({
    rates: { ...RATES_BP, ride_bonus: split.clientBp, delivery_bonus: split.clientBp, user_referral: split.referrerBp },
    split, rewards, referrals, ledger, alerts: alerts[0],
  });
});

/* ---------------- Referrals ---------------- */

financeAdminRoutes.get("/referrals", async (c) => {
  requirePermission(c, "finance.read");
  const q = parseQuery(c, z.object({
    program: z.enum(["driver", "user"]).optional(),
    q: z.string().trim().max(100).optional(),
    flagged: z.enum(["1"]).optional(),
  }));
  const term = q.q ? `%${q.q}%` : null;
  const rows = await c.var.db.execute(sql`
    SELECT r.id, r.program, r.code, r.status, r.flags, r.blocked_reason AS "blockedReason", r.created_at AS "createdAt", r.signup_ip AS "signupIp",
           sp.id AS "referrerId", sp.first_name || ' ' || sp.last_name AS "referrerName", sp.referral_code AS "referrerCode", sp.status AS "referrerStatus",
           re.id AS "refereeId", re.first_name || ' ' || re.last_name AS "refereeName", re.referral_code AS "refereeCode", re.status AS "refereeStatus",
           co.verification_status AS "refereeVerification",
           coalesce((SELECT sum(amount_minor) FROM referral_rewards x WHERE x.referral_id = r.id AND x.status = 'available'), 0)::float8 AS "paidMinor",
           coalesce((SELECT sum(amount_minor) FROM referral_rewards x WHERE x.referral_id = r.id AND x.status IN ('pending', 'review')), 0)::float8 AS "pendingMinor",
           (SELECT currency_code FROM referral_rewards x WHERE x.referral_id = r.id LIMIT 1) AS currency
    FROM referrals r JOIN users sp ON sp.id = r.referrer_id JOIN users re ON re.id = r.referee_id
    LEFT JOIN couriers co ON co.user_id = re.id
    WHERE true
      ${q.program ? sql`AND r.program = ${q.program}` : sql``}
      ${q.flagged ? sql`AND cardinality(r.flags) > 0` : sql``}
      ${term ? sql`AND (r.code ILIKE ${term} OR re.referral_code ILIKE ${term} OR (sp.first_name || ' ' || sp.last_name) ILIKE ${term}
                        OR (re.first_name || ' ' || re.last_name) ILIKE ${term} OR sp.email ILIKE ${term} OR re.email ILIKE ${term})` : sql``}
    ORDER BY r.created_at DESC LIMIT 300`);
  return c.json({ referrals: rows });
});

/** Blocks a referral link (no more commissions from it) or restores it. Rewards already waiting are cancelled. */
financeAdminRoutes.post("/referrals/:id", async (c) => {
  const actor = requirePermission(c, "finance.manage");
  const id = c.req.param("id");
  if (!uuid.safeParse(id).success) throw new ApiError(404, "referral_not_found");
  const input = await parseBody(c, z.object({ action: z.enum(["block", "unblock"]), reason: z.string().trim().min(3).max(255) }));
  await c.var.db.transaction(async (tx) => {
    const rows = await tx.execute(sql`UPDATE referrals SET status = ${input.action === "block" ? "blocked" : "active"},
        blocked_reason = ${input.action === "block" ? input.reason : null}
      WHERE id = ${id} RETURNING id`);
    if (!rows.length) throw new ApiError(404, "referral_not_found");
    if (input.action === "block") {
      await tx.execute(sql`UPDATE referral_rewards SET status = 'cancelled', cancelled_at = now(), cancel_reason = ${input.reason}, reviewed_by = ${actor.id}
        WHERE referral_id = ${id} AND status IN ('pending', 'review')`);
    }
  });
  await audit(c, "referral." + input.action, "referral", id, { reason: input.reason });
  return c.json({ ok: true });
});

/* ---------------- Bonuses and commissions ---------------- */

financeAdminRoutes.get("/rewards", async (c) => {
  requirePermission(c, "finance.read");
  const q = parseQuery(c, z.object({
    status: z.enum(["pending", "review", "available", "cancelled", "reversed"]).optional(),
    kind: z.enum(["ride_bonus", "delivery_bonus", "driver_referral", "user_referral"]).optional(),
  }));
  const rows = await c.var.db.execute(sql`
    SELECT rr.id, rr.kind, rr.status, rr.flags, rr.amount_minor::float8 AS "amountMinor", rr.base_minor::float8 AS "baseMinor", rr.rate_bp AS "rateBp",
           rr.currency_code AS currency, rr.source_type AS "sourceType", rr.source_id AS "sourceId", rr.available_at AS "availableAt",
           rr.credited_at AS "creditedAt", rr.cancel_reason AS "cancelReason", rr.created_at AS "createdAt",
           b.id AS "beneficiaryId", b.first_name || ' ' || b.last_name AS "beneficiaryName", b.status AS "beneficiaryStatus",
           s.first_name || ' ' || s.last_name AS "sourceUserName"
    FROM referral_rewards rr JOIN users b ON b.id = rr.beneficiary_id JOIN users s ON s.id = rr.source_user_id
    WHERE true ${q.status ? sql`AND rr.status = ${q.status}` : sql``} ${q.kind ? sql`AND rr.kind = ${q.kind}` : sql``}
    ORDER BY (rr.status = 'review') DESC, rr.created_at DESC LIMIT 300`);
  return c.json({ rewards: rows });
});

/** Approves a reward held for review (credited now if its waiting time is over) or cancels it. */
financeAdminRoutes.post("/rewards/:id", async (c) => {
  const actor = requirePermission(c, "finance.manage");
  const id = c.req.param("id");
  if (!uuid.safeParse(id).success) throw new ApiError(404, "reward_not_found");
  const input = await parseBody(c, z.object({ action: z.enum(["approve", "cancel"]), reason: z.string().trim().min(3).max(255) }));
  const credited = await c.var.db.transaction(async (tx) => {
    if (input.action === "approve") {
      const rows = await tx.execute(sql`UPDATE referral_rewards SET status = 'pending', reviewed_by = ${actor.id}
        WHERE id = ${id} AND status = 'review' RETURNING id`);
      if (!rows.length) throw new ApiError(409, "reward_not_in_review");
      return releaseReward(tx, id, actor.id);
    }
    const rows = await tx.execute(sql`UPDATE referral_rewards SET status = 'cancelled', cancelled_at = now(), cancel_reason = ${input.reason}, reviewed_by = ${actor.id}
      WHERE id = ${id} AND status IN ('pending', 'review') RETURNING id`);
    if (!rows.length) throw new ApiError(409, "reward_not_cancellable");
    return null;
  });
  await audit(c, "reward." + input.action, "referral_reward", id, { reason: input.reason, credited: Boolean(credited) });
  return c.json({ ok: true, credited: Boolean(credited) });
});

/* ---------------- Ledger ---------------- */

const ledgerQuery = z.object({
  from: z.string().date().optional(),
  to: z.string().date().optional(),
  kind: z.string().trim().max(30).optional(),
  q: z.string().trim().max(100).optional(),
});

function ledgerSql(q: z.infer<typeof ledgerQuery>, limit: number) {
  const term = q.q ? `%${q.q}%` : null;
  return sql`
    SELECT t.id, t.created_at AS "createdAt", t.kind::text AS kind, t.bucket, t.amount_minor::float8 AS "amountMinor", w.currency_code AS currency,
           t.balance_before_minor::float8 AS "balanceBeforeMinor", t.balance_after_minor::float8 AS "balanceAfterMinor",
           u.id AS "userId", u.first_name || ' ' || u.last_name AS "userName", u.email, u.phone,
           cp.first_name || ' ' || cp.last_name AS counterparty,
           coalesce(t.ride_id, t.booking_id, t.topup_id, t.withdrawal_id, t.reward_id) AS "originId",
           CASE WHEN t.reward_id IS NOT NULL THEN 'reward' WHEN t.ride_id IS NOT NULL THEN 'ride' WHEN t.booking_id IS NOT NULL THEN 'job'
                WHEN t.topup_id IS NOT NULL THEN 'topup' WHEN t.withdrawal_id IS NOT NULL THEN 'withdrawal' END AS "originType",
           CASE WHEN t.kind = 'withdrawal' THEN wd.status::text ELSE 'completed' END AS status,
           a.first_name || ' ' || a.last_name AS actor, t.note
    FROM wallet_transactions t JOIN wallets w ON w.id = t.wallet_id JOIN users u ON u.id = w.user_id
    LEFT JOIN users cp ON cp.id = t.counterparty_id LEFT JOIN users a ON a.id = t.actor_id
    LEFT JOIN withdrawals wd ON wd.id = t.withdrawal_id
    WHERE true
      ${q.from ? sql`AND t.created_at >= ${q.from}::date` : sql``}
      ${q.to ? sql`AND t.created_at < (${q.to}::date + 1)` : sql``}
      ${q.kind ? sql`AND t.kind::text = ${q.kind}` : sql``}
      ${term ? sql`AND ((u.first_name || ' ' || u.last_name) ILIKE ${term} OR u.email ILIKE ${term} OR u.phone ILIKE ${term} OR t.id::text ILIKE ${term})` : sql``}
    ORDER BY t.created_at DESC LIMIT ${limit}`;
}

financeAdminRoutes.get("/ledger", async (c) => {
  requirePermission(c, "finance.read");
  const q = parseQuery(c, ledgerQuery);
  return c.json({ entries: await c.var.db.execute(ledgerSql(q, 300)) });
});

/** Financial report as a CSV file (opens in Excel), with the same filters as the ledger. */
financeAdminRoutes.get("/ledger.csv", async (c) => {
  requirePermission(c, "finance.read");
  const q = parseQuery(c, ledgerQuery);
  const rows = (await c.var.db.execute(ledgerSql(q, 50_000))) as unknown as Record<string, unknown>[];
  const cols = ["id", "createdAt", "kind", "bucket", "amountMinor", "currency", "balanceBeforeMinor", "balanceAfterMinor", "status",
    "userId", "userName", "email", "phone", "counterparty", "originType", "originId", "actor", "note"];
  const cell = (v: unknown) => {
    const s = v instanceof Date ? v.toISOString() : v == null ? "" : String(v);
    return /[";\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const csv = "﻿" + [cols.join(";"), ...rows.map((r) => cols.map((k) => cell(r[k])).join(";"))].join("\n");
  await audit(c, "finance.report_exported", "wallet_transactions", null, { ...q, rows: rows.length });
  return c.body(csv, 200, {
    "Content-Type": "text/csv; charset=utf-8",
    "Content-Disposition": `attachment; filename="nohivo-journal-${new Date().toISOString().slice(0, 10)}.csv"`,
  });
});

/** Correction of a balance: always a new ledger line, never a change to an existing one. */
financeAdminRoutes.post("/adjustments", async (c) => {
  const actor = requirePermission(c, "finance.manage");
  const input = await parseBody(c, z.object({
    userId: uuid,
    currency: z.string().length(3).toUpperCase(),
    bucket: z.enum(["main", "bonus", "commission"]),
    amountMinor: z.number().int().refine((v) => v !== 0).refine((v) => Math.abs(v) <= 1e12),
    note: z.string().trim().min(3).max(255),
  }));
  const db = c.var.db;
  const user = await db.execute(sql`SELECT 1 FROM users WHERE id = ${input.userId}`);
  if (!user.length) throw new ApiError(404, "user_not_found");
  const balance = await db.transaction(async (tx) => {
    const wallet = await walletId(tx, input.userId, input.currency);
    return move(tx, wallet, input.amountMinor, "adjustment", { bucket: input.bucket, actorId: actor.id, note: input.note });
  });
  await audit(c, "wallet.adjustment", "user", input.userId, input);
  return c.json({ ok: true, balanceMinor: balance });
});

/* ---------------- Fraud signals ---------------- */

/**
 * Accounts to look at: links flagged at sign-up, rewards held for review, sponsors who recruited many accounts
 * in one day, and sponsors whose referees share one network address.
 */
financeAdminRoutes.get("/alerts", async (c) => {
  requirePermission(c, "finance.read");
  const db = c.var.db;
  const [bursts, sharedIp, selfRides] = await Promise.all([
    db.execute(sql`SELECT r.referrer_id AS "userId", u.first_name || ' ' || u.last_name AS name, u.status, r.program,
        date_trunc('day', r.created_at) AS day, count(*)::int AS count
      FROM referrals r JOIN users u ON u.id = r.referrer_id
      WHERE r.created_at > now() - interval '60 days'
      GROUP BY r.referrer_id, u.first_name, u.last_name, u.status, r.program, date_trunc('day', r.created_at)
      HAVING count(*) >= 5 ORDER BY day DESC LIMIT 100`),
    db.execute(sql`SELECT r.referrer_id AS "userId", u.first_name || ' ' || u.last_name AS name, u.status, r.signup_ip AS ip, count(*)::int AS count
      FROM referrals r JOIN users u ON u.id = r.referrer_id
      WHERE r.signup_ip IS NOT NULL
      GROUP BY r.referrer_id, u.first_name, u.last_name, u.status, r.signup_ip HAVING count(*) >= 3 ORDER BY count DESC LIMIT 100`),
    db.execute(sql`SELECT rr.beneficiary_id AS "userId", u.first_name || ' ' || u.last_name AS name, u.status, count(*)::int AS count
      FROM referral_rewards rr JOIN users u ON u.id = rr.beneficiary_id
      WHERE 'referrer_is_partner' = ANY (rr.flags) GROUP BY rr.beneficiary_id, u.first_name, u.last_name, u.status ORDER BY count DESC LIMIT 100`),
  ]);
  return c.json({ bursts, sharedIp, selfRides });
});

/* ---------------- Withdrawal fees per country ---------------- */

financeAdminRoutes.get("/withdrawal-fees", async (c) => {
  requirePermission(c, "finance.read");
  const rows = await c.var.db.execute(sql`SELECT code, name_fr AS "nameFr", currency_code AS currency, launched,
      withdrawal_fee_bp AS "feeBp", withdrawal_fee_fixed_minor::float8 AS "feeFixedMinor", payment_methods AS "paymentMethods"
    FROM countries WHERE active ORDER BY launched DESC, name_fr`);
  return c.json({ countries: rows });
});

financeAdminRoutes.put("/withdrawal-fees/:code", async (c) => {
  requirePermission(c, "finance.manage", "rates.manage");
  const code = c.req.param("code").toUpperCase();
  const input = await parseBody(c, z.object({ feeBp: z.number().int().min(0).max(2000), feeFixedMinor: z.number().int().min(0).max(1e9) }));
  const rows = await c.var.db.execute(sql`UPDATE countries SET withdrawal_fee_bp = ${input.feeBp}, withdrawal_fee_fixed_minor = ${input.feeFixedMinor}
    WHERE code = ${code} RETURNING code`);
  if (!rows.length) throw new ApiError(404, "country_not_found");
  await audit(c, "finance.withdrawal_fee_updated", "country", code, input);
  return c.json({ ok: true });
});

/* ---------------- Exchange rates ---------------- */

/** Rates of the active currencies against the euro, refreshed daily unless fixed by hand. */
financeAdminRoutes.get("/exchange-rates", async (c) => {
  requirePermission(c, "finance.read");
  const rows = await c.var.db.execute(sql`SELECT cu.code, cu.name, r.rate::float8 AS rate, r.source, r.manual, r.fetched_at AS "updatedAt",
      (SELECT r2.rate::float8 / nullif(r.rate::float8, 0) FROM exchange_rates r2 WHERE r2.base = 'EUR' AND r2.quote = 'USD') AS "usdPerUnit"
    FROM currencies cu LEFT JOIN exchange_rates r ON r.base = 'EUR' AND r.quote = cu.code
    WHERE cu.active ORDER BY (r.rate IS NULL), cu.code`);
  return c.json({ rates: rows });
});

/**
 * Fixes the rate of a currency by hand (units of the currency for 1 euro), which the daily refresh then keeps,
 * or gives it back to the daily refresh (rate null).
 */
financeAdminRoutes.put("/exchange-rates/:code", async (c) => {
  const actor = requirePermission(c, "finance.manage", "rates.manage");
  const code = c.req.param("code").toUpperCase();
  const { rate } = await parseBody(c, z.object({ rate: z.number().positive().max(1e9).nullable() }));
  const db = c.var.db;
  const cur = await db.execute(sql`SELECT 1 FROM currencies WHERE code = ${code}`);
  if (!cur.length || code === "EUR") throw new ApiError(404, "currency_not_found");
  const [before] = await db.execute(sql`SELECT rate::float8 AS rate, manual FROM exchange_rates WHERE base = 'EUR' AND quote = ${code}`);
  if (rate == null) {
    await db.execute(sql`UPDATE exchange_rates SET manual = false, set_by = ${actor.id} WHERE base = 'EUR' AND quote = ${code}`);
  } else {
    await db.execute(sql`INSERT INTO exchange_rates (base, quote, rate, source, fetched_at, manual, set_by)
      VALUES ('EUR', ${code}, ${rate}, 'manual', now(), true, ${actor.id})
      ON CONFLICT (base, quote) DO UPDATE SET rate = EXCLUDED.rate, source = 'manual', fetched_at = now(), manual = true, set_by = EXCLUDED.set_by`);
  }
  await audit(c, "finance.exchange_rate_updated", "currency", code, { before: before ?? null, rate });
  return c.json({ ok: true });
});

/* ---------------- Platform settings ---------------- */

/** Settings the administration changes without code, with their rules. */
const bp = z.number().int().min(0).max(10000);
const minimum = z.object({ amountMinor: z.number().int().min(0).max(1e9), currency: z.string().length(3).toUpperCase() });

export const SETTINGS = {
  /** Split of every ride or delivery paid with the wallet: always exactly 100 % (10 000 bp). */
  payment_split: {
    schema: z.object({ clientBp: bp, referrerBp: bp, platformBp: bp, proBp: bp, noReferrer: z.enum(["platform", "pro"]) })
      .refine((v) => v.clientBp + v.referrerBp + v.platformBp + v.proBp === 10000, { message: "split_must_total_100" }),
    fallback: DEFAULT_SPLIT as unknown,
  },
  /** Smallest withdrawal of earnings and of referral commissions, converted into the local currency. */
  withdrawal_minimums: {
    schema: z.object({ earnings: minimum, commission: minimum }),
    fallback: DEFAULT_WITHDRAWAL_MINIMUMS as unknown,
  },
  /** Hours before the end of a subscription at which the partner is reminded. */
  subscription_reminder_hours: {
    schema: z.array(z.number().int().min(1).max(24 * 14)).max(5),
    fallback: [48, 24] as unknown,
  },
  /** Above these amounts a second administrator confirms withdrawals and refunds (0 = never). */
  second_approval: {
    schema: z.object({
      withdrawal: z.object({ amount: z.number().int().min(0).max(1e10), currency: z.string().length(3).toUpperCase() }),
      refund: z.object({ amount: z.number().int().min(0).max(1e10), currency: z.string().length(3).toUpperCase() }),
    }),
    fallback: SECOND_APPROVAL_DEFAULT as unknown,
  },
  /** Free trial of a new driver or delivery partner, in days (0 = none), given once at approval. */
  courier_trial_days: {
    schema: z.number().int().min(0).max(90),
    fallback: 10 as unknown,
  },
} as const;

financeAdminRoutes.get("/settings", async (c) => {
  requirePermission(c, "finance.read");
  const rows = (await c.var.db.execute(sql`SELECT key, value, updated_at AS "updatedAt" FROM platform_settings`)) as unknown as {
    key: string; value: unknown; updatedAt: string;
  }[];
  const stored = Object.fromEntries(rows.map((r) => [r.key, r]));
  const settings = Object.fromEntries(Object.entries(SETTINGS).map(([key, def]) => [key, {
    value: stored[key]?.value ?? def.fallback,
    updatedAt: stored[key]?.updatedAt ?? null,
  }]));
  return c.json({ settings });
});

financeAdminRoutes.put("/settings/:key", async (c) => {
  const actor = requirePermission(c, "finance.manage", "rates.manage");
  const key = c.req.param("key") as keyof typeof SETTINGS;
  const def = SETTINGS[key];
  if (!def) throw new ApiError(404, "setting_not_found");
  const { value } = await parseBody(c, z.object({ value: def.schema }));
  const db = c.var.db;
  const before = await getSetting<unknown>(db, key, def.fallback);
  await setSetting(db, key, value, actor.id);
  await audit(c, "finance.setting_updated", "setting", key, { before, after: value });
  return c.json({ ok: true });
});

/* ---------------- NOHIVO wallet ---------------- */

/** Balance of the NOHIVO wallet in each currency, and its latest entries (13 % shares of wallet payments). */
financeAdminRoutes.get("/platform-wallet", async (c) => {
  const actor = requirePermission(c, "finance.read");
  const db = c.var.db;
  const [wallets, entries, own] = await Promise.all([
    db.execute(sql`SELECT id, currency_code AS currency, balance_minor::float8 AS "balanceMinor" FROM wallets WHERE owner = 'platform' ORDER BY currency_code`),
    db.execute(sql`SELECT t.id, t.kind, t.amount_minor::float8 AS "amountMinor", t.balance_after_minor::float8 AS "balanceAfterMinor",
        w.currency_code AS currency, t.note AS reference, t.ride_id AS "rideId", t.created_at AS "createdAt"
      FROM wallet_transactions t JOIN wallets w ON w.id = t.wallet_id WHERE w.owner = 'platform' ORDER BY t.created_at DESC LIMIT 100`),
    db.execute(sql`SELECT id, currency_code AS currency, balance_minor::float8 AS "balanceMinor" FROM wallets WHERE user_id = ${actor.id} ORDER BY currency_code`),
  ]);
  return c.json({ wallets, entries, own });
});

/** Wallet the administrator acts on: the NOHIVO wallet (general account) or their own wallet, in one currency. */
async function sourceWallet(tx: Parameters<typeof move>[0], from: "platform" | "own", actorId: string, currency: string) {
  const rows = from === "platform"
    ? await tx.execute(sql`SELECT id FROM wallets WHERE owner = 'platform' AND currency_code = ${currency}`)
    : await tx.execute(sql`SELECT id FROM wallets WHERE user_id = ${actorId} AND currency_code = ${currency}`);
  const id = (rows[0] as { id: string } | undefined)?.id;
  if (!id) throw new ApiError(409, "insufficient_funds");
  return id;
}

/**
 * Withdrawal from the NOHIVO wallet (general account) or from the administrator's own wallet, to a bank account
 * (bank transfer) or a Mobile Money account. The amount leaves the wallet at once. Without a reference, the withdrawal waits in
 * "Retraits > À envoyer" until the transfer is made and its reference entered; with the reference of a transfer already made,
 * it is recorded as sent.
 */
financeAdminRoutes.post("/withdrawals", async (c) => {
  const actor = requirePermission(c, "finance.manage");
  const input = await parseBody(c, z.object({
    from: z.enum(["platform", "own"]),
    currency: z.string().length(3).toUpperCase(),
    amountMinor: z.number().int().positive().max(1e13),
    method: z.enum(["bank_transfer", "mtn_momo", "orange_money", "wave", "moov_money", "airtel_money", "mpesa", "paypal"]),
    bankName: z.string().trim().max(120).optional(),
    accountNumber: z.string().trim().min(4).max(64),
    accountName: z.string().trim().min(2).max(120),
    reference: z.string().trim().max(120).optional(),
    note: z.string().trim().max(300).optional(),
    payoutCode: z.string().trim().regex(/^\d{6}$/).optional(),
  }));
  if (input.method === "bank_transfer" && !input.bankName) throw new ApiError(422, "bank_name_required");
  // Bank or Mobile Money details never confirmed by this administrator: confirmed first with the code sent by e-mail.
  const pending = await confirmPayoutDetails(c, actor,
    { method: input.method, bank: input.method === "bank_transfer" ? input.bankName : "", account: input.accountNumber, holder: input.accountName },
    input.payoutCode);
  if (pending) return c.json(pending, 202);
  const note = [input.bankName ? `Banque : ${input.bankName}` : "", input.note ?? ""].filter(Boolean).join(" · ") || null;
  const sent = !!input.reference;
  const source = input.from === "platform" ? "platform" : "admin";
  const id = await c.var.db.transaction(async (tx) => {
    const wallet = await sourceWallet(tx, input.from, actor.id, input.currency);
    const rows = await tx.execute(sql`INSERT INTO withdrawals (user_id, wallet_id, amount_minor, fee_minor, net_minor, source, currency_code, method,
        account_number, account_name, status, reference, note, processed_by, processed_at)
      VALUES (${actor.id}, ${wallet}, ${input.amountMinor}, 0, ${input.amountMinor}, ${source}, ${input.currency}, ${input.method},
        ${input.accountNumber}, ${input.accountName}, ${sent ? "paid" : "pending"}, ${input.reference ?? null}, ${note},
        ${sent ? actor.id : null}, ${sent ? sql`now()` : null})
      RETURNING id`);
    const withdrawalId = (rows[0] as { id: string }).id;
    await move(tx, wallet, -input.amountMinor, "withdrawal", { withdrawalId, actorId: actor.id, note });
    return withdrawalId;
  });
  await audit(c, "finance.admin_withdrawal", "withdrawal", id, {
    from: input.from, currency: input.currency, amountMinor: input.amountMinor, method: input.method, accountName: input.accountName, sent,
  });
  return c.json({ withdrawalId: id, status: sent ? "paid" : "pending" }, 201);
});

/**
 * Transfer from the NOHIVO wallet (general account) or from the administrator's own wallet to another NOHIVO account,
 * found by its identifier (AD, PR, UL...). Both ledger lines are written in one database transaction; the recipient is notified.
 */
financeAdminRoutes.post("/transfers", async (c) => {
  const actor = requirePermission(c, "finance.manage");
  const input = await parseBody(c, z.object({
    from: z.enum(["platform", "own"]),
    toMemberId: z.string().trim().toUpperCase().min(3).max(12),
    currency: z.string().length(3).toUpperCase(),
    amountMinor: z.number().int().positive().max(1e13),
    note: z.string().trim().min(3).max(255),
  }));
  const db = c.var.db;
  const found = await db.execute(sql`SELECT id, first_name || ' ' || last_name AS name FROM users WHERE upper(member_id) = ${input.toMemberId}`);
  const to = found[0] as { id: string; name: string } | undefined;
  if (!to) throw new ApiError(404, "user_not_found");
  if (input.from === "own" && to.id === actor.id) throw new ApiError(422, "transfer_to_self");
  const fromLabel = input.from === "platform" ? "NOHIVO" : "l'administration NOHIVO";
  await db.transaction(async (tx) => {
    const fromWallet = await sourceWallet(tx, input.from, actor.id, input.currency);
    await move(tx, fromWallet, -input.amountMinor, "adjustment", { actorId: actor.id, counterpartyId: to.id, note: `Virement vers ${input.toMemberId} : ${input.note}` });
    await move(tx, await walletId(tx, to.id, input.currency), input.amountMinor, "adjustment",
      { actorId: actor.id, counterpartyId: input.from === "own" ? actor.id : null, note: `Virement de ${fromLabel} : ${input.note}` });
  });
  await audit(c, "finance.admin_transfer", "user", to.id, input);
  return c.json({ ok: true, recipient: to.name });
});

/** History of every split of a wallet payment, newest first, with its unique reference and the four shares. */
financeAdminRoutes.get("/settlements", async (c) => {
  requirePermission(c, "finance.read");
  const { q } = parseQuery(c, z.object({ q: z.string().trim().max(60).optional() }));
  const rows = await c.var.db.execute(sql`SELECT s.reference, s.ride_id AS "rideId", s.currency_code AS currency, s.total_minor::float8 AS "totalMinor",
      s.client_minor::float8 AS "clientMinor", s.referrer_minor::float8 AS "referrerMinor", s.platform_minor::float8 AS "platformMinor",
      s.pro_minor::float8 AS "proMinor", s.referrer_rule AS "referrerRule", s.created_at AS "createdAt",
      cu.first_name || ' ' || cu.last_name AS "clientName", pu.first_name || ' ' || pu.last_name AS "proName",
      ru.first_name || ' ' || ru.last_name AS "referrerName"
    FROM ride_settlements s JOIN users cu ON cu.id = s.client_id JOIN users pu ON pu.id = s.pro_id LEFT JOIN users ru ON ru.id = s.referrer_id
    ${q ? sql`WHERE s.reference ILIKE ${"%" + q + "%"} OR cu.last_name ILIKE ${"%" + q + "%"} OR pu.last_name ILIKE ${"%" + q + "%"}` : sql``}
    ORDER BY s.created_at DESC LIMIT 200`);
  return c.json({ settlements: rows });
});
