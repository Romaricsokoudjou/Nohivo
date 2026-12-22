import { deleteObject, putObject } from "../lib/storage";
import { isClientAppRequest } from "../lib/client";
import { Hono } from "hono";
import { and, eq, inArray, sql } from "drizzle-orm";
import { z } from "zod";
import type { AppEnv } from "../env";
import { schema } from "../db/client";
import { ApiError, parseBody, parseQuery, slugify } from "../lib/http";
import { imeiSchema, serialSchema } from "../lib/device";
import { requireUser } from "../lib/session";
import { randomToken } from "../lib/crypto";
import { BUSINESS_KINDS, proFileStatus } from "../lib/proFile";
import { proAccountStatus, proPubliclyVisibleSql } from "../lib/proAccount";
import { proReputation } from "../lib/proReputation";
import { convertMinor } from "../lib/money";
import { applyNameChange, lockNameChanges } from "../lib/nameChanges";
import { logSearch, understandPro } from "../lib/smartSearch";

export const proRoutes = new Hono<AppEnv>();
export const myProRoutes = new Hono<AppEnv>();

/* ------------------------------------------------------------------ */
/* Public search                                                       */
/* ------------------------------------------------------------------ */

const searchSchema = z.object({
  trade: z.string().max(100).optional(), // trade slug
  category: z.string().max(100).optional(), // category slug
  q: z.string().trim().max(80).optional(),
  city: z.string().uuid().optional(),
  lat: z.coerce.number().min(-90).max(90).optional(),
  lng: z.coerce.number().min(-180).max(180).optional(),
  radiusKm: z.coerce.number().min(1).max(200).default(25),
  mode: z.enum(["at_home", "at_workshop"]).optional(),
  verified: z.enum(["1", "0"]).optional(),
  lang: z.enum(["fr", "en"]).optional(),
  page: z.coerce.number().int().min(1).max(50).default(1),
  /** Understood criteria the client removed (« trades,city,mode »). */
  ignore: z.string().max(60).optional(),
  /** 1 = typing in progress: no AI and no journal. */
  live: z.enum(["1"]).optional(),
});

