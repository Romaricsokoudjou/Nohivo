import { sql } from "drizzle-orm";
import type { Database } from "../db/client";
import { ApiError } from "./http";
import { notify } from "./notify";
import { getSplit, sponsorOf } from "./settlement";
import { getLingoSplit, isLessonBooking } from "./lingoSplit";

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
  | "place_reversal"
  | "ad_payment"
  | "ad_refund"
  | "claim_refund";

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
  /** No wallet notification for this line: the caller sends its own, with the amount (top-ups and withdrawals). */
  quiet?: boolean;
  /** Only this compartment: a debit larger than it fails instead of taking from the others. */
  strict?: boolean;
}

/** What each ledger line is, in the wallet notification. */
const KIND_LABEL: Record<TxKind, { fr: string; en: string }> = {
  topup: { fr: "Recharge", en: "Top-up" },
  booking_payment: { fr: "Paiement d'une prestation", en: "Job payment" },
  booking_refund: { fr: "Remboursement d'une prestation", en: "Job refund" },
  booking_earning: { fr: "Paiement reçu pour une prestation", en: "Payment received for a job" },
  commission: { fr: "Commission NOHIVO", en: "NOHIVO commission" },
  withdrawal: { fr: "Retrait", en: "Withdrawal" },
  withdrawal_reversal: { fr: "Retrait recrédité", en: "Withdrawal credited back" },
  adjustment: { fr: "Opération NOHIVO", en: "NOHIVO operation" },
  subscription: { fr: "Abonnement", en: "Subscription" },
  ride_payment: { fr: "Course GO", en: "GO ride" },
  delivery_payment: { fr: "Livraison", en: "Delivery" },
  expedition_payment: { fr: "Expédition", en: "Shipment" },
  ride_refund: { fr: "Remboursement de course", en: "Ride refund" },
  ride_earning: { fr: "Gain de course", en: "Ride earning" },
  ride_bonus: { fr: "Bonus de course", en: "Ride bonus" },
  delivery_bonus: { fr: "Bonus de livraison", en: "Delivery bonus" },
  driver_referral: { fr: "Commission de parrainage", en: "Referral commission" },
  user_referral: { fr: "Commission de parrainage", en: "Referral commission" },
  reward_reversal: { fr: "Récompense annulée", en: "Reward cancelled" },
  platform_share: { fr: "Part NOHIVO", en: "NOHIVO share" },
  performance_reward: { fr: "Prime NOHIVO", en: "NOHIVO bonus" },
  food_payment: { fr: "Commande de repas", en: "Food order" },
  food_refund: { fr: "Remboursement de repas", en: "Food refund" },
  food_earning: { fr: "Vente de repas", en: "Food sale" },
  store_payment: { fr: "Achat NOHIVO STORE", en: "NOHIVO STORE purchase" },
  store_refund: { fr: "Remboursement NOHIVO STORE", en: "NOHIVO STORE refund" },
  store_earning: { fr: "Vente NOHIVO STORE", en: "NOHIVO STORE sale" },
  store_commission: { fr: "Commission NOHIVO STORE", en: "NOHIVO STORE commission" },
  place_payment: { fr: "Réservation NOHIVO PLACE", en: "NOHIVO PLACE booking" },
  place_refund: { fr: "Remboursement NOHIVO PLACE", en: "NOHIVO PLACE refund" },
  place_earning: { fr: "Revenu NOHIVO PLACE", en: "NOHIVO PLACE earning" },
  place_commission: { fr: "Commission NOHIVO PLACE", en: "NOHIVO PLACE commission" },
  place_reversal: { fr: "Annulation NOHIVO PLACE", en: "NOHIVO PLACE reversal" },
  ad_payment: { fr: "Publicité NOHIVO ADS", en: "NOHIVO ADS advertising" },
  ad_refund: { fr: "Budget publicitaire rendu", en: "Advertising budget returned" },
  claim_refund: { fr: "Remboursement accordé par NOHIVO", en: "Refund granted by NOHIVO" },
};
const BUCKET_LABEL: Record<Bucket, { fr: string; en: string }> = {
  main: { fr: "Solde", en: "Balance" }, bonus: { fr: "Solde bonus", en: "Bonus balance" },
  commission: { fr: "Solde commissions", en: "Commission balance" }, place: { fr: "Solde PLACE", en: "PLACE balance" },
};

/** The one balance a person sees: top-ups, earnings, bonuses, commissions and PLACE earnings together. */
export const TOTAL_SQL = sql.raw("(balance_minor + bonus_minor + commission_minor + place_minor)");

/** Order in which a payment or a withdrawal larger than the main compartment takes from the others. */
const SPILL_ORDER: Bucket[] = ["main", "commission", "place", "bonus"];

