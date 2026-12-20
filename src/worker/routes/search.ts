import { Hono } from "hono";
import { sql } from "drizzle-orm";
import { z } from "zod";
import type { AppEnv } from "../env";
import { ApiError, parseBody, parseQuery } from "../lib/http";
import { normalize, STORAGE_VALUES, RAM_VALUES, type ShopCriteria } from "../lib/smartQuery";
import { embed, indexShop, logSearch, searchShop, understandShop, type ShopHit } from "../lib/smartSearch";
import { cardFrom, cardSelect, visible as visibleAll, zoneFilter, zoneSchema } from "./storeCatalog";
import { embedPhoto, isPhotoDataUri, photoAllowed, readPhoto } from "../lib/smartPhoto";

/**
 * NOHIVO SMART SEARCH, client side of the NOHIVO app. Step 1: the shop (/boutique).
 * The search box sends the phrase; the answer gives the criteria understood (shown as filters the client can
 * remove or change), the products that match, and — only when nothing matches — the closest products with
 * what differs. No chat: the AI only reads the phrase.
 */
export const searchRoutes = new Hono<AppEnv>();

const CRITERIA_KEYS = ["categories", "brand", "model", "minPrice", "maxPrice", "storage", "ram", "color", "size", "inStock"] as const;

const shopSchema = z.object({
  q: z.string().trim().max(200).default(""),
  lang: z.enum(["fr", "en"]).optional(),
  page: z.coerce.number().int().min(1).max(50).default(1),
  // Filters chosen by the client; they replace what was understood from the phrase.
  category: z.string().max(40).regex(/^[a-z0-9-]+$/).optional(),
  brand: z.string().max(40).regex(/^[a-z0-9-]+$/).optional(),
  storage: z.enum(STORAGE_VALUES as [string, ...string[]]).optional(),
  ram: z.enum(RAM_VALUES as [string, ...string[]]).optional(),
  color: z.string().max(40).optional(),
  size: z.coerce.number().min(1).max(100).optional(),
  min: z.coerce.number().min(0).optional(),
  max: z.coerce.number().min(0).optional(),
  inStock: z.enum(["1"]).optional(),
  warranty: z.coerce.number().int().min(12).max(120).optional(),
  shop: z.string().max(140).optional(),
  country: z.string().length(2).optional(),
  sort: z.enum(["new", "price_asc", "price_desc", "popular"]).optional(),
  // Criteria understood from the phrase that the client removed (« brand,maxPrice »).
  ignore: z.string().max(200).optional(),
  // Results while typing (SEARCH): no new AI reading and no journal line for each letter.
  live: z.enum(["1"]).optional(),
});

let lastIndexRun = 0;