proRoutes.get("/search", async (c) => {
  const p = parseQuery(c, searchSchema);
  const lang = p.lang ?? (c.var.user?.language === "en" ? "en" : "fr");
  const db = c.var.db;
  const pageSize = 20;
  const started = Date.now();

  // NOHIVO SMART SEARCH: the phrase is read (trade, city, at home) when no trade was picked from the list.
  const ignored = new Set((p.ignore ?? "").split(",").filter(Boolean));
  const smart = p.q && !p.trade && !p.category
    ? await understandPro(c.env, db, p.q, { allowAi: p.live !== "1" }).catch((e) => { console.error("smart search (pro)", e); return null; })
    : null;
  const sc = smart?.criteria;
  const smartTrades = sc?.trades && !ignored.has("trades") ? sc.trades : null;
  const smartCity = sc?.cityId && !ignored.has("city") && !p.city ? sc.cityId : null;
  if (sc?.atHome && !ignored.has("mode") && !p.mode) p.mode = "at_home";
  const city = p.city ?? smartCity ?? undefined;

  // Search origin: a city written in the phrase, else an explicit position, otherwise the centre of the chosen city.
  let origin: { lat: number; lng: number } | null = null;
  if (p.lat !== undefined && p.lng !== undefined && !smartCity) origin = { lat: p.lat, lng: p.lng };
  else if (city) {
    const rows = await db.execute<{ lat: number; lng: number }>(
      sql`SELECT ST_Y(location::geometry) AS lat, ST_X(location::geometry) AS lng FROM cities WHERE id = ${city}`,
    );
    if (!rows[0]) throw new ApiError(404, "city_not_found");
    origin = rows[0];
  }
  const point = origin ? sql`ST_SetSRID(ST_MakePoint(${origin.lng}, ${origin.lat}), 4326)::geography` : null;
  const proPoint = sql`coalesce(pp.location, ci.location)`;

  // Only accounts approved by an administrator are shown to clients.
  const filters = [proPubliclyVisibleSql];
  if (p.trade) {
    filters.push(sql`EXISTS (SELECT 1 FROM pro_trades x JOIN trades t ON t.id = x.trade_id WHERE x.pro_id = pp.id AND t.slug = ${p.trade})`);
  }
  if (p.category) {
    filters.push(sql`EXISTS (SELECT 1 FROM pro_trades x JOIN trades t ON t.id = x.trade_id JOIN categories k ON k.id = t.category_id
      WHERE x.pro_id = pp.id AND k.slug = ${p.category})`);
  }
  if (smartTrades) {
    // The trades understood from the phrase, or a pro whose name is the phrase (« Garage Ndokoti »).
    filters.push(sql`(EXISTS (SELECT 1 FROM pro_trades x JOIN trades t ON t.id = x.trade_id WHERE x.pro_id = pp.id AND t.slug IN (${sql.join(smartTrades.map((s) => sql`${s}`), sql`, `)}))
      OR word_similarity(unaccent(lower(${p.q})), unaccent(lower(pp.display_name))) > 0.6)`);
  } else if (p.q) {
    const words = sc?.keywords.length ? sc.keywords.join(" ") : p.q;
    const term = `%${p.q}%`;
    // Written words (with or without accents), or close words for spelling mistakes.
    filters.push(sql`(unaccent(pp.display_name) ILIKE unaccent(${term}) OR unaccent(coalesce(pp.headline, '')) ILIKE unaccent(${term})
      OR word_similarity(unaccent(lower(${words})), unaccent(lower(pp.display_name || ' ' || coalesce(pp.headline, '')))) > 0.45
      OR EXISTS (SELECT 1 FROM pro_trades x JOIN trade_translations tt ON tt.trade_id = x.trade_id
        WHERE x.pro_id = pp.id AND (unaccent(tt.name) ILIKE unaccent(${term}) OR unaccent(coalesce(tt.keywords, '')) ILIKE unaccent(${term})
          OR word_similarity(unaccent(lower(${words})), unaccent(lower(tt.name || ' ' || coalesce(tt.keywords, '')))) > 0.45)))`);
  }
  if (p.mode === "at_home") filters.push(sql`pp.offers_home_service`);
  if (p.mode === "at_workshop") filters.push(sql`pp.offers_workshop_service`);
  if (p.verified === "1") filters.push(sql`pp.verification_status = 'approved'`);
  if (point) {
    const radiusM = p.radiusKm * 1000;
    // In range of the search, or the pro declares the searched city in their travel zone.
    filters.push(sql`(ST_DWithin(${proPoint}, ${point}, greatest(${radiusM}, pp.travel_radius_km * 1000))
      OR EXISTS (SELECT 1 FROM company_branches cb WHERE cb.company_id = pp.company_id AND ST_DWithin(cb.location, ${point}, ${radiusM}))
      ${city ? sql`OR pp.city_id = ${city} OR EXISTS (SELECT 1 FROM pro_service_areas a WHERE a.pro_id = pp.id AND a.city_id = ${city})
        OR EXISTS (SELECT 1 FROM company_branches cb WHERE cb.company_id = pp.company_id AND cb.city_id = ${city})` : sql``})`);
  }
  const where = sql.join(filters, sql` AND `);
  const distance = point ? sql`round((ST_Distance(${proPoint}, ${point}) / 1000)::numeric, 1)` : sql`NULL::numeric`;

  const rows = await db.execute(sql`
    SELECT pp.id, pp.slug, pp.display_name AS "displayName", pp.headline, pp.kind,
           pp.verification_status = 'approved' AS verified, u.blue_badge_at IS NOT NULL AS "blueBadge", u.merit_crown_at IS NOT NULL AS "meritCrown",
           pp.rating_avg::float AS "ratingAvg", pp.rating_count AS "ratingCount", pp.completed_jobs AS "completedJobs",
           pp.offers_home_service AS "offersHome", pp.offers_workshop_service AS "offersWorkshop",
           (pp.boosted_until > now()) AS boosted, (pp.premium_until > now()) AS premium,
           ci.name AS city, u.avatar_key AS "avatarKey",
           ${distance} AS "distanceKm",
           (SELECT json_agg(tt.name ORDER BY x.is_primary DESC, tt.name) FROM pro_trades x
              JOIN trade_translations tt ON tt.trade_id = x.trade_id AND tt.language = ${lang} WHERE x.pro_id = pp.id) AS trades,
           (SELECT json_build_object('amountMinor', pr.amount_minor, 'currency', pr.currency_code, 'unit', pr.unit)
              FROM pro_prices pr WHERE pr.pro_id = pp.id AND pr.amount_minor IS NOT NULL AND pr.hidden_at IS NULL ORDER BY pr.amount_minor LIMIT 1) AS "priceFrom",
           coalesce(pp.banner_key, (SELECT ph.object_key FROM pro_photos ph WHERE ph.pro_id = pp.id ORDER BY ph.sort_order, ph.created_at LIMIT 1)) AS "coverKey",
           count(*) OVER() AS total
    FROM pro_profiles pp
    JOIN users u ON u.id = pp.user_id
    JOIN cities ci ON ci.id = pp.city_id
    WHERE ${where}
    ORDER BY (pp.boosted_until > now()) DESC NULLS LAST,
             (pp.verification_status = 'approved') DESC,
             ${point ? sql`ST_Distance(${proPoint}, ${point}) / 1000 - pp.rating_avg * 2` : sql`-pp.rating_avg`} ASC,
             pp.rating_count DESC
    LIMIT ${pageSize} OFFSET ${(p.page - 1) * pageSize}`);

  const total = rows.length ? Number((rows[0] as { total: string | number }).total) : 0;
  let understood = null;
  let logId: string | null = null;
  if (smart && sc) {
    const names = smartTrades
      ? await db.execute<{ slug: string; name: string }>(sql`SELECT t.slug, tt.name FROM trades t JOIN trade_translations tt ON tt.trade_id = t.id AND tt.language = ${lang}
          WHERE t.slug IN (${sql.join(smartTrades.map((s) => sql`${s}`), sql`, `)})`)
      : [];
    understood = {
      trades: names.map((n) => ({ slug: n.slug, name: n.name })),
      city: smartCity ? { id: smartCity, name: sc.cityName } : null,
      atHome: !!sc.atHome && !ignored.has("mode"),
      corrected: smart.corrected,
      by: smart.by,
    };
    if (p.live !== "1" && p.page === 1) {
      logId = await logSearch(db, {
        domain: "pro", query: p.q!, criteria: sc, by: smart.by, neurons: smart.neurons, results: total, alternatives: 0,
        ms: Date.now() - started, userId: c.var.user?.id ?? null, diag: smart.error ? { aiError: smart.error.slice(0, 300) } : undefined,
      });
    }
  }
  return c.json({
    results: rows.map(({ total: _t, ...r }) => r),
    total,
    page: p.page,
    pageSize,
    origin,
    understood,
    logId,
  });
});

/* ------------------------------------------------------------------ */
/* Public profile                                                      */
/* ------------------------------------------------------------------ */

