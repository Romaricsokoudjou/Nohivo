import { Hono, type Context } from "hono";
import { sql } from "drizzle-orm";
import { z } from "zod";
import type { AppEnv } from "../env";
import type { Database } from "../db/client";
import { ApiError, parseBody, parseQuery } from "../lib/http";
import { requireUser } from "../lib/session";
import { randomToken } from "../lib/crypto";
import { notify } from "../lib/notify";
import { getObject, putObject } from "../lib/storage";
import { createCommission } from "../lib/commissions";
import { move, refundBooking, releaseBooking, payBooking, walletId } from "../lib/wallet";
import { sendPushToUser } from "../lib/webpush";
import { lessonForRequest } from "./lessons";
import { conversationOpen } from "./messages";
import { requireLaunchedCity } from "../lib/launch";
import { proPubliclyVisibleSql } from "../lib/proAccount";
import { alertAdminsOfReports } from "./cases";

/**
 * Service requests, quotes, bookings, reviews, disputes and reports.
 *
 * Flow: the client sends a request to a professional (optionally asking for a quote).
 * The professional either accepts it with a date (booking) or sends a quote that the
 * client accepts. The booking then moves accepted -> in_progress -> completed, and the
 * client confirms it, which records the commission and unlocks the review.
 */
export const jobsRoutes = new Hono<AppEnv>();

type Ctx = Context<AppEnv>;
type Role = "client" | "pro";

interface RequestRow {
  id: string;
  clientId: string;
  proId: string;
  proUserId: string;
  proName: string;
  clientName: string;
  tradeId: string;
  categoryId: string;
  cityId: string;
  countryCode: string;
  currencyCode: string;
  location: "at_home" | "at_workshop" | "online";
  address: string | null;
  title: string;
  status: string;
  /** A WORKERS mission: price fixed when ordered, paid at the end (Romaric, 2026-12-22). */
  dispatch: boolean;
}

async function loadRequest(c: Ctx, id: string): Promise<{ req: RequestRow; role: Role }> {
  const user = requireUser(c);
  if (!z.string().uuid().safeParse(id).success) throw new ApiError(404, "request_not_found");
  const rows = await c.var.db.execute(sql`
    SELECT r.id, r.client_id AS "clientId", r.pro_id AS "proId", pp.user_id AS "proUserId", pp.display_name AS "proName",
           cu.first_name || ' ' || cu.last_name AS "clientName",
           r.trade_id AS "tradeId", t.category_id AS "categoryId", r.city_id AS "cityId", ci.country_code AS "countryCode",
           co.currency_code AS "currencyCode", r.location, r.address, r.title, r.status, r.dispatch
    FROM service_requests r
    JOIN pro_profiles pp ON pp.id = r.pro_id
    JOIN users cu ON cu.id = r.client_id
    JOIN trades t ON t.id = r.trade_id
    JOIN cities ci ON ci.id = r.city_id
    JOIN countries co ON co.code = ci.country_code
    WHERE r.id = ${id}`);
  const req = rows[0] as unknown as RequestRow | undefined;
  if (!req) throw new ApiError(404, "request_not_found");
  if (req.clientId === user.id) return { req, role: "client" };
  if (req.proUserId === user.id) return { req, role: "pro" };
  // Company staff: owners and managers handle every job of the company, technicians the jobs assigned to them.
  const staff = await c.var.db.execute(sql`
    SELECT m.role FROM company_members m JOIN pro_profiles pp ON pp.company_id = m.company_id
    WHERE pp.id = ${req.proId} AND m.user_id = ${user.id}
      AND (m.role IN ('owner', 'manager')
           OR EXISTS (SELECT 1 FROM bookings b WHERE b.request_id = ${req.id} AND b.assigned_member_id = ${user.id}))`);
  if (staff.length) return { req, role: "pro" };
  throw new ApiError(404, "request_not_found");
}

function requireRole(role: Role, expected: Role) {
  if (role !== expected) throw new ApiError(403, "forbidden");
}

const link = (id: string) => `/demandes/${id}`;

/* ------------------------------------------------------------------ */
/* Requests                                                            */
/* ------------------------------------------------------------------ */

const createRequestSchema = z.object({
  proSlug: z.string().min(1).max(160),
  tradeId: z.string().uuid(),
  location: z.enum(["at_home", "at_workshop"]),
  cityId: z.string().uuid(),
  address: z.string().trim().max(255).optional(),
  title: z.string().trim().min(3).max(160),
  description: z.string().trim().min(10).max(4000),
  wantsQuote: z.boolean().default(false),
  preferredDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  preferredTime: z.string().trim().max(40).optional(),
  /** Position shared by the client (job at home), for the professional's map and route. */
  lat: z.number().min(-90).max(90).optional(),
  lng: z.number().min(-180).max(180).optional(),
});

jobsRoutes.post("/requests", async (c) => {
  const user = requireUser(c);
  const input = await parseBody(c, createRequestSchema);
  const db = c.var.db;
  const pros = await db.execute(sql`
    SELECT pp.id, pp.user_id AS "userId", pp.offers_home_service AS "home", pp.offers_workshop_service AS "workshop"
    FROM pro_profiles pp JOIN users u ON u.id = pp.user_id
    WHERE pp.slug = ${input.proSlug} AND ${proPubliclyVisibleSql}`);
  const pro = pros[0] as { id: string; userId: string; home: boolean; workshop: boolean } | undefined;
  if (!pro) throw new ApiError(404, "pro_not_found");
  if (pro.userId === user.id) throw new ApiError(422, "cannot_request_self");
  if (input.location === "at_home" && !pro.home) throw new ApiError(422, "location_not_offered");
  if (input.location === "at_workshop" && !pro.workshop) throw new ApiError(422, "location_not_offered");
  if (input.location === "at_home" && !input.address) throw new ApiError(422, "address_required");
  const offered = await db.execute(sql`SELECT 1 FROM pro_trades WHERE pro_id = ${pro.id} AND trade_id = ${input.tradeId}`);
  if (!offered.length) throw new ApiError(422, "trade_not_offered");
  await requireLaunchedCity(db, input.cityId);
  const hasPoint = input.location === "at_home" && input.lat != null && input.lng != null;

  // Light anti-spam: at most 10 open requests per client per day.
  const recent = await db.execute(sql`SELECT count(*)::int AS n FROM service_requests
    WHERE client_id = ${user.id} AND created_at > now() - interval '1 day'`);
  if (Number((recent[0] as { n: number }).n) >= 10) throw new ApiError(429, "too_many_service_requests");

  const rows = await db.execute(sql`
    INSERT INTO service_requests (client_id, trade_id, pro_id, city_id, location, address, title, description,
                                  wants_quote, preferred_date, preferred_time, client_lat, client_lng)
    VALUES (${user.id}, ${input.tradeId}, ${pro.id}, ${input.cityId}, ${input.location}, ${input.address ?? null},
            ${input.title}, ${input.description}, ${input.wantsQuote}, ${input.preferredDate ?? null}, ${input.preferredTime ?? null},
            ${hasPoint ? input.lat! : null}, ${hasPoint ? input.lng! : null})
    RETURNING id`);
  const id = (rows[0] as { id: string }).id;
  await db.execute(sql`INSERT INTO user_roles (user_id, role) VALUES (${user.id}, 'client') ON CONFLICT DO NOTHING`);
  await notify(
    db,
    pro.userId,
    "request.new",
    input.wantsQuote
      ? { fr: "Nouvelle demande de devis", en: "New quote request" }
      : { fr: "Nouvelle demande d'intervention", en: "New service request" },
    { fr: input.title, en: input.title },
    link(id),
  );
  return c.json({ request: { id } }, 201);
});

