import { sql } from "drizzle-orm";
import { ApiError } from "./http";
import { getSetting } from "./money";
import { move, platformWalletId, walletId, type Executor } from "./wallet";
import { partnerActiveSql } from "./referrals";

/**
 * Split of every ride or delivery paid with the NOHIVO wallet, once the client has confirmed the payment.
 *
 * Default rates (basis points, 100 bp = 1 %, set by the administration, always 10 000 in total):
 * client 350 (bonus, spendable on orders, never withdrawable), sponsor of the professional 350 (commission),
 * NOHIVO 1 300 (platform wallet), professional 8 000 (withdrawable at once).
 * Amounts are integers: each share is rounded down and the professional receives the remainder, so the four
 * shares always add up to the exact amount paid. Without an eligible sponsor the sponsor's share follows the
 * configured rule (to NOHIVO or to the professional); no beneficiary is ever invented.
 *
 * The amount was taken from the client's wallet when ordering (held by NOHIVO). The ride moves from "held" to
 * "paid" in the same transaction as the split, and ride_settlements accepts one row per ride: a payment can never
 * be split twice, and a failed attempt leaves nothing behind, so it can simply be run again.
 */

export interface PaymentSplit {
  clientBp: number;
  referrerBp: number;
  platformBp: number;
  proBp: number;
  /** Where the sponsor's share goes when the professional has no eligible sponsor. */
  noReferrer: "platform" | "pro";
}

export const DEFAULT_SPLIT: PaymentSplit = { clientBp: 350, referrerBp: 350, platformBp: 1300, proBp: 8000, noReferrer: "platform" };

export const getSplit = (db: Executor) => getSetting<PaymentSplit>(db, "payment_split", DEFAULT_SPLIT);

/** Shares of an amount, in whole minor units; the professional gets the remainder. */
export function splitAmount(totalMinor: number, s: PaymentSplit, hasReferrer: boolean) {
  const client = Math.floor((totalMinor * s.clientBp) / 10000);
  const referrerRaw = Math.floor((totalMinor * s.referrerBp) / 10000);
  let platform = Math.floor((totalMinor * s.platformBp) / 10000);
  let referrer = referrerRaw;
  let pro = totalMinor - client - referrerRaw - platform;
  let rule: "referrer" | "platform" | "pro" = "referrer";
  if (!hasReferrer) {
    referrer = 0;
    rule = s.noReferrer;
    if (s.noReferrer === "pro") pro += referrerRaw;
    else platform += referrerRaw;
  }
  return { client, referrer, platform, pro, rule };
}

/**
 * The professional's sponsor: their driver sponsor first, otherwise the intermediary who brought them to NOHIVO.
 * A user whose partnership has ended earns nothing until a new order brings it back: no sponsor then.
 */
export async function sponsorOf(tx: Executor, proUserId: string) {
  const [row] = (await tx.execute(sql`SELECT r.id, r.referrer_id AS "referrerId" FROM referrals r JOIN users u ON u.id = r.referrer_id
    WHERE r.referee_id = ${proUserId} AND r.status = 'active' AND u.status = 'active' AND ${partnerActiveSql}
    ORDER BY (r.program = 'driver') DESC, r.created_at LIMIT 1`)) as unknown as { id: string; referrerId: string }[];
  return row ?? null;
}

async function reward(tx: Executor, r: {
  kind: "ride_bonus" | "delivery_bonus" | "user_referral"; beneficiaryId: string; referralId: string | null; rideId: string;
  sourceUserId: string; baseMinor: number; rateBp: number; amountMinor: number; currency: string;
}) {
  const rows = await tx.execute(sql`INSERT INTO referral_rewards (kind, beneficiary_id, referral_id, source_type, source_id, source_user_id,
      base_minor, rate_bp, amount_minor, currency_code, status, available_at, credited_at)
    VALUES (${r.kind}, ${r.beneficiaryId}, ${r.referralId}, 'ride', ${r.rideId}, ${r.sourceUserId}, ${r.baseMinor}, ${r.rateBp},
      ${r.amountMinor}, ${r.currency}, 'available', now(), now())
    ON CONFLICT (kind, source_type, source_id) DO NOTHING RETURNING id`);
  const id = (rows[0] as { id: string } | undefined)?.id;
  if (!id) throw new ApiError(409, "already_settled");
  return id;
}

