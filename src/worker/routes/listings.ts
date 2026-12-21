import { Hono, type Context } from "hono";
import { sql, type SQL } from "drizzle-orm";
import { z } from "zod";
import type { AppEnv } from "../env";
import type { Database } from "../db/client";
import { ApiError, parseBody, parseQuery } from "../lib/http";
import { requirePermission, requireUser } from "../lib/session";
import { randomToken } from "../lib/crypto";
import { deleteObject, putObject } from "../lib/storage";
import { IMAGE_TYPES } from "../lib/images";
import { notify } from "../lib/notify";
import { audit } from "../lib/audit";

/**
 * Vehicle rental (NOHIVO CAR RENTAL) and real estate (NOHIVO REAL ESTATE).
 *
 * - Rental companies and real estate agencies sign up as professionals with the matching business model
 *   ("car_rental" or "real_estate") and publish listings with photos and prices.
 * - A listing is visible only after an administrator has approved it, like the shop.
 * - Clients ask for a booking (vehicle, for dates) or a visit (property); the company accepts or declines.
 *   No payment goes through NOHIVO for now: the client settles with the company.
 */
export const listingRoutes = new Hono<AppEnv>();
export const myListingRoutes = new Hono<AppEnv>();
export const adminListingRoutes = new Hono<AppEnv>();
/** The client's own booking and visit requests (mounted at /me/listing-requests). */
export const myListingRequestRoutes = new Hono<AppEnv>();

type Ctx = Context<AppEnv>;
type Kind = "vehicle" | "property";

export const VEHICLE_CATEGORIES = ["city", "sedan", "suv", "4x4", "minibus", "van", "moto"] as const;
export const PROPERTY_OFFERS = ["rent", "sale", "short_stay"] as const;
export const PROPERTY_TYPES = ["house", "apartment", "studio", "room", "land", "office", "shop"] as const;
const MIN_PHOTOS: Record<Kind, number> = { vehicle: 3, property: 4 };
const MAX_PHOTOS = 20;

const T = {
  vehicle: { table: sql.raw("rental_vehicles"), photos: sql.raw("rental_vehicle_photos"), fk: sql.raw("vehicle_id"), proKind: "car_rental", folder: "rental" },
  property: { table: sql.raw("properties"), photos: sql.raw("property_photos"), fk: sql.raw("property_id"), proKind: "real_estate", folder: "property" },
} as const;

const money = z.number().int().positive().max(1e13);
const vehicleSchema = z.object({
  brand: z.string().trim().min(1).max(60),
  model: z.string().trim().min(1).max(80),
  year: z.number().int().min(1980).max(2100),
  category: z.enum(VEHICLE_CATEGORIES),
  transmission: z.enum(["automatic", "manual"]),
  seats: z.number().int().min(1).max(60),
  fuel: z.enum(["petrol", "diesel", "hybrid", "electric"]).default("petrol"),
  airConditioning: z.boolean().default(true),
  withDriver: z.boolean().default(false),
  priceDayMinor: money,
  priceWeekMinor: money.nullish(),
  priceMonthMinor: money.nullish(),
  driverDayMinor: z.number().int().min(0).max(1e13).nullish(),
  depositMinor: z.number().int().min(0).max(1e13).nullish(),
  kmPerDay: z.number().int().positive().max(100000).nullish(),
  conditions: z.string().trim().max(1000).nullish(),
});
const propertySchema = z.object({
  offer: z.enum(PROPERTY_OFFERS),
  type: z.enum(PROPERTY_TYPES),
  title: z.string().trim().min(3).max(120),
  district: z.string().trim().min(2).max(120),
  priceMinor: money,
  period: z.enum(["night", "week", "month"]).nullish(),
  bedrooms: z.number().int().min(0).max(50).nullish(),
  bathrooms: z.number().int().min(0).max(50).nullish(),
  surfaceM2: z.number().int().min(1).max(10_000_000).nullish(),
  furnished: z.boolean().default(false),
  deposit: z.string().trim().max(60).nullish(),
  agencyFee: z.string().trim().max(60).nullish(),
  description: z.string().trim().min(10).max(4000),
  videoUrl: z.string().trim().url().max(500).nullish().or(z.literal("")),
});

const kindOf = (c: Ctx): Kind => {
  const k = c.req.param("kind");
  if (k === "vehicles") return "vehicle";
  if (k === "properties") return "property";
  throw new ApiError(404, "not_found");
};