const listSchema = z.object({ as: z.enum(["client", "pro"]).default("client"), trade: z.string().max(80).optional() });

jobsRoutes.get("/requests", async (c) => {
  const user = requireUser(c);
  const { as, trade } = parseQuery(c, listSchema);
  const lang = user.language === "en" ? "en" : "fr";
  const who = as === "client"
    ? sql`r.client_id = ${user.id}`
    : sql`(pp.user_id = ${user.id}
        OR pp.company_id IN (SELECT company_id FROM company_members WHERE user_id = ${user.id} AND role IN ('owner', 'manager'))
        OR b.assigned_member_id = ${user.id})`;
  const rows = await c.var.db.execute(sql`
    SELECT r.id, r.title, r.status, r.location, r.wants_quote AS "wantsQuote", r.created_at AS "createdAt",
           tt.name AS trade, ci.name AS city, pp.display_name AS "proName", pp.slug AS "proSlug",
           cu.first_name || ' ' || left(cu.last_name, 1) || '.' AS "clientName",
           b.id AS "bookingId", b.status AS "bookingStatus", b.scheduled_at AS "scheduledAt",
           (SELECT count(*)::int FROM quotes q WHERE q.request_id = r.id AND q.status = 'sent') AS "pendingQuotes",
           ${as === "pro" ? sql`CASE WHEN r.client_lat IS NOT NULL AND pp.location IS NOT NULL
             THEN round((ST_Distance(pp.location, ST_SetSRID(ST_MakePoint(r.client_lng, r.client_lat), 4326)::geography) / 1000)::numeric, 1)::float8 END` : sql`NULL::float8`} AS "distanceKm"
    FROM service_requests r
    JOIN pro_profiles pp ON pp.id = r.pro_id
    JOIN users cu ON cu.id = r.client_id
    JOIN cities ci ON ci.id = r.city_id
    JOIN trade_translations tt ON tt.trade_id = r.trade_id AND tt.language = ${lang}
    LEFT JOIN bookings b ON b.request_id = r.id
    WHERE ${who} ${trade ? sql`AND r.trade_id = (SELECT id FROM trades WHERE slug = ${trade})` : sql``}
    ORDER BY coalesce(b.updated_at, r.updated_at) DESC
    LIMIT 100`);
  return c.json({ requests: rows });
});

jobsRoutes.get("/requests/:id", async (c) => {
  const { req, role } = await loadRequest(c, c.req.param("id"));
  const user = requireUser(c);
  const lang = user.language === "en" ? "en" : "fr";
  const db = c.var.db;
  const [detail] = await db.execute(sql`
    SELECT r.id, r.title, r.description, r.status, r.location, r.address, r.wants_quote AS "wantsQuote",
           r.preferred_date AS "preferredDate", r.preferred_time AS "preferredTime", r.created_at AS "createdAt",
           tt.name AS trade, ci.name AS city,
           pp.id AS "proId", pp.slug AS "proSlug", pp.display_name AS "proName", NULL::text AS "proPhone",
           pp.workshop_address AS "workshopAddress",
           cu.first_name || ' ' || cu.last_name AS "clientName", NULL::text AS "clientPhone",
           r.decline_reason AS "declineReason", r.declined_at AS "declinedAt",
           r.client_lat AS "clientLat", r.client_lng AS "clientLng",
           r.dispatch, r.base_minor::float8 AS "baseMinor", r.travel_minor::float8 AS "travelMinor", r.travel_km::float8 AS "travelKm",
           CASE WHEN pp.location IS NOT NULL THEN ST_Y(pp.location::geometry) END AS "proLat",
           CASE WHEN pp.location IS NOT NULL THEN ST_X(pp.location::geometry) END AS "proLng",
           CASE WHEN r.client_lat IS NOT NULL AND pp.location IS NOT NULL
             THEN round((ST_Distance(pp.location, ST_SetSRID(ST_MakePoint(r.client_lng, r.client_lat), 4326)::geography) / 1000)::numeric, 1)::float8 END AS "distanceKm"
    FROM service_requests r
    JOIN pro_profiles pp ON pp.id = r.pro_id
    JOIN users cu ON cu.id = r.client_id
    JOIN cities ci ON ci.id = r.city_id
    JOIN trade_translations tt ON tt.trade_id = r.trade_id AND tt.language = ${lang}
    WHERE r.id = ${req.id}`);
  const [photos, quotes, bookingRows] = await Promise.all([
    db.execute(sql`SELECT id FROM request_photos WHERE request_id = ${req.id} ORDER BY created_at`),
    db.execute(sql`SELECT id, amount_minor::float8 AS "amountMinor", currency_code AS currency, message, valid_until AS "validUntil",
      status, created_at AS "createdAt" FROM quotes WHERE request_id = ${req.id} ORDER BY created_at DESC`),
    db.execute(sql`SELECT id, status, scheduled_at AS "scheduledAt", price_minor::float8 AS "priceMinor", currency_code AS currency,
      paid_minor::float8 AS "paidMinor", payment_state AS "paymentState", assigned_member_id AS "assignedMemberId",
      location, address, completed_at AS "completedAt", confirmed_at AS "confirmedAt", cancel_reason AS "cancelReason",
      eta_minutes AS "etaMinutes", on_the_way_at AS "onTheWayAt", arrived_at AS "arrivedAt",
      proposed_price_minor::float8 AS "proposedPriceMinor", proposed_note AS "proposedNote", tip_minor::float8 AS "tipMinor",
      created_at AS "createdAt" FROM bookings WHERE request_id = ${req.id}`),
  ]);
  const booking = bookingRows[0] as { id: string } | undefined;
  let history: unknown[] = [];
  let review: unknown = null;
  let dispute: unknown = null;
  let commission: unknown = null;
  if (booking) {
    const [h, rv, d, cm] = await Promise.all([
      db.execute(sql`SELECT from_status AS "from", to_status AS "to", note, created_at AS "createdAt"
        FROM booking_status_history WHERE booking_id = ${booking.id} ORDER BY created_at`),
      db.execute(sql`SELECT id, rating, comment, pro_reply AS "proReply", created_at AS "createdAt" FROM reviews WHERE booking_id = ${booking.id}`),
      db.execute(sql`SELECT id, reason, description, status, resolution, created_at AS "createdAt"
        FROM disputes WHERE booking_id = ${booking.id} ORDER BY created_at DESC LIMIT 1`),
      role === "pro"
        ? db.execute(sql`SELECT amount_minor::float8 AS "amountMinor", currency_code AS currency, status FROM commissions WHERE booking_id = ${booking.id}`)
        : Promise.resolve([]),
    ]);
    history = h;
    review = rv[0] ?? null;
    dispute = d[0] ?? null;
    commission = cm[0] ?? null;
  }
  const conv = await db.execute(sql`SELECT id FROM conversations WHERE client_id = ${req.clientId} AND pro_id = ${req.proId}`);
  // Team members a manager can assign the job to.
  const team = role === "pro"
    ? await db.execute(sql`SELECT u.id, u.first_name || ' ' || u.last_name AS name FROM company_members m
        JOIN users u ON u.id = m.user_id JOIN pro_profiles pp ON pp.company_id = m.company_id
        WHERE pp.id = ${req.proId} AND EXISTS (SELECT 1 FROM company_members me WHERE me.company_id = m.company_id
          AND me.user_id = ${user.id} AND me.role IN ('owner', 'manager'))
        ORDER BY u.first_name`)
    : [];
  const lesson = await lessonForRequest(db, req.id, lang);
  return c.json({
    role,
    currency: req.currencyCode,
    // Language lessons happen in NOHIVO: no phone numbers are exchanged.
    request: lesson ? { ...detail, proPhone: null, clientPhone: null } : detail,
    lesson,
    photos,
    quotes,
    booking: booking ? { ...booking, history, review, dispute, commission } : null,
    conversationId: (conv[0] as { id: string } | undefined)?.id ?? null,
    // Writing and calling in NOHIVO: only while the professional has accepted the mission and it is not over (2026-12-21).
    chatOpen: await conversationOpen(db, { clientId: req.clientId, proId: req.proId, rideId: null, proUserId: "" }),
    team,
  });
});

