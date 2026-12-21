import { Hono, type Context } from "hono";
import { sql, type SQL } from "drizzle-orm";
import { z } from "zod";
import type { AppEnv } from "../env";
import type { Database } from "../db/client";
import { ApiError, parseBody, parseQuery } from "../lib/http";
import { requireUser } from "../lib/session";
import type { SessionUser } from "../env";
import { randomToken } from "../lib/crypto";
import { readImage } from "../lib/images";
import { deleteObject, putObject } from "../lib/storage";
import { audit } from "../lib/audit";
import { logSearch, understandPlace } from "../lib/smartSearch";
import {
  AMENITIES, LODGING_TYPES, POLICIES, UNIT_KINDS, adminsWith, bookingRef, cancelBooking, clientRefundNow, createBooking, freeUnits, loadBooking,
  quoteStay, stayState, tell,
} from "../lib/place";
import { sendPlaceReceipt } from "../lib/placeReceipt";

/**
 * NOHIVO PLACE routes.
 * - placeRoutes (/place): public search, establishment pages and availability.
 * - myPlaceBookingRoutes (/me/place/bookings): the client's bookings (quote, pay, cancel, follow the stay).
 * - placeManageRoutes (/me/place/manage): an establishment's rooms, photos, prices and calendar, for its owner and for
 *   NOHIVO's administrators (permission place.manage). What the owner changes in the texts is flagged for NOHIVO to look at;
 *   photos added by the owner are shown publicly once NOHIVO approves them.
 */
export const placeRoutes = new Hono<AppEnv>();
export const myPlaceBookingRoutes = new Hono<AppEnv>();
export const placeManageRoutes = new Hono<AppEnv>();

type Ctx = Context<AppEnv>;
const dateStr = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const uuid = z.string().uuid();

/* ------------------------------------------------------------------ */
/* Public search                                                       */
/* ------------------------------------------------------------------ */

const ratingSql = (alias: string) => sql`(SELECT round(avg(r.rating)::numeric, 1)::float8 FROM lodging_reviews r WHERE r.establishment_id = ${sql.raw(alias)}.id AND NOT r.hidden)`;
const reviewsSql = (alias: string) => sql`(SELECT count(*)::int FROM lodging_reviews r WHERE r.establishment_id = ${sql.raw(alias)}.id AND NOT r.hidden)`;
const coverSql = (alias: string) => sql`(SELECT ph.object_key FROM lodging_photos ph WHERE ph.establishment_id = ${sql.raw(alias)}.id AND ph.status = 'approved'
  ORDER BY (ph.unit_id IS NULL) DESC, ph.sort_order, ph.created_at LIMIT 1)`;

/** True when a unit has a free room on every night between the two dates. */
const unitFreeSql = (checkin: string, checkout: string) => sql`NOT EXISTS (
  SELECT 1 FROM generate_series(${checkin}::date, ${checkout}::date - 1, interval '1 day') AS d(day)
  WHERE u.quantity <= (SELECT count(*) FROM lodging_bookings bk WHERE bk.unit_id = u.id AND bk.status IN ('confirmed', 'checked_in')
      AND bk.checkin_date <= d.day::date AND bk.checkout_date > d.day::date)
    + coalesce((SELECT sum(bl.quantity) FROM lodging_blocks bl WHERE bl.unit_id = u.id AND bl.start_date <= d.day::date AND bl.end_date > d.day::date), 0))`;

placeRoutes.get("/meta", (c) => c.json({ types: LODGING_TYPES, unitKinds: UNIT_KINDS, amenities: AMENITIES, policies: POLICIES }));

