import { Hono } from "hono";
import { sql } from "drizzle-orm";
import { z } from "zod";
import type { AppEnv } from "../env";
import { ApiError, parseBody, parseQuery, slugify } from "../lib/http";
import { requirePermission, requireUser } from "../lib/session";
import { notify } from "../lib/notify";
import { audit } from "../lib/audit";
import { requireLaunchedCity } from "../lib/launch";
import { callNextWave, cityPoint, nearestCity, quoteMission, runDueMissions, type MissionMode } from "../lib/missions";

/**
 * NOHIVO WORKERS missions (Romaric, 2026-12-22). The client: price, order, follow, cancel. The Workers called: see the
 * mission, accept it (the first one wins). Once accepted the mission is an ordinary booking (/demandes/:id): writing and
 * calling in NOHIVO, the route, "Je pars en route", "Je suis arrivé", end of the job and payment by Mobile Money or wallet.
 */
export const missionRoutes = new Hono<AppEnv>();

const point = { lat: z.number().min(-90).max(90).optional(), lng: z.number().min(-180).max(180).optional() };
const quoteSchema = z.object({ tradeId: z.string().uuid(), mode: z.enum(["at_home", "at_workshop"]), ...point });

/** Where the job is priced from: the client's position, else the centre of the client's city. */
async function placeOf(c: Parameters<typeof requireUser>[0], input: { lat?: number; lng?: number }) {
  const user = requireUser(c);
  const db = c.var.db;
  if (input.lat != null && input.lng != null) {
    const city = await nearestCity(db, input.lat, input.lng);
    if (!city) throw new ApiError(422, "city_invalid");
    return { lat: input.lat, lng: input.lng, cityId: city.id, shared: true };
  }
  const city = user.cityId ? await cityPoint(db, user.cityId) : null;
  if (!city) throw new ApiError(422, "position_required");
  return { lat: city.lat, lng: city.lng, cityId: city.id, shared: false };
}

const lang = (c: Parameters<typeof requireUser>[0]) => (requireUser(c).language === "en" ? "en" : "fr") as "fr" | "en";

/** Price of a service at home or at the workshop, travel included, before ordering. */
missionRoutes.post("/missions/quote", async (c) => {
  const user = requireUser(c);
  const input = await parseBody(c, quoteSchema);
  const place = await placeOf(c, input);
  const quote = await quoteMission(c.var.db, { tradeId: input.tradeId, mode: input.mode, ...place, clientId: user.id, lang: lang(c) });
  if (!quote) throw new ApiError(404, "trade_not_found");
  return c.json({ quote, positionShared: place.shared });
});

const createSchema = quoteSchema.extend({
  address: z.string().trim().max(255).optional(),
  description: z.string().trim().max(2000).optional(),
  /** The price the client saw: if it changed meanwhile, the new one is shown before anything is ordered. */
  priceMinor: z.number().int().positive(),
});

/** The client orders: the nearest Workers are called at once. */
missionRoutes.post("/missions", async (c) => {
  const user = requireUser(c);
  const input = await parseBody(c, createSchema);
  const db = c.var.db;
  if (input.mode === "at_home" && !input.address) throw new ApiError(422, "address_required");
  const place = await placeOf(c, input);
  await requireLaunchedCity(db, place.cityId);
  const quote = await quoteMission(db, { tradeId: input.tradeId, mode: input.mode, ...place, clientId: user.id, lang: lang(c) });
  if (!quote) throw new ApiError(404, "trade_not_found");
  if (quote.priceMinor == null) throw new ApiError(409, "mission_price_not_set");
  if (!quote.available) throw new ApiError(409, "no_workers_available");
  if (quote.priceMinor !== input.priceMinor) return c.json({ error: "price_changed", quote }, 409);
  const [open] = (await db.execute(sql`SELECT count(*)::int AS n FROM service_requests
    WHERE client_id = ${user.id} AND dispatch AND status = 'open' AND pro_id IS NULL`)) as unknown as { n: number }[];
  if (Number(open.n) >= 3) throw new ApiError(429, "too_many_missions");
  const [recent] = (await db.execute(sql`SELECT count(*)::int AS n FROM service_requests
    WHERE client_id = ${user.id} AND created_at > now() - interval '1 day'`)) as unknown as { n: number }[];
  if (Number(recent.n) >= 10) throw new ApiError(429, "too_many_service_requests");
  const [row] = (await db.execute(sql`
    INSERT INTO service_requests (client_id, trade_id, pro_id, city_id, location, address, title, description, client_lat, client_lng,
                                  dispatch, base_minor, travel_minor, travel_km, price_minor, currency_code)
    VALUES (${user.id}, ${input.tradeId}, NULL, ${place.cityId}, ${input.mode}, ${input.mode === "at_home" ? input.address! : null},
            ${quote.tradeName.slice(0, 160)}, ${input.description || quote.tradeName}, ${place.lat}, ${place.lng},
            true, ${quote.baseMinor}, ${quote.travelMinor}, ${quote.travelKm}, ${quote.priceMinor}, ${quote.currency})
    RETURNING id`)) as unknown as { id: string }[];
  await db.execute(sql`INSERT INTO user_roles (user_id, role) VALUES (${user.id}, 'client') ON CONFLICT DO NOTHING`);
  await callNextWave(db, c.env, row.id);
  return c.json({ mission: { id: row.id } }, 201);
});