const IMAGE_TYPES: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };

jobsRoutes.post("/requests/:id/photos", async (c) => {
  const { req, role } = await loadRequest(c, c.req.param("id"));
  requireRole(role, "client");
  if (!["open", "quoted"].includes(req.status)) throw new ApiError(409, "request_closed");
  const count = await c.var.db.execute(sql`SELECT count(*)::int AS n FROM request_photos WHERE request_id = ${req.id}`);
  if (Number((count[0] as { n: number }).n) >= 5) throw new ApiError(422, "too_many_photos");
  const form = await c.req.formData().catch(() => null);
  const file = form?.get("file");
  if (!file || typeof file === "string") throw new ApiError(422, "file_required");
  const ext = IMAGE_TYPES[file.type];
  if (!ext) throw new ApiError(422, "file_type_not_allowed");
  if (file.size > 8 * 1024 * 1024) throw new ApiError(422, "file_too_large");
  const key = `private/requests/${req.id}/${randomToken(12)}.${ext}`;
  await putObject(c.env, c.var.db, key, file);
  const rows = await c.var.db.execute(sql`INSERT INTO request_photos (request_id, object_key) VALUES (${req.id}, ${key}) RETURNING id`);
  return c.json({ photo: rows[0] }, 201);
});

/** Request photos are private to the client and the professional. */
jobsRoutes.get("/requests/:id/photos/:photoId", async (c) => {
  const { req } = await loadRequest(c, c.req.param("id"));
  const photoId = c.req.param("photoId");
  if (!z.string().uuid().safeParse(photoId).success) throw new ApiError(404, "photo_not_found");
  const rows = await c.var.db.execute(sql`SELECT object_key AS key FROM request_photos WHERE id = ${photoId} AND request_id = ${req.id}`);
  const key = (rows[0] as { key: string } | undefined)?.key;
  if (!key) throw new ApiError(404, "photo_not_found");
  const object = await getObject(c.env, c.var.db, key);
  if (!object) throw new ApiError(404, "file_missing");
  return new Response(object.body, { headers: { "Content-Type": object.contentType, "Cache-Control": "private, max-age=3600" } });
});

jobsRoutes.post("/requests/:id/cancel", async (c) => {
  const { req, role } = await loadRequest(c, c.req.param("id"));
  requireRole(role, "client");
  const rows = await c.var.db.execute(sql`UPDATE service_requests SET status = 'cancelled', updated_at = now()
    WHERE id = ${req.id} AND status IN ('open', 'quoted') RETURNING id`);
  if (!rows.length) throw new ApiError(409, "request_not_cancellable");
  await c.var.db.execute(sql`UPDATE quotes SET status = 'declined' WHERE request_id = ${req.id} AND status = 'sent'`);
  await notify(c.var.db, req.proUserId, "request.cancelled", { fr: "Demande annulée par le client", en: "Request cancelled by the client" },
    { fr: req.title, en: req.title }, link(req.id));
  return c.json({ ok: true });
});

jobsRoutes.post("/requests/:id/decline", async (c) => {
  const { req, role } = await loadRequest(c, c.req.param("id"));
  requireRole(role, "pro");
  // A refusal is always explained to the client.
  const { reason } = await parseBody(c, z.object({ reason: z.string().trim().min(3).max(500) }));
  const rows = await c.var.db.execute(sql`UPDATE service_requests SET status = 'cancelled', decline_reason = ${reason}, declined_at = now(), updated_at = now()
    WHERE id = ${req.id} AND status IN ('open', 'quoted') RETURNING id`);
  if (!rows.length) throw new ApiError(409, "request_not_open");
  await c.var.db.execute(sql`UPDATE quotes SET status = 'withdrawn' WHERE request_id = ${req.id} AND status = 'sent'`);
  await notify(c.var.db, req.clientId, "request.declined",
    { fr: `${req.proName} ne peut pas donner suite`, en: `${req.proName} cannot take this request` },
    { fr: reason, en: reason }, link(req.id));
  return c.json({ ok: true });
});

/* ------------------------------------------------------------------ */
/* Quotes                                                              */
/* ------------------------------------------------------------------ */

jobsRoutes.post("/requests/:id/quotes", async (c) => {
  const { req, role } = await loadRequest(c, c.req.param("id"));
  requireRole(role, "pro");
  const input = await parseBody(c, z.object({
    amountMinor: z.number().int().positive().max(1e12),
    message: z.string().trim().max(2000).optional(),
    validUntil: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  }));
  if (!["open", "quoted"].includes(req.status)) throw new ApiError(409, "request_not_open");
  const rows = await c.var.db.execute(sql`
    INSERT INTO quotes (request_id, pro_id, amount_minor, currency_code, message, valid_until)
    VALUES (${req.id}, ${req.proId}, ${input.amountMinor}, ${req.currencyCode}, ${input.message ?? null}, ${input.validUntil ?? null})
    RETURNING id`);
  await c.var.db.execute(sql`UPDATE service_requests SET status = 'quoted', updated_at = now() WHERE id = ${req.id}`);
  await notify(c.var.db, req.clientId, "quote.new", { fr: `Devis reçu de ${req.proName}`, en: `Quote received from ${req.proName}` },
    { fr: req.title, en: req.title }, link(req.id));
  return c.json({ quote: rows[0] }, 201);
});