/* ------------------------------------------------------------------ */
/* Columns                                                             */
/* ------------------------------------------------------------------ */

const firstPhoto = (kind: Kind, alias: string) =>
  sql`(SELECT ph.object_key FROM ${T[kind].photos} ph WHERE ph.${T[kind].fk} = ${sql.raw(alias)}.id ORDER BY ph.sort_order, ph.created_at LIMIT 1)`;
const allPhotos = (kind: Kind, alias: string) =>
  sql`(SELECT coalesce(json_agg(json_build_object('id', ph.id, 'objectKey', ph.object_key) ORDER BY ph.sort_order, ph.created_at), '[]'::json)
       FROM ${T[kind].photos} ph WHERE ph.${T[kind].fk} = ${sql.raw(alias)}.id)`;

const vehicleColumns = sql`
  v.id, v.brand, v.model, v.year, v.category, v.transmission, v.seats, v.fuel, v.air_conditioning AS "airConditioning",
  v.with_driver AS "withDriver", v.price_day_minor::float8 AS "priceDayMinor", v.price_week_minor::float8 AS "priceWeekMinor",
  v.price_month_minor::float8 AS "priceMonthMinor", v.driver_day_minor::float8 AS "driverDayMinor", v.deposit_minor::float8 AS "depositMinor",
  v.km_per_day AS "kmPerDay", v.conditions, v.currency_code AS currency, v.status, v.review_note AS "reviewNote", ci.name AS city, v.city_id AS "cityId"`;
const propertyColumns = sql`
  v.id, v.offer, v.type, v.title, v.district, v.price_minor::float8 AS "priceMinor", v.period, v.currency_code AS currency,
  v.bedrooms, v.bathrooms, v.surface_m2 AS "surfaceM2", v.furnished, v.deposit, v.agency_fee AS "agencyFee", v.description,
  v.video_url AS "videoUrl", v.status, v.review_note AS "reviewNote", ci.name AS city, v.city_id AS "cityId"`;
const columns = (kind: Kind) => (kind === "vehicle" ? vehicleColumns : propertyColumns);
const company = sql`pp.display_name AS "companyName", pp.slug AS "companySlug", pp.verification_status = 'approved' AS "companyVerified",
  pp.rating_avg::float8 AS "ratingAvg", pp.rating_count AS "ratingCount", u.avatar_key AS "companyLogoKey"`;
const from = (kind: Kind) => sql`FROM ${T[kind].table} v
  JOIN pro_profiles pp ON pp.id = v.pro_id JOIN users u ON u.id = pp.user_id JOIN cities ci ON ci.id = v.city_id`;
const visible = sql`v.status = 'approved' AND pp.published AND u.status = 'active'`;

/* ------------------------------------------------------------------ */
/* Public                                                              */
/* ------------------------------------------------------------------ */

const searchSchema = z.object({
  city: z.string().uuid().optional(),
  country: z.string().length(2).optional(),
  category: z.enum(VEHICLE_CATEGORIES).optional(),
  withDriver: z.enum(["1"]).optional(),
  offer: z.enum(PROPERTY_OFFERS).optional(),
  type: z.enum(PROPERTY_TYPES).optional(),
  q: z.string().trim().max(100).optional(),
  page: z.coerce.number().int().min(1).max(100).default(1),
});

listingRoutes.get("/:kind", async (c) => {
  const kind = kindOf(c);
  const p = parseQuery(c, searchSchema);
  const filters: SQL[] = [visible];
  if (p.city) filters.push(sql`v.city_id = ${p.city}`);
  if (p.country) filters.push(sql`ci.country_code = ${p.country.toUpperCase()}`);
  if (p.q) {
    const like = `%${p.q.replace(/[%_\\]/g, (m) => "\\" + m)}%`;
    filters.push(kind === "vehicle"
      ? sql`(unaccent(v.brand || ' ' || v.model) ILIKE unaccent(${like}) OR unaccent(pp.display_name) ILIKE unaccent(${like}))`
      : sql`(unaccent(v.title || ' ' || v.district || ' ' || ci.name) ILIKE unaccent(${like}) OR unaccent(pp.display_name) ILIKE unaccent(${like}))`);
  }
  if (kind === "vehicle") {
    if (p.category) filters.push(sql`v.category = ${p.category}`);
    if (p.withDriver) filters.push(sql`v.with_driver`);
  } else {
    if (p.offer) filters.push(sql`v.offer = ${p.offer}`);
    if (p.type) filters.push(sql`v.type = ${p.type}`);
  }
  const size = 24;
  const rows = await c.var.db.execute(sql`
    SELECT ${columns(kind)}, ${company}, ${firstPhoto(kind, "v")} AS "photoKey", count(*) OVER() AS total
    ${from(kind)} WHERE ${sql.join(filters, sql` AND `)}
    ORDER BY (pp.verification_status = 'approved') DESC, v.reviewed_at DESC, v.id
    LIMIT ${size} OFFSET ${(p.page - 1) * size}`);
  const total = rows.length ? Number((rows[0] as { total: string | number }).total) : 0;
  return c.json({ results: rows.map(({ total: _t, ...r }) => r), total, page: p.page, pageSize: size });
});