placeRoutes.get("/search", async (c) => {
  const q = parseQuery(c, z.object({
    country: z.string().length(2).toUpperCase().optional(),
    city: uuid.optional(),
    district: z.string().trim().max(120).optional(),
    q: z.string().trim().max(120).optional(),
    type: z.enum(LODGING_TYPES).optional(),
    guests: z.coerce.number().int().min(1).max(50).default(1),
    checkin: dateStr.optional(),
    checkout: dateStr.optional(),
    minPrice: z.coerce.number().int().min(0).optional(),
    maxPrice: z.coerce.number().int().min(0).optional(),
    amenities: z.string().max(400).optional(),
    lat: z.coerce.number().min(-90).max(90).optional(),
    lng: z.coerce.number().min(-180).max(180).optional(),
    radiusKm: z.coerce.number().min(1).max(200).default(15),
    sort: z.enum(["recommended", "price_asc", "price_desc", "rating", "distance"]).default("recommended"),
    page: z.coerce.number().int().min(1).max(100).default(1),
    /** Understood criteria the client removed (« type,city,guests,maxPrice,amenity:pool »). */
    ignore: z.string().max(200).optional(),
    /** 1 = typing in progress: no AI and no journal. */
    live: z.enum(["1"]).optional(),
  }));
  const started = Date.now();
  // NOHIVO SMART SEARCH: the phrase is read (type, equipment, city, guests, price) and fills what the filters leave empty.
  const ignored = new Set((q.ignore ?? "").split(",").filter(Boolean));
  const smart = q.q ? await understandPlace(c.env, c.var.db, q.q, { allowAi: q.live !== "1", country: q.country })
    .catch((e) => { console.error("smart search (place)", e); return null; }) : null;
  const sc = smart?.criteria;
  const used: { type?: string; amenities: string[]; city?: { id: string; name?: string }; guests?: number; maxPrice?: number; cheap?: boolean } = { amenities: [] };
  if (sc) {
    if (sc.type && !q.type && !ignored.has("type")) { q.type = sc.type as NonNullable<typeof q.type>; used.type = sc.type; }
    if (sc.cityId && !q.city && !ignored.has("city")) { q.city = sc.cityId; used.city = { id: sc.cityId, name: sc.cityName }; q.lat = q.lng = undefined; }
    if (sc.guests && !ignored.has("guests")) q.guests = used.guests = sc.guests;
    if (sc.maxPrice !== undefined && q.maxPrice == null && !ignored.has("maxPrice")) q.maxPrice = used.maxPrice = sc.maxPrice;
    if (sc.minPrice !== undefined && q.minPrice == null && !ignored.has("maxPrice")) q.minPrice = sc.minPrice;
    for (const a of sc.amenities ?? []) if (!ignored.has(`amenity:${a}`)) used.amenities.push(a);
    if (sc.cheap && q.sort === "recommended" && !ignored.has("cheap")) { q.sort = "price_asc"; used.cheap = true; }
  }
  // The phrase is read as filters when it asks for a stay; a city or a budget alone next to other words
  // (« iphone à Douala ») keeps the name search, so SEARCH does not list every lodging of the city.
  const asksStay = !!(used.type || used.guests || used.amenities.length || sc?.stay);
  const structured = asksStay || (!!(used.city || used.maxPrice || used.cheap) && !sc?.keywords.length);
  const dates = q.checkin && q.checkout && q.checkout > q.checkin ? { checkin: q.checkin, checkout: q.checkout } : null;
  const wanted = [...new Set([...(q.amenities ?? "").split(","), ...used.amenities].map((a) => a.trim()).filter((a) => (AMENITIES as readonly string[]).includes(a)))];
  const unitOk = sql`u.establishment_id = e.id AND u.active AND u.max_guests >= ${q.guests}
    ${dates ? sql`AND ${unitFreeSql(dates.checkin, dates.checkout)}` : sql``}
    ${q.minPrice != null ? sql`AND u.price_night_minor >= ${q.minPrice}` : sql``}
    ${q.maxPrice != null ? sql`AND u.price_night_minor <= ${q.maxPrice}` : sql``}`;
  // A verified listing whose owner has not added rooms yet still shows (Romaric, 21/12/2026: validated = visible on NOHIVO),
  // without a price, as long as the search sets no dates, price or equipment it could not answer.
  const noRoomsYet = !dates && q.minPrice == null && q.maxPrice == null && !wanted.length && q.guests <= 1 && !used.guests
    ? sql` OR NOT EXISTS (SELECT 1 FROM lodging_units u0 WHERE u0.establishment_id = e.id AND u0.active)` : sql``;
  const where: SQL[] = [sql`e.status = 'verified'`, sql`(EXISTS (SELECT 1 FROM lodging_units u WHERE ${unitOk})${noRoomsYet})`];
  if (q.country && !used.city) where.push(sql`e.country_code = ${q.country}`);
  if (q.city) where.push(sql`e.city_id = ${q.city}`);
  if (q.district) where.push(sql`unaccent(coalesce(e.district, '') || ' ' || e.address) ILIKE unaccent(${"%" + q.district + "%"})`);
  const placeText = sql`unaccent(lower(e.trade_name || ' ' || coalesce(e.district, '') || ' ' || e.address))`;
  if (q.q && !structured) {
    // A name, a district or a close spelling (« hotel la falaise », « bonapriso »).
    const words = sc?.keywords.length ? sc.keywords.join(" ") : q.q;
    where.push(sql`(unaccent(e.trade_name) ILIKE unaccent(${"%" + q.q + "%"}) OR word_similarity(unaccent(lower(${words})), ${placeText}) > 0.45
      OR unaccent(coalesce(e.description, '')) ILIKE unaccent(${"%" + q.q + "%"}))`);
  }
  if (q.type) where.push(sql`e.type = ${q.type}`);
  if (wanted.length) where.push(sql`(e.amenities || coalesce((SELECT array_agg(DISTINCT a) FROM lodging_units uu, unnest(uu.amenities) a WHERE uu.establishment_id = e.id AND uu.active), '{}')) @> ${`{${wanted.join(",")}}`}::text[]`);
  const near = q.lat != null && q.lng != null;
  const distance = near ? sql`(ST_Distance(ST_SetSRID(ST_MakePoint(e.lng::float8, e.lat::float8), 4326)::geography, ST_SetSRID(ST_MakePoint(${q.lng}, ${q.lat}), 4326)::geography) / 1000)` : sql`NULL::float8`;
  if (near) where.push(sql`e.lat IS NOT NULL AND ${distance} <= ${q.radiusKm}`);
  const fromPrice = sql`(SELECT min(u.price_night_minor) FROM lodging_units u WHERE ${unitOk})`;
  const order = {
    recommended: q.q && structured
      ? sql`word_similarity(unaccent(lower(${q.q})), ${placeText} || ' ' || unaccent(lower(coalesce(e.description, '')))) DESC, "rating" DESC NULLS LAST, "reviews" DESC, e.created_at DESC`
      : sql`"rating" DESC NULLS LAST, "reviews" DESC, e.created_at DESC`,
    price_asc: sql`"fromPriceMinor" ASC NULLS LAST`,
    price_desc: sql`"fromPriceMinor" DESC NULLS LAST`,
    rating: sql`"rating" DESC NULLS LAST`,
    distance: near ? sql`"distanceKm" ASC` : sql`e.created_at DESC`,
  }[q.sort];
  const size = 30;
  const rows = await c.var.db.execute(sql`
    SELECT e.id, e.code, e.slug, e.trade_name AS name, e.type, e.stars, e.district, e.address, ci.name AS city, e.country_code AS country,
      e.lat::float8 AS lat, e.lng::float8 AS lng, e.currency_code AS currency, ${fromPrice}::float8 AS "fromPriceMinor",
      ${ratingSql("e")} AS rating, ${reviewsSql("e")} AS reviews, ${coverSql("e")} AS "photoKey", e.amenities, ${distance} AS "distanceKm",
      count(*) OVER()::int AS total
    FROM lodging_establishments e JOIN cities ci ON ci.id = e.city_id
    WHERE ${sql.join(where, sql` AND `)}
    ORDER BY ${order}
    LIMIT ${size} OFFSET ${(q.page - 1) * size}`);
  const total = Number((rows[0] as { total?: number } | undefined)?.total ?? 0);
  let logId: string | null = null;
  if (smart && sc && q.live !== "1" && q.page === 1) {
    logId = await logSearch(c.var.db, {
      domain: "place", query: q.q!, criteria: sc, by: smart.by, neurons: smart.neurons, results: total, alternatives: 0,
      ms: Date.now() - started, userId: c.var.user?.id ?? null, diag: smart.error ? { aiError: smart.error.slice(0, 300) } : undefined,
    });
  }
  const understood = smart && structured ? { ...used, by: smart.by } : null;
  return c.json({ results: rows, total, page: q.page, nights: dates ? Math.round((Date.parse(dates.checkout) - Date.parse(dates.checkin)) / 86400000) : null, understood, logId });
});

