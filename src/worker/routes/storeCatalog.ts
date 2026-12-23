import { Hono, type Context } from "hono";
import { sql } from "drizzle-orm";
import { z } from "zod";
import type { AppEnv } from "../env";
import type { Database } from "../db/client";
import { ApiError, parseBody, parseQuery } from "../lib/http";
import { requirePermission, requireUser } from "../lib/session";
import { randomToken } from "../lib/crypto";
import { deleteObject, putObject } from "../lib/storage";
import { readImage } from "../lib/images";
import { notify } from "../lib/notify";
import { audit } from "../lib/audit";
import { type Executor } from "../lib/wallet";
import { lingerieBlock } from "../lib/intimate";
import { cleanSpecs, missingSpecs, RAM_OPTIONS, SPEC_FIELDS, STORAGE_OPTIONS, validImei, type ProductKind } from "../lib/storeCatalog";

/**
 * NOHIVO STORE, lot 2: catalogue, stocks and serial numbers.
 *
 * - A shop prepares products from the moment its file is accepted, and submits them once the shop is activated.
 * - Every publication goes through a compliance check by the administration (store.products). A product is visible to
 *   clients only while it is approved AND its shop is active. Changing the description, specs or warranty of a product
 *   in sale sends it back to the check; price and stock changes do not.
 * - Only new devices with a warranty of at least 12 months; the seller states the warranty type, provider, terms
 *   and exclusions, and confirms that the product is new and authentic.
 * - Each variant (colour, storage, memory, size, configuration) has its own price and stock. Every stock movement
 *   is written with the resulting quantities; a variant with nothing available cannot be sold.
 * - IMEI and serial numbers are declared per variant, unique on the whole platform, and never shown to clients.
 */
export const storeCatalogRoutes = new Hono<AppEnv>();
export const myStoreCatalogRoutes = new Hono<AppEnv>();
export const adminStoreCatalogRoutes = new Hono<AppEnv>();

type Ctx = Context<AppEnv>;
type Lang = "fr" | "en";

const PRODUCT_STATUSES = ["draft", "pending", "approved", "rejected", "hidden", "suspended", "archived"] as const;
type ProductStatus = (typeof PRODUCT_STATUSES)[number];
const EDITABLE_SHOP: string[] = ["accepted", "contract_pending", "contract_signed", "active"];
const MAX_PHOTOS = 10;
const MAX_PRODUCTS = 2000;

const langOf = (c: Ctx, q?: string): Lang => (q === "en" || q === "fr" ? q : c.var.user?.language === "en" ? "en" : "fr");

/* ------------------------------------------------------------------ */
/* Public catalogue                                                    */
/* ------------------------------------------------------------------ */

/** Columns of a product card: cheapest active variant, stock available, first photo, shop. */
export const cardSelect = sql`p.id, p.code, p.name, p.model, p.category_code AS "category", p.brand_code AS "brandCode", b.name AS brand,
  p.currency_code AS currency, p.warranty_months AS "warrantyMonths", p.published_at AS "publishedAt",
  s.trade_name AS "shopName", s.slug AS "shopSlug", s.city AS "shopCity",
  store_promo_price((SELECT min(v.price_minor) FROM store_product_variants v WHERE v.product_id = p.id AND v.active), store_promo_bp(p.id))::float8 AS "priceMinor",
  (SELECT min(v.price_minor)::float8 FROM store_product_variants v WHERE v.product_id = p.id AND v.active) AS "basePriceMinor",
  store_promo_bp(p.id) AS "promoBp",
  (SELECT round(avg(r.rating), 1)::float8 FROM store_reviews r WHERE r.product_id = p.id AND r.status = 'visible') AS rating,
  (SELECT count(*)::int FROM store_reviews r WHERE r.product_id = p.id AND r.status = 'visible') AS reviews,
  (SELECT coalesce(sum(v.stock_on_hand - v.stock_reserved), 0)::int FROM store_product_variants v WHERE v.product_id = p.id AND v.active) AS available,
  (SELECT ph.object_key FROM store_product_photos ph WHERE ph.product_id = p.id ORDER BY ph.sort_order, ph.created_at LIMIT 1) AS "photoKey"`;
/** On sale anywhere (Boutique or Lingerie). */
export const visibleAny = sql`p.status = 'approved' AND s.status = 'active'`;
/** The Boutique outside its Lingerie department: lingerie only shows in its own department, by category (Romaric, 2026-12-23). */
export const visible = sql`p.status = 'approved' AND s.status = 'active' AND p.category_code <> 'lingerie'`;

/**
 * The client's zone (Romaric, 2026-12-20): everything, their country, or 10, 25 or 50 km around them. NOHIVO's own products
 * show in a zone when an active supplier who ticked them is there (their country is the one on their account until they give
 * their shop's location); another shop's products by the shop's country, and never in a radius (no location).
 */
export const zoneSchema = z.object({
  zone: z.enum(["all", "country", "near"]).optional(),
  zoneCountry: z.string().length(2).toUpperCase().optional(),
  lat: z.coerce.number().min(-90).max(90).optional(),
  lng: z.coerce.number().min(-180).max(180).optional(),
  km: z.coerce.number().int().refine((v) => [10, 25, 50].includes(v)).optional(),
});
export type Zone = z.infer<typeof zoneSchema>;

const supplierPoint = sql`ST_SetSRID(ST_MakePoint(sp.lng, sp.lat), 4326)::geography`;

/** Suppliers of a product, alias so, inside the zone. */
export function supplierInZone(z: Zone) {
  if (z.zone === "country" && z.zoneCountry) return sql`coalesce(sp.country_code, su.country_code) = ${z.zoneCountry}`;
  if (z.zone === "near" && z.lat !== undefined && z.lng !== undefined && z.km) {
    return sql`sp.lat IS NOT NULL AND sp.lng IS NOT NULL
      AND ST_DWithin(${supplierPoint}, ST_SetSRID(ST_MakePoint(${z.lng}::float8, ${z.lat}::float8), 4326)::geography, ${z.km * 1000})`;
  }
  return sql`true`;
}

/**
 * Delivery is free when the product can leave from the client's country (Romaric, 2026-12-20): for NOHIVO's own products,
 * an active supplier who ticked it is there; for another shop, the shop is there. Alias p (product) and s (shop).
 */
export function fromCountrySql(country: string) {
  return sql`(CASE WHEN s.is_house THEN EXISTS (SELECT 1 FROM store_supplier_offers so JOIN store_suppliers sp ON sp.user_id = so.supplier_id
      JOIN users su ON su.id = sp.user_id WHERE so.product_id = p.id AND sp.status = 'active' AND coalesce(sp.country_code, su.country_code) = ${country})
    ELSE s.country_code = ${country} END)`;
}

export function zoneFilter(z: Zone) {
  if (!z.zone || z.zone === "all") return sql`true`;
  if (z.zone === "country" && !z.zoneCountry) return sql`true`;
  if (z.zone === "near" && (z.lat === undefined || z.lng === undefined || !z.km)) return sql`true`;
  const houseOk = sql`EXISTS (SELECT 1 FROM store_supplier_offers so JOIN store_suppliers sp ON sp.user_id = so.supplier_id JOIN users su ON su.id = sp.user_id
    WHERE so.product_id = p.id AND sp.status = 'active' AND ${supplierInZone(z)})`;
  const shopOk = z.zone === "country" ? sql`s.country_code = ${z.zoneCountry}` : sql`false`;
  return sql`(CASE WHEN s.is_house THEN ${houseOk} ELSE ${shopOk} END)`;
}
export const cardFrom = sql`FROM store_products p JOIN store_shops s ON s.id = p.shop_id JOIN store_brands b ON b.code = p.brand_code`;