proRoutes.get("/:slug", async (c) => {
  const slug = c.req.param("slug");
  const lang = c.req.query("lang") === "en" ? "en" : c.req.query("lang") === "fr" ? "fr" : c.var.user?.language === "en" ? "en" : "fr";
  const db = c.var.db;
  const rows = await db.execute(sql`
    SELECT pp.id, pp.slug, pp.display_name AS "displayName", pp.headline, pp.bio, pp.kind,
           pp.years_experience AS "yearsExperience", pp.workshop_address AS "workshopAddress",
           pp.neighborhood, pp.spoken_languages AS "spokenLanguages",
           pp.travel_radius_km AS "travelRadiusKm", pp.offers_home_service AS "offersHome",
           pp.offers_workshop_service AS "offersWorkshop", NULL::text AS "publicPhone",
           pp.verification_status = 'approved' AS verified, pp.verified_at AS "verifiedAt", u.blue_badge_at IS NOT NULL AS "blueBadge", u.merit_crown_at IS NOT NULL AS "meritCrown",
           pp.rating_avg::float AS "ratingAvg", pp.rating_count AS "ratingCount", pp.completed_jobs AS "completedJobs",
           pp.published, ${proPubliclyVisibleSql} AS visible, pp.user_id AS "userId", u.avatar_key AS "avatarKey", pp.banner_key AS "bannerKey", pp.created_at AS "memberSince",
           ci.id AS "cityId", ci.name AS city, co.code AS "countryCode",
           CASE WHEN ${lang} = 'en' THEN co.name_en ELSE co.name_fr END AS country,
           ST_Y(pp.location::geometry) AS lat, ST_X(pp.location::geometry) AS lng,
           comp.name AS "companyName", comp.slug AS "companySlug"
    FROM pro_profiles pp
    JOIN users u ON u.id = pp.user_id
    JOIN cities ci ON ci.id = pp.city_id
    JOIN countries co ON co.code = pp.country_code
    LEFT JOIN companies comp ON comp.id = pp.company_id
    WHERE pp.slug = ${slug} AND u.status = 'active'`);
  const pro = rows[0] as Record<string, unknown> | undefined;
  // The owner can preview the page before approval; clients only see approved accounts.
  if (!pro || (!pro.visible && pro.userId !== c.var.user?.id)) throw new ApiError(404, "pro_not_found");
  delete pro.visible;

  const [trades, areas, availability, prices, photos, reviews, branches] = await Promise.all([
    db.execute(sql`SELECT t.id, t.slug, tt.name, x.is_primary AS "isPrimary" FROM pro_trades x JOIN trades t ON t.id = x.trade_id
      JOIN trade_translations tt ON tt.trade_id = t.id AND tt.language = ${lang} WHERE x.pro_id = ${pro.id} ORDER BY x.is_primary DESC, tt.name`),
    db.execute(sql`SELECT ci.id, ci.name FROM pro_service_areas a JOIN cities ci ON ci.id = a.city_id WHERE a.pro_id = ${pro.id} ORDER BY ci.name`),
    db.execute(sql`SELECT weekday, to_char(start_time, 'HH24:MI') AS "start", to_char(end_time, 'HH24:MI') AS "end"
      FROM pro_availability WHERE pro_id = ${pro.id} ORDER BY weekday, start_time`),
    db.execute(sql`SELECT id, trade_id AS "tradeId", label, unit, amount_minor::float8 AS "amountMinor", currency_code AS currency, description, conditions
      FROM pro_prices WHERE pro_id = ${pro.id} AND hidden_at IS NULL ORDER BY sort_order, created_at`),
    db.execute(sql`SELECT id, object_key AS "objectKey", caption FROM pro_photos WHERE pro_id = ${pro.id} ORDER BY sort_order, created_at`),
    db.execute(sql`SELECT r.id, r.rating, r.comment, r.pro_reply AS "proReply", r.created_at AS "createdAt",
      u.first_name || ' ' || left(u.last_name, 1) || '.' AS author, u.blue_badge_at IS NOT NULL AS "authorBlueBadge"
      FROM reviews r JOIN users u ON u.id = r.client_id WHERE r.pro_id = ${pro.id} AND NOT r.hidden ORDER BY r.created_at DESC LIMIT 20`),
    db.execute(sql`SELECT b.id, b.name, ci.name AS city, b.address, NULL::text AS phone, b.is_workshop AS "isWorkshop",
      ST_Y(b.location::geometry) AS lat, ST_X(b.location::geometry) AS lng
      FROM company_branches b JOIN cities ci ON ci.id = b.city_id JOIN pro_profiles pp ON pp.company_id = b.company_id
      WHERE pp.id = ${pro.id} ORDER BY b.created_at`),
  ]);
  // Prices stay in the professional's currency; a visitor from another country also sees an approximate amount in theirs.
  const display = c.req.query("currency")?.toUpperCase();
  if (display && /^[A-Z]{3}$/.test(display)) {
    for (const p of prices as unknown as { amountMinor: number | null; currency: string; approx?: { amountMinor: number; currency: string } }[]) {
      if (p.amountMinor == null || p.currency === display) continue;
      const conv = await convertMinor(db, p.amountMinor, p.currency, display).catch(() => null);
      if (conv) p.approx = { amountMinor: conv.amountMinor, currency: display };
    }
  }
  const { userId: _u, ...publicPro } = pro;
  return c.json({ pro: { ...publicPro, isOwner: pro.userId === c.var.user?.id, trades, serviceAreas: areas, availability, prices, photos, reviews, branches } });
});

/* ------------------------------------------------------------------ */
/* Professional self-management (/api/v1/me/pro)                       */
/* ------------------------------------------------------------------ */

