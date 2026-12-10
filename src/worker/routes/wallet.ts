import { Hono } from "hono";
import { sql } from "drizzle-orm";
import { z } from "zod";
import type { AppEnv } from "../env";
import { ApiError, parseBody, parseQuery } from "../lib/http";
import { requirePermission, requireUser } from "../lib/session";
import { audit } from "../lib/audit";
import { notify } from "../lib/notify";
import { creditTopup, move, settleCommissionFromWallet, walletId } from "../lib/wallet";
import { fetchNotchpayPayment, notchpayCurrencies, startNotchpayPayment } from "../lib/notchpay";

/**
 * Wallet of the signed-in user: balance, top-ups, payments of jobs, earnings and withdrawals.
 *
 * Top-ups: online through Notch Pay when it is configured, otherwise by a Mobile Money or bank
 * transfer to a NOHIVO account of the user's country, credited once the finance team has checked it.
 * Withdrawals: a professional asks for any amount of the balance at any time; the amount is set
 * aside immediately and the finance team sends it, or gives it back if the request is rejected.
 */
export const walletRoutes = new Hono<AppEnv>();
export const walletAdminRoutes = new Hono<AppEnv>();
export const walletWebhookRoutes = new Hono<AppEnv>();

const MANUAL_METHODS = ["mtn_momo", "orange_money", "wave", "bank_transfer"] as const;
const WITHDRAW_METHODS = ["mtn_momo", "orange_money", "wave", "bank_transfer"] as const;

async function minorUnits(db: AppEnv["Variables"]["db"], currency: string) {
  const rows = await db.execute(sql`SELECT minor_units AS m FROM currencies WHERE code = ${currency}`);
  return Number((rows[0] as { m: number } | undefined)?.m ?? 2);
}

async function countryOf(db: AppEnv["Variables"]["db"], code: string) {
  const rows = await db.execute(sql`SELECT currency_code AS currency, collection_accounts AS "collectionAccounts"
    FROM countries WHERE code = ${code}`);
  const row = rows[0] as { currency: string; collectionAccounts: { method: string; number: string; holder: string }[] } | undefined;
  if (!row) throw new ApiError(422, "country_unavailable");
  return row;
}

walletRoutes.get("/", async (c) => {
  const user = requireUser(c);
  const db = c.var.db;
  const country = await countryOf(db, user.countryCode);
  await walletId(db, user.id, country.currency);
  const [wallets, transactions, topups, withdrawals, dueCommissions] = await Promise.all([
    db.execute(sql`SELECT id, currency_code AS currency, balance_minor::float8 AS "balanceMinor",
        (SELECT coalesce(sum(w.amount_minor), 0)::float8 FROM withdrawals w WHERE w.wallet_id = wallets.id AND w.status = 'pending') AS "pendingWithdrawalMinor"
      FROM wallets WHERE user_id = ${user.id} ORDER BY (currency_code = ${country.currency}) DESC, currency_code`),
    db.execute(sql`SELECT t.id, t.kind, t.amount_minor::float8 AS "amountMinor", t.balance_after_minor::float8 AS "balanceAfterMinor",
        w.currency_code AS currency, t.note, t.created_at AS "createdAt", r.id AS "requestId", r.title
      FROM wallet_transactions t JOIN wallets w ON w.id = t.wallet_id
      LEFT JOIN bookings b ON b.id = t.booking_id LEFT JOIN service_requests r ON r.id = b.request_id
      WHERE w.user_id = ${user.id} ORDER BY t.created_at DESC LIMIT 100`),
    db.execute(sql`SELECT id, amount_minor::float8 AS "amountMinor", currency_code AS currency, provider, method, provider_ref AS reference,
        status, note, created_at AS "createdAt"
      FROM wallet_topups WHERE user_id = ${user.id} ORDER BY created_at DESC LIMIT 20`),
    db.execute(sql`SELECT id, amount_minor::float8 AS "amountMinor", currency_code AS currency, method, account_number AS "accountNumber",
        account_name AS "accountName", status, reference, note, created_at AS "createdAt", processed_at AS "processedAt"
      FROM withdrawals WHERE user_id = ${user.id} ORDER BY created_at DESC LIMIT 20`),
    db.execute(sql`SELECT cm.currency_code AS currency, sum(cm.amount_minor)::float8 AS "amountMinor", count(*)::int AS count
      FROM commissions cm JOIN pro_profiles pp ON pp.id = cm.pro_id
      WHERE pp.user_id = ${user.id} AND cm.status = 'due' GROUP BY cm.currency_code`),
  ]);
  return c.json({
    currency: country.currency,
    wallets,
    transactions,
    topups,
    withdrawals,
    dueCommissions,
    canWithdraw: user.roles.includes("pro"),
    online: notchpayCurrencies(c.env).includes(country.currency),
    collectionAccounts: country.collectionAccounts,
  });
});

