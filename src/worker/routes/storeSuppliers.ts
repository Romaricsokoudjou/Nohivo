import { Hono, type Context } from "hono";
import { sql } from "drizzle-orm";
import { z } from "zod";
import type { AppEnv } from "../env";
import { ApiError, parseBody } from "../lib/http";
import { requirePermission, requireUser } from "../lib/session";
import { notify } from "../lib/notify";
import { audit } from "../lib/audit";
import { randomToken } from "../lib/crypto";
import { deleteObject, putObject } from "../lib/storage";
import { readImage } from "../lib/images";
import { loadCore, setStatus, tell } from "./storeOrders";
import { AUDIENCES, LINGERIE_ROOT, speaksOfMinors } from "../lib/intimate";

type Ctx = Context<AppEnv>;

/**
 * NOHIVO STORE, suppliers (Romaric, 2026-12-13): NOHIVO publishes the products itself. A seller only creates their NOHIVO
 * account, becomes a supplier with their tax number (NIF) and ticks the products they can make available to NOHIVO within
 * 2 hours of a client's order. When a client orders, every supplier who ticked the product is told; the first one who
 * confirms takes the order. NOHIVO collects the product and delivers it. Once the client confirms the reception, the
 * supplier is paid automatically in their NOHIVO wallet: the price minus NOHIVO's 10 % (commission of the NOHIVO shop).
 */
export const mySupplierRoutes = new Hono<AppEnv>();
export const adminSupplierRoutes = new Hono<AppEnv>();

const nifSchema = z.string().trim().toUpperCase().min(6).max(40).regex(/^[A-Z0-9 ./-]+$/);

async function supplierOf(db: AppEnv["Variables"]["db"], userId: string) {
  const [row] = (await db.execute(sql`SELECT user_id AS "userId", nif, status, created_at AS "createdAt", lat, lng, city,
      located_at AS "locatedAt" FROM store_suppliers WHERE user_id = ${userId}`)) as unknown as
    { userId: string; nif: string; status: "active" | "suspended"; createdAt: string; lat: number | null; lng: number | null; city: string | null; locatedAt: string | null }[];
  return row ?? null;
}

/** Which application asks: NOHIVO STORE (everything but lingerie) or NOHIVO LINGERIE (the Lingerie department only). */
type SupplierApp = "store" | "lingerie";
const appOf = (c: Ctx): SupplierApp => (c.req.query("app") === "lingerie" ? "lingerie" : "store");
const inApp = (app: SupplierApp, col = sql`p.category_code`) => (app === "lingerie" ? sql`${col} = 'lingerie'` : sql`${col} <> 'lingerie'`);

/** NOHIVO's products, grouped on screen by category, with the ones this supplier ticked. */
const houseProducts = (supplierId: string | null, app: SupplierApp = "store") => sql`SELECT p.id, p.name, p.category_code AS "categoryCode", p.subcategory_code AS "subcategoryCode",
    b.name AS brand, c.name_fr AS "categoryFr", c.name_en AS "categoryEn", c.sort_order AS "categorySort",
    (SELECT min(v.price_minor) FROM store_product_variants v WHERE v.product_id = p.id AND v.active)::float8 AS "priceMinor", p.currency_code AS currency,
    (SELECT ph.object_key FROM store_product_photos ph WHERE ph.product_id = p.id ORDER BY ph.sort_order, ph.created_at LIMIT 1) AS "photoKey",
    ${supplierId ? sql`EXISTS (SELECT 1 FROM store_supplier_offers so WHERE so.product_id = p.id AND so.supplier_id = ${supplierId})` : sql`false`} AS offered
  FROM store_products p JOIN store_shops s ON s.id = p.shop_id JOIN store_brands b ON b.code = p.brand_code
  JOIN store_categories c ON c.code = ${app === "lingerie" ? sql`coalesce(p.subcategory_code, p.category_code)` : sql`p.category_code`}
  WHERE s.is_house AND p.status = 'approved' AND ${inApp(app)}
  ORDER BY c.sort_order, b.name, p.name`;

