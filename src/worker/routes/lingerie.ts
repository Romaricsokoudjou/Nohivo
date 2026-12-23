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
import { ageOn, AUDIENCES, closedAdultCodes, inCategoryTree, outsideFamilies, EDIBLE_CATEGORY, getIntimateRules, intimateState, LINGERIE_ROOT, adultCategoryCodes, speaksOfMinors, type IntimateRules } from "../lib/intimate";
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

/**
 * The 2 main entries (Romaric, 16:17): Lingerie femme or Lingerie homme, and never one inside the other (16:23 : « En aucun
 * cas, on va trouver pour les femmes par les hommes »): a side shows only its own articles.
 */
const audienceSql = (pour: string | null | undefined) => (pour === "femme" || pour === "homme" ? sql`p.audience = ${pour}` : sql`true`);
/** Categories of a side: those for this side and those for both (whose articles each belong to one side). */
const sideCategorySql = (pour: string | null | undefined) => (pour === "femme" || pour === "homme" ? sql`(audience IS NULL OR audience = ${pour})` : sql`true`);
/** Every category of the department, at any level. */
const treeSql = sql`(parent_code = ${LINGERIE_ROOT} OR family IS NOT NULL)`;
const pourQuery = z.object({ pour: z.enum(["femme", "homme"]).optional().catch(undefined) });

const openSql = (closed: string[]) => outsideFamilies(closed);

/** Categories of the department, banner (at least 50 articles when there are), first products. */
lingerieRoutes.get("/home", async (c) => {
  const db = c.var.db;
  const v = await viewer(c);
  const { pour } = parseQuery(c, pourQuery);
  // Every level: families (2nd level), their sub-categories and rayons, only those of the side chosen.
  const categories = (await db.execute(sql`SELECT code, parent_code AS parent, coalesce(family, code) AS family, name_fr AS "nameFr", name_en AS "nameEn",
      adult, sort_order AS "sortOrder"
    FROM store_categories WHERE ${treeSql} AND active AND ${sideCategorySql(pour)} ORDER BY sort_order, name_fr`)) as unknown as
    { code: string; parent: string; family: string; nameFr: string; nameEn: string; adult: boolean }[];
  // The banner shows lingerie accessories only (never adult categories), with a photo: up to 80, newest first.
  const banner = await db.execute(sql`SELECT ${cardSelect} ${cardFrom} LEFT JOIN store_categories sc ON sc.code = p.subcategory_code
    WHERE ${lingerieVisible} AND NOT coalesce(sc.adult, false)
      AND EXISTS (SELECT 1 FROM store_product_photos ph WHERE ph.product_id = p.id)
    ORDER BY p.published_at DESC NULLS LAST LIMIT 80`);
  const products = await db.execute(sql`SELECT ${cardSelect}, p.subcategory_code AS "subcategory" ${cardFrom}
    WHERE ${lingerieVisible} AND ${openSql(v.closed)} AND ${audienceSql(pour)} ORDER BY "priceMinor" ASC NULLS LAST, p.published_at DESC LIMIT 48`);
  return c.json({
    adultConfirmed: !!v.state?.adultAt, hidden: !!v.state?.hidden, country: v.country,
    categories: categories.map((k) => ({ ...k, locked: v.closed.includes(k.family) })),
    banner, products,
  });
});

