import { Hono, type Context } from "hono";
import { sql, type SQL } from "drizzle-orm";
import { z } from "zod";
import type { AppEnv } from "../env";
import { ApiError, parseBody, parseQuery } from "../lib/http";
import { requireUser } from "../lib/session";
import { randomToken } from "../lib/crypto";
import { deleteObject, putObject } from "../lib/storage";
import { IMAGE_TYPES } from "../lib/images";
import { notify } from "../lib/notify";
import { move, walletId } from "../lib/wallet";
import { refundFoodPayment, releaseFoodPayment } from "../lib/food";
import { createDeliveryRide, estimateDelivery } from "./mobility";
import { ownBusiness } from "./listings";

/**
 * NOHIVO RESTAURANTS.
 *
 * - A restaurant signs up as a professional with the "restaurant" business model, then publishes its menu.
 * - The client orders for delivery or takeaway. Delivery is paid with the wallet; takeaway with the wallet or in cash.
 * - The restaurant accepts with a preparation time, then marks the order ready. For a delivery, a NOHIVO DELIVERY run
 *   leaves the restaurant at that moment and the order follows the run. The dishes are paid to the restaurant once
 *   the order reaches the client.
 */
export const foodRoutes = new Hono<AppEnv>();
export const myRestaurantRoutes = new Hono<AppEnv>();

type Ctx = Context<AppEnv>;

const point = z.object({ lat: z.number().min(-90).max(90), lng: z.number().min(-180).max(180) });

const restaurantColumns = sql`
  pp.id, pp.slug, pp.display_name AS name, pp.headline, pp.workshop_address AS address, pp.city_id AS "cityId", ci.name AS city,
  pp.verification_status = 'approved' AS verified, pp.rating_avg::float8 AS "ratingAvg", pp.rating_count AS "ratingCount",
  u.avatar_key AS "logoKey", pp.banner_key AS "bannerKey", co.currency_code AS currency,
  s.cuisine, s.is_open AS "isOpen", s.delivery, s.takeaway, s.prep_minutes AS "prepMinutes",
  (SELECT d.photo_key FROM restaurant_dishes d WHERE d.pro_id = pp.id AND d.available AND d.photo_key IS NOT NULL ORDER BY d.sort_order, d.created_at LIMIT 1) AS "photoKey",
  (SELECT min(d.price_minor)::float8 FROM restaurant_dishes d WHERE d.pro_id = pp.id AND d.available) AS "fromMinor"`;
const restaurantFrom = sql`FROM pro_profiles pp JOIN restaurant_settings s ON s.pro_id = pp.id JOIN users u ON u.id = pp.user_id
  JOIN cities ci ON ci.id = pp.city_id JOIN countries co ON co.code = pp.country_code`;
const restaurantVisible = sql`pp.kind = 'restaurant' AND pp.published AND u.status = 'active'
  AND EXISTS (SELECT 1 FROM restaurant_dishes d WHERE d.pro_id = pp.id AND d.available)`;

/** Where the rider picks the order up: the restaurant's position, or the centre of its city. */
const pickupPoint = sql`coalesce(ST_Y(pp.location::geometry), ST_Y(ci.location::geometry))::float8 AS lat,
  coalesce(ST_X(pp.location::geometry), ST_X(ci.location::geometry))::float8 AS lng`;

/* ------------------------------------------------------------------ */
/* Public                                                              */
/* ------------------------------------------------------------------ */