async function getOwnProfile(c: Parameters<typeof requireUser>[0]) {
  const user = requireUser(c);
  const [profile] = await c.var.db.select().from(schema.proProfiles).where(eq(schema.proProfiles.userId, user.id));
  return { user, profile: profile ?? null };
}

async function requireOwnProfile(c: Parameters<typeof requireUser>[0]) {
  const { user, profile } = await getOwnProfile(c);
  if (!profile) throw new ApiError(404, "pro_profile_missing");
  return { user, profile };
}

myProRoutes.get("/", async (c) => {
  const { user, profile } = await getOwnProfile(c);
  const db = c.var.db;
  const [account] = await db
    .select({ birthDate: schema.users.birthDate, phone: schema.users.phone, phoneVerifiedAt: schema.users.phoneVerifiedAt })
    .from(schema.users)
    .where(eq(schema.users.id, user.id));
  if (!profile) return c.json({ profile: null, account });
  const [trades, areas, availability, prices, photos, documents] = await Promise.all([
    db.execute(sql`SELECT trade_id AS "tradeId", is_primary AS "isPrimary" FROM pro_trades WHERE pro_id = ${profile.id}`),
    db.execute(sql`SELECT city_id AS "cityId" FROM pro_service_areas WHERE pro_id = ${profile.id}`),
    db.execute(sql`SELECT weekday, to_char(start_time, 'HH24:MI') AS "start", to_char(end_time, 'HH24:MI') AS "end" FROM pro_availability WHERE pro_id = ${profile.id} ORDER BY weekday, start_time`),
    db.execute(sql`SELECT id, trade_id AS "tradeId", label, unit, amount_minor::float8 AS "amountMinor", currency_code AS currency,
      description, conditions, hidden_at IS NOT NULL AS hidden, hidden_reason AS "hiddenReason"
      FROM pro_prices WHERE pro_id = ${profile.id} ORDER BY sort_order, created_at`),
    db.execute(sql`SELECT id, object_key AS "objectKey", caption FROM pro_photos WHERE pro_id = ${profile.id} ORDER BY sort_order, created_at`),
    db.execute(sql`SELECT id, kind, file_name AS "fileName", status, review_note AS "reviewNote", created_at AS "createdAt" FROM pro_documents WHERE pro_id = ${profile.id} ORDER BY created_at DESC`),
  ]);
  const coords = await db.execute<{ lat: number | null; lng: number | null }>(
    sql`SELECT ST_Y(location::geometry) AS lat, ST_X(location::geometry) AS lng FROM pro_profiles WHERE id = ${profile.id}`,
  );
  return c.json({
    profile: { ...profile, location: undefined, lat: coords[0]?.lat ?? null, lng: coords[0]?.lng ?? null },
    account,
    trades,
    serviceAreas: areas,
    availability,
    prices,
    photos,
    documents,
  });
});

const profileSchema = z.object({
  displayName: z.string().trim().min(2).max(160),
  kind: z.enum(["independent", "artisan", "technician", "company", "car_rental", "real_estate", "restaurant"]),
  headline: z.string().trim().max(200).nullish(),
  bio: z.string().trim().max(4000).nullish(),
  yearsExperience: z.number().int().min(0).max(70).nullish(),
  cityId: z.string().uuid(),
  workshopAddress: z.string().trim().max(255).nullish(),
  lat: z.number().min(-90).max(90).nullish(),
  lng: z.number().min(-180).max(180).nullish(),
  travelRadiusKm: z.number().int().min(0).max(200).default(10),
  offersHomeService: z.boolean().default(true),
  offersWorkshopService: z.boolean().default(false),
  publicPhone: z.string().trim().regex(/^\+[1-9]\d{6,14}$/).nullish(),
  /** District (quartier). Left out: unchanged. */
  neighborhood: z.string().trim().max(120).nullish(),
  /** Languages spoken with clients, as codes (fr, en, ewo, pcm...). Left out: unchanged. */
  spokenLanguages: z.array(z.string().trim().regex(/^[a-z]{2,3}(-[a-z0-9]{2,8})?$/)).max(12).optional(),
  /** Date of birth of the account holder (YYYY-MM-DD). Left out: unchanged. */
  birthDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullish(),
  /** IMEI and serial number of the phone that carries NOHIVO WORKERS. Left out: unchanged. */
  deviceImei: imeiSchema.optional(),
  deviceSerial: serialSchema.optional(),
});

/** Professionals must be adults: 18 to 100 years old on the given date of birth. */
function checkBirthDate(value: string) {
  const d = new Date(value + "T00:00:00Z");
  if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== value) throw new ApiError(422, "birth_date_invalid");
  const now = new Date();
  const adult = new Date(Date.UTC(now.getUTCFullYear() - 18, now.getUTCMonth(), now.getUTCDate()));
  const oldest = new Date(Date.UTC(now.getUTCFullYear() - 100, now.getUTCMonth(), now.getUTCDate()));
  if (d > adult) throw new ApiError(422, "pro_must_be_adult");
  if (d < oldest) throw new ApiError(422, "birth_date_invalid");
}

/** Public name of WORKERS and LINGO, changed from Paramètres › Profil (Romaric, 2026-12-20), with the same name rules. */
myProRoutes.put("/display-name", async (c) => {
  const { user, profile } = await requireOwnProfile(c);
  const { displayName } = await parseBody(c, z.object({ displayName: z.string().trim().min(2).max(160) }));
  if (displayName === profile.displayName) return c.json({ ok: true });
  await c.var.db.transaction(async (tx) => {
    await lockNameChanges(tx, user.id);
    await applyNameChange(tx, { userId: user.id, roles: user.roles, subject: "pro", subjectId: profile.id, oldName: profile.displayName, newName: displayName });
    await tx.update(schema.proProfiles).set({ displayName, updatedAt: new Date() }).where(eq(schema.proProfiles.id, profile.id));
  });
  return c.json({ ok: true });
});