async function clientMission(c: Parameters<typeof requireUser>[0], id: string) {
  const user = requireUser(c);
  if (!z.string().uuid().safeParse(id).success) throw new ApiError(404, "mission_not_found");
  const [m] = (await c.var.db.execute(sql`
    SELECT r.id, r.status, r.location AS mode, r.address, r.title AS trade, r.price_minor::float8 AS "priceMinor",
           r.base_minor::float8 AS "baseMinor", r.travel_minor::float8 AS "travelMinor", r.travel_km::float8 AS "travelKm",
           r.currency_code AS currency, r.created_at AS "createdAt", r.pro_id AS "proId", r.wave,
           (SELECT count(*)::int FROM mission_alerts a WHERE a.request_id = r.id) AS called,
           pp.display_name AS "proName"
    FROM service_requests r LEFT JOIN pro_profiles pp ON pp.id = r.pro_id
    WHERE r.id = ${id} AND r.client_id = ${user.id} AND r.dispatch`)) as unknown as Record<string, unknown>[];
  if (!m) throw new ApiError(404, "mission_not_found");
  return m;
}

/** The client follows the mission; looking at it also calls the next wave when it is due. */
missionRoutes.get("/missions/:id", async (c) => {
  await clientMission(c, c.req.param("id"));
  await runDueMissions(c.var.db, c.env, c.req.param("id"));
  return c.json({ mission: await clientMission(c, c.req.param("id")) });
});

missionRoutes.post("/missions/:id/cancel", async (c) => {
  const m = await clientMission(c, c.req.param("id"));
  const rows = await c.var.db.execute(sql`UPDATE service_requests SET status = 'cancelled', next_wave_at = NULL, updated_at = now()
    WHERE id = ${m.id as string} AND status = 'open' AND pro_id IS NULL RETURNING id`);
  if (!rows.length) throw new ApiError(409, "mission_not_open");
  return c.json({ ok: true });
});

/* ------------------------------------------------------------------ */
/* The Workers called                                                  */
/* ------------------------------------------------------------------ */

async function ownPro(c: Parameters<typeof requireUser>[0]) {
  const user = requireUser(c);
  const [p] = (await c.var.db.execute(sql`SELECT pp.id, pp.display_name AS name, pp.city_id AS "cityId", ci.country_code AS "countryCode",
      co.currency_code AS currency
    FROM pro_profiles pp JOIN cities ci ON ci.id = pp.city_id JOIN countries co ON co.code = ci.country_code
    WHERE pp.user_id = ${user.id}`)) as unknown as { id: string; name: string; cityId: string; countryCode: string; currency: string }[];
  if (!p) throw new ApiError(404, "pro_profile_missing");
  return { user, pro: p };
}

const offerFields = sql`r.id, r.title AS trade, r.location AS mode, r.price_minor::float8 AS "priceMinor", r.currency_code AS currency,
  r.created_at AS "createdAt", a.distance_km::float8 AS "distanceKm", ci.name AS city,
  CASE WHEN r.status = 'open' AND r.pro_id IS NULL THEN 'open' WHEN r.pro_id = a.pro_id THEN 'mine'
       WHEN r.pro_id IS NULL THEN 'closed' ELSE 'taken' END AS state`;