/**
 * A person's wallet shows one balance (Romaric, 2026-12-20 : « j'en veux un seul qui gère tout », « tout le solde » se retire).
 * The compartments stay in the ledger; a debit of the main compartment that is larger than it takes the rest from the
 * others, one ledger line per compartment. Returns false when the whole balance is not enough.
 */
async function spill(db: Executor, wallet: string, amountMinor: number, kind: TxKind, refs: MoveRefs) {
  const [w] = (await db.execute(sql`SELECT balance_minor::float8 AS main, commission_minor::float8 AS commission, place_minor::float8 AS place,
      bonus_minor::float8 AS bonus FROM wallets WHERE id = ${wallet} AND owner = 'user' FOR UPDATE`)) as unknown as Record<Bucket, number>[];
  if (!w) return false;
  let left = -amountMinor;
  const parts: [Bucket, number][] = [];
  for (const b of SPILL_ORDER) {
    const take = Math.min(Math.max(0, Number(w[b])), left);
    if (take > 0) { parts.push([b, take]); left -= take; }
  }
  if (left > 0) return false;
  for (const [i, [b, take]] of parts.entries()) {
    await move(db, wallet, -take, kind, { ...refs, bucket: b, strict: true, quiet: refs.quiet || i < parts.length - 1 });
  }
  return true;
}

/**
 * Adds a signed amount to a wallet and records it in the ledger.
 * Throws insufficient_funds when a debit is larger than the balance.
 */
export async function move(db: Executor, wallet: string, amountMinor: number, kind: TxKind, refs: MoveRefs = {}): Promise<number> {
  if (!Number.isSafeInteger(amountMinor) || amountMinor === 0) throw new ApiError(422, "invalid_amount");
  const bucket = refs.bucket ?? "main";
  const col = sql.raw(BUCKET_COLUMN[bucket]);
  const rows = await db.execute(sql`UPDATE wallets SET ${col} = ${col} + ${amountMinor}, updated_at = now()
    WHERE id = ${wallet} AND ${col} + ${amountMinor} >= 0
    RETURNING ${col}::float8 AS balance, ${TOTAL_SQL}::float8 AS total, currency_code AS currency, user_id AS "userId"`);
  const row = rows[0] as { balance: number; total: number; currency: string; userId: string | null } | undefined;
  if (!row) {
    if (amountMinor < 0 && bucket === "main" && !refs.strict && (await spill(db, wallet, amountMinor, kind, refs))) {
      const [t] = (await db.execute(sql`SELECT balance_minor::float8 AS b FROM wallets WHERE id = ${wallet}`)) as unknown as { b: number }[];
      return Number(t?.b ?? 0);
    }
    throw new ApiError(409, "insufficient_funds");
  }
  const after = Number(row.balance);
  await db.execute(sql`INSERT INTO wallet_transactions (wallet_id, kind, bucket, amount_minor, balance_before_minor, balance_after_minor,
      booking_id, topup_id, withdrawal_id, ride_id, reward_id, counterparty_id, actor_id, note, created_at)
    VALUES (${wallet}, ${kind}, ${bucket}, ${amountMinor}, ${after - amountMinor}, ${after}, ${refs.bookingId ?? null}, ${refs.topupId ?? null},
            ${refs.withdrawalId ?? null}, ${refs.rideId ?? null}, ${refs.rewardId ?? null}, ${refs.counterpartyId ?? null},
            ${refs.actorId ?? null}, ${refs.note ?? null}, clock_timestamp())`);
  // Every money movement of a person (client, professional, driver, owner...) reaches their notifications, in the same
  // transaction as the ledger line, with the amount and the new balance (Romaric, 2026-12-15). NOHIVO's own wallet: none.
  if (row.userId && !refs.quiet) {
    const amount = await amountText(db, Math.abs(amountMinor), row.currency);
    const balance = await amountText(db, Number(row.total), row.currency);
    const sign = amountMinor > 0 ? "+" : "−";
    const label = KIND_LABEL[kind] ?? { fr: kind, en: kind };
    const b = BUCKET_LABEL.main;
    const note = refs.note ? `${refs.note.slice(0, 140)} · ` : "";
    await db.execute(sql`INSERT INTO notifications (user_id, type, title, body, link)
      SELECT u.id, ${"wallet." + kind},
        CASE WHEN u.language = 'en' THEN ${`${sign}${amount.en} · ${label.en}`} ELSE ${`${sign}${amount.fr} · ${label.fr}`} END,
        CASE WHEN u.language = 'en' THEN ${`${note}${b.en}: ${balance.en}`} ELSE ${`${note}${b.fr} : ${balance.fr}`} END,
        '/portefeuille'
      FROM users u WHERE u.id = ${row.userId}`);
  }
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
    await move(tx, t.walletId, Number(t.amountMinor), "topup", { topupId, actorId, quiet: true });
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
  return done;
}

