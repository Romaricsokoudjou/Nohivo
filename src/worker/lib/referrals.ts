import { sql } from "drizzle-orm";
import type { Database } from "../db/client";
import { ApiError } from "./http";
import { notify } from "./notify";
import { move, walletId, type Bucket, type Executor, type TxKind } from "./wallet";
import { convertMinor, getSetting, roundUpClear } from "./money";

/**
 * Referral programmes, order bonuses and their payment into wallets.
 *
 * Rules (rates in basis points, 100 bp = 1 %):
 * - a driver or rider earns 5 % of every payment their directly referred partners make to NOHIVO (subscriptions);
 * - rides and deliveries paid with the wallet are split once the client confirms the payment (lib/settlement.ts):
 *   the client's bonus and the professional's sponsor's commission are written here as rewards already credited;
 * - a top-up never yields a bonus or a commission.
 * One level only: nobody earns on the people referred by their own referees.
 *
 * Every reward is a row of referral_rewards, unique per kind and source payment, so a payment can never pay twice.
 * Order rewards wait REWARD_HOLD_HOURS ("pending") so that a cancelled or refunded order never yields a final reward;
 * rewards with a fraud signal wait for an administrator ("review"). Once released, the amount is written to the
 * wallet ledger (bonus or commission compartment), which can never be changed or deleted afterwards.
 */

export const RATES_BP = {
  driver_referral: 500,
  user_referral: 300,
  ride_bonus: 500,
  delivery_bonus: 500,
  expedition_bonus: 0,
  topup_bonus: 0,
} as const;

export type RewardKind = "ride_bonus" | "delivery_bonus" | "driver_referral" | "user_referral";
export type Program = "driver" | "user";

/** Time during which an order reward can still be cancelled by a refund. */
export const REWARD_HOLD_HOURS = 48;

const BUCKET_OF: Record<RewardKind, Bucket> = {
  ride_bonus: "bonus",
  delivery_bonus: "bonus",
  driver_referral: "commission",
  user_referral: "commission",
};

/* ------------------------------------------------------------------ */
/* Codes                                                               */
/* ------------------------------------------------------------------ */

/** Returns the user's personal code: their member identifier (AD00001, PR00001, UL00001). */
export async function ensureReferralCode(db: Executor, userId: string): Promise<string> {
  const rows = (await db.execute(sql`SELECT member_id AS code FROM users WHERE id = ${userId}`)) as unknown as { code: string }[];
  if (!rows[0]) throw new ApiError(500, "referral_code_unavailable");
  return rows[0].code;
}

export const normalizeCode = (code: string) => code.trim().toUpperCase().replace(/\s+/g, "");

/**
 * True for a member who works on NOHIVO (driver or rider, professional, home staff, STORE seller) and whose account is
 * not verified and active yet: their code cannot be used until NOHIVO has checked them. The NOHIVO team's accounts
 * (administrators) are never held back. Needs the alias u (users).
 */
export const unverifiedWorkerSql = sql`(u.admin_role_id IS NULL AND (
  EXISTS (SELECT 1 FROM couriers xco WHERE xco.user_id = u.id AND NOT (xco.verification_status = 'approved' AND xco.ride_status = 'active'))
  OR EXISTS (SELECT 1 FROM pro_profiles xpp WHERE xpp.user_id = u.id AND xpp.verification_status <> 'approved')
  OR EXISTS (SELECT 1 FROM care_candidates xca WHERE xca.user_id = u.id AND xca.status <> 'validated')
  OR EXISTS (SELECT 1 FROM store_shops xst WHERE xst.owner_id = u.id AND xst.status NOT IN ('accepted', 'contract_pending', 'contract_signed', 'active'))))`;

/**
 * True when a sponsor may earn their commission now (Romaric, 2026-12-16): members who work on NOHIVO and the
 * NOHIVO team always may; a user may while their partnership runs (90 days from the first order, +30 days per paid
 * order, kept up to date in the database by nohivo_partner_days). Needs the alias u (users).
 */
export const partnerActiveSql = sql`(u.partner_until > now() OR nohivo_partner_exempt(u.id))`;

/**
 * Links a new account (or a new driver) to the person whose code they entered.
 * Refuses unknown codes, self-referral, a second sponsor, and, for the driver programme, a code that is not a driver's.
 * Signals that need a human look (same network address as the sponsor) are kept as flags.
 */
