import { Hono } from "hono";
import { sql } from "drizzle-orm";
import { z } from "zod";
import type { AppEnv } from "../env";
import { ApiError, parseQuery } from "../lib/http";

export const referenceRoutes = new Hono<AppEnv>();

const langQuery = z.object({ lang: z.enum(["fr", "en"]).optional() });

function pickLang(c: { var: AppEnv["Variables"] }, lang?: string): "fr" | "en" {
  if (lang === "fr" || lang === "en") return lang;
  return c.var.user?.language === "en" ? "en" : "fr";
}

/** Map settings for the browser: the Google Maps key when one is set (restricted to the site in Google Cloud). */
referenceRoutes.get("/maps", (c) => c.json({ googleMapsKey: c.env.GOOGLE_MAPS_BROWSER_KEY?.trim() || null }));

referenceRoutes.get("/countries", async (c) => {
  const { lang } = parseQuery(c, langQuery);
  const l = pickLang(c, lang);
  const rows = await c.var.db.execute(sql`
    SELECT c.code, CASE WHEN ${l} = 'en' THEN c.name_en ELSE c.name_fr END AS name,
           c.phone_prefix AS "phonePrefix", c.currency_code AS "currencyCode", c.default_language AS "defaultLanguage",
           c.timezone, c.launched, c.payment_methods AS "paymentMethods"
    FROM countries c WHERE c.active
    ORDER BY c.launched DESC, name`);
  c.header("Cache-Control", "public, max-age=300");
  return c.json({ countries: rows });
});

referenceRoutes.get("/countries/:code/cities", async (c) => {
  const code = c.req.param("code").toUpperCase();
  if (!/^[A-Z]{2}$/.test(code)) throw new ApiError(400, "invalid_country");
  const rows = await c.var.db.execute(sql`
    SELECT ci.id, ci.name, ci.slug, ci.timezone, ST_Y(ci.location::geometry) AS lat, ST_X(ci.location::geometry) AS lng,
           (ci.launched AND co.launched) AS launched
    FROM cities ci JOIN countries co ON co.code = ci.country_code
    WHERE ci.country_code = ${code} AND ci.active ORDER BY ci.launched DESC, ci.name`);
  c.header("Cache-Control", "public, max-age=300");
  return c.json({ cities: rows });
});

/** Nearest active city to a position, used after browser geolocation. */
referenceRoutes.get("/cities/nearest", async (c) => {
  const { lat, lng } = parseQuery(
    c,
    z.object({ lat: z.coerce.number().min(-90).max(90), lng: z.coerce.number().min(-180).max(180) }),
  );
  const rows = await c.var.db.execute(sql`
    SELECT ci.id, ci.name, ci.slug, ci.country_code AS "countryCode",
           round((ST_Distance(ci.location, ST_SetSRID(ST_MakePoint(${lng}, ${lat}), 4326)::geography) / 1000)::numeric, 1) AS "distanceKm"
    FROM cities ci JOIN countries co ON co.code = ci.country_code
    WHERE ci.active AND co.active
    ORDER BY ci.location <-> ST_SetSRID(ST_MakePoint(${lng}, ${lat}), 4326)::geography
    LIMIT 1`);
  return c.json({ city: rows[0] ?? null });
});

referenceRoutes.get("/languages", async (c) => {
  const rows = await c.var.db.execute(sql`SELECT code, name, native_name AS "nativeName" FROM languages WHERE active ORDER BY code`);
  return c.json({ languages: rows });
});

referenceRoutes.get("/currencies", async (c) => {
  const rows = await c.var.db.execute(sql`
    SELECT cu.code, cu.name, cu.symbol, cu.minor_units AS "minorUnits", er.rate AS "rateFromEur", er.fetched_at AS "rateUpdatedAt"
    FROM currencies cu
    LEFT JOIN exchange_rates er ON er.base = 'EUR' AND er.quote = cu.code
    WHERE cu.active ORDER BY cu.code`);
  return c.json({ currencies: rows });
});

/**
 * Full catalogue: active categories with their active trades. One list feeds WORKERS and HOME SERVICES (Romaric, 2026-12-22):
 * `module` keeps one of the two. Families (parent categories) carry no trades; each category gives its family's name.
 */
referenceRoutes.get("/catalog", async (c) => {
  const { lang, module } = parseQuery(c, langQuery.extend({ module: z.enum(["workers", "home"]).optional() }));
  const l = pickLang(c, lang);
  const rows = await c.var.db.execute(sql`
    SELECT cat.id, cat.slug, cat.icon, coalesce(ct.name, ctf.name) AS name, cat.module,
      fam.slug AS "familySlug", coalesce(ft.name, ftf.name) AS "familyName",
      coalesce((
        SELECT json_agg(json_build_object('id', t.id, 'slug', t.slug, 'name', coalesce(tt.name, ttf.name), 'childCare', t.child_care,
            'skills', t.skills, 'requiredDocuments', t.required_documents) ORDER BY t.sort_order)
        FROM trades t
        LEFT JOIN trade_translations tt ON tt.trade_id = t.id AND tt.language = ${l}
        LEFT JOIN trade_translations ttf ON ttf.trade_id = t.id AND ttf.language = 'fr'
        WHERE t.category_id = cat.id AND t.active
      ), '[]'::json) AS trades
    FROM categories cat
    LEFT JOIN categories fam ON fam.id = cat.parent_id
    LEFT JOIN category_translations ct ON ct.category_id = cat.id AND ct.language = ${l}
    LEFT JOIN category_translations ctf ON ctf.category_id = cat.id AND ctf.language = 'fr'
    LEFT JOIN category_translations ft ON ft.category_id = fam.id AND ft.language = ${l}
    LEFT JOIN category_translations ftf ON ftf.category_id = fam.id AND ftf.language = 'fr'
    WHERE cat.active AND (fam.id IS NULL OR fam.active)
      AND NOT EXISTS (SELECT 1 FROM categories ch WHERE ch.parent_id = cat.id)
      AND EXISTS (SELECT 1 FROM trades t WHERE t.category_id = cat.id AND t.active)
      ${module ? sql`AND cat.module = ${module}` : sql``}
    ORDER BY coalesce(fam.sort_order, cat.sort_order), cat.sort_order`);
  c.header("Cache-Control", "public, max-age=120");
  return c.json({ categories: rows });
});

/** Trade suggestions for the search bar. */
referenceRoutes.get("/trades/suggest", async (c) => {
  const { q, lang } = parseQuery(c, z.object({ q: z.string().trim().min(1).max(80), lang: z.enum(["fr", "en"]).optional() }));
  const l = pickLang(c, lang);
  const term = `%${q}%`;
  const rows = await c.var.db.execute(sql`
    SELECT t.id, t.slug, tt.name, cat.slug AS "categorySlug", cat.module
    FROM trade_translations tt
    JOIN trades t ON t.id = tt.trade_id AND t.active
    JOIN categories cat ON cat.id = t.category_id AND cat.active
    WHERE tt.language = ${l}
      AND (unaccent(tt.name) ILIKE unaccent(${term})
           OR unaccent(coalesce(tt.keywords, '')) ILIKE unaccent(${term})
           OR similarity(unaccent(tt.name), unaccent(${q})) > 0.3)
    ORDER BY similarity(unaccent(tt.name), unaccent(${q})) DESC, tt.name
    LIMIT 8`);
  return c.json({ trades: rows });
});
