import { sql } from "drizzle-orm";
import type { Database } from "../db/client";
import { ApiError } from "./http";
import { notify } from "./notify";

/**
 * Wallets: one balance per user and currency.
 *
 * Every movement is written to wallet_transactions together with the balance that results,
 * inside the same database transaction as the business change it belongs to
 * (top-up approved, booking paid, job confirmed, withdrawal requested...).
 * The balance can never go below zero: a debit larger than the balance is refused.
 */

/** Database or open transaction: both can run SQL. */
export type Executor = Pick<Database, "execute">;

export type TxKind =
  | "topup"
  | "booking_payment"
  | "booking_refund"
  | "booking_earning"
  | "commission"
  | "withdrawal"
  | "withdrawal_reversal"
  | "adjustment"
  | "subscription"
  | "ride_payment"
  | "delivery_payment"
  | "expedition_payment"
  | "ride_refund"
  | "ride_earning"
  | "ride_bonus"
  | "delivery_bonus"
  | "driver_referral"
  | "user_referral"
  | "reward_reversal"
  | "platform_share"
  | "performance_reward"
  | "food_payment"
  | "food_refund"
  | "food_earning"
  | "store_payment"
  | "store_refund"
  | "store_earning"
  | "store_commission"
  | "place_payment"
  | "place_refund"
  | "place_earning"
  | "place_commission"
  | "place_reversal";

/**
 * Compartments of a wallet. "main" holds top-ups and earnings, "bonus" the 5 % order bonuses
 * (spendable on orders, never withdrawable), "commission" the referral commissions (withdrawable) and "place" the
 * NOHIVO PLACE owners' earnings (withdrawable only: never spent, never sent to another account).
 */
export type Bucket = "main" | "bonus" | "commission" | "place";
const BUCKET_COLUMN: Record<Bucket, string> = { main: "balance_minor", bonus: "bonus_minor", commission: "commission_minor", place: "place_minor" };

export async function walletId(db: Executor, userId: string, currency: string) {
  const rows = await db.execute(sql`INSERT INTO wallets (user_id, currency_code) VALUES (${userId}, ${currency})
    ON CONFLICT (user_id, currency_code) DO UPDATE SET updated_at = wallets.updated_at
    RETURNING id`);
  return (rows[0] as { id: string }).id;
}

/** The NOHIVO wallet of a currency: it receives the platform's share of each wallet payment. */
export async function platformWalletId(db: Executor, currency: string) {
  const rows = await db.execute(sql`INSERT INTO wallets (user_id, owner, currency_code) VALUES (NULL, 'platform', ${currency})
    ON CONFLICT (currency_code) WHERE owner = 'platform' DO UPDATE SET updated_at = wallets.updated_at
    RETURNING id`);
  return (rows[0] as { id: string }).id;
}

interface MoveRefs {
  bookingId?: string | null;
  topupId?: string | null;
  withdrawalId?: string | null;
  actorId?: string | null;
  note?: string | null;
  rideId?: string | null;
  rewardId?: string | null;
  counterpartyId?: string | null;
  bucket?: Bucket;
}

/**
 * Adds a signed amount to a wallet and records it in the ledger.
 * Throws insufficient_funds when a debit is larger than the balance.
 */
export async function move(db: Executor, wallet: string, amountMinor: number, kind: TxKind, refs: MoveRefs = {}) {
  if (!Number.isSafeInteger(amountMinor) || amountMinor === 0) throw new ApiError(422, "invalid_amount");
  const bucket = refs.bucket ?? "main";
  const col = sql.raw(BUCKET_COLUMN[bucket]);
  const rows = await db.execute(sql`UPDATE wallets SET ${col} = ${col} + ${amountMinor}, updated_at = now()
    WHERE id = ${wallet} AND ${col} + ${amountMinor} >= 0
    RETURNING ${col}::float8 AS balance`);
  const row = rows[0] as { balance: number } | undefined;
  if (!row) throw new ApiError(409, "insufficient_funds");
  const after = Number(row.balance);
  await db.execute(sql`INSERT INTO wallet_transactions (wallet_id, kind, bucket, amount_minor, balance_before_minor, balance_after_minor,
      booking_id, topup_id, withdrawal_id, ride_id, reward_id, counterparty_id, actor_id, note, created_at)
    VALUES (${wallet}, ${kind}, ${bucket}, ${amountMinor}, ${after - amountMinor}, ${after}, ${refs.bookingId ?? null}, ${refs.topupId ?? null},
            ${refs.withdrawalId ?? null}, ${refs.rideId ?? null}, ${refs.rewardId ?? null}, ${refs.counterpartyId ?? null},
            ${refs.actorId ?? null}, ${refs.note ?? null}, clock_timestamp())`);
  return after;
}