export async function linkReferral(db: Executor, input: { program: Program; code: string; refereeId: string; ip: string | null }) {
  const code = normalizeCode(input.code);
  if (!/^[A-Z0-9]{4,12}$/.test(code)) throw new ApiError(422, "referral_code_invalid");
  const [referrer] = (await db.execute(sql`
    SELECT u.id, u.status, EXISTS (SELECT 1 FROM couriers co WHERE co.user_id = u.id) AS "isDriver", ${unverifiedWorkerSql} AS unverified
    FROM users u WHERE u.referral_code = ${code}`)) as unknown as { id: string; status: string; isDriver: boolean; unverified: boolean }[];
  if (!referrer || referrer.status !== "active") throw new ApiError(422, "referral_code_invalid");
  // A worker's code only works once NOHIVO has verified their account.
  if (referrer.unverified) throw new ApiError(422, "referral_code_not_verified");
  if (referrer.id === input.refereeId) throw new ApiError(422, "referral_self");
  if (input.program === "driver" && !referrer.isDriver) throw new ApiError(422, "referral_code_not_driver");
  // A referee cannot sponsor their own sponsor back in the same programme.
  const loop = await db.execute(sql`SELECT 1 FROM referrals WHERE program = ${input.program} AND referrer_id = ${input.refereeId} AND referee_id = ${referrer.id}`);
  if (loop.length) throw new ApiError(422, "referral_self");

  const flags: string[] = [];
  if (input.ip) {
    const sameIp = await db.execute(sql`SELECT 1 FROM sessions WHERE user_id = ${referrer.id} AND ip = ${input.ip}
      AND created_at > now() - interval '30 days' LIMIT 1`);
    if (sameIp.length) flags.push("same_ip");
  }
  const rows = await db.execute(sql`INSERT INTO referrals (program, referrer_id, referee_id, code, signup_ip, flags)
    VALUES (${input.program}, ${referrer.id}, ${input.refereeId}, ${code}, ${input.ip}, ${sqlTextArray(flags)})
    ON CONFLICT (program, referee_id) DO NOTHING RETURNING id`);
  if (!rows.length) throw new ApiError(409, "referral_already_linked");
  return { referrerId: referrer.id, flags };
}

const sqlTextArray = (items: string[]) => sql`${`{${items.join(",")}}`}::text[]`;

/* ------------------------------------------------------------------ */
/* Rewards                                                             */
/* ------------------------------------------------------------------ */

interface RewardInput {
  kind: RewardKind;
  beneficiaryId: string;
  referralId?: string | null;
  sourceType: "ride" | "subscription" | "expedition";
  sourceId: string;
  sourceUserId: string;
  baseMinor: number;
  currency: string;
  holdHours: number;
  flags?: string[];
}

/** Records a reward once per kind and source. Returns its id, or null when it already exists or rounds to zero. */
export async function createReward(tx: Executor, r: RewardInput) {
  const rate = RATES_BP[r.kind];
  const amount = Math.floor((Number(r.baseMinor) * rate) / 10000);
  if (amount <= 0) return null;
  const flags = r.flags ?? [];
  const rows = await tx.execute(sql`INSERT INTO referral_rewards (kind, beneficiary_id, referral_id, source_type, source_id, source_user_id,
      base_minor, rate_bp, amount_minor, currency_code, status, flags, available_at)
    VALUES (${r.kind}, ${r.beneficiaryId}, ${r.referralId ?? null}, ${r.sourceType}, ${r.sourceId}, ${r.sourceUserId},
            ${r.baseMinor}, ${rate}, ${amount}, ${r.currency}, ${flags.length ? "review" : "pending"}, ${sqlTextArray(flags)},
            now() + make_interval(hours => ${r.holdHours}))
    ON CONFLICT (kind, source_type, source_id) DO NOTHING RETURNING id`);
  return (rows[0] as { id: string } | undefined)?.id ?? null;
}

/**
 * Credits one reward whose waiting time is over. Does nothing when it is not due, already credited,
 * or when its beneficiary is suspended (it stays pending until the account is reinstated or the reward cancelled).
 */