/** Everything shown on an establishment's page. Preview (owner, NOHIVO): any status, and photos waiting for approval too. */
export async function establishmentPage(db: Database, where: SQL, opts: { preview?: boolean; checkin?: string; checkout?: string; guests?: number } = {}) {
  const [e] = (await db.execute(sql`
    SELECT e.id, e.code, e.slug, e.trade_name AS name, e.type, e.stars, e.country_code AS country, co.name_fr AS "countryFr", co.name_en AS "countryEn",
      e.city_id AS "cityId", ci.name AS city, ci.timezone, e.district, e.address, e.lat::float8 AS lat, e.lng::float8 AS lng, ${opts.preview ? sql`e.phone` : sql`NULL::text`} AS phone, ${opts.preview ? sql`e.email` : sql`NULL::text`} AS email,
      e.description, e.amenities, to_char(e.checkin_from, 'HH24:MI') AS "checkinFrom", to_char(e.checkout_until, 'HH24:MI') AS "checkoutUntil",
      e.house_rules AS "houseRules", e.cancellation_policy AS "cancellationPolicy", e.currency_code AS currency, e.status,
      e.verified_at AS "verifiedAt", ${ratingSql("e")} AS rating, ${reviewsSql("e")} AS reviews
    FROM lodging_establishments e JOIN cities ci ON ci.id = e.city_id JOIN countries co ON co.code = e.country_code
    WHERE ${where} ${opts.preview ? sql`` : sql`AND e.status = 'verified'`}`)) as unknown as Record<string, unknown>[];
  if (!e) throw new ApiError(404, "place_not_found");
  const photoFilter = opts.preview ? sql`ph.status <> 'rejected'` : sql`ph.status = 'approved'`;
  const [photos, units, reviews, scores] = await Promise.all([
    db.execute(sql`SELECT ph.id, ph.unit_id AS "unitId", ph.object_key AS key, ph.caption, ph.status FROM lodging_photos ph
      WHERE ph.establishment_id = ${e.id as string} AND ${photoFilter} ORDER BY (ph.unit_id IS NULL) DESC, ph.sort_order, ph.created_at`),
    db.execute(sql`SELECT u.id, u.name, u.kind, u.description, u.max_guests AS "maxGuests", u.beds, u.size_m2 AS "sizeM2",
        u.price_night_minor::float8 AS "priceNightMinor", u.stay_fee_minor::float8 AS "stayFeeMinor", u.min_nights AS "minNights", u.amenities
      FROM lodging_units u WHERE u.establishment_id = ${e.id as string} AND u.active ORDER BY u.sort_order, u.price_night_minor`),
    db.execute(sql`SELECT r.id, r.rating, r.scores, r.comment, r.owner_reply AS "ownerReply", r.created_at AS "createdAt", u.first_name AS "firstName",
        to_char(b.checkin_date, 'YYYY-MM') AS "stayMonth"
      FROM lodging_reviews r JOIN users u ON u.id = r.client_id JOIN lodging_bookings b ON b.id = r.booking_id
      WHERE r.establishment_id = ${e.id as string} AND NOT r.hidden ORDER BY r.created_at DESC LIMIT 30`),
    db.execute(sql`SELECT k AS key, round(avg(v::numeric), 1)::float8 AS avg FROM lodging_reviews r, jsonb_each_text(r.scores) AS s(k, v)
      WHERE r.establishment_id = ${e.id as string} AND NOT r.hidden GROUP BY k`),
  ]);
  const unitsOut: Record<string, unknown>[] = [];
  for (const u of units as unknown as { id: string; maxGuests: number }[]) {
    const out: Record<string, unknown> = { ...u };
    if (opts.checkin && opts.checkout && opts.checkout > opts.checkin) {
      try {
        const qt = await quoteStay(db, u.id, opts.checkin, opts.checkout, opts.guests ?? 1);
        out.stay = { available: qt.available, totalMinor: qt.totalMinor, nights: qt.nights };
      } catch (err) {
        out.stay = { available: 0, error: err instanceof ApiError ? err.code : "place_not_available" };
      }
    }
    unitsOut.push(out);
  }
  return { establishment: e, photos, units: unitsOut, reviews, scores };
}

placeRoutes.get("/establishments/:code", async (c) => {
  const p = parseQuery(c, z.object({ checkin: dateStr.optional(), checkout: dateStr.optional(), guests: z.coerce.number().int().min(1).max(50).optional() }));
  const code = c.req.param("code").toUpperCase();
  if (!/^PL\d{5,8}$/.test(code)) throw new ApiError(404, "place_not_found");
  return c.json(await establishmentPage(c.var.db, sql`e.code = ${code}`, p));
});

/* ------------------------------------------------------------------ */
/* Client bookings                                                     */
/* ------------------------------------------------------------------ */

myPlaceBookingRoutes.get("/quote", async (c) => {
  const user = requireUser(c);
  const q = parseQuery(c, z.object({ unitId: uuid, checkin: dateStr, checkout: dateStr, guests: z.coerce.number().int().min(1).max(50) }));
  const db = c.var.db;
  const quote = await quoteStay(db, q.unitId, q.checkin, q.checkout, q.guests);
  const [w] = (await db.execute(sql`SELECT (balance_minor + bonus_minor + commission_minor + place_minor)::float8 AS balance FROM wallets WHERE user_id = ${user.id} AND currency_code = ${quote.currency} AND owner = 'user'`)) as unknown as { balance: number }[];
  return c.json({ ...quote, ownerId: undefined, commissionBp: undefined, walletMinor: Number(w?.balance ?? 0) });
});