listingRoutes.get("/:kind/:id", async (c) => {
  const kind = kindOf(c);
  const id = c.req.param("id");
  if (!z.string().uuid().safeParse(id).success) throw new ApiError(404, "listing_not_found");
  const rows = await c.var.db.execute(sql`
    SELECT ${columns(kind)}, ${company}, NULL::text AS "companyPhone", pp.workshop_address AS "companyAddress",
           ${allPhotos(kind, "v")} AS photos
    ${from(kind)} WHERE v.id = ${id} AND ${visible}`);
  if (!rows[0]) throw new ApiError(404, "listing_not_found");
  return c.json({ listing: rows[0] });
});

const requestSchema = z.object({
  startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  withDriver: z.boolean().default(false),
  visitAt: z.string().datetime({ offset: true }).optional(),
  message: z.string().trim().max(1000).optional(),
});

const dayMs = 86_400_000;
/** Price of a rental for a number of days: whole months, then whole weeks, then days, each at its own rate when it exists. */
export function rentalTotal(v: { priceDayMinor: number; priceWeekMinor: number | null; priceMonthMinor: number | null; driverDayMinor: number | null },
  days: number, withDriver: boolean) {
  let left = days;
  let total = 0;
  if (v.priceMonthMinor) { total += Math.floor(left / 30) * v.priceMonthMinor; left %= 30; }
  if (v.priceWeekMinor) { total += Math.floor(left / 7) * v.priceWeekMinor; left %= 7; }
  total += left * v.priceDayMinor;
  if (withDriver) total += days * (v.driverDayMinor ?? 0);
  return Math.round(total);
}

