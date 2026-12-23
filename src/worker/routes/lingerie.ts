import { Hono, type Context } from "hono";
import { sql } from "drizzle-orm";
import { z } from "zod";
import type { AppEnv } from "../env";
import { ApiError, parseBody, parseQuery, slugify } from "../lib/http";
import { adminZones, requirePermission, requireUser } from "../lib/session";
import { randomToken } from "../lib/crypto";
import { deleteObject, putObject } from "../lib/storage";
import { readImage } from "../lib/images";
import { audit } from "../lib/audit";
import { setSetting } from "../lib/money";
import { ageOn, closedAdultCodes, EDIBLE_CATEGORY, getIntimateRules, intimateState, LINGERIE_ROOT, adultCategoryCodes, type IntimateRules } from "../lib/intimate";
import { cardSelect, cardFrom } from "./storeCatalog";

/**
 * NOHIVO LINGERIE (Romaric, 2026-12-23).
 * - Clients: the Lingerie department of the NOHIVO Boutique, by category, with its own search bar. Adult categories (adult
 *   games, sex toys, coffees and sweets) only after the 18+ door and in the countries the administration opened.
 * - Suppliers (application NOHIVO LINGERIE, /lingerie): « permet de s'inscrire, et d'ajouter les images des accessoires et des
 *   produits dans les catégories des existants, et aussi … ajouter une catégorie, qui sera directement visible dans Nohivo ».
 *   A supplier's product goes on sale at once in NOHIVO's own shop (10 %: 7 % NOHIVO, 3 % intermediary, as STORE); the
 *   supplier is ticked as its supplier. The administration can hide or remove it at any time.
 */
export const lingerieRoutes = new Hono<AppEnv>();
export const myLingerieRoutes = new Hono<AppEnv>();
export const lingerieSupplierRoutes = new Hono<AppEnv>();
export const adminLingerieRoutes = new Hono<AppEnv>();

type Ctx = Context<AppEnv>;

/** Only what NOHIVO sells and shows: approved, active shop, in the Lingerie department, coffees and sweets with an authorization. */
const lingerieVisible = sql`p.status = 'approved' AND s.status = 'active' AND p.category_code = ${LINGERIE_ROOT}
  AND (p.subcategory_code IS DISTINCT FROM ${EDIBLE_CATEGORY} OR coalesce(trim(p.authorization_number), '') <> '')`;

/** What this visitor may see: adult categories closed until the 18+ door and outside the countries opened. */
async function viewer(c: Ctx) {
  const db = c.var.db;
  const user = c.var.user;
  const [rules, adultCodes] = await Promise.all([getIntimateRules(db), adultCategoryCodes(db)]);
  const state = user ? await intimateState(db, user.id) : null;
  const country = (parseQuery(c, z.object({ country: z.string().length(2).toUpperCase().optional() })).country ?? state?.country ?? null);
  const closed = closedAdultCodes(rules, country, !!state?.adultAt, adultCodes);
  return { state, country, closed, adultCodes, rules };
}

const openSql = (closed: string[]) =>
  closed.length ? sql`(p.subcategory_code IS NULL OR p.subcategory_code NOT IN (${sql.join(closed.map((x) => sql`${x}`), sql`, `)}))` : sql`true`;

/** Categories of the department, banner (at least 50 articles when there are), first products. */
lingerieRoutes.get("/home", async (c) => {
  const db = c.var.db;
  const v = await viewer(c);
  const categories = (await db.execute(sql`SELECT code, name_fr AS "nameFr", name_en AS "nameEn", adult, sort_order AS "sortOrder"
    FROM store_categories WHERE parent_code = ${LINGERIE_ROOT} AND active ORDER BY sort_order, name_fr`)) as unknown as
    { code: string; nameFr: string; nameEn: string; adult: boolean }[];
  // The banner shows lingerie accessories only (never adult categories), with a photo: up to 80, newest first.
  const banner = await db.execute(sql`SELECT ${cardSelect} ${cardFrom} LEFT JOIN store_categories sc ON sc.code = p.subcategory_code
    WHERE ${lingerieVisible} AND NOT coalesce(sc.adult, false)
      AND EXISTS (SELECT 1 FROM store_product_photos ph WHERE ph.product_id = p.id)
    ORDER BY p.published_at DESC NULLS LAST LIMIT 80`);
  const products = await db.execute(sql`SELECT ${cardSelect}, p.subcategory_code AS "subcategory" ${cardFrom}
    WHERE ${lingerieVisible} AND ${openSql(v.closed)} ORDER BY "priceMinor" ASC NULLS LAST, p.published_at DESC LIMIT 48`);
  return c.json({
    adultConfirmed: !!v.state?.adultAt, hidden: !!v.state?.hidden, country: v.country,
    categories: categories.map((k) => ({ ...k, locked: v.closed.includes(k.code) })),
    banner, products,
  });
});