myPlaceBookingRoutes.post("/", async (c) => {
  const user = requireUser(c);
  const input = await parseBody(c, z.object({
    unitId: uuid, checkin: dateStr, checkout: dateStr, guests: z.number().int().min(1).max(50),
    guestName: z.string().trim().min(2).max(120), guestPhone: z.string().trim().max(20).optional().nullable(),
    note: z.string().trim().max(1000).optional().nullable(), requestKey: uuid,
  }));
  const db = c.var.db;
  const b = await createBooking(db, user.id, input);
  if (!b.replay && "quote" in b && b.quote) {
    const q = b.quote;
    const ref = bookingRef(b.number);
    const dates = `${input.checkin} → ${input.checkout}`;
    // In the app and on the phone; the e-mail is the full receipt (quittance de paiement), sent just after.
    await tell(c.env, db, user.id, "place.booking.confirmed", { fr: `Réservation confirmée ${ref}`, en: `Booking confirmed ${ref}` },
      { fr: `${q.establishmentName} · ${q.unitName} · ${dates}`, en: `${q.establishmentName} · ${q.unitName} · ${dates}` }, `/hebergement/sejours/${b.id}`);
    await sendPlaceReceipt(c.env, db, b.id);
    await tell(c.env, db, q.ownerId, "place.owner.booking", { fr: `Nouvelle réservation ${ref}`, en: `New booking ${ref}` },
      { fr: `${q.unitName} · ${dates} · ${input.guests} pers.`, en: `${q.unitName} · ${dates} · ${input.guests} guests` }, `/place/reservations/${b.id}`, { email: true });
  }
  return c.json({ id: b.id, number: b.number, reference: bookingRef(b.number) }, b.replay ? 200 : 201);
});

const clientBookingSelect = sql`b.id, b.number, b.status, b.payout_state AS "payoutState", to_char(b.checkin_date, 'YYYY-MM-DD') AS checkin,
  to_char(b.checkout_date, 'YYYY-MM-DD') AS checkout, b.nights, b.guests, b.guest_name AS "guestName", b.unit_name AS "unitName",
  b.total_minor::float8 AS "totalMinor", b.refunded_minor::float8 AS "refundedMinor", b.currency_code AS currency, b.nightly,
  b.nights_minor::float8 AS "nightsMinor", b.stay_fee_minor::float8 AS "stayFeeMinor", b.cancellation_policy AS "cancellationPolicy",
  b.checkin_at AS "checkinAt", b.checkout_at AS "checkoutAt", b.cancelled_at AS "cancelledAt", b.cancelled_by AS "cancelledBy", b.cancel_reason AS "cancelReason",
  b.created_at AS "createdAt", e.id AS "establishmentId", e.code AS "establishmentCode", e.trade_name AS "establishmentName", e.address, e.district,
  ci.name AS city, NULL::text AS phone, e.lat::float8 AS lat, e.lng::float8 AS lng, ${coverSql("e")} AS "photoKey"`;

function withState<T extends { status: string; checkinAt: string; checkoutAt: string; number: string | number }>(rows: T[]) {
  return rows.map((r) => ({ ...r, reference: bookingRef(r.number), ...stayState(r.status, r.checkinAt, r.checkoutAt) }));
}

myPlaceBookingRoutes.get("/", async (c) => {
  const user = requireUser(c);
  const rows = (await c.var.db.execute(sql`SELECT ${clientBookingSelect}
    FROM lodging_bookings b JOIN lodging_establishments e ON e.id = b.establishment_id JOIN cities ci ON ci.id = e.city_id
    WHERE b.client_id = ${user.id} ORDER BY b.checkin_date DESC, b.created_at DESC LIMIT 100`)) as unknown as { status: string; checkinAt: string; checkoutAt: string; number: string }[];
  return c.json({ bookings: withState(rows) });
});

myPlaceBookingRoutes.get("/:id", async (c) => {
  const user = requireUser(c);
  const id = c.req.param("id");
  if (!uuid.safeParse(id).success) throw new ApiError(404, "place_booking_not_found");
  const db = c.var.db;
  const [b] = (await db.execute(sql`SELECT ${clientBookingSelect}, e.checkin_from::text AS "checkinFrom", e.checkout_until::text AS "checkoutUntil",
      e.onsite_contact_name AS "onsiteName", NULL::text AS "onsitePhone",
      EXISTS (SELECT 1 FROM lodging_reviews r WHERE r.booking_id = b.id) AS reviewed
    FROM lodging_bookings b JOIN lodging_establishments e ON e.id = b.establishment_id JOIN cities ci ON ci.id = e.city_id
    WHERE b.id = ${id} AND b.client_id = ${user.id}`)) as unknown as { status: string; checkinAt: string; checkoutAt: string; number: string }[];
  if (!b) throw new ApiError(404, "place_booking_not_found");
  const core = await loadBooking(db, id);
  const refundIfCancelled = core.status === "confirmed" && core.hoursBefore > 0 ? clientRefundNow(core) : null;
  return c.json({ booking: { ...withState([b])[0], refundIfCancelled } });
});

/** Sends the stay's receipt again to the client's e-mail address. */
myPlaceBookingRoutes.post("/:id/receipt", async (c) => {
  const user = requireUser(c);
  const id = c.req.param("id");
  if (!z.string().uuid().safeParse(id).success) throw new ApiError(404, "place_booking_not_found");
  const own = await c.var.db.execute(sql`SELECT 1 FROM lodging_bookings WHERE id = ${id} AND client_id = ${user.id}`);
  if (!own.length) throw new ApiError(404, "place_booking_not_found");
  const result = await sendPlaceReceipt(c.env, c.var.db, id);
  if (result === "no_email") throw new ApiError(422, "email_required");
  if (result !== "sent") throw new ApiError(503, "mail_unavailable");
  return c.json({ ok: true });
});