/** Supplier space: status, NOHIVO's products with the ticked ones, requests waiting and orders taken. */
mySupplierRoutes.get("/", async (c) => {
  const user = requireUser(c);
  const db = c.var.db;
  const supplier = await supplierOf(db, user.id);
  const app = appOf(c);
  const products = await db.execute(houseProducts(supplier?.userId ?? null, app));
  if (!supplier) return c.json({ supplier: null, products, requests: [], orders: [] });
  const ofApp = sql`EXISTS (SELECT 1 FROM store_products p WHERE p.id = o.product_id AND ${inApp(app)})`;
  const [requests, orders] = await Promise.all([
    db.execute(sql`SELECT o.id, o.number, o.product_name AS "productName", o.variant_label AS "variantLabel", o.quantity,
        o.seller_minor::float8 AS "supplierMinor", o.currency_code AS currency, o.delivery_city AS "deliveryCity", o.created_at AS "createdAt",
        o.supplier_deadline_at AS "deadlineAt"
      FROM store_orders o JOIN store_shops s ON s.id = o.shop_id
      WHERE s.is_house AND o.status = 'paid' AND o.supplier_id IS NULL AND o.client_id <> ${user.id} AND ${ofApp}
        AND EXISTS (SELECT 1 FROM store_supplier_offers so WHERE so.product_id = o.product_id AND so.supplier_id = ${user.id})
        -- Only the suppliers called for the client's zone (orders from before the zones: every supplier of the product).
        AND (EXISTS (SELECT 1 FROM store_order_calls oc WHERE oc.order_id = o.id AND oc.supplier_id = ${user.id})
          OR NOT EXISTS (SELECT 1 FROM store_order_calls oc WHERE oc.order_id = o.id))
      ORDER BY o.created_at`),
    db.execute(sql`SELECT o.id, o.number, o.status, o.product_name AS "productName", o.variant_label AS "variantLabel", o.quantity,
        o.seller_minor::float8 AS "supplierMinor", o.currency_code AS currency, o.supplier_accepted_at AS "acceptedAt", o.closed_at AS "paidAt"
      FROM store_orders o WHERE o.supplier_id = ${user.id} AND ${ofApp} ORDER BY o.created_at DESC LIMIT 200`),
  ]);
  return c.json({ supplier, products, requests, orders });
});

/** Becomes a supplier: the NOHIVO account and the tax number (NIF) are enough. */
mySupplierRoutes.post("/", async (c) => {
  const user = requireUser(c);
  const { nif } = await parseBody(c, z.object({ nif: nifSchema }));
  const db = c.var.db;
  await db.execute(sql`INSERT INTO store_suppliers (user_id, nif) VALUES (${user.id}, ${nif})
    ON CONFLICT (user_id) DO UPDATE SET nif = EXCLUDED.nif, updated_at = now()`);
  return c.json({ ok: true });
});

/** Where the supplier's shop is (Romaric, 2026-12-20): clients who choose 10, 25 or 50 km around them see the products of
 * the suppliers inside that circle, and only those suppliers are called. The country is the one on the account. */
mySupplierRoutes.put("/location", async (c) => {
  const user = requireUser(c);
  const input = await parseBody(c, z.object({
    lat: z.number().min(-90).max(90), lng: z.number().min(-180).max(180),
    city: z.string().trim().max(120).optional().transform((v) => v || null),
  }));
  const db = c.var.db;
  const rows = await db.execute(sql`UPDATE store_suppliers SET lat = ${input.lat}, lng = ${input.lng}, city = ${input.city},
    country_code = ${user.countryCode ?? null}, located_at = now(), updated_at = now() WHERE user_id = ${user.id} RETURNING user_id`);
  if (!rows.length) throw new ApiError(404, "store_supplier_not_found");
  return c.json({ ok: true });
});

/** The products the supplier can make available within 2 hours: the whole list replaces the previous one. */
mySupplierRoutes.put("/offers", async (c) => {
  const user = requireUser(c);
  const { productIds } = await parseBody(c, z.object({ productIds: z.array(z.string().uuid()).max(500) }));
  const db = c.var.db;
  const supplier = await supplierOf(db, user.id);
  if (!supplier) throw new ApiError(404, "store_supplier_not_found");
  // Each application replaces only its own products: saving in NOHIVO LINGERIE keeps the STORE ticks, and the other way round.
  const app = appOf(c);
  await db.transaction(async (tx) => {
    await tx.execute(sql`DELETE FROM store_supplier_offers so USING store_products p
      WHERE so.supplier_id = ${user.id} AND p.id = so.product_id AND ${inApp(app)}`);
    if (productIds.length) {
      await tx.execute(sql`INSERT INTO store_supplier_offers (supplier_id, product_id)
        SELECT ${user.id}, p.id FROM store_products p JOIN store_shops s ON s.id = p.shop_id
        WHERE s.is_house AND ${inApp(app)} AND p.id IN (${sql.join(productIds.map((id) => sql`${id}::uuid`), sql`, `)})
        ON CONFLICT DO NOTHING`);
    }
  });
  return c.json({ ok: true });
});