listingRoutes.post("/:kind/:id/requests", async (c) => {
  const user = requireUser(c);
  const kind = kindOf(c);
  const id = c.req.param("id");
  if (!z.string().uuid().safeParse(id).success) throw new ApiError(404, "listing_not_found");
  const input = await parseBody(c, requestSchema);
  const db = c.var.db;
  const rows = await db.execute(sql`SELECT v.id, v.pro_id AS "proId", pp.user_id AS "proUserId", v.currency_code AS currency,
      ${kind === "vehicle"
        ? sql`v.brand || ' ' || v.model AS name, v.with_driver AS "withDriver", v.price_day_minor::float8 AS "priceDayMinor",
              v.price_week_minor::float8 AS "priceWeekMinor", v.price_month_minor::float8 AS "priceMonthMinor", v.driver_day_minor::float8 AS "driverDayMinor"`
        : sql`v.title AS name`}
    ${from(kind)} WHERE v.id = ${id} AND ${visible}`);
  const l = rows[0] as { id: string; proId: string; proUserId: string; currency: string; name: string; withDriver?: boolean;
    priceDayMinor?: number; priceWeekMinor?: number | null; priceMonthMinor?: number | null; driverDayMinor?: number | null } | undefined;
  if (!l) throw new ApiError(404, "listing_not_found");
  if (l.proUserId === user.id) throw new ApiError(422, "cannot_request_own_listing");
  const open = await db.execute<{ n: number }>(sql`SELECT count(*)::int AS n FROM listing_requests WHERE client_id = ${user.id} AND status = 'pending'`);
  if (Number(open[0].n) >= 10) throw new ApiError(429, "too_many_listing_requests");
  let total: number | null = null;
  let days = 0;
  if (kind === "vehicle") {
    if (!input.startDate || !input.endDate) throw new ApiError(422, "dates_required");
    const start = Date.parse(input.startDate + "T00:00:00Z");
    const end = Date.parse(input.endDate + "T00:00:00Z");
    const today = Date.parse(new Date().toISOString().slice(0, 10) + "T00:00:00Z");
    if (!(start >= today - dayMs) || !(end >= start) || start - today > 365 * dayMs) throw new ApiError(422, "dates_invalid");
    days = Math.max(1, Math.round((end - start) / dayMs));
    if (input.withDriver && !l.withDriver) throw new ApiError(422, "driver_not_offered");
    total = rentalTotal({ priceDayMinor: Number(l.priceDayMinor), priceWeekMinor: l.priceWeekMinor ? Number(l.priceWeekMinor) : null,
      priceMonthMinor: l.priceMonthMinor ? Number(l.priceMonthMinor) : null, driverDayMinor: l.driverDayMinor ? Number(l.driverDayMinor) : null }, days, input.withDriver);
  } else if (input.visitAt) {
    const at = Date.parse(input.visitAt);
    if (!(at > Date.now()) || at - Date.now() > 180 * dayMs) throw new ApiError(422, "visit_date_invalid");
  }
  const created = await db.execute<{ id: string }>(sql`
    INSERT INTO listing_requests (kind, vehicle_id, property_id, pro_id, client_id, start_date, end_date, with_driver, visit_at, message, total_minor, currency_code)
    VALUES (${kind}, ${kind === "vehicle" ? id : null}, ${kind === "property" ? id : null}, ${l.proId}, ${user.id},
            ${kind === "vehicle" ? input.startDate! : null}, ${kind === "vehicle" ? input.endDate! : null}, ${kind === "vehicle" && input.withDriver},
            ${kind === "property" ? (input.visitAt ?? null) : null}, ${input.message || null}, ${total}, ${l.currency})
    RETURNING id`);
  await db.execute(sql`INSERT INTO user_roles (user_id, role) VALUES (${user.id}, 'client') ON CONFLICT DO NOTHING`);
  await notify(db, l.proUserId, "listing.request_new",
    kind === "vehicle" ? { fr: `Demande de réservation : ${l.name}`, en: `Booking request: ${l.name}` } : { fr: `Demande de visite : ${l.name}`, en: `Visit request: ${l.name}` },
    kind === "vehicle" ? { fr: `${input.startDate} → ${input.endDate}`, en: `${input.startDate} → ${input.endDate}` } : null,
    kind === "vehicle" ? "/pro/location" : "/pro/immobilier");
  return c.json({ request: { id: created[0].id, totalMinor: total, days } }, 201);
});

const requestColumns = sql`
  r.id, r.kind, r.status, r.start_date::text AS "startDate", r.end_date::text AS "endDate", r.with_driver AS "withDriver",
  r.visit_at AS "visitAt", r.message, r.total_minor::float8 AS "totalMinor", r.currency_code AS currency, r.decline_reason AS "declineReason",
  r.created_at AS "createdAt", r.decided_at AS "decidedAt", r.vehicle_id AS "vehicleId", r.property_id AS "propertyId",
  coalesce(rv.brand || ' ' || rv.model, pr.title) AS "listingName",
  coalesce((SELECT ph.object_key FROM rental_vehicle_photos ph WHERE ph.vehicle_id = rv.id ORDER BY ph.sort_order, ph.created_at LIMIT 1),
           (SELECT ph.object_key FROM property_photos ph WHERE ph.property_id = pr.id ORDER BY ph.sort_order, ph.created_at LIMIT 1)) AS "photoKey"`;
const requestFrom = sql`FROM listing_requests r
  LEFT JOIN rental_vehicles rv ON rv.id = r.vehicle_id LEFT JOIN properties pr ON pr.id = r.property_id`;

/** The client's own requests. */
myListingRequestRoutes.get("/", async (c) => {
  const user = requireUser(c);
  const rows = await c.var.db.execute(sql`
    SELECT ${requestColumns}, pp.display_name AS "companyName", NULL::text AS "companyPhone"
    ${requestFrom} JOIN pro_profiles pp ON pp.id = r.pro_id
    WHERE r.client_id = ${user.id} ORDER BY r.created_at DESC LIMIT 100`);
  return c.json({ requests: rows });
});

