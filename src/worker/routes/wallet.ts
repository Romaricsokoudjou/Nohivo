import { Hono } from "hono";
import { sql } from "drizzle-orm";
import { z } from "zod";
import type { AppEnv } from "../env";
import { confirmPayoutDetails } from "../lib/payoutCode";
import { ApiError, parseBody, parseQuery } from "../lib/http";
import { adminCountry, requirePermission, requireUser } from "../lib/session";
import { secondApprovalChecker } from "../lib/secondApproval";
import { audit } from "../lib/audit";
import { notify } from "../lib/notify";
import { amountText, creditTopup, giveBackWithdrawal, move, settleCommissionFromWallet, TOTAL_SQL, walletId, type Bucket } from "../lib/wallet";
import { ensureReferralCode, RATES_BP, releaseDueRewards, unverifiedWorkerSql, withdrawalFee, withdrawalMinimumMinor } from "../lib/referrals";
import { getSplit } from "../lib/settlement";
import { chargeNotchpayMobile, DIRECT_CHANNELS, fetchNotchpayPayment, notchpayCurrencies, startNotchpayPayment } from "../lib/notchpay";
import { dueTotal, settleDuesFromWallet } from "./mobility";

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
const WITHDRAW_METHODS = ["mtn_momo", "orange_money", "wave", "moov_money", "airtel_money", "mpesa", "bank_transfer", "paypal"] as const;

/** Ways to receive money in a country: its Mobile Money operators, plus a bank transfer everywhere. */
async function withdrawMethodsOf(db: AppEnv["Variables"]["db"], countryCode: string) {
  const rows = await db.execute(sql`SELECT payment_methods AS m FROM countries WHERE code = ${countryCode}`);
  const listed = ((rows[0] as { m: string[] | null } | undefined)?.m ?? []).filter((m) => (WITHDRAW_METHODS as readonly string[]).includes(m));
  return [...new Set([...listed, "bank_transfer"])];
}