myProRoutes.put("/", async (c) => {
  const { user, profile } = await getOwnProfile(c);
  const input = await parseBody(c, profileSchema);
  if (!input.offersHomeService && !input.offersWorkshopService) throw new ApiError(422, "service_mode_required");
  if (input.offersWorkshopService && !input.workshopAddress) throw new ApiError(422, "workshop_address_required");
  if (input.birthDate) checkBirthDate(input.birthDate);

  const db = c.var.db;
  const [city] = await db
    .select({ id: schema.cities.id, countryCode: schema.cities.countryCode })
    .from(schema.cities)
    .where(and(eq(schema.cities.id, input.cityId), eq(schema.cities.active, true)));
  if (!city) throw new ApiError(422, "city_invalid");

  const values = {
    displayName: input.displayName,
    kind: input.kind,
    headline: input.headline ?? null,
    bio: input.bio ?? null,
    yearsExperience: input.yearsExperience ?? null,
    countryCode: city.countryCode,
    cityId: city.id,
    workshopAddress: input.workshopAddress ?? null,
    location: input.lat != null && input.lng != null ? { lat: input.lat, lng: input.lng } : null,
    travelRadiusKm: input.travelRadiusKm,
    offersHomeService: input.offersHomeService,
    offersWorkshopService: input.offersWorkshopService,
    publicPhone: input.publicPhone ?? null,
    ...(input.neighborhood !== undefined && { neighborhood: input.neighborhood || null }),
    ...(input.spokenLanguages !== undefined && { spokenLanguages: [...new Set(input.spokenLanguages)] }),
    ...(input.deviceImei !== undefined && { deviceImei: input.deviceImei }),
    ...(input.deviceSerial !== undefined && { deviceSerial: input.deviceSerial }),
    updatedAt: new Date(),
  };

  if (profile) {
    await db.transaction(async (tx) => {
      if (values.displayName !== profile.displayName) {
        await lockNameChanges(tx, user.id);
        await applyNameChange(tx, {
          userId: user.id, roles: user.roles, subject: "pro", subjectId: profile.id,
          oldName: profile.displayName, newName: values.displayName,
        });
      }
      await tx.update(schema.proProfiles).set(values).where(eq(schema.proProfiles.id, profile.id));
    });
  } else {
    // New professional profiles are created in NOHIVO WORKERS or on the website, not in the clients' app.
    if (isClientAppRequest(c)) throw new ApiError(403, "pro_signup_web_only");
    const slug = `${slugify(input.displayName)}-${randomToken(3)}`;
    await db.insert(schema.proProfiles).values({ ...values, userId: user.id, slug });
    await db.insert(schema.userRoles).values({ userId: user.id, role: "pro" }).onConflictDoNothing();
  }
  if (input.birthDate !== undefined) {
    await db.update(schema.users).set({ birthDate: input.birthDate, updatedAt: new Date() }).where(eq(schema.users.id, user.id));
  }
  const [saved] = await db.select({ id: schema.proProfiles.id, slug: schema.proProfiles.slug }).from(schema.proProfiles).where(eq(schema.proProfiles.userId, user.id));
  return c.json({ ok: true, id: saved.id, slug: saved.slug });
});

myProRoutes.put("/trades", async (c) => {
  const { profile } = await requireOwnProfile(c);
  const { trades } = await parseBody(
    c,
    z.object({ trades: z.array(z.object({ tradeId: z.string().uuid(), isPrimary: z.boolean().default(false) })).min(1).max(2) }),
  );
  const ids = [...new Set(trades.map((t) => t.tradeId))];
  const db = c.var.db;
  // WORKERS trades only: HOME SERVICES trades are for HOME SERVICES (Romaric, 2026-12-22). A trade the pro already had stays allowed.
  const found = await db.execute(sql`SELECT t.id FROM trades t JOIN categories k ON k.id = t.category_id
    WHERE t.id IN (${sql.join(ids.map((i) => sql`${i}`), sql`, `)})
      AND ((t.active AND k.module = 'workers') OR EXISTS (SELECT 1 FROM pro_trades x WHERE x.pro_id = ${profile.id} AND x.trade_id = t.id))`);
  if (found.length !== ids.length) throw new ApiError(422, "trade_invalid");
  // 2 services at most, a service proposed and waiting for the administrator included (Romaric, 2026-12-22).
  const [pending] = (await db.execute(sql`SELECT count(*)::int AS n FROM trade_proposals WHERE pro_id = ${profile.id} AND status = 'pending'`)) as unknown as { n: number }[];
  if (ids.length + Number(pending.n) > 2) throw new ApiError(422, "too_many_trades");
  const primary = trades.find((t) => t.isPrimary)?.tradeId ?? ids[0];
  await db.transaction(async (tx) => {
    await tx.delete(schema.proTrades).where(eq(schema.proTrades.proId, profile.id));
    await tx.insert(schema.proTrades).values(ids.map((tradeId) => ({ proId: profile.id, tradeId, isPrimary: tradeId === primary })));
  });
  return c.json({ ok: true });
});