myListingRequestRoutes.post("/:id/cancel", async (c) => {
  const user = requireUser(c);
  const id = c.req.param("id");
  if (!z.string().uuid().safeParse(id).success) throw new ApiError(404, "request_not_found");
  const rows = await c.var.db.execute<{ proUserId: string }>(sql`UPDATE listing_requests r SET status = 'cancelled', decided_at = now()
    FROM pro_profiles pp WHERE r.id = ${id} AND r.client_id = ${user.id} AND r.status IN ('pending', 'accepted') AND pp.id = r.pro_id
    RETURNING pp.user_id AS "proUserId", r.kind`);
  if (!rows[0]) throw new ApiError(409, "request_not_cancellable");
  await notify(c.var.db, rows[0].proUserId, "listing.request_cancelled", { fr: "Demande annulée par le client", en: "Request cancelled by the client" }, null,
    (rows[0] as unknown as { kind: Kind }).kind === "vehicle" ? "/pro/location" : "/pro/immobilier");
  return c.json({ ok: true });
});

/* ------------------------------------------------------------------ */
/* Company space                                                       */
/* ------------------------------------------------------------------ */

interface Business { id: string; userId: string; kind: string; cityId: string; currency: string; published: boolean; verification: string; slug: string; name: string }

export async function ownBusiness(c: Ctx, proKind: string): Promise<Business> {
  const user = requireUser(c);
  const rows = await c.var.db.execute(sql`
    SELECT pp.id, pp.user_id AS "userId", pp.kind, pp.city_id AS "cityId", co.currency_code AS currency, pp.published,
           pp.verification_status AS verification, pp.slug, pp.display_name AS name
    FROM pro_profiles pp JOIN countries co ON co.code = pp.country_code WHERE pp.user_id = ${user.id}`);
  const pro = rows[0] as unknown as Business | undefined;
  if (!pro) throw new ApiError(422, "pro_profile_required");
  if (pro.kind !== proKind) throw new ApiError(403, "wrong_business_model");
  return pro;
}

myListingRoutes.get("/:kind", async (c) => {
  const kind = kindOf(c);
  const user = requireUser(c);
  const rows = await c.var.db.execute(sql`
    SELECT pp.id, pp.kind, pp.display_name AS name, pp.slug, pp.published, pp.verification_status AS verification,
           u.member_id AS "memberId", co.currency_code AS currency, u.avatar_key AS "logoKey", pp.rating_avg::float8 AS "ratingAvg"
    FROM pro_profiles pp JOIN countries co ON co.code = pp.country_code JOIN users u ON u.id = pp.user_id WHERE pp.user_id = ${user.id}`);
  const pro = rows[0] as { id: string; kind: string } | undefined;
  if (!pro) return c.json({ profile: null, listings: [], requests: [] });
  if (pro.kind !== T[kind].proKind) return c.json({ profile: pro, wrongModel: true, listings: [], requests: [] });
  const [listings, requests] = await Promise.all([
    c.var.db.execute(sql`SELECT ${columns(kind)}, ${allPhotos(kind, "v")} AS photos,
        (SELECT count(*)::int FROM listing_requests r WHERE r.${T[kind].fk} = v.id AND r.status = 'pending') AS "pendingRequests",
        EXISTS (SELECT 1 FROM listing_requests r WHERE r.${T[kind].fk} = v.id AND r.status = 'accepted'
          AND (r.end_date IS NULL OR r.end_date >= current_date)) AS booked
      FROM ${T[kind].table} v JOIN cities ci ON ci.id = v.city_id WHERE v.pro_id = ${pro.id} ORDER BY v.created_at DESC`),
    c.var.db.execute(sql`SELECT ${requestColumns}, u.first_name || ' ' || left(u.last_name, 1) || '.' AS "clientName", NULL::text AS "clientPhone"
      ${requestFrom} JOIN users u ON u.id = r.client_id
      WHERE r.pro_id = ${pro.id} AND r.kind = ${kind} ORDER BY (r.status = 'pending') DESC, r.created_at DESC LIMIT 100`),
  ]);
  return c.json({ profile: pro, listings, requests });
});

async function ownListing(c: Ctx, kind: Kind) {
  const pro = await ownBusiness(c, T[kind].proKind);
  const id = c.req.param("id") ?? "";
  if (!z.string().uuid().safeParse(id).success) throw new ApiError(404, "listing_not_found");
  const rows = await c.var.db.execute<{ id: string; status: string }>(sql`SELECT id, status FROM ${T[kind].table} WHERE id = ${id} AND pro_id = ${pro.id}`);
  if (!rows[0]) throw new ApiError(404, "listing_not_found");
  return { pro, listing: rows[0] };
}

