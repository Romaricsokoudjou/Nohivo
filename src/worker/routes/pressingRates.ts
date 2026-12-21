import { Hono } from "hono";
import { sql } from "drizzle-orm";
import { z } from "zod";
import type { AppEnv } from "../env";
import { ApiError, parseBody } from "../lib/http";
import { requirePermission } from "../lib/session";
import { audit } from "../lib/audit";

/**
 * Pressing prices per kilo (Romaric, 2026-12-21: "Pour les pressing, fix les prix du kg et l'administrateur dois pouvoir
 * modifier"): one price per country, in its currency, for washing and folding, washing and ironing, and ironing only.
 * Amounts in the currency's minor units; null means not set yet.
 */
const SELECT = sql`
  SELECT r.country_code AS "countryCode", r.currency_code AS "currencyCode",
         r.wash_fold_minor::float8 AS "washFold", r.wash_iron_minor::float8 AS "washIron", r.iron_only_minor::float8 AS "ironOnly",
         r.updated_at AS "updatedAt"
  FROM pressing_kg_rates r`;

export const pressingRateRoutes = new Hono<AppEnv>();

pressingRateRoutes.get("/:country", async (c) => {
  const country = z.string().length(2).toUpperCase().parse(c.req.param("country"));
  const [rate] = (await c.var.db.execute(sql`${SELECT} WHERE r.country_code = ${country}`)) as unknown as Record<string, unknown>[];
  return c.json({ rate: rate ?? null });
});

export const adminPressingRateRoutes = new Hono<AppEnv>();

/** Every country holding pressings or a price, with its price per kilo (empty when not set). */
adminPressingRateRoutes.get("/", async (c) => {
  requirePermission(c, "rates.manage");
  const rows = await c.var.db.execute(sql`
    SELECT co.code AS "countryCode", co.name_fr AS "country", co.currency_code AS "currencyCode",
           r.wash_fold_minor::float8 AS "washFold", r.wash_iron_minor::float8 AS "washIron", r.iron_only_minor::float8 AS "ironOnly",
           r.updated_at AS "updatedAt",
           (SELECT count(*)::int FROM known_businesses kb WHERE kb.kind = 'pressing' AND kb.active AND kb.country_code = co.code) AS "pressings"
    FROM countries co LEFT JOIN pressing_kg_rates r ON r.country_code = co.code
    WHERE r.country_code IS NOT NULL
       OR EXISTS (SELECT 1 FROM known_businesses kb WHERE kb.kind = 'pressing' AND kb.active AND kb.country_code = co.code)
    ORDER BY co.name_fr`);
  return c.json({ rates: rows });
});

const amount = z.number().int().positive().max(1_000_000_000).nullable();

adminPressingRateRoutes.put("/:country", async (c) => {
  requirePermission(c, "rates.manage");
  const country = z.string().length(2).toUpperCase().parse(c.req.param("country"));
  const input = await parseBody(c, z.object({ washFold: amount, washIron: amount, ironOnly: amount }));
  const [co] = (await c.var.db.execute(sql`SELECT currency_code AS "currencyCode" FROM countries WHERE code = ${country}`)) as unknown as { currencyCode: string }[];
  if (!co) throw new ApiError(404, "country_not_found");
  await c.var.db.execute(sql`
    INSERT INTO pressing_kg_rates (country_code, currency_code, wash_fold_minor, wash_iron_minor, iron_only_minor, updated_by, updated_at)
    VALUES (${country}, ${co.currencyCode}, ${input.washFold}, ${input.washIron}, ${input.ironOnly}, ${c.var.user!.id}, now())
    ON CONFLICT (country_code) DO UPDATE SET
      currency_code = EXCLUDED.currency_code, wash_fold_minor = EXCLUDED.wash_fold_minor, wash_iron_minor = EXCLUDED.wash_iron_minor,
      iron_only_minor = EXCLUDED.iron_only_minor, updated_by = EXCLUDED.updated_by, updated_at = now()`);
  await audit(c, "pressing.kg_rates_updated", "country", null, { country, ...input });
  return c.json({ ok: true });
});
