import { sql } from "drizzle-orm";
import type { Database } from "../db/client";

/**
 * Refreshes exchange rates from a free daily source (base EUR).
 * XAF and XOF keep their fixed legal parity with the euro. A rate fixed by hand in the administration is left alone.
 */
export async function refreshExchangeRates(db: Database): Promise<number> {
  const res = await fetch("https://open.er-api.com/v6/latest/EUR");
  if (!res.ok) throw new Error(`rates_http_${res.status}`);
  const data = (await res.json()) as { result: string; rates: Record<string, number> };
  if (data.result !== "success") throw new Error("rates_bad_payload");

  const fixed: Record<string, number> = { EUR: 1, XAF: 655.957, XOF: 655.957 };
  const currencies = (await db.execute<{ code: string }>(sql`SELECT code FROM currencies WHERE active`)).map((r) => r.code);
  let updated = 0;
  for (const code of currencies) {
    const rate = fixed[code] ?? data.rates[code];
    if (!rate) continue;
    await db.execute(sql`
      INSERT INTO exchange_rates (base, quote, rate, source, fetched_at) VALUES ('EUR', ${code}, ${rate}, ${fixed[code] ? "parity" : "open.er-api.com"}, now())
      ON CONFLICT (base, quote) DO UPDATE SET rate = EXCLUDED.rate, source = EXCLUDED.source, fetched_at = now()
      WHERE NOT exchange_rates.manual`);
    updated++;
  }
  return updated;
}
