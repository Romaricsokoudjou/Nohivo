import { Hono } from "hono";
import { sql } from "drizzle-orm";
import { z } from "zod";
import type { AppEnv } from "../env";
import type { Database } from "../db/client";
import { ApiError, parseBody, parseQuery } from "../lib/http";
import { adminZones, requirePermission } from "../lib/session";
import { audit } from "../lib/audit";
import { getSetting, setSetting } from "../lib/money";
import { cardFrom, cardSelect, visibleAny } from "./storeCatalog";

/**
 * Promotions of the NOHIVO Boutique (Romaric, 2026-12-23).
 * - « dans nos NOHIVO tu dois créer une bannière, spécialisée la présentation des promotions » : the products with a promotion
 *   running now, in the client's zone.
 * - « Lorsque l'administrateur écrit le nom d'un produit et clique sur promo, choisis un nombre de jours, automatiquement tu dois
 *   faire circuler le produit dans cette zone … il peut aussi arrêter la promotion » : ADMIN › Promotions.
 * - « chaque vendredi … un Black friday, ou tu dois réduire 15 % sur tous les articles qui n'ont pas été vraiment vendu durant
 *   la semaine » : automatic, every Friday in Douala, on NOHIVO's articles sold at most once in the last 7 days.
 * The discount is shared 90/10 (his choice): the supplier gets 90 % of the reduced price, NOHIVO keeps 10 % of it.
 */
export const promotionRoutes = new Hono<AppEnv>();
export const adminPromotionRoutes = new Hono<AppEnv>();

interface Zone { countries?: string[]; cities?: string[] }

/** SQL: the promotion (alias pr) shows to a client of this country and city. No zone = everywhere. */
const zoneMatch = (country: string | null, city: string | null) => sql`(pr.zone IS NULL
  OR (coalesce(jsonb_array_length(pr.zone->'countries'), 0) = 0 AND coalesce(jsonb_array_length(pr.zone->'cities'), 0) = 0)
  OR (${country}::text IS NOT NULL AND pr.zone->'countries' ? ${country ?? ""})
  OR (${city}::text IS NOT NULL AND pr.zone->'cities' ? ${city ?? ""}))`;

const live = sql`pr.status = 'approved' AND pr.starts_at <= now() AND pr.ends_at > now()`;
/** Adult Lingerie categories never show in the Promotions banner. */
const notAdult = sql`NOT EXISTS (SELECT 1 FROM store_categories sc WHERE sc.code = p.subcategory_code AND sc.adult)`;

/** The Promotions banner: products with a promotion running now in the client's zone, biggest discount first. */
promotionRoutes.get("/banner", async (c) => {
  const q = parseQuery(c, z.object({ country: z.string().length(2).toUpperCase().optional() }));
  const user = c.var.user;
  const db = c.var.db;
  const country = q.country ?? user?.countryCode ?? null;
  const city = user?.cityId ?? null;
  let hideLingerie = false;
  if (user) {
    const [u] = (await db.execute(sql`SELECT intimate_hidden AS hidden FROM users WHERE id = ${user.id}`)) as unknown as { hidden: boolean }[];
    hideLingerie = !!u?.hidden;
  }
  const rows = await db.execute(sql`SELECT DISTINCT ON (p.id) ${cardSelect}, pr.ends_at AS "promoEndsAt", pr.kind AS "promoKind"
    ${cardFrom} JOIN store_promotions pr ON pr.shop_id = p.shop_id AND (pr.product_id IS NULL OR pr.product_id = p.id)
    WHERE ${visibleAny} AND ${live} AND ${zoneMatch(country, city)} AND ${notAdult}
      AND (${hideLingerie} = false OR p.category_code <> 'lingerie')
      AND (p.subcategory_code IS DISTINCT FROM 'lingerie-gourmandises' OR coalesce(trim(p.authorization_number), '') <> '')
    ORDER BY p.id, pr.percent_bp DESC LIMIT 200`);
  const list = [...rows].sort((a, b) => Number((b as { promoBp: number }).promoBp) - Number((a as { promoBp: number }).promoBp)).slice(0, 60);
  return c.json({ products: list });
});