async function loadQuote(c: Ctx) {
  const id = c.req.param("id") ?? "";
  if (!z.string().uuid().safeParse(id).success) throw new ApiError(404, "quote_not_found");
  const rows = await c.var.db.execute(sql`SELECT id, request_id AS "requestId", amount_minor::float8 AS "amountMinor", status,
    valid_until AS "validUntil" FROM quotes WHERE id = ${id}`);
  const quote = rows[0] as { id: string; requestId: string; amountMinor: number; status: string; validUntil: string | null } | undefined;
  if (!quote) throw new ApiError(404, "quote_not_found");
  const { req, role } = await loadRequest(c, quote.requestId);
  return { quote, req, role };
}

const scheduleSchema = z.object({ scheduledAt: z.string().datetime({ offset: true }) });

function checkSchedule(value: string) {
  const at = new Date(value);
  if (at.getTime() < Date.now() - 60 * 60 * 1000) throw new ApiError(422, "date_in_past");
  if (at.getTime() > Date.now() + 365 * 24 * 3600 * 1000) throw new ApiError(422, "date_too_far");
  return at;
}

async function createBooking(db: Database, req: RequestRow, scheduledAt: Date, priceMinor: number | null, quoteId: string | null, actorId: string) {
  const rows = await db.execute(sql`
    INSERT INTO bookings (request_id, quote_id, client_id, pro_id, trade_id, city_id, location, address, scheduled_at,
                          price_minor, currency_code, status)
    VALUES (${req.id}, ${quoteId}, ${req.clientId}, ${req.proId}, ${req.tradeId}, ${req.cityId}, ${req.location}, ${req.address},
            ${scheduledAt.toISOString()}, ${priceMinor}, ${req.currencyCode}, 'accepted')
    RETURNING id`);
  const bookingId = (rows[0] as { id: string }).id;
  await db.execute(sql`INSERT INTO booking_status_history (booking_id, from_status, to_status, actor_id) VALUES (${bookingId}, NULL, 'accepted', ${actorId})`);
  await db.execute(sql`UPDATE service_requests SET status = 'booked', updated_at = now() WHERE id = ${req.id}`);
  await db.execute(sql`UPDATE conversations SET booking_id = ${bookingId} WHERE client_id = ${req.clientId} AND pro_id = ${req.proId}`);
  return bookingId;
}

jobsRoutes.post("/quotes/:id/accept", async (c) => {
  const { quote, req, role } = await loadQuote(c);
  requireRole(role, "client");
  const { scheduledAt } = await parseBody(c, scheduleSchema);
  const at = checkSchedule(scheduledAt);
  if (quote.status !== "sent" || req.status !== "quoted") throw new ApiError(409, "quote_not_available");
  if (quote.validUntil && new Date(quote.validUntil + "T23:59:59Z") < new Date()) throw new ApiError(409, "quote_expired");
  const user = requireUser(c);
  const db = c.var.db;
  await db.execute(sql`UPDATE quotes SET status = CASE WHEN id = ${quote.id} THEN 'accepted'::quote_status ELSE 'declined'::quote_status END
    WHERE request_id = ${req.id} AND status = 'sent'`);
  await createBooking(db, req, at, Number(quote.amountMinor), quote.id, user.id);
  await notify(db, req.proUserId, "quote.accepted", { fr: "Devis accepté : intervention réservée", en: "Quote accepted: job booked" },
    { fr: req.title, en: req.title }, link(req.id));
  return c.json({ ok: true });
});

jobsRoutes.post("/quotes/:id/decline", async (c) => {
  const { quote, req, role } = await loadQuote(c);
  requireRole(role, "client");
  if (quote.status !== "sent") throw new ApiError(409, "quote_not_available");
  await c.var.db.execute(sql`UPDATE quotes SET status = 'declined' WHERE id = ${quote.id}`);
  await c.var.db.execute(sql`UPDATE service_requests SET status = 'open', updated_at = now()
    WHERE id = ${req.id} AND status = 'quoted' AND NOT EXISTS (SELECT 1 FROM quotes WHERE request_id = ${req.id} AND status = 'sent')`);
  await notify(c.var.db, req.proUserId, "quote.declined", { fr: "Devis refusé par le client", en: "Quote declined by the client" },
    { fr: req.title, en: req.title }, link(req.id));
  return c.json({ ok: true });
});

jobsRoutes.post("/quotes/:id/withdraw", async (c) => {
  const { quote, req, role } = await loadQuote(c);
  requireRole(role, "pro");
  if (quote.status !== "sent") throw new ApiError(409, "quote_not_available");
  await c.var.db.execute(sql`UPDATE quotes SET status = 'withdrawn' WHERE id = ${quote.id}`);
  await c.var.db.execute(sql`UPDATE service_requests SET status = 'open', updated_at = now()
    WHERE id = ${req.id} AND status = 'quoted' AND NOT EXISTS (SELECT 1 FROM quotes WHERE request_id = ${req.id} AND status = 'sent')`);
  return c.json({ ok: true });
});

/** The professional accepts the request directly and sets the appointment. */
jobsRoutes.post("/requests/:id/accept", async (c) => {
  const { req, role } = await loadRequest(c, c.req.param("id"));
  requireRole(role, "pro");
  const input = await parseBody(c, scheduleSchema.extend({ priceMinor: z.number().int().positive().max(1e12).optional() }));
  const at = checkSchedule(input.scheduledAt);
  if (!["open", "quoted"].includes(req.status)) throw new ApiError(409, "request_not_open");
  const user = requireUser(c);
  await c.var.db.execute(sql`UPDATE quotes SET status = 'withdrawn' WHERE request_id = ${req.id} AND status = 'sent'`);
  // Language lessons are billed by the hour: without another agreed price, the lesson total applies.
  const lesson = input.priceMinor ? null : await lessonForRequest(c.var.db, req.id, "fr");
  await createBooking(c.var.db, req, at, input.priceMinor ?? (lesson ? Number(lesson.totalMinor) : null), null, user.id);
  await notify(c.var.db, req.clientId, "booking.accepted",
    { fr: `${req.proName} a accepté votre demande`, en: `${req.proName} accepted your request` },
    { fr: "Rendez-vous fixé : " + at.toISOString(), en: "Appointment set: " + at.toISOString() }, link(req.id));
  return c.json({ ok: true });
});