/** Missions this Workers was called for and can still accept, the newest first. */
missionRoutes.get("/missions-offers", async (c) => {
  const { pro } = await ownPro(c);
  await runDueMissions(c.var.db, c.env);
  const rows = await c.var.db.execute(sql`SELECT ${offerFields}
    FROM mission_alerts a JOIN service_requests r ON r.id = a.request_id JOIN cities ci ON ci.id = r.city_id
    WHERE a.pro_id = ${pro.id} AND r.status = 'open' AND r.pro_id IS NULL
    ORDER BY a.alerted_at DESC LIMIT 20`);
  return c.json({ offers: rows });
});

/** One mission, for a Workers who was called: the description, but the exact address only once accepted. */
missionRoutes.get("/missions-offers/:id", async (c) => {
  const { pro } = await ownPro(c);
  const id = c.req.param("id");
  if (!z.string().uuid().safeParse(id).success) throw new ApiError(404, "mission_not_found");
  const [m] = await c.var.db.execute(sql`SELECT ${offerFields}, r.description
    FROM mission_alerts a JOIN service_requests r ON r.id = a.request_id JOIN cities ci ON ci.id = r.city_id
    WHERE a.request_id = ${id} AND a.pro_id = ${pro.id}`);
  if (!m) throw new ApiError(404, "mission_not_found");
  return c.json({ offer: m });
});

/** The first Workers who accepts takes the mission at the price the client saw. */
missionRoutes.post("/missions-offers/:id/accept", async (c) => {
  const { user, pro } = await ownPro(c);
  const id = c.req.param("id");
  if (!z.string().uuid().safeParse(id).success) throw new ApiError(404, "mission_not_found");
  const db = c.var.db;
  const [called] = await db.execute(sql`SELECT 1 FROM mission_alerts WHERE request_id = ${id} AND pro_id = ${pro.id}`);
  if (!called) throw new ApiError(404, "mission_not_found");
  const result = await db.transaction(async (tx) => {
    const [r] = (await tx.execute(sql`
      UPDATE service_requests SET pro_id = ${pro.id}, status = 'booked', next_wave_at = NULL, updated_at = now()
      WHERE id = ${id} AND dispatch AND status = 'open' AND pro_id IS NULL
      RETURNING id, client_id AS "clientId", trade_id AS "tradeId", city_id AS "cityId", location, address, title,
                price_minor::float8 AS "priceMinor", currency_code AS currency`)) as unknown as {
        id: string; clientId: string; tradeId: string; cityId: string; location: MissionMode; address: string | null; title: string;
        priceMinor: number; currency: string;
      }[];
    if (!r) return null;
    const [b] = (await tx.execute(sql`
      INSERT INTO bookings (request_id, client_id, pro_id, trade_id, city_id, location, address, scheduled_at, price_minor, currency_code, status)
      VALUES (${r.id}, ${r.clientId}, ${pro.id}, ${r.tradeId}, ${r.cityId}, ${r.location}, ${r.address}, now(), ${r.priceMinor}, ${r.currency}, 'accepted')
      RETURNING id`)) as unknown as { id: string }[];
    await tx.execute(sql`INSERT INTO booking_status_history (booking_id, from_status, to_status, actor_id, note)
      VALUES (${b.id}, NULL, 'accepted', ${user.id}, 'mission')`);
    await tx.execute(sql`UPDATE conversations SET booking_id = ${b.id} WHERE client_id = ${r.clientId} AND pro_id = ${pro.id}`);
    return r;
  });
  if (!result) throw new ApiError(409, "mission_taken");
  await notify(db, result.clientId, "mission.accepted",
    { fr: `${pro.name} a accepté votre mission`, en: `${pro.name} accepted your job` },
    { fr: "Vous pouvez lui écrire ou l'appeler dans NOHIVO.", en: "You can write to or call them in NOHIVO." }, `/demandes/${result.id}`);
  return c.json({ ok: true, requestId: result.id });
});

/* ------------------------------------------------------------------ */
/* Services proposed by Workers                                        */
/* ------------------------------------------------------------------ */