/** Romaric's rule: in the boutique, the cheapest products come first and the dearest last. */
const cheapestFirst = <T>(rows: T[]): T[] =>
  [...rows].sort((a, b) => {
    const pa = (a as { priceMinor?: number | null }).priceMinor ?? Infinity;
    const pb = (b as { priceMinor?: number | null }).priceMinor ?? Infinity;
    return pa - pb;
  });

storeCatalogRoutes.get("/meta", async (c) => {
  const db = c.var.db;
  const [categories, brands] = await Promise.all([
    db.execute(sql`SELECT code, parent_code AS "parent", kind, name_fr AS "nameFr", name_en AS "nameEn", photo, sort_order AS "sortOrder"
      FROM store_categories WHERE active AND app <> 'lingerie' ORDER BY sort_order, name_fr`),
    db.execute(sql`SELECT code, name FROM store_brands WHERE active ORDER BY sort_order, name`),
  ]);
  return c.json({ categories, brands, specFields: SPEC_FIELDS, storageOptions: STORAGE_OPTIONS, ramOptions: RAM_OPTIONS });
});

storeCatalogRoutes.get("/home", async (c) => {
  const db = c.var.db;
  const user = c.var.user;
  const inZone = zoneFilter(parseQuery(c, zoneSchema));
  const [newest, popular, shops, bestSellers, promotions] = await Promise.all([
    db.execute(sql`SELECT ${cardSelect} ${cardFrom} WHERE ${visible} AND ${inZone} ORDER BY p.published_at DESC NULLS LAST LIMIT 12`),
    db.execute(sql`SELECT ${cardSelect} ${cardFrom} WHERE ${visible} AND ${inZone} AND p.views > 0 ORDER BY p.views DESC LIMIT 12`),
    db.execute(sql`SELECT s.id, s.trade_name AS "name", s.slug, s.city, co.name_fr AS "countryName", s.logo_key AS "logoKey",
        (SELECT count(*)::int FROM store_products p WHERE p.shop_id = s.id AND p.status = 'approved') AS products
      FROM store_shops s LEFT JOIN countries co ON co.code = s.country_code
      WHERE s.status = 'active' AND EXISTS (SELECT 1 FROM store_products p WHERE p.shop_id = s.id AND p.status = 'approved')
      ORDER BY products DESC, s.activated_at LIMIT 10`),
    // Best sellers: units actually sold (orders not cancelled) over the last 90 days.
    db.execute(sql`SELECT ${cardSelect} ${cardFrom}
      JOIN (SELECT product_id, sum(quantity)::int AS sold FROM store_orders WHERE status NOT IN ('cancelled', 'returned') AND created_at > now() - interval '90 days'
        GROUP BY product_id) so ON so.product_id = p.id
      WHERE ${visible} AND ${inZone} ORDER BY so.sold DESC LIMIT 12`),
    // Promotions: only those approved by NOHIVO and running now.
    db.execute(sql`SELECT ${cardSelect} ${cardFrom} WHERE ${visible} AND ${inZone} AND store_promo_bp(p.id) > 0 ORDER BY store_promo_bp(p.id) DESC, p.published_at DESC LIMIT 12`),
  ]);
  let recent: unknown[] = [];
  let suggested: unknown[] = [];
  if (user) {
    [recent, suggested] = await Promise.all([
      db.execute(sql`SELECT ${cardSelect} ${cardFrom} JOIN store_recent_views rv ON rv.product_id = p.id AND rv.user_id = ${user.id}
        WHERE ${visible} AND ${inZone} ORDER BY rv.viewed_at DESC LIMIT 12`),
      // Same categories as the products the client looked at, which they have not opened yet.
      db.execute(sql`SELECT ${cardSelect} ${cardFrom} WHERE ${visible} AND ${inZone}
        AND p.category_code IN (SELECT p2.category_code FROM store_recent_views rv JOIN store_products p2 ON p2.id = rv.product_id WHERE rv.user_id = ${user.id})
        AND NOT EXISTS (SELECT 1 FROM store_recent_views rv WHERE rv.user_id = ${user.id} AND rv.product_id = p.id)
        ORDER BY p.views DESC, p.published_at DESC LIMIT 12`),
    ]);
  }
  // Each row keeps its own pick (newest, best sellers…) but shows it cheapest first.
  return c.json({
    newest: cheapestFirst(newest), popular: cheapestFirst(popular), bestSellers: cheapestFirst(bestSellers),
    promotions: cheapestFirst(promotions), shops, recent: cheapestFirst(recent), suggested: cheapestFirst(suggested),
  });
});

const searchSchema = z.object({
  q: z.string().trim().max(80).optional(),
  category: z.string().max(40).optional(),
  brand: z.string().max(40).optional(),
  storage: z.string().max(12).optional(),
  ram: z.string().max(12).optional(),
  color: z.string().max(40).optional(),
  size: z.coerce.number().min(0).max(100).optional(),
  min: z.coerce.number().min(0).optional(),
  max: z.coerce.number().min(0).optional(),
  shop: z.string().max(140).optional(),
  inStock: z.enum(["1"]).optional(),
  warranty: z.coerce.number().int().min(12).max(120).optional(),
  country: z.string().length(2).optional(),
  sort: z.enum(["new", "price_asc", "price_desc", "popular"]).optional(),
  page: z.coerce.number().int().min(1).max(100).optional(),
}).merge(zoneSchema);

storeCatalogRoutes.get("/products", async (c) => {
  const f = parseQuery(c, searchSchema);
  const like = f.q ? `%${f.q.toLowerCase()}%` : null;
  // A main category also covers its sub-categories.
  const variantFilter = f.storage || f.ram || f.color || f.min !== undefined || f.max !== undefined || f.inStock;
  const page = f.page ?? 1;
  // Default: cheapest first. The client can still pick newest, popular or dearest first.
  const order = f.sort === "price_desc" ? sql`"priceMinor" DESC NULLS LAST, p.published_at DESC NULLS LAST`
    : f.sort === "popular" ? sql`p.views DESC, "priceMinor" ASC NULLS LAST`
    : f.sort === "new" ? sql`p.published_at DESC NULLS LAST`
    : sql`"priceMinor" ASC NULLS LAST, p.published_at DESC NULLS LAST`;
  const rows = await c.var.db.execute(sql`SELECT ${cardSelect} ${cardFrom}
    WHERE ${visible}
      AND (${like}::text IS NULL OR lower(p.name || ' ' || p.model || ' ' || b.name) LIKE ${like} OR p.code ILIKE ${f.q ?? null})
      AND (${f.category ?? null}::text IS NULL OR p.category_code = ${f.category ?? null} OR p.subcategory_code = ${f.category ?? null})
      AND (${f.brand ?? null}::text IS NULL OR p.brand_code = ${f.brand ?? null})
      AND (${f.shop ?? null}::text IS NULL OR s.slug = ${f.shop ?? null})
      AND (${f.country ?? null}::text IS NULL OR s.country_code = ${f.country ?? null})
      AND ${zoneFilter(f)}
      AND (${f.warranty ?? null}::int IS NULL OR p.warranty_months >= ${f.warranty ?? null})
      AND (${f.size ?? null}::numeric IS NULL OR abs((p.specs->>'screen')::numeric - ${f.size ?? null}) < 0.5)
      AND (${variantFilter ? 1 : null}::int IS NULL OR EXISTS (SELECT 1 FROM store_product_variants v WHERE v.product_id = p.id AND v.active
        AND (${f.storage ?? null}::text IS NULL OR v.storage = ${f.storage ?? null})
        AND (${f.ram ?? null}::text IS NULL OR v.ram = ${f.ram ?? null})
        AND (${f.color ?? null}::text IS NULL OR lower(v.color) = lower(${f.color ?? null}))
        AND (${f.min ?? null}::numeric IS NULL OR v.price_minor >= ${f.min ?? null})
        AND (${f.max ?? null}::numeric IS NULL OR v.price_minor <= ${f.max ?? null})
        AND (${f.inStock ?? null}::text IS NULL OR v.stock_on_hand > v.stock_reserved)))
    ORDER BY ${order} LIMIT 25 OFFSET ${(page - 1) * 24}`);
  return c.json({ products: rows.slice(0, 24), more: rows.length > 24 });
});