/** An amount as people read it in a notification, in French and English: "25 000 FCFA", "12.50 EUR". */
export async function amountText(db: Executor, amountMinor: number, currency: string) {
  const rows = await db.execute(sql`SELECT minor_units AS m FROM currencies WHERE code = ${currency}`);
  const units = Number((rows[0] as { m: number } | undefined)?.m ?? 2);
  const value = Number(amountMinor) / 10 ** units;
  const unit = currency === "XAF" || currency === "XOF" ? "FCFA" : currency;
  const fmt = (locale: string) => value.toLocaleString(locale, { minimumFractionDigits: units, maximumFractionDigits: units }).replace(/[\u202f\u00a0]/g, " ");
  return { fr: `${fmt("fr-FR")} ${unit}`, en: `${fmt("en-US")} ${unit}` };
}

/**
 * Credits a pending top-up once its payment is established (finance team check or provider confirmation).
 * Safe to call twice: only the first call changes the status and credits the wallet.
 */
export async function creditTopup(db: Database, topupId: string, actorId: string | null, providerRef?: string | null) {
  const credited = await db.transaction(async (tx) => {
    const rows = await tx.execute(sql`UPDATE wallet_topups SET status = 'succeeded', reviewed_by = ${actorId}, reviewed_at = now(), updated_at = now()
        ${providerRef ? sql`, provider_ref = ${providerRef}` : sql``}
      WHERE id = ${topupId} AND status = 'pending'
      RETURNING wallet_id AS "walletId", user_id AS "userId", amount_minor::float8 AS "amountMinor", currency_code AS currency`);
    const t = rows[0] as { walletId: string; userId: string; amountMinor: number; currency: string } | undefined;
    if (!t) return null;
    await move(tx, t.walletId, Number(t.amountMinor), "topup", { topupId, actorId });
    return t;
  });
  if (credited) {
    const a = await amountText(db, credited.amountMinor, credited.currency);
    await notify(db, credited.userId, "wallet.topup", { fr: `Recharge de ${a.fr} créditée`, en: `Top-up of ${a.en} credited` },
      { fr: "Le montant est disponible dans votre portefeuille NOHIVO.", en: "The amount is available in your NOHIVO wallet." }, "/portefeuille");
  }
  return credited;
}

interface HeldBooking {
  id: string;
  clientId: string;
  proUserId: string;
  paidMinor: number;
  currency: string;
}

async function lockHeld(tx: Executor, bookingId: string, next: "released" | "refunded") {
  const rows = await tx.execute(sql`UPDATE bookings b SET payment_state = ${next}, updated_at = now()
    FROM pro_profiles pp
    WHERE b.id = ${bookingId} AND pp.id = b.pro_id AND b.payment_state = 'held'
    RETURNING b.id, b.client_id AS "clientId", pp.user_id AS "proUserId", b.paid_minor::float8 AS "paidMinor", b.currency_code AS currency`);
  return rows[0] as unknown as HeldBooking | undefined;
}