/** Services a Workers proposed (Romaric, 2026-12-22: "S'il ne trouve pas son service, il peut ajouter ..."). */
missionRoutes.get("/me/pro/trade-proposals", async (c) => {
  const { pro } = await ownPro(c);
  const rows = await c.var.db.execute(sql`SELECT id, name, description, amount_minor::float8 AS "amountMinor", currency_code AS currency,
    status, reason, created_at AS "createdAt" FROM trade_proposals WHERE pro_id = ${pro.id} ORDER BY created_at DESC LIMIT 20`);
  return c.json({ proposals: rows, currency: pro.currency });
});

missionRoutes.post("/me/pro/trade-proposals", async (c) => {
  const { pro } = await ownPro(c);
  const input = await parseBody(c, z.object({
    name: z.string().trim().min(3).max(120),
    description: z.string().trim().min(10).max(2000),
    amountMinor: z.number().int().positive().max(1_000_000_000),
  }));
  const db = c.var.db;
  // 1 service at least, 2 at most: a service waiting for the administrator counts as one.
  const [n] = (await db.execute(sql`SELECT
      (SELECT count(*) FROM pro_trades WHERE pro_id = ${pro.id})::int + (SELECT count(*) FROM trade_proposals WHERE pro_id = ${pro.id} AND status = 'pending')::int AS n`)) as unknown as { n: number }[];
  if (Number(n.n) >= 2) throw new ApiError(422, "too_many_trades");
  const [row] = await db.execute(sql`INSERT INTO trade_proposals (pro_id, name, description, amount_minor, currency_code, country_code)
    VALUES (${pro.id}, ${input.name}, ${input.description}, ${input.amountMinor}, ${pro.currency}, ${pro.countryCode}) RETURNING id`);
  return c.json({ proposal: row }, 201);
});

missionRoutes.delete("/me/pro/trade-proposals/:id", async (c) => {
  const { pro } = await ownPro(c);
  const id = c.req.param("id");
  if (!z.string().uuid().safeParse(id).success) throw new ApiError(404, "not_found");
  const rows = await c.var.db.execute(sql`DELETE FROM trade_proposals WHERE id = ${id} AND pro_id = ${pro.id} AND status = 'pending' RETURNING id`);
  if (!rows.length) throw new ApiError(404, "not_found");
  return c.json({ ok: true });
});

/* ------------------------------------------------------------------ */
/* ADMIN                                                               */
/* ------------------------------------------------------------------ */

export const adminMissionRoutes = new Hono<AppEnv>();

/** Per country: the starting price common to every service, the travel price per km and its cap. */
adminMissionRoutes.get("/rates", async (c) => {
  requirePermission(c, "rates.manage");
  const rows = await c.var.db.execute(sql`
    SELECT co.code AS "countryCode", co.name_fr AS country, co.currency_code AS "currencyCode",
           w.base_minor::float8 AS "baseMinor", w.per_km_minor::float8 AS "perKmMinor", w.travel_cap_minor::float8 AS "travelCapMinor",
           (SELECT count(*)::int FROM trade_base_prices t WHERE t.country_code = co.code) AS "tradePrices",
           (SELECT count(*)::int FROM pro_profiles pp JOIN cities ci ON ci.id = pp.city_id WHERE ci.country_code = co.code) AS pros
    FROM countries co LEFT JOIN workers_country_rates w ON w.country_code = co.code
    WHERE w.country_code IS NOT NULL OR co.launched
       OR EXISTS (SELECT 1 FROM pro_profiles pp JOIN cities ci ON ci.id = pp.city_id WHERE ci.country_code = co.code)
    ORDER BY (w.country_code IS NULL), co.name_fr`);
  return c.json({ rates: rows });
});

const money = z.number().int().min(0).max(1_000_000_000);

adminMissionRoutes.put("/rates/:country", async (c) => {
  requirePermission(c, "rates.manage");
  const country = z.string().length(2).toUpperCase().parse(c.req.param("country"));
  const input = await parseBody(c, z.object({ baseMinor: money.positive().nullable(), perKmMinor: money, travelCapMinor: money }));
  const [co] = await c.var.db.execute(sql`SELECT 1 FROM countries WHERE code = ${country}`);
  if (!co) throw new ApiError(404, "country_not_found");
  await c.var.db.execute(sql`
    INSERT INTO workers_country_rates (country_code, base_minor, per_km_minor, travel_cap_minor, updated_by, updated_at)
    VALUES (${country}, ${input.baseMinor}, ${input.perKmMinor}, ${input.travelCapMinor}, ${c.var.user!.id}, now())
    ON CONFLICT (country_code) DO UPDATE SET base_minor = EXCLUDED.base_minor, per_km_minor = EXCLUDED.per_km_minor,
      travel_cap_minor = EXCLUDED.travel_cap_minor, updated_by = EXCLUDED.updated_by, updated_at = now()`);
  await audit(c, "workers.rates_updated", "country", null, { country, ...input });
  return c.json({ ok: true });
});