walletRoutes.post("/topups", async (c) => {
  const user = requireUser(c);
  const db = c.var.db;
  const input = await parseBody(c, z.object({
    amountMinor: z.number().int().positive().max(1e12),
    method: z.enum(["online", ...MANUAL_METHODS]),
    payerPhone: z.string().trim().max(32).optional(),
    reference: z.string().trim().min(4).max(120).optional(),
  }));
  const country = await countryOf(db, user.countryCode);
  const currency = country.currency;
  const units = await minorUnits(db, currency);
  // Minimum: 100 for currencies without cents (FCFA...), 1 unit otherwise (1 EUR, 1 USD...).
  if (input.amountMinor < (units === 0 ? 100 : 10 ** units)) throw new ApiError(422, "amount_too_small");
  const wallet = await walletId(db, user.id, currency);

  if (input.method === "online") {
    if (!notchpayCurrencies(c.env).includes(currency)) throw new ApiError(422, "topup_unavailable");
    const rows = await db.execute(sql`INSERT INTO wallet_topups (user_id, wallet_id, amount_minor, currency_code, provider, method, payer_phone)
      VALUES (${user.id}, ${wallet}, ${input.amountMinor}, ${currency}, 'notchpay', 'online', ${input.payerPhone || null}) RETURNING id`);
    const topupId = (rows[0] as { id: string }).id;
    const started = await startNotchpayPayment(c.env, {
      reference: topupId,
      amountMajor: input.amountMinor / 10 ** units,
      currency,
      email: user.email,
      phone: input.payerPhone || user.phone,
      name: `${user.firstName} ${user.lastName}`,
      callback: `${c.env.APP_URL}/portefeuille?recharge=${topupId}`,
    });
    if (!started) {
      await db.execute(sql`UPDATE wallet_topups SET status = 'failed', updated_at = now() WHERE id = ${topupId}`);
      throw new ApiError(500, "payment_provider_error");
    }
    return c.json({ topupId, redirectUrl: started.url }, 201);
  }

  // Transfer to a NOHIVO account, checked by the finance team.
  if (!country.collectionAccounts.some((a) => a.method === input.method)) throw new ApiError(422, "topup_unavailable");
  if (!input.reference) throw new ApiError(422, "reference_required");
  const pending = await db.execute(sql`SELECT count(*)::int AS n FROM wallet_topups WHERE user_id = ${user.id} AND status = 'pending'`);
  if (Number((pending[0] as { n: number }).n) >= 5) throw new ApiError(429, "too_many_pending_topups");
  const rows = await db.execute(sql`INSERT INTO wallet_topups (user_id, wallet_id, amount_minor, currency_code, provider, method, payer_phone, provider_ref)
    VALUES (${user.id}, ${wallet}, ${input.amountMinor}, ${currency}, 'manual', ${input.method}, ${input.payerPhone || null}, ${input.reference})
    ON CONFLICT (provider, provider_ref) DO NOTHING RETURNING id`);
  if (!rows.length) throw new ApiError(409, "reference_already_used");
  return c.json({ topupId: (rows[0] as { id: string }).id }, 201);
});