myProRoutes.put("/service-areas", async (c) => {
  const { profile } = await requireOwnProfile(c);
  const { cityIds } = await parseBody(c, z.object({ cityIds: z.array(z.string().uuid()).max(30) }));
  const ids = [...new Set(cityIds)];
  const db = c.var.db;
  if (ids.length) {
    const found = await db.execute(sql`SELECT id FROM cities WHERE active AND id IN (${sql.join(ids.map((i) => sql`${i}`), sql`, `)})`);
    if (found.length !== ids.length) throw new ApiError(422, "city_invalid");
  }
  await db.transaction(async (tx) => {
    await tx.delete(schema.proServiceAreas).where(eq(schema.proServiceAreas.proId, profile.id));
    if (ids.length) await tx.insert(schema.proServiceAreas).values(ids.map((cityId) => ({ proId: profile.id, cityId })));
  });
  return c.json({ ok: true });
});

const timeRe = /^([01]\d|2[0-3]):[0-5]\d$/;
myProRoutes.put("/availability", async (c) => {
  const { profile } = await requireOwnProfile(c);
  const { slots } = await parseBody(
    c,
    z.object({
      slots: z
        .array(z.object({ weekday: z.number().int().min(0).max(6), start: z.string().regex(timeRe), end: z.string().regex(timeRe) }))
        .max(28),
    }),
  );
  if (slots.some((s) => s.start >= s.end)) throw new ApiError(422, "slot_invalid");
  await c.var.db.transaction(async (tx) => {
    await tx.delete(schema.proAvailability).where(eq(schema.proAvailability.proId, profile.id));
    if (slots.length) {
      await tx.insert(schema.proAvailability).values(slots.map((s) => ({ proId: profile.id, weekday: s.weekday, startTime: s.start, endTime: s.end })));
    }
  });
  return c.json({ ok: true });
});

export const PRICE_UNITS = ["fixed", "from", "hourly", "daily", "per_job", "on_quote"] as const;

/**
 * Replaces the list of services. A service sent with its id keeps its identity (and an administrator's masking);
 * services left out are removed. Prices are kept in the currency of the professional's country.
 */
myProRoutes.put("/prices", async (c) => {
  const { profile } = await requireOwnProfile(c);
  const { prices } = await parseBody(
    c,
    z.object({
      prices: z
        .array(
          z.object({
            id: z.string().uuid().nullish(),
            tradeId: z.string().uuid().nullish(),
            label: z.string().trim().min(2).max(160),
            unit: z.enum(PRICE_UNITS),
            amountMinor: z.number().int().min(0).max(1e12).nullish(),
            description: z.string().trim().max(1000).nullish(),
            conditions: z.string().trim().max(1000).nullish(),
          }),
        )
        .max(30),
    }),
  );
  if (prices.some((p) => p.unit !== "on_quote" && p.amountMinor == null)) throw new ApiError(422, "amount_required");
  const db = c.var.db;
  const [country] = await db.select({ currency: schema.countries.currencyCode }).from(schema.countries).where(eq(schema.countries.code, profile.countryCode));
  const existing = new Set(
    (await db.select({ id: schema.proPrices.id }).from(schema.proPrices).where(eq(schema.proPrices.proId, profile.id))).map((r) => r.id),
  );
  if (prices.some((p) => p.id && !existing.has(p.id))) throw new ApiError(404, "price_not_found");
  await db.transaction(async (tx) => {
    const kept = prices.filter((p) => p.id).map((p) => p.id!);
    const removed = [...existing].filter((id) => !kept.includes(id));
    if (removed.length) {
      await tx.delete(schema.proPrices).where(and(eq(schema.proPrices.proId, profile.id), inArray(schema.proPrices.id, removed)));
    }
    for (const [i, p] of prices.entries()) {
      const values = {
        tradeId: p.tradeId ?? null,
        label: p.label,
        unit: p.unit,
        amountMinor: p.unit === "on_quote" ? null : (p.amountMinor ?? null),
        currencyCode: country.currency,
        description: p.description || null,
        conditions: p.conditions || null,
        sortOrder: i,
        updatedAt: new Date(),
      };
      if (p.id) await tx.update(schema.proPrices).set(values).where(and(eq(schema.proPrices.id, p.id), eq(schema.proPrices.proId, profile.id)));
      else await tx.insert(schema.proPrices).values({ ...values, proId: profile.id });
    }
  });
  return c.json({ ok: true });
});

myProRoutes.post("/publish", async (c) => {
  const { profile } = await requireOwnProfile(c);
  const { published } = await parseBody(c, z.object({ published: z.boolean() }));
  // Rental companies, real estate agencies and restaurants publish listings or a menu instead of trades.
  if (published && !BUSINESS_KINDS.includes(profile.kind)) {
    const trades = await c.var.db.execute(sql`SELECT 1 FROM pro_trades WHERE pro_id = ${profile.id}
      UNION ALL SELECT 1 FROM teacher_offers WHERE pro_id = ${profile.id} LIMIT 1`);
    if (!trades.length) throw new ApiError(422, "trades_required");
  }
  await c.var.db.update(schema.proProfiles).set({ published, updatedAt: new Date() }).where(eq(schema.proProfiles.id, profile.id));
  return c.json({ ok: true, published });
});

/** Sends the file for review. The account only becomes public after an administrator approves it. */
myProRoutes.post("/submit-verification", async (c) => {
  const { profile } = await requireOwnProfile(c);
  if (profile.verificationStatus === "pending" || profile.verificationStatus === "in_review" || profile.verificationStatus === "approved") {
    throw new ApiError(409, "already_" + profile.verificationStatus);
  }
  // The file is only sent once every required element is there; the badge needs an administrator's approval on top.
  const file = await proFileStatus(c.var.db, profile.id);
  if (!file.complete) return c.json({ error: "pro_file_incomplete", missing: file.missing }, 422);
  await c.var.db
    .update(schema.proProfiles)
    .set({
      verificationStatus: "pending",
      rejectionReason: null,
      submittedAt: new Date(),
      reviewStartedAt: null,
      reviewStartedBy: null,
      infoRequest: null,
      infoRequestedAt: null,
      infoRequestDocuments: null,
      updatedAt: new Date(),
    })
    .where(eq(schema.proProfiles.id, profile.id));
  return c.json({ ok: true, status: "pending", accountStatus: "pending_review" });
});