/** The client pays the agreed price from the wallet; NOHIVO keeps it until the job is confirmed. */
export async function payBooking(db: Database, bookingId: string, clientId: string) {
  return db.transaction(async (tx) => {
    const rows = await tx.execute(sql`UPDATE bookings SET payment_state = 'held', paid_minor = price_minor, updated_at = now()
      WHERE id = ${bookingId} AND client_id = ${clientId} AND payment_state = 'unpaid' AND price_minor > 0
        AND status IN ('accepted', 'on_the_way', 'arrived', 'in_progress', 'completed')
      RETURNING paid_minor::float8 AS "paidMinor", currency_code AS currency`);
    const b = rows[0] as { paidMinor: number; currency: string } | undefined;
    if (!b) throw new ApiError(409, "booking_not_payable");
    const wallet = await walletId(tx, clientId, b.currency);
    await move(tx, wallet, -Number(b.paidMinor), "booking_payment", { bookingId, actorId: clientId });
    return b;
  });
}

/**
 * Sends the held payment to the professional once the job is confirmed.
 * The NOHIVO commission of the booking is taken from it at the same time.
 */
export async function releaseBooking(db: Database, bookingId: string, actorId: string | null) {
  const done = await db.transaction(async (tx) => {
    const b = await lockHeld(tx, bookingId, "released");
    if (!b) return null;
    const wallet = await walletId(tx, b.proUserId, b.currency);
    await move(tx, wallet, Number(b.paidMinor), "booking_earning", { bookingId, actorId });
    const cms = await tx.execute(sql`SELECT id, amount_minor::float8 AS "amountMinor", currency_code AS currency
      FROM commissions WHERE booking_id = ${bookingId} AND status = 'due'`);
    const cm = cms[0] as { id: string; amountMinor: number; currency: string } | undefined;
    if (cm && cm.currency === b.currency && Number(cm.amountMinor) <= Number(b.paidMinor)) {
      await settleCommissionFromWallet(tx, wallet, b.proUserId, cm, actorId);
    }
    return b;
  });
  if (done) {
    await notify(db, done.proUserId, "wallet.earning", { fr: "Paiement reçu sur votre portefeuille", en: "Payment received in your wallet" },
      { fr: "Le montant de l'intervention est disponible au retrait.", en: "The job amount is available for withdrawal." }, "/portefeuille");
  }
  return done;
}

/** Gives the held payment back to the client (cancelled job or complaint decided in the client's favour). */
export async function refundBooking(db: Database, bookingId: string, actorId: string | null) {
  const done = await db.transaction(async (tx) => {
    const b = await lockHeld(tx, bookingId, "refunded");
    if (!b) return null;
    const wallet = await walletId(tx, b.clientId, b.currency);
    await move(tx, wallet, Number(b.paidMinor), "booking_refund", { bookingId, actorId });
    return b;
  });
  if (done) {
    await notify(db, done.clientId, "wallet.refund", { fr: "Remboursement sur votre portefeuille", en: "Refund to your wallet" },
      { fr: "Le montant payé pour l'intervention vous a été rendu.", en: "The amount paid for the job was returned to you." }, "/portefeuille");
  }
  return done;
}

/** Pays one due commission from the professional's wallet and records the payment. */
export async function settleCommissionFromWallet(
  tx: Executor,
  wallet: string,
  proUserId: string,
  cm: { id: string; amountMinor: number; currency: string },
  actorId: string | null,
) {
  const pay = await tx.execute(sql`INSERT INTO payments (payer_id, purpose, amount_minor, currency_code, provider, method, status, recorded_by)
    VALUES (${proUserId}, 'commission', ${cm.amountMinor}, ${cm.currency}, 'wallet', 'wallet', 'succeeded', ${actorId})
    RETURNING id`);
  const paymentId = (pay[0] as { id: string }).id;
  const updated = await tx.execute(sql`UPDATE commissions SET status = 'paid', paid_at = now(), payment_id = ${paymentId}
    WHERE id = ${cm.id} AND status = 'due' RETURNING id`);
  if (!updated.length) throw new ApiError(409, "commission_not_due");
  const bookingRows = await tx.execute(sql`SELECT booking_id AS "bookingId" FROM commissions WHERE id = ${cm.id}`);
  await move(tx, wallet, -Number(cm.amountMinor), "commission", {
    bookingId: (bookingRows[0] as { bookingId: string }).bookingId,
    actorId,
  });
}