/** Withdrawals come from earnings (main balance, professionals and partners) or from referral commissions. */
const SOURCE_BUCKET: Record<string, Bucket> = { all: "main", earnings: "main", commission: "commission", place: "place" };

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
  await releaseDueRewards(db, user.id);
  const code = await ensureReferralCode(db, user.id);
  // A driver, professional, home staff member or seller: the code works once NOHIVO has verified the account.
  const [own] = (await db.execute(sql`SELECT NOT ${unverifiedWorkerSql} AS active FROM users u WHERE u.id = ${user.id}`)) as unknown as { active: boolean }[];
  const [wallets, transactions, topups, withdrawals, dueCommissions, rewards, referees, partner, methods] = await Promise.all([
    db.execute(sql`SELECT id, currency_code AS currency, ${TOTAL_SQL}::float8 AS "totalMinor", balance_minor::float8 AS "balanceMinor", bonus_minor::float8 AS "bonusMinor",
        commission_minor::float8 AS "commissionMinor",
        (SELECT coalesce(sum(w.amount_minor), 0)::float8 FROM withdrawals w WHERE w.wallet_id = wallets.id AND w.status = 'pending') AS "pendingWithdrawalMinor",
        (SELECT coalesce(sum(w.amount_minor), 0)::float8 FROM withdrawals w WHERE w.wallet_id = wallets.id AND w.status = 'paid' AND w.source <> 'platform') AS "withdrawnMinor",
        (SELECT coalesce(sum(t.amount_minor), 0)::float8 FROM wallet_transactions t WHERE t.wallet_id = wallets.id AND t.kind = 'topup') AS "toppedUpMinor",
        (SELECT coalesce(sum(t.amount_minor), 0)::float8 FROM wallet_transactions t WHERE t.wallet_id = wallets.id AND t.kind IN ('ride_bonus', 'delivery_bonus')) AS "bonusEarnedMinor",
        (SELECT coalesce(sum(t.amount_minor), 0)::float8 FROM wallet_transactions t WHERE t.wallet_id = wallets.id AND t.kind IN ('driver_referral', 'user_referral')) AS "commissionEarnedMinor",
        (SELECT coalesce(-sum(t.amount_minor), 0)::float8 FROM wallet_transactions t WHERE t.wallet_id = wallets.id
           AND t.kind IN ('ride_payment', 'delivery_payment', 'expedition_payment', 'booking_payment', 'subscription', 'commission')) AS "spentMinor",
        (SELECT coalesce(sum(t.amount_minor), 0)::float8 FROM wallet_transactions t WHERE t.wallet_id = wallets.id AND t.kind IN ('ride_refund', 'booking_refund')) AS "refundedMinor",
        (SELECT coalesce(sum(t.amount_minor), 0)::float8 FROM wallet_transactions t WHERE t.wallet_id = wallets.id AND t.kind IN ('ride_earning', 'booking_earning')) AS "earnedMinor"
      FROM wallets WHERE user_id = ${user.id} AND owner = 'user' ORDER BY (currency_code = ${country.currency}) DESC, currency_code`),
    db.execute(sql`SELECT t.id, t.kind, t.bucket, t.amount_minor::float8 AS "amountMinor", t.balance_after_minor::float8 AS "balanceAfterMinor",
        w.currency_code AS currency, t.note, t.created_at AS "createdAt", r.id AS "requestId", r.title
      FROM wallet_transactions t JOIN wallets w ON w.id = t.wallet_id
      LEFT JOIN bookings b ON b.id = t.booking_id LEFT JOIN service_requests r ON r.id = b.request_id
      WHERE w.user_id = ${user.id} ORDER BY t.created_at DESC LIMIT 10`),
    db.execute(sql`SELECT id, amount_minor::float8 AS "amountMinor", currency_code AS currency, provider, method, provider_ref AS reference,
        status, note, created_at AS "createdAt"
      FROM wallet_topups WHERE user_id = ${user.id} ORDER BY created_at DESC LIMIT 20`),
    db.execute(sql`SELECT id, amount_minor::float8 AS "amountMinor", fee_minor::float8 AS "feeMinor", net_minor::float8 AS "netMinor", source,
        currency_code AS currency, method, account_number AS "accountNumber",
        account_name AS "accountName", status, reference, note, created_at AS "createdAt", processed_at AS "processedAt"
      FROM withdrawals WHERE user_id = ${user.id} AND source <> 'platform' ORDER BY created_at DESC LIMIT 20`),
    db.execute(sql`SELECT cm.currency_code AS currency, sum(cm.amount_minor)::float8 AS "amountMinor", count(*)::int AS count
      FROM commissions cm JOIN pro_profiles pp ON pp.id = cm.pro_id
      WHERE pp.user_id = ${user.id} AND cm.status = 'due' GROUP BY cm.currency_code`),
    // Bonuses and commissions not yet credited: waiting time or review.
    db.execute(sql`SELECT currency_code AS currency,
        coalesce(sum(amount_minor) FILTER (WHERE kind IN ('ride_bonus', 'delivery_bonus')), 0)::float8 AS "bonusMinor",
        coalesce(sum(amount_minor) FILTER (WHERE kind IN ('driver_referral', 'user_referral')), 0)::float8 AS "commissionMinor"
      FROM referral_rewards WHERE beneficiary_id = ${user.id} AND status IN ('pending', 'review') GROUP BY currency_code`),
    db.execute(sql`SELECT count(*)::int AS n FROM referrals WHERE program = 'user' AND referrer_id = ${user.id}`),
    db.execute(sql`SELECT 1 FROM couriers WHERE user_id = ${user.id}`),
    withdrawMethodsOf(db, user.countryCode),
  ]);
  // What is still owed on NOHIVO GO / DELIVERY: the balance shows it as negative until a top-up pays it (2026-12-21).
  for (const w of wallets as unknown as { currency: string; dueMinor?: number }[]) w.dueMinor = await dueTotal(db, user.id, w.currency);
  const thresholds: Record<string, number> = {};
  const earningsThresholds: Record<string, number> = {};
  for (const w of wallets as unknown as { currency: string }[]) {
    thresholds[w.currency] = await withdrawalMinimumMinor(db, w.currency, "commission");
    earningsThresholds[w.currency] = await withdrawalMinimumMinor(db, w.currency, "earnings");
  }
  const split = await getSplit(db);
  const fee = await withdrawalFee(db, user.countryCode, 0);
  const isPartner = partner.length > 0;
  return c.json({
    currency: country.currency,
    wallets,
    transactions,
    topups,
    withdrawals,
    dueCommissions,
    pendingRewards: rewards,
    // One balance that everyone can withdraw, top-ups included (Romaric, 2026-12-20 : « Oui, tout le solde »).
    canWithdraw: true,
    isPartner,
    online: notchpayCurrencies(c.env).includes(country.currency),
    // Mobile Money paid without leaving NOHIVO (Cameroon: MTN and Orange).
    directChannels: notchpayCurrencies(c.env).includes(country.currency) ? DIRECT_CHANNELS[user.countryCode] ?? [] : [],
    collectionAccounts: country.collectionAccounts,
    withdrawMethods: methods,
    withdrawalFee: { bp: fee.feeBp, fixedMinor: fee.feeFixedMinor },
    commissionThresholds: thresholds,
    earningsThresholds,
    referral: {
      code,
      codeActive: !!own?.active,
      userRateBp: split.referrerBp,
      driverRateBp: RATES_BP.driver_referral,
      bonusRateBp: split.clientBp,
      referees: Number((referees[0] as { n: number }).n),
    },
  });
});

