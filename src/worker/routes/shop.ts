import { Hono, type Context } from "hono";
import { sql, type SQL } from "drizzle-orm";
import { z } from "zod";
import type { AppEnv } from "../env";
import type { Database } from "../db/client";
import { ApiError, parseBody, parseQuery } from "../lib/http";
import { requirePermission, requireUser } from "../lib/session";
import { randomToken } from "../lib/crypto";
import { deleteObject, putObject } from "../lib/storage";
import { notify } from "../lib/notify";
import { audit } from "../lib/audit";

/**
 * Shop: new phones, tablets, computers and accessories sold by professionals.
 *
 * - Only new, sealed devices, each with a warranty of at least 12 months.
 * - The seller fills every required field of the device sheet (specs depend on the category),
 *   adds photos on a white background (front, back and box at least) and writes their sale
 *   conditions once. Nothing is shown to clients until an administrator has checked and approved it.
 * - Clients order online and pay the seller when the device is handed over (pickup or delivery).
 *   Once the client confirms receipt, the warranty end date is shown on the order.
 */
export const shopRoutes = new Hono<AppEnv>();
export const myShopRoutes = new Hono<AppEnv>();
export const adminShopRoutes = new Hono<AppEnv>();

type Ctx = Context<AppEnv>;
type Lang = "fr" | "en";

export const CATEGORIES = ["phone", "tablet", "computer", "accessory"] as const;
type Category = (typeof CATEGORIES)[number];
const PHOTO_KINDS = ["front", "back", "box", "side", "detail"] as const;
const REQUIRED_PHOTOS = ["front", "back", "box"] as const;
const MIN_WHITE_SCORE = 85;
const MIN_PHOTO_SIDE = 600;
const MAX_PHOTOS = 8;
const PAYMENT_METHODS = ["cash", "mobile_money", "card", "bank_transfer"] as const;

type Option = { value: string; fr: string; en: string };
interface SpecField {
  key: string;
  kind: "text" | "number" | "choice";
  fr: string;
  en: string;
  options?: Option[];
  /** Categories where the field is asked, and whether it is required there. */
  in: Partial<Record<Category, "required" | "optional">>;
  min?: number;
  max?: number;
}

const opt = (value: string, fr = value, en = fr): Option => ({ value, fr, en });
const STORAGE = ["32 Go", "64 Go", "128 Go", "256 Go", "512 Go", "1 To", "2 To", "4 To", "8 To"].map((s) =>
  opt(s.replace(" ", "").replace("Go", "GB").replace("To", "TB"), s, s.replace("Go", "GB").replace("To", "TB")),
);

/** Device sheet fields. The order is the order of the form and of the public sheet. */
export const SPEC_FIELDS: SpecField[] = [
  { key: "computerType", kind: "choice", fr: "Type d'ordinateur", en: "Computer type",
    options: [opt("laptop", "Portable", "Laptop"), opt("desktop", "Fixe (tour)", "Desktop"), opt("all_in_one", "Tout-en-un", "All-in-one")],
    in: { computer: "required" } },
  { key: "accessoryType", kind: "choice", fr: "Type d'accessoire", en: "Accessory type",
    options: [opt("charger", "Chargeur", "Charger"), opt("cable", "Câble", "Cable"), opt("earphones", "Écouteurs et casques", "Earphones and headphones"),
      opt("case", "Coque et étui", "Case and cover"), opt("screen_protector", "Protection d'écran", "Screen protector"),
      opt("watch", "Montre connectée", "Smartwatch"), opt("power_bank", "Batterie externe", "Power bank"),
      opt("keyboard_mouse", "Clavier, souris, stylet", "Keyboard, mouse, pencil"), opt("adapter", "Adaptateur et hub", "Adapter and hub"),
      opt("other", "Autre", "Other")],
    in: { accessory: "required" } },
  { key: "compatibility", kind: "text", fr: "Appareils compatibles", en: "Compatible devices", in: { accessory: "required" }, max: 200 },
  { key: "storage", kind: "choice", fr: "Stockage", en: "Storage", options: STORAGE, in: { phone: "required", tablet: "required", computer: "required" } },
  { key: "ram", kind: "choice", fr: "Mémoire vive (RAM)", en: "Memory (RAM)",
    options: ["4", "6", "8", "12", "16", "18", "24", "32", "36", "48", "64", "96", "128"].map((n) => opt(`${n}GB`, `${n} Go`, `${n} GB`)),
    in: { computer: "required", phone: "optional", tablet: "optional" } },
  { key: "processor", kind: "text", fr: "Processeur (puce)", en: "Processor (chip)", in: { computer: "required", phone: "optional", tablet: "optional" }, max: 80 },
  { key: "screen", kind: "number", fr: "Taille d'écran (pouces)", en: "Screen size (inches)", in: { phone: "required", tablet: "required", computer: "optional" }, min: 1, max: 40 },
  { key: "network", kind: "choice", fr: "Réseau mobile", en: "Mobile network", options: [opt("4G"), opt("5G")], in: { phone: "required" } },
  { key: "sim", kind: "choice", fr: "Carte SIM", en: "SIM",
    options: [opt("single", "Simple SIM", "Single SIM"), opt("dual", "Double SIM", "Dual SIM"), opt("esim", "eSIM uniquement", "eSIM only"), opt("sim_esim", "SIM + eSIM")],
    in: { phone: "required" } },
  { key: "connectivity", kind: "choice", fr: "Connectivité", en: "Connectivity",
    options: [opt("wifi", "Wi-Fi"), opt("wifi_cellular", "Wi-Fi + réseau mobile", "Wi-Fi + cellular")], in: { tablet: "required" } },
  { key: "os", kind: "choice", fr: "Système d'exploitation", en: "Operating system",
    options: [opt("ios", "iOS"), opt("ipados", "iPadOS"), opt("macos", "macOS"), opt("android", "Android"), opt("windows", "Windows"), opt("chromeos", "ChromeOS"), opt("other", "Autre", "Other")],
    in: { phone: "required", tablet: "required", computer: "required" } },
  { key: "color", kind: "text", fr: "Couleur", en: "Colour", in: { phone: "required", tablet: "required", computer: "required", accessory: "required" }, max: 40 },
  { key: "year", kind: "number", fr: "Année de sortie du modèle", en: "Model release year", in: { phone: "optional", tablet: "optional", computer: "optional" }, min: 2015, max: 2100 },
];