foodRoutes.get("/restaurants", async (c) => {
  const p = parseQuery(c, z.object({
    city: z.string().uuid().optional(), country: z.string().length(2).optional(), q: z.string().trim().max(100).optional(),
    mode: z.enum(["delivery", "takeaway"]).optional(),
  }));
  const filters: SQL[] = [restaurantVisible];
  if (p.city) filters.push(sql`pp.city_id = ${p.city}`);
  if (p.country) filters.push(sql`pp.country_code = ${p.country.toUpperCase()}`);
  if (p.mode === "delivery") filters.push(sql`s.delivery`);
  if (p.mode === "takeaway") filters.push(sql`s.takeaway`);
  if (p.q) {
    const like = `%${p.q.replace(/[%_\\]/g, (m) => "\\" + m)}%`;
    filters.push(sql`(unaccent(pp.display_name || ' ' || coalesce(s.cuisine, '')) ILIKE unaccent(${like})
      OR EXISTS (SELECT 1 FROM restaurant_dishes d WHERE d.pro_id = pp.id AND d.available AND unaccent(d.name || ' ' || d.category) ILIKE unaccent(${like})))`);
  }
  const rows = await c.var.db.execute(sql`SELECT ${restaurantColumns} ${restaurantFrom}
    WHERE ${sql.join(filters, sql` AND `)} ORDER BY s.is_open DESC, (pp.verification_status = 'approved') DESC, pp.rating_avg DESC, pp.id LIMIT 60`);
  return c.json({ restaurants: rows });
});

foodRoutes.get("/restaurants/:slug", async (c) => {
  const slug = c.req.param("slug");
  const db = c.var.db;
  const rows = await db.execute(sql`SELECT ${restaurantColumns}, pp.public_phone AS phone ${restaurantFrom}
    WHERE pp.slug = ${slug} AND ${restaurantVisible}`);
  const r = rows[0] as { id: string } | undefined;
  if (!r) throw new ApiError(404, "restaurant_not_found");
  const dishes = await db.execute(sql`SELECT id, category, name, description, price_minor::float8 AS "priceMinor", currency_code AS currency,
      options, delivery, photo_key AS "photoKey"
    FROM restaurant_dishes WHERE pro_id = ${r.id} AND available ORDER BY sort_order, category, created_at`);
  return c.json({ restaurant: r, dishes });
});

const orderSchema = z.object({
  restaurantId: z.string().uuid(),
  mode: z.enum(["delivery", "takeaway"]),
  items: z.array(z.object({
    dishId: z.string().uuid(),
    quantity: z.number().int().min(1).max(20),
    option: z.string().trim().max(80).optional(),
  })).min(1).max(30),
  paymentMethod: z.enum(["wallet", "cash"]),
  dropoff: point.optional(),
  dropoffAddress: z.string().trim().min(3).max(255).optional(),
  phone: z.string().trim().regex(/^\+?[0-9 ]{6,20}$/).optional(),
  note: z.string().trim().max(500).optional(),
});

async function loadRestaurant(c: Ctx, id: string) {
  const rows = await c.var.db.execute(sql`SELECT pp.id, pp.user_id AS "userId", pp.display_name AS name, pp.city_id AS "cityId",
      pp.workshop_address AS address, co.currency_code AS currency, s.is_open AS "isOpen", s.delivery, s.takeaway, s.prep_minutes AS "prepMinutes", ${pickupPoint}
    ${restaurantFrom} WHERE pp.id = ${id} AND ${restaurantVisible}`);
  return rows[0] as { id: string; userId: string; name: string; cityId: string; address: string | null; currency: string; isOpen: boolean;
    delivery: boolean; takeaway: boolean; prepMinutes: number; lat: number; lng: number } | undefined;
}

type Option = { name: string; extraMinor: number };

/** Prices the cart from the menu (never from what the client sends). */
async function priceCart(c: Ctx, restaurantId: string, items: z.infer<typeof orderSchema>["items"], mode: "delivery" | "takeaway") {
  const ids = [...new Set(items.map((i) => i.dishId))];
  const dishes = (await c.var.db.execute(sql`SELECT id, name, price_minor::float8 AS "priceMinor", options, delivery
    FROM restaurant_dishes WHERE pro_id = ${restaurantId} AND available AND id IN (${sql.join(ids.map((id) => sql`${id}`), sql`, `)})`)) as unknown as
    { id: string; name: string; priceMinor: number; options: Option[]; delivery: boolean }[];
  const lines = items.map((i) => {
    const d = dishes.find((x) => x.id === i.dishId);
    if (!d) throw new ApiError(409, "dish_unavailable");
    if (mode === "delivery" && !d.delivery) throw new ApiError(422, "dish_not_delivered");
    let unit = Number(d.priceMinor);
    let option: string | null = null;
    if (i.option) {
      const o = (d.options ?? []).find((x) => x.name === i.option);
      if (!o) throw new ApiError(422, "option_invalid");
      unit += Number(o.extraMinor) || 0;
      option = o.name;
    }
    return { dishId: d.id, name: d.name, option, quantity: i.quantity, unitMinor: unit, totalMinor: unit * i.quantity };
  });
  return { lines, subtotal: lines.reduce((s, l) => s + l.totalMinor, 0) };
}