/** Products of one category, or a search inside the department (the bar at the top). */
lingerieRoutes.get("/products", async (c) => {
  const f = parseQuery(c, z.object({
    category: z.string().max(40).optional(),
    q: z.string().trim().max(80).optional(),
    page: z.coerce.number().int().min(1).max(100).optional(),
  }));
  const v = await viewer(c);
  if (f.category && v.closed.includes(f.category)) {
    return c.json({ products: [], more: false, locked: true, adultConfirmed: !!v.state?.adultAt });
  }
  const like = f.q ? `%${f.q.toLowerCase()}%` : null;
  const page = f.page ?? 1;
  const rows = await c.var.db.execute(sql`SELECT ${cardSelect}, p.subcategory_code AS "subcategory" ${cardFrom}
    WHERE ${lingerieVisible} AND ${openSql(v.closed)}
      AND (${f.category ?? null}::text IS NULL OR p.subcategory_code = ${f.category ?? null})
      AND (${like}::text IS NULL OR lower(p.name || ' ' || coalesce(p.description, '') || ' ' || b.name) LIKE ${like})
    ORDER BY "priceMinor" ASC NULLS LAST, p.published_at DESC LIMIT 25 OFFSET ${(page - 1) * 24}`);
  return c.json({ products: rows.slice(0, 24), more: rows.length > 24, locked: false, adultConfirmed: !!v.state?.adultAt });
});

/* ---------------- Client: the 18+ door and discretion ---------------- */

/** The client gives their date of birth once: 18 or older opens the adult categories. The date itself is not kept. */
myLingerieRoutes.post("/age", async (c) => {
  const user = requireUser(c);
  const { birthDate } = await parseBody(c, z.object({ birthDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) }));
  const age = ageOn(birthDate);
  if (age === null || age > 120) throw new ApiError(422, "birth_date_invalid");
  if (age < 18) throw new ApiError(403, "lingerie_under_18");
  await c.var.db.execute(sql`UPDATE users SET intimate_adult_at = coalesce(intimate_adult_at, now()), updated_at = now() WHERE id = ${user.id}`);
  return c.json({ ok: true });
});

myLingerieRoutes.get("/privacy", async (c) => {
  const user = requireUser(c);
  const s = await intimateState(c.var.db, user.id);
  return c.json({ hidden: !!s?.hidden, hideNames: s?.hideNames !== false, adultConfirmed: !!s?.adultAt });
});

/** Paramètres › Confidentialité: hide the Lingerie department, hide article names in Activité and notifications. */
myLingerieRoutes.put("/privacy", async (c) => {
  const user = requireUser(c);
  const input = await parseBody(c, z.object({ hidden: z.boolean().optional(), hideNames: z.boolean().optional() }));
  await c.var.db.execute(sql`UPDATE users SET
      intimate_hidden = ${input.hidden === undefined ? sql`intimate_hidden` : input.hidden},
      intimate_hide_names = ${input.hideNames === undefined ? sql`intimate_hide_names` : input.hideNames},
      updated_at = now() WHERE id = ${user.id}`);
  return c.json({ ok: true });
});

/* ---------------- Suppliers of NOHIVO LINGERIE ---------------- */

/** A NOHIVO LINGERIE supplier: a NOHIVO supplier (NIF) who confirmed being 18 or older, active. */
async function activeSupplier(c: Ctx) {
  const user = requireUser(c);
  const [s] = (await c.var.db.execute(sql`SELECT sp.status, u.intimate_adult_at AS "adultAt" FROM store_suppliers sp JOIN users u ON u.id = sp.user_id
    WHERE sp.user_id = ${user.id}`)) as unknown as { status: string; adultAt: string | null }[];
  if (!s) throw new ApiError(404, "store_supplier_not_found");
  if (!s.adultAt) throw new ApiError(403, "lingerie_adult_required");
  if (s.status !== "active") throw new ApiError(403, "store_supplier_not_active");
  return user;
}