const fieldsFor = (category: Category) => SPEC_FIELDS.filter((f) => f.in[category]);

/** Keeps only the fields of the category and checks each value; throws on an invalid value. */
function cleanSpecs(category: Category, raw: Record<string, unknown>) {
  const out: Record<string, string | number> = {};
  for (const f of fieldsFor(category)) {
    const v = raw[f.key];
    if (v === undefined || v === null || v === "") continue;
    if (f.kind === "number") {
      const n = typeof v === "number" ? v : Number(v);
      if (!Number.isFinite(n) || n < (f.min ?? 0) || n > (f.max ?? 1e6)) throw new ApiError(422, "spec_invalid", f.key);
      out[f.key] = Math.round(n * 10) / 10;
    } else if (f.kind === "choice") {
      if (typeof v !== "string" || !f.options!.some((o) => o.value === v)) throw new ApiError(422, "spec_invalid", f.key);
      out[f.key] = v;
    } else {
      if (typeof v !== "string") throw new ApiError(422, "spec_invalid", f.key);
      const s = v.trim().slice(0, f.max ?? 200);
      if (s) out[f.key] = s;
    }
  }
  return out;
}

/** IMEI check (15 digits, Luhn). */
export function validImei(value: string) {
  if (!/^\d{15}$/.test(value)) return false;
  let sum = 0;
  for (let i = 0; i < 15; i++) {
    let d = Number(value[14 - i]);
    if (i % 2 === 1) {
      d *= 2;
      if (d > 9) d -= 9;
    }
    sum += d;
  }
  return sum % 10 === 0;
}

function langOf(c: Ctx, q?: string): Lang {
  if (q === "fr" || q === "en") return q;
  return c.var.user?.language === "en" ? "en" : "fr";
}

/* ------------------------------------------------------------------ */
/* Public                                                              */
/* ------------------------------------------------------------------ */

shopRoutes.get("/meta", async (c) => {
  const brands = await c.var.db.execute(sql`SELECT code, name FROM shop_brands WHERE active ORDER BY sort_order, name`);
  return c.json({
    brands,
    categories: CATEGORIES,
    fields: SPEC_FIELDS,
    photoKinds: PHOTO_KINDS,
    requiredPhotos: REQUIRED_PHOTOS,
    minWhiteScore: MIN_WHITE_SCORE,
    minPhotoSide: MIN_PHOTO_SIDE,
    maxPhotos: MAX_PHOTOS,
    paymentMethods: PAYMENT_METHODS,
    minWarrantyMonths: 12,
  });
});

const productCard = (lang: Lang) => sql`
  p.id, p.category, p.brand_code AS "brandCode", b.name AS brand, p.model, p.specs, p.price_minor::float8 AS "priceMinor",
  p.currency_code AS currency, p.stock, p.warranty_months AS "warrantyMonths", p.warranty_type AS "warrantyType",
  (SELECT ph.object_key FROM shop_product_photos ph WHERE ph.product_id = p.id ORDER BY (ph.kind = 'front') DESC, ph.sort_order, ph.created_at LIMIT 1) AS "photoKey",
  pp.slug AS "sellerSlug", pp.display_name AS "sellerName", pp.verification_status = 'approved' AS "sellerVerified",
  ci.name AS city, CASE WHEN ${lang} = 'en' THEN co.name_en ELSE co.name_fr END AS country, co.code AS "countryCode"`;

const productFrom = sql`
  FROM shop_products p
  JOIN shop_brands b ON b.code = p.brand_code
  JOIN pro_profiles pp ON pp.id = p.pro_id
  JOIN users u ON u.id = pp.user_id
  JOIN cities ci ON ci.id = pp.city_id
  JOIN countries co ON co.code = pp.country_code`;

const visible = sql`p.status = 'approved' AND pp.published AND u.status = 'active' AND b.active`;

const searchSchema = z.object({
  category: z.enum(CATEGORIES).optional(),
  brand: z.string().max(40).optional(),
  q: z.string().trim().max(100).optional(),
  country: z.string().length(2).optional(),
  city: z.string().uuid().optional(),
  seller: z.string().max(180).optional(),
  sort: z.enum(["recent", "price_asc", "price_desc"]).default("recent"),
  lang: z.enum(["fr", "en"]).optional(),
  page: z.coerce.number().int().min(1).max(50).default(1),
});

shopRoutes.get("/products", async (c) => {
  const p = parseQuery(c, searchSchema);
  const lang = langOf(c, p.lang);
  const pageSize = 24;
  const filters = [visible];
  if (p.category) filters.push(sql`p.category = ${p.category}`);
  if (p.brand) filters.push(sql`p.brand_code = ${p.brand}`);
  if (p.country) filters.push(sql`pp.country_code = ${p.country.toUpperCase()}`);
  if (p.city) filters.push(sql`pp.city_id = ${p.city}`);
  if (p.seller) filters.push(sql`pp.slug = ${p.seller}`);
  if (p.q) {
    const like = `%${p.q.replace(/[%_\\]/g, (m) => "\\" + m)}%`;
    filters.push(sql`(unaccent(p.model) ILIKE unaccent(${like}) OR unaccent(b.name) ILIKE unaccent(${like}) OR unaccent(p.specs::text) ILIKE unaccent(${like}))`);
  }
  const order = {
    recent: sql`p.reviewed_at DESC`,
    price_asc: sql`p.price_minor ASC`,
    price_desc: sql`p.price_minor DESC`,
  }[p.sort];
  const rows = await c.var.db.execute(sql`
    SELECT ${productCard(lang)}, count(*) OVER() AS total
    ${productFrom}
    WHERE ${sql.join(filters, sql` AND `)}
    ORDER BY (p.stock > 0) DESC, ${order}, p.id
    LIMIT ${pageSize} OFFSET ${(p.page - 1) * pageSize}`);
  const total = rows.length ? Number((rows[0] as { total: string | number }).total) : 0;
  return c.json({ results: rows.map(({ total: _t, ...r }) => r), total, page: p.page, pageSize });
});

async function sellerTerms(db: Database, proId: string) {
  const rows = await db.execute(sql`
    SELECT sale_terms AS "saleTerms", return_days AS "returnDays", return_policy AS "returnPolicy", warranty_service AS "warrantyService",
           delivery_info AS "deliveryInfo", pickup, delivery, payment_methods AS "paymentMethods", updated_at AS "updatedAt"
    FROM shop_sellers WHERE pro_id = ${proId}`);
  return (rows[0] as Record<string, unknown> | undefined) ?? null;
}

