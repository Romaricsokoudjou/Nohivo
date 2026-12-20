import { sql } from "drizzle-orm";
import type { Database } from "../db/client";
import { getLingoSplit, isLessonBooking } from "./lingoSplit";

/**
 * Records the commission owed on a confirmed booking.
 * The most specific active rule wins: trade, then category, then the whole country,
 * and a rule for the exact service location beats a rule for both locations.
 * Amount = flat fee + percentage of the price, bounded by the rule's min and max.
 */
export async function createCommission(db: Database, bookingId: string) {
  const rows = await db.execute(sql`
    SELECT b.id, b.pro_id AS "proId", b.price_minor::float8 AS "priceMinor", b.currency_code AS "currency",
           r.id AS "ruleId", r.flat_minor AS "flat", r.percent_bp AS "bp", r.min_minor AS "min", r.max_minor AS "max",
           r.currency_code AS "ruleCurrency"
    FROM bookings b
    JOIN trades t ON t.id = b.trade_id
    JOIN cities ci ON ci.id = b.city_id
    LEFT JOIN LATERAL (
      SELECT * FROM commission_rules cr
      WHERE cr.active AND cr.country_code = ci.country_code
        AND (cr.trade_id = b.trade_id OR cr.trade_id IS NULL)
        AND (cr.category_id = t.category_id OR cr.category_id IS NULL)
        AND (cr.location = b.location OR cr.location IS NULL)
      ORDER BY (cr.trade_id IS NOT NULL) DESC, (cr.category_id IS NOT NULL) DESC, (cr.location IS NOT NULL) DESC, cr.created_at DESC
      LIMIT 1
    ) r ON true
    WHERE b.id = ${bookingId}`);
  const row = rows[0] as
    | { proId: string; priceMinor: number | null; currency: string; ruleId: string | null; flat: number; bp: number;
        min: number | null; max: number | null; ruleCurrency: string }
    | undefined;
  // NOHIVO LINGO (Romaric, 2026-12-20): 85 % to the teacher, 11 % to NOHIVO and 4 % to the sponsor, so 15 % in all is
  // taken from each paid lesson (the sponsor's 4 % is paid out of it; without a sponsor it stays with NOHIVO).
  if (await isLessonBooking(db, bookingId) && row?.priceMinor) {
    const split = await getLingoSplit(db);
    const lessonAmount = Math.floor((Number(row.priceMinor) * (split.platformBp + split.referrerBp)) / 10000);
    if (lessonAmount <= 0) return null;
    await db.execute(sql`INSERT INTO commissions (booking_id, pro_id, rule_id, amount_minor, currency_code)
      VALUES (${bookingId}, ${row.proId}, NULL, ${lessonAmount}, ${row.currency})
      ON CONFLICT (booking_id) DO NOTHING`);
    return lessonAmount;
  }
  if (!row?.ruleId) return null;
  let amount = Number(row.flat);
  if (row.ruleCurrency === row.currency && row.priceMinor) amount += Math.floor((Number(row.priceMinor) * Number(row.bp)) / 10000);
  if (row.min !== null) amount = Math.max(amount, Number(row.min));
  if (row.max !== null) amount = Math.min(amount, Number(row.max));
  if (amount <= 0) return null;
  await db.execute(sql`INSERT INTO commissions (booking_id, pro_id, rule_id, amount_minor, currency_code)
    VALUES (${bookingId}, ${row.proId}, ${row.ruleId}, ${amount}, ${row.ruleCurrency})
    ON CONFLICT (booking_id) DO NOTHING`);
  return amount;
}