export async function releaseReward(tx: Executor, rewardId: string, actorId: string | null = null, force = false) {
  const rows = await tx.execute(sql`UPDATE referral_rewards rr SET status = 'available', credited_at = now(),
      reviewed_by = coalesce(${actorId}, rr.reviewed_by)
    FROM users u
    WHERE rr.id = ${rewardId} AND u.id = rr.beneficiary_id AND u.status = 'active'
      AND (rr.status = 'pending' ${force ? sql`OR rr.status = 'review'` : sql``})
      AND (rr.available_at <= now() ${force ? sql`OR true` : sql``})
    RETURNING rr.kind, rr.beneficiary_id AS "beneficiaryId", rr.amount_minor::float8 AS "amountMinor", rr.currency_code AS currency,
              rr.source_user_id AS "sourceUserId", rr.source_type AS "sourceType", rr.source_id AS "sourceId"`);
  const r = rows[0] as { kind: RewardKind; beneficiaryId: string; amountMinor: number; currency: string; sourceUserId: string; sourceType: string; sourceId: string } | undefined;
  if (!r) return null;
  const wallet = await walletId(tx, r.beneficiaryId, r.currency);
  await move(tx, wallet, Number(r.amountMinor), r.kind as TxKind, {
    bucket: BUCKET_OF[r.kind],
    rewardId,
    rideId: r.sourceType === "ride" ? r.sourceId : null,
    // A bonus comes from NOHIVO; a commission from the referee's payment.
    counterpartyId: BUCKET_OF[r.kind] === "bonus" ? null : r.sourceUserId,
    actorId,
  });
  return r;
}

/** Credits every reward whose waiting time is over (scheduled task, and each time a wallet is opened). */
export async function releaseDueRewards(db: Database, beneficiaryId?: string) {
  const due = (await db.execute(sql`SELECT id FROM referral_rewards
    WHERE status = 'pending' AND available_at <= now() ${beneficiaryId ? sql`AND beneficiary_id = ${beneficiaryId}` : sql``}
    ORDER BY available_at LIMIT 500`)) as unknown as { id: string }[];
  let count = 0;
  for (const { id } of due) {
    const done = await db.transaction((tx) => releaseReward(tx, id));
    if (done) {
      count++;
      if (!beneficiaryId) {
        await notify(db, done.beneficiaryId, "wallet.reward",
          done.kind.endsWith("bonus") ? { fr: "Bonus crédité", en: "Bonus credited" } : { fr: "Commission de parrainage créditée", en: "Referral commission credited" },
          null, "/portefeuille");
      }
    }
  }
  return count;
}

/**
 * Cancels the rewards produced by a payment that is cancelled or refunded.
 * Not yet credited: they are simply cancelled. Already credited: the amount is taken back from the same compartment,
 * as far as its balance allows, and the line "reward_reversal" shows it in the history.
 */
export async function cancelRewardsFor(tx: Executor, sourceType: string, sourceId: string, reason: string, actorId: string | null) {
  await tx.execute(sql`UPDATE referral_rewards SET status = 'cancelled', cancelled_at = now(), cancel_reason = ${reason}, reviewed_by = ${actorId}
    WHERE source_type = ${sourceType} AND source_id = ${sourceId} AND status IN ('pending', 'review')`);
  const credited = (await tx.execute(sql`UPDATE referral_rewards SET status = 'reversed', cancelled_at = now(), cancel_reason = ${reason}, reviewed_by = ${actorId}
    WHERE source_type = ${sourceType} AND source_id = ${sourceId} AND status = 'available'
    RETURNING id, kind, beneficiary_id AS "beneficiaryId", amount_minor::float8 AS "amountMinor", currency_code AS currency`)) as unknown as {
    id: string; kind: RewardKind; beneficiaryId: string; amountMinor: number; currency: string;
  }[];
  for (const r of credited) {
    const bucket = BUCKET_OF[r.kind];
    const wallet = await walletId(tx, r.beneficiaryId, r.currency);
    const [w] = (await tx.execute(sql`SELECT ${sql.raw(bucket === "bonus" ? "bonus_minor" : "commission_minor")}::float8 AS b FROM wallets WHERE id = ${wallet} FOR UPDATE`)) as unknown as { b: number }[];
    const take = Math.min(Number(r.amountMinor), Number(w?.b ?? 0));
    if (take > 0) {
      await move(tx, wallet, -take, "reward_reversal", {
        bucket, rewardId: r.id, rideId: sourceType === "ride" ? sourceId : null, actorId,
        note: take < Number(r.amountMinor) ? `${reason} (repris ${take} sur ${r.amountMinor})` : reason,
      });
    }
  }
}