myPlaceBookingRoutes.post("/:id/cancel", async (c) => {
  const user = requireUser(c);
  const id = c.req.param("id");
  if (!uuid.safeParse(id).success) throw new ApiError(404, "place_booking_not_found");
  const { reason } = await parseBody(c, z.object({ reason: z.string().trim().min(2).max(500) }));
  const db = c.var.db;
  const own = await db.execute(sql`SELECT 1 FROM lodging_bookings WHERE id = ${id} AND client_id = ${user.id}`);
  if (!own.length) throw new ApiError(404, "place_booking_not_found");
  const { booking, refund } = await cancelBooking(db, id, "client", user.id, reason);
  const ref = bookingRef(booking.number);
  await tell(c.env, db, booking.ownerId, "place.owner.cancelled", { fr: `Réservation annulée par le client ${ref}`, en: `Booking cancelled by the guest ${ref}` },
    { fr: `${booking.unitName} · ${booking.checkinDate} → ${booking.checkoutDate}`, en: `${booking.unitName} · ${booking.checkinDate} → ${booking.checkoutDate}` },
    `/place/reservations/${id}`, { email: true });
  await tell(c.env, db, user.id, "place.booking.cancelled", { fr: `Réservation annulée ${ref}`, en: `Booking cancelled ${ref}` },
    refund > 0 ? { fr: "Le remboursement est sur votre portefeuille NOHIVO.", en: "The refund is in your NOHIVO wallet." } : null, `/hebergement/sejours/${id}`, { email: true });
  return c.json({ ok: true, refundMinor: refund });
});

/* ------------------------------------------------------------------ */
/* Managing an establishment: owner or NOHIVO                          */
/* ------------------------------------------------------------------ */

interface Access { id: string; ownerId: string; asAdmin: boolean; currency: string }

/** The establishment, if this person owns it or is a NOHIVO administrator allowed to manage NOHIVO PLACE. */
export async function manageAccess(c: Ctx, id: string): Promise<Access> {
  const user = requireUser(c);
  if (!uuid.safeParse(id).success) throw new ApiError(404, "place_not_found");
  const [e] = (await c.var.db.execute(sql`SELECT id, owner_id AS "ownerId", currency_code AS currency, status FROM lodging_establishments WHERE id = ${id}`)) as unknown as
    { id: string; ownerId: string; currency: string; status: string }[];
  if (!e) throw new ApiError(404, "place_not_found");
  const asAdmin = user.permissions.includes("place.manage");
  if (e.ownerId !== user.id && !asAdmin) throw new ApiError(404, "place_not_found");
  if (e.ownerId === user.id && !asAdmin && e.status === "suspended") throw new ApiError(403, "place_suspended");
  return { id: e.id, ownerId: e.ownerId, asAdmin, currency: e.currency };
}

/** Owner's own changes are flagged for NOHIVO to look at again. */
async function flagReview(db: Database, a: Access, user: SessionUser) {
  if (a.ownerId === user.id && !user.permissions.includes("place.manage")) {
    await db.execute(sql`UPDATE lodging_establishments SET needs_review = true, updated_at = now() WHERE id = ${a.id}`);
  }
}

placeManageRoutes.get("/", async (c) => {
  const user = requireUser(c);
  const rows = await c.var.db.execute(sql`SELECT e.id, e.code, e.trade_name AS name, e.type, e.status, ci.name AS city, ${coverSql("e")} AS "photoKey"
    FROM lodging_establishments e JOIN cities ci ON ci.id = e.city_id WHERE e.owner_id = ${user.id} ORDER BY e.created_at`);
  return c.json({ establishments: rows });
});

placeManageRoutes.get("/:id", async (c) => {
  const a = await manageAccess(c, c.req.param("id"));
  const db = c.var.db;
  const [e] = (await db.execute(sql`SELECT e.id, e.code, e.slug, e.owner_id AS "ownerId", e.trade_name AS name, e.type, e.stars, e.country_code AS country,
      e.city_id AS "cityId", ci.name AS city, e.district, e.address, e.lat::float8 AS lat, e.lng::float8 AS lng, e.phone, e.email, e.description, e.amenities,
      to_char(e.checkin_from, 'HH24:MI') AS "checkinFrom", to_char(e.checkout_until, 'HH24:MI') AS "checkoutUntil", e.house_rules AS "houseRules",
      e.cancellation_policy AS "cancellationPolicy", e.currency_code AS currency, e.commission_bp AS "commissionBp", e.onsite_contact_name AS "onsiteName",
      e.onsite_contact_phone AS "onsitePhone", e.safety_info AS "safetyInfo", e.status, e.status_note AS "statusNote", e.needs_review AS "needsReview",
      e.verified_at AS "verifiedAt", e.created_at AS "createdAt"
    FROM lodging_establishments e JOIN cities ci ON ci.id = e.city_id WHERE e.id = ${a.id}`)) as unknown as Record<string, unknown>[];
  const [units, photos, blocks, rates] = await Promise.all([
    db.execute(sql`SELECT u.id, u.name, u.kind, u.description, u.max_guests AS "maxGuests", u.beds, u.size_m2 AS "sizeM2", u.quantity,
        u.price_night_minor::float8 AS "priceNightMinor", u.stay_fee_minor::float8 AS "stayFeeMinor", u.min_nights AS "minNights", u.max_nights AS "maxNights",
        u.amenities, u.active, u.sort_order AS "sortOrder"
      FROM lodging_units u WHERE u.establishment_id = ${a.id} ORDER BY u.active DESC, u.sort_order, u.created_at`),
    db.execute(sql`SELECT id, unit_id AS "unitId", object_key AS key, caption, status, sort_order AS "sortOrder" FROM lodging_photos
      WHERE establishment_id = ${a.id} ORDER BY (unit_id IS NULL) DESC, sort_order, created_at`),
    db.execute(sql`SELECT bl.id, bl.unit_id AS "unitId", to_char(bl.start_date, 'YYYY-MM-DD') AS start, to_char(bl.end_date, 'YYYY-MM-DD') AS "end",
        bl.quantity, bl.reason FROM lodging_blocks bl JOIN lodging_units u ON u.id = bl.unit_id
      WHERE u.establishment_id = ${a.id} AND bl.end_date >= current_date ORDER BY bl.start_date`),
    db.execute(sql`SELECT r.id, r.unit_id AS "unitId", to_char(r.start_date, 'YYYY-MM-DD') AS start, to_char(r.end_date, 'YYYY-MM-DD') AS "end",
        r.price_night_minor::float8 AS "priceNightMinor", r.label FROM lodging_rates r JOIN lodging_units u ON u.id = r.unit_id
      WHERE u.establishment_id = ${a.id} AND r.end_date >= current_date ORDER BY r.start_date`),
  ]);
  return c.json({ establishment: e, units, photos, blocks, rates, asAdmin: a.asAdmin });
});