shopRoutes.get("/products/:id", async (c) => {
  const id = c.req.param("id");
  if (!z.string().uuid().safeParse(id).success) throw new ApiError(404, "product_not_found");
  const lang = langOf(c, c.req.query("lang"));
  const db = c.var.db;
  const rows = await db.execute(sql`
    SELECT ${productCard(lang)}, p.box_contents AS "boxContents", p.description, p.warranty_terms AS "warrantyTerms",
           pp.id AS "proId", pp.city_id AS "cityId", pp.workshop_address AS "shopAddress", pp.rating_avg::float AS "ratingAvg",
           pp.rating_count AS "ratingCount", u.avatar_key AS "sellerAvatarKey", p.reviewed_at AS "approvedAt",
           (SELECT count(*)::int FROM shop_orders o WHERE o.product_id = p.id AND o.status = 'received') AS sold,
           (SELECT coalesce(json_agg(json_build_object('id', ph.id, 'kind', ph.kind, 'objectKey', ph.object_key) ORDER BY ph.sort_order, ph.created_at), '[]'::json)
              FROM shop_product_photos ph WHERE ph.product_id = p.id) AS photos
    ${productFrom}
    WHERE p.id = ${id} AND ${visible}`);
  const product = rows[0] as (Record<string, unknown> & { proId: string }) | undefined;
  if (!product) throw new ApiError(404, "product_not_found");
  const { proId, ...rest } = product;
  return c.json({ product: rest, seller: await sellerTerms(db, proId) });
});

/** A seller's conditions and devices, for their public profile. */
shopRoutes.get("/sellers/:slug", async (c) => {
  const lang = langOf(c, c.req.query("lang"));
  const db = c.var.db;
  const pro = await db.execute<{ id: string }>(sql`SELECT pp.id FROM pro_profiles pp JOIN users u ON u.id = pp.user_id
    WHERE pp.slug = ${c.req.param("slug")} AND pp.published AND u.status = 'active'`);
  if (!pro[0]) throw new ApiError(404, "pro_not_found");
  const products = await db.execute(sql`SELECT ${productCard(lang)} ${productFrom}
    WHERE pp.id = ${pro[0].id} AND ${visible} ORDER BY (p.stock > 0) DESC, p.reviewed_at DESC LIMIT 48`);
  const terms = products.length ? await sellerTerms(db, pro[0].id) : null;
  return c.json({ terms, products });
});

/* ---------------- Client orders ---------------- */

const orderSchema = z.object({
  productId: z.string().uuid(),
  quantity: z.number().int().min(1).max(20),
  mode: z.enum(["pickup", "delivery"]),
  cityId: z.string().uuid().optional(),
  address: z.string().trim().max(255).optional(),
  phone: z.string().trim().min(6).max(30).regex(/^[+\d][\d\s().-]+$/),
  note: z.string().trim().max(1000).optional(),
});

shopRoutes.post("/orders", async (c) => {
  const user = requireUser(c);
  const input = await parseBody(c, orderSchema);
  const db = c.var.db;
  const rows = await db.execute(sql`
    SELECT p.id, p.pro_id AS "proId", p.model, b.name AS brand, p.price_minor::float8 AS price, p.currency_code AS currency,
           p.stock, p.warranty_months AS "warrantyMonths", pp.user_id AS "proUserId", pp.country_code AS "proCountry",
           s.pickup, s.delivery
    ${productFrom} JOIN shop_sellers s ON s.pro_id = p.pro_id
    WHERE p.id = ${input.productId} AND ${visible}`);
  const product = rows[0] as
    | { id: string; proId: string; model: string; brand: string; price: number; currency: string; stock: number; warrantyMonths: number;
        proUserId: string; proCountry: string; pickup: boolean; delivery: boolean }
    | undefined;
  if (!product) throw new ApiError(404, "product_not_found");
  if (product.proUserId === user.id) throw new ApiError(422, "cannot_order_own_product");
  if (product.stock < input.quantity) throw new ApiError(409, "out_of_stock");
  if (input.mode === "pickup" && !product.pickup) throw new ApiError(422, "mode_not_offered");
  let cityId: string | null = null;
  if (input.mode === "delivery") {
    if (!product.delivery) throw new ApiError(422, "mode_not_offered");
    if (!input.cityId) throw new ApiError(422, "city_invalid");
    if (!input.address) throw new ApiError(422, "delivery_address_required");
    const city = await db.execute<{ countryCode: string }>(sql`SELECT country_code AS "countryCode" FROM cities WHERE id = ${input.cityId} AND active`);
    if (!city[0]) throw new ApiError(422, "city_invalid");
    if (city[0].countryCode !== product.proCountry) throw new ApiError(422, "delivery_out_of_country");
    cityId = input.cityId;
  }
  const recent = await db.execute<{ n: number }>(sql`SELECT count(*)::int AS n FROM shop_orders WHERE client_id = ${user.id} AND created_at > now() - interval '1 day'`);
  if (Number(recent[0].n) >= 10) throw new ApiError(429, "too_many_orders");
  const total = Math.round(Number(product.price) * input.quantity);
  const created = await db.execute<{ id: string }>(sql`
    INSERT INTO shop_orders (product_id, pro_id, client_id, quantity, unit_price_minor, total_minor, currency_code, mode, city_id, address,
                             phone, note, warranty_months)
    VALUES (${product.id}, ${product.proId}, ${user.id}, ${input.quantity}, ${product.price}, ${total}, ${product.currency}, ${input.mode},
            ${cityId}, ${input.mode === "delivery" ? input.address! : null}, ${input.phone}, ${input.note || null}, ${product.warrantyMonths})
    RETURNING id`);
  await db.execute(sql`INSERT INTO user_roles (user_id, role) VALUES (${user.id}, 'client') ON CONFLICT DO NOTHING`);
  const name = `${product.brand} ${product.model}`;
  await notify(db, product.proUserId, "shop.order_new", { fr: `Nouvelle commande : ${name}`, en: `New order: ${name}` },
    { fr: `Quantité : ${input.quantity}`, en: `Quantity: ${input.quantity}` }, "/pro/boutique?onglet=commandes");
  return c.json({ order: { id: created[0].id, totalMinor: total, currency: product.currency } }, 201);
});

