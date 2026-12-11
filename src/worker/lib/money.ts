import { sql } from "drizzle-orm";
import { ApiError } from "./http";
import type { Executor } from "./wallet";

/**
 * Amounts in other currencies, and platform settings that the administration changes without code.
 *
 * Exchange rates are stored against the euro (exchange_rates base EUR): refreshed every day,
 * unless an administrator fixed a rate by hand (manual), which the daily refresh then leaves alone.
 * Every amount stays an integer number of minor units; conversions always round up to a clear amount.
 */

interface CurrencyRate {
  rate: number | null;
  units: number;
}

async function eurRate(db: Executor, code: string): Promise<CurrencyRate> {
  const [row] = (await db.execute(sql`SELECT c.minor_units AS units,
      CASE WHEN c.code = 'EUR' THEN 1 ELSE (SELECT r.rate::float8 FROM exchange_rates r WHERE r.base = 'EUR' AND r.quote = c.code) END AS rate
    FROM currencies c WHERE c.code = ${code}`)) as unknown as { units: number; rate: number | null }[];
  if (!row) throw new ApiError(422, "currency_unavailable");
  return { rate: row.rate != null ? Number(row.rate) : null, units: Number(row.units) };
}

/** Rounds up to 100 for currencies without cents (FCFA...), to one whole unit otherwise. */
export function roundUpClear(minor: number, units: number) {
  const step = units === 0 ? 100 : 10 ** units;
  return Math.ceil(minor / step - 1e-9) * step;
}

/**
 * Converts an amount from one currency to another at the stored rates.
 * Returns null when a rate is missing (the caller then refuses to charge rather than guess).
 * `rate` is the number of target major units for one source major unit.
 */
export async function convertMinor(db: Executor, amountMinor: number, from: string, to: string) {
  if (from === to) return { amountMinor, rate: 1 };
  const [a, b] = await Promise.all([eurRate(db, from), eurRate(db, to)]);
  if (!a.rate || !b.rate) return null;
  const rate = b.rate / a.rate;
  const targetMinor = (amountMinor / 10 ** a.units) * rate * 10 ** b.units;
  return { amountMinor: roundUpClear(targetMinor, b.units), rate };
}

/* ------------------------------------------------------------------ */
/* Platform settings                                                   */
/* ------------------------------------------------------------------ */

export async function getSetting<T>(db: Executor, key: string, fallback: T): Promise<T> {
  const [row] = (await db.execute(sql`SELECT value FROM platform_settings WHERE key = ${key}`)) as unknown as { value: T }[];
  return row ? row.value : fallback;
}

export async function setSetting(db: Executor, key: string, value: unknown, actorId: string) {
  await db.execute(sql`INSERT INTO platform_settings (key, value, updated_by, updated_at)
    VALUES (${key}, ${JSON.stringify(value)}::jsonb, ${actorId}, now())
    ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_by = EXCLUDED.updated_by, updated_at = now()`);
}