/** Preview of the public page, as clients will see it (photos waiting for approval included). */
placeManageRoutes.get("/:id/preview", async (c) => {
  const a = await manageAccess(c, c.req.param("id"));
  return c.json(await establishmentPage(c.var.db, sql`e.id = ${a.id}`, { preview: true }));
});

const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const ownerEditable = z.object({
  description: z.string().trim().max(6000).optional(),
  amenities: z.array(z.enum(AMENITIES)).max(40).optional(),
  checkinFrom: time.optional(),
  checkoutUntil: time.optional(),
  houseRules: z.string().trim().max(3000).nullable().optional(),
  cancellationPolicy: z.enum(POLICIES).optional(),
  phone: z.string().trim().min(6).max(20).optional(),
  email: z.string().trim().email().max(254).nullable().optional(),
  onsiteName: z.string().trim().max(120).nullable().optional(),
  onsitePhone: z.string().trim().max(20).nullable().optional(),
  safetyInfo: z.string().trim().max(3000).nullable().optional(),
});

placeManageRoutes.patch("/:id", async (c) => {
  const user = requireUser(c);
  const a = await manageAccess(c, c.req.param("id"));
  const p = await parseBody(c, ownerEditable);
  const sets: SQL[] = [];
  const col = (name: string, v: unknown) => sets.push(sql`${sql.raw(name)} = ${v}`);
  if (p.description !== undefined) col("description", p.description);
  if (p.amenities !== undefined) sets.push(sql`amenities = ${`{${p.amenities.join(",")}}`}::text[]`);
  if (p.checkinFrom !== undefined) sets.push(sql`checkin_from = ${p.checkinFrom}::time`);
  if (p.checkoutUntil !== undefined) sets.push(sql`checkout_until = ${p.checkoutUntil}::time`);
  if (p.houseRules !== undefined) col("house_rules", p.houseRules);
  if (p.cancellationPolicy !== undefined) col("cancellation_policy", p.cancellationPolicy);
  if (p.phone !== undefined) col("phone", p.phone);
  if (p.email !== undefined) col("email", p.email);
  if (p.onsiteName !== undefined) col("onsite_contact_name", p.onsiteName);
  if (p.onsitePhone !== undefined) col("onsite_contact_phone", p.onsitePhone);
  if (p.safetyInfo !== undefined) col("safety_info", p.safetyInfo);
  if (!sets.length) return c.json({ ok: true });
  await c.var.db.execute(sql`UPDATE lodging_establishments SET ${sql.join(sets, sql`, `)}, updated_at = now() WHERE id = ${a.id}`);
  await flagReview(c.var.db, a, user);
  await audit(c, "place.establishment.updated", "lodging_establishment", a.id, { fields: Object.keys(p) });
  return c.json({ ok: true });
});

const unitInput = z.object({
  name: z.string().trim().min(2).max(120),
  kind: z.enum(UNIT_KINDS),
  description: z.string().trim().max(4000).default(""),
  maxGuests: z.number().int().min(1).max(50),
  beds: z.string().trim().max(120).nullable().optional(),
  sizeM2: z.number().int().min(1).max(100000).nullable().optional(),
  quantity: z.number().int().min(1).max(500),
  priceNightMinor: z.number().int().positive().max(1e12),
  stayFeeMinor: z.number().int().min(0).max(1e12).default(0),
  minNights: z.number().int().min(1).max(365).default(1),
  maxNights: z.number().int().min(1).max(365).default(90),
  amenities: z.array(z.enum(AMENITIES)).max(40).default([]),
  active: z.boolean().default(true),
  sortOrder: z.number().int().min(0).max(10000).default(100),
});

placeManageRoutes.post("/:id/units", async (c) => {
  const user = requireUser(c);
  const a = await manageAccess(c, c.req.param("id"));
  const u = await parseBody(c, unitInput);
  if (u.maxNights < u.minNights) throw new ApiError(422, "place_nights_invalid");
  const [row] = (await c.var.db.execute(sql`INSERT INTO lodging_units (establishment_id, name, kind, description, max_guests, beds, size_m2, quantity,
      price_night_minor, stay_fee_minor, min_nights, max_nights, amenities, active, sort_order)
    VALUES (${a.id}, ${u.name}, ${u.kind}, ${u.description}, ${u.maxGuests}, ${u.beds ?? null}, ${u.sizeM2 ?? null}, ${u.quantity}, ${u.priceNightMinor},
      ${u.stayFeeMinor}, ${u.minNights}, ${u.maxNights}, ${`{${u.amenities.join(",")}}`}::text[], ${u.active}, ${u.sortOrder}) RETURNING id`)) as unknown as { id: string }[];
  await flagReview(c.var.db, a, user);
  await audit(c, "place.unit.created", "lodging_unit", row.id, { establishmentId: a.id });
  return c.json({ id: row.id }, 201);
});