/** Called when the client comes back from the payment page: reads the real status from Notch Pay. */
walletRoutes.post("/topups/:id/verify", async (c) => {
  const user = requireUser(c);
  const id = c.req.param("id");
  if (!z.string().uuid().safeParse(id).success) throw new ApiError(404, "topup_not_found");
  const rows = await c.var.db.execute(sql`SELECT id, status, provider FROM wallet_topups WHERE id = ${id} AND user_id = ${user.id}`);
  const topup = rows[0] as { id: string; status: string; provider: string } | undefined;
  if (!topup) throw new ApiError(404, "topup_not_found");
  if (topup.provider === "notchpay" && topup.status === "pending") await syncNotchpay(c.env, c.var.db, topup.id);
  const after = await c.var.db.execute(sql`SELECT status FROM wallet_topups WHERE id = ${id}`);
  return c.json({ status: (after[0] as { status: string }).status });
});

walletRoutes.post("/topups/:id/cancel", async (c) => {
  const user = requireUser(c);
  const id = c.req.param("id");
  if (!z.string().uuid().safeParse(id).success) throw new ApiError(404, "topup_not_found");
  const rows = await c.var.db.execute(sql`UPDATE wallet_topups SET status = 'cancelled', updated_at = now()
    WHERE id = ${id} AND user_id = ${user.id} AND status = 'pending' AND provider = 'manual' RETURNING id`);
  if (!rows.length) throw new ApiError(409, "topup_not_pending");
  return c.json({ ok: true });
});

async function syncNotchpay(env: AppEnv["Bindings"], db: AppEnv["Variables"]["db"], topupId: string) {
  const rows = await db.execute(sql`SELECT amount_minor::float8 AS "amountMinor", currency_code AS currency, status FROM wallet_topups
    WHERE id = ${topupId} AND provider = 'notchpay'`);
  const t = rows[0] as { amountMinor: number; currency: string; status: string } | undefined;
  if (!t || t.status !== "pending" || !env.NOTCHPAY_PUBLIC_KEY) return;
  const p = await fetchNotchpayPayment(env, topupId);
  if (!p) return;
  const units = await minorUnits(db, t.currency);
  if (p.status === "complete") {
    if (p.currency !== t.currency || Math.round(p.amountMajor * 10 ** units) !== Number(t.amountMinor)) {
      console.error("notchpay amount mismatch", topupId);
      return;
    }
    await creditTopup(db, topupId, null, p.reference);
  } else if (["failed", "canceled", "expired"].includes(p.status)) {
    await db.execute(sql`UPDATE wallet_topups SET status = ${p.status === "canceled" ? "cancelled" : "failed"}, updated_at = now()
      WHERE id = ${topupId} AND status = 'pending'`);
  }
}

/** Notch Pay notifications. The body only tells which payment changed; its status is read back from the API. */
walletWebhookRoutes.post("/notchpay", async (c) => {
  const body = (await c.req.json().catch(() => null)) as { data?: { reference?: string; merchant_reference?: string } } | null;
  const candidates = [body?.data?.merchant_reference, body?.data?.reference].filter((v): v is string => !!v && z.string().uuid().safeParse(v).success);
  for (const ref of candidates) await syncNotchpay(c.env, c.var.db, ref);
  return c.json({ ok: true });
});