/** Quick suggestions while typing: product names, brands and categories. */
storeCatalogRoutes.get("/suggest", async (c) => {
  const { q, lang } = parseQuery(c, z.object({ q: z.string().trim().min(1).max(60), lang: z.string().optional() }));
  const l = langOf(c, lang);
  const like = `%${q.toLowerCase()}%`;
  const db = c.var.db;
  const [products, brands, categories] = await Promise.all([
    db.execute(sql`SELECT p.id, p.name, b.name AS brand ${cardFrom} WHERE ${visible} AND lower(p.name || ' ' || p.model || ' ' || b.name) LIKE ${like}
      ORDER BY p.views DESC LIMIT 6`),
    db.execute(sql`SELECT code, name FROM store_brands WHERE active AND lower(name) LIKE ${like} ORDER BY sort_order LIMIT 4`),
    db.execute(sql`SELECT code, ${l === "en" ? sql`name_en` : sql`name_fr`} AS name FROM store_categories
      WHERE active AND app <> 'lingerie' AND lower(name_fr || ' ' || name_en) LIKE ${like} ORDER BY sort_order LIMIT 4`),
  ]);
  return c.json({ products, brands, categories });
});

storeCatalogRoutes.get("/products/:id", async (c) => {
  const id = c.req.param("id");
  if (!z.string().uuid().safeParse(id).success) throw new ApiError(404, "product_not_found");
  const db = c.var.db;
  const country = parseQuery(c, z.object({ country: z.string().length(2).toUpperCase().optional() })).country ?? c.var.user?.countryCode ?? null;
  const rows = await db.execute(sql`SELECT p.id, p.code, p.name, p.model, p.description, p.specs, p.box_contents AS "boxContents",
      p.category_code AS "category", p.subcategory_code AS "subcategory", p.brand_code AS "brandCode", b.name AS brand,
      p.currency_code AS currency, p.warranty_months AS "warrantyMonths", p.warranty_type AS "warrantyType",
      p.warranty_provider AS "warrantyProvider", p.warranty_terms AS "warrantyTerms", p.warranty_exclusions AS "warrantyExclusions",
      p.return_days AS "returnDays", p.return_policy AS "returnPolicy", p.delivery_days_min AS "deliveryDaysMin",
      p.delivery_days_max AS "deliveryDaysMax", p.published_at AS "publishedAt",
      s.id AS "shopId", s.trade_name AS "shopName", s.slug AS "shopSlug", s.city AS "shopCity", co.name_fr AS "shopCountry",
      s.logo_key AS "shopLogoKey",
      (SELECT coalesce(json_agg(json_build_object('id', ph.id, 'objectKey', ph.object_key, 'color', ph.color) ORDER BY ph.sort_order, ph.created_at), '[]'::json)
        FROM store_product_photos ph WHERE ph.product_id = p.id) AS photos,
      (SELECT coalesce(json_agg(json_build_object('id', v.id, 'color', v.color, 'storage', v.storage, 'ram', v.ram, 'size', v.size,
          'config', v.config, 'priceMinor', store_promo_price(v.price_minor, store_promo_bp(p.id)), 'basePriceMinor', v.price_minor,
          'available', v.stock_on_hand - v.stock_reserved) ORDER BY v.price_minor), '[]'::json)
        FROM store_product_variants v WHERE v.product_id = p.id AND v.active) AS variants,
      store_promo_bp(p.id) AS "promoBp",
      (SELECT pr.ends_at FROM store_promotions pr WHERE pr.status = 'approved' AND pr.starts_at <= now() AND pr.ends_at > now() AND pr.shop_id = p.shop_id
        AND (pr.product_id IS NULL OR pr.product_id = p.id) ORDER BY pr.percent_bp DESC LIMIT 1) AS "promoEndsAt",
      (SELECT round(avg(r.rating), 1)::float8 FROM store_reviews r WHERE r.product_id = p.id AND r.status = 'visible') AS rating,
      (SELECT count(*)::int FROM store_reviews r WHERE r.product_id = p.id AND r.status = 'visible') AS "reviewsCount",
      (SELECT round(avg(r.shop_rating), 1)::float8 FROM store_reviews r WHERE r.shop_id = s.id AND r.status = 'visible') AS "shopRating",
      ${country ? fromCountrySql(country) : sql`NULL::boolean`} AS "freeDelivery"
    ${cardFrom} LEFT JOIN countries co ON co.code = s.country_code
    WHERE p.id = ${id} AND ${visibleAny}`);
  const product = rows[0];
  if (!product) throw new ApiError(404, "product_not_found");
  const user = c.var.user;
  // A Lingerie article: adult ones after the 18+ door and where they are open; coffees and sweets with an authorization number.
  const blocked = await lingerieBlock(db, id, user?.id ?? null, country);
  if (blocked === "lingerie_authorization_missing") throw new ApiError(404, "product_not_found");
  if (blocked) throw new ApiError(403, blocked);
  c.executionCtx.waitUntil((async () => {
    await db.execute(sql`UPDATE store_products SET views = views + 1 WHERE id = ${id}`);
    if (user) {
      await db.execute(sql`INSERT INTO store_recent_views (user_id, product_id) VALUES (${user.id}, ${id})
        ON CONFLICT (user_id, product_id) DO UPDATE SET viewed_at = now()`);
    }
  })().catch(() => undefined));
  const inWishlist = user
    ? (await db.execute(sql`SELECT 1 FROM store_wishlist WHERE user_id = ${user.id} AND product_id = ${id}`)).length > 0
    : false;
  const reviews = await db.execute(sql`SELECT r.id, r.rating, r.comment, r.seller_reply AS "sellerReply", r.created_at AS "createdAt",
      coalesce(u.first_name, '') || ' ' || left(coalesce(u.last_name, ''), 1) || '.' AS author, o.variant_label AS "variantLabel"
    FROM store_reviews r JOIN users u ON u.id = r.client_id JOIN store_orders o ON o.id = r.order_id
    WHERE r.product_id = ${id} AND r.status = 'visible' ORDER BY r.created_at DESC LIMIT 30`);
  return c.json({ product, inWishlist, reviews });
});

storeCatalogRoutes.get("/shops/:slug", async (c) => {
  const db = c.var.db;
  const rows = await db.execute(sql`SELECT s.id, s.code, s.trade_name AS "name", s.slug, s.description, s.city, co.name_fr AS "countryName",
      s.shop_address AS "shopAddress", s.logo_key AS "logoKey", s.activated_at AS "activatedAt", s.seller_type AS "sellerType",
      (SELECT round(avg(r.shop_rating), 1)::float8 FROM store_reviews r WHERE r.shop_id = s.id AND r.status = 'visible') AS rating,
      (SELECT count(*)::int FROM store_reviews r WHERE r.shop_id = s.id AND r.status = 'visible') AS reviews
    FROM store_shops s LEFT JOIN countries co ON co.code = s.country_code WHERE s.slug = ${c.req.param("slug")} AND s.status = 'active'`);
  const shop = rows[0] as { id: string } | undefined;
  if (!shop) throw new ApiError(404, "store_shop_not_found");
  const products = await db.execute(sql`SELECT ${cardSelect} ${cardFrom} WHERE ${visible} AND p.shop_id = ${shop.id}
    ORDER BY "priceMinor" ASC NULLS LAST, p.published_at DESC LIMIT 100`);
  return c.json({ shop, products });
});