function vehicleValues(input: z.infer<typeof vehicleSchema>) {
  return sql`brand = ${input.brand}, model = ${input.model}, year = ${input.year}, category = ${input.category}, transmission = ${input.transmission},
    seats = ${input.seats}, fuel = ${input.fuel}, air_conditioning = ${input.airConditioning}, with_driver = ${input.withDriver},
    price_day_minor = ${input.priceDayMinor}, price_week_minor = ${input.priceWeekMinor ?? null}, price_month_minor = ${input.priceMonthMinor ?? null},
    driver_day_minor = ${input.withDriver ? (input.driverDayMinor ?? null) : null}, deposit_minor = ${input.depositMinor ?? null},
    km_per_day = ${input.kmPerDay ?? null}, conditions = ${input.conditions || null}`;
}
function propertyValues(input: z.infer<typeof propertySchema>) {
  return sql`offer = ${input.offer}, type = ${input.type}, title = ${input.title}, district = ${input.district}, price_minor = ${input.priceMinor},
    period = ${input.offer === "sale" ? null : input.period!}, bedrooms = ${input.bedrooms ?? null}, bathrooms = ${input.bathrooms ?? null},
    surface_m2 = ${input.surfaceM2 ?? null}, furnished = ${input.furnished}, deposit = ${input.deposit || null}, agency_fee = ${input.agencyFee || null},
    description = ${input.description}, video_url = ${input.videoUrl || null}`;
}
async function parseListing(c: Ctx, kind: Kind) {
  if (kind === "vehicle") return { kind, input: await parseBody(c, vehicleSchema) } as const;
  const input = await parseBody(c, propertySchema);
  if (input.offer !== "sale" && !input.period) throw new ApiError(422, "period_required");
  return { kind, input } as const;
}
const setValues = (p: Awaited<ReturnType<typeof parseListing>>) =>
  p.kind === "vehicle" ? vehicleValues(p.input as z.infer<typeof vehicleSchema>) : propertyValues(p.input as z.infer<typeof propertySchema>);

myListingRoutes.post("/:kind", async (c) => {
  const kind = kindOf(c);
  const pro = await ownBusiness(c, T[kind].proKind);
  const parsed = await parseListing(c, kind);
  const db = c.var.db;
  const count = await db.execute<{ n: number }>(sql`SELECT count(*)::int AS n FROM ${T[kind].table} WHERE pro_id = ${pro.id}`);
  if (Number(count[0].n) >= 500) throw new ApiError(422, "too_many_listings");
  // Inserted with placeholder values, then filled by the same UPDATE as an edit, so both paths check the same fields.
  const placeholder = kind === "vehicle"
    ? sql`INSERT INTO rental_vehicles (pro_id, brand, model, year, category, transmission, seats, price_day_minor, currency_code, city_id)
          VALUES (${pro.id}, '-', '-', 2000, 'city', 'manual', 1, 1, ${pro.currency}, ${pro.cityId}) RETURNING id`
    : sql`INSERT INTO properties (pro_id, offer, type, title, city_id, district, price_minor, currency_code, description)
          VALUES (${pro.id}, 'sale', 'house', '-', ${pro.cityId}, '-', 1, ${pro.currency}, '-') RETURNING id`;
  const id = await db.transaction(async (tx) => {
    const [row] = (await tx.execute(placeholder)) as unknown as { id: string }[];
    await tx.execute(sql`UPDATE ${T[kind].table} SET ${setValues(parsed)}, updated_at = now() WHERE id = ${row.id}`);
    return row.id;
  });
  return c.json({ listing: { id } }, 201);
});

myListingRoutes.put("/:kind/:id", async (c) => {
  const kind = kindOf(c);
  const { listing } = await ownListing(c, kind);
  const parsed = await parseListing(c, kind);
  // A change to an approved listing sends it back for review.
  await c.var.db.execute(sql`UPDATE ${T[kind].table} SET ${setValues(parsed)},
      status = CASE WHEN status = 'draft' THEN 'draft'::verification_status ELSE 'pending'::verification_status END,
      submitted_at = CASE WHEN status = 'draft' THEN submitted_at ELSE now() END, updated_at = now()
    WHERE id = ${listing.id}`);
  return c.json({ ok: true });
});