/** The supplier confirms they have the product: the first one to confirm takes the order, the others no longer see it. */
mySupplierRoutes.post("/requests/:id/accept", async (c) => {
  const user = requireUser(c);
  const db = c.var.db;
  const supplier = await supplierOf(db, user.id);
  if (!supplier || supplier.status !== "active") throw new ApiError(403, "store_supplier_not_active");
  const o = await db.transaction(async (tx) => {
    const o = await loadCore(tx, c.req.param("id"), true);
    if (!o.isHouse || o.clientId === user.id) throw new ApiError(404, "order_not_found");
    const offered = await tx.execute(sql`SELECT 1 FROM store_supplier_offers so JOIN store_orders o ON o.product_id = so.product_id
      WHERE o.id = ${o.id} AND so.supplier_id = ${user.id}
        AND (EXISTS (SELECT 1 FROM store_order_calls oc WHERE oc.order_id = o.id AND oc.supplier_id = ${user.id})
          OR NOT EXISTS (SELECT 1 FROM store_order_calls oc WHERE oc.order_id = o.id))`);
    if (!offered.length) throw new ApiError(404, "order_not_found");
    if (o.supplierId) throw new ApiError(409, "store_request_taken");
    const ok = await setStatus(tx, o, ["paid"], "confirmed", user.id, "Produit mis à disposition par le fournisseur",
      sql`, confirmed_at = now(), supplier_id = ${user.id}, supplier_accepted_at = now()`);
    if (!ok) throw new ApiError(409, "store_request_taken");
    return o;
  });
  await tell(c.env, db, o, "confirmed", { ctx: c.executionCtx });
  const admins = await db.execute<{ id: string }>(sql`SELECT DISTINCT u.id FROM users u JOIN admin_role_permissions p ON p.role_id = u.admin_role_id
    WHERE p.permission = 'store.logistics' AND u.status = 'active'`);
  for (const a of admins) {
    await notify(db, a.id, "store.admin.supplier_ready", { fr: "NOHIVO STORE : produit prêt chez le fournisseur", en: "NOHIVO STORE: product ready at the supplier" },
      { fr: `${o.number} · ${o.productName}`, en: `${o.number} · ${o.productName}` }, `/admin/store/commandes/${o.id}`);
  }
  return c.json({ ok: true });
});

/* ---------------- Administration ---------------- */

adminSupplierRoutes.use(async (c, next) => {
  requirePermission(c, "store.read");
  await next();
});

/** Every supplier with their NIF and the number of products ticked. */
adminSupplierRoutes.get("/", async (c) => {
  const rows = await c.var.db.execute(sql`SELECT sp.user_id AS "userId", sp.nif, sp.status, sp.created_at AS "createdAt",
      trim(coalesce(u.first_name, '') || ' ' || coalesce(u.last_name, '')) AS name, u.member_id AS "memberId", u.phone, u.email,
      (SELECT count(*) FROM store_supplier_offers so WHERE so.supplier_id = sp.user_id)::int AS products,
      (SELECT count(*) FROM store_orders o WHERE o.supplier_id = sp.user_id)::int AS orders
    FROM store_suppliers sp JOIN users u ON u.id = sp.user_id ORDER BY sp.created_at DESC`);
  return c.json({ suppliers: rows });
});