/* ---------------- ADMIN › Promotions ---------------- */

adminPromotionRoutes.use(async (c, next) => {
  requirePermission(c, "store.read");
  await next();
});

/** Search NOHIVO's products by name, with their promotion running now. */
adminPromotionRoutes.get("/products", async (c) => {
  const { q } = parseQuery(c, z.object({ q: z.string().trim().min(1).max(80) }));
  const like = `%${q.toLowerCase()}%`;
  const rows = await c.var.db.execute(sql`SELECT p.id, p.name, p.code, b.name AS brand, p.currency_code AS currency,
      (SELECT min(v.price_minor)::float8 FROM store_product_variants v WHERE v.product_id = p.id AND v.active) AS "priceMinor",
      store_promo_bp(p.id) AS "promoBp",
      (SELECT ph.object_key FROM store_product_photos ph WHERE ph.product_id = p.id ORDER BY ph.sort_order, ph.created_at LIMIT 1) AS "photoKey"
    FROM store_products p JOIN store_shops s ON s.id = p.shop_id JOIN store_brands b ON b.code = p.brand_code
    WHERE s.is_house AND p.status = 'approved' AND (lower(p.name || ' ' || b.name) LIKE ${like} OR p.code ILIKE ${q})
    ORDER BY p.name LIMIT 30`);
  return c.json({ products: rows });
});

/** Promotions running or to come, the administrator's own zone first. */
adminPromotionRoutes.get("/", async (c) => {
  const rows = await c.var.db.execute(sql`SELECT pr.id, pr.title, pr.kind, pr.percent_bp AS "percentBp", pr.starts_at AS "startsAt", pr.ends_at AS "endsAt",
      pr.zone, p.id AS "productId", p.name AS "productName",
      (SELECT ph.object_key FROM store_product_photos ph WHERE ph.product_id = p.id ORDER BY ph.sort_order, ph.created_at LIMIT 1) AS "photoKey"
    FROM store_promotions pr LEFT JOIN store_products p ON p.id = pr.product_id
    WHERE pr.status = 'approved' AND pr.ends_at > now() AND pr.kind IN ('admin', 'black_friday')
    ORDER BY pr.kind, pr.ends_at LIMIT 500`);
  const bf = await getSetting(c.var.db, "black_friday", { enabled: true, percentBp: 1500, maxSold: 1 });
  return c.json({ promotions: rows, blackFriday: bf });
});

/**
 * Starts a promotion on one product for a number of days, in a zone. An administrator of some countries or cities promotes
 * inside them only; the super administrator chooses (no zone = everywhere).
 */
adminPromotionRoutes.post("/", async (c) => {
  const actor = requirePermission(c, "store.products");
  const input = await parseBody(c, z.object({
    productId: z.string().uuid(),
    percent: z.number().int().min(1).max(70),
    days: z.number().int().min(1).max(90),
    countries: z.array(z.string().length(2).toUpperCase()).max(60).optional(),
  }));
  const db = c.var.db;
  const [p] = (await db.execute(sql`SELECT p.id, p.name, p.shop_id AS "shopId" FROM store_products p JOIN store_shops s ON s.id = p.shop_id
    WHERE p.id = ${input.productId} AND s.is_house AND p.status = 'approved'`)) as unknown as { id: string; name: string; shopId: string }[];
  if (!p) throw new ApiError(404, "product_not_found");
  const zones = adminZones(c);
  let zone: Zone | null = null;
  if (zones.length) {
    // A delegated administrator's promotion stays inside their zones.
    const whole = zones.filter((zz) => !zz.city).map((zz) => zz.country);
    const wanted = (input.countries ?? []).filter((x) => whole.includes(x));
    zone = { countries: wanted.length ? wanted : whole, cities: zones.filter((zz) => zz.city).map((zz) => zz.city!) };
  } else if (input.countries?.length) {
    zone = { countries: input.countries, cities: [] };
  }
  const [row] = (await db.execute(sql`INSERT INTO store_promotions (shop_id, product_id, title, percent_bp, starts_at, ends_at, status, kind, zone,
      created_by, reviewed_by, reviewed_at)
    VALUES (${p.shopId}, ${p.id}, ${`Promo ${input.percent} %`}, ${input.percent * 100}, now(), now() + make_interval(days => ${input.days}), 'approved', 'admin',
      ${zone ? JSON.stringify(zone) : null}::jsonb, ${actor.id}, ${actor.id}, now()) RETURNING id`)) as unknown as { id: string }[];
  await audit(c, "store.promotion_started", "store_promotion", row.id, { productId: p.id, percent: input.percent, days: input.days, zone });
  return c.json({ id: row.id }, 201);
});

