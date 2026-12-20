import { sql } from "drizzle-orm";
import type { Executor } from "./wallet";
import { getSetting } from "./money";

/**
 * Two administrators for large amounts (Romaric, 2026-12-20, « déléguer des tâches »): above these amounts one administrator
 * confirms and another one sends (withdrawals), or the one who pays a refund is not the one who decided it.
 * Amounts in whole units of their currency; other currencies are compared at the stored exchange rates.
 */
export interface SecondApproval { withdrawal: { amount: number; currency: string }; refund: { amount: number; currency: string } }
export const SECOND_APPROVAL_DEFAULT: SecondApproval = { withdrawal: { amount: 200000, currency: "XAF" }, refund: { amount: 50000, currency: "XAF" } };

/** Returns a checker for many rows at once: true when the amount needs a second administrator (or cannot be compared). */
export async function secondApprovalChecker(db: Executor, kind: keyof SecondApproval) {
  const s = await getSetting<SecondApproval>(db, "second_approval", SECOND_APPROVAL_DEFAULT);
  const limit = s[kind] ?? SECOND_APPROVAL_DEFAULT[kind];
  const rows = (await db.execute(sql`SELECT c.code, c.minor_units AS units,
      CASE WHEN c.code = 'EUR' THEN 1 ELSE (SELECT r.rate::float8 FROM exchange_rates r WHERE r.base = 'EUR' AND r.quote = c.code) END AS rate
    FROM currencies c`)) as unknown as { code: string; units: number; rate: number | null }[];
  const cur = new Map(rows.map((r) => [r.code, { units: Number(r.units), rate: r.rate == null ? null : Number(r.rate) }]));
  const target = cur.get(limit.currency);
  return (amountMinor: number, currency: string) => {
    if (limit.amount <= 0) return false;
    const from = cur.get(currency);
    if (!from || !target) return true;
    if (currency === limit.currency) return amountMinor / 10 ** from.units >= limit.amount;
    if (!from.rate || !target.rate) return true;
    return (amountMinor / 10 ** from.units) * (target.rate / from.rate) >= limit.amount;
  };
}