/** Delivery price for an address, shown in the cart before ordering. */
foodRoutes.post("/quote", async (c) => {
  const input = await parseBody(c, z.object({ restaurantId: z.string().uuid(), dropoff: point }));
  const r = await loadRestaurant(c, input.restaurantId);
  if (!r) throw new ApiError(404, "restaurant_not_found");
  if (!r.delivery) throw new ApiError(422, "delivery_not_offered");
  const q = await estimateDelivery(c.var.db, r.cityId, { lat: r.lat, lng: r.lng }, input.dropoff);
  return c.json({ deliveryMinor: q.priceMinor, currency: q.currency, prepMinutes: r.prepMinutes });
});

foodRoutes.post("/orders", async (c) => {
  const user = requireUser(c);
  const input = await parseBody(c, orderSchema);
  const db = c.var.db;
  const r = await loadRestaurant(c, input.restaurantId);
  if (!r) throw new ApiError(404, "restaurant_not_found");
  if (r.userId === user.id) throw new ApiError(422, "cannot_order_own_restaurant");
  if (!r.isOpen) throw new ApiError(409, "restaurant_closed");
  if (input.mode === "delivery" && !r.delivery) throw new ApiError(422, "delivery_not_offered");
  if (input.mode === "takeaway" && !r.takeaway) throw new ApiError(422, "takeaway_not_offered");
  if (input.mode === "delivery") {
    if (!input.dropoff || !input.dropoffAddress) throw new ApiError(422, "dropoff_required");
    // Cash is for takeaway only: a delivery is paid in advance with the wallet.
    if (input.paymentMethod === "cash") throw new ApiError(422, "delivery_wallet_only");
  }
  const recent = await db.execute<{ n: number }>(sql`SELECT count(*)::int AS n FROM food_orders WHERE client_id = ${user.id} AND status IN ('pending', 'accepted', 'ready', 'picked_up')`);
  if (Number(recent[0].n) >= 5) throw new ApiError(429, "too_many_open_orders");
  const { lines, subtotal } = await priceCart(c, r.id, input.items, input.mode);
  let deliveryMinor = 0;
  if (input.mode === "delivery") {
    const q = await estimateDelivery(db, r.cityId, { lat: r.lat, lng: r.lng }, input.dropoff!);
    if (q.currency !== r.currency) throw new ApiError(422, "currency_mismatch");
    deliveryMinor = q.priceMinor;
  }
  const total = subtotal + deliveryMinor;
  const phoneRow = await db.execute<{ phone: string | null }>(sql`SELECT phone FROM users WHERE id = ${user.id}`);
  const phone = input.phone?.replace(/\s+/g, "") || phoneRow[0]?.phone || null;
  if (input.mode === "delivery" && !phone) throw new ApiError(422, "phone_required");
  const order = await db.transaction(async (tx) => {
    const rows = await tx.execute<{ id: string; number: number }>(sql`
      INSERT INTO food_orders (pro_id, client_id, mode, items, subtotal_minor, delivery_minor, total_minor, currency_code, payment_method,
                               payment_state, delivery_held, city_id, dropoff_address, dropoff_lat, dropoff_lng, recipient_phone, note)
      VALUES (${r.id}, ${user.id}, ${input.mode}, ${JSON.stringify(lines)}::jsonb, ${subtotal}, ${deliveryMinor}, ${total}, ${r.currency},
              ${input.paymentMethod}, ${input.paymentMethod === "wallet" ? "held" : "unpaid"}, ${input.paymentMethod === "wallet" && deliveryMinor > 0},
              ${input.mode === "delivery" ? r.cityId : null}, ${input.dropoffAddress ?? null}, ${input.dropoff?.lat ?? null}, ${input.dropoff?.lng ?? null},
              ${phone}, ${input.note || null})
      RETURNING id, number::int AS number`);
    const o = rows[0];
    if (input.paymentMethod === "wallet") {
      const wallet = await walletId(tx, user.id, r.currency);
      await move(tx, wallet, -total, "food_payment", { actorId: user.id, counterpartyId: r.userId, note: `Commande n° ${o.number}` });
    }
    return o;
  });
  await db.execute(sql`INSERT INTO user_roles (user_id, role) VALUES (${user.id}, 'client') ON CONFLICT DO NOTHING`);
  const count = lines.reduce((s, l) => s + l.quantity, 0);
  await notify(db, r.userId, "food.order_new", { fr: `Nouvelle commande n° ${order.number}`, en: `New order no. ${order.number}` },
    { fr: `${count} article(s) · ${input.mode === "delivery" ? "livraison" : "à emporter"}`, en: `${count} item(s) · ${input.mode === "delivery" ? "delivery" : "takeaway"}` },
    "/pro/restaurant");
  return c.json({ order: { id: order.id, number: order.number, totalMinor: total } }, 201);
});