/** Fee and net amount of a withdrawal, before asking for it. */
walletRoutes.get("/withdrawal-quote", async (c) => {
  const user = requireUser(c);
  const { amountMinor } = parseQuery(c, z.object({ amountMinor: z.coerce.number().int().positive().max(1e12) }));
  return c.json(await withdrawalFee(c.var.db, user.countryCode, amountMinor));
});

const HISTORY_CATEGORIES = [
  "topup", "ride_bonus", "delivery_bonus", "ride_payment", "delivery_payment", "expedition_payment",
  "driver_referral", "user_referral", "withdrawal_request", "withdrawal_paid", "refund", "adjustment",
  "job_payment", "earning", "subscription", "nohivo_commission", "store_payment", "place_payment",
  "ad_payment",
] as const;

/** Ledger kind(s) behind each category of the history. */
const CATEGORY_KINDS: Record<string, string[]> = {
  topup: ["topup"],
  ride_bonus: ["ride_bonus"],
  delivery_bonus: ["delivery_bonus"],
  ride_payment: ["ride_payment"],
  delivery_payment: ["delivery_payment"],
  expedition_payment: ["expedition_payment"],
  driver_referral: ["driver_referral"],
  user_referral: ["user_referral"],
  withdrawal_request: ["withdrawal"],
  withdrawal_paid: ["withdrawal"],
  refund: ["booking_refund", "ride_refund", "withdrawal_reversal", "store_refund", "place_refund", "ad_refund", "claim_refund"],
  adjustment: ["adjustment", "reward_reversal"],
  job_payment: ["booking_payment"],
  earning: ["booking_earning", "ride_earning", "store_earning", "place_earning"],
  subscription: ["subscription"],
  nohivo_commission: ["commission"],
  store_payment: ["store_payment"],
  place_payment: ["place_payment"],
  ad_payment: ["ad_payment"],
};

const kindToCategory = sql`CASE t.kind::text
    WHEN 'withdrawal' THEN CASE WHEN wd.status = 'paid' THEN 'withdrawal_paid' ELSE 'withdrawal_request' END
    WHEN 'booking_refund' THEN 'refund' WHEN 'ride_refund' THEN 'refund' WHEN 'withdrawal_reversal' THEN 'refund' WHEN 'store_refund' THEN 'refund' WHEN 'place_refund' THEN 'refund' WHEN 'ad_refund' THEN 'refund' WHEN 'claim_refund' THEN 'refund'
    WHEN 'reward_reversal' THEN 'adjustment'
    WHEN 'booking_payment' THEN 'job_payment'
    WHEN 'booking_earning' THEN 'earning' WHEN 'ride_earning' THEN 'earning' WHEN 'store_earning' THEN 'earning' WHEN 'place_earning' THEN 'earning'
    WHEN 'commission' THEN 'nohivo_commission'
    ELSE t.kind::text END`;

/**
 * Full financial history: every ledger line with its unique id, exact time, category, amount, currency,
 * compartment, counterpart, origin, status and balances before and after; plus the bonuses and commissions
 * still waiting (they have no balance yet). Filters: dates, category, status.
 */