/** NOHIVO's products with the suppliers who ticked each one. */
adminSupplierRoutes.get("/products", async (c) => {
  const rows = await c.var.db.execute(sql`SELECT p.id, p.name, p.status, b.name AS brand, c.name_fr AS category,
      p.currency_code AS currency,
      p.description, p.brand_code AS "brandCode", coalesce(p.subcategory_code, p.category_code) AS "categoryCode", p.warranty_months AS "warrantyMonths",
      coalesce((SELECT json_agg(json_build_object('id', v.id, 'color', v.color, 'size', v.size, 'storage', v.storage, 'ram', v.ram, 'config', v.config,
        'priceMinor', v.price_minor) ORDER BY v.color NULLS FIRST, v.price_minor) FROM store_product_variants v WHERE v.product_id = p.id AND v.active), '[]'::json) AS variants,
      coalesce((SELECT json_agg(json_build_object('userId', sp.user_id, 'name', trim(coalesce(u.first_name, '') || ' ' || coalesce(u.last_name, '')),
        'memberId', u.member_id, 'phone', u.phone) ORDER BY u.first_name)
        FROM store_supplier_offers so JOIN store_suppliers sp ON sp.user_id = so.supplier_id JOIN users u ON u.id = sp.user_id
        WHERE so.product_id = p.id AND sp.status = 'active'), '[]'::json) AS suppliers,
      coalesce((SELECT json_agg(json_build_object('id', ph.id, 'objectKey', ph.object_key, 'color', ph.color) ORDER BY ph.sort_order, ph.created_at)
        FROM store_product_photos ph WHERE ph.product_id = p.id), '[]'::json) AS photos
    FROM store_products p JOIN store_shops s ON s.id = p.shop_id JOIN store_brands b ON b.code = p.brand_code JOIN store_categories c ON c.code = p.category_code
    WHERE s.is_house AND p.status <> 'archived' ORDER BY c.sort_order, b.name, p.name`);
  return c.json({ products: rows });
});

/** Changes the client price of one of NOHIVO's variants. */
adminSupplierRoutes.put("/variants/:id/price", async (c) => {
  requirePermission(c, "store.products");
  const { priceMinor } = await parseBody(c, z.object({ priceMinor: z.number().int().positive().max(1e12) }));
  const rows = await c.var.db.execute(sql`UPDATE store_product_variants v SET price_minor = ${priceMinor}, updated_at = now()
    FROM store_products p JOIN store_shops s ON s.id = p.shop_id
    WHERE v.id = ${c.req.param("id")} AND p.id = v.product_id AND s.is_house RETURNING v.id`);
  if (!rows[0]) throw new ApiError(404, "product_not_found");
  await audit(c, "store_house.price_changed", "store_product_variant", c.req.param("id"), { priceMinor });
  return c.json({ ok: true });
});

/** Suspends a supplier (they no longer receive requests) or reactivates them. */
adminSupplierRoutes.put("/:userId/status", async (c) => {
  requirePermission(c, "store.sellers");
  const { status } = await parseBody(c, z.object({ status: z.enum(["active", "suspended"]) }));
  const rows = await c.var.db.execute(sql`UPDATE store_suppliers SET status = ${status}, updated_at = now() WHERE user_id = ${c.req.param("userId")} RETURNING user_id`);
  if (!rows[0]) throw new ApiError(404, "store_supplier_not_found");
  await audit(c, `store_supplier.${status}`, "store_supplier", c.req.param("userId"));
  return c.json({ ok: true });
});

/** NOHIVO gives the order to a supplier who ticked the product (for example after a phone call). */
adminSupplierRoutes.post("/orders/:id/assign", async (c) => {
  const actor = requirePermission(c, "store.orders");
  const { userId } = await parseBody(c, z.object({ userId: z.string().uuid() }));
  const db = c.var.db;
  const o = await db.transaction(async (tx) => {
    const o = await loadCore(tx, c.req.param("id"), true);
    if (!o.isHouse || o.supplierId) throw new ApiError(409, "store_status_conflict");
    const offered = await tx.execute(sql`SELECT 1 FROM store_supplier_offers so JOIN store_suppliers sp ON sp.user_id = so.supplier_id
      JOIN store_orders ord ON ord.product_id = so.product_id WHERE ord.id = ${o.id} AND so.supplier_id = ${userId} AND sp.status = 'active'`);
    if (!offered.length) throw new ApiError(422, "store_supplier_not_offering");
    const ok = await setStatus(tx, o, ["paid"], "confirmed", actor.id, "Fournisseur choisi par NOHIVO",
      sql`, confirmed_at = now(), supplier_id = ${userId}, supplier_accepted_at = now()`);
    if (!ok) throw new ApiError(409, "store_status_conflict");
    return o;
  });
  await audit(c, "store_order.supplier_assigned", "store_order", o.id, { userId });
  await tell(c.env, db, o, "confirmed", { ctx: c.executionCtx });
  await notify(db, userId, "store.supplier.assigned", { fr: "NOHIVO STORE : commande à préparer", en: "NOHIVO STORE: order to prepare" },
    { fr: `${o.number} · ${o.productName}`, en: `${o.number} · ${o.productName}` }, "/store");
  return c.json({ ok: true });
});

/* ---------- NOHIVO's own catalogue: the administrator adds, removes and prices products (Romaric, 2026-12-13) ---------- */