placeManageRoutes.put("/:id/units/:unitId", async (c) => {
  const user = requireUser(c);
  const a = await manageAccess(c, c.req.param("id"));
  const unitId = c.req.param("unitId");
  if (!uuid.safeParse(unitId).success) throw new ApiError(404, "place_unit_not_found");
  const u = await parseBody(c, unitInput);
  if (u.maxNights < u.minNights) throw new ApiError(422, "place_nights_invalid");
  const db = c.var.db;
  // Fewer rooms than the bookings already made for a night: refused, so no paid stay loses its room.
  const [busy] = (await db.execute(sql`SELECT coalesce(max(n), 0)::int AS n FROM (
      SELECT count(*) AS n FROM lodging_bookings b, generate_series(b.checkin_date, b.checkout_date - 1, interval '1 day') d(day)
      WHERE b.unit_id = ${unitId} AND b.status IN ('confirmed', 'checked_in') AND d.day >= current_date GROUP BY d.day) t`)) as unknown as { n: number }[];
  if (u.quantity < Number(busy?.n ?? 0)) throw new ApiError(409, "place_quantity_below_bookings");
  const rows = await db.execute(sql`UPDATE lodging_units SET name = ${u.name}, kind = ${u.kind}, description = ${u.description}, max_guests = ${u.maxGuests},
      beds = ${u.beds ?? null}, size_m2 = ${u.sizeM2 ?? null}, quantity = ${u.quantity}, price_night_minor = ${u.priceNightMinor}, stay_fee_minor = ${u.stayFeeMinor},
      min_nights = ${u.minNights}, max_nights = ${u.maxNights}, amenities = ${`{${u.amenities.join(",")}}`}::text[], active = ${u.active},
      sort_order = ${u.sortOrder}, updated_at = now()
    WHERE id = ${unitId} AND establishment_id = ${a.id} RETURNING id`);
  if (!rows.length) throw new ApiError(404, "place_unit_not_found");
  await flagReview(db, a, user);
  await audit(c, "place.unit.updated", "lodging_unit", unitId, { priceNightMinor: u.priceNightMinor, quantity: u.quantity, active: u.active });
  return c.json({ ok: true });
});

/** Units with bookings are never deleted (they stay in the history); they are switched off instead. */
placeManageRoutes.delete("/:id/units/:unitId", async (c) => {
  const a = await manageAccess(c, c.req.param("id"));
  const unitId = c.req.param("unitId");
  if (!uuid.safeParse(unitId).success) throw new ApiError(404, "place_unit_not_found");
  const db = c.var.db;
  const future = await db.execute(sql`SELECT 1 FROM lodging_bookings WHERE unit_id = ${unitId} AND status IN ('confirmed', 'checked_in') LIMIT 1`);
  if (future.length) throw new ApiError(409, "place_unit_has_bookings");
  const any = await db.execute(sql`SELECT 1 FROM lodging_bookings WHERE unit_id = ${unitId} LIMIT 1`);
  if (any.length) await db.execute(sql`UPDATE lodging_units SET active = false, updated_at = now() WHERE id = ${unitId} AND establishment_id = ${a.id}`);
  else {
    const photos = (await db.execute(sql`DELETE FROM lodging_photos WHERE unit_id = ${unitId} RETURNING object_key AS key`)) as unknown as { key: string }[];
    await db.execute(sql`DELETE FROM lodging_units WHERE id = ${unitId} AND establishment_id = ${a.id}`);
    for (const p of photos) await deleteObject(c.env, db, p.key).catch(() => undefined);
  }
  await audit(c, "place.unit.removed", "lodging_unit", unitId);
  return c.json({ ok: true, archived: any.length > 0 });
});

placeManageRoutes.post("/:id/photos", async (c) => {
  const user = requireUser(c);
  const a = await manageAccess(c, c.req.param("id"));
  const db = c.var.db;
  const unitId = c.req.query("unitId") || null;
  if (unitId) {
    const ok = await db.execute(sql`SELECT 1 FROM lodging_units WHERE id = ${unitId} AND establishment_id = ${a.id}`);
    if (!ok.length) throw new ApiError(404, "place_unit_not_found");
  }
  const [count] = (await db.execute(sql`SELECT count(*)::int AS n FROM lodging_photos WHERE establishment_id = ${a.id}`)) as unknown as { n: number }[];
  if (Number(count.n) >= 120) throw new ApiError(422, "too_many_photos");
  const { file, ext } = await readImage(c, 8 * 1024 * 1024);
  const key = `public/place/${a.id}/${randomToken(16)}.${ext}`;
  await putObject(c.env, db, key, file);
  // NOHIVO's own uploads are approved at once; the owner's wait for NOHIVO.
  const status = user.permissions.includes("place.manage") ? "approved" : "pending";
  const [row] = (await db.execute(sql`INSERT INTO lodging_photos (establishment_id, unit_id, object_key, sort_order, status, uploaded_by)
    VALUES (${a.id}, ${unitId}, ${key}, ${Number(count.n) * 10 + 10}, ${status}, ${user.id}) RETURNING id, object_key AS key, status`)) as unknown as { id: string }[];
  if (status === "pending") {
    await flagReview(db, a, user);
    for (const ad of await adminsWith(db, "place.manage")) {
      await tell(c.env, db, ad.id, "place.admin.photo", { fr: "NOHIVO PLACE : photo à valider", en: "NOHIVO PLACE: photo to approve" }, null, `/admin/place/${a.id}`);
    }
  }
  return c.json({ photo: row }, 201);
});

placeManageRoutes.patch("/:id/photos/:photoId", async (c) => {
  const a = await manageAccess(c, c.req.param("id"));
  const photoId = c.req.param("photoId");
  if (!uuid.safeParse(photoId).success) throw new ApiError(404, "photo_not_found");
  const p = await parseBody(c, z.object({ caption: z.string().trim().max(120).nullable().optional(), sortOrder: z.number().int().min(0).max(100000).optional(),
    unitId: uuid.nullable().optional() }));
  const db = c.var.db;
  if (p.unitId) {
    const ok = await db.execute(sql`SELECT 1 FROM lodging_units WHERE id = ${p.unitId} AND establishment_id = ${a.id}`);
    if (!ok.length) throw new ApiError(404, "place_unit_not_found");
  }
  const rows = await db.execute(sql`UPDATE lodging_photos SET
      caption = ${p.caption === undefined ? sql`caption` : p.caption}, sort_order = ${p.sortOrder ?? sql`sort_order`},
      unit_id = ${p.unitId === undefined ? sql`unit_id` : p.unitId}
    WHERE id = ${photoId} AND establishment_id = ${a.id} RETURNING id`);
  if (!rows.length) throw new ApiError(404, "photo_not_found");
  return c.json({ ok: true });
});

/** New order of the photos: the list of photo ids, first shown first. */
placeManageRoutes.post("/:id/photos/order", async (c) => {
  const a = await manageAccess(c, c.req.param("id"));
  const { ids } = await parseBody(c, z.object({ ids: z.array(uuid).min(1).max(120) }));
  let i = 0;
  for (const id of ids) {
    i += 10;
    await c.var.db.execute(sql`UPDATE lodging_photos SET sort_order = ${i} WHERE id = ${id} AND establishment_id = ${a.id}`);
  }
  return c.json({ ok: true });
});