walletRoutes.get("/history", async (c) => {
  const user = requireUser(c);
  const q = parseQuery(c, z.object({
    from: z.string().date().optional(),
    to: z.string().date().optional(),
    category: z.enum(HISTORY_CATEGORIES).optional(),
    status: z.enum(["completed", "pending", "review", "paid", "rejected", "cancelled", "reversed"]).optional(),
    page: z.coerce.number().int().min(1).max(500).default(1),
  }));
  const db = c.var.db;
  const kinds = q.category ? CATEGORY_KINDS[q.category] : null;
  const rewardKinds = q.category && ["ride_bonus", "delivery_bonus", "driver_referral", "user_referral"].includes(q.category) ? [q.category] : null;
  const from = q.from ? sql`${q.from}::date` : null;
  const to = q.to ? sql`(${q.to}::date + 1)` : null;
  const ledgerStatus = sql`(CASE WHEN t.kind = 'withdrawal' THEN CASE wd.status::text WHEN 'pending' THEN 'pending' ELSE wd.status::text END ELSE 'completed' END)`;
  const rows = await db.execute(sql`
    SELECT * FROM (
      SELECT t.id::text AS id, t.created_at AS "createdAt", ${kindToCategory} AS category, t.kind::text AS kind, t.bucket,
             t.amount_minor::float8 AS "amountMinor", w.currency_code AS currency, ${ledgerStatus} AS status,
             t.balance_before_minor::float8 AS "balanceBeforeMinor", t.balance_after_minor::float8 AS "balanceAfterMinor",
             cp.first_name || ' ' || cp.last_name AS counterparty, t.note,
             coalesce(rr.source_type, CASE WHEN t.ride_id IS NOT NULL THEN 'ride' WHEN t.booking_id IS NOT NULL THEN 'job'
                      WHEN t.topup_id IS NOT NULL THEN 'topup' WHEN t.withdrawal_id IS NOT NULL THEN 'withdrawal' END) AS "originType",
             coalesce(rr.source_id, t.ride_id, t.booking_id, t.topup_id, t.withdrawal_id)::text AS "originId",
             rd.service::text AS "rideService", rd.pickup_address AS "pickupAddress", rd.dropoff_address AS "dropoffAddress",
             rr.rate_bp AS "rateBp", rr.base_minor::float8 AS "baseMinor",
             coalesce(tp.method, wd.method) AS method, wd.account_number AS "accountNumber", wd.fee_minor::float8 AS "feeMinor", wd.net_minor::float8 AS "netMinor",
             sr.title AS "jobTitle"
      FROM wallet_transactions t JOIN wallets w ON w.id = t.wallet_id
      LEFT JOIN referral_rewards rr ON rr.id = t.reward_id
      LEFT JOIN users cp ON cp.id = coalesce(t.counterparty_id, CASE WHEN rr.kind IN ('driver_referral', 'user_referral') THEN rr.source_user_id END)
      LEFT JOIN rides rd ON rd.id = coalesce(t.ride_id, CASE WHEN rr.source_type = 'ride' THEN rr.source_id END)
      LEFT JOIN wallet_topups tp ON tp.id = t.topup_id
      LEFT JOIN withdrawals wd ON wd.id = t.withdrawal_id
      LEFT JOIN bookings b ON b.id = t.booking_id LEFT JOIN service_requests sr ON sr.id = b.request_id
      WHERE w.user_id = ${user.id}
        ${kinds ? sql`AND t.kind::text IN (${sql.join(kinds.map((k) => sql`${k}`), sql`, `)})` : sql``}
        ${q.category === "withdrawal_paid" ? sql`AND wd.status = 'paid'` : q.category === "withdrawal_request" ? sql`AND wd.status <> 'paid'` : sql``}
        ${from ? sql`AND t.created_at >= ${from}` : sql``}
        ${to ? sql`AND t.created_at < ${to}` : sql``}
      UNION ALL
      SELECT rr.id::text, rr.created_at, rr.kind, rr.kind, CASE WHEN rr.kind IN ('ride_bonus', 'delivery_bonus') THEN 'bonus' ELSE 'commission' END,
             rr.amount_minor::float8, rr.currency_code, rr.status, NULL, NULL,
             CASE WHEN rr.kind IN ('driver_referral', 'user_referral') THEN cp.first_name || ' ' || cp.last_name END, rr.cancel_reason,
             rr.source_type, rr.source_id::text, rd.service::text, rd.pickup_address, rd.dropoff_address,
             rr.rate_bp, rr.base_minor::float8, NULL, NULL, NULL, NULL, NULL
      FROM referral_rewards rr JOIN users cp ON cp.id = rr.source_user_id
      LEFT JOIN rides rd ON rr.source_type = 'ride' AND rd.id = rr.source_id
      WHERE rr.beneficiary_id = ${user.id} AND rr.status IN ('pending', 'review', 'cancelled')
        ${q.category ? (rewardKinds ? sql`AND rr.kind = ${rewardKinds[0]}` : sql`AND false`) : sql``}
        ${from ? sql`AND rr.created_at >= ${from}` : sql``}
        ${to ? sql`AND rr.created_at < ${to}` : sql``}
    ) h
    ${q.status ? sql`WHERE h.status = ${q.status}` : sql``}
    ORDER BY h."createdAt" DESC
    LIMIT 51 OFFSET ${(q.page - 1) * 50}`);
  return c.json({ entries: rows.slice(0, 50), hasMore: rows.length > 50 });
});