async function houseProduct(c: Ctx, id: string) {
  if (!z.string().uuid().safeParse(id).success) throw new ApiError(404, "product_not_found");
  const rows = await c.var.db.execute(sql`SELECT p.id, p.name, p.status FROM store_products p JOIN store_shops s ON s.id = p.shop_id
    WHERE p.id = ${id} AND s.is_house AND p.status <> 'archived'`);
  const p = rows[0] as { id: string; name: string; status: string } | undefined;
  if (!p) throw new ApiError(404, "product_not_found");
  return p;
}

const variantInput = z.object({
  color: z.string().trim().max(40).optional().transform((v) => v || null),
  size: z.string().trim().max(20).optional().transform((v) => v || null),
  storage: z.string().trim().max(12).optional().transform((v) => v || null),
  ram: z.string().trim().max(12).optional().transform((v) => v || null),
  config: z.string().trim().max(120).optional().transform((v) => v || null),
  priceMinor: z.number().int().positive().max(1e12),
});

/** Categories and brands for the "Ajouter un produit" form. */
adminSupplierRoutes.get("/options", async (c) => {
  const [categories, brands] = await Promise.all([
    c.var.db.execute(sql`SELECT c.code, c.name_fr AS name, c.parent_code AS parent FROM store_categories c WHERE c.active ORDER BY c.sort_order, c.name_fr`),
    c.var.db.execute(sql`SELECT code, name FROM store_brands WHERE active ORDER BY name`),
  ]);
  return c.json({ categories, brands });
});

/** NOHIVO publishes a product itself: it is on sale at once (no check, NOHIVO is the publisher). */
adminSupplierRoutes.post("/products", async (c) => {
  const actor = requirePermission(c, "store.products");
  const input = await parseBody(c, z.object({
    audience: z.enum(AUDIENCES).optional(),
    categoryCode: z.string().max(40), brandCode: z.string().max(40),
    name: z.string().trim().min(2).max(160), description: z.string().trim().max(6000).optional().transform((v) => v || ""),
    warrantyMonths: z.number().int().min(0).max(120).default(12),
    variants: z.array(variantInput).min(1).max(20),
  }));
  const db = c.var.db;
  const [cat] = (await db.execute(sql`SELECT code, parent_code AS parent, family, audience,
      NOT EXISTS (SELECT 1 FROM store_categories k WHERE k.parent_code = store_categories.code AND k.active) AS leaf
    FROM store_categories WHERE code = ${input.categoryCode} AND active`)) as unknown as
    { code: string; parent: string | null; family: string | null; audience: string | null; leaf: boolean }[];
  if (!cat) throw new ApiError(422, "store_category_invalid");
  const [brand] = (await db.execute(sql`SELECT name FROM store_brands WHERE code = ${input.brandCode} AND active`)) as unknown as { name: string }[];
  if (!brand) throw new ApiError(422, "store_brand_invalid");
  // NOHIVO LINGERIE: never anything for children; each article says for whom (femme, homme or both).
  // A rayon at any level of the department: the product is in Lingerie, its rayon as sub-category.
  const lingerie = cat.code === LINGERIE_ROOT || cat.parent === LINGERIE_ROOT || !!cat.family;
  if (lingerie && (cat.code === LINGERIE_ROOT || !cat.leaf)) throw new ApiError(422, "store_category_invalid");
  if (lingerie && speaksOfMinors(input.name, input.description)) throw new ApiError(422, "lingerie_no_minors");
  // Women's or men's, never both (Romaric, 16:23); the rayon's side when it has one.
  const audience = lingerie ? cat.audience ?? input.audience ?? null : null;
  if (lingerie && !audience) throw new ApiError(422, "lingerie_side_required");
  if (lingerie && cat.audience && input.audience && input.audience !== cat.audience) throw new ApiError(422, "lingerie_side_mismatch");
  const topCode = lingerie ? LINGERIE_ROOT : cat.parent ?? cat.code;
  const subCode = lingerie ? cat.code : cat.parent ? cat.code : null;
  const id = await db.transaction(async (tx) => {
    const [shop] = (await tx.execute(sql`SELECT s.id, co.currency_code AS currency FROM store_shops s LEFT JOIN countries co ON co.code = s.country_code WHERE s.is_house LIMIT 1`)) as unknown as { id: string; currency: string | null }[];
    if (!shop) throw new ApiError(409, "store_shop_not_found");
    const top = topCode;
    const sub = subCode;
    const warrantyTerms = input.warrantyMonths > 0
      ? `Garantie ${brand.name} de ${input.warrantyMonths} mois à compter de la livraison. Produit neuf, scellé.`
      : "Produit neuf, scellé. Vérifiez-le à la remise.";
    const [row] = (await tx.execute(sql`INSERT INTO store_products (shop_id, category_code, subcategory_code, brand_code, name, model, description, currency_code,
        warranty_months, warranty_type, warranty_provider, warranty_terms, return_days, return_policy, delivery_days_min, delivery_days_max,
        new_confirmed, status, submitted_at, reviewed_at, published_at)
      VALUES (${shop.id}, ${top}, ${sub}, ${input.brandCode}, ${input.name}, ${input.name}, ${input.description || input.name}, ${shop.currency ?? "XAF"},
        ${input.warrantyMonths}, 'manufacturer', ${brand.name}, ${warrantyTerms}, 0,
        ${"Produit neuf livré scellé. Le client vérifie le produit à la remise ; la garantie constructeur s'applique ensuite."}, 0, 1,
        true, 'approved', now(), now(), now()) RETURNING id`)) as unknown as { id: string }[];
    if (audience) await tx.execute(sql`UPDATE store_products SET audience = ${audience} WHERE id = ${row.id}`);
    for (const v of input.variants) {
      await tx.execute(sql`INSERT INTO store_product_variants (product_id, color, size, storage, ram, config, price_minor, stock_on_hand)
        VALUES (${row.id}, ${v.color}, ${v.size}, ${v.storage}, ${v.ram}, ${v.config}, ${v.priceMinor}, 999)`);
    }
    await tx.execute(sql`INSERT INTO store_product_events (product_id, from_status, to_status, actor_id, note)
      VALUES (${row.id}, NULL, 'approved', ${actor.id}, 'Publié par NOHIVO')`);
    return row.id;
  });
  await audit(c, "store_house.product_added", "store_product", id, { name: input.name });
  return c.json({ id }, 201);
});