/** Every active service with its own starting price in a country (empty = the country's starting price). */
adminMissionRoutes.get("/rates/:country/trades", async (c) => {
  requirePermission(c, "rates.manage");
  const country = z.string().length(2).toUpperCase().parse(c.req.param("country"));
  const rows = await c.var.db.execute(sql`
    SELECT t.id, coalesce(tt.name, t.slug) AS name, coalesce(ct.name, '') AS category, p.amount_minor::float8 AS "amountMinor"
    FROM trades t JOIN categories cat ON cat.id = t.category_id
    LEFT JOIN trade_translations tt ON tt.trade_id = t.id AND tt.language = 'fr'
    LEFT JOIN category_translations ct ON ct.category_id = cat.id AND ct.language = 'fr'
    LEFT JOIN trade_base_prices p ON p.trade_id = t.id AND p.country_code = ${country}
    WHERE t.active AND cat.module = 'workers' ORDER BY cat.sort_order, t.sort_order`);
  return c.json({ trades: rows });
});

adminMissionRoutes.put("/rates/:country/trades/:tradeId", async (c) => {
  requirePermission(c, "rates.manage");
  const country = z.string().length(2).toUpperCase().parse(c.req.param("country"));
  const tradeId = z.string().uuid().parse(c.req.param("tradeId"));
  const { amountMinor } = await parseBody(c, z.object({ amountMinor: money.positive().nullable() }));
  const db = c.var.db;
  if (amountMinor == null) {
    await db.execute(sql`DELETE FROM trade_base_prices WHERE trade_id = ${tradeId} AND country_code = ${country}`);
  } else {
    await db.execute(sql`INSERT INTO trade_base_prices (trade_id, country_code, amount_minor, updated_by, updated_at)
      VALUES (${tradeId}, ${country}, ${amountMinor}, ${c.var.user!.id}, now())
      ON CONFLICT (trade_id, country_code) DO UPDATE SET amount_minor = EXCLUDED.amount_minor, updated_by = EXCLUDED.updated_by, updated_at = now()`);
  }
  await audit(c, "workers.trade_price_updated", "trade", tradeId, { country, amountMinor });
  return c.json({ ok: true });
});

/** Services proposed by Workers, waiting ones first. */
adminMissionRoutes.get("/proposals", async (c) => {
  requirePermission(c, "catalog.manage", "pros.verify");
  const { status } = parseQuery(c, z.object({ status: z.enum(["pending", "approved", "rejected"]).default("pending") }));
  const rows = await c.var.db.execute(sql`
    SELECT p.id, p.name, p.description, p.amount_minor::float8 AS "amountMinor", p.currency_code AS currency, p.country_code AS "countryCode",
           p.status, p.reason, p.created_at AS "createdAt", p.decided_at AS "decidedAt",
           pp.id AS "proId", pp.display_name AS "proName", u.member_id AS "memberId", ci.name AS city
    FROM trade_proposals p JOIN pro_profiles pp ON pp.id = p.pro_id JOIN users u ON u.id = pp.user_id JOIN cities ci ON ci.id = pp.city_id
    WHERE p.status = ${status}
    ORDER BY p.created_at ${status === "pending" ? sql`ASC` : sql`DESC`} LIMIT 200`);
  return c.json({ proposals: rows });
});

async function pendingProposal(c: Parameters<typeof requireUser>[0], id: string) {
  if (!z.string().uuid().safeParse(id).success) throw new ApiError(404, "not_found");
  const [p] = (await c.var.db.execute(sql`SELECT p.id, p.name, p.amount_minor::float8 AS "amountMinor", p.country_code AS "countryCode",
      p.pro_id AS "proId", pp.user_id AS "userId"
    FROM trade_proposals p JOIN pro_profiles pp ON pp.id = p.pro_id WHERE p.id = ${id} AND p.status = 'pending'`)) as unknown as
    { id: string; name: string; amountMinor: number; countryCode: string; proId: string; userId: string }[];
  if (!p) throw new ApiError(404, "not_found");
  return p;
}