myListingRoutes.post("/:kind/:id/photos", async (c) => {
  const kind = kindOf(c);
  const { listing } = await ownListing(c, kind);
  const form = await c.req.formData().catch(() => null);
  const file = form?.get("file");
  if (!file || typeof file === "string") throw new ApiError(422, "file_required");
  const ext = IMAGE_TYPES[file.type];
  if (!ext) throw new ApiError(422, "file_type_not_allowed");
  if (file.size > 8 * 1024 * 1024) throw new ApiError(422, "file_too_large");
  const db = c.var.db;
  const count = await db.execute<{ n: number }>(sql`SELECT count(*)::int AS n FROM ${T[kind].photos} WHERE ${T[kind].fk} = ${listing.id}`);
  if (Number(count[0].n) >= MAX_PHOTOS) throw new ApiError(422, "too_many_photos");
  const key = `public/${T[kind].folder}/${listing.id}/${randomToken(16)}.${ext}`;
  await putObject(c.env, db, key, file);
  const rows = await db.execute(sql`INSERT INTO ${T[kind].photos} (${T[kind].fk}, object_key, sort_order)
    VALUES (${listing.id}, ${key}, ${Number(count[0].n)}) RETURNING id, object_key AS "objectKey"`);
  return c.json({ photo: rows[0] }, 201);
});

myListingRoutes.delete("/:kind/:id/photos/:photoId", async (c) => {
  const kind = kindOf(c);
  const { listing } = await ownListing(c, kind);
  const photoId = c.req.param("photoId");
  if (!z.string().uuid().safeParse(photoId).success) throw new ApiError(404, "photo_not_found");
  const rows = await c.var.db.execute<{ key: string }>(sql`DELETE FROM ${T[kind].photos} WHERE id = ${photoId} AND ${T[kind].fk} = ${listing.id}
    RETURNING object_key AS key`);
  if (!rows[0]) throw new ApiError(404, "photo_not_found");
  await deleteObject(c.env, c.var.db, rows[0].key);
  return c.json({ ok: true });
});

myListingRoutes.post("/:kind/:id/submit", async (c) => {
  const kind = kindOf(c);
  const { listing } = await ownListing(c, kind);
  if (listing.status === "pending" || listing.status === "approved") return c.json({ ok: true, status: listing.status });
  const photos = await c.var.db.execute<{ n: number }>(sql`SELECT count(*)::int AS n FROM ${T[kind].photos} WHERE ${T[kind].fk} = ${listing.id}`);
  if (Number(photos[0].n) < MIN_PHOTOS[kind]) return c.json({ error: "photos_missing", min: MIN_PHOTOS[kind] }, 422);
  await c.var.db.execute(sql`UPDATE ${T[kind].table} SET status = 'pending', submitted_at = now(), review_note = NULL, updated_at = now() WHERE id = ${listing.id}`);
  return c.json({ ok: true, status: "pending" });
});

myListingRoutes.delete("/:kind/:id", async (c) => {
  const kind = kindOf(c);
  const { listing } = await ownListing(c, kind);
  const db = c.var.db;
  const keys = await db.execute<{ key: string }>(sql`SELECT object_key AS key FROM ${T[kind].photos} WHERE ${T[kind].fk} = ${listing.id}`);
  await db.execute(sql`DELETE FROM ${T[kind].table} WHERE id = ${listing.id}`);
  for (const k of keys) await deleteObject(c.env, db, k.key);
  return c.json({ ok: true });
});

