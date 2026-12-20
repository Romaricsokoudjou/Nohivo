import { sql } from "drizzle-orm";
import { getSetting } from "./money";

type Executor = { execute: (q: ReturnType<typeof sql>) => Promise<unknown[]> };

/** The language-lessons trade: its bookings are NOHIVO LINGO lessons. */
export const LESSON_TRADE = "cours-de-langue";

/**
 * NOHIVO LINGO (Romaric, 2026-12-20): split of each paid lesson, in basis points of the price: 11 % to NOHIVO and 4 % to
 * the sponsor who recommended the teacher; the teacher gets the rest, 85 %. Adjustable by the administration.
 */
export interface LingoSplit { platformBp: number; referrerBp: number }
export const DEFAULT_LINGO_SPLIT: LingoSplit = { platformBp: 1100, referrerBp: 400 };
export const getLingoSplit = (db: Executor) => getSetting<LingoSplit>(db as never, "lingo_split", DEFAULT_LINGO_SPLIT);

/** True when the booking is a language lesson (LINGO split instead of the WORKERS commission rules). */
export async function isLessonBooking(db: Executor, bookingId: string) {
  const rows = await db.execute(sql`SELECT 1 FROM bookings b JOIN trades t ON t.id = b.trade_id WHERE b.id = ${bookingId} AND t.slug = ${LESSON_TRADE}`);
  return rows.length > 0;
}