/* ------------------------------------------------------------------ */
/* Client: wishlist                                                    */
/* ------------------------------------------------------------------ */

myStoreCatalogRoutes.get("/wishlist", async (c) => {
  const user = requireUser(c);
  const rows = await c.var.db.execute(sql`SELECT ${cardSelect} ${cardFrom} JOIN store_wishlist w ON w.product_id = p.id AND w.user_id = ${user.id}
    WHERE ${visible} ORDER BY w.created_at DESC`);
  return c.json({ products: rows });
});

myStoreCatalogRoutes.post("/wishlist/:productId", async (c) => {
  const user = requireUser(c);
  const id = c.req.param("productId");
  const ok = await c.var.db.execute(sql`INSERT INTO store_wishlist (user_id, product_id)
    SELECT ${user.id}, p.id FROM store_products p JOIN store_shops s ON s.id = p.shop_id WHERE p.id = ${id} AND ${visible}
    ON CONFLICT DO NOTHING RETURNING product_id`);
  void ok;
  return c.json({ ok: true });
});

myStoreCatalogRoutes.delete("/wishlist/:productId", async (c) => {
  const user = requireUser(c);
  await c.var.db.execute(sql`DELETE FROM store_wishlist WHERE user_id = ${user.id} AND product_id = ${c.req.param("productId")}`);
  return c.json({ ok: true });
});

/* ------------------------------------------------------------------ */
/* Seller: products, variants, stock, serial numbers                   */
/* ------------------------------------------------------------------ */

interface OwnShop { id: string; status: string; currency: string; tradeName: string | null; code: string }

async function sellerShop(c: Ctx): Promise<OwnShop> {
  const user = requireUser(c);
  const rows = await c.var.db.execute(sql`SELECT s.id, s.status, s.code, s.trade_name AS "tradeName", coalesce(co.currency_code, 'XAF') AS currency
    FROM store_shops s LEFT JOIN countries co ON co.code = s.country_code WHERE s.owner_id = ${user.id} ORDER BY s.created_at LIMIT 1`);
  const shop = rows[0] as unknown as OwnShop | undefined;
  if (!shop) throw new ApiError(404, "store_shop_not_found");
  if (!EDITABLE_SHOP.includes(shop.status)) throw new ApiError(409, "store_shop_not_ready");
  return shop;
}

interface ProductRow {
  id: string; shopId: string; status: ProductStatus; kind: ProductKind; categoryCode: string; specs: Record<string, unknown>;
  name: string; newConfirmed: boolean;
}

async function ownProduct(c: Ctx, shop: OwnShop, id: string) {
  if (!z.string().uuid().safeParse(id).success) throw new ApiError(404, "product_not_found");
  const rows = await c.var.db.execute(sql`SELECT p.id, p.shop_id AS "shopId", p.status, cat.kind, p.category_code AS "categoryCode", p.specs, p.name,
    p.new_confirmed AS "newConfirmed"
    FROM store_products p JOIN store_categories cat ON cat.code = p.category_code WHERE p.id = ${id} AND p.shop_id = ${shop.id}`);
  const p = rows[0] as unknown as ProductRow | undefined;
  if (!p) throw new ApiError(404, "product_not_found");
  return p;
}

async function ownVariant(c: Ctx, shop: OwnShop, variantId: string) {
  if (!z.string().uuid().safeParse(variantId).success) throw new ApiError(404, "variant_not_found");
  const rows = await c.var.db.execute(sql`SELECT v.id, v.product_id AS "productId" FROM store_product_variants v
    JOIN store_products p ON p.id = v.product_id WHERE v.id = ${variantId} AND p.shop_id = ${shop.id}`);
  const v = rows[0] as { id: string; productId: string } | undefined;
  if (!v) throw new ApiError(404, "variant_not_found");
  return v;
}

async function productEvent(db: Executor, productId: string, from: string | null, to: string, actorId: string | null, note: string | null) {
  await db.execute(sql`INSERT INTO store_product_events (product_id, from_status, to_status, actor_id, note) VALUES (${productId}, ${from}, ${to}, ${actorId}, ${note})`);
}

/** Seller dashboard of the catalogue: products by status and stock alerts. */
myStoreCatalogRoutes.get("/products", async (c) => {
  const shop = await sellerShop(c);
  const db = c.var.db;
  const products = await db.execute(sql`SELECT p.id, p.code, p.name, p.model, p.status, p.category_code AS "category", b.name AS brand,
      p.review_note AS "reviewNote", p.currency_code AS currency, p.updated_at AS "updatedAt", p.views,
      (SELECT ph.object_key FROM store_product_photos ph WHERE ph.product_id = p.id ORDER BY ph.sort_order, ph.created_at LIMIT 1) AS "photoKey",
      (SELECT count(*)::int FROM store_product_variants v WHERE v.product_id = p.id AND v.active) AS variants,
      (SELECT min(v.price_minor)::float8 FROM store_product_variants v WHERE v.product_id = p.id AND v.active) AS "priceMinor",
      (SELECT coalesce(sum(v.stock_on_hand), 0)::int FROM store_product_variants v WHERE v.product_id = p.id AND v.active) AS "onHand",
      (SELECT coalesce(sum(v.stock_reserved), 0)::int FROM store_product_variants v WHERE v.product_id = p.id AND v.active) AS reserved,
      (SELECT count(*)::int FROM store_product_variants v WHERE v.product_id = p.id AND v.active AND v.stock_on_hand - v.stock_reserved <= v.low_stock_threshold) AS "lowVariants"
    FROM store_products p JOIN store_brands b ON b.code = p.brand_code
    WHERE p.shop_id = ${shop.id} AND p.status <> 'archived' ORDER BY p.updated_at DESC`);
  return c.json({ shop: { status: shop.status, currency: shop.currency }, products });
});

const productSchema = z.object({
  categoryCode: z.string().max(40),
  subcategoryCode: z.string().max(40).nullable().optional(),
  brandCode: z.string().max(40),
  name: z.string().trim().min(2).max(160),
  model: z.string().trim().min(1).max(120),
  description: z.string().trim().min(20).max(6000),
  specs: z.record(z.string(), z.unknown()).default({}),
  boxContents: z.string().trim().max(1000).optional().transform((v) => v || null),
  warrantyMonths: z.number().int().min(12).max(120),
  warrantyType: z.enum(["manufacturer", "commercial"]),
  warrantyProvider: z.string().trim().min(2).max(160),
  warrantyTerms: z.string().trim().min(10).max(4000),
  warrantyExclusions: z.string().trim().max(2000).optional().transform((v) => v || null),
  returnDays: z.number().int().min(0).max(60),
  returnPolicy: z.string().trim().min(10).max(4000),
  deliveryDaysMin: z.number().int().min(0).max(60),
  deliveryDaysMax: z.number().int().min(0).max(90),
  newConfirmed: z.boolean(),
});

async function checkProductInput(db: Database, input: z.infer<typeof productSchema>) {
  const [cat] = (await db.execute(sql`SELECT code, kind, parent_code AS "parent" FROM store_categories WHERE code = ${input.categoryCode} AND active`)) as unknown as
    { code: string; kind: ProductKind; parent: string | null }[];
  if (!cat || cat.parent) throw new ApiError(422, "store_category_invalid");
  // The Lingerie department is filled by NOHIVO LINGERIE suppliers only.
  if (cat.code === "lingerie") throw new ApiError(422, "store_category_invalid");
  if (input.subcategoryCode) {
    const sub = await db.execute(sql`SELECT 1 FROM store_categories WHERE code = ${input.subcategoryCode} AND parent_code = ${cat.code} AND active`);
    if (!sub.length) throw new ApiError(422, "store_category_invalid");
  }
  const brand = await db.execute(sql`SELECT 1 FROM store_brands WHERE code = ${input.brandCode} AND active`);
  if (!brand.length) throw new ApiError(422, "store_brand_invalid");
  if (input.deliveryDaysMax < input.deliveryDaysMin) throw new ApiError(422, "store_delivery_invalid");
  const clean = cleanSpecs(cat.kind, input.specs);
  if ("bad" in clean) throw new ApiError(422, "store_spec_invalid");
  return { kind: cat.kind, specs: clean.specs };
}