/** Removes a product from NOHIVO's catalogue. Its past orders and history are kept. */
adminSupplierRoutes.delete("/products/:id", async (c) => {
  const actor = requirePermission(c, "store.products");
  const p = await houseProduct(c, c.req.param("id"));
  const db = c.var.db;
  await db.execute(sql`UPDATE store_products SET status = 'archived', updated_at = now() WHERE id = ${p.id}`);
  await db.execute(sql`INSERT INTO store_product_events (product_id, from_status, to_status, actor_id, note)
    VALUES (${p.id}, ${p.status}, 'archived', ${actor.id}, 'Supprimé du catalogue par NOHIVO')`);
  await audit(c, "store_house.product_removed", "store_product", p.id, { name: p.name });
  return c.json({ ok: true });
});

adminSupplierRoutes.post("/products/:id/variants", async (c) => {
  requirePermission(c, "store.products");
  const p = await houseProduct(c, c.req.param("id"));
  const v = await parseBody(c, variantInput);
  const [row] = (await c.var.db.execute(sql`INSERT INTO store_product_variants (product_id, color, size, storage, ram, config, price_minor, stock_on_hand)
    VALUES (${p.id}, ${v.color}, ${v.size}, ${v.storage}, ${v.ram}, ${v.config}, ${v.priceMinor}, 999) RETURNING id`)) as unknown as { id: string }[];
  await audit(c, "store_house.variant_added", "store_product", p.id, v);
  return c.json({ id: row.id }, 201);
});

/** Removes one version (storage, colour...). The last one stays: delete the product instead. */
adminSupplierRoutes.delete("/variants/:id", async (c) => {
  requirePermission(c, "store.products");
  const db = c.var.db;
  const rows = await db.execute(sql`SELECT v.product_id AS "productId",
      (SELECT count(*)::int FROM store_product_variants o WHERE o.product_id = v.product_id AND o.active) AS n
    FROM store_product_variants v JOIN store_products p ON p.id = v.product_id JOIN store_shops s ON s.id = p.shop_id
    WHERE v.id = ${c.req.param("id")} AND v.active AND s.is_house`);
  const v = rows[0] as { productId: string; n: number } | undefined;
  if (!v) throw new ApiError(404, "product_not_found");
  if (v.n <= 1) throw new ApiError(409, "store_last_variant");
  await db.execute(sql`UPDATE store_product_variants SET active = false, updated_at = now() WHERE id = ${c.req.param("id")}`);
  await audit(c, "store_house.variant_removed", "store_product_variant", c.req.param("id"));
  return c.json({ ok: true });
});