/** The seller never sees the client's phone: no direct contact with professionals (Romaric, 2026-12-21). */
const orderColumns = (phone: SQL) => sql`
  o.id, o.status, o.quantity, o.unit_price_minor::float8 AS "unitPriceMinor", o.total_minor::float8 AS "totalMinor", o.currency_code AS currency,
  o.mode, o.address, ci.name AS city, ${phone} AS phone, o.note, o.refusal_reason AS "refusalReason", o.warranty_months AS "warrantyMonths",
  o.created_at AS "createdAt", o.accepted_at AS "acceptedAt", o.handed_over_at AS "handedOverAt", o.received_at AS "receivedAt",
  CASE WHEN o.received_at IS NOT NULL THEN (o.received_at + make_interval(months => o.warranty_months::int)) END AS "warrantyUntil",
  p.id AS "productId", b.name AS brand, p.model, p.category,
  (SELECT ph.object_key FROM shop_product_photos ph WHERE ph.product_id = p.id ORDER BY (ph.kind = 'front') DESC, ph.sort_order LIMIT 1) AS "photoKey"`;
const orderSelect = orderColumns(sql`o.phone`);

shopRoutes.get("/orders", async (c) => {
  const user = requireUser(c);
  const rows = await c.var.db.execute(sql`
    SELECT ${orderSelect}, pp.display_name AS "sellerName", pp.slug AS "sellerSlug", pp.workshop_address AS "shopAddress",
           spc.name AS "shopCity"
    FROM shop_orders o JOIN shop_products p ON p.id = o.product_id JOIN shop_brands b ON b.code = p.brand_code
    JOIN pro_profiles pp ON pp.id = o.pro_id JOIN cities spc ON spc.id = pp.city_id LEFT JOIN cities ci ON ci.id = o.city_id
    WHERE o.client_id = ${user.id} ORDER BY o.created_at DESC LIMIT 100`);
  return c.json({ orders: rows });
});

async function clientOrder(c: Ctx) {
  const user = requireUser(c);
  const id = c.req.param("id") ?? "";
  if (!z.string().uuid().safeParse(id).success) throw new ApiError(404, "order_not_found");
  const rows = await c.var.db.execute<{ id: string; status: string; proUserId: string; name: string }>(sql`
    SELECT o.id, o.status, pp.user_id AS "proUserId", b.name || ' ' || p.model AS name
    FROM shop_orders o JOIN shop_products p ON p.id = o.product_id JOIN shop_brands b ON b.code = p.brand_code JOIN pro_profiles pp ON pp.id = o.pro_id
    WHERE o.id = ${id} AND o.client_id = ${user.id}`);
  if (!rows[0]) throw new ApiError(404, "order_not_found");
  return rows[0];
}

shopRoutes.post("/orders/:id/cancel", async (c) => {
  const order = await clientOrder(c);
  const rows = await c.var.db.execute(sql`UPDATE shop_orders SET status = 'cancelled', cancelled_at = now(), updated_at = now()
    WHERE id = ${order.id} AND status = 'pending' RETURNING id`);
  if (!rows[0]) throw new ApiError(409, "order_not_cancellable");
  await notify(c.var.db, order.proUserId, "shop.order_cancelled", { fr: `Commande annulée : ${order.name}`, en: `Order cancelled: ${order.name}` },
    null, "/pro/boutique?onglet=commandes");
  return c.json({ ok: true });
});

/** The client confirms they have the device: the warranty starts from this date. */
shopRoutes.post("/orders/:id/received", async (c) => {
  const order = await clientOrder(c);
  const rows = await c.var.db.execute(sql`UPDATE shop_orders SET status = 'received', received_at = now(),
      handed_over_at = coalesce(handed_over_at, now()), updated_at = now()
    WHERE id = ${order.id} AND status IN ('accepted', 'handed_over') RETURNING id`);
  if (!rows[0]) throw new ApiError(409, "order_not_receivable");
  await notify(c.var.db, order.proUserId, "shop.order_received", { fr: `Réception confirmée : ${order.name}`, en: `Receipt confirmed: ${order.name}` },
    null, "/pro/boutique?onglet=commandes");
  return c.json({ ok: true });
});

/* ------------------------------------------------------------------ */
/* Seller (/api/v1/me/shop)                                            */
/* ------------------------------------------------------------------ */

async function ownProfile(c: Ctx) {
  const user = requireUser(c);
  const rows = await c.var.db.execute<{ id: string; countryCode: string; currency: string; published: boolean; slug: string }>(sql`
    SELECT pp.id, pp.country_code AS "countryCode", co.currency_code AS currency, pp.published, pp.slug
    FROM pro_profiles pp JOIN countries co ON co.code = pp.country_code WHERE pp.user_id = ${user.id}`);
  if (!rows[0]) throw new ApiError(422, "pro_profile_required");
  return { user, pro: rows[0] };
}

interface ProductRow {
  id: string;
  category: Category;
  brandCode: string;
  model: string;
  specs: Record<string, unknown>;
  boxContents: string;
  description: string;
  serialNumber: string | null;
  warrantyMonths: number;
  warrantyType: string;
  warrantyTerms: string;
  newSealedConfirmed: boolean;
  status: "draft" | "pending" | "approved" | "rejected";
}

async function ownProduct(c: Ctx) {
  const { user, pro } = await ownProfile(c);
  const id = c.req.param("id") ?? "";
  if (!z.string().uuid().safeParse(id).success) throw new ApiError(404, "product_not_found");
  const rows = await c.var.db.execute(sql`
    SELECT id, category, brand_code AS "brandCode", model, specs, box_contents AS "boxContents", description, serial_number AS "serialNumber",
           warranty_months AS "warrantyMonths", warranty_type AS "warrantyType", warranty_terms AS "warrantyTerms",
           new_sealed_confirmed AS "newSealedConfirmed", status
    FROM shop_products WHERE id = ${id} AND pro_id = ${pro.id}`);
  const product = rows[0] as unknown as ProductRow | undefined;
  if (!product) throw new ApiError(404, "product_not_found");
  return { user, pro, product };
}

const editable = (p: ProductRow) => p.status === "draft" || p.status === "rejected";