/* ------------------------------------------------------------------ */
/* Triggers                                                            */
/* ------------------------------------------------------------------ */

/**
 * A driver or rider paid a subscription (wallet, or cash received by NOHIVO): their direct sponsor earns 5 %.
 * The payment is already confirmed, so the commission is credited at once unless it needs a review.
 */
export async function onSubscriptionPaid(tx: Executor, sub: { id: string; partnerUserId: string; priceMinor: number; currency: string }) {
  const [ref] = (await tx.execute(sql`SELECT r.id, r.referrer_id AS "referrerId", r.flags FROM referrals r
    JOIN users u ON u.id = r.referrer_id
    WHERE r.program = 'driver' AND r.referee_id = ${sub.partnerUserId} AND r.status = 'active'`)) as unknown as { id: string; referrerId: string; flags: string[] }[];
  if (!ref) return null;
  const rewardId = await createReward(tx, {
    kind: "driver_referral",
    beneficiaryId: ref.referrerId,
    referralId: ref.id,
    sourceType: "subscription",
    sourceId: sub.id,
    sourceUserId: sub.partnerUserId,
    baseMinor: sub.priceMinor,
    currency: sub.currency,
    holdHours: 0,
    flags: (ref.flags ?? []).map((f) => `referral_${f}`),
  });
  if (rewardId) await releaseReward(tx, rewardId);
  return rewardId;
}

/* ------------------------------------------------------------------ */
/* Withdrawal threshold                                                */
/* ------------------------------------------------------------------ */

export interface WithdrawalMinimums {
  earnings: { amountMinor: number; currency: string };
  commission: { amountMinor: number; currency: string };
}
export const DEFAULT_WITHDRAWAL_MINIMUMS: WithdrawalMinimums = {
  earnings: { amountMinor: 1000, currency: "USD" },
  commission: { amountMinor: 3000, currency: "USD" },
};

/**
 * Smallest withdrawal, in minor units of the given currency: by default 10 US dollars for earnings and 30 US dollars
 * for referral commissions, set by the administration and converted at the stored rate, rounded up to a clear amount.
 */
export async function withdrawalMinimumMinor(db: Executor, currency: string, source: "earnings" | "commission") {
  const mins = await getSetting<WithdrawalMinimums>(db, "withdrawal_minimums", DEFAULT_WITHDRAWAL_MINIMUMS);
  const m = mins[source] ?? DEFAULT_WITHDRAWAL_MINIMUMS[source];
  const converted = await convertMinor(db, m.amountMinor, m.currency, currency);
  if (converted) return converted.amountMinor;
  // No rate stored yet: last known order of magnitude (1 EUR = 1,08 USD), as before.
  const [row] = (await db.execute(sql`SELECT (SELECT rate::float8 FROM exchange_rates WHERE base = 'EUR' AND quote = ${currency}) AS cur,
      (SELECT minor_units FROM currencies WHERE code = ${currency}) AS units`)) as unknown as { cur: number | null; units: number | null }[];
  const digits = Number(row?.units ?? 2);
  const major = (m.amountMinor / 100 / 1.08) * Number(row?.cur ?? 1.08);
  return roundUpClear(major * 10 ** digits, digits);
}

/** Smallest withdrawal of referral commissions (kept for the existing screens). */
export const commissionThresholdMinor = (db: Executor, currency: string) => withdrawalMinimumMinor(db, currency, "commission");

/** Withdrawal fee of a country, and the net amount the person receives. */
export async function withdrawalFee(db: Executor, countryCode: string, amountMinor: number) {
  const [c] = (await db.execute(sql`SELECT withdrawal_fee_bp AS bp, withdrawal_fee_fixed_minor::float8 AS fixed FROM countries WHERE code = ${countryCode}`)) as unknown as {
    bp: number; fixed: number;
  }[];
  const fee = Math.floor((amountMinor * Number(c?.bp ?? 0)) / 10000) + Number(c?.fixed ?? 0);
  return { feeMinor: fee, netMinor: amountMinor - fee, feeBp: Number(c?.bp ?? 0), feeFixedMinor: Number(c?.fixed ?? 0) };
}
