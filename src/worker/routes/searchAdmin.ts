import { Hono } from "hono";
import { sql } from "drizzle-orm";
import { z } from "zod";
import type { AppEnv } from "../env";
import { ApiError, parseBody, parseQuery } from "../lib/http";
import { requirePermission } from "../lib/session";
import { audit } from "../lib/audit";
import { normalize } from "../lib/smartQuery";
import { AI_DAILY_LIMIT, forgetShopVocab } from "../lib/smartSearch";
import { cardFrom, visible } from "./storeCatalog";

/**
 * NOHIVO ADMIN > NOHIVO SMART SEARCH: what clients search, what finds nothing, what they open, and what the AI costs.
 * Reading needs stats.read; changing the shop's synonyms needs catalog.manage. Nothing here changes a search result
 * directly: synonyms only help the engine read the phrase.
 */
export const adminSearchRoutes = new Hono<AppEnv>();

/** Workers AI gives 10,000 neurons a day for free; beyond that each 1,000 neurons cost 0.011 USD. */
const FREE_NEURONS_PER_DAY = 10_000;
const USD_PER_1000_NEURONS = 0.011;
const DOMAINS = ["shop", "pro", "place"] as const;

const filters = z.object({
  days: z.coerce.number().int().min(1).max(90).default(7),
  domain: z.enum(["all", ...DOMAINS]).default("all"),
});
const domainSql = (domain: string) => (domain === "all" ? sql`true` : sql`l.domain = ${domain}`);

adminSearchRoutes.get("/overview", async (c) => {
  requirePermission(c, "stats.read");
  const p = parseQuery(c, filters);
  const db = c.var.db;
  const since = sql`now() - make_interval(days => ${p.days})`;
  const [byDomain, today, daily, index] = await Promise.all([
    db.execute(sql`
      SELECT l.domain, count(*)::int AS searches,
             count(DISTINCT l.user_id)::int AS "signedInUsers",
             count(*) FILTER (WHERE l.result_count = 0)::int AS "noResult",
             count(*) FILTER (WHERE l.result_count = 0 AND l.alternative_count > 0)::int AS "onlyAlternatives",
             count(*) FILTER (WHERE l.understood_by = 'ai')::int AS "readByAi",
             count(*) FILTER (WHERE l.understood_by = 'cache')::int AS "readFromCache",
             count(*) FILTER (WHERE l.understood_by = 'classic')::int AS "classicFallback",
             count(*) FILTER (WHERE l.criteria ? '_diag' AND l.criteria->'_diag' ? 'aiError')::int AS "aiErrors",
             coalesce(sum(l.ai_neurons), 0)::float8 AS neurons,
             coalesce(round(avg(l.duration_ms)), 0)::int AS "avgMs",
             coalesce(percentile_disc(0.95) WITHIN GROUP (ORDER BY l.duration_ms), 0)::int AS "p95Ms",
             count(*) FILTER (WHERE EXISTS (SELECT 1 FROM search_clicks k WHERE k.log_id = l.id))::int AS "withClick",
             (SELECT count(*) FROM search_clicks k JOIN search_logs x ON x.id = k.log_id WHERE x.domain = l.domain AND x.created_at > ${since})::int AS clicks
      FROM search_logs l WHERE l.created_at > ${since} AND ${domainSql(p.domain)}
      GROUP BY l.domain ORDER BY l.domain`),
    db.execute<{ readByAi: number; neurons: number }>(sql`
      SELECT count(*) FILTER (WHERE understood_by = 'ai')::int AS "readByAi", coalesce(sum(ai_neurons), 0)::float8 AS neurons
      FROM search_logs WHERE created_at >= date_trunc('day', now())`),
    db.execute(sql`
      SELECT to_char(date_trunc('day', l.created_at), 'YYYY-MM-DD') AS day, count(*)::int AS searches,
             count(*) FILTER (WHERE l.result_count = 0)::int AS "noResult", coalesce(sum(l.ai_neurons), 0)::float8 AS neurons
      FROM search_logs l WHERE l.created_at > ${since} AND ${domainSql(p.domain)}
      GROUP BY 1 ORDER BY 1`),
    db.execute<{ indexed: number; withVector: number; products: number }>(sql`
      SELECT (SELECT count(*) FROM search_documents WHERE domain = 'shop')::int AS indexed,
             (SELECT count(*) FROM search_documents WHERE domain = 'shop' AND embedding IS NOT NULL)::int AS "withVector",
             (SELECT count(*) ${cardFrom} WHERE ${visible})::int AS products`).catch(() => [{ indexed: 0, withVector: 0, products: 0 }]),
  ]);
  const t = today[0] ?? { readByAi: 0, neurons: 0 };
  const total = (byDomain as unknown as { neurons: number }[]).reduce((s, d) => s + d.neurons, 0);
  return c.json({
    days: p.days,
    domains: byDomain,
    daily,
    today: { readByAi: t.readByAi, aiLimit: AI_DAILY_LIMIT, neurons: t.neurons, freeNeurons: FREE_NEURONS_PER_DAY },
    cost: {
      neurons: total,
      // Only what goes beyond the free daily allowance is paid; days are summed one by one.
      paidUsd: (daily as unknown as { neurons: number }[]).reduce((s, d) => s + Math.max(0, d.neurons - FREE_NEURONS_PER_DAY), 0) / 1000 * USD_PER_1000_NEURONS,
      usdPer1000: USD_PER_1000_NEURONS,
    },
    index: index[0],
  });
});