/** State of the professional account: one of the eight NOHIVO PRO statuses, with what the professional must do next. */
async function accountState(c: Parameters<typeof requireUser>[0], profile: typeof schema.proProfiles.$inferSelect) {
  const [u] = await c.var.db
    .select({ status: schema.users.status, memberId: schema.users.memberId, avatarKey: schema.users.avatarKey })
    .from(schema.users)
    .where(eq(schema.users.id, profile.userId));
  const [docs] = (await c.var.db.execute(sql`SELECT count(*)::int AS n,
      (SELECT CASE WHEN suspended_until = 'infinity' THEN 'infinity' ELSE suspended_until::text END FROM pro_profiles WHERE id = ${profile.id}) AS "suspendedUntil"
    FROM pro_documents WHERE pro_id = ${profile.id}`)) as unknown as { n: number; suspendedUntil: string | null }[];
  return {
    memberId: u?.memberId ?? null,
    avatarKey: u?.avatarKey ?? null,
    accountStatus: proAccountStatus({ verificationStatus: profile.verificationStatus, userStatus: u?.status ?? "active", documents: docs?.n ?? 0, suspendedUntil: docs?.suspendedUntil }),
    submittedAt: profile.submittedAt,
    reviewStartedAt: profile.reviewStartedAt,
    verifiedAt: profile.verifiedAt,
    rejectionReason: profile.rejectionReason,
    infoRequest: profile.infoRequest ? { message: profile.infoRequest, documents: profile.infoRequestDocuments ?? [], requestedAt: profile.infoRequestedAt } : null,
  };
}

/** Checklist of the professional file: what is done and what is still missing for verification. */
myProRoutes.get("/checklist", async (c) => {
  const { profile } = await getOwnProfile(c);
  if (!profile) return c.json({ profile: null, items: [], complete: false, missing: [] });
  const file = await proFileStatus(c.var.db, profile.id);
  const state = await accountState(c, profile);
  return c.json({ status: profile.verificationStatus, published: profile.published, ...state, ...file });
});

/**
 * Home screen of NOHIVO PRO: account status, what is waiting for the professional and this month's figures.
 * Every number comes from the shared NOHIVO tables (requests, bookings, messages, wallet).
 */
/**
 * Reputation of the professional (last 12 months): ratings, answers to requests, acceptance, cancellations,
 * punctuality, disputes and a reliability score, with the latest reviews. Reviews cannot be edited or removed here.
 */
myProRoutes.get("/reputation", async (c) => {
  const { profile } = await requireOwnProfile(c);
  const db = c.var.db;
  const [reputation, reviews] = await Promise.all([
    proReputation(db, profile.id),
    db.execute(sql`SELECT r.id, r.rating, r.comment, r.pro_reply AS "proReply", r.created_at AS "createdAt", sr.id AS "requestId", sr.title,
        u.first_name || ' ' || left(u.last_name, 1) || '.' AS author
      FROM reviews r JOIN users u ON u.id = r.client_id JOIN bookings b ON b.id = r.booking_id LEFT JOIN service_requests sr ON sr.id = b.request_id
      WHERE r.pro_id = ${profile.id} AND NOT r.hidden ORDER BY r.created_at DESC LIMIT 50`),
  ]);
  return c.json({ reputation, reviews });
});

myProRoutes.get("/home", async (c) => {
  const { user, profile } = await getOwnProfile(c);
  if (!profile) return c.json({ profile: null });
  const db = c.var.db;
  const [file, state, counts, month, wallet] = await Promise.all([
    proFileStatus(db, profile.id),
    accountState(c, profile),
    db.execute(sql`SELECT
        (SELECT count(*) FROM service_requests r WHERE r.pro_id = ${profile.id} AND r.status = 'open'
           AND NOT EXISTS (SELECT 1 FROM quotes q WHERE q.request_id = r.id AND q.pro_id = ${profile.id}))::int AS "newRequests",
        (SELECT count(*) FROM bookings b WHERE b.pro_id = ${profile.id} AND b.status IN ('pending', 'accepted', 'on_the_way', 'arrived', 'in_progress'))::int AS "activeJobs",
        (SELECT count(*) FROM bookings b WHERE b.pro_id = ${profile.id} AND b.status IN ('completed', 'confirmed'))::int AS "doneJobs",
        (SELECT count(*) FROM messages m JOIN conversations cv ON cv.id = m.conversation_id
           WHERE cv.pro_id = ${profile.id} AND m.sender_id <> ${user.id} AND m.read_at IS NULL)::int AS "unreadMessages"`),
    db.execute(sql`SELECT coalesce(sum(price_minor), 0)::float8 AS "revenueMinor", count(*)::int AS jobs
      FROM bookings WHERE pro_id = ${profile.id} AND status = 'confirmed' AND confirmed_at >= date_trunc('month', now())`),
    db.execute(sql`SELECT w.currency_code AS currency, (w.balance_minor + w.bonus_minor + w.commission_minor + w.place_minor)::float8 AS "balanceMinor"
      FROM wallets w WHERE w.user_id = ${user.id} ORDER BY w.created_at LIMIT 1`).catch(() => []),
  ]);
  const [country] = await db.select({ currency: schema.countries.currencyCode }).from(schema.countries).where(eq(schema.countries.code, profile.countryCode));
  return c.json({
    profile: {
      id: profile.id,
      slug: profile.slug,
      displayName: profile.displayName,
      kind: profile.kind,
      published: profile.published,
      ratingAvg: Number(profile.ratingAvg),
      ratingCount: profile.ratingCount,
    },
    ...state,
    file,
    counts: counts[0],
    month: { ...(month[0] as object), currency: country?.currency ?? null },
    wallet: wallet[0] ?? null,
  });
});