/* ------------------------------------------------------------------ */
/* Bookings                                                            */
/* ------------------------------------------------------------------ */

interface BookingRow {
  id: string;
  requestId: string;
  status: string;
  priceMinor: number | null;
  paymentState: string;
  proposedPriceMinor: number | null;
}

async function loadBooking(c: Ctx) {
  const id = c.req.param("id") ?? "";
  if (!z.string().uuid().safeParse(id).success) throw new ApiError(404, "booking_not_found");
  const rows = await c.var.db.execute(sql`SELECT id, request_id AS "requestId", status, price_minor::float8 AS "priceMinor",
    payment_state AS "paymentState", proposed_price_minor::float8 AS "proposedPriceMinor" FROM bookings WHERE id = ${id}`);
  const booking = rows[0] as unknown as BookingRow | undefined;
  if (!booking?.requestId) throw new ApiError(404, "booking_not_found");
  const { req, role } = await loadRequest(c, booking.requestId);
  return { booking, req, role };
}

async function transition(c: Ctx, booking: BookingRow, from: string[], to: string, extra = sql``, note: string | null = null) {
  const user = requireUser(c);
  const rows = await c.var.db.execute(sql`
    UPDATE bookings SET status = ${to}::booking_status, updated_at = now() ${extra}
    WHERE id = ${booking.id} AND status::text IN (${sql.join(from.map((s) => sql`${s}`), sql`, `)})
    RETURNING id`);
  if (!rows.length) throw new ApiError(409, "booking_status_conflict");
  await c.var.db.execute(sql`INSERT INTO booking_status_history (booking_id, from_status, to_status, actor_id, note)
    VALUES (${booking.id}, ${booking.status}::booking_status, ${to}::booking_status, ${user.id}, ${note})`);
}

/** The professional leaves for the client's place, with an optional estimated travel time. */
jobsRoutes.post("/bookings/:id/on-the-way", async (c) => {
  const { booking, req, role } = await loadBooking(c);
  requireRole(role, "pro");
  if (req.location === "online") throw new ApiError(409, "booking_status_conflict");
  const { etaMinutes } = await parseBody(c, z.object({ etaMinutes: z.number().int().min(1).max(600).optional() }));
  await transition(c, booking, ["accepted"], "on_the_way", sql`, on_the_way_at = now(), eta_minutes = ${etaMinutes ?? null}`,
    etaMinutes ? `eta:${etaMinutes}` : null);
  await notify(c.var.db, req.clientId, "booking.on_the_way",
    { fr: `${req.proName} est en route`, en: `${req.proName} is on the way` },
    etaMinutes ? { fr: `Arrivée estimée dans ${etaMinutes} min.`, en: `Estimated arrival in ${etaMinutes} min.` } : { fr: req.title, en: req.title },
    link(req.id));
  return c.json({ ok: true });
});

/** The professional is at the place of the job. */
jobsRoutes.post("/bookings/:id/arrived", async (c) => {
  const { booking, req, role } = await loadBooking(c);
  requireRole(role, "pro");
  if (req.location === "online") throw new ApiError(409, "booking_status_conflict");
  await transition(c, booking, ["accepted", "on_the_way"], "arrived", sql`, arrived_at = now()`);
  await notify(c.var.db, req.clientId, "booking.arrived",
    { fr: `${req.proName} est arrivé sur place`, en: `${req.proName} has arrived` }, { fr: req.title, en: req.title }, link(req.id));
  return c.json({ ok: true });
});

jobsRoutes.post("/bookings/:id/start", async (c) => {
  const { booking, req, role } = await loadBooking(c);
  requireRole(role, "pro");
  await transition(c, booking, ["accepted", "on_the_way", "arrived"], "in_progress");
  await notify(c.var.db, req.clientId, "booking.in_progress", { fr: "Intervention commencée", en: "Job started" },
    { fr: req.title, en: req.title }, link(req.id));
  return c.json({ ok: true });
});

jobsRoutes.post("/bookings/:id/complete", async (c) => {
  const { booking, req, role } = await loadBooking(c);
  requireRole(role, "pro");
  const input = await parseBody(c, z.object({ priceMinor: z.number().int().positive().max(1e12).optional() }));
  const price = input.priceMinor ?? booking.priceMinor;
  if (!price) throw new ApiError(422, "price_required");
  // A WORKERS mission keeps the price agreed: the one seen when ordering, or a new quote the client accepted.
  if (req.dispatch && price !== Number(booking.priceMinor)) throw new ApiError(409, "price_locked_mission");
  if (req.dispatch && booking.proposedPriceMinor) throw new ApiError(409, "requote_pending");
  // Once the client has paid from the wallet, the agreed price can no longer change.
  if (booking.paymentState === "held" && price !== Number(booking.priceMinor)) throw new ApiError(409, "price_locked_paid");
  await transition(c, booking, ["accepted", "on_the_way", "arrived", "in_progress"], "completed", sql`, completed_at = now(), price_minor = ${price}`);
  if (req.dispatch) {
    // « Tâche terminée » rings loudly on the client's phone with « Payer le Workers » (Romaric, 2026-12-22).
    const amount = `${Number(price).toLocaleString("fr-FR")} ${req.currencyCode === "XAF" || req.currencyCode === "XOF" ? "FCFA" : req.currencyCode}`;
    await notify(c.var.db, req.clientId, "mission.pay", { fr: "Payer le Workers", en: "Pay the Workers" },
      { fr: `${req.proName} a terminé : ${amount}`, en: `${req.proName} has finished: ${amount}` }, link(req.id));
    await sendPushToUser(c.env, c.var.db, req.clientId, { kind: "pay", title: "Payer le Workers", body: `${req.proName} a terminé : ${amount}`, tag: `pay-${booking.id}`, url: link(req.id) },
      { ttl: 600, urgency: "high" }).catch(() => 0);
    return c.json({ ok: true });
  }
  await notify(c.var.db, req.clientId, "booking.completed",
    { fr: "Intervention terminée : merci de confirmer", en: "Job finished: please confirm" },
    { fr: req.title, en: req.title }, link(req.id));
  return c.json({ ok: true });
});

/** The client confirms the end of the job: commission recorded, payment held by NOHIVO sent to the professional. */
async function confirmBooking(c: Ctx, booking: BookingRow, req: RequestRow) {
  await transition(c, booking, ["completed"], "confirmed", sql`, confirmed_at = now()`);
  await c.var.db.execute(sql`UPDATE pro_profiles SET completed_jobs = completed_jobs + 1, updated_at = now() WHERE id = ${req.proId}`);
  await createCommission(c.var.db, booking.id);
  await releaseBooking(c.var.db, booking.id, requireUser(c).id);
  await notify(c.var.db, req.proUserId, "booking.confirmed", { fr: "Intervention confirmée par le client", en: "Job confirmed by the client" },
    { fr: req.title, en: req.title }, link(req.id));
}