/** The most frequent searches, with how often they find something and are opened. */
adminSearchRoutes.get("/top", async (c) => {
  requirePermission(c, "stats.read");
  const p = parseQuery(c, filters);
  const rows = await c.var.db.execute(sql`
    SELECT l.domain, min(l.query) AS query, l.normalized, count(*)::int AS searches,
           round(avg(l.result_count), 1)::float8 AS "avgResults",
           count(*) FILTER (WHERE l.result_count = 0)::int AS "noResult",
           count(*) FILTER (WHERE EXISTS (SELECT 1 FROM search_clicks k WHERE k.log_id = l.id))::int AS "withClick",
           max(l.created_at) AS "lastAt"
    FROM search_logs l WHERE l.created_at > now() - make_interval(days => ${p.days}) AND ${domainSql(p.domain)}
    GROUP BY l.domain, l.normalized ORDER BY count(*) DESC, max(l.created_at) DESC LIMIT 50`);
  return c.json({ searches: rows });
});

/** Searches that found nothing: what clients want and NOHIVO does not offer yet, or words the engine misreads. */
adminSearchRoutes.get("/no-results", async (c) => {
  requirePermission(c, "stats.read");
  const p = parseQuery(c, filters);
  const rows = await c.var.db.execute(sql`
    SELECT l.domain, min(l.query) AS query, l.normalized, count(*)::int AS searches,
           count(DISTINCT coalesce(l.user_id::text, l.id::text))::int AS people,
           max(l.alternative_count)::int AS alternatives, max(l.created_at) AS "lastAt",
           (array_agg(l.criteria - '_diag' ORDER BY l.created_at DESC))[1] AS criteria
    FROM search_logs l WHERE l.result_count = 0 AND l.created_at > now() - make_interval(days => ${p.days}) AND ${domainSql(p.domain)}
    GROUP BY l.domain, l.normalized ORDER BY count(*) DESC, max(l.created_at) DESC LIMIT 100`);
  return c.json({ searches: rows });
});

/** The last searches one by one, with what was understood and how long it took. */
adminSearchRoutes.get("/recent", async (c) => {
  requirePermission(c, "stats.read");
  const p = parseQuery(c, filters.extend({ page: z.coerce.number().int().min(1).max(100).default(1) }));
  const size = 50;
  const rows = await c.var.db.execute(sql`
    SELECT l.id, l.domain, l.query, l.understood_by AS "by", l.result_count AS results, l.alternative_count AS alternatives,
           l.duration_ms AS ms, l.ai_neurons::float8 AS neurons, l.created_at AS "createdAt", l.user_id IS NOT NULL AS "signedIn",
           l.criteria - '_diag' AS criteria, l.criteria->'_diag'->>'aiError' AS "aiError",
           (SELECT count(*) FROM search_clicks k WHERE k.log_id = l.id)::int AS clicks
    FROM search_logs l WHERE l.created_at > now() - make_interval(days => ${p.days}) AND ${domainSql(p.domain)}
    ORDER BY l.created_at DESC LIMIT ${size} OFFSET ${(p.page - 1) * size}`);
  return c.json({ searches: rows, page: p.page, pageSize: size });
});

/* ---------------- Synonyms (shop) ---------------- */

adminSearchRoutes.get("/synonyms", async (c) => {
  requirePermission(c, "stats.read");
  const rows = await c.var.db.execute(sql`SELECT id, domain, term, expands_to AS "expandsTo", active, created_at AS "createdAt"
    FROM search_synonyms WHERE domain = 'shop' ORDER BY active DESC, term, expands_to`);
  return c.json({ synonyms: rows });
});

adminSearchRoutes.post("/synonyms", async (c) => {
  requirePermission(c, "catalog.manage");
  const b = await parseBody(c, z.object({ term: z.string().trim().min(2).max(80), expandsTo: z.string().trim().min(2).max(120) }));
  const term = normalize(b.term);
  const expandsTo = normalize(b.expandsTo);
  if (!term || !expandsTo || term === expandsTo) throw new ApiError(400, "validation_failed");
  const [row] = await c.var.db.execute<{ id: string }>(sql`INSERT INTO search_synonyms (domain, term, expands_to) VALUES ('shop', ${term}, ${expandsTo})
    ON CONFLICT (domain, term, expands_to) DO UPDATE SET active = true RETURNING id`);
  forgetShopVocab();
  await audit(c, "search.synonym.add", "search_synonym", row.id, { term, expandsTo });
  return c.json({ id: row.id, term, expandsTo }, 201);
});

adminSearchRoutes.patch("/synonyms/:id", async (c) => {
  requirePermission(c, "catalog.manage");
  const id = c.req.param("id");
  if (!/^[0-9a-f-]{36}$/i.test(id)) throw new ApiError(404, "not_found");
  const b = await parseBody(c, z.object({ active: z.boolean() }));
  const [row] = await c.var.db.execute<{ term: string }>(sql`UPDATE search_synonyms SET active = ${b.active} WHERE id = ${id} RETURNING term`);
  if (!row) throw new ApiError(404, "not_found");
  forgetShopVocab();
  await audit(c, b.active ? "search.synonym.enable" : "search.synonym.disable", "search_synonym", id, { term: row.term });
  return c.json({ ok: true });
});