/**
 * Gives a held booking payment back to the client inside the caller's transaction (central refund system).
 * Returns null when the payment is no longer held (released or already refunded): nothing moves then.
 */
export async function refundHeldBooking(tx: Executor, bookingId: string, actorId: string | null, note: string) {
  const b = await lockHeld(tx, bookingId, "refunded");
  if (!b) return null;
  const wallet = await walletId(tx, b.clientId, b.currency);
  await move(tx, wallet, Number(b.paidMinor), "booking_refund", { bookingId, actorId, note });
  return b;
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
  const bookingId = (bookingRows[0] as { bookingId: string }).bookingId;
  await move(tx, wallet, -Number(cm.amountMinor), "commission", { bookingId, actorId });
  await payWorkersSponsor(tx, { bookingId, proUserId, commissionMinor: Number(cm.amountMinor), currency: cm.currency, actorId });
}

/**
 * NOHIVO WORKERS (Romaric, 2026-12-16): whoever recommended a professional earns 3,5 % (the sponsor rate of the
 * payment split) of each job the professional is paid for, taken from the NOHIVO commission the professional has
 * just paid on that job: the professional's own earnings never change, and the share never exceeds that commission.
 * Same sponsor rules as for rides: one level only, and a user whose partnership has ended earns nothing.
 */
async function payWorkersSponsor(tx: Executor, j: { bookingId: string; proUserId: string; commissionMinor: number; currency: string; actorId: string | null }) {
  const sponsor = await sponsorOf(tx, j.proUserId);
  if (!sponsor || sponsor.referrerId === j.proUserId) return;
  const [b] = (await tx.execute(sql`SELECT coalesce(nullif(paid_minor, 0), price_minor)::float8 AS "baseMinor" FROM bookings WHERE id = ${j.bookingId}`)) as unknown as { baseMinor: number | null }[];
  const base = Number(b?.baseMinor ?? 0);
  // A language lesson (NOHIVO LINGO) gives the sponsor 4 %; any other job the WORKERS sponsor rate.
  const referrerBp = (await isLessonBooking(tx, j.bookingId)) ? (await getLingoSplit(tx)).referrerBp : (await getSplit(tx)).referrerBp;
  const amount = Math.min(Math.floor((base * referrerBp) / 10000), j.commissionMinor);
  if (!(amount > 0)) return;
  const rows = await tx.execute(sql`INSERT INTO referral_rewards (kind, beneficiary_id, referral_id, source_type, source_id, source_user_id,
      base_minor, rate_bp, amount_minor, currency_code, status, available_at, credited_at)
    VALUES ('user_referral', ${sponsor.referrerId}, ${sponsor.id}, 'booking', ${j.bookingId}, ${j.proUserId}, ${base}, ${referrerBp},
      ${amount}, ${j.currency}, 'available', now(), now())
    ON CONFLICT (kind, source_type, source_id) DO NOTHING RETURNING id`);
  const rewardId = (rows[0] as { id: string } | undefined)?.id;
  if (!rewardId) return; // already paid for this job
  await move(tx, await walletId(tx, sponsor.referrerId, j.currency), amount, "user_referral", {
    bucket: "commission", bookingId: j.bookingId, rewardId, counterpartyId: j.proUserId, actorId: j.actorId,
  });
}

/**
 * Gives back a withdrawal that is cancelled or refused: each compartment it was taken from gets its part back,
 * read from the ledger lines of the withdrawal.
 */
export async function giveBackWithdrawal(db: Executor, wallet: string, withdrawalId: string, amountMinor: number, fallback: Bucket, refs: MoveRefs) {
  const lines = (await db.execute(sql`SELECT bucket, (-sum(amount_minor))::float8 AS amount FROM wallet_transactions
    WHERE withdrawal_id = ${withdrawalId} AND kind = 'withdrawal' GROUP BY bucket`)) as unknown as { bucket: Bucket; amount: number }[];
  const parts = lines.filter((x) => Number(x.amount) > 0);
  if (!parts.length) return move(db, wallet, amountMinor, "withdrawal_reversal", { ...refs, withdrawalId, bucket: fallback });
  for (const [i, p] of parts.entries()) {
    await move(db, wallet, Number(p.amount), "withdrawal_reversal", { ...refs, withdrawalId, bucket: p.bucket, quiet: refs.quiet || i < parts.length - 1 });
  }
}