lingerieSupplierRoutes.get("/categories", async (c) => {
  requireUser(c);
  const rows = await c.var.db.execute(sql`SELECT code, name_fr AS "nameFr", name_en AS "nameEn", adult FROM store_categories
    WHERE parent_code = ${LINGERIE_ROOT} AND active ORDER BY sort_order, name_fr`);
  return c.json({ categories: rows });
});

/** A supplier adds a category: it shows at once in NOHIVO's Lingerie department (the administration can hide it). */
lingerieSupplierRoutes.post("/categories", async (c) => {
  const user = await activeSupplier(c);
  const input = await parseBody(c, z.object({ name: z.string().trim().min(2).max(60), adult: z.boolean() }));
  const db = c.var.db;
  const base = slugify(input.name).slice(0, 28) || "categorie";
  const [same] = (await db.execute(sql`SELECT code FROM store_categories WHERE parent_code = ${LINGERIE_ROOT} AND lower(name_fr) = lower(${input.name})`)) as unknown as { code: string }[];
  if (same) return c.json({ code: same.code, existed: true });
  const code = `l-${base}-${randomToken(3).toLowerCase().replace(/[^a-z0-9]/g, "x")}`.slice(0, 40);
  await db.execute(sql`INSERT INTO store_categories (code, parent_code, kind, name_fr, name_en, sort_order, adult, app, created_by)
    VALUES (${code}, ${LINGERIE_ROOT}, 'intimate', ${input.name}, ${input.name}, 50, ${input.adult}, 'lingerie', ${user.id})`);
  await audit(c, "lingerie.category_added", "store_category", null, { code, name: input.name, adult: input.adult });
  return c.json({ code, existed: false }, 201);
});

/** The supplier's own published products. */
lingerieSupplierRoutes.get("/products", async (c) => {
  const user = requireUser(c);
  const rows = await c.var.db.execute(sql`SELECT p.id, p.name, p.status, p.subcategory_code AS "categoryCode", c.name_fr AS "categoryFr",
      p.authorization_number AS "authorizationNumber", p.currency_code AS currency,
      (SELECT min(v.price_minor)::float8 FROM store_product_variants v WHERE v.product_id = p.id AND v.active) AS "priceMinor",
      coalesce((SELECT json_agg(json_build_object('id', ph.id, 'objectKey', ph.object_key) ORDER BY ph.sort_order, ph.created_at)
        FROM store_product_photos ph WHERE ph.product_id = p.id), '[]'::json) AS photos
    FROM store_products p LEFT JOIN store_categories c ON c.code = p.subcategory_code
    WHERE p.published_by = ${user.id} AND p.status <> 'archived' ORDER BY p.created_at DESC LIMIT 500`);
  return c.json({ products: rows });
});

const productInput = z.object({
  categoryCode: z.string().max(40),
  brand: z.string().trim().max(60).optional().transform((v) => v || null),
  name: z.string().trim().min(2).max(160),
  description: z.string().trim().max(4000).optional().transform((v) => v || ""),
  authorizationNumber: z.string().trim().max(80).optional().transform((v) => v || null),
  variants: z.array(z.object({
    color: z.string().trim().max(40).optional().transform((v) => v || null),
    size: z.string().trim().max(20).optional().transform((v) => v || null),
    priceMinor: z.number().int().positive().max(1e12),
  })).min(1).max(20),
});