const orderColumns = sql`
  o.id, o.number::int AS number, o.mode, o.items, o.subtotal_minor::float8 AS "subtotalMinor", o.delivery_minor::float8 AS "deliveryMinor",
  o.total_minor::float8 AS "totalMinor", o.currency_code AS currency, o.payment_method AS "paymentMethod", o.payment_state AS "paymentState",
  o.dropoff_address AS "dropoffAddress", o.note, o.status, o.prep_minutes AS "prepMinutes", o.ride_id AS "rideId", o.refuse_reason AS "refuseReason",
  o.created_at AS "createdAt", o.accepted_at AS "acceptedAt", o.ready_at AS "readyAt", o.completed_at AS "completedAt", o.cancelled_at AS "cancelledAt",
  rd.status AS "rideStatus"`;

foodRoutes.get("/orders", async (c) => {
  const user = requireUser(c);
  const rows = await c.var.db.execute(sql`SELECT ${orderColumns}, pp.display_name AS "restaurantName", pp.slug AS "restaurantSlug",
      pp.workshop_address AS "restaurantAddress"
    FROM food_orders o JOIN pro_profiles pp ON pp.id = o.pro_id LEFT JOIN rides rd ON rd.id = o.ride_id
    WHERE o.client_id = ${user.id} ORDER BY o.created_at DESC LIMIT 50`);
  return c.json({ orders: rows });
});

foodRoutes.get("/orders/:id", async (c) => {
  const user = requireUser(c);
  const id = c.req.param("id");
  if (!z.string().uuid().safeParse(id).success) throw new ApiError(404, "order_not_found");
  const rows = await c.var.db.execute(sql`SELECT ${orderColumns}, pp.display_name AS "restaurantName", pp.slug AS "restaurantSlug",
      pp.workshop_address AS "restaurantAddress", pp.public_phone AS "restaurantPhone"
    FROM food_orders o JOIN pro_profiles pp ON pp.id = o.pro_id LEFT JOIN rides rd ON rd.id = o.ride_id
    WHERE o.id = ${id} AND o.client_id = ${user.id}`);
  if (!rows[0]) throw new ApiError(404, "order_not_found");
  return c.json({ order: rows[0] });
});

/** The client cancels before the restaurant has accepted. */
foodRoutes.post("/orders/:id/cancel", async (c) => {
  const user = requireUser(c);
  const id = c.req.param("id");
  if (!z.string().uuid().safeParse(id).success) throw new ApiError(404, "order_not_found");
  const db = c.var.db;
  const o = await db.transaction(async (tx) => {
    const rows = await tx.execute<{ id: string; number: number; proUserId: string }>(sql`UPDATE food_orders o SET status = 'cancelled', cancelled_at = now(), updated_at = now()
      FROM pro_profiles pp WHERE o.id = ${id} AND o.client_id = ${user.id} AND o.status = 'pending' AND pp.id = o.pro_id
      RETURNING o.id, o.number::int AS number, pp.user_id AS "proUserId"`);
    if (!rows[0]) return null;
    await refundFoodPayment(tx, id, user.id, "annulée par le client");
    return rows[0];
  });
  if (!o) throw new ApiError(409, "order_not_cancellable");
  await notify(db, o.proUserId, "food.order_cancelled", { fr: `Commande n° ${o.number} annulée par le client`, en: `Order no. ${o.number} cancelled by the client` }, null, "/pro/restaurant");
  return c.json({ ok: true });
});