/* ---------------- Files: portfolio photos and verification documents ---------------- */

const IMAGE_TYPES: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };
const DOC_TYPES: Record<string, string> = { ...IMAGE_TYPES, "application/pdf": "pdf" };
const MAX_IMAGE = 8 * 1024 * 1024;
const MAX_DOC = 10 * 1024 * 1024;

async function readUpload(c: Parameters<typeof requireUser>[0], allowed: Record<string, string>, maxBytes: number) {
  const form = await c.req.formData().catch(() => null);
  const file = form?.get("file");
  if (!file || typeof file === "string") throw new ApiError(422, "file_required");
  const ext = allowed[file.type];
  if (!ext) throw new ApiError(422, "file_type_not_allowed");
  if (file.size > maxBytes) throw new ApiError(422, "file_too_large");
  return { file, ext, form: form! };
}

myProRoutes.post("/photos", async (c) => {
  const { profile } = await requireOwnProfile(c);
  const count = await c.var.db.execute(sql`SELECT count(*)::int AS n FROM pro_photos WHERE pro_id = ${profile.id}`);
  if (Number((count[0] as { n: number }).n) >= 20) throw new ApiError(422, "too_many_photos");
  const { file, ext, form } = await readUpload(c, IMAGE_TYPES, MAX_IMAGE);
  const key = `public/pros/${profile.id}/${randomToken(12)}.${ext}`;
  await putObject(c.env, c.var.db, key, file);
  const caption = String(form.get("caption") ?? "").slice(0, 200) || null;
  const [photo] = await c.var.db.insert(schema.proPhotos).values({ proId: profile.id, objectKey: key, caption }).returning();
  return c.json({ photo: { id: photo.id, objectKey: photo.objectKey, caption: photo.caption } }, 201);
});

/** Profile photo shown on the professional's cards and page. */
myProRoutes.post("/avatar", async (c) => {
  const { user } = await requireOwnProfile(c);
  const { file, ext } = await readUpload(c, IMAGE_TYPES, MAX_IMAGE);
  const key = `public/avatars/${user.id}/${randomToken(12)}.${ext}`;
  await putObject(c.env, c.var.db, key, file);
  const [previous] = await c.var.db.select({ avatarKey: schema.users.avatarKey }).from(schema.users).where(eq(schema.users.id, user.id));
  await c.var.db.update(schema.users).set({ avatarKey: key, updatedAt: new Date() }).where(eq(schema.users.id, user.id));
  if (previous?.avatarKey) await deleteObject(c.env, c.var.db, previous.avatarKey).catch(() => undefined);
  return c.json({ avatarKey: key }, 201);
});

myProRoutes.delete("/photos/:id", async (c) => {
  const { profile } = await requireOwnProfile(c);
  const [photo] = await c.var.db
    .delete(schema.proPhotos)
    .where(and(eq(schema.proPhotos.id, c.req.param("id")), eq(schema.proPhotos.proId, profile.id)))
    .returning();
  if (!photo) throw new ApiError(404, "photo_not_found");
  await deleteObject(c.env, c.var.db, photo.objectKey);
  return c.json({ ok: true });
});

/** Who recommends the professional: a name and a way to reach them (WhatsApp or call, or e-mail). */
myProRoutes.put("/referee", async (c) => {
  const { profile } = await requireOwnProfile(c);
  const input = await parseBody(c, z.object({
    name: z.string().trim().min(2).max(120),
    phone: z.string().trim().max(30).regex(/^[+0-9 ().-]*$/).optional().default(""),
    email: z.union([z.literal(""), z.string().trim().toLowerCase().email().max(160)]).optional().default(""),
  }).refine((v) => v.phone.replace(/\D/g, "").length >= 6 || v.email !== "", { message: "contact_required", path: ["phone"] }));
  await c.var.db.update(schema.proProfiles)
    .set({ refereeName: input.name, refereePhone: input.phone || null, refereeEmail: input.email || null, updatedAt: new Date() })
    .where(eq(schema.proProfiles.id, profile.id));
  return c.json({ ok: true });
});

myProRoutes.post("/documents", async (c) => {
  const { profile } = await requireOwnProfile(c);
  const { file, ext, form } = await readUpload(c, DOC_TYPES, MAX_DOC);
  const kind = z.enum(["identity", "identity_back", "identity_selfie", "recommendation", "business_registration", "certificate", "insurance", "other"]).safeParse(form.get("kind"));
  if (!kind.success) throw new ApiError(422, "document_kind_invalid");
  const key = `private/documents/${profile.id}/${randomToken(16)}.${ext}`;
  await putObject(c.env, c.var.db, key, file);
  const [doc] = await c.var.db
    .insert(schema.proDocuments)
    .values({ proId: profile.id, kind: kind.data, objectKey: key, fileName: file.name.slice(0, 200) })
    .returning({ id: schema.proDocuments.id, kind: schema.proDocuments.kind, status: schema.proDocuments.status });
  return c.json({ document: doc }, 201);
});