walletRoutes.post("/topups", async (c) => {
  const user = requireUser(c);
  const db = c.var.db;
  const input = await parseBody(c, z.object({
    amountMinor: z.number().int().positive().max(1e12),
    method: z.enum(["online", ...MANUAL_METHODS]),
    payerPhone: z.string().trim().max(32).optional(),
    reference: z.string().trim().min(4).max(120).optional(),
    /** MTN or Orange charged directly: the customer confirms on the phone, without leaving NOHIVO. */
    channel: z.enum(["cm.mtn", "cm.orange"]).optional(),
    /** Top-up made to pay a purchase right away: a debt is not taken from it. */
    forPayment: z.boolean().optional(),
  }));
  const country = await countryOf(db, user.countryCode);
  const currency = country.currency;
  const units = await minorUnits(db, currency);
  // Minimum: 100 for currencies without cents (FCFA...), 1 unit otherwise (1 EUR, 1 USD...).
  if (input.amountMinor < (units === 0 ? 100 : 10 ** units)) throw new ApiError(422, "amount_too_small");
  const wallet = await walletId(db, user.id, currency);

  if (input.method === "online") {
    if (!notchpayCurrencies(c.env).includes(currency)) throw new ApiError(422, "topup_unavailable");
    let directPhone: string | null = null;
    if (input.channel) {
      if (!(DIRECT_CHANNELS[user.countryCode] ?? []).includes(input.channel)) throw new ApiError(422, "topup_unavailable");
      // Cameroon numbers: 9 digits starting with 6, with or without +237.
      const digits = (input.payerPhone ?? "").replace(/\D/g, "").replace(/^00/, "");
      const local = digits.startsWith("237") ? digits.slice(3) : digits;
      if (!/^6\d{8}$/.test(local)) throw new ApiError(422, "mobile_money_number_invalid");
      directPhone = `+237${local}`;
      const [recent] = (await db.execute(sql`SELECT count(*)::int AS n FROM wallet_topups
        WHERE user_id = ${user.id} AND provider = 'notchpay' AND status = 'pending' AND created_at > now() - interval '10 minutes'`)) as unknown as { n: number }[];
      if ((recent?.n ?? 0) >= 3) throw new ApiError(429, "too_many_pending_topups");
    }
    const rows = await db.execute(sql`INSERT INTO wallet_topups (user_id, wallet_id, amount_minor, currency_code, provider, method, payer_phone, pays_order)
      VALUES (${user.id}, ${wallet}, ${input.amountMinor}, ${currency}, 'notchpay', 'online', ${directPhone ?? (input.payerPhone || null)}, ${input.forPayment === true})
      RETURNING id`);
    const topupId = (rows[0] as { id: string }).id;
    const started = await startNotchpayPayment(c.env, {
      reference: topupId,
      amountMajor: input.amountMinor / 10 ** units,
      currency,
      email: user.email,
      phone: directPhone ?? (input.payerPhone || user.phone),
      name: `${user.firstName} ${user.lastName}`,
      callback: `${c.env.APP_URL}/portefeuille?recharge=${topupId}`,
    });
    if (!started) {
      await db.execute(sql`UPDATE wallet_topups SET status = 'failed', updated_at = now() WHERE id = ${topupId}`);
      throw new ApiError(500, "payment_provider_error");
    }
    if (directPhone && input.channel && started.notchReference) {
      const charged = await chargeNotchpayMobile(c.env, started.notchReference, input.channel, directPhone, c.req.header("cf-connecting-ip") ?? null);
      if (charged.ok) return c.json({ topupId, direct: true }, 201);
    }
    // Without direct charge (not enabled on the Notch Pay account, or refused): the secure Notch Pay page, as before.
    return c.json({ topupId, redirectUrl: started.url, direct: false }, 201);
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
  const a = await amountText(db, input.amountMinor, currency);
  await notify(db, user.id, "wallet.topup_pending", { fr: `Recharge de ${a.fr} reçue`, en: `Top-up of ${a.en} received` },
    { fr: "NOHIVO vérifie votre paiement avant de créditer votre portefeuille.", en: "NOHIVO is checking your payment before crediting your wallet." }, "/portefeuille");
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

/** A real top-up pays what is still owed (rides, cancellation fees); one made to pay a purchase does not. */
async function settleDuesAfterTopup(db: AppEnv["Variables"]["db"], topupId: string, userId: string) {
  const [t] = (await db.execute(sql`SELECT pays_order AS "paysOrder" FROM wallet_topups WHERE id = ${topupId}`)) as unknown as { paysOrder: boolean }[];
  if (t?.paysOrder) return;
  await settleDuesFromWallet(db, userId).catch((e) => console.error("settle dues", e));
}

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
    const credited = await creditTopup(db, topupId, null, p.reference);
    if (credited) await settleDuesAfterTopup(db, topupId, credited.userId);
  } else if (["failed", "canceled", "expired"].includes(p.status)) {
    const changed = await db.execute(sql`UPDATE wallet_topups SET status = ${p.status === "canceled" ? "cancelled" : "failed"}, updated_at = now()
      WHERE id = ${topupId} AND status = 'pending' RETURNING user_id AS "userId"`);
    const row = changed[0] as { userId: string } | undefined;
    if (row) {
      const a = await amountText(db, Number(t.amountMinor), t.currency);
      await notify(db, row.userId, "wallet.topup_failed", { fr: `Recharge de ${a.fr} non aboutie`, en: `Top-up of ${a.en} not completed` },
        { fr: "Votre portefeuille n'a pas été crédité.", en: "Your wallet was not credited." }, "/portefeuille");
    }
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
  const input = await parseBody(c, z.object({
    // "place": a NOHIVO PLACE owner's earnings, which can only be withdrawn.
    // "all": the one balance of the wallet, top-ups, earnings, bonuses and commissions together (2026-12-20).
    source: z.enum(["all", "earnings", "commission", "place"]).default("all"),
    amountMinor: z.number().int().positive().max(1e12),
    currency: z.string().length(3).toUpperCase(),
    method: z.enum(WITHDRAW_METHODS),
    accountNumber: z.string().trim().min(6).max(64),
    accountName: z.string().trim().min(2).max(120),
    payoutCode: z.string().trim().regex(/^\d{6}$/).optional(),
  }));
  const db = c.var.db;
  if (!(await withdrawMethodsOf(db, user.countryCode)).includes(input.method)) throw new ApiError(422, "withdrawal_method_unavailable");
  if (input.source === "earnings") {
    const partner = await db.execute(sql`SELECT 1 FROM couriers WHERE user_id = ${user.id}`);
    if (!user.roles.includes("pro") && !partner.length && !user.adminRole) throw new ApiError(403, "withdrawal_pro_only");
  }
  if (input.source === "place") {
    const owner = await db.execute(sql`SELECT 1 FROM lodging_establishments WHERE owner_id = ${user.id} LIMIT 1`);
    if (!owner.length) throw new ApiError(403, "withdrawal_pro_only");
  }
  // From 10 US dollars for earnings and 30 for referral commissions (set by the administration), in the local equivalent.
  const threshold = await withdrawalMinimumMinor(db, input.currency, input.source === "commission" ? "commission" : "earnings");
  if (input.amountMinor < threshold) throw new ApiError(422, "withdrawal_below_threshold");
  const { feeMinor, netMinor } = await withdrawalFee(db, user.countryCode, input.amountMinor);
  if (netMinor <= 0) throw new ApiError(422, "withdrawal_fee_too_high");
  // Bank or Mobile Money details never confirmed by this person: confirmed first with the code sent by e-mail.
  const pending = await confirmPayoutDetails(c, user,
    { method: input.method, account: input.accountNumber, holder: input.accountName }, input.payoutCode);
  if (pending) return c.json(pending, 202);
  const created = await db.transaction(async (tx) => {
    const ws = await tx.execute(sql`SELECT id FROM wallets WHERE user_id = ${user.id} AND currency_code = ${input.currency}`);
    const wallet = (ws[0] as { id: string } | undefined)?.id;
    if (!wallet) throw new ApiError(409, "insufficient_funds");
    // A debt (ride or cancellation fee not paid) stays covered: only what is left beyond it can be withdrawn.
    const due = await dueTotal(tx, user.id, input.currency);
    if (due > 0) {
      const [w] = (await tx.execute(sql`SELECT ${TOTAL_SQL}::float8 AS total FROM wallets WHERE id = ${wallet} FOR UPDATE`)) as unknown as { total: number }[];
      if (Number(w?.total ?? 0) - due < input.amountMinor) throw new ApiError(409, "insufficient_funds");
    }
    const rows = await tx.execute(sql`INSERT INTO withdrawals (user_id, wallet_id, amount_minor, fee_minor, net_minor, source, currency_code, method, account_number, account_name)
      VALUES (${user.id}, ${wallet}, ${input.amountMinor}, ${feeMinor}, ${netMinor}, ${input.source}, ${input.currency}, ${input.method}, ${input.accountNumber}, ${input.accountName})
      RETURNING id`);
    const withdrawalId = (rows[0] as { id: string }).id;
    await move(tx, wallet, -input.amountMinor, "withdrawal", { withdrawalId, actorId: user.id, bucket: SOURCE_BUCKET[input.source], quiet: true });
    return withdrawalId;
  });
  const asked = await amountText(db, input.amountMinor, input.currency);
  const net = await amountText(db, netMinor, input.currency);
  await notify(db, user.id, "wallet.withdrawal_requested", { fr: `Demande de retrait de ${asked.fr}`, en: `Withdrawal request of ${asked.en}` },
    { fr: `Vous recevrez ${net.fr} après les frais. NOHIVO traite votre demande.`, en: `You will receive ${net.en} after fees. NOHIVO is processing your request.` }, "/portefeuille");
  return c.json({ withdrawalId: created, feeMinor, netMinor }, 201);
});

walletRoutes.post("/withdrawals/:id/cancel", async (c) => {
  const user = requireUser(c);
  const id = c.req.param("id");
  if (!z.string().uuid().safeParse(id).success) throw new ApiError(404, "withdrawal_not_found");
  const cancelled = await c.var.db.transaction(async (tx) => {
    const rows = await tx.execute(sql`UPDATE withdrawals SET status = 'cancelled', processed_at = now()
      WHERE id = ${id} AND user_id = ${user.id} AND status = 'pending' AND source <> 'platform'
      RETURNING wallet_id AS "walletId", amount_minor::float8 AS "amountMinor", source, currency_code AS currency`);
    const w = rows[0] as { walletId: string; amountMinor: number; source: string; currency: string } | undefined;
    if (!w) throw new ApiError(409, "withdrawal_not_pending");
    await giveBackWithdrawal(tx, w.walletId, id, Number(w.amountMinor), SOURCE_BUCKET[w.source] ?? "main", { actorId: user.id, quiet: true });
    return w;
  });
  const a = await amountText(c.var.db, Number(cancelled.amountMinor), cancelled.currency);
  await notify(c.var.db, user.id, "wallet.withdrawal_cancelled", { fr: `Retrait de ${a.fr} annulé`, en: `Withdrawal of ${a.en} cancelled` },
    { fr: "Le montant est revenu dans votre portefeuille.", en: "The amount is back in your wallet." }, "/portefeuille");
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
      FROM wallets WHERE owner = 'user' GROUP BY currency_code ORDER BY currency_code`),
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
    WHERE t.status = ${p.status} AND (${adminCountry(c)}::text IS NULL OR u.country_code = ${adminCountry(c)})
    ORDER BY t.created_at ${p.status === "pending" ? sql`ASC` : sql`DESC`} LIMIT 200`);
  return c.json({ topups: rows });
});