/* ------------------------------------------------------------------ */
/* Restaurant space                                                    */
/* ------------------------------------------------------------------ */

const restaurant = (c: Ctx) => ownBusiness(c, "restaurant");

myRestaurantRoutes.get("/", async (c) => {
  const user = requireUser(c);
  const db = c.var.db;
  const rows = await db.execute(sql`SELECT pp.id, pp.kind, pp.display_name AS name, pp.slug, pp.published, pp.verification_status AS verification,
      u.member_id AS "memberId", co.currency_code AS currency, u.avatar_key AS "logoKey", pp.workshop_address AS address,
      pp.location IS NOT NULL AS "hasPosition"
    FROM pro_profiles pp JOIN users u ON u.id = pp.user_id JOIN countries co ON co.code = pp.country_code WHERE pp.user_id = ${user.id}`);
  const pro = rows[0] as { id: string; kind: string } | undefined;
  if (!pro) return c.json({ profile: null });
  if (pro.kind !== "restaurant") return c.json({ profile: pro, wrongModel: true });
  await db.execute(sql`INSERT INTO restaurant_settings (pro_id) VALUES (${pro.id}) ON CONFLICT DO NOTHING`);
  const [settings, dishes, orders] = await Promise.all([
    db.execute(sql`SELECT cuisine, is_open AS "isOpen", delivery, takeaway, prep_minutes AS "prepMinutes" FROM restaurant_settings WHERE pro_id = ${pro.id}`),
    db.execute(sql`SELECT id, category, name, description, price_minor::float8 AS "priceMinor", currency_code AS currency, options, available,
        delivery, photo_key AS "photoKey", sort_order AS "sortOrder"
      FROM restaurant_dishes WHERE pro_id = ${pro.id} ORDER BY sort_order, category, created_at`),
    db.execute(sql`SELECT ${orderColumns}, u.first_name || ' ' || left(u.last_name, 1) || '.' AS "clientName", o.recipient_phone AS "clientPhone"
      FROM food_orders o JOIN users u ON u.id = o.client_id LEFT JOIN rides rd ON rd.id = o.ride_id
      WHERE o.pro_id = ${pro.id} AND (o.status IN ('pending', 'accepted', 'ready', 'picked_up') OR o.created_at > now() - interval '2 days')
      ORDER BY (o.status = 'pending') DESC, o.created_at DESC LIMIT 100`),
  ]);
  return c.json({ profile: pro, settings: settings[0], dishes, orders });
});

myRestaurantRoutes.put("/settings", async (c) => {
  const pro = await restaurant(c);
  const input = await parseBody(c, z.object({
    cuisine: z.string().trim().max(80).nullish(),
    isOpen: z.boolean(),
    delivery: z.boolean(),
    takeaway: z.boolean(),
    prepMinutes: z.number().int().min(5).max(180),
  }));
  if (!input.delivery && !input.takeaway) throw new ApiError(422, "service_mode_required");
  await c.var.db.execute(sql`INSERT INTO restaurant_settings (pro_id, cuisine, is_open, delivery, takeaway, prep_minutes, updated_at)
    VALUES (${pro.id}, ${input.cuisine || null}, ${input.isOpen}, ${input.delivery}, ${input.takeaway}, ${input.prepMinutes}, now())
    ON CONFLICT (pro_id) DO UPDATE SET cuisine = excluded.cuisine, is_open = excluded.is_open, delivery = excluded.delivery,
      takeaway = excluded.takeaway, prep_minutes = excluded.prep_minutes, updated_at = now()`);
  return c.json({ ok: true });
});