/** A supplier publishes a product: on sale at once in NOHIVO's shop, the supplier ticked as its supplier. */
lingerieSupplierRoutes.post("/products", async (c) => {
  const user = await activeSupplier(c);
  const input = await parseBody(c, productInput);
  const db = c.var.db;
  const [cat] = (await db.execute(sql`SELECT code FROM store_categories WHERE code = ${input.categoryCode} AND parent_code = ${LINGERIE_ROOT} AND active`)) as unknown as { code: string }[];
  if (!cat) throw new ApiError(422, "store_category_invalid");
  if (cat.code === EDIBLE_CATEGORY && !input.authorizationNumber) throw new ApiError(422, "lingerie_authorization_missing");
  const id = await db.transaction(async (tx) => {
    let brandCode = "sans-marque";
    if (input.brand) {
      brandCode = slugify(input.brand).slice(0, 40) || "sans-marque";
      await tx.execute(sql`INSERT INTO store_brands (code, name, sort_order) VALUES (${brandCode}, ${input.brand}, 500) ON CONFLICT (code) DO NOTHING`);
    }
    const [shop] = (await tx.execute(sql`SELECT s.id, co.currency_code AS currency FROM store_shops s LEFT JOIN countries co ON co.code = s.country_code
      WHERE s.is_house LIMIT 1`)) as unknown as { id: string; currency: string | null }[];
    if (!shop) throw new ApiError(409, "store_shop_not_found");
    // The table asks for a warranty of 12 months at least; the terms say what applies to lingerie (no return once opened).
    const [row] = (await tx.execute(sql`INSERT INTO store_products (shop_id, category_code, subcategory_code, brand_code, name, model, description, currency_code,
        warranty_months, warranty_type, warranty_provider, warranty_terms, return_days, return_policy, delivery_days_min, delivery_days_max,
        new_confirmed, status, submitted_at, reviewed_at, published_at, authorization_number, published_by)
      VALUES (${shop.id}, ${LINGERIE_ROOT}, ${cat.code}, ${brandCode}, ${input.name}, ${input.name}, ${input.description || input.name}, ${shop.currency ?? "XAF"},
        12, 'commercial', ${"NOHIVO"}, ${"Article neuf, livré dans un emballage neutre. Vérifiez-le à la remise."}, 0,
        ${"Pour l'hygiène, pas de retour une fois l'emballage ouvert, sauf article défectueux."}, 0, 1,
        true, 'approved', now(), now(), now(), ${input.authorizationNumber}, ${user.id}) RETURNING id`)) as unknown as { id: string }[];
    for (const v of input.variants) {
      await tx.execute(sql`INSERT INTO store_product_variants (product_id, color, size, price_minor, stock_on_hand)
        VALUES (${row.id}, ${v.color}, ${v.size}, ${v.priceMinor}, 999)`);
    }
    await tx.execute(sql`INSERT INTO store_supplier_offers (supplier_id, product_id) VALUES (${user.id}, ${row.id}) ON CONFLICT DO NOTHING`);
    await tx.execute(sql`INSERT INTO store_product_events (product_id, from_status, to_status, actor_id, note)
      VALUES (${row.id}, NULL, 'approved', ${user.id}, 'Publié par un fournisseur NOHIVO LINGERIE')`);
    return row.id;
  });
  await audit(c, "lingerie.product_added", "store_product", id, { name: input.name, category: input.categoryCode });
  return c.json({ id }, 201);
});

async function ownProduct(c: Ctx, id: string) {
  const user = requireUser(c);
  if (!z.string().uuid().safeParse(id).success) throw new ApiError(404, "product_not_found");
  const [p] = (await c.var.db.execute(sql`SELECT id, status FROM store_products WHERE id = ${id} AND published_by = ${user.id} AND status <> 'archived'`)) as unknown as
    { id: string; status: string }[];
  if (!p) throw new ApiError(404, "product_not_found");
  return { user, p };
}

lingerieSupplierRoutes.post("/products/:id/photos", async (c) => {
  const { p } = await ownProduct(c, c.req.param("id"));
  const db = c.var.db;
  const [count] = (await db.execute(sql`SELECT count(*)::int AS n FROM store_product_photos WHERE product_id = ${p.id}`)) as unknown as { n: number }[];
  if (count.n >= 10) throw new ApiError(422, "too_many_photos");
  const { file, ext } = await readImage(c, 8 * 1024 * 1024);
  const key = `public/store/lingerie/${p.id}/${randomToken(12)}.${ext}`;
  await putObject(c.env, db, key, file);
  const [row] = (await db.execute(sql`INSERT INTO store_product_photos (product_id, object_key, sort_order)
    VALUES (${p.id}, ${key}, (SELECT coalesce(max(sort_order), 0) + 1 FROM store_product_photos WHERE product_id = ${p.id})) RETURNING id`)) as unknown as { id: string }[];
  return c.json({ id: row.id, objectKey: key }, 201);
});