jobsRoutes.post("/bookings/:id/confirm", async (c) => {
  const { booking, req, role } = await loadBooking(c);
  requireRole(role, "client");
  await confirmBooking(c, booking, req);
  return c.json({ ok: true });
});

jobsRoutes.post("/bookings/:id/cancel", async (c) => {
  const { booking, req, role } = await loadBooking(c);
  const { reason } = await parseBody(c, z.object({ reason: z.string().trim().min(3).max(500) }));
  await transition(c, booking, ["pending", "accepted", "on_the_way", "arrived"], "cancelled", sql`, cancel_reason = ${reason}`, reason);
  await c.var.db.execute(sql`UPDATE service_requests SET status = 'cancelled', updated_at = now() WHERE id = ${req.id}`);
  await refundBooking(c.var.db, booking.id, requireUser(c).id);
  const other = role === "client" ? req.proUserId : req.clientId;
  await notify(c.var.db, other, "booking.cancelled", { fr: "Rendez-vous annulé", en: "Appointment cancelled" },
    { fr: reason, en: reason }, link(req.id));
  return c.json({ ok: true });
});

/** The client pays the agreed price with the wallet balance. NOHIVO keeps it until the job is confirmed. */
jobsRoutes.post("/bookings/:id/pay", async (c) => {
  const { booking, req, role } = await loadBooking(c);
  requireRole(role, "client");
  if (!booking.priceMinor) throw new ApiError(409, "price_required");
  // A WORKERS mission is paid at the end, like a ride: paying once the Workers has finished also confirms the job,
  // and the Workers is paid at once.
  if (req.dispatch) {
    if (booking.status !== "completed") throw new ApiError(409, "mission_not_finished");
    // An optional tip, chosen by the client, goes entirely to the Workers (no commission).
    const { tipMinor } = await parseBody(c, z.object({ tipMinor: z.number().int().min(0).max(1_000_000_000).optional() }));
    const tip = tipMinor ?? 0;
    const paid = await c.var.db.transaction(async (tx) => {
      const rows = await tx.execute(sql`UPDATE bookings SET payment_state = 'held', paid_minor = price_minor, tip_minor = ${tip || null}, updated_at = now()
        WHERE id = ${booking.id} AND client_id = ${req.clientId} AND payment_state = 'unpaid' AND price_minor > 0 AND status = 'completed'
        RETURNING paid_minor::float8 AS "paidMinor", currency_code AS currency`);
      const b = rows[0] as { paidMinor: number; currency: string } | undefined;
      if (!b) throw new ApiError(409, "booking_not_payable");
      const clientWallet = await walletId(tx, req.clientId, b.currency);
      await move(tx, clientWallet, -Number(b.paidMinor), "booking_payment", { bookingId: booking.id, actorId: req.clientId });
      if (tip > 0) {
        await move(tx, clientWallet, -tip, "booking_payment", { bookingId: booking.id, actorId: req.clientId, note: "Pourboire" });
        const proWallet = await walletId(tx, req.proUserId, b.currency);
        await move(tx, proWallet, tip, "booking_earning", { bookingId: booking.id, actorId: req.clientId, note: "Pourboire" });
      }
      return b;
    });
    await confirmBooking(c, booking, req);
    return c.json({ ok: true, paidMinor: paid.paidMinor, tipMinor: tip });
  }
  const paid = await payBooking(c.var.db, booking.id, req.clientId);
  await notify(c.var.db, req.proUserId, "booking.paid", { fr: "Intervention payée par le client", en: "Job paid by the client" },
    { fr: "Le paiement est conservé par NOHIVO et vous sera versé dès que le client confirmera la fin de l'intervention.",
      en: "NOHIVO holds the payment and sends it to you as soon as the client confirms the job is finished." }, link(req.id));
  return c.json({ ok: true, paidMinor: paid.paidMinor });
});

/**
 * « Devis à refaire » (Romaric, 2026-12-22): on a large job the Workers talks with the client, then enters the price they
 * agreed; it replaces the mission's price only once the client accepts it in NOHIVO.
 */
jobsRoutes.post("/bookings/:id/requote", async (c) => {
  const { booking, req, role } = await loadBooking(c);
  requireRole(role, "pro");
  if (!req.dispatch) throw new ApiError(409, "booking_status_conflict");
  const input = await parseBody(c, z.object({ priceMinor: z.number().int().positive().max(1e12), note: z.string().trim().max(500).optional() }));
  if (input.priceMinor === Number(booking.priceMinor)) throw new ApiError(422, "requote_same_price");
  const rows = await c.var.db.execute(sql`UPDATE bookings SET proposed_price_minor = ${input.priceMinor}, proposed_note = ${input.note || null},
      proposed_at = now(), updated_at = now()
    WHERE id = ${booking.id} AND payment_state = 'unpaid' AND status IN ('accepted', 'on_the_way', 'arrived', 'in_progress') RETURNING id`);
  if (!rows.length) throw new ApiError(409, "booking_status_conflict");
  const amount = `${input.priceMinor.toLocaleString("fr-FR")} ${req.currencyCode === "XAF" || req.currencyCode === "XOF" ? "FCFA" : req.currencyCode}`;
  await notify(c.var.db, req.clientId, "mission.requote", { fr: `Nouveau devis : ${amount}`, en: `New quote: ${amount}` },
    { fr: `${req.proName} propose ce prix. Il s'applique seulement si vous l'acceptez.`, en: `${req.proName} offers this price. It applies only if you accept it.` }, link(req.id));
  await sendPushToUser(c.env, c.var.db, req.clientId, { kind: "notice", title: `Nouveau devis : ${amount}`, body: req.title, tag: `requote-${booking.id}`, url: link(req.id) },
    { ttl: 600, urgency: "high" }).catch(() => 0);
  return c.json({ ok: true });
});

jobsRoutes.post("/bookings/:id/requote/:answer", async (c) => {
  const { booking, req, role } = await loadBooking(c);
  requireRole(role, "client");
  const answer = c.req.param("answer");
  if (answer !== "accept" && answer !== "decline") throw new ApiError(404, "not_found");
  if (!booking.proposedPriceMinor) throw new ApiError(409, "no_requote");
  const user = requireUser(c);
  const price = Number(booking.proposedPriceMinor);
  const rows = await c.var.db.execute(sql`UPDATE bookings SET
      ${answer === "accept" ? sql`price_minor = proposed_price_minor,` : sql``}
      proposed_price_minor = NULL, proposed_note = NULL, proposed_at = NULL, updated_at = now()
    WHERE id = ${booking.id} AND proposed_price_minor = ${price} AND payment_state = 'unpaid' RETURNING id`);
  if (!rows.length) throw new ApiError(409, "no_requote");
  await c.var.db.execute(sql`INSERT INTO booking_status_history (booking_id, from_status, to_status, actor_id, note)
    VALUES (${booking.id}, ${booking.status}::booking_status, ${booking.status}::booking_status, ${user.id}, ${`requote-${answer}:${price}`})`);
  await notify(c.var.db, req.proUserId, `mission.requote_${answer}`,
    answer === "accept" ? { fr: "Nouveau devis accepté", en: "New quote accepted" } : { fr: "Nouveau devis refusé", en: "New quote declined" },
    answer === "accept" ? { fr: "Le nouveau prix s'applique à la mission.", en: "The new price applies to the job." }
      : { fr: "La mission garde son prix.", en: "The job keeps its price." }, link(req.id));
  return c.json({ ok: true });
});

