import { sql } from "drizzle-orm";
import type { Database } from "../db/client";
import { ApiError } from "./http";
import { notify } from "./notify";
import { move, walletId, type Bucket, type Executor, type TxKind } from "./wallet";

/**
 * Referral programmes, order bonuses and their payment into wallets.
 *
 * Rules (rates in basis points, 100 bp = 1 %):
 * - a driver or rider earns 5 % of every payment their directly referred partners make to NOHIVO (subscriptions);
 * - a user earns 3 % of every ride, delivery or shipment their referred users pay through the wallet;
 * - a user gets a 5 % bonus on every ride or delivery paid with the wallet (not on shipments, never on a top-up).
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

// No 0/O or 1/I, which are easy to confuse when a code is read aloud or copied by hand.
const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

function newCode() {
  const bytes = crypto.getRandomValues(new Uint8Array(6));
  return "NV" + Array.from(bytes, (b) => ALPHABET[b % ALPHABET.length]).join("");
}

/** Returns the user's personal code, creating it the first time. */
export async function ensureReferralCode(db: Executor, userId: string): Promise<string> {
  const [row] = (await db.execute(sql`SELECT referral_code AS code FROM users WHERE id = ${userId}`)) as unknown as { code: string | null }[];
  if (row?.code) return row.code;
  for (let i = 0; i < 8; i++) {
    const code = newCode();
    const taken = await db.execute(sql`SELECT 1 FROM users WHERE referral_code = ${code}`);
    if (taken.length) continue;
    const upd = (await db.execute(sql`UPDATE users SET referral_code = coalesce(referral_code, ${code}) WHERE id = ${userId}
      RETURNING referral_code AS code`)) as unknown as { code: string }[];
    if (upd[0]) return upd[0].code;
  }
  throw new ApiError(500, "referral_code_unavailable");
}

export const normalizeCode = (code: string) => code.trim().toUpperCase().replace(/\s+/g, "");

/**
 * Links a new account (or a new driver) to the person whose code they entered.
 * Refuses unknown codes, self-referral, a second sponsor, and, for the driver programme, a code that is not a driver's.
 * Signals that need a human look (same network address as the sponsor) are kept as flags.
 */