placeManageRoutes.delete("/:id/photos/:photoId", async (c) => {
  const a = await manageAccess(c, c.req.param("id"));
  const photoId = c.req.param("photoId");
  if (!uuid.safeParse(photoId).success) throw new ApiError(404, "photo_not_found");
  const db = c.var.db;
  const [row] = (await db.execute(sql`DELETE FROM lodging_photos WHERE id = ${photoId} AND establishment_id = ${a.id} RETURNING object_key AS key`)) as unknown as { key: string }[];
  if (!row) throw new ApiError(404, "photo_not_found");
  await deleteObject(c.env, db, row.key).catch(() => undefined);
  return c.json({ ok: true });
});

async function unitOf(c: Ctx, a: Access) {
  const unitId = c.req.param("unitId");
  if (!unitId || !uuid.safeParse(unitId).success) throw new ApiError(404, "place_unit_not_found");
  const [u] = (await c.var.db.execute(sql`SELECT id, quantity FROM lodging_units WHERE id = ${unitId} AND establishment_id = ${a.id}`)) as unknown as { id: string; quantity: number }[];
  if (!u) throw new ApiError(404, "place_unit_not_found");
  return u;
}

/** Blocks dates (end excluded). Never more rooms than are free on those nights: a paid booking keeps its room. */
placeManageRoutes.post("/:id/units/:unitId/blocks", async (c) => {
  const user = requireUser(c);
  const a = await manageAccess(c, c.req.param("id"));
  const u = await unitOf(c, a);
  const p = await parseBody(c, z.object({ start: dateStr, end: dateStr, quantity: z.number().int().min(1).max(500).optional(), reason: z.string().trim().max(200).optional() }));
  if (p.end <= p.start) throw new ApiError(422, "place_dates_invalid");
  const db = c.var.db;
  const id = await db.transaction(async (tx) => {
    await tx.execute(sql`SELECT id FROM lodging_units WHERE id = ${u.id} FOR UPDATE`);
    const free = await freeUnits(tx, u.id, p.start, p.end);
    const qty = p.quantity ?? free;
    if (qty < 1 || qty > free) throw new ApiError(409, "place_block_conflict");
    const [row] = (await tx.execute(sql`INSERT INTO lodging_blocks (unit_id, start_date, end_date, quantity, reason, created_by)
      VALUES (${u.id}, ${p.start}::date, ${p.end}::date, ${qty}, ${p.reason ?? null}, ${user.id}) RETURNING id`)) as unknown as { id: string }[];
    return row.id;
  });
  return c.json({ id }, 201);
});

placeManageRoutes.delete("/:id/units/:unitId/blocks/:blockId", async (c) => {
  const a = await manageAccess(c, c.req.param("id"));
  const u = await unitOf(c, a);
  const rows = await c.var.db.execute(sql`DELETE FROM lodging_blocks WHERE id = ${c.req.param("blockId")} AND unit_id = ${u.id} RETURNING id`);
  if (!rows.length) throw new ApiError(404, "not_found");
  return c.json({ ok: true });
});

placeManageRoutes.post("/:id/units/:unitId/rates", async (c) => {
  const a = await manageAccess(c, c.req.param("id"));
  const u = await unitOf(c, a);
  const p = await parseBody(c, z.object({ start: dateStr, end: dateStr, priceNightMinor: z.number().int().positive().max(1e12), label: z.string().trim().max(80).optional() }));
  if (p.end <= p.start) throw new ApiError(422, "place_dates_invalid");
  const [row] = (await c.var.db.execute(sql`INSERT INTO lodging_rates (unit_id, start_date, end_date, price_night_minor, label)
    VALUES (${u.id}, ${p.start}::date, ${p.end}::date, ${p.priceNightMinor}, ${p.label ?? null}) RETURNING id`)) as unknown as { id: string }[];
  await audit(c, "place.rate.created", "lodging_unit", u.id, p);
  return c.json({ id: row.id }, 201);
});

placeManageRoutes.delete("/:id/units/:unitId/rates/:rateId", async (c) => {
  const a = await manageAccess(c, c.req.param("id"));
  const u = await unitOf(c, a);
  const rows = await c.var.db.execute(sql`DELETE FROM lodging_rates WHERE id = ${c.req.param("rateId")} AND unit_id = ${u.id} RETURNING id`);
  if (!rows.length) throw new ApiError(404, "not_found");
  return c.json({ ok: true });
});

/** Calendar: for each unit and day, rooms booked, blocked and free. */
placeManageRoutes.get("/:id/calendar", async (c) => {
  const a = await manageAccess(c, c.req.param("id"));
  const p = parseQuery(c, z.object({ from: dateStr, days: z.coerce.number().int().min(1).max(92).default(31) }));
  const rows = await c.var.db.execute(sql`
    SELECT u.id AS "unitId", to_char(d.day, 'YYYY-MM-DD') AS day, u.quantity,
      (SELECT count(*)::int FROM lodging_bookings bk WHERE bk.unit_id = u.id AND bk.status IN ('confirmed', 'checked_in', 'completed')
        AND bk.checkin_date <= d.day::date AND bk.checkout_date > d.day::date) AS booked,
      coalesce((SELECT sum(bl.quantity)::int FROM lodging_blocks bl WHERE bl.unit_id = u.id AND bl.start_date <= d.day::date AND bl.end_date > d.day::date), 0) AS blocked,
      coalesce((SELECT r.price_night_minor FROM lodging_rates r WHERE r.unit_id = u.id AND r.start_date <= d.day::date AND r.end_date > d.day::date
        ORDER BY r.created_at DESC LIMIT 1), u.price_night_minor)::float8 AS "priceMinor"
    FROM lodging_units u CROSS JOIN generate_series(${p.from}::date, ${p.from}::date + ${p.days - 1}, interval '1 day') AS d(day)
    WHERE u.establishment_id = ${a.id} AND u.active ORDER BY u.sort_order, u.created_at, d.day`);
  return c.json({ days: rows });
});