/** Stops a promotion now (the administrator's own, one in their zone, or a Black Friday one). */
adminPromotionRoutes.post("/:id/stop", async (c) => {
  requirePermission(c, "store.products");
  const id = z.string().uuid().parse(c.req.param("id"));
  const rows = await c.var.db.execute(sql`UPDATE store_promotions SET status = 'stopped', ends_at = least(ends_at, now() + interval '1 second')
    WHERE id = ${id} AND status = 'approved' AND kind IN ('admin', 'black_friday') RETURNING id`);
  if (!rows[0]) throw new ApiError(404, "not_found");
  await audit(c, "store.promotion_stopped", "store_promotion", id);
  return c.json({ ok: true });
});

/** Black Friday on or off, its discount and how many sales in the week still count as « pas vraiment vendu ». */
adminPromotionRoutes.put("/black-friday", async (c) => {
  const actor = requirePermission(c, "store.products");
  const input = await parseBody(c, z.object({ enabled: z.boolean(), percent: z.number().int().min(1).max(70), maxSold: z.number().int().min(0).max(100) }));
  await setSetting(c.var.db, "black_friday", { enabled: input.enabled, percentBp: input.percent * 100, maxSold: input.maxSold }, actor.id);
  await audit(c, "store.black_friday_changed", "platform_setting", null, input);
  return c.json({ ok: true });
});

/* ---------------- Black Friday, every Friday ---------------- */

/** The day in Douala (UTC+1, no summer time): its date and whether it is a Friday. */
export function doualaDay(now = new Date()) {
  const d = new Date(now.getTime() + 60 * 60 * 1000);
  return { date: d.toISOString().slice(0, 10), friday: d.getUTCDay() === 5, endUtc: new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 1) - 60 * 60 * 1000) };
}

/**
 * Runs every 10 minutes; on a Friday in Douala, once: every NOHIVO article on sale sold at most `maxSold` times in the last 7 days
 * gets the Black Friday discount until midnight in Douala.
 */
export async function runBlackFriday(db: Database, now = new Date()) {
  const day = doualaDay(now);
  if (!day.friday) return 0;
  const bf = await getSetting(db, "black_friday", { enabled: true, percentBp: 1500, maxSold: 1 });
  if (!bf.enabled) return 0;
  const last = await getSetting<string | null>(db, "black_friday_last", null);
  if (last === day.date) return 0;
  const rows = await db.execute(sql`INSERT INTO store_promotions (shop_id, product_id, title, percent_bp, starts_at, ends_at, status, kind)
    SELECT p.shop_id, p.id, 'Black Friday', ${bf.percentBp}, now(), ${day.endUtc.toISOString()}::timestamptz, 'approved', 'black_friday'
    FROM store_products p JOIN store_shops s ON s.id = p.shop_id
    WHERE s.is_house AND s.status = 'active' AND p.status = 'approved'
      AND coalesce((SELECT sum(o.quantity) FROM store_orders o WHERE o.product_id = p.id AND o.status NOT IN ('cancelled', 'returned')
        AND o.created_at > now() - interval '7 days'), 0) <= ${bf.maxSold}
    RETURNING id`);
  await db.execute(sql`INSERT INTO platform_settings (key, value, updated_at) VALUES ('black_friday_last', ${JSON.stringify(day.date)}::jsonb, now())
    ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`);
  return rows.length;
}