export async function linkReferral(db: Executor, input: { program: Program; code: string; refereeId: string; ip: string | null }) {
  const code = normalizeCode(input.code);
  if (!/^[A-Z0-9]{4,12}$/.test(code)) throw new ApiError(422, "referral_code_invalid");
  const [referrer] = (await db.execute(sql`
    SELECT u.id, u.status, EXISTS (SELECT 1 FROM couriers co WHERE co.user_id = u.id) AS "isDriver"
    FROM users u WHERE u.referral_code = ${code}`)) as unknown as { id: string; status: string; isDriver: boolean }[];
  if (!referrer || referrer.status !== "active") throw new ApiError(422, "referral_code_invalid");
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

interface PaidRide {
  id: string;
  service: string;
  clientId: string;
  courierUserId: string;
  paidMinor: number;
  bonusUsedMinor: number;
  currency: string;
  distanceM: number;
  startedAt: string | Date | null;
  completedAt: string | Date;
}

/** Fraud signals on a completed order paid with the wallet. */
async function rideFlags(tx: Executor, ride: PaidRide, referrerId: string | null) {
  const flags: string[] = [];
  if (referrerId && referrerId === ride.courierUserId) flags.push("referrer_is_partner");
  const started = ride.startedAt ? new Date(ride.startedAt).getTime() : null;
  const minSeconds = Math.max(60, ride.distanceM / 25);
  if (!started || (new Date(ride.completedAt).getTime() - started) / 1000 < minSeconds) flags.push("too_fast");
  const [pair] = (await tx.execute(sql`SELECT count(*)::int AS n FROM rides r JOIN couriers co ON co.id = r.courier_id
    WHERE r.client_id = ${ride.clientId} AND co.user_id = ${ride.courierUserId} AND r.payment_method = 'wallet'
      AND r.status = 'completed' AND r.completed_at > now() - interval '24 hours'`)) as unknown as { n: number }[];
  if (Number(pair?.n ?? 0) > 3) flags.push("repeat_pair");
  return flags;
}

/**
 * A ride or delivery paid with the wallet is completed: the partner is paid, the client gets the 5 % bonus
 * on the part paid with real money (not on the part paid with earlier bonuses), and the client's sponsor gets 3 %.
 * Must run in the same transaction that marks the ride completed.
 */
export async function onRideCompleted(tx: Executor, rideId: string, actorId: string | null) {
  const rows = await tx.execute(sql`UPDATE rides r SET payment_state = 'paid'
    FROM couriers co
    WHERE r.id = ${rideId} AND co.id = r.courier_id AND r.payment_method = 'wallet' AND r.payment_state = 'held' AND r.status = 'completed'
    RETURNING r.id, r.service, r.client_id AS "clientId", co.user_id AS "courierUserId", r.paid_minor::float8 AS "paidMinor",
              r.bonus_used_minor::float8 AS "bonusUsedMinor", r.currency_code AS currency, r.distance_m AS "distanceM",
              r.started_at AS "startedAt", r.completed_at AS "completedAt"`);
  const ride = rows[0] as unknown as PaidRide | undefined;
  if (!ride) return null;

  const partnerWallet = await walletId(tx, ride.courierUserId, ride.currency);
  await move(tx, partnerWallet, Number(ride.paidMinor), "ride_earning", { rideId, counterpartyId: ride.clientId, actorId });

  const [ref] = (await tx.execute(sql`SELECT id, referrer_id AS "referrerId", flags FROM referrals
    WHERE program = 'user' AND referee_id = ${ride.clientId} AND status = 'active'`)) as unknown as { id: string; referrerId: string; flags: string[] }[];
  const flags = await rideFlags(tx, ride, ref?.referrerId ?? null);

  const realMoney = Number(ride.paidMinor) - Number(ride.bonusUsedMinor);
  await createReward(tx, {
    kind: ride.service === "flash" ? "delivery_bonus" : "ride_bonus",
    beneficiaryId: ride.clientId,
    sourceType: "ride",
    sourceId: rideId,
    sourceUserId: ride.clientId,
    baseMinor: realMoney,
    currency: ride.currency,
    holdHours: REWARD_HOLD_HOURS,
    flags: flags.filter((f) => f !== "referrer_is_partner"),
  });
  if (ref) {
    await createReward(tx, {
      kind: "user_referral",
      beneficiaryId: ref.referrerId,
      referralId: ref.id,
      sourceType: "ride",
      sourceId: rideId,
      sourceUserId: ride.clientId,
      baseMinor: Number(ride.paidMinor),
      currency: ride.currency,
      holdHours: REWARD_HOLD_HOURS,
      flags: [...flags, ...(ref.flags ?? []).map((f) => `referral_${f}`)],
    });
  }
  return ride;
}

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

/** 30 US dollars, in minor units of the given currency, from the daily exchange rates (base EUR). */
export async function commissionThresholdMinor(db: Executor, currency: string) {
  const rows = (await db.execute(sql`SELECT
      (SELECT rate::float8 FROM exchange_rates WHERE base = 'EUR' AND quote = 'USD') AS usd,
      (SELECT rate::float8 FROM exchange_rates WHERE base = 'EUR' AND quote = ${currency}) AS cur,
      (SELECT minor_units FROM currencies WHERE code = ${currency}) AS units`)) as unknown as { usd: number | null; cur: number | null; units: number | null }[];
  const { usd, cur, units } = rows[0] ?? { usd: null, cur: null, units: null };
  const digits = Number(units ?? 2);
  // Last known rate if the daily refresh has not run yet.
  const usdPerEur = Number(usd ?? 1.08);
  const major = currency === "USD" ? 30 : cur ? (30 / usdPerEur) * Number(cur) : 30;
  // Round up to a clear amount: 100 for currencies without cents (FCFA...), one unit otherwise.
  const step = digits === 0 ? 100 : 1;
  return Math.ceil(major / step) * step * 10 ** digits;
}

/** Withdrawal fee of a country, and the net amount the person receives. */
export async function withdrawalFee(db: Executor, countryCode: string, amountMinor: number) {
  const [c] = (await db.execute(sql`SELECT withdrawal_fee_bp AS bp, withdrawal_fee_fixed_minor::float8 AS fixed FROM countries WHERE code = ${countryCode}`)) as unknown as {
    bp: number; fixed: number;
  }[];
  const fee = Math.floor((amountMinor * Number(c?.bp ?? 0)) / 10000) + Number(c?.fixed ?? 0);
  return { feeMinor: fee, netMinor: amountMinor - fee, feeBp: Number(c?.bp ?? 0), feeFixedMinor: Number(c?.fixed ?? 0) };
}