myShopRoutes.get("/", async (c) => {
  const found = await ownProfile(c).catch((e) => {
    if (e instanceof ApiError && e.code === "pro_profile_required") return null;
    throw e;
  });
  if (!found) return c.json({ profile: false, seller: null, products: [], orders: [] });
  const { pro } = found;
  const db = c.var.db;
  const [seller, products, orders] = await Promise.all([
    sellerTerms(db, pro.id),
    db.execute(sql`
      SELECT p.id, p.category, p.brand_code AS "brandCode", b.name AS brand, p.model, p.specs, p.box_contents AS "boxContents",
             p.description, p.serial_number AS "serialNumber", p.warranty_months AS "warrantyMonths", p.warranty_type AS "warrantyType",
             p.warranty_terms AS "warrantyTerms", p.price_minor::float8 AS "priceMinor", p.currency_code AS currency, p.stock,
             p.new_sealed_confirmed AS "newSealedConfirmed", p.status, p.submitted_at AS "submittedAt", p.review_note AS "reviewNote",
             p.reviewed_at AS "reviewedAt",
             (SELECT coalesce(json_agg(json_build_object('id', ph.id, 'kind', ph.kind, 'objectKey', ph.object_key, 'whiteScore', ph.white_score)
                ORDER BY ph.sort_order, ph.created_at), '[]'::json) FROM shop_product_photos ph WHERE ph.product_id = p.id) AS photos
      FROM shop_products p JOIN shop_brands b ON b.code = p.brand_code
      WHERE p.pro_id = ${pro.id} ORDER BY p.created_at DESC`),
    db.execute(sql`
      SELECT ${orderColumns(sql`NULL::text`)}, cu.first_name || ' ' || cu.last_name AS "clientName"
      FROM shop_orders o JOIN shop_products p ON p.id = o.product_id JOIN shop_brands b ON b.code = p.brand_code
      JOIN users cu ON cu.id = o.client_id LEFT JOIN cities ci ON ci.id = o.city_id
      WHERE o.pro_id = ${pro.id} ORDER BY (o.status IN ('pending', 'accepted', 'handed_over')) DESC, o.created_at DESC LIMIT 200`),
  ]);
  return c.json({ profile: true, published: pro.published, slug: pro.slug, currency: pro.currency, seller, products, orders });
});

const sellerSchema = z.object({
  saleTerms: z.string().trim().min(50).max(4000),
  returnDays: z.number().int().min(0).max(60),
  returnPolicy: z.string().trim().min(20).max(2000),
  warrantyService: z.string().trim().min(20).max(2000),
  deliveryInfo: z.string().trim().max(1000).nullish(),
  pickup: z.boolean(),
  delivery: z.boolean(),
  paymentMethods: z.array(z.enum(PAYMENT_METHODS)).min(1).max(PAYMENT_METHODS.length),
  charterAccepted: z.literal(true),
});

myShopRoutes.put("/seller", async (c) => {
  const { pro } = await ownProfile(c);
  const s = await parseBody(c, sellerSchema);
  if (!s.pickup && !s.delivery) throw new ApiError(422, "shop_mode_required");
  if (s.delivery && !s.deliveryInfo) throw new ApiError(422, "delivery_info_required");
  await c.var.db.execute(sql`
    INSERT INTO shop_sellers (pro_id, sale_terms, return_days, return_policy, warranty_service, delivery_info, pickup, delivery, payment_methods, charter_accepted_at)
    VALUES (${pro.id}, ${s.saleTerms}, ${s.returnDays}, ${s.returnPolicy}, ${s.warrantyService}, ${s.deliveryInfo || null}, ${s.pickup}, ${s.delivery},
            ${JSON.stringify([...new Set(s.paymentMethods)])}::jsonb, now())
    ON CONFLICT (pro_id) DO UPDATE SET sale_terms = excluded.sale_terms, return_days = excluded.return_days, return_policy = excluded.return_policy,
      warranty_service = excluded.warranty_service, delivery_info = excluded.delivery_info, pickup = excluded.pickup, delivery = excluded.delivery,
      payment_methods = excluded.payment_methods, charter_accepted_at = now(), updated_at = now()`);
  return c.json({ ok: true });
});

const productSchema = z.object({
  category: z.enum(CATEGORIES),
  brandCode: z.string().min(2).max(40),
  model: z.string().trim().min(2).max(120),
  specs: z.record(z.string(), z.unknown()).default({}),
  boxContents: z.string().trim().min(5).max(1000),
  description: z.string().trim().min(30).max(4000),
  serialNumber: z.string().trim().max(80).nullish(),
  warrantyMonths: z.number().int().min(12).max(60),
  warrantyType: z.enum(["manufacturer", "seller"]),
  warrantyTerms: z.string().trim().min(30).max(3000),
  priceMinor: z.number().int().positive().max(1e12),
  stock: z.number().int().min(0).max(10000),
  newSealedConfirmed: z.boolean(),
});

async function checkProduct(db: Database, input: z.infer<typeof productSchema>) {
  const brand = await db.execute(sql`SELECT 1 FROM shop_brands WHERE code = ${input.brandCode} AND active`);
  if (!brand.length) throw new ApiError(422, "brand_invalid");
  const specs = cleanSpecs(input.category, input.specs);
  const serial = input.serialNumber?.replace(/\s+/g, "") || null;
  if (serial) {
    if (input.category === "phone" && !validImei(serial)) throw new ApiError(422, "imei_invalid");
    if (input.category !== "phone" && !/^[A-Za-z0-9-]{5,40}$/.test(serial)) throw new ApiError(422, "serial_invalid");
  }
  return { specs, serial };
}

myShopRoutes.post("/products", async (c) => {
  const { pro } = await ownProfile(c);
  const input = await parseBody(c, productSchema);
  const db = c.var.db;
  const { specs, serial } = await checkProduct(db, input);
  const count = await db.execute<{ n: number }>(sql`SELECT count(*)::int AS n FROM shop_products WHERE pro_id = ${pro.id}`);
  if (Number(count[0].n) >= 500) throw new ApiError(422, "too_many_products");
  const rows = await db.execute<{ id: string }>(sql`
    INSERT INTO shop_products (pro_id, category, brand_code, model, specs, box_contents, description, serial_number, warranty_months,
                               warranty_type, warranty_terms, price_minor, currency_code, stock, new_sealed_confirmed)
    VALUES (${pro.id}, ${input.category}, ${input.brandCode}, ${input.model}, ${JSON.stringify(specs)}::jsonb, ${input.boxContents},
            ${input.description}, ${serial}, ${input.warrantyMonths}, ${input.warrantyType}, ${input.warrantyTerms}, ${input.priceMinor},
            ${pro.currency}, ${input.stock}, ${input.newSealedConfirmed})
    RETURNING id`);
  return c.json({ product: { id: rows[0].id } }, 201);
});