searchRoutes.get("/shop", async (c) => {
  const started = Date.now();
  const p = parseQuery(c, shopSchema);
  const lang = p.lang ?? (c.var.user?.language === "en" ? "en" : "fr");
  const db = c.var.db;
  // The client's zone in the Boutique (all, their country, or 10, 25 or 50 km around them).
  const visible = sql`${visibleAll} AND ${zoneFilter(parseQuery(c, zoneSchema))}`;

  // Keeps the index fresh without making the client wait.
  if (Date.now() - lastIndexRun > 10 * 60_000) {
    lastIndexRun = Date.now();
    c.executionCtx.waitUntil(indexShop(c.env, db, 20).catch((e) => console.error("smart search: index failed", e)));
  }

  // The phrase's vector is computed while the phrase is read: both take time, neither waits for the other.
  // Short searches (« iphone 16 ») are found by their words; only phrases need their meaning.
  const words = normalize(p.q).split(" ").filter((w) => w.length > 1).length;
  const queryVector = words >= 3 ? embed(c.env, [`task: search result | query: ${normalize(p.q).slice(0, 200)}`]) : Promise.resolve(null);
  let understood: { criteria: ShopCriteria; corrected: string | null; by: string; neurons: number; error?: string } =
    { criteria: { keywords: [] }, corrected: null, by: "rules", neurons: 0 };
  if (p.q) understood = await understandShop(c.env, db, p.q, { allowAi: !p.live });
  const understoodMs = Date.now() - started;
  const criteria: ShopCriteria = { ...understood.criteria, keywords: [...understood.criteria.keywords] };
  const ignored = new Set((p.ignore ?? "").split(",").map((s) => s.trim()).filter(Boolean));
  for (const k of CRITERIA_KEYS) if (ignored.has(k)) delete criteria[k];
  if (p.category) criteria.categories = [p.category];
  if (p.brand) criteria.brand = p.brand;
  if (p.storage) criteria.storage = p.storage;
  if (p.ram) criteria.ram = p.ram;
  if (p.color) criteria.color = normalize(p.color);
  if (p.size !== undefined) criteria.size = p.size;
  if (p.min !== undefined) criteria.minPrice = p.min;
  if (p.max !== undefined) criteria.maxPrice = p.max;
  if (p.inStock) criteria.inStock = true;

  const overrides = { shop: p.shop, country: p.country, warranty: p.warranty, sort: p.sort };
  let found: { results: ShopHit[]; alternatives: ShopHit[]; more: boolean; neurons: number };
  let fallback = false;
  try {
    found = await searchShop(c.env, db, { text: understood.corrected ?? p.q, criteria, cardSelect, cardFrom, visible, overrides, page: p.page, lang, queryVector });
  } catch (e) {
    // Classic search when the smart search cannot run (index missing, database busy…).
    console.error("smart search failed, classic search used", e);
    fallback = true;
    const like = p.q ? `%${normalize(p.q)}%` : null;
    const rows = await db.execute(sql`SELECT ${cardSelect} ${cardFrom} WHERE ${visible}
      AND (${like}::text IS NULL OR lower(unaccent(p.name || ' ' || p.model || ' ' || b.name)) LIKE ${like})
      ORDER BY p.published_at DESC NULLS LAST LIMIT 25 OFFSET ${(p.page - 1) * 24}`);
    found = { results: rows.slice(0, 24).map((r) => ({ product: r, score: 0, alternative: false, differences: [] })), alternatives: [], more: rows.length > 24, neurons: 0 };
  }

  const logId = p.q && p.page === 1 && !p.live
    ? await logSearch(db, {
      domain: "shop", query: p.q, criteria, by: fallback ? "classic" : understood.by, neurons: understood.neurons + found.neurons,
      results: found.results.length, alternatives: found.alternatives.length, ms: Date.now() - started, userId: c.var.user?.id ?? null,
      diag: { understoodMs, vector: Boolean(await queryVector), ...(understood.error ? { aiError: understood.error } : {}) },
    })
    : null;

  const { keywords: _k, features, ...shown } = criteria;
  return c.json({
    query: p.q,
    corrected: understood.corrected,
    criteria: shown,
    features: features ?? [],
    products: found.results.map((h) => h.product),
    alternatives: found.alternatives.map((h) => ({ ...h.product, differences: h.differences })),
    more: found.more,
    logId,
  });
});

/**
 * Search by photo (step 4): the client takes or picks a photo of a device; the answer has the same shape as
 * /shop, plus what was seen. The photo is only read, never kept: neither the image nor its vector is stored.
 */
searchRoutes.post("/shop/photo", async (c) => {
  const started = Date.now();
  const b = await parseBody(c, z.object({ image: z.string().max(1_400_000), lang: z.enum(["fr", "en"]).optional() }));
  if (!isPhotoDataUri(b.image)) throw new ApiError(422, "photo_invalid");
  if (!c.env.AI) throw new ApiError(503, "photo_search_unavailable");
  const lang = b.lang ?? (c.var.user?.language === "en" ? "en" : "fr");
  const db = c.var.db;
  const visible = sql`${visibleAll} AND ${zoneFilter(parseQuery(c, zoneSchema))}`;
  const allowed = await photoAllowed(db, c.var.user?.id ?? null);
  if (allowed !== "ok") throw new ApiError(429, allowed === "day_limit" ? "photo_search_busy" : "too_many_requests");

  const [read, vector] = await Promise.all([readPhoto(c.env, db, b.image), embedPhoto(c.env, b.image)]);
  const reading = read.reading;
  if (!reading && !vector) throw new ApiError(503, "photo_unreadable");
  if (reading && !reading.product) {
    return c.json({ query: "", photo: { product: false, read: null }, corrected: null, criteria: {}, features: [], products: [], alternatives: [], more: false, logId: null });
  }
  const criteria: ShopCriteria = reading ? { ...reading.criteria, keywords: [...reading.criteria.keywords] } : { keywords: [] };
  const phrase = reading?.phrase ?? "";
  const found = await searchShop(c.env, db, {
    text: phrase, criteria, cardSelect, cardFrom, visible, overrides: {}, page: 1, lang, queryVector: Promise.resolve(vector),
  });
  const logId = await logSearch(db, {
    domain: "shop", query: `photo : ${phrase || "?"}`, criteria: { ...criteria, _photo: true }, by: reading ? "ai" : "rules",
    neurons: (reading?.neurons ?? 0) + (vector?.neurons ?? 0), results: found.results.length, alternatives: found.alternatives.length,
    ms: Date.now() - started, userId: c.var.user?.id ?? null,
    diag: { vector: Boolean(vector), ...(read.error ? { aiError: read.error } : {}) },
  });
  const { keywords: _k, features, ...shown } = criteria;
  return c.json({
    query: phrase,
    photo: { product: true, read: phrase || null },
    corrected: null,
    criteria: shown,
    features: features ?? [],
    products: found.results.map((h) => h.product),
    alternatives: found.alternatives.map((h) => ({ ...h.product, differences: h.differences })),
    more: false,
    logId,
  });
});