const dishSchema = z.object({
  category: z.string().trim().min(1).max(40),
  name: z.string().trim().min(2).max(120),
  description: z.string().trim().max(1000).nullish(),
  priceMinor: z.number().int().positive().max(1e12),
  options: z.array(z.object({ name: z.string().trim().min(1).max(80), extraMinor: z.number().int().min(0).max(1e12) })).max(20).default([]),
  available: z.boolean().default(true),
  delivery: z.boolean().default(true),
  sortOrder: z.number().int().min(0).max(10000).default(100),
});

myRestaurantRoutes.post("/dishes", async (c) => {
  const pro = await restaurant(c);
  const d = await parseBody(c, dishSchema);
  const db = c.var.db;
  const n = await db.execute<{ n: number }>(sql`SELECT count(*)::int AS n FROM restaurant_dishes WHERE pro_id = ${pro.id}`);
  if (Number(n[0].n) >= 300) throw new ApiError(422, "too_many_dishes");
  await db.execute(sql`INSERT INTO restaurant_settings (pro_id) VALUES (${pro.id}) ON CONFLICT DO NOTHING`);
  const rows = await db.execute(sql`INSERT INTO restaurant_dishes (pro_id, category, name, description, price_minor, currency_code, options, available, delivery, sort_order)
    VALUES (${pro.id}, ${d.category}, ${d.name}, ${d.description || null}, ${d.priceMinor}, ${pro.currency}, ${JSON.stringify(d.options)}::jsonb,
            ${d.available}, ${d.delivery}, ${d.sortOrder}) RETURNING id`);
  return c.json({ dish: rows[0] }, 201);
});

async function ownDish(c: Ctx) {
  const pro = await restaurant(c);
  const id = c.req.param("id") ?? "";
  if (!z.string().uuid().safeParse(id).success) throw new ApiError(404, "dish_not_found");
  const rows = await c.var.db.execute<{ id: string; photoKey: string | null }>(sql`SELECT id, photo_key AS "photoKey" FROM restaurant_dishes WHERE id = ${id} AND pro_id = ${pro.id}`);
  if (!rows[0]) throw new ApiError(404, "dish_not_found");
  return rows[0];
}

myRestaurantRoutes.put("/dishes/:id", async (c) => {
  const dish = await ownDish(c);
  const d = await parseBody(c, dishSchema);
  await c.var.db.execute(sql`UPDATE restaurant_dishes SET category = ${d.category}, name = ${d.name}, description = ${d.description || null},
      price_minor = ${d.priceMinor}, options = ${JSON.stringify(d.options)}::jsonb, available = ${d.available}, delivery = ${d.delivery},
      sort_order = ${d.sortOrder}, updated_at = now()
    WHERE id = ${dish.id}`);
  return c.json({ ok: true });
});

myRestaurantRoutes.patch("/dishes/:id/available", async (c) => {
  const dish = await ownDish(c);
  const { available } = await parseBody(c, z.object({ available: z.boolean() }));
  await c.var.db.execute(sql`UPDATE restaurant_dishes SET available = ${available}, updated_at = now() WHERE id = ${dish.id}`);
  return c.json({ ok: true });
});

myRestaurantRoutes.post("/dishes/:id/photo", async (c) => {
  const dish = await ownDish(c);
  const form = await c.req.formData().catch(() => null);
  const file = form?.get("file");
  if (!file || typeof file === "string") throw new ApiError(422, "file_required");
  const ext = IMAGE_TYPES[file.type];
  if (!ext) throw new ApiError(422, "file_type_not_allowed");
  if (file.size > 8 * 1024 * 1024) throw new ApiError(422, "file_too_large");
  const key = `public/dishes/${dish.id}/${randomToken(16)}.${ext}`;
  await putObject(c.env, c.var.db, key, file);
  await c.var.db.execute(sql`UPDATE restaurant_dishes SET photo_key = ${key}, updated_at = now() WHERE id = ${dish.id}`);
  if (dish.photoKey) await deleteObject(c.env, c.var.db, dish.photoKey);
  return c.json({ photoKey: key });
});