/** The whole sheet can change before submission or after a refusal. */
myShopRoutes.put("/products/:id", async (c) => {
  const { product } = await ownProduct(c);
  if (!editable(product)) throw new ApiError(409, "product_locked");
  const input = await parseBody(c, productSchema);
  const { specs, serial } = await checkProduct(c.var.db, input);
  await c.var.db.execute(sql`UPDATE shop_products SET category = ${input.category}, brand_code = ${input.brandCode}, model = ${input.model},
      specs = ${JSON.stringify(specs)}::jsonb, box_contents = ${input.boxContents}, description = ${input.description}, serial_number = ${serial},
      warranty_months = ${input.warrantyMonths}, warranty_type = ${input.warrantyType}, warranty_terms = ${input.warrantyTerms},
      price_minor = ${input.priceMinor}, stock = ${input.stock}, new_sealed_confirmed = ${input.newSealedConfirmed}, updated_at = now()
    WHERE id = ${product.id}`);
  return c.json({ ok: true });
});

/** Price and stock can change at any time, even once approved. */
myShopRoutes.patch("/products/:id/stock", async (c) => {
  const { product } = await ownProduct(c);
  const input = await parseBody(c, z.object({ priceMinor: z.number().int().positive().max(1e12), stock: z.number().int().min(0).max(10000) }));
  await c.var.db.execute(sql`UPDATE shop_products SET price_minor = ${input.priceMinor}, stock = ${input.stock}, updated_at = now() WHERE id = ${product.id}`);
  return c.json({ ok: true });
});

const IMAGE_TYPES: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };

myShopRoutes.post("/products/:id/photos", async (c) => {
  const { product } = await ownProduct(c);
  if (!editable(product)) throw new ApiError(409, "product_locked");
  const form = await c.req.formData().catch(() => null);
  const file = form?.get("file");
  if (!file || typeof file === "string") throw new ApiError(422, "file_required");
  const ext = IMAGE_TYPES[file.type];
  if (!ext) throw new ApiError(422, "file_type_not_allowed");
  if (file.size > 8 * 1024 * 1024) throw new ApiError(422, "file_too_large");
  const kind = z.enum(PHOTO_KINDS).safeParse(form!.get("kind"));
  if (!kind.success) throw new ApiError(422, "photo_kind_invalid");
  const num = (k: string) => Number(form!.get(k));
  const whiteScore = num("whiteScore");
  const width = num("width");
  const height = num("height");
  if (![whiteScore, width, height].every(Number.isFinite)) throw new ApiError(422, "photo_check_missing");
  if (whiteScore < MIN_WHITE_SCORE || whiteScore > 100) throw new ApiError(422, "photo_not_white_background");
  if (Math.min(width, height) < MIN_PHOTO_SIDE) throw new ApiError(422, "photo_too_small");
  const db = c.var.db;
  const count = await db.execute<{ n: number }>(sql`SELECT count(*)::int AS n FROM shop_product_photos WHERE product_id = ${product.id}`);
  if (Number(count[0].n) >= MAX_PHOTOS) throw new ApiError(422, "too_many_product_photos");
  const key = `public/shop/${product.id}/${randomToken(16)}.${ext}`;
  await putObject(c.env, db, key, file);
  const order = PHOTO_KINDS.indexOf(kind.data) * 10 + Number(count[0].n);
  const rows = await db.execute(sql`INSERT INTO shop_product_photos (product_id, kind, object_key, white_score, width, height, sort_order)
    VALUES (${product.id}, ${kind.data}, ${key}, ${Math.round(whiteScore)}, ${Math.round(width)}, ${Math.round(height)}, ${order})
    RETURNING id, kind, object_key AS "objectKey", white_score AS "whiteScore"`);
  return c.json({ photo: rows[0] }, 201);
});

myShopRoutes.delete("/products/:id/photos/:photoId", async (c) => {
  const { product } = await ownProduct(c);
  if (!editable(product)) throw new ApiError(409, "product_locked");
  const photoId = c.req.param("photoId");
  if (!z.string().uuid().safeParse(photoId).success) throw new ApiError(404, "photo_not_found");
  const rows = await c.var.db.execute<{ key: string }>(sql`DELETE FROM shop_product_photos WHERE id = ${photoId} AND product_id = ${product.id}
    RETURNING object_key AS key`);
  if (!rows[0]) throw new ApiError(404, "photo_not_found");
  await deleteObject(c.env, c.var.db, rows[0].key);
  return c.json({ ok: true });
});

/** What is still missing before the device can be sent for review. */
export async function missingForReview(db: Database, proId: string, p: ProductRow) {
  const missing: string[] = [];
  for (const f of fieldsFor(p.category)) {
    if (f.in[p.category] === "required" && (p.specs[f.key] === undefined || p.specs[f.key] === "")) missing.push(`spec:${f.key}`);
  }
  if (p.category !== "accessory" && !p.serialNumber) missing.push("serial");
  if (!p.newSealedConfirmed) missing.push("new_sealed");
  const kinds = (await db.execute<{ kind: string }>(sql`SELECT kind FROM shop_product_photos WHERE product_id = ${p.id}`)).map((r) => r.kind);
  for (const k of REQUIRED_PHOTOS) if (!kinds.includes(k)) missing.push(`photo:${k}`);
  const seller = await db.execute(sql`SELECT 1 FROM shop_sellers WHERE pro_id = ${proId}`);
  if (!seller.length) missing.push("seller_terms");
  return missing;
}

myShopRoutes.post("/products/:id/submit", async (c) => {
  const { pro, product } = await ownProduct(c);
  if (!editable(product)) throw new ApiError(409, "already_" + product.status);
  const missing = await missingForReview(c.var.db, pro.id, product);
  if (missing.length) return c.json({ error: "product_incomplete", missing }, 422);
  await c.var.db.execute(sql`UPDATE shop_products SET status = 'pending', submitted_at = now(), review_note = NULL, updated_at = now()
    WHERE id = ${product.id}`);
  return c.json({ ok: true, status: "pending" });
});