lingerieSupplierRoutes.delete("/products/:id/photos/:photoId", async (c) => {
  const { p } = await ownProduct(c, c.req.param("id"));
  const db = c.var.db;
  const rows = await db.execute<{ key: string }>(sql`DELETE FROM store_product_photos WHERE id = ${c.req.param("photoId")} AND product_id = ${p.id} RETURNING object_key AS key`);
  if (!rows[0]) throw new ApiError(404, "not_found");
  await deleteObject(c.env, db, rows[0].key).catch(() => undefined);
  return c.json({ ok: true });
});

/** The supplier withdraws their product. Its past orders stay. */
lingerieSupplierRoutes.delete("/products/:id", async (c) => {
  const { user, p } = await ownProduct(c, c.req.param("id"));
  const db = c.var.db;
  await db.execute(sql`UPDATE store_products SET status = 'archived', updated_at = now() WHERE id = ${p.id}`);
  await db.execute(sql`INSERT INTO store_product_events (product_id, from_status, to_status, actor_id, note)
    VALUES (${p.id}, ${p.status}, 'archived', ${user.id}, 'Retiré par le fournisseur')`);
  return c.json({ ok: true });
});

/* ---------------- Administration ---------------- */

adminLingerieRoutes.use(async (c, next) => {
  requirePermission(c, "store.read");
  await next();
});

/** Adult categories by country, the countries NOHIVO serves, and the categories (to hide one). */
adminLingerieRoutes.get("/rules", async (c) => {
  const db = c.var.db;
  const [rules, countries, categories] = await Promise.all([
    getIntimateRules(db),
    db.execute(sql`SELECT code, name_fr AS name FROM countries WHERE active ORDER BY name_fr`),
    db.execute(sql`SELECT code, name_fr AS "nameFr", adult, active, created_by IS NOT NULL AS "bySupplier",
        (SELECT count(*)::int FROM store_products p WHERE p.subcategory_code = sc.code AND p.status = 'approved') AS products
      FROM store_categories sc WHERE parent_code = ${LINGERIE_ROOT} ORDER BY sort_order, name_fr`),
  ]);
  return c.json({ rules, countries, categories });
});

const ruleSchema = z.record(z.string().length(2).toUpperCase(), z.object({ adult: z.boolean(), closed: z.array(z.string().max(40)).max(50).default([]) }));

adminLingerieRoutes.put("/rules", async (c) => {
  const actor = requirePermission(c, "store.products");
  const rules = await parseBody(c, z.object({ rules: ruleSchema })).then((r) => r.rules as IntimateRules);
  // An administrator of some countries changes only those countries; the others keep what they were.
  const zones = adminZones(c);
  const db = c.var.db;
  let next = rules;
  if (zones.length) {
    const mine = new Set(zones.filter((z) => !z.city).map((z) => z.country));
    const current = await getIntimateRules(db);
    next = { ...current };
    for (const [k, v] of Object.entries(rules)) if (mine.has(k)) next[k] = v;
  }
  await setSetting(db, "intimate_rules", next, actor.id);
  await audit(c, "lingerie.rules_changed", "platform_setting", null, next);
  return c.json({ ok: true });
});

/** Hides or shows a category of the department (a supplier's category too), or changes whether it is for adults. */
adminLingerieRoutes.put("/categories/:code", async (c) => {
  requirePermission(c, "store.products");
  const input = await parseBody(c, z.object({ active: z.boolean().optional(), adult: z.boolean().optional(), name: z.string().trim().min(2).max(60).optional() }));
  const code = c.req.param("code");
  const rows = await c.var.db.execute(sql`UPDATE store_categories SET
      active = ${input.active === undefined ? sql`active` : input.active},
      adult = ${input.adult === undefined ? sql`adult` : input.adult},
      name_fr = ${input.name ?? sql`name_fr`}, name_en = ${input.name ?? sql`name_en`}
    WHERE code = ${code} AND parent_code = ${LINGERIE_ROOT} RETURNING code`);
  if (!rows[0]) throw new ApiError(404, "not_found");
  await audit(c, "lingerie.category_changed", "store_category", null, { code, ...input });
  return c.json({ ok: true });
});