myStoreCatalogRoutes.post("/products", async (c) => {
  const shop = await sellerShop(c);
  const input = await parseBody(c, productSchema);
  const db = c.var.db;
  const { specs } = await checkProductInput(db, input);
  const [count] = (await db.execute(sql`SELECT count(*)::int AS n FROM store_products WHERE shop_id = ${shop.id}`)) as unknown as { n: number }[];
  if (count.n >= MAX_PRODUCTS) throw new ApiError(422, "too_many_products");
  const [row] = (await db.execute(sql`INSERT INTO store_products (shop_id, category_code, subcategory_code, brand_code, name, model, description, specs,
      box_contents, currency_code, warranty_months, warranty_type, warranty_provider, warranty_terms, warranty_exclusions, return_days, return_policy,
      delivery_days_min, delivery_days_max, new_confirmed)
    VALUES (${shop.id}, ${input.categoryCode}, ${input.subcategoryCode ?? null}, ${input.brandCode}, ${input.name}, ${input.model}, ${input.description},
      ${JSON.stringify(specs)}::jsonb, ${input.boxContents}, ${shop.currency}, ${input.warrantyMonths}, ${input.warrantyType}, ${input.warrantyProvider},
      ${input.warrantyTerms}, ${input.warrantyExclusions}, ${input.returnDays}, ${input.returnPolicy}, ${input.deliveryDaysMin}, ${input.deliveryDaysMax},
      ${input.newConfirmed}) RETURNING id`)) as unknown as { id: string }[];
  await productEvent(db, row.id, null, "draft", c.var.user!.id, null);
  return c.json({ id: row.id }, 201);
});

myStoreCatalogRoutes.get("/products/:id", async (c) => {
  const shop = await sellerShop(c);
  const p = await ownProduct(c, shop, c.req.param("id"));
  const db = c.var.db;
  const [rows, variants, photos, serials, movements, events] = await Promise.all([
    db.execute(sql`SELECT p.id, p.code, p.status, p.category_code AS "categoryCode", p.subcategory_code AS "subcategoryCode", p.brand_code AS "brandCode",
        p.name, p.model, p.description, p.specs, p.box_contents AS "boxContents", p.currency_code AS currency, p.warranty_months AS "warrantyMonths",
        p.warranty_type AS "warrantyType", p.warranty_provider AS "warrantyProvider", p.warranty_terms AS "warrantyTerms",
        p.warranty_exclusions AS "warrantyExclusions", p.return_days AS "returnDays", p.return_policy AS "returnPolicy",
        p.delivery_days_min AS "deliveryDaysMin", p.delivery_days_max AS "deliveryDaysMax", p.new_confirmed AS "newConfirmed",
        p.review_note AS "reviewNote", p.views, p.published_at AS "publishedAt"
      FROM store_products p WHERE p.id = ${p.id}`),
    variantsOf(db, p.id),
    db.execute(sql`SELECT id, object_key AS "objectKey", sort_order AS "sortOrder" FROM store_product_photos WHERE product_id = ${p.id} ORDER BY sort_order, created_at`),
    db.execute(sql`SELECT se.id, se.variant_id AS "variantId", se.kind, se.value, se.status FROM store_serials se
      JOIN store_product_variants v ON v.id = se.variant_id WHERE v.product_id = ${p.id} ORDER BY se.created_at`),
    db.execute(sql`SELECT m.id, m.variant_id AS "variantId", m.kind, m.quantity, m.on_hand_after AS "onHandAfter", m.reserved_after AS "reservedAfter",
        m.reason, m.created_at AS "createdAt"
      FROM store_stock_movements m JOIN store_product_variants v ON v.id = m.variant_id WHERE v.product_id = ${p.id} ORDER BY m.created_at DESC LIMIT 100`),
    db.execute(sql`SELECT id, from_status AS "fromStatus", to_status AS "toStatus", note, created_at AS "createdAt" FROM store_product_events
      WHERE product_id = ${p.id} ORDER BY created_at DESC`),
  ]);
  return c.json({ product: rows[0], variants, photos, serials, movements, events, missing: await missingForSubmit(db, p) });
});

function variantsOf(db: Executor, productId: string) {
  return db.execute(sql`SELECT id, sku, color, storage, ram, size, config, price_minor::float8 AS "priceMinor", stock_on_hand AS "onHand",
      stock_reserved AS reserved, low_stock_threshold AS "lowStockThreshold", active
    FROM store_product_variants WHERE product_id = ${productId} ORDER BY created_at`);
}

/** What a product still lacks before it can be sent to the compliance check. */
async function missingForSubmit(db: Database, p: ProductRow) {
  const missing: string[] = missingSpecs(p.kind, p.specs).map((k) => `spec:${k}`);
  const [counts] = (await db.execute(sql`SELECT
      (SELECT count(*)::int FROM store_product_photos WHERE product_id = ${p.id}) AS photos,
      (SELECT count(*)::int FROM store_product_variants WHERE product_id = ${p.id} AND active) AS variants`)) as unknown as { photos: number; variants: number }[];
  if (counts.photos < 1) missing.push("photos");
  if (counts.variants < 1) missing.push("variants");
  if (!p.newConfirmed) missing.push("newConfirmed");
  return missing;
}

myStoreCatalogRoutes.put("/products/:id", async (c) => {
  const shop = await sellerShop(c);
  const p = await ownProduct(c, shop, c.req.param("id"));
  if (p.status === "suspended" || p.status === "hidden") throw new ApiError(409, "store_product_locked");
  const input = await parseBody(c, productSchema);
  const db = c.var.db;
  const { specs } = await checkProductInput(db, input);
  // A product in sale (or waiting) that changes its sheet goes back to the compliance check.
  const back = p.status === "approved" || p.status === "rejected";
  await db.execute(sql`UPDATE store_products SET category_code = ${input.categoryCode}, subcategory_code = ${input.subcategoryCode ?? null},
      brand_code = ${input.brandCode}, name = ${input.name}, model = ${input.model}, description = ${input.description},
      specs = ${JSON.stringify(specs)}::jsonb, box_contents = ${input.boxContents}, warranty_months = ${input.warrantyMonths},
      warranty_type = ${input.warrantyType}, warranty_provider = ${input.warrantyProvider}, warranty_terms = ${input.warrantyTerms},
      warranty_exclusions = ${input.warrantyExclusions}, return_days = ${input.returnDays}, return_policy = ${input.returnPolicy},
      delivery_days_min = ${input.deliveryDaysMin}, delivery_days_max = ${input.deliveryDaysMax}, new_confirmed = ${input.newConfirmed},
      status = ${back ? (p.status === "approved" ? "pending" : "draft") : p.status},
      submitted_at = CASE WHEN ${p.status === "approved"} THEN now() ELSE submitted_at END, updated_at = now()
    WHERE id = ${p.id}`);
  if (p.status === "approved") {
    await productEvent(db, p.id, "approved", "pending", c.var.user!.id, "Fiche modifiée par le vendeur");
    await tellProductTeam(c, p.id, input.name);
  } else if (p.status === "rejected") {
    await productEvent(db, p.id, "rejected", "draft", c.var.user!.id, null);
  }
  return c.json({ ok: true, status: back ? (p.status === "approved" ? "pending" : "draft") : p.status });
});