walletAdminRoutes.post("/topups/:id", async (c) => {
  const actor = requirePermission(c, "finance.manage", "cash.manage");
  const input = await parseBody(c, z.object({ action: z.enum(["approve", "reject"]), note: z.string().trim().max(500).optional() }));
  const id = c.req.param("id");
  if (!z.string().uuid().safeParse(id).success) throw new ApiError(404, "topup_not_found");
  const rows = await c.var.db.execute(sql`SELECT t.user_id AS "userId", t.amount_minor::float8 AS "amountMinor", t.currency_code AS currency, u.country_code AS country
    FROM wallet_topups t JOIN users u ON u.id = t.user_id WHERE t.id = ${id} AND t.status = 'pending' AND t.provider = 'manual'`);
  const t = rows[0] as { userId: string; amountMinor: number; currency: string; country: string } | undefined;
  if (!t) throw new ApiError(409, "topup_not_pending");
  if (adminCountry(c) && t.country !== adminCountry(c)) throw new ApiError(403, "admin_other_country");
  if (input.action === "approve") {
    if (input.note) await c.var.db.execute(sql`UPDATE wallet_topups SET note = ${input.note} WHERE id = ${id}`);
    const done = await creditTopup(c.var.db, id, actor.id);
    if (!done) throw new ApiError(409, "topup_not_pending");
    await settleDuesAfterTopup(c.var.db, id, done.userId);
  } else {
    if (!input.note) throw new ApiError(422, "note_required");
    const upd = await c.var.db.execute(sql`UPDATE wallet_topups SET status = 'failed', note = ${input.note}, reviewed_by = ${actor.id},
      reviewed_at = now(), updated_at = now() WHERE id = ${id} AND status = 'pending' RETURNING id`);
    if (!upd.length) throw new ApiError(409, "topup_not_pending");
    const a = await amountText(c.var.db, Number(t.amountMinor), t.currency);
    await notify(c.var.db, t.userId, "wallet.topup_rejected", { fr: `Recharge de ${a.fr} non validée`, en: `Top-up of ${a.en} not approved` },
      { fr: input.note, en: input.note }, "/portefeuille");
  }
  await audit(c, "wallet.topup_" + input.action, "wallet_topup", id, { note: input.note });
  return c.json({ ok: true });
});