/** Takes the device off the shop so its sheet can be changed; it must be reviewed again. */
myShopRoutes.post("/products/:id/withdraw", async (c) => {
  const { product } = await ownProduct(c);
  if (product.status === "draft") return c.json({ ok: true, status: "draft" });
  await c.var.db.execute(sql`UPDATE shop_products SET status = 'draft', updated_at = now() WHERE id = ${product.id}`);
  return c.json({ ok: true, status: "draft" });
});

myShopRoutes.delete("/products/:id", async (c) => {
  const { product } = await ownProduct(c);
  const used = await c.var.db.execute(sql`SELECT 1 FROM shop_orders WHERE product_id = ${product.id} LIMIT 1`);
  if (used.length) throw new ApiError(409, "product_in_use");
  const keys = await c.var.db.execute<{ key: string }>(sql`SELECT object_key AS key FROM shop_product_photos WHERE product_id = ${product.id}`);
  await c.var.db.execute(sql`DELETE FROM shop_products WHERE id = ${product.id}`);
  for (const k of keys) await deleteObject(c.env, c.var.db, k.key);
  return c.json({ ok: true });
});

/* ---------------- Seller: orders received ---------------- */

async function sellerOrder(c: Ctx) {
  const { pro } = await ownProfile(c);
  const id = c.req.param("id") ?? "";
  if (!z.string().uuid().safeParse(id).success) throw new ApiError(404, "order_not_found");
  const rows = await c.var.db.execute<{ id: string; status: string; productId: string; quantity: number; clientId: string; name: string }>(sql`
    SELECT o.id, o.status, o.product_id AS "productId", o.quantity, o.client_id AS "clientId", b.name || ' ' || p.model AS name
    FROM shop_orders o JOIN shop_products p ON p.id = o.product_id JOIN shop_brands b ON b.code = p.brand_code
    WHERE o.id = ${id} AND o.pro_id = ${pro.id}`);
  if (!rows[0]) throw new ApiError(404, "order_not_found");
  return rows[0];
}

/** Accepting reserves the units: the stock goes down at once. */
myShopRoutes.post("/orders/:id/accept", async (c) => {
  const order = await sellerOrder(c);
  if (order.status !== "pending") throw new ApiError(409, "order_not_pending");
  const ok = await c.var.db.transaction(async (tx) => {
    const stock = await tx.execute(sql`UPDATE shop_products SET stock = stock - ${order.quantity}, updated_at = now()
      WHERE id = ${order.productId} AND stock >= ${order.quantity} RETURNING id`);
    if (!stock[0]) return false;
    const upd = await tx.execute(sql`UPDATE shop_orders SET status = 'accepted', accepted_at = now(), updated_at = now()
      WHERE id = ${order.id} AND status = 'pending' RETURNING id`);
    if (!upd[0]) throw new ApiError(409, "order_not_pending");
    return true;
  });
  if (!ok) throw new ApiError(409, "out_of_stock");
  await notify(c.var.db, order.clientId, "shop.order_accepted", { fr: `Commande acceptée : ${order.name}`, en: `Order accepted: ${order.name}` },
    { fr: "Le vendeur prépare votre appareil.", en: "The seller is preparing your device." }, "/boutique/commandes");
  return c.json({ ok: true });
});

myShopRoutes.post("/orders/:id/refuse", async (c) => {
  const order = await sellerOrder(c);
  const { reason } = await parseBody(c, z.object({ reason: z.string().trim().min(3).max(1000) }));
  const rows = await c.var.db.execute(sql`UPDATE shop_orders SET status = 'refused', refusal_reason = ${reason}, updated_at = now()
    WHERE id = ${order.id} AND status = 'pending' RETURNING id`);
  if (!rows[0]) throw new ApiError(409, "order_not_pending");
  await notify(c.var.db, order.clientId, "shop.order_refused", { fr: `Commande refusée : ${order.name}`, en: `Order declined: ${order.name}` },
    { fr: reason, en: reason }, "/boutique/commandes");
  return c.json({ ok: true });
});

myShopRoutes.post("/orders/:id/handed-over", async (c) => {
  const order = await sellerOrder(c);
  const rows = await c.var.db.execute(sql`UPDATE shop_orders SET status = 'handed_over', handed_over_at = now(), updated_at = now()
    WHERE id = ${order.id} AND status = 'accepted' RETURNING id`);
  if (!rows[0]) throw new ApiError(409, "order_not_accepted");
  await notify(c.var.db, order.clientId, "shop.order_handed_over", { fr: `Appareil remis : ${order.name}`, en: `Device handed over: ${order.name}` },
    { fr: "Confirmez la réception pour démarrer votre garantie.", en: "Confirm receipt to start your warranty." }, "/boutique/commandes");
  return c.json({ ok: true });
});

/* ------------------------------------------------------------------ */
/* Administration (/api/v1/admin/shop)                                 */
/* ------------------------------------------------------------------ */

adminShopRoutes.use(async (c, next) => {
  const user = requireUser(c);
  if (!user.adminRole) throw new ApiError(403, "forbidden");
  await next();
});

adminShopRoutes.get("/products", async (c) => {
  requirePermission(c, "pros.verify");
  const { status } = parseQuery(c, z.object({ status: z.enum(["pending", "approved", "rejected", "draft"]).default("pending") }));
  const rows = await c.var.db.execute(sql`
    SELECT p.id, p.category, b.name AS brand, p.model, p.status, p.submitted_at AS "submittedAt", p.price_minor::float8 AS "priceMinor",
           p.currency_code AS currency, p.warranty_months AS "warrantyMonths", p.stock,
           pp.display_name AS "sellerName", pp.slug AS "sellerSlug", ci.name AS city, co.name_fr AS country,
           (SELECT count(*)::int FROM shop_product_photos ph WHERE ph.product_id = p.id) AS photos
    ${productFrom}
    WHERE p.status = ${status}
    ORDER BY coalesce(p.submitted_at, p.updated_at) ${status === "pending" ? sql`ASC` : sql`DESC`} LIMIT 200`);
  return c.json({ products: rows });
});