/**
 * Romaric (2026-12-13): nothing a seller changes is shown before NOHIVO checks it. A product in sale whose photos or
 * variants (colour, storage, price...) change goes back to the check, out of sale until approved again.
 * Stock, IMEI and serial numbers stay with the seller: they change what is available, not what is shown.
 */
async function backToCheck(c: Ctx, productId: string, note: string) {
  const db = c.var.db;
  const rows = (await db.execute(sql`UPDATE store_products SET status = 'pending', submitted_at = now(), updated_at = now()
    WHERE id = ${productId} AND status = 'approved' RETURNING name`)) as unknown as { name: string }[];
  if (!rows[0]) return false;
  await productEvent(db, productId, "approved", "pending", c.var.user!.id, note);
  await tellProductTeam(c, productId, rows[0].name);
  return true;
}

async function tellProductTeam(c: Ctx, productId: string, name: string) {
  const admins = await c.var.db.execute<{ id: string }>(sql`SELECT DISTINCT u.id FROM users u JOIN admin_role_permissions p ON p.role_id = u.admin_role_id
    WHERE p.permission = 'store.products' AND u.status = 'active'`);
  for (const a of admins) {
    await notify(c.var.db, a.id, "store.admin.product_pending", { fr: "NOHIVO STORE : produit à contrôler", en: "NOHIVO STORE: product to check" },
      { fr: name, en: name }, `/admin/store/produits/${productId}`);
  }
}

myStoreCatalogRoutes.post("/products/:id/submit", async (c) => {
  const shop = await sellerShop(c);
  if (shop.status !== "active") throw new ApiError(409, "store_shop_not_active");
  const p = await ownProduct(c, shop, c.req.param("id"));
  if (p.status !== "draft" && p.status !== "rejected") throw new ApiError(409, "store_product_locked");
  const db = c.var.db;
  const missing = await missingForSubmit(db, p);
  if (missing.length) return c.json({ error: "store_product_incomplete", missing }, 422);
  await db.execute(sql`UPDATE store_products SET status = 'pending', submitted_at = now(), review_note = NULL, updated_at = now() WHERE id = ${p.id}`);
  await productEvent(db, p.id, p.status, "pending", c.var.user!.id, null);
  await tellProductTeam(c, p.id, p.name);
  return c.json({ ok: true });
});

myStoreCatalogRoutes.post("/products/:id/archive", async (c) => {
  const shop = await sellerShop(c);
  const p = await ownProduct(c, shop, c.req.param("id"));
  if (p.status === "suspended") throw new ApiError(409, "store_product_locked");
  await c.var.db.execute(sql`UPDATE store_products SET status = 'archived', updated_at = now() WHERE id = ${p.id}`);
  await productEvent(c.var.db, p.id, p.status, "archived", c.var.user!.id, null);
  return c.json({ ok: true });
});

/** A draft can be deleted; a product that was ever submitted is archived instead, to keep its history. */
myStoreCatalogRoutes.delete("/products/:id", async (c) => {
  const shop = await sellerShop(c);
  const p = await ownProduct(c, shop, c.req.param("id"));
  const db = c.var.db;
  const everSubmitted = await db.execute(sql`SELECT 1 FROM store_product_events WHERE product_id = ${p.id} AND to_status = 'pending' LIMIT 1`);
  if (p.status !== "draft" || everSubmitted.length) throw new ApiError(409, "store_product_locked");
  const keys = await db.execute<{ key: string }>(sql`SELECT object_key AS key FROM store_product_photos WHERE product_id = ${p.id}`);
  await db.execute(sql`DELETE FROM store_products WHERE id = ${p.id}`);
  for (const k of keys) await deleteObject(c.env, db, k.key).catch(() => undefined);
  return c.json({ ok: true });
});

myStoreCatalogRoutes.post("/products/:id/photos", async (c) => {
  const shop = await sellerShop(c);
  const p = await ownProduct(c, shop, c.req.param("id"));
  const db = c.var.db;
  const [count] = (await db.execute(sql`SELECT count(*)::int AS n, coalesce(max(sort_order), 0)::int AS last FROM store_product_photos WHERE product_id = ${p.id}`)) as unknown as
    { n: number; last: number }[];
  if (count.n >= MAX_PHOTOS) throw new ApiError(422, "too_many_photos");
  const { file, ext } = await readImage(c, 8 * 1024 * 1024);
  const key = `public/store/${shop.id}/${p.id}/${randomToken(12)}.${ext}`;
  await putObject(c.env, db, key, file);
  const [row] = (await db.execute(sql`INSERT INTO store_product_photos (product_id, object_key, sort_order) VALUES (${p.id}, ${key}, ${count.last + 1})
    RETURNING id`)) as unknown as { id: string }[];
  await backToCheck(c, p.id, "Photo ajoutée par le vendeur");
  return c.json({ id: row.id, objectKey: key }, 201);
});

myStoreCatalogRoutes.delete("/products/:id/photos/:photoId", async (c) => {
  const shop = await sellerShop(c);
  const p = await ownProduct(c, shop, c.req.param("id"));
  const rows = await c.var.db.execute<{ key: string }>(sql`DELETE FROM store_product_photos WHERE id = ${c.req.param("photoId")} AND product_id = ${p.id}
    RETURNING object_key AS key`);
  if (!rows[0]) throw new ApiError(404, "photo_not_found");
  await deleteObject(c.env, c.var.db, rows[0].key).catch(() => undefined);
  await backToCheck(c, p.id, "Photo retirée par le vendeur");
  return c.json({ ok: true });
});

/** Puts a photo first (it becomes the photo of the product card). */
myStoreCatalogRoutes.post("/products/:id/photos/:photoId/first", async (c) => {
  const shop = await sellerShop(c);
  const p = await ownProduct(c, shop, c.req.param("id"));
  await c.var.db.execute(sql`UPDATE store_product_photos SET sort_order = CASE WHEN id = ${c.req.param("photoId")} THEN 0 ELSE sort_order + 1 END
    WHERE product_id = ${p.id}`);
  await backToCheck(c, p.id, "Photo principale changée par le vendeur");
  return c.json({ ok: true });
});

const variantSchema = z.object({
  sku: z.string().trim().max(60).optional().transform((v) => v || null),
  color: z.string().trim().max(40).optional().transform((v) => v || null),
  storage: z.enum(STORAGE_OPTIONS as [string, ...string[]]).nullable().optional(),
  ram: z.enum(RAM_OPTIONS as [string, ...string[]]).nullable().optional(),
  size: z.string().trim().max(20).optional().transform((v) => v || null),
  config: z.string().trim().max(120).optional().transform((v) => v || null),
  priceMinor: z.number().int().positive().max(1e12),
  lowStockThreshold: z.number().int().min(0).max(1000).default(2),
  active: z.boolean().default(true),
});

myStoreCatalogRoutes.post("/products/:id/variants", async (c) => {
  const shop = await sellerShop(c);
  const p = await ownProduct(c, shop, c.req.param("id"));
  const v = await parseBody(c, variantSchema);
  const [count] = (await c.var.db.execute(sql`SELECT count(*)::int AS n FROM store_product_variants WHERE product_id = ${p.id}`)) as unknown as { n: number }[];
  if (count.n >= 60) throw new ApiError(422, "too_many_variants");
  const [row] = (await c.var.db.execute(sql`INSERT INTO store_product_variants (product_id, sku, color, storage, ram, size, config, price_minor, low_stock_threshold, active)
    VALUES (${p.id}, ${v.sku}, ${v.color}, ${v.storage ?? null}, ${v.ram ?? null}, ${v.size}, ${v.config}, ${v.priceMinor}, ${v.lowStockThreshold}, ${v.active})
    RETURNING id`)) as unknown as { id: string }[];
  await backToCheck(c, p.id, "Variante ajoutée par le vendeur");
  return c.json({ id: row.id }, 201);
});