adminSupplierRoutes.post("/products/:id/photos", async (c) => {
  requirePermission(c, "store.products");
  const p = await houseProduct(c, c.req.param("id"));
  const db = c.var.db;
  const [count] = (await db.execute(sql`SELECT count(*)::int AS n, coalesce(max(sort_order), 0)::int AS last FROM store_product_photos WHERE product_id = ${p.id}`)) as unknown as
    { n: number; last: number }[];
  if (count.n >= 10) throw new ApiError(422, "too_many_photos");
  const color = (c.req.query("color") ?? "").trim().slice(0, 40) || null;
  const { file, ext } = await readImage(c, 8 * 1024 * 1024);
  const key = `public/store/nohivo/${p.id}/${randomToken(12)}.${ext}`;
  await putObject(c.env, db, key, file);
  // A photo sent by NOHIVO goes first: it replaces the stock photo on the product's card. A photo of one colour goes last.
  const [row] = (await db.execute(sql`INSERT INTO store_product_photos (product_id, object_key, color, sort_order)
    VALUES (${p.id}, ${key}, ${color}, ${color
      ? sql`(SELECT coalesce(max(sort_order), 0) + 1 FROM store_product_photos WHERE product_id = ${p.id})`
      : sql`(SELECT coalesce(min(sort_order), 0) - 1 FROM store_product_photos WHERE product_id = ${p.id})`}) RETURNING id`)) as unknown as { id: string }[];
  await audit(c, "store_house.photo_added", "store_product", p.id, { color });
  return c.json({ id: row.id, objectKey: key }, 201);
});

adminSupplierRoutes.delete("/products/:id/photos/:photoId", async (c) => {
  requirePermission(c, "store.products");
  const p = await houseProduct(c, c.req.param("id"));
  const db = c.var.db;
  const rows = await db.execute<{ key: string }>(sql`DELETE FROM store_product_photos WHERE id = ${c.req.param("photoId")} AND product_id = ${p.id}
    RETURNING object_key AS key`);
  const key = rows[0]?.key;
  if (!key) throw new ApiError(404, "not_found");
  if (!key.startsWith("unsplash:")) await deleteObject(c.env, db, key).catch(() => undefined);
  return c.json({ ok: true });
});

/* ---------- Full control of NOHIVO's products (Romaric, 2026-12-22 : « Cette personne dois avoir le contrôle total de la gestion
   les produits sur store / Description / Changement de prix et tout » ; « Plusieurs couleurs par exposition »). ---------- */