walletRoutes.post("/withdrawals", async (c) => {
  const user = requireUser(c);
  if (!user.roles.includes("pro")) throw new ApiError(403, "withdrawal_pro_only");
  const input = await parseBody(c, z.object({
    amountMinor: z.number().int().positive().max(1e12),
    currency: z.string().length(3).toUpperCase(),
    method: z.enum(WITHDRAW_METHODS),
    accountNumber: z.string().trim().min(6).max(64),
    accountName: z.string().trim().min(2).max(120),
  }));
  const db = c.var.db;
  const created = await db.transaction(async (tx) => {
    const ws = await tx.execute(sql`SELECT id FROM wallets WHERE user_id = ${user.id} AND currency_code = ${input.currency}`);
    const wallet = (ws[0] as { id: string } | undefined)?.id;
    if (!wallet) throw new ApiError(409, "insufficient_funds");
    const rows = await tx.execute(sql`INSERT INTO withdrawals (user_id, wallet_id, amount_minor, currency_code, method, account_number, account_name)
      VALUES (${user.id}, ${wallet}, ${input.amountMinor}, ${input.currency}, ${input.method}, ${input.accountNumber}, ${input.accountName})
      RETURNING id`);
    const withdrawalId = (rows[0] as { id: string }).id;
    await move(tx, wallet, -input.amountMinor, "withdrawal", { withdrawalId, actorId: user.id });
    return withdrawalId;
  });
  return c.json({ withdrawalId: created }, 201);
});

walletRoutes.post("/withdrawals/:id/cancel", async (c) => {
  const user = requireUser(c);
  const id = c.req.param("id");
  if (!z.string().uuid().safeParse(id).success) throw new ApiError(404, "withdrawal_not_found");
  await c.var.db.transaction(async (tx) => {
    const rows = await tx.execute(sql`UPDATE withdrawals SET status = 'cancelled', processed_at = now()
      WHERE id = ${id} AND user_id = ${user.id} AND status = 'pending'
      RETURNING wallet_id AS "walletId", amount_minor::float8 AS "amountMinor"`);
    const w = rows[0] as { walletId: string; amountMinor: number } | undefined;
    if (!w) throw new ApiError(409, "withdrawal_not_pending");
    await move(tx, w.walletId, Number(w.amountMinor), "withdrawal_reversal", { withdrawalId: id, actorId: user.id });
  });
  return c.json({ ok: true });
});

/** A professional settles the commissions due with the wallet balance, oldest first. */
walletRoutes.post("/pay-commissions", async (c) => {
  const user = requireUser(c);
  const { currency } = await parseBody(c, z.object({ currency: z.string().length(3).toUpperCase() }));
  const paid = await c.var.db.transaction(async (tx) => {
    const ws = await tx.execute(sql`SELECT id, balance_minor::float8 AS balance FROM wallets
      WHERE user_id = ${user.id} AND currency_code = ${currency} FOR UPDATE`);
    const w = ws[0] as { id: string; balance: number } | undefined;
    if (!w) throw new ApiError(409, "insufficient_funds");
    const cms = await tx.execute(sql`SELECT cm.id, cm.amount_minor::float8 AS "amountMinor", cm.currency_code AS currency
      FROM commissions cm JOIN pro_profiles pp ON pp.id = cm.pro_id
      WHERE pp.user_id = ${user.id} AND cm.status = 'due' AND cm.currency_code = ${currency}
      ORDER BY cm.created_at FOR UPDATE OF cm`);
    let balance = Number(w.balance);
    let count = 0;
    for (const cm of cms as unknown as { id: string; amountMinor: number; currency: string }[]) {
      if (Number(cm.amountMinor) > balance) break;
      await settleCommissionFromWallet(tx, w.id, user.id, cm, user.id);
      balance -= Number(cm.amountMinor);
      count++;
    }
    if (!count) throw new ApiError(409, cms.length ? "insufficient_funds" : "commission_not_due");
    return count;
  });
  return c.json({ paid });
});

/* ------------------------------------------------------------------ */
/* Administration                                                      */
/* ------------------------------------------------------------------ */