myStoreCatalogRoutes.put("/variants/:variantId", async (c) => {
  const shop = await sellerShop(c);
  const variant = await ownVariant(c, shop, c.req.param("variantId"));
  const v = await parseBody(c, variantSchema);
  const db = c.var.db;
  const [old] = (await db.execute(sql`SELECT price_minor::float8 AS price, sku, color, storage, ram, size, config FROM store_product_variants WHERE id = ${variant.id}`)) as unknown as
    { price: number; sku: string | null; color: string | null; storage: string | null; ram: string | null; size: string | null; config: string | null }[];
  const shownChanged = Number(old.price) !== v.priceMinor || old.sku !== v.sku || old.color !== v.color || old.storage !== (v.storage ?? null)
    || old.ram !== (v.ram ?? null) || old.size !== v.size || old.config !== v.config;
  await db.execute(sql`UPDATE store_product_variants SET sku = ${v.sku}, color = ${v.color}, storage = ${v.storage ?? null}, ram = ${v.ram ?? null},
    size = ${v.size}, config = ${v.config}, price_minor = ${v.priceMinor}, low_stock_threshold = ${v.lowStockThreshold}, active = ${v.active}, updated_at = now()
    WHERE id = ${variant.id}`);
  // Prices are watched by the administration: every change is kept in the product history.
  if (Number(old.price) !== v.priceMinor) {
    const [st] = (await db.execute(sql`SELECT status FROM store_products WHERE id = ${variant.productId}`)) as unknown as { status: string }[];
    await productEvent(db, variant.productId, st.status, st.status, c.var.user!.id, `Prix ${Number(old.price)} → ${v.priceMinor}`);
  }
  if (shownChanged) await backToCheck(c, variant.productId, "Variante modifiée par le vendeur");
  return c.json({ ok: true });
});

const stockSchema = z.object({
  kind: z.enum(["in", "out", "adjust"]),
  /** in/out: quantity to add or remove; adjust: the counted quantity on hand. */
  quantity: z.number().int().min(0).max(100000),
  reason: z.string().trim().max(255).optional(),
});

myStoreCatalogRoutes.post("/variants/:variantId/stock", async (c) => {
  const shop = await sellerShop(c);
  const variant = await ownVariant(c, shop, c.req.param("variantId"));
  const s = await parseBody(c, stockSchema);
  if (s.kind !== "adjust" && s.quantity === 0) throw new ApiError(422, "store_quantity_invalid");
  const db = c.var.db;
  const change = s.kind === "in" ? sql`stock_on_hand + ${s.quantity}` : s.kind === "out" ? sql`stock_on_hand - ${s.quantity}` : sql`${s.quantity}::int`;
  // Never below what is reserved by orders in progress: the check is in the same statement as the change.
  const rows = await db.execute(sql`UPDATE store_product_variants SET stock_on_hand = ${change}, updated_at = now()
    WHERE id = ${variant.id} AND ${change} >= stock_reserved
    RETURNING stock_on_hand AS "onHand", stock_reserved AS reserved`);
  const after = rows[0] as { onHand: number; reserved: number } | undefined;
  if (!after) throw new ApiError(409, "store_stock_below_reserved");
  await db.execute(sql`INSERT INTO store_stock_movements (variant_id, kind, quantity, on_hand_after, reserved_after, reason, actor_id)
    VALUES (${variant.id}, ${s.kind}, ${s.kind === "out" ? -s.quantity : s.quantity}, ${after.onHand}, ${after.reserved}, ${s.reason ?? null}, ${c.var.user!.id})`);
  return c.json({ ok: true, ...after });
});

myStoreCatalogRoutes.post("/variants/:variantId/serials", async (c) => {
  const shop = await sellerShop(c);
  const variant = await ownVariant(c, shop, c.req.param("variantId"));
  const { kind, values } = await parseBody(c, z.object({
    kind: z.enum(["imei", "serial"]), values: z.array(z.string().trim().min(4).max(80)).min(1).max(200),
  }));
  const clean = [...new Set(values.map((v) => v.replace(/\s+/g, "").toUpperCase()))];
  if (kind === "imei") {
    const bad = clean.filter((v) => !validImei(v));
    if (bad.length) return c.json({ error: "store_imei_invalid", values: bad }, 422);
  }
  const db = c.var.db;
  const taken = await db.execute<{ value: string }>(sql`SELECT value FROM store_serials WHERE kind = ${kind} AND upper(value) IN (${sql.join(clean.map((v) => sql`${v}`), sql`, `)})`);
  if (taken.length) return c.json({ error: "store_serial_taken", values: taken.map((t) => t.value) }, 409);
  for (const v of clean) {
    await db.execute(sql`INSERT INTO store_serials (variant_id, kind, value) VALUES (${variant.id}, ${kind}, ${v})`);
  }
  return c.json({ ok: true, added: clean.length });
});

myStoreCatalogRoutes.delete("/serials/:serialId", async (c) => {
  const shop = await sellerShop(c);
  const rows = await c.var.db.execute(sql`DELETE FROM store_serials se USING store_product_variants v, store_products p
    WHERE se.id = ${c.req.param("serialId")} AND v.id = se.variant_id AND p.id = v.product_id AND p.shop_id = ${shop.id} AND se.status = 'available'
    RETURNING se.id`);
  if (!rows[0]) throw new ApiError(404, "serial_not_found");
  return c.json({ ok: true });
});

/* ------------------------------------------------------------------ */
/* Administration: compliance check of products, brands               */
/* ------------------------------------------------------------------ */

adminStoreCatalogRoutes.use(async (c, next) => {
  requirePermission(c, "store.read");
  await next();
});

adminStoreCatalogRoutes.get("/products", async (c) => {
  const { status, q } = parseQuery(c, z.object({ status: z.enum(PRODUCT_STATUSES).optional(), q: z.string().trim().max(80).optional() }));
  const like = q ? `%${q.toLowerCase()}%` : null;
  const db = c.var.db;
  const [rows, counts] = await Promise.all([
    db.execute(sql`SELECT p.id, p.code, p.name, p.model, p.status, p.category_code AS "category", b.name AS brand, p.currency_code AS currency,
        p.warranty_months AS "warrantyMonths", p.submitted_at AS "submittedAt", p.updated_at AS "updatedAt",
        s.trade_name AS "shopName", s.code AS "shopCode", s.id AS "shopId",
        (SELECT min(v.price_minor)::float8 FROM store_product_variants v WHERE v.product_id = p.id AND v.active) AS "priceMinor",
        (SELECT coalesce(sum(v.stock_on_hand - v.stock_reserved), 0)::int FROM store_product_variants v WHERE v.product_id = p.id AND v.active) AS available,
        (SELECT count(*)::int FROM store_product_photos ph WHERE ph.product_id = p.id) AS photos
      ${cardFrom}
      WHERE p.status = ${status ?? "pending"} AND (${like}::text IS NULL OR lower(p.name || ' ' || p.model || ' ' || p.code || ' ' || coalesce(s.trade_name, '')) LIKE ${like})
      ORDER BY p.submitted_at NULLS LAST, p.updated_at DESC LIMIT 200`),
    db.execute(sql`SELECT status, count(*)::int AS n FROM store_products GROUP BY status`),
  ]);
  return c.json({ products: rows, counts });
});