/** Validated: the service is created for everyone, the Workers gets it, and its starting price in the country is the amount. */
adminMissionRoutes.post("/proposals/:id/approve", async (c) => {
  requirePermission(c, "catalog.manage", "pros.verify");
  const p = await pendingProposal(c, c.req.param("id"));
  const input = await parseBody(c, z.object({
    categoryId: z.string().uuid(),
    nameFr: z.string().trim().min(3).max(120),
    nameEn: z.string().trim().min(2).max(120).optional(),
    amountMinor: money.positive(),
  }));
  const db = c.var.db;
  const tradeId = await db.transaction(async (tx) => {
    // A WORKERS category (not a family): the service is a WORKERS trade (one list of trades, Romaric 2026-12-22).
    const [cat] = await tx.execute(sql`SELECT 1 FROM categories k WHERE k.id = ${input.categoryId} AND k.module = 'workers'
      AND NOT EXISTS (SELECT 1 FROM categories ch WHERE ch.parent_id = k.id)`);
    if (!cat) throw new ApiError(422, "category_invalid");
    const [same] = (await tx.execute(sql`SELECT trade_id AS id FROM trade_translations WHERE language = 'fr' AND lower(name) = lower(${input.nameFr}) LIMIT 1`)) as unknown as { id: string }[];
    let id = same?.id;
    if (!id) {
      const [t] = (await tx.execute(sql`INSERT INTO trades (category_id, slug, sort_order)
        VALUES (${input.categoryId}, ${slugify(input.nameFr)}, (SELECT coalesce(max(sort_order), 0) + 1 FROM trades WHERE category_id = ${input.categoryId}))
        ON CONFLICT (slug) DO NOTHING RETURNING id`)) as unknown as { id: string }[];
      if (!t) throw new ApiError(409, "slug_taken");
      id = t.id;
      await tx.execute(sql`INSERT INTO trade_translations (trade_id, language, name) VALUES (${id}, 'fr', ${input.nameFr}), (${id}, 'en', ${input.nameEn || input.nameFr})`);
    }
    await tx.execute(sql`INSERT INTO trade_base_prices (trade_id, country_code, amount_minor, updated_by)
      VALUES (${id}, ${p.countryCode}, ${input.amountMinor}, ${c.var.user!.id}) ON CONFLICT (trade_id, country_code) DO NOTHING`);
    await tx.execute(sql`INSERT INTO pro_trades (pro_id, trade_id, is_primary)
      VALUES (${p.proId}, ${id}, NOT EXISTS (SELECT 1 FROM pro_trades WHERE pro_id = ${p.proId})) ON CONFLICT DO NOTHING`);
    await tx.execute(sql`UPDATE trade_proposals SET status = 'approved', trade_id = ${id}, decided_by = ${c.var.user!.id}, decided_at = now()
      WHERE id = ${p.id}`);
    return id;
  });
  await notify(db, p.userId, "trade_proposal.approved", { fr: `Service validé : ${input.nameFr}`, en: `Service approved: ${input.nameEn || input.nameFr}` },
    { fr: "Il fait maintenant partie de vos services.", en: "It is now one of your services." }, "/pro/profil");
  await audit(c, "trade_proposal.approved", "trade_proposal", p.id, { tradeId, ...input });
  return c.json({ ok: true, tradeId });
});

adminMissionRoutes.post("/proposals/:id/reject", async (c) => {
  requirePermission(c, "catalog.manage", "pros.verify");
  const p = await pendingProposal(c, c.req.param("id"));
  const { reason } = await parseBody(c, z.object({ reason: z.string().trim().min(3).max(500) }));
  await c.var.db.execute(sql`UPDATE trade_proposals SET status = 'rejected', reason = ${reason}, decided_by = ${c.var.user!.id}, decided_at = now()
    WHERE id = ${p.id}`);
  await notify(c.var.db, p.userId, "trade_proposal.rejected", { fr: `Service refusé : ${p.name}`, en: `Service declined: ${p.name}` },
    { fr: reason, en: reason }, "/devenir-pro/inscription?etape=metiers");
  await audit(c, "trade_proposal.rejected", "trade_proposal", p.id, { reason });
  return c.json({ ok: true });
});