jobsRoutes.post("/bookings/:id/reschedule", async (c) => {
  const { booking, req, role } = await loadBooking(c);
  const { scheduledAt } = await parseBody(c, scheduleSchema);
  const at = checkSchedule(scheduledAt);
  if (booking.status !== "accepted") throw new ApiError(409, "booking_status_conflict");
  await c.var.db.execute(sql`UPDATE bookings SET scheduled_at = ${at.toISOString()}, updated_at = now() WHERE id = ${booking.id}`);
  const user = requireUser(c);
  await c.var.db.execute(sql`INSERT INTO booking_status_history (booking_id, from_status, to_status, actor_id, note)
    VALUES (${booking.id}, 'accepted', 'accepted', ${user.id}, ${"reschedule:" + at.toISOString()})`);
  const other = role === "client" ? req.proUserId : req.clientId;
  await notify(c.var.db, other, "booking.rescheduled", { fr: "Rendez-vous déplacé", en: "Appointment rescheduled" },
    { fr: req.title, en: req.title }, link(req.id));
  return c.json({ ok: true });
});

/* ------------------------------------------------------------------ */
/* Reviews                                                             */
/* ------------------------------------------------------------------ */

jobsRoutes.post("/bookings/:id/review", async (c) => {
  const { booking, req, role } = await loadBooking(c);
  requireRole(role, "client");
  // Reviews are reserved to clients whose job has been confirmed.
  if (booking.status !== "confirmed") throw new ApiError(409, "review_not_allowed");
  const input = await parseBody(c, z.object({ rating: z.number().int().min(1).max(5), comment: z.string().trim().max(2000).optional() }));
  const db = c.var.db;
  const rows = await db.execute(sql`INSERT INTO reviews (booking_id, pro_id, client_id, rating, comment)
    VALUES (${booking.id}, ${req.proId}, ${req.clientId}, ${input.rating}, ${input.comment || null})
    ON CONFLICT (booking_id) DO NOTHING RETURNING id`);
  if (!rows.length) throw new ApiError(409, "already_reviewed");
  await refreshRating(db, req.proId);
  await notify(db, req.proUserId, "review.new", { fr: `Nouvel avis : ${input.rating}/5`, en: `New review: ${input.rating}/5` },
    input.comment ? { fr: input.comment.slice(0, 200), en: input.comment.slice(0, 200) } : null, link(req.id));
  return c.json({ review: rows[0] }, 201);
});

export async function refreshRating(db: Database, proId: string) {
  await db.execute(sql`UPDATE pro_profiles SET
      rating_avg = coalesce((SELECT round(avg(rating)::numeric, 2) FROM reviews WHERE pro_id = ${proId} AND NOT hidden), 0),
      rating_count = (SELECT count(*) FROM reviews WHERE pro_id = ${proId} AND NOT hidden),
      updated_at = now()
    WHERE id = ${proId}`);
}

jobsRoutes.post("/reviews/:id/reply", async (c) => {
  const user = requireUser(c);
  const id = c.req.param("id");
  if (!z.string().uuid().safeParse(id).success) throw new ApiError(404, "review_not_found");
  const { reply } = await parseBody(c, z.object({ reply: z.string().trim().min(2).max(2000) }));
  const rows = await c.var.db.execute(sql`UPDATE reviews r SET pro_reply = ${reply}
    FROM pro_profiles pp WHERE r.id = ${id} AND pp.id = r.pro_id AND pp.user_id = ${user.id} RETURNING r.id`);
  if (!rows.length) throw new ApiError(404, "review_not_found");
  return c.json({ ok: true });
});

/* ------------------------------------------------------------------ */
/* Disputes and reports                                                */
/* ------------------------------------------------------------------ */

jobsRoutes.post("/bookings/:id/dispute", async (c) => {
  const { booking, req, role } = await loadBooking(c);
  const input = await parseBody(c, z.object({
    reason: z.enum(["no_show", "quality", "price", "damage", "behaviour", "other"]),
    description: z.string().trim().min(10).max(4000),
  }));
  if (!["accepted", "on_the_way", "arrived", "in_progress", "completed", "confirmed"].includes(booking.status)) throw new ApiError(409, "dispute_not_allowed");
  const user = requireUser(c);
  const open = await c.var.db.execute(sql`SELECT 1 FROM disputes WHERE booking_id = ${booking.id} AND status IN ('open', 'investigating')`);
  if (open.length) throw new ApiError(409, "dispute_already_open");
  await c.var.db.execute(sql`INSERT INTO disputes (booking_id, opened_by, reason, description)
    VALUES (${booking.id}, ${user.id}, ${input.reason}, ${input.description})`);
  await transition(c, booking, [booking.status], "disputed", sql``, input.reason);
  const other = role === "client" ? req.proUserId : req.clientId;
  await notify(c.var.db, other, "dispute.opened", { fr: "Réclamation ouverte", en: "Complaint opened" },
    { fr: "L'équipe NOHIVO va examiner la situation.", en: "The NOHIVO team will review the situation." }, link(req.id));
  if (role === "client") {
    const [b] = (await c.var.db.execute(sql`SELECT pro_id AS "proId" FROM bookings WHERE id = ${booking.id}`)) as unknown as { proId: string }[];
    if (b) await alertAdminsOfReports(c.var.db, "pro", b.proId);
  }
  return c.json({ ok: true }, 201);
});

jobsRoutes.post("/reports", async (c) => {
  const user = requireUser(c);
  const input = await parseBody(c, z.object({
    entityType: z.enum(["pro", "review", "message", "user"]),
    entityId: z.string().uuid(),
    reason: z.enum(["fake_profile", "fraud", "inappropriate", "spam", "dangerous", "other"]),
    details: z.string().trim().max(2000).optional(),
  }));
  const recent = await c.var.db.execute(sql`SELECT count(*)::int AS n FROM reports WHERE reporter_id = ${user.id} AND created_at > now() - interval '1 day'`);
  if (Number((recent[0] as { n: number }).n) >= 20) throw new ApiError(429, "too_many_reports");
  await c.var.db.execute(sql`INSERT INTO reports (reporter_id, entity_type, entity_id, reason, details)
    VALUES (${user.id}, ${input.entityType}, ${input.entityId}, ${input.reason}, ${input.details ?? null})`);
  if (input.entityType === "pro") await alertAdminsOfReports(c.var.db, "pro", input.entityId);
  return c.json({ ok: true }, 201);
});