adminStoreCatalogRoutes.get("/products/:id", async (c) => {
  const id = c.req.param("id");
  if (!z.string().uuid().safeParse(id).success) throw new ApiError(404, "product_not_found");
  const db = c.var.db;
  const rows = await db.execute(sql`SELECT p.id, p.code, p.status, p.name, p.model, p.description, p.specs,
      p.box_contents AS "boxContents", p.category_code AS "category", p.subcategory_code AS "subcategory", b.name AS brand,
      p.currency_code AS currency, p.warranty_months AS "warrantyMonths", p.warranty_type AS "warrantyType", p.warranty_provider AS "warrantyProvider",
      p.warranty_terms AS "warrantyTerms", p.warranty_exclusions AS "warrantyExclusions", p.return_days AS "returnDays",
      p.return_policy AS "returnPolicy", p.delivery_days_min AS "deliveryDaysMin", p.delivery_days_max AS "deliveryDaysMax",
      p.new_confirmed AS "newConfirmed", p.review_note AS "reviewNote", p.submitted_at AS "submittedAt", p.views,
      s.id AS "shopId", s.code AS "shopCode", s.trade_name AS "shopName", s.status AS "shopStatus"
    ${cardFrom} WHERE p.id = ${id}`);
  const product = rows[0];
  if (!product) throw new ApiError(404, "product_not_found");
  const [variants, photos, serials, events, movements] = await Promise.all([
    variantsOf(db, id),
    db.execute(sql`SELECT id, object_key AS "objectKey" FROM store_product_photos WHERE product_id = ${id} ORDER BY sort_order, created_at`),
    db.execute(sql`SELECT se.id, se.variant_id AS "variantId", se.kind, se.value, se.status FROM store_serials se
      JOIN store_product_variants v ON v.id = se.variant_id WHERE v.product_id = ${id} ORDER BY se.created_at`),
    db.execute(sql`SELECT e.id, e.from_status AS "fromStatus", e.to_status AS "toStatus", e.note, e.created_at AS "createdAt",
        trim(coalesce(u.first_name, '') || ' ' || coalesce(u.last_name, '')) AS "actorName"
      FROM store_product_events e LEFT JOIN users u ON u.id = e.actor_id WHERE e.product_id = ${id} ORDER BY e.created_at DESC`),
    db.execute(sql`SELECT m.id, m.variant_id AS "variantId", m.kind, m.quantity, m.on_hand_after AS "onHandAfter", m.reserved_after AS "reservedAfter",
        m.reason, m.created_at AS "createdAt"
      FROM store_stock_movements m JOIN store_product_variants v ON v.id = m.variant_id WHERE v.product_id = ${id} ORDER BY m.created_at DESC LIMIT 100`),
  ]);
  // Same model sold by other shops: helps to watch prices.
  const p = product as { model: string; id: string; currency: string };
  const others = await db.execute(sql`SELECT p.id, p.name, s.trade_name AS "shopName",
      (SELECT min(v.price_minor)::float8 FROM store_product_variants v WHERE v.product_id = p.id AND v.active) AS "priceMinor", p.currency_code AS currency
    ${cardFrom} WHERE p.id <> ${p.id} AND p.status = 'approved' AND lower(p.model) = lower(${p.model}) LIMIT 10`);
  return c.json({ product, variants, photos, serials, events, movements, sameModel: others });
});

adminStoreCatalogRoutes.post("/products/:id/decision", async (c) => {
  const actor = requirePermission(c, "store.products");
  const id = c.req.param("id");
  const { action, note } = await parseBody(c, z.object({
    action: z.enum(["approve", "reject", "hide", "suspend", "restore"]), note: z.string().trim().max(2000).optional(),
  }));
  const db = c.var.db;
  const [p] = (await db.execute(sql`SELECT p.id, p.status, p.name, s.owner_id AS "ownerId" FROM store_products p JOIN store_shops s ON s.id = p.shop_id
    WHERE p.id = ${id}`)) as unknown as { id: string; status: ProductStatus; name: string; ownerId: string }[];
  if (!p) throw new ApiError(404, "product_not_found");
  const rules: Record<string, { from: ProductStatus[]; to: ProductStatus; needsNote: boolean }> = {
    approve: { from: ["pending"], to: "approved", needsNote: false },
    reject: { from: ["pending"], to: "rejected", needsNote: true },
    hide: { from: ["approved"], to: "hidden", needsNote: true },
    suspend: { from: ["approved", "pending", "hidden", "draft", "rejected"], to: "suspended", needsNote: true },
    restore: { from: ["hidden", "suspended"], to: "approved", needsNote: false },
  };
  const rule = rules[action];
  if (rule.needsNote && !note) throw new ApiError(422, "store_note_required");
  if (!rule.from.includes(p.status)) throw new ApiError(409, "store_status_conflict");
  await db.execute(sql`UPDATE store_products SET status = ${rule.to}, review_note = ${note ?? null}, reviewed_by = ${actor.id}, reviewed_at = now(),
    published_at = CASE WHEN ${rule.to === "approved"} AND published_at IS NULL THEN now() ELSE published_at END, updated_at = now()
    WHERE id = ${id}`);
  await productEvent(db, id, p.status, rule.to, actor.id, note ?? null);
  // A suspended product cannot be sold: its serial numbers are blocked until it is restored.
  if (rule.to === "suspended") {
    await db.execute(sql`UPDATE store_serials se SET status = 'blocked' FROM store_product_variants v WHERE v.id = se.variant_id AND v.product_id = ${id} AND se.status = 'available'`);
  }
  if (action === "restore") {
    await db.execute(sql`UPDATE store_serials se SET status = 'available' FROM store_product_variants v WHERE v.id = se.variant_id AND v.product_id = ${id} AND se.status = 'blocked'`);
  }
  const texts: Record<string, { fr: string; en: string }> = {
    approve: { fr: "Produit publié", en: "Product published" },
    reject: { fr: "Produit refusé", en: "Product rejected" },
    hide: { fr: "Produit masqué", en: "Product hidden" },
    suspend: { fr: "Produit suspendu", en: "Product suspended" },
    restore: { fr: "Produit remis en vente", en: "Product back on sale" },
  };
  const t = texts[action];
  await notify(db, p.ownerId, `store.product.${rule.to}`, { fr: `NOHIVO STORE : ${t.fr}`, en: `NOHIVO STORE: ${t.en}` },
    { fr: note ? `${p.name} : ${note}` : p.name, en: note ? `${p.name}: ${note}` : p.name }, `/store/vendeur/produits/${id}`);
  await audit(c, `store_product.${action}`, "store_product", id, { note });
  return c.json({ ok: true });
});

adminStoreCatalogRoutes.get("/brands", async (c) => {
  const rows = await c.var.db.execute(sql`SELECT b.code, b.name, b.sort_order AS "sortOrder", b.active,
    (SELECT count(*)::int FROM store_products p WHERE p.brand_code = b.code) AS products FROM store_brands b ORDER BY b.sort_order, b.name`);
  return c.json({ brands: rows });
});

adminStoreCatalogRoutes.post("/brands", async (c) => {
  requirePermission(c, "store.products");
  const { name } = await parseBody(c, z.object({ name: z.string().trim().min(1).max(80) }));
  const code = name.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40);
  if (!code) throw new ApiError(422, "store_brand_invalid");
  const rows = await c.var.db.execute(sql`INSERT INTO store_brands (code, name) VALUES (${code}, ${name}) ON CONFLICT (code) DO NOTHING RETURNING code`);
  if (!rows[0]) throw new ApiError(409, "store_brand_exists");
  await audit(c, "store_brand.created", "store_brand", code, { name });
  return c.json({ code }, 201);
});

adminStoreCatalogRoutes.patch("/brands/:code", async (c) => {
  requirePermission(c, "store.products");
  const { active } = await parseBody(c, z.object({ active: z.boolean() }));
  await c.var.db.execute(sql`UPDATE store_brands SET active = ${active} WHERE code = ${c.req.param("code")}`);
  await audit(c, "store_brand.updated", "store_brand", c.req.param("code"), { active });
  return c.json({ ok: true });
});