walletAdminRoutes.get("/summary", async (c) => {
  requirePermission(c, "finance.read");
  const db = c.var.db;
  const [balances, held, pending] = await Promise.all([
    db.execute(sql`SELECT currency_code AS currency, sum(balance_minor)::float8 AS "balanceMinor", count(*) FILTER (WHERE balance_minor > 0)::int AS wallets
      FROM wallets GROUP BY currency_code ORDER BY currency_code`),
    db.execute(sql`SELECT currency_code AS currency, sum(paid_minor)::float8 AS "heldMinor", count(*)::int AS bookings
      FROM bookings WHERE payment_state = 'held' GROUP BY currency_code`),
    db.execute(sql`SELECT
        (SELECT count(*) FROM wallet_topups WHERE status = 'pending' AND provider = 'manual')::int AS topups,
        (SELECT count(*) FROM withdrawals WHERE status = 'pending')::int AS withdrawals`),
  ]);
  return c.json({ balances, held, pending: pending[0] });
});

walletAdminRoutes.get("/topups", async (c) => {
  requirePermission(c, "finance.read");
  const p = parseQuery(c, z.object({ status: z.enum(["pending", "succeeded", "failed", "cancelled"]).default("pending") }));
  const rows = await c.var.db.execute(sql`
    SELECT t.id, t.amount_minor::float8 AS "amountMinor", t.currency_code AS currency, t.provider, t.method, t.payer_phone AS "payerPhone",
           t.provider_ref AS reference, t.status, t.note, t.created_at AS "createdAt", t.reviewed_at AS "reviewedAt",
           u.first_name || ' ' || u.last_name AS "userName", u.email, u.phone, u.country_code AS country
    FROM wallet_topups t JOIN users u ON u.id = t.user_id
    WHERE t.status = ${p.status}
    ORDER BY t.created_at ${p.status === "pending" ? sql`ASC` : sql`DESC`} LIMIT 200`);
  return c.json({ topups: rows });
});

walletAdminRoutes.post("/topups/:id", async (c) => {
  const actor = requirePermission(c, "finance.manage");
  const input = await parseBody(c, z.object({ action: z.enum(["approve", "reject"]), note: z.string().trim().max(500).optional() }));
  const id = c.req.param("id");
  if (!z.string().uuid().safeParse(id).success) throw new ApiError(404, "topup_not_found");
  const rows = await c.var.db.execute(sql`SELECT user_id AS "userId" FROM wallet_topups WHERE id = ${id} AND status = 'pending' AND provider = 'manual'`);
  const t = rows[0] as { userId: string } | undefined;
  if (!t) throw new ApiError(409, "topup_not_pending");
  if (input.action === "approve") {
    if (input.note) await c.var.db.execute(sql`UPDATE wallet_topups SET note = ${input.note} WHERE id = ${id}`);
    const done = await creditTopup(c.var.db, id, actor.id);
    if (!done) throw new ApiError(409, "topup_not_pending");
  } else {
    if (!input.note) throw new ApiError(422, "note_required");
    const upd = await c.var.db.execute(sql`UPDATE wallet_topups SET status = 'failed', note = ${input.note}, reviewed_by = ${actor.id},
      reviewed_at = now(), updated_at = now() WHERE id = ${id} AND status = 'pending' RETURNING id`);
    if (!upd.length) throw new ApiError(409, "topup_not_pending");
    await notify(c.var.db, t.userId, "wallet.topup_rejected", { fr: "Recharge non validée", en: "Top-up not approved" },
      { fr: input.note, en: input.note }, "/portefeuille");
  }
  await audit(c, "wallet.topup_" + input.action, "wallet_topup", id, { note: input.note });
  return c.json({ ok: true });
});

walletAdminRoutes.get("/withdrawals", async (c) => {
  requirePermission(c, "finance.read");
  const p = parseQuery(c, z.object({ status: z.enum(["pending", "paid", "rejected", "cancelled"]).default("pending") }));
  const rows = await c.var.db.execute(sql`
    SELECT w.id, w.amount_minor::float8 AS "amountMinor", w.currency_code AS currency, w.method, w.account_number AS "accountNumber",
           w.account_name AS "accountName", w.status, w.reference, w.note, w.created_at AS "createdAt", w.processed_at AS "processedAt",
           u.first_name || ' ' || u.last_name AS "userName", u.email, u.phone,
           pp.display_name AS "proName", pp.slug AS "proSlug", pp.verification_status AS "verification"
    FROM withdrawals w JOIN users u ON u.id = w.user_id LEFT JOIN pro_profiles pp ON pp.user_id = u.id
    WHERE w.status = ${p.status}
    ORDER BY w.created_at ${p.status === "pending" ? sql`ASC` : sql`DESC`} LIMIT 200`);
  return c.json({ withdrawals: rows });
});