myRestaurantRoutes.delete("/dishes/:id", async (c) => {
  const dish = await ownDish(c);
  await c.var.db.execute(sql`DELETE FROM restaurant_dishes WHERE id = ${dish.id}`);
  if (dish.photoKey) await deleteObject(c.env, c.var.db, dish.photoKey);
  return c.json({ ok: true });
});

async function ownOrder(c: Ctx) {
  const pro = await restaurant(c);
  const id = c.req.param("id") ?? "";
  if (!z.string().uuid().safeParse(id).success) throw new ApiError(404, "order_not_found");
  const rows = await c.var.db.execute(sql`SELECT o.id, o.number::int AS number, o.client_id AS "clientId", o.mode, o.status, o.payment_method AS "paymentMethod",
      o.city_id AS "cityId", o.dropoff_address AS "dropoffAddress", o.dropoff_lat::float8 AS "dropoffLat", o.dropoff_lng::float8 AS "dropoffLng",
      o.recipient_phone AS "recipientPhone", o.items, o.ride_id AS "rideId", rd.status AS "rideStatus",
      u.first_name || ' ' || u.last_name AS "clientName", ${pickupPoint}, pp.workshop_address AS address, pp.display_name AS "restaurantName"
    FROM food_orders o JOIN pro_profiles pp ON pp.id = o.pro_id JOIN cities ci ON ci.id = pp.city_id JOIN users u ON u.id = o.client_id
    LEFT JOIN rides rd ON rd.id = o.ride_id
    WHERE o.id = ${id} AND o.pro_id = ${pro.id}`);
  const o = rows[0] as {
    id: string; number: number; clientId: string; mode: string; status: string; paymentMethod: "cash" | "wallet"; cityId: string | null;
    dropoffAddress: string | null; dropoffLat: number | null; dropoffLng: number | null; recipientPhone: string | null;
    items: { name: string; quantity: number }[]; rideId: string | null; rideStatus: string | null; clientName: string; lat: number; lng: number;
    address: string | null; restaurantName: string;
  } | undefined;
  if (!o) throw new ApiError(404, "order_not_found");
  return { pro, order: o };
}

myRestaurantRoutes.post("/orders/:id/accept", async (c) => {
  const { order } = await ownOrder(c);
  const { prepMinutes } = await parseBody(c, z.object({ prepMinutes: z.number().int().min(5).max(180) }));
  const rows = await c.var.db.execute(sql`UPDATE food_orders SET status = 'accepted', prep_minutes = ${prepMinutes}, accepted_at = now(), updated_at = now()
    WHERE id = ${order.id} AND status = 'pending' RETURNING id`);
  if (!rows.length) throw new ApiError(409, "order_not_pending");
  await notify(c.var.db, order.clientId, "food.order_accepted", { fr: `Commande n° ${order.number} acceptée`, en: `Order no. ${order.number} accepted` },
    { fr: `${order.restaurantName} : prête dans environ ${prepMinutes} min.`, en: `${order.restaurantName}: ready in about ${prepMinutes} min.` }, `/restaurants/commandes/${order.id}`);
  return c.json({ ok: true });
});

myRestaurantRoutes.post("/orders/:id/refuse", async (c) => {
  const { order } = await ownOrder(c);
  const { reason } = await parseBody(c, z.object({ reason: z.string().trim().max(500).optional() }));
  const db = c.var.db;
  const done = await db.transaction(async (tx) => {
    const rows = await tx.execute(sql`UPDATE food_orders SET status = 'refused', refuse_reason = ${reason || null}, cancelled_at = now(), updated_at = now()
      WHERE id = ${order.id} AND status IN ('pending', 'accepted') RETURNING id`);
    if (!rows.length) return false;
    await refundFoodPayment(tx, order.id, null, "refusée par le restaurant");
    return true;
  });
  if (!done) throw new ApiError(409, "order_not_refusable");
  await notify(db, order.clientId, "food.order_refused", { fr: `Commande n° ${order.number} refusée`, en: `Order no. ${order.number} declined` },
    { fr: reason || "Le restaurant ne peut pas la préparer. Si vous avez payé par portefeuille, la somme vous est rendue.", en: reason || "The restaurant cannot prepare it. If you paid with the wallet, the amount was returned to you." },
    `/restaurants/commandes/${order.id}`);
  return c.json({ ok: true });
});