myListingRoutes.post("/:kind/requests/:id/:decision", async (c) => {
  const kind = kindOf(c);
  const pro = await ownBusiness(c, T[kind].proKind);
  const id = c.req.param("id");
  const decision = c.req.param("decision");
  if (!z.string().uuid().safeParse(id).success || (decision !== "accept" && decision !== "decline")) throw new ApiError(404, "request_not_found");
  const { reason } = await parseBody(c, z.object({ reason: z.string().trim().max(500).optional() }));
  const rows = await c.var.db.execute<{ clientId: string; name: string }>(sql`
    UPDATE listing_requests r SET status = ${decision === "accept" ? "accepted" : "declined"}, decided_at = now(),
      decline_reason = ${decision === "decline" ? (reason || null) : null}
    FROM listing_requests r0 LEFT JOIN rental_vehicles rv ON rv.id = r0.vehicle_id LEFT JOIN properties pr ON pr.id = r0.property_id
    WHERE r.id = ${id} AND r0.id = r.id AND r.pro_id = ${pro.id} AND r.kind = ${kind} AND r.status = 'pending'
    RETURNING r.client_id AS "clientId", coalesce(rv.brand || ' ' || rv.model, pr.title) AS name`);
  const r = rows[0];
  if (!r) throw new ApiError(409, "request_not_pending");
  await notify(c.var.db, r.clientId, "listing.request_" + decision,
    decision === "accept" ? { fr: `Demande acceptée : ${r.name}`, en: `Request accepted: ${r.name}` } : { fr: `Demande refusée : ${r.name}`, en: `Request declined: ${r.name}` },
    decision === "accept" ? { fr: `${pro.name} vous contactera pour la suite.`, en: `${pro.name} will contact you about the next steps.` } : (reason ? { fr: reason, en: reason } : null),
    "/activite");
  return c.json({ ok: true });
});

/* ------------------------------------------------------------------ */
/* Administration                                                      */
/* ------------------------------------------------------------------ */

adminListingRoutes.use(async (c, next) => {
  const user = requireUser(c);
  if (!user.adminRole) throw new ApiError(403, "forbidden");
  await next();
});

adminListingRoutes.get("/:kind", async (c) => {
  requirePermission(c, "pros.verify");
  const kind = kindOf(c);
  const { status } = parseQuery(c, z.object({ status: z.enum(["pending", "approved", "rejected", "draft"]).default("pending") }));
  const rows = await c.var.db.execute(sql`
    SELECT ${columns(kind)}, ${company}, ${allPhotos(kind, "v")} AS photos, v.submitted_at AS "submittedAt"
    ${from(kind)} WHERE v.status = ${status}
    ORDER BY coalesce(v.submitted_at, v.updated_at) ${status === "pending" ? sql`ASC` : sql`DESC`} LIMIT 200`);
  return c.json({ listings: rows });
});

adminListingRoutes.post("/:kind/:id/decision", async (c) => {
  const actor = requirePermission(c, "pros.verify");
  const kind = kindOf(c);
  const id = c.req.param("id");
  if (!z.string().uuid().safeParse(id).success) throw new ApiError(404, "listing_not_found");
  const { decision, note } = await parseBody(c, z.object({ decision: z.enum(["approved", "rejected"]), note: z.string().trim().max(1000).optional() }));
  if (decision === "rejected" && !note) throw new ApiError(422, "reason_required");
  const db: Database = c.var.db;
  const allowed = decision === "approved" ? sql`v.status = 'pending'` : sql`v.status IN ('pending', 'approved')`;
  const rows = await db.execute<{ proId: string; userId: string; name: string }>(sql`
    UPDATE ${T[kind].table} v SET status = ${decision}::verification_status, reviewed_by = ${actor.id}, reviewed_at = now(),
      review_note = ${note || null}, updated_at = now()
    FROM pro_profiles pp WHERE v.id = ${id} AND ${allowed} AND pp.id = v.pro_id
    RETURNING pp.id AS "proId", pp.user_id AS "userId", ${kind === "vehicle" ? sql`v.brand || ' ' || v.model` : sql`v.title`} AS name`);
  const l = rows[0] as { proId: string; userId: string; name: string } | undefined;
  if (!l) throw new ApiError(409, "not_pending");
  // « Elle est maintenant visible sur NOHIVO » must hold: the company's profile is published with its first approved listing.
  if (decision === "approved") await db.execute(sql`UPDATE pro_profiles SET published = true, updated_at = now() WHERE id = ${l.proId} AND NOT published`);
  await notify(db, l.userId, "listing." + decision,
    decision === "approved" ? { fr: `Annonce validée : ${l.name}`, en: `Listing approved: ${l.name}` } : { fr: `Annonce refusée : ${l.name}`, en: `Listing declined: ${l.name}` },
    decision === "approved" ? { fr: "Elle est maintenant visible sur NOHIVO.", en: "It is now visible on NOHIVO." } : { fr: note!, en: note! },
    kind === "vehicle" ? "/pro/location" : "/pro/immobilier");
  await audit(c, `${kind}_listing.${decision}`, kind === "vehicle" ? "rental_vehicle" : "property", id, { note });
  return c.json({ ok: true });
});