/** A click on a result, to measure which searches lead somewhere. */
searchRoutes.post("/click", async (c) => {
  const b = await parseBody(c, z.object({
    logId: z.string().uuid(), refId: z.string().uuid(), position: z.number().int().min(0).max(1000), alternative: z.boolean().default(false),
  }));
  await c.var.db.execute(sql`INSERT INTO search_clicks (log_id, ref_id, position, alternative)
    SELECT ${b.logId}, ${b.refId}, ${b.position}, ${b.alternative} WHERE EXISTS (SELECT 1 FROM search_logs WHERE id = ${b.logId} AND created_at > now() - interval '1 day')`)
    .catch(() => null);
  return c.json({ ok: true });
});

/** Searches that found something, most frequent over the last 30 days. */
searchRoutes.get("/shop/popular", async (c) => {
  const rows = await c.var.db.execute<{ query: string }>(sql`
    SELECT min(query) AS query FROM search_logs
    WHERE domain = 'shop' AND result_count > 0 AND created_at > now() - interval '30 days' AND length(normalized) BETWEEN 2 AND 40 AND NOT criteria ? '_photo'
    GROUP BY normalized HAVING count(DISTINCT coalesce(user_id::text, id::text)) >= 2
    ORDER BY count(*) DESC LIMIT 8`).catch(() => []);
  return c.json({ searches: rows.map((r) => r.query) });
});

/** Suggestions while typing, tolerant of spelling mistakes. */
searchRoutes.get("/shop/suggest", async (c) => {
  const { q, lang } = parseQuery(c, z.object({ q: z.string().trim().min(1).max(60), lang: z.enum(["fr", "en"]).optional() }));
  const n = normalize(q);
  const like = `%${n}%`;
  const db = c.var.db;
  const doc = sql`lower(unaccent(p.name || ' ' || p.model || ' ' || b.name))`;
  const [products, brands, categories, searches] = await Promise.all([
    db.execute(sql`SELECT p.id, p.name, b.name AS brand ${cardFrom} WHERE ${visibleAll}
      AND (${doc} LIKE ${like} OR word_similarity(${n}, ${doc}) >= 0.45)
      ORDER BY (${doc} LIKE ${like}) DESC, word_similarity(${n}, ${doc}) DESC, p.views DESC LIMIT 6`),
    db.execute(sql`SELECT code, name FROM store_brands WHERE active AND code <> 'other'
      AND (lower(name) LIKE ${like} OR similarity(lower(name), ${n}) >= 0.4) ORDER BY similarity(lower(name), ${n}) DESC LIMIT 3`),
    db.execute(sql`SELECT code, ${lang === "en" ? sql`name_en` : sql`name_fr`} AS name FROM store_categories
      WHERE active AND (lower(unaccent(name_fr || ' ' || name_en)) LIKE ${like} OR word_similarity(${n}, lower(unaccent(name_fr || ' ' || name_en))) >= 0.5)
      ORDER BY sort_order LIMIT 4`),
    db.execute<{ query: string }>(sql`SELECT min(query) AS query FROM search_logs
      WHERE domain = 'shop' AND result_count > 0 AND normalized LIKE ${`${n}%`} AND normalized <> ${n} AND created_at > now() - interval '60 days' AND NOT criteria ? '_photo'
      GROUP BY normalized HAVING count(DISTINCT coalesce(user_id::text, id::text)) >= 2 ORDER BY count(*) DESC LIMIT 3`).catch(() => []),
  ]);
  return c.json({ products, brands, categories, searches: searches.map((s) => s.query) });
});