walletAdminRoutes.post("/withdrawals/:id", async (c) => {
  const actor = requirePermission(c, "finance.manage");
  const input = await parseBody(c, z.object({
    action: z.enum(["paid", "rejected"]),
    reference: z.string().trim().max(120).optional(),
    note: z.string().trim().max(500).optional(),
  }));
  const id = c.req.param("id");
  if (!z.string().uuid().safeParse(id).success) throw new ApiError(404, "withdrawal_not_found");
  if (input.action === "paid" && !input.reference) throw new ApiError(422, "reference_required");
  if (input.action === "rejected" && !input.note) throw new ApiError(422, "note_required");
  const w = await c.var.db.transaction(async (tx) => {
    const rows = await tx.execute(sql`UPDATE withdrawals SET status = ${input.action}, reference = ${input.reference ?? null},
        note = ${input.note ?? null}, processed_by = ${actor.id}, processed_at = now()
      WHERE id = ${id} AND status = 'pending'
      RETURNING user_id AS "userId", wallet_id AS "walletId", amount_minor::float8 AS "amountMinor"`);
    const row = rows[0] as { userId: string; walletId: string; amountMinor: number } | undefined;
    if (!row) throw new ApiError(409, "withdrawal_not_pending");
    if (input.action === "rejected") {
      await move(tx, row.walletId, Number(row.amountMinor), "withdrawal_reversal", { withdrawalId: id, actorId: actor.id, note: input.note });
    }
    return row;
  });
  await notify(c.var.db, w.userId, "wallet.withdrawal_" + input.action,
    input.action === "paid" ? { fr: "Retrait envoyé", en: "Withdrawal sent" } : { fr: "Retrait refusé, montant recrédité", en: "Withdrawal rejected, amount credited back" },
    input.action === "paid" ? { fr: `Référence : ${input.reference}`, en: `Reference: ${input.reference}` } : { fr: input.note!, en: input.note! },
    "/portefeuille");
  await audit(c, "wallet.withdrawal_" + input.action, "withdrawal", id, { reference: input.reference, note: input.note });
  return c.json({ ok: true });
});

/** NOHIVO accounts shown to clients who top up by Mobile Money or bank transfer, per country. */
walletAdminRoutes.get("/accounts", async (c) => {
  requirePermission(c, "finance.read");
  const rows = await c.var.db.execute(sql`SELECT code, name_fr AS "nameFr", currency_code AS currency, launched,
      collection_accounts AS "collectionAccounts"
    FROM countries WHERE active ORDER BY launched DESC, name_fr`);
  return c.json({ countries: rows, onlineCurrencies: notchpayCurrencies(c.env) });
});

walletAdminRoutes.put("/accounts/:code", async (c) => {
  requirePermission(c, "finance.manage");
  const code = c.req.param("code").toUpperCase();
  const { accounts } = await parseBody(c, z.object({
    accounts: z.array(z.object({
      method: z.enum(MANUAL_METHODS),
      number: z.string().trim().min(4).max(64),
      holder: z.string().trim().min(2).max(120),
    })).max(10),
  }));
  const rows = await c.var.db.execute(sql`UPDATE countries SET collection_accounts = ${JSON.stringify(accounts)}::jsonb
    WHERE code = ${code} RETURNING code`);
  if (!rows.length) throw new ApiError(404, "country_not_found");
  await audit(c, "wallet.collection_accounts_updated", "country", code, { accounts });
  return c.json({ ok: true });
});