walletAdminRoutes.get("/withdrawals", async (c) => {
  requirePermission(c, "finance.read");
  const p = parseQuery(c, z.object({ status: z.enum(["pending", "paid", "rejected", "cancelled"]).default("pending") }));
  const rows = await c.var.db.execute(sql`
    SELECT w.id, w.amount_minor::float8 AS "amountMinor", w.fee_minor::float8 AS "feeMinor", w.net_minor::float8 AS "netMinor", w.source,
           w.currency_code AS currency, w.method, w.account_number AS "accountNumber",
           w.account_name AS "accountName", w.status, w.reference, w.note, w.created_at AS "createdAt", w.processed_at AS "processedAt",
           u.first_name || ' ' || u.last_name AS "userName", u.email, u.phone,
           pp.display_name AS "proName", pp.slug AS "proSlug", pp.verification_status AS "verification",
           w.approved_by AS "approvedById", ap.first_name || ' ' || ap.last_name AS "approvedByName", w.approved_at AS "approvedAt"
    FROM withdrawals w JOIN users u ON u.id = w.user_id LEFT JOIN pro_profiles pp ON pp.user_id = u.id LEFT JOIN users ap ON ap.id = w.approved_by
    WHERE w.status = ${p.status} AND (${adminCountry(c)}::text IS NULL OR u.country_code = ${adminCountry(c)})
    ORDER BY w.created_at ${p.status === "pending" ? sql`ASC` : sql`DESC`} LIMIT 200`);
  const big = await secondApprovalChecker(c.var.db, "withdrawal");
  return c.json({ withdrawals: (rows as unknown as { amountMinor: number; currency: string }[]).map((w) => ({ ...w, needsSecond: big(Number(w.amountMinor), w.currency) })) });
});