export interface Settlement {
  reference: string;
  rideId: string;
  service: string;
  clientId: string;
  proUserId: string;
  referrerId: string | null;
  currency: string;
  totalMinor: number;
  clientMinor: number;
  referrerMinor: number;
  platformMinor: number;
  proMinor: number;
}

/**
 * Confirms the payment of a completed wallet ride and credits the four wallets, in one transaction.
 * Returns null when the ride is not awaiting confirmation (already paid, refunded, cash, not completed).
 */
export async function settleRide(tx: Executor, rideId: string, confirmedBy: string): Promise<Settlement | null> {
  const rows = await tx.execute(sql`UPDATE rides r SET payment_state = 'paid', payment_confirmed_at = now(), updated_at = now()
    FROM couriers co
    WHERE r.id = ${rideId} AND co.id = r.courier_id AND r.payment_method = 'wallet' AND r.payment_state = 'held' AND r.status = 'completed'
    RETURNING r.id, r.service, r.client_id AS "clientId", co.user_id AS "proUserId", r.paid_minor::float8 AS "paidMinor", r.currency_code AS currency`);
  const ride = rows[0] as { id: string; service: string; clientId: string; proUserId: string; paidMinor: number; currency: string } | undefined;
  if (!ride) return null;
  const total = Number(ride.paidMinor);
  const split = await getSplit(tx);
  const sponsor = await sponsorOf(tx, ride.proUserId);
  const a = splitAmount(total, split, sponsor != null);

  const [st] = (await tx.execute(sql`INSERT INTO ride_settlements (ride_id, currency_code, total_minor, client_bp, referrer_bp, platform_bp, pro_bp,
      client_minor, referrer_minor, platform_minor, pro_minor, client_id, pro_id, referrer_id, referrer_rule, confirmed_by)
    VALUES (${ride.id}, ${ride.currency}, ${total}, ${split.clientBp}, ${split.referrerBp}, ${split.platformBp}, ${split.proBp},
      ${a.client}, ${a.referrer}, ${a.platform}, ${a.pro}, ${ride.clientId}, ${ride.proUserId}, ${sponsor?.referrerId ?? null}, ${a.rule}, ${confirmedBy})
    RETURNING reference`)) as unknown as { reference: string }[];
  const note = st.reference;

  if (a.pro > 0) {
    await move(tx, await walletId(tx, ride.proUserId, ride.currency), a.pro, "ride_earning", { rideId, counterpartyId: ride.clientId, actorId: confirmedBy, note });
  }
  if (a.platform > 0) {
    await move(tx, await platformWalletId(tx, ride.currency), a.platform, "platform_share", { rideId, counterpartyId: ride.clientId, actorId: confirmedBy, note });
  }
  if (a.client > 0) {
    const kind = ride.service === "flash" ? "delivery_bonus" : "ride_bonus";
    const rewardId = await reward(tx, { kind, beneficiaryId: ride.clientId, referralId: null, rideId, sourceUserId: ride.clientId,
      baseMinor: total, rateBp: split.clientBp, amountMinor: a.client, currency: ride.currency });
    await move(tx, await walletId(tx, ride.clientId, ride.currency), a.client, kind, { bucket: "bonus", rideId, rewardId, actorId: confirmedBy, note });
  }
  if (sponsor && a.referrer > 0) {
    const rewardId = await reward(tx, { kind: "user_referral", beneficiaryId: sponsor.referrerId, referralId: sponsor.id, rideId,
      sourceUserId: ride.proUserId, baseMinor: total, rateBp: split.referrerBp, amountMinor: a.referrer, currency: ride.currency });
    await move(tx, await walletId(tx, sponsor.referrerId, ride.currency), a.referrer, "user_referral", {
      bucket: "commission", rideId, rewardId, counterpartyId: ride.proUserId, actorId: confirmedBy, note,
    });
  }
  return {
    reference: st.reference, rideId, service: ride.service, clientId: ride.clientId, proUserId: ride.proUserId,
    referrerId: sponsor?.referrerId ?? null, currency: ride.currency, totalMinor: total,
    clientMinor: a.client, referrerMinor: sponsor ? a.referrer : 0, platformMinor: a.platform, proMinor: a.pro,
  };
}