/** The order is ready: for a delivery, a NOHIVO DELIVERY run leaves now (also used to call a rider again after a cancelled run). */
myRestaurantRoutes.post("/orders/:id/ready", async (c) => {
  const { order } = await ownOrder(c);
  const db = c.var.db;
  const again = order.status === "ready" && order.mode === "delivery" && (!order.rideId || order.rideStatus === "cancelled");
  if (order.status !== "accepted" && !again) throw new ApiError(409, "order_not_accepted");
  if (order.status === "accepted") {
    const rows = await db.execute(sql`UPDATE food_orders SET status = 'ready', ready_at = now(), updated_at = now() WHERE id = ${order.id} AND status = 'accepted' RETURNING id`);
    if (!rows.length) throw new ApiError(409, "order_not_accepted");
  }
  if (order.mode === "takeaway") {
    await notify(db, order.clientId, "food.order_ready", { fr: `Commande n° ${order.number} prête`, en: `Order no. ${order.number} ready` },
      { fr: `Vous pouvez la récupérer chez ${order.restaurantName}.`, en: `You can collect it at ${order.restaurantName}.` }, `/restaurants/commandes/${order.id}`);
    return c.json({ ok: true });
  }
  const count = order.items.reduce((s, i) => s + i.quantity, 0);
  const ride = await createDeliveryRide(db, c.env, {
    clientId: order.clientId,
    cityId: order.cityId!,
    pickup: { lat: order.lat, lng: order.lng },
    pickupAddress: `${order.restaurantName}${order.address ? ` · ${order.address}` : ""}`.slice(0, 255),
    dropoff: { lat: order.dropoffLat!, lng: order.dropoffLng! },
    dropoffAddress: order.dropoffAddress!,
    packageDescription: `Repas : commande n° ${order.number} (${count} article(s))`,
    recipientName: order.clientName,
    recipientPhone: order.recipientPhone ?? "",
    note: null,
    paymentMethod: order.paymentMethod,
    // The delivery price held with the order moves to the run.
    beforePay: async (tx) => {
      const rows = await tx.execute<{ deliveryMinor: number; currency: string }>(sql`UPDATE food_orders SET delivery_held = false, updated_at = now()
        WHERE id = ${order.id} AND delivery_held RETURNING delivery_minor::float8 AS "deliveryMinor", currency_code AS currency`);
      const held = rows[0];
      if (held && Number(held.deliveryMinor) > 0) {
        const wallet = await walletId(tx, order.clientId, held.currency);
        await move(tx, wallet, Number(held.deliveryMinor), "food_refund", { note: `Commande n° ${order.number} : livraison payée à NOHIVO DELIVERY` });
      }
    },
  });
  await db.execute(sql`UPDATE food_orders SET ride_id = ${ride.id}, updated_at = now() WHERE id = ${order.id}`);
  await notify(db, order.clientId, "food.order_ready", { fr: `Commande n° ${order.number} prête`, en: `Order no. ${order.number} ready` },
    { fr: "Un livreur NOHIVO DELIVERY va la chercher.", en: "A NOHIVO DELIVERY rider is on the way to collect it." }, `/restaurants/commandes/${order.id}`);
  return c.json({ ok: true, rideId: ride.id });
});

/** Takeaway handed over to the client: the dishes are paid to the restaurant. */
myRestaurantRoutes.post("/orders/:id/handed-over", async (c) => {
  const { order } = await ownOrder(c);
  if (order.mode !== "takeaway") throw new ApiError(422, "delivery_follows_the_rider");
  const db = c.var.db;
  const done = await db.transaction(async (tx) => {
    const rows = await tx.execute(sql`UPDATE food_orders SET status = 'completed', completed_at = now(), updated_at = now()
      WHERE id = ${order.id} AND status IN ('accepted', 'ready') RETURNING id`);
    if (!rows.length) return false;
    await releaseFoodPayment(tx, order.id, null);
    return true;
  });
  if (!done) throw new ApiError(409, "order_status_invalid");
  return c.json({ ok: true });
});