/** Name, description, brand, category, warranty, and on sale or hidden. */
adminSupplierRoutes.put("/products/:id", async (c) => {
  const actor = requirePermission(c, "store.products");
  const p = await houseProduct(c, c.req.param("id"));
  const input = await parseBody(c, z.object({
    name: z.string().trim().min(2).max(160),
    description: z.string().trim().max(6000),
    brandCode: z.string().max(40),
    categoryCode: z.string().max(40),
    warrantyMonths: z.number().int().min(0).max(120),
    visible: z.boolean(),
    audience: z.enum(AUDIENCES).optional(),
  }));
  const db = c.var.db;
  const [cat] = (await db.execute(sql`SELECT code, parent_code AS parent, family, audience,
      NOT EXISTS (SELECT 1 FROM store_categories k WHERE k.parent_code = store_categories.code AND k.active) AS leaf
    FROM store_categories WHERE code = ${input.categoryCode} AND active`)) as unknown as
    { code: string; parent: string | null; family: string | null; audience: string | null; leaf: boolean }[];
  if (!cat) throw new ApiError(422, "store_category_invalid");
  const [brand] = (await db.execute(sql`SELECT name FROM store_brands WHERE code = ${input.brandCode} AND active`)) as unknown as { name: string }[];
  if (!brand) throw new ApiError(422, "store_brand_invalid");
  // NOHIVO LINGERIE: never anything for children; each article says for whom (femme, homme or both).
  // A rayon at any level of the department: the product is in Lingerie, its rayon as sub-category.
  const lingerie = cat.code === LINGERIE_ROOT || cat.parent === LINGERIE_ROOT || !!cat.family;
  if (lingerie && (cat.code === LINGERIE_ROOT || !cat.leaf)) throw new ApiError(422, "store_category_invalid");
  if (lingerie && speaksOfMinors(input.name, input.description)) throw new ApiError(422, "lingerie_no_minors");
  // Women's or men's, never both (Romaric, 16:23); the rayon's side when it has one.
  const [was] = (await db.execute(sql`SELECT audience FROM store_products WHERE id = ${p.id}`)) as unknown as { audience: string | null }[];
  const audience = lingerie ? cat.audience ?? input.audience ?? was?.audience ?? null : null;
  if (lingerie && !audience) throw new ApiError(422, "lingerie_side_required");
  if (lingerie && cat.audience && input.audience && input.audience !== cat.audience) throw new ApiError(422, "lingerie_side_mismatch");
  const topCode = lingerie ? LINGERIE_ROOT : cat.parent ?? cat.code;
  const subCode = lingerie ? cat.code : cat.parent ? cat.code : null;
  const status = input.visible ? "approved" : "hidden";
  // A warranty of less than 12 months is kept at the lowest the table allows; the terms say what NOHIVO promises.
  const months = Math.max(12, input.warrantyMonths);
  const terms = input.warrantyMonths > 0
    ? `Garantie ${brand.name} de ${input.warrantyMonths} mois à compter de la livraison. Produit neuf, scellé.`
    : "Produit neuf, scellé. Vérifiez-le à la remise.";
  await db.execute(sql`UPDATE store_products SET name = ${input.name}, model = ${input.name}, description = ${input.description || input.name},
      brand_code = ${input.brandCode}, category_code = ${topCode}, subcategory_code = ${subCode},
      audience = ${audience},
      warranty_months = ${months}, warranty_provider = ${brand.name}, warranty_terms = ${terms},
      status = ${status}, published_at = CASE WHEN ${status} = 'approved' THEN coalesce(published_at, now()) ELSE published_at END, updated_at = now()
    WHERE id = ${p.id}`);
  if (status !== p.status) {
    await db.execute(sql`INSERT INTO store_product_events (product_id, from_status, to_status, actor_id, note)
      VALUES (${p.id}, ${p.status}, ${status}, ${actor.id}, ${status === "hidden" ? "Masqué par NOHIVO" : "Remis en vente par NOHIVO"})`);
  }
  await audit(c, "store_house.product_updated", "store_product", p.id, { name: input.name, visible: input.visible });
  return c.json({ ok: true });
});

/** One version: colour, size, storage, memory, model and price. */
adminSupplierRoutes.put("/variants/:id", async (c) => {
  requirePermission(c, "store.products");
  const id = z.string().uuid().parse(c.req.param("id"));
  const v = await parseBody(c, variantInput);
  const rows = await c.var.db.execute(sql`UPDATE store_product_variants x SET color = ${v.color}, size = ${v.size}, storage = ${v.storage}, ram = ${v.ram},
      config = ${v.config}, price_minor = ${v.priceMinor}, updated_at = now()
    FROM store_products p JOIN store_shops s ON s.id = p.shop_id
    WHERE x.id = ${id} AND x.active AND p.id = x.product_id AND s.is_house RETURNING x.id`);
  if (!rows[0]) throw new ApiError(404, "product_not_found");
  await audit(c, "store_house.variant_updated", "store_product_variant", id, v);
  return c.json({ ok: true });
});

/** A photo: the colour it shows (or every colour), or first on the product's card. */
adminSupplierRoutes.put("/products/:id/photos/:photoId", async (c) => {
  requirePermission(c, "store.products");
  const p = await houseProduct(c, c.req.param("id"));
  const photoId = z.string().uuid().parse(c.req.param("photoId"));
  const input = await parseBody(c, z.object({
    color: z.string().trim().max(40).nullable().optional(),
    first: z.boolean().optional(),
  }));
  const db = c.var.db;
  const rows = await db.execute(sql`UPDATE store_product_photos SET
      color = ${input.color === undefined ? sql`color` : input.color || null},
      sort_order = ${input.first ? sql`(SELECT coalesce(min(sort_order), 0) - 1 FROM store_product_photos WHERE product_id = ${p.id})` : sql`sort_order`}
    WHERE id = ${photoId} AND product_id = ${p.id} RETURNING id`);
  if (!rows[0]) throw new ApiError(404, "not_found");
  await audit(c, "store_house.photo_updated", "store_product", p.id, { photoId, ...input });
  return c.json({ ok: true });
});