/** Products of one category, or a search inside the department (the bar at the top). */
lingerieRoutes.get("/products", async (c) => {
  const f = parseQuery(c, z.object({
    category: z.string().max(40).optional(),
    q: z.string().trim().max(80).optional(),
    page: z.coerce.number().int().min(1).max(100).optional(),
    pour: z.enum(["femme", "homme"]).optional().catch(undefined),
  }));
  const v = await viewer(c);
  const [fam] = f.category
    ? (await c.var.db.execute(sql`SELECT coalesce(family, code) AS family FROM store_categories WHERE code = ${f.category} AND ${treeSql}`)) as unknown as { family: string }[]
    : [];
  if (f.category && !fam) return c.json({ products: [], more: false, locked: false, adultConfirmed: !!v.state?.adultAt });
  if (fam && v.closed.includes(fam.family)) {
    return c.json({ products: [], more: false, locked: true, adultConfirmed: !!v.state?.adultAt });
  }
  const like = f.q ? `%${f.q.toLowerCase()}%` : null;
  const page = f.page ?? 1;
  const rows = await c.var.db.execute(sql`SELECT ${cardSelect}, p.subcategory_code AS "subcategory" ${cardFrom}
    WHERE ${lingerieVisible} AND ${openSql(v.closed)} AND ${audienceSql(f.pour)}
      AND ${f.category ? inCategoryTree(f.category) : sql`true`}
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

const categoryInput = z.object({
  name: z.string().trim().min(2).max(60), adult: z.boolean(),
  /** Under a family or a sub-category of the department (a rayon); none = a new family. */
  parentCode: z.string().max(40).optional(),
  /** ADMIN only: a family for one side (Lingerie femme or homme); a rayon keeps its parent's. */
  audience: z.enum(AUDIENCES).optional(),
});

/** Adds a category of the department; it shows at once in NOHIVO's Lingerie (the administration can hide it). */
async function addLingerieCategory(c: Ctx, userId: string, input: z.infer<typeof categoryInput>, byAdmin: boolean) {
  // Never a category for children in NOHIVO LINGERIE.
  if (speaksOfMinors(input.name)) throw new ApiError(422, "lingerie_no_minors");
  const db = c.var.db;
  type Parent = { code: string; family: string | null; adult: boolean; audience: string | null };
  let parent: Parent | null = null;
  if (input.parentCode) {
    const rows = (await db.execute(sql`SELECT code, family, adult, audience FROM store_categories
      WHERE code = ${input.parentCode} AND active AND ${treeSql}`)) as unknown as Parent[];
    parent = rows[0] ?? null;
    if (!parent) throw new ApiError(422, "store_category_invalid");
  }
  const parentCode = parent?.code ?? LINGERIE_ROOT;
  // A rayon under an adult family is adult too; it keeps the side of its parent.
  const adult = input.adult || !!parent?.adult;
  const audience = parent ? parent.audience : byAdmin ? input.audience ?? null : null;
  const base = slugify(input.name).slice(0, 28) || "categorie";
  const [same] = (await db.execute(sql`SELECT code FROM store_categories WHERE parent_code = ${parentCode} AND lower(name_fr) = lower(${input.name})`)) as unknown as { code: string }[];
  if (same) return { code: same.code, existed: true };
  const code = `l-${base}-${randomToken(3).toLowerCase().replace(/[^a-z0-9]/g, "x")}`.slice(0, 40);
  await db.execute(sql`INSERT INTO store_categories (code, parent_code, kind, name_fr, name_en, sort_order, adult, app, created_by, family, audience)
    VALUES (${code}, ${parentCode}, 'intimate', ${input.name}, ${input.name}, 50, ${adult}, 'lingerie', ${userId},
      ${parent ? parent.family ?? parent.code : null}, ${audience})`);
  await audit(c, "lingerie.category_added", "store_category", null, { code, name: input.name, adult, parent: parentCode, byAdmin });
  return { code, existed: false };
}

/** A supplier adds a category (« on peut ajouter une catégorie, qui sera directement visible dans Nohivo »). */
lingerieSupplierRoutes.post("/categories", async (c) => {
  const user = await activeSupplier(c);
  const input = await parseBody(c, categoryInput);
  const r = await addLingerieCategory(c, user.id, input, false);
  return c.json(r, r.existed ? 200 : 201);
});

const productInput = z.object({
  categoryCode: z.string().max(40),
  /** Lingerie femme or Lingerie homme: never both (Romaric, 16:23). */
  audience: z.enum(AUDIENCES),
  brand: z.string().trim().max(60).optional().transform((v) => v || null),
  name: z.string().trim().min(2).max(160),
  description: z.string().trim().max(4000).optional().transform((v) => v || ""),
  authorizationNumber: z.string().trim().max(80).optional().transform((v) => v || null),
  /**
   * One line per version: quality (« Étant donné qu'il y a plusieurs qualités », Romaric 16:25), colour, size, price.
   * The quality is kept as the version's « config ».
   */
  variants: z.array(z.object({
    quality: z.string().trim().max(40).optional().transform((v) => v || null),
    color: z.string().trim().max(40).optional().transform((v) => v || null),
    size: z.string().trim().max(20).optional().transform((v) => v || null),
    priceMinor: z.number().int().positive().max(1e12),
  })).min(1).max(40),
});

const priceInput = z.object({
  variants: z.array(z.object({ id: z.string().uuid(), priceMinor: z.number().int().positive().max(1e12), active: z.boolean().optional() })).min(1).max(40),
  added: productInput.shape.variants.optional(),
});

type Mode = "supplier" | "admin";

/**
 * The articles of NOHIVO LINGERIE, for a supplier (their own) and for the administration (every one): « l'administrateur doit
 * être capable, d'ajouter des découvertes, d'ajouter une catégorie, d'ajouter les photos, et de mettre les prix, de même que le
 * fournisseur peut le faire aussi » (Romaric, 16:25).
 */
function productRoutes(router: Hono<AppEnv>, mode: Mode) {
  const who = async (c: Ctx) => (mode === "supplier" ? activeSupplier(c) : requirePermission(c, "store.products"));
  const scope = (userId: string) => (mode === "supplier" ? sql`p.published_by = ${userId}` : sql`p.category_code = ${LINGERIE_ROOT}`);

  async function article(c: Ctx, id: string) {
    const user = await who(c);
    if (!z.string().uuid().safeParse(id).success) throw new ApiError(404, "product_not_found");
    const [p] = (await c.var.db.execute(sql`SELECT p.id, p.status FROM store_products p WHERE p.id = ${id} AND ${scope(user.id)} AND p.status <> 'archived'`)) as unknown as
      { id: string; status: string }[];
    if (!p) throw new ApiError(404, "product_not_found");
    return { user, p };
  }

  /** Every category of the department, at any level (leaf: a rayon where an article goes). */
  router.get("/categories", async (c) => {
    if (mode === "supplier") requireUser(c); else requirePermission(c, "store.read");
    const rows = await c.var.db.execute(sql`SELECT c.code, c.parent_code AS parent, coalesce(c.family, c.code) AS family, c.name_fr AS "nameFr",
        c.name_en AS "nameEn", c.adult, c.audience,
        NOT EXISTS (SELECT 1 FROM store_categories k WHERE k.parent_code = c.code AND k.active) AS leaf
      FROM store_categories c WHERE (c.parent_code = ${LINGERIE_ROOT} OR c.family IS NOT NULL) AND c.active ORDER BY c.sort_order, c.name_fr`);
    return c.json({ categories: rows });
  });

  router.get("/products", async (c) => {
    const user = mode === "supplier" ? requireUser(c) : requirePermission(c, "store.read");
    const q = (c.req.query("q") ?? "").trim().toLowerCase().slice(0, 80);
    const rows = await c.var.db.execute(sql`SELECT p.id, p.name, p.status, p.subcategory_code AS "categoryCode", p.audience, c.name_fr AS "categoryFr",
        p.authorization_number AS "authorizationNumber", p.currency_code AS currency,
        (SELECT min(v.price_minor)::float8 FROM store_product_variants v WHERE v.product_id = p.id AND v.active) AS "priceMinor",
        coalesce((SELECT json_agg(json_build_object('id', v.id, 'quality', v.config, 'color', v.color, 'size', v.size, 'priceMinor', v.price_minor::float8,
          'active', v.active) ORDER BY v.price_minor, v.config, v.color, v.size) FROM store_product_variants v WHERE v.product_id = p.id), '[]'::json) AS variants,
        coalesce((SELECT json_agg(json_build_object('id', ph.id, 'objectKey', ph.object_key) ORDER BY ph.sort_order, ph.created_at)
          FROM store_product_photos ph WHERE ph.product_id = p.id), '[]'::json) AS photos
      FROM store_products p LEFT JOIN store_categories c ON c.code = p.subcategory_code
      WHERE ${scope(user.id)} AND p.status <> 'archived' AND (${q} = '' OR lower(p.name) LIKE ${`%${q}%`})
      ORDER BY p.created_at DESC LIMIT 500`);
    return c.json({ products: rows });
  });

  /** A new article: on sale at once in NOHIVO's shop; a supplier is ticked as its supplier. */
  router.post("/products", async (c) => {
    const user = await who(c);
    const input = await parseBody(c, productInput);
    const db = c.var.db;
    // A rayon (a category with nothing below it) of the department.
    const [cat] = (await db.execute(sql`SELECT c.code, coalesce(c.family, c.code) AS family, c.audience FROM store_categories c
      WHERE c.code = ${input.categoryCode} AND (c.parent_code = ${LINGERIE_ROOT} OR c.family IS NOT NULL) AND c.active
        AND NOT EXISTS (SELECT 1 FROM store_categories k WHERE k.parent_code = c.code AND k.active)`)) as unknown as { code: string; family: string; audience: string | null }[];
    if (!cat) throw new ApiError(422, "store_category_invalid");
    // Lingerie femme holds women's articles only, Lingerie homme men's only.
    if (cat.audience && cat.audience !== input.audience) throw new ApiError(422, "lingerie_side_mismatch");
    if (cat.family === EDIBLE_CATEGORY && !input.authorizationNumber) throw new ApiError(422, "lingerie_authorization_missing");
    // Never an article for children in NOHIVO LINGERIE (its words, its sizes): they belong to the ordinary Boutique.
    if (speaksOfMinors(input.name, input.description, input.brand, ...input.variants.flatMap((v) => [v.quality, v.color, v.size]))) {
      throw new ApiError(422, "lingerie_no_minors");
    }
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
          new_confirmed, status, submitted_at, reviewed_at, published_at, authorization_number, published_by, audience)
        VALUES (${shop.id}, ${LINGERIE_ROOT}, ${cat.code}, ${brandCode}, ${input.name}, ${input.name}, ${input.description || input.name}, ${shop.currency ?? "XAF"},
          12, 'commercial', ${"NOHIVO"}, ${"Article neuf, livré dans un emballage neutre. Vérifiez-le à la remise."}, 0,
          ${"Pour l'hygiène, pas de retour une fois l'emballage ouvert, sauf article défectueux."}, 0, 1,
          true, 'approved', now(), now(), now(), ${input.authorizationNumber}, ${user.id}, ${input.audience}) RETURNING id`)) as unknown as { id: string }[];
      for (const v of input.variants) {
        await tx.execute(sql`INSERT INTO store_product_variants (product_id, config, color, size, price_minor, stock_on_hand)
          VALUES (${row.id}, ${v.quality}, ${v.color}, ${v.size}, ${v.priceMinor}, 999)`);
      }
      if (mode === "supplier") {
        await tx.execute(sql`INSERT INTO store_supplier_offers (supplier_id, product_id) VALUES (${user.id}, ${row.id}) ON CONFLICT DO NOTHING`);
      }
      await tx.execute(sql`INSERT INTO store_product_events (product_id, from_status, to_status, actor_id, note)
        VALUES (${row.id}, NULL, 'approved', ${user.id}, ${mode === "supplier" ? "Publié par un fournisseur NOHIVO LINGERIE" : "Publié par NOHIVO"})`);
      return row.id;
    });
    await audit(c, "lingerie.product_added", "store_product", id, { name: input.name, category: input.categoryCode, by: mode });
    return c.json({ id }, 201);
  });

  /** Prices of each version (and versions switched off or added): « mettre les prix ». */
  router.put("/products/:id/prices", async (c) => {
    const { p } = await article(c, c.req.param("id"));
    const input = await parseBody(c, priceInput);
    if (input.added && speaksOfMinors(...input.added.flatMap((v) => [v.quality, v.color, v.size]))) throw new ApiError(422, "lingerie_no_minors");
    const db = c.var.db;
    await db.transaction(async (tx) => {
      for (const v of input.variants) {
        await tx.execute(sql`UPDATE store_product_variants SET price_minor = ${v.priceMinor},
            active = ${v.active === undefined ? sql`active` : v.active}, updated_at = now()
          WHERE id = ${v.id} AND product_id = ${p.id}`);
      }
      for (const v of input.added ?? []) {
        await tx.execute(sql`INSERT INTO store_product_variants (product_id, config, color, size, price_minor, stock_on_hand)
          VALUES (${p.id}, ${v.quality}, ${v.color}, ${v.size}, ${v.priceMinor}, 999)`);
      }
      const [left] = (await tx.execute(sql`SELECT count(*)::int AS n FROM store_product_variants WHERE product_id = ${p.id} AND active`)) as unknown as { n: number }[];
      if (!left.n) throw new ApiError(422, "store_last_variant");
      await tx.execute(sql`UPDATE store_products SET updated_at = now() WHERE id = ${p.id}`);
    });
    await audit(c, "lingerie.prices_changed", "store_product", p.id, input);
    return c.json({ ok: true });
  });

  router.post("/products/:id/photos", async (c) => {
    const { p } = await article(c, c.req.param("id"));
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

  router.delete("/products/:id/photos/:photoId", async (c) => {
    const { p } = await article(c, c.req.param("id"));
    const db = c.var.db;
    const rows = await db.execute<{ key: string }>(sql`DELETE FROM store_product_photos WHERE id = ${c.req.param("photoId")} AND product_id = ${p.id} RETURNING object_key AS key`);
    if (!rows[0]) throw new ApiError(404, "not_found");
    await deleteObject(c.env, db, rows[0].key).catch(() => undefined);
    return c.json({ ok: true });
  });

  /** Withdraws the article. Its past orders stay. */
  router.delete("/products/:id", async (c) => {
    const { user, p } = await article(c, c.req.param("id"));
    const db = c.var.db;
    await db.execute(sql`UPDATE store_products SET status = 'archived', updated_at = now() WHERE id = ${p.id}`);
    await db.execute(sql`INSERT INTO store_product_events (product_id, from_status, to_status, actor_id, note)
      VALUES (${p.id}, ${p.status}, 'archived', ${user.id}, ${mode === "supplier" ? "Retiré par le fournisseur" : "Retiré par NOHIVO"})`);
    return c.json({ ok: true });
  });
}

productRoutes(lingerieSupplierRoutes, "supplier");

/* ---------------- Administration ---------------- */

adminLingerieRoutes.use(async (c, next) => {
  requirePermission(c, "store.read");
  await next();
});

productRoutes(adminLingerieRoutes, "admin");

/** Adult categories by country, the countries NOHIVO serves, and the categories (to hide one). */
adminLingerieRoutes.get("/rules", async (c) => {
  const db = c.var.db;
  const [rules, countries, categories] = await Promise.all([
    getIntimateRules(db),
    db.execute(sql`SELECT code, name_fr AS name FROM countries WHERE active ORDER BY name_fr`),
    // Every level: families (closed per country), their sub-categories and rayons.
    db.execute(sql`SELECT code, parent_code AS parent, family, audience, name_fr AS "nameFr", adult, active, created_by IS NOT NULL AS "bySupplier",
        (SELECT count(*)::int FROM store_products p WHERE p.status = 'approved' AND p.subcategory_code IN
          (SELECT x.code FROM store_categories x WHERE x.code = sc.code OR x.family = sc.code OR x.parent_code = sc.code)) AS products
      FROM store_categories sc WHERE (parent_code = ${LINGERIE_ROOT} OR family IS NOT NULL) ORDER BY sort_order, name_fr`),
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

/** The administration adds a category too (Romaric, 16:25 : « l'administrateur doit être capable … d'ajouter une catégorie »). */
adminLingerieRoutes.post("/categories", async (c) => {
  const actor = requirePermission(c, "store.products");
  const input = await parseBody(c, categoryInput);
  const r = await addLingerieCategory(c, actor.id, input, true);
  return c.json(r, r.existed ? 200 : 201);
});

/** Hides or shows a category of the department (a supplier's category too), or changes whether it is for adults. */
adminLingerieRoutes.put("/categories/:code", async (c) => {
  requirePermission(c, "store.products");
  const input = await parseBody(c, z.object({ active: z.boolean().optional(), adult: z.boolean().optional(), name: z.string().trim().min(2).max(60).optional() }));
  if (input.name && speaksOfMinors(input.name)) throw new ApiError(422, "lingerie_no_minors");
  const code = c.req.param("code");
  const rows = await c.var.db.execute(sql`UPDATE store_categories SET
      active = ${input.active === undefined ? sql`active` : input.active},
      adult = ${input.adult === undefined ? sql`adult` : input.adult},
      name_fr = ${input.name ?? sql`name_fr`}, name_en = ${input.name ?? sql`name_en`}
    WHERE code = ${code} AND ${treeSql} RETURNING code`);
  if (!rows[0]) throw new ApiError(404, "not_found");
  await audit(c, "lingerie.category_changed", "store_category", null, { code, ...input });
  return c.json({ ok: true });
});