/* ------------------------------------------------------------------ */
/* Professional earnings                                               */
/* ------------------------------------------------------------------ */

/**
 * Earnings of the professional: revenue of confirmed jobs by day, week, month and in total (in the country's time zone),
 * NOHIVO commission and net amount, how the money arrived (wallet or cash), what is still pending, a 30-day and a
 * 12-month series and the detail of the latest jobs. Every figure comes from the shared bookings and commissions.
 */
jobsRoutes.get("/pro/earnings", async (c) => {
  const user = requireUser(c);
  const rows = await c.var.db.execute(sql`SELECT pp.id, co.currency_code AS currency, co.timezone AS tz
    FROM pro_profiles pp JOIN countries co ON co.code = pp.country_code WHERE pp.user_id = ${user.id}`);
  const pro = rows[0] as { id: string; currency: string; tz: string } | undefined;
  if (!pro) throw new ApiError(404, "pro_profile_missing");
  const proId = pro.id;
  const db = c.var.db;
  const tz = pro.tz;
  const local = sql`(b.confirmed_at AT TIME ZONE ${tz})`;
  const now = sql`(now() AT TIME ZONE ${tz})`;
  const commission = sql`coalesce((SELECT cm.amount_minor FROM commissions cm WHERE cm.booking_id = b.id AND cm.status <> 'waived'), 0)`;
  const period = (from: ReturnType<typeof sql>) => sql`json_build_object(
      'revenueMinor', coalesce(sum(b.price_minor) FILTER (WHERE b.status = 'confirmed' AND ${local} >= ${from}), 0)::float8,
      'commissionMinor', coalesce(sum(${commission}) FILTER (WHERE b.status = 'confirmed' AND ${local} >= ${from}), 0)::float8,
      'jobs', count(*) FILTER (WHERE b.status = 'confirmed' AND ${local} >= ${from}))`;
  const [totals, commissions, summary, daily, monthly, recent, wallet] = await Promise.all([
    db.execute(sql`SELECT currency_code AS currency,
        coalesce(sum(price_minor) FILTER (WHERE status = 'confirmed'), 0)::float8 AS "revenueMinor",
        count(*) FILTER (WHERE status = 'confirmed')::int AS "confirmedJobs",
        count(*) FILTER (WHERE status IN ('accepted', 'on_the_way', 'arrived', 'in_progress'))::int AS "upcomingJobs"
      FROM bookings WHERE pro_id = ${proId} GROUP BY currency_code`),
    db.execute(sql`SELECT cm.id, cm.amount_minor::float8 AS "amountMinor", cm.currency_code AS currency, cm.status, cm.paid_at AS "paidAt",
        cm.created_at AS "createdAt", r.id AS "requestId", r.title
      FROM commissions cm JOIN bookings b ON b.id = cm.booking_id JOIN service_requests r ON r.id = b.request_id
      WHERE cm.pro_id = ${proId} ORDER BY cm.created_at DESC LIMIT 100`),
    db.execute(sql`SELECT
        ${period(sql`date_trunc('day', ${now})`)} AS today,
        ${period(sql`date_trunc('week', ${now})`)} AS week,
        ${period(sql`date_trunc('month', ${now})`)} AS month,
        ${period(sql`'-infinity'::timestamp`)} AS total,
        coalesce(sum(b.paid_minor) FILTER (WHERE b.status = 'confirmed' AND b.payment_state = 'released'), 0)::float8 AS "walletMinor",
        coalesce(sum(b.price_minor) FILTER (WHERE b.status = 'confirmed' AND b.payment_state = 'unpaid'), 0)::float8 AS "cashMinor",
        coalesce(sum(b.price_minor) FILTER (WHERE b.status = 'completed'), 0)::float8 AS "awaitingConfirmationMinor",
        count(*) FILTER (WHERE b.status = 'completed')::int AS "awaitingConfirmationJobs",
        coalesce(sum(b.paid_minor) FILTER (WHERE b.payment_state = 'held' AND b.status NOT IN ('completed', 'disputed')), 0)::float8 AS "heldMinor",
        coalesce(sum(coalesce(b.paid_minor, b.price_minor)) FILTER (WHERE b.status = 'disputed'), 0)::float8 AS "disputedMinor"
      FROM bookings b WHERE b.pro_id = ${proId} AND b.currency_code = ${pro.currency}`),
    db.execute(sql`SELECT to_char(d, 'YYYY-MM-DD') AS period,
        coalesce(sum(b.price_minor), 0)::float8 AS "revenueMinor", count(b.id)::int AS jobs
      FROM generate_series(date_trunc('day', ${now}) - interval '29 days', date_trunc('day', ${now}), interval '1 day') d
      LEFT JOIN bookings b ON b.pro_id = ${proId} AND b.status = 'confirmed' AND b.currency_code = ${pro.currency}
        AND date_trunc('day', ${local}) = d
      GROUP BY d ORDER BY d`),
    db.execute(sql`SELECT to_char(m, 'YYYY-MM') AS period,
        coalesce(sum(b.price_minor), 0)::float8 AS "revenueMinor", count(b.id)::int AS jobs
      FROM generate_series(date_trunc('month', ${now}) - interval '11 months', date_trunc('month', ${now}), interval '1 month') m
      LEFT JOIN bookings b ON b.pro_id = ${proId} AND b.status = 'confirmed' AND b.currency_code = ${pro.currency}
        AND date_trunc('month', ${local}) = m
      GROUP BY m ORDER BY m`),
    db.execute(sql`SELECT b.id, r.id AS "requestId", r.title, b.status, b.payment_state AS "paymentState",
        coalesce(b.confirmed_at, b.completed_at, b.updated_at) AS "date", b.price_minor::float8 AS "priceMinor", b.currency_code AS currency,
        ${commission}::float8 AS "commissionMinor"
      FROM bookings b JOIN service_requests r ON r.id = b.request_id
      WHERE b.pro_id = ${proId} AND b.status IN ('completed', 'confirmed', 'disputed')
      ORDER BY coalesce(b.confirmed_at, b.completed_at, b.updated_at) DESC LIMIT 50`),
    db.execute(sql`SELECT (balance_minor + bonus_minor + commission_minor + place_minor)::float8 AS "balanceMinor" FROM wallets WHERE user_id = ${user.id} AND currency_code = ${pro.currency} LIMIT 1`).catch(() => []),
  ]);
  return c.json({
    totals,
    commissions,
    currency: pro.currency,
    summary: summary[0],
    daily,
    monthly,
    recent,
    walletBalanceMinor: (wallet[0] as { balanceMinor: number } | undefined)?.balanceMinor ?? 0,
  });
});