adminShopRoutes.get("/products/:id", async (c) => {
  requirePermission(c, "pros.verify");
  const id = c.req.param("id");
  if (!z.string().uuid().safeParse(id).success) throw new ApiError(404, "product_not_found");
  const db = c.var.db;
  const rows = await db.execute(sql`
    SELECT p.id, p.category, p.brand_code AS "brandCode", b.name AS brand, p.model, p.specs, p.box_contents AS "boxContents",
           p.description, p.serial_number AS "serialNumber", p.warranty_months AS "warrantyMonths", p.warranty_type AS "warrantyType",
           p.warranty_terms AS "warrantyTerms", p.price_minor::float8 AS "priceMinor", p.currency_code AS currency, p.stock,
           p.new_sealed_confirmed AS "newSealedConfirmed", p.status, p.submitted_at AS "submittedAt", p.review_note AS "reviewNote",
           pp.id AS "proId", pp.display_name AS "sellerName", pp.slug AS "sellerSlug", pp.verification_status AS "sellerVerification",
           pp.workshop_address AS "shopAddress", ci.name AS city, co.name_fr AS country,
           u.first_name || ' ' || u.last_name AS "ownerName", u.email, u.phone,
           (SELECT coalesce(json_agg(json_build_object('id', ph.id, 'kind', ph.kind, 'objectKey', ph.object_key, 'whiteScore', ph.white_score,
              'width', ph.width, 'height', ph.height) ORDER BY ph.sort_order, ph.created_at), '[]'::json)
              FROM shop_product_photos ph WHERE ph.product_id = p.id) AS photos,
           (SELECT count(*)::int FROM shop_products x WHERE x.serial_number = p.serial_number AND x.id <> p.id) AS "serialDuplicates"
    ${productFrom}
    WHERE p.id = ${id}`);
  const product = rows[0] as (Record<string, unknown> & { proId: string }) | undefined;
  if (!product) throw new ApiError(404, "product_not_found");
  const missing = await missingForReview(db, product.proId, product as unknown as ProductRow);
  return c.json({ product, seller: await sellerTerms(db, product.proId), missing });
});

/** Approve or refuse a device waiting for review; an approved device can also be taken down with a reason. */
adminShopRoutes.post("/products/:id/decision", async (c) => {
  const actor = requirePermission(c, "pros.verify");
  const id = c.req.param("id");
  if (!z.string().uuid().safeParse(id).success) throw new ApiError(404, "product_not_found");
  const { decision, note } = await parseBody(c, z.object({ decision: z.enum(["approved", "rejected"]), note: z.string().trim().max(1000).optional() }));
  if (decision === "rejected" && !note) throw new ApiError(422, "reason_required");
  const db = c.var.db;
  const from = decision === "approved" ? sql`p.status = 'pending'` : sql`p.status IN ('pending', 'approved')`;
  const rows = await db.execute<{ proId: string; userId: string; name: string }>(sql`
    UPDATE shop_products p SET status = ${decision}::verification_status, reviewed_by = ${actor.id}, reviewed_at = now(),
      review_note = ${note || null}, updated_at = now()
    FROM pro_profiles pp, shop_brands b
    WHERE p.id = ${id} AND ${from} AND pp.id = p.pro_id AND b.code = p.brand_code
    RETURNING pp.id AS "proId", pp.user_id AS "userId", b.name || ' ' || p.model AS name`);
  const product = rows[0];
  if (!product) throw new ApiError(409, "not_pending");
  if (decision === "approved") {
    // The seller now also appears under "New phones and computers for sale" in the general search.
    await db.execute(sql`INSERT INTO pro_trades (pro_id, trade_id, is_primary)
      SELECT ${product.proId}, t.id, NOT EXISTS (SELECT 1 FROM pro_trades x WHERE x.pro_id = ${product.proId})
      FROM trades t WHERE t.slug = 'vente-appareils-neufs'
      ON CONFLICT DO NOTHING`);
  }
  await notify(db, product.userId, "shop.product_" + decision,
    decision === "approved"
      ? { fr: `Appareil validé : ${product.name}`, en: `Device approved: ${product.name}` }
      : { fr: `Appareil refusé : ${product.name}`, en: `Device declined: ${product.name}` },
    decision === "approved"
      ? { fr: "Il est maintenant visible dans la boutique NOHIVO.", en: "It is now visible in the NOHIVO shop." }
      : { fr: note!, en: note! },
    "/pro/boutique");
  await audit(c, "shop_product." + decision, "shop_product", id, { note });
  return c.json({ ok: true });
});

adminShopRoutes.get("/brands", async (c) => {
  requirePermission(c, "catalog.manage");
  const rows = await c.var.db.execute(sql`SELECT code, name, sort_order AS "sortOrder", active,
    (SELECT count(*)::int FROM shop_products p WHERE p.brand_code = b.code AND p.status = 'approved') AS products
    FROM shop_brands b ORDER BY sort_order, name`);
  return c.json({ brands: rows });
});

const brandSchema = z.object({
  name: z.string().trim().min(2).max(80),
  sortOrder: z.number().int().min(0).max(10000).default(100),
  active: z.boolean().default(true),
});

adminShopRoutes.post("/brands", async (c) => {
  requirePermission(c, "catalog.manage");
  const input = await parseBody(c, brandSchema);
  const code = input.name.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40);
  if (code.length < 2) throw new ApiError(422, "brand_invalid");
  const rows = await c.var.db.execute(sql`INSERT INTO shop_brands (code, name, sort_order, active)
    VALUES (${code}, ${input.name}, ${input.sortOrder}, ${input.active}) ON CONFLICT (code) DO NOTHING RETURNING code`);
  if (!rows[0]) throw new ApiError(409, "brand_exists");
  await audit(c, "shop_brand.created", "shop_brand", code, input);
  return c.json({ brand: { code } }, 201);
});

adminShopRoutes.patch("/brands/:code", async (c) => {
  requirePermission(c, "catalog.manage");
  const input = await parseBody(c, brandSchema);
  const code = c.req.param("code");
  const rows = await c.var.db.execute(sql`UPDATE shop_brands SET name = ${input.name}, sort_order = ${input.sortOrder}, active = ${input.active}
    WHERE code = ${code} RETURNING code`);
  if (!rows[0]) throw new ApiError(404, "brand_not_found");
  await audit(c, "shop_brand.updated", "shop_brand", code, input);
  return c.json({ ok: true });
});