walletAdminRoutes.post("/withdrawals/:id", async (c) => {
  const actor = requirePermission(c, "finance.manage", "cash.manage");
  const input = await parseBody(c, z.object({
    action: z.enum(["approve", "paid", "rejected"]),
    reference: z.string().trim().max(120).optional(),
    note: z.string().trim().max(500).optional(),
  }));
  const id = c.req.param("id");
  if (!z.string().uuid().safeParse(id).success) throw new ApiError(404, "withdrawal_not_found");
  // Team by country and two administrators for large amounts: one confirms, another one sends.
  const [cur] = (await c.var.db.execute(sql`SELECT w.amount_minor::float8 AS "amountMinor", w.currency_code AS currency, w.approved_by AS "approvedBy",
      w.status, u.country_code AS country FROM withdrawals w JOIN users u ON u.id = w.user_id WHERE w.id = ${id}`)) as unknown as
    { amountMinor: number; currency: string; approvedBy: string | null; status: string; country: string }[];
  if (!cur) throw new ApiError(404, "withdrawal_not_found");
  if (adminCountry(c) && cur.country !== adminCountry(c)) throw new ApiError(403, "admin_other_country");
  if (cur.status !== "pending") throw new ApiError(409, "withdrawal_not_pending");
  if (input.action === "approve") {
    const done = await c.var.db.execute(sql`UPDATE withdrawals SET approved_by = ${actor.id}, approved_at = now()
      WHERE id = ${id} AND status = 'pending' AND approved_by IS NULL RETURNING id`);
    if (!done.length) throw new ApiError(409, "withdrawal_already_approved");
    await audit(c, "wallet.withdrawal_approved", "withdrawal", id, {});
    return c.json({ ok: true });
  }
  if (input.action === "paid" && (await secondApprovalChecker(c.var.db, "withdrawal"))(Number(cur.amountMinor), cur.currency)) {
    if (!cur.approvedBy) throw new ApiError(409, "second_admin_required");
    if (cur.approvedBy === actor.id) throw new ApiError(403, "second_admin_must_differ");
  }
  if (input.action === "paid" && !input.reference) throw new ApiError(422, "reference_required");
  if (input.action === "rejected" && !input.note) throw new ApiError(422, "note_required");
  const w = await c.var.db.transaction(async (tx) => {
    const rows = await tx.execute(sql`UPDATE withdrawals SET status = ${input.action}, reference = ${input.reference ?? null},
        note = ${input.note ?? null}, processed_by = ${actor.id}, processed_at = now()
      WHERE id = ${id} AND status = 'pending'
      RETURNING user_id AS "userId", wallet_id AS "walletId", amount_minor::float8 AS "amountMinor", source,
        net_minor::float8 AS "netMinor", currency_code AS currency`);
    const row = rows[0] as { userId: string; walletId: string; amountMinor: number; source: string; netMinor: number; currency: string } | undefined;
    if (!row) throw new ApiError(409, "withdrawal_not_pending");
    if (input.action === "rejected") {
      await giveBackWithdrawal(tx, row.walletId, id, Number(row.amountMinor), SOURCE_BUCKET[row.source] ?? "main", { actorId: actor.id, note: input.note, quiet: true });
    }
    return row;
  });
  const sentAmount = await amountText(c.var.db, Number(w.netMinor), w.currency);
  const backAmount = await amountText(c.var.db, Number(w.amountMinor), w.currency);
  await notify(c.var.db, w.userId, "wallet.withdrawal_" + input.action,
    input.action === "paid" ? { fr: `Retrait de ${sentAmount.fr} envoyé`, en: `Withdrawal of ${sentAmount.en} sent` }
      : { fr: `Retrait refusé, ${backAmount.fr} recrédités`, en: `Withdrawal rejected, ${backAmount.en} credited back` },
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
