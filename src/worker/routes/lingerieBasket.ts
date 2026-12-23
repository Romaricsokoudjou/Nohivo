import { Hono } from "hono";
import { sql } from "drizzle-orm";
import { z } from "zod";
import type { AppEnv, Env } from "../env";
import type { Database } from "../db/client";
import { ApiError, parseBody } from "../lib/http";
import { requirePermission, requireUser } from "../lib/session";
import { getSetting } from "../lib/money";
import { move, walletId, type Executor } from "../lib/wallet";
import { notify } from "../lib/notify";
import { sendPushToUser } from "../lib/webpush";
import { audit } from "../lib/audit";
import { adminsWith } from "../lib/place";
import { lingerieBlock } from "../lib/intimate";
import { afterStoreOrderCreated, createStoreOrderTx, financeEntry, storeOrderInput } from "./storeOrders";

/**
 * NOHIVO LINGERIE: the corbeille (Romaric, 2026-12-23, for the Lingerie only).
 *
 * - « Le client dois mettre a la corbeille et puis valider »: lingerie articles go to the corbeille, then the client
 *   validates and pays the whole corbeille at once (Mobile Money or the wallet). One order per article, grouped in a
 *   store_baskets row, so every existing step (suppliers called, delivery, refund, payout) stays the same.
 * - « Les achats de plus de 150 000 FCFA seront livrés gratuitement »: from that amount the delivery is free. Below it,
 *   « Nohivo entrera en contact avec le client après la commande validée pour discuter les frais de livraison »: the
 *   administrators are told to call, they enter the agreed fee, the client pays it in the app. Nothing leaves before.
 * - « quand le client clique sans payer, l'application lui envoie une notification après 5 min »: 5 minutes after the
 *   last touch of a corbeille that is still not paid, one discreet reminder (no article name).
 */
export const basketRoutes = new Hono<AppEnv>();
export const adminBasketRoutes = new Hono<AppEnv>();

export interface BasketSettings { freeFrom: Record<string, number>; reminderMinutes: number }
export const getBasketSettings = (db: Executor) =>
  getSetting<BasketSettings>(db, "lingerie_basket", { freeFrom: { XAF: 150000, XOF: 150000 }, reminderMinutes: 5 });

/** Amount from which a lingerie corbeille is delivered free; null for a currency without a threshold (then always free). */
export function freeFromMinor(s: BasketSettings, currency: string): number | null {
  const v = s.freeFrom?.[currency];
  return typeof v === "number" && v > 0 ? v : null;
}

/** free, or discuss (NOHIVO calls the client about the delivery fee) below the threshold. */
export function deliveryStateFor(itemsMinor: number, threshold: number | null): "free" | "discuss" {
  return threshold === null || itemsMinor >= threshold ? "free" : "discuss";
}

interface Line {
  variantId: string; productId: string; quantity: number; productName: string; variantLabel: string; photoKey: string | null;
  unitPriceMinor: number; available: number; currency: string; active: boolean;
}

async function lines(db: Executor, userId: string): Promise<Line[]> {
  return (await db.execute(sql`SELECT ci.variant_id AS "variantId", p.id AS "productId", ci.quantity, p.name AS "productName",
      concat_ws(' · ', v.color, v.size, v.config) AS "variantLabel",
      (SELECT ph.object_key FROM store_product_photos ph WHERE ph.product_id = p.id ORDER BY ph.sort_order, ph.created_at LIMIT 1) AS "photoKey",
      store_promo_price(v.price_minor, store_promo_bp(p.id))::float8 AS "unitPriceMinor", (v.stock_on_hand - v.stock_reserved) AS available,
      p.currency_code AS currency, (v.active AND p.status = 'approved' AND s.status = 'active') AS active
    FROM store_cart_items ci JOIN store_product_variants v ON v.id = ci.variant_id JOIN store_products p ON p.id = v.product_id
      JOIN store_shops s ON s.id = p.shop_id
    WHERE ci.user_id = ${userId} ORDER BY ci.added_at`)) as unknown as Line[];
}

/** The last touch of the corbeille: a reminder goes 5 minutes after it if nothing is paid. */
export async function touchBasket(env: Env, db: Executor, userId: string) {
  await db.execute(sql`INSERT INTO store_cart_nudges (user_id, touched_at, reminded_at) VALUES (${userId}, now(), NULL)
    ON CONFLICT (user_id) DO UPDATE SET touched_at = now(), reminded_at = NULL`);
  const minutes = (await getBasketSettings(db)).reminderMinutes || 5;
  // The user's own SignalHub wakes up once, at that time (no cron every minute, so the database can sleep).
  if (env.SIGNALS) {
    try {
      await env.SIGNALS.get(env.SIGNALS.idFromName(userId)).scheduleBasketReminder(userId, Date.now() + minutes * 60_000 + 5_000);
    } catch (e) {
      console.error("basket reminder schedule failed", (e as Error).message);
    }
  }
}

/** Sends the reminder when the corbeille is still there, untouched for the set minutes and not reminded yet. */
export async function sendBasketReminder(env: Env, db: Database, userId: string) {
  const minutes = (await getBasketSettings(db)).reminderMinutes || 5;
  const rows = await db.execute(sql`UPDATE store_cart_nudges n SET reminded_at = now()
    WHERE n.user_id = ${userId} AND n.reminded_at IS NULL AND n.touched_at <= now() - make_interval(mins => ${minutes})
      AND n.touched_at > now() - interval '1 day' AND EXISTS (SELECT 1 FROM store_cart_items ci WHERE ci.user_id = n.user_id)
    RETURNING n.user_id`);
  if (!rows.length) return false;
  // Discreet: never the article (lock screen), as for every NOHIVO LINGERIE notice.
  const title = { fr: "NOHIVO : ta corbeille t'attend", en: "NOHIVO: your basket is waiting" };
  const body = { fr: "Ta commande n'est pas encore validée.", en: "Your order is not validated yet." };
  await notify(db, userId, "store.basket.reminder", title, body, "/boutique/corbeille");
  await sendPushToUser(env, db, userId, { kind: "store", title: title.fr, body: body.fr, tag: "store-basket", url: "/boutique/corbeille" },
    { ttl: 3600, urgency: "normal" }).catch(() => 0);
  return true;
}

/* ---------------- Client ---------------- */

basketRoutes.get("/", async (c) => {
  const user = requireUser(c);
  const db = c.var.db;
  const [items, settings] = await Promise.all([lines(db, user.id), getBasketSettings(db)]);
  const [home] = (await db.execute(sql`SELECT c.currency_code AS currency FROM users u JOIN countries c ON c.code = u.country_code WHERE u.id = ${user.id}`)) as unknown as { currency: string }[];
  const currency = items[0]?.currency ?? home?.currency ?? "XAF";
  const itemsMinor = items.filter((i) => i.active).reduce((s, i) => s + i.unitPriceMinor * i.quantity, 0);
  const threshold = freeFromMinor(settings, currency);
  const [wallet] = (await db.execute(sql`SELECT (balance_minor + bonus_minor + commission_minor + place_minor)::float8 AS balance
    FROM wallets WHERE user_id = ${user.id} AND currency_code = ${currency}`)) as unknown as { balance: number }[];
  return c.json({
    items, currency, itemsMinor, freeFromMinor: threshold, delivery: deliveryStateFor(itemsMinor, threshold),
    missingForFreeMinor: threshold !== null && itemsMinor < threshold ? threshold - itemsMinor : 0,
    walletMinor: Number(wallet?.balance ?? 0),
  });
});

basketRoutes.get("/count", async (c) => {
  const user = requireUser(c);
  const [r] = (await c.var.db.execute(sql`SELECT coalesce(sum(quantity), 0)::int AS n FROM store_cart_items WHERE user_id = ${user.id}`)) as unknown as { n: number }[];
  return c.json({ count: r?.n ?? 0 });
});

basketRoutes.post("/items", async (c) => {
  const user = requireUser(c);
  const input = await parseBody(c, z.object({ variantId: z.string().uuid(), quantity: z.number().int().min(1).max(10).default(1) }));
  const db = c.var.db;
  const [v] = (await db.execute(sql`SELECT p.id AS "productId", p.category_code AS category, p.currency_code AS currency, s.owner_id AS "ownerId",
      (v.stock_on_hand - v.stock_reserved) AS available
    FROM store_product_variants v JOIN store_products p ON p.id = v.product_id JOIN store_shops s ON s.id = p.shop_id
    WHERE v.id = ${input.variantId} AND v.active AND p.status = 'approved' AND s.status = 'active'`)) as unknown as
    { productId: string; category: string; currency: string; ownerId: string; available: number }[];
  if (!v) throw new ApiError(404, "product_not_found");
  // The corbeille is for the Lingerie only (Romaric, 2026-12-23: « Lingerie seulement »).
  if (v.category !== "lingerie") throw new ApiError(422, "basket_lingerie_only");
  if (v.ownerId === user.id) throw new ApiError(422, "store_own_product");
  const blocked = await lingerieBlock(db, v.productId, user.id, null);
  if (blocked) throw new ApiError(403, blocked);
  const [other] = (await db.execute(sql`SELECT 1 FROM store_cart_items ci JOIN store_product_variants v ON v.id = ci.variant_id
    JOIN store_products p ON p.id = v.product_id WHERE ci.user_id = ${user.id} AND p.currency_code <> ${v.currency} LIMIT 1`)) as unknown[];
  if (other) throw new ApiError(422, "basket_currency_mixed");
  const [row] = (await db.execute(sql`INSERT INTO store_cart_items (user_id, variant_id, quantity) VALUES (${user.id}, ${input.variantId}, ${input.quantity})
    ON CONFLICT (user_id, variant_id) DO UPDATE SET quantity = least(10, store_cart_items.quantity + excluded.quantity)
    RETURNING quantity`)) as unknown as { quantity: number }[];
  if (row.quantity > Math.max(0, v.available)) {
    await db.execute(sql`UPDATE store_cart_items SET quantity = greatest(1, ${Math.max(1, v.available)}) WHERE user_id = ${user.id} AND variant_id = ${input.variantId}`);
    if (v.available < 1) {
      await db.execute(sql`DELETE FROM store_cart_items WHERE user_id = ${user.id} AND variant_id = ${input.variantId}`);
      throw new ApiError(409, "store_out_of_stock");
    }
  }
  await touchBasket(c.env, db, user.id);
  return c.json({ ok: true }, 201);
});

basketRoutes.patch("/items/:variantId", async (c) => {
  const user = requireUser(c);
  const id = c.req.param("variantId");
  if (!z.string().uuid().safeParse(id).success) throw new ApiError(404, "basket_item_not_found");
  const { quantity } = await parseBody(c, z.object({ quantity: z.number().int().min(1).max(10) }));
  const rows = await c.var.db.execute(sql`UPDATE store_cart_items SET quantity = ${quantity} WHERE user_id = ${user.id} AND variant_id = ${id} RETURNING 1`);
  if (!rows.length) throw new ApiError(404, "basket_item_not_found");
  await touchBasket(c.env, c.var.db, user.id);
  return c.json({ ok: true });
});

basketRoutes.delete("/items/:variantId", async (c) => {
  const user = requireUser(c);
  const id = c.req.param("variantId");
  if (!z.string().uuid().safeParse(id).success) throw new ApiError(404, "basket_item_not_found");
  await c.var.db.execute(sql`DELETE FROM store_cart_items WHERE user_id = ${user.id} AND variant_id = ${id}`);
  return c.json({ ok: true });
});

/** The client opened the payment page: counts as a touch (the reminder goes 5 minutes later if nothing is paid). */
basketRoutes.post("/touch", async (c) => {
  const user = requireUser(c);
  const [has] = (await c.var.db.execute(sql`SELECT 1 FROM store_cart_items WHERE user_id = ${user.id} LIMIT 1`)) as unknown[];
  if (has) await touchBasket(c.env, c.var.db, user.id);
  return c.json({ ok: true });
});

const deliveryInput = storeOrderInput.omit({ variantId: true, quantity: true });

/** Validation of the corbeille: every article ordered and paid in one transaction, or nothing. */
basketRoutes.post("/checkout", async (c) => {
  const user = requireUser(c);
  const input = await parseBody(c, deliveryInput);
  const db = c.var.db;
  const settings = await getBasketSettings(db);
  const result = await db.transaction(async (tx) => {
    const items = (await lines(tx, user.id)).filter((i) => i.active);
    if (!items.length) throw new ApiError(422, "basket_empty");
    await tx.execute(sql`SELECT 1 FROM store_cart_items WHERE user_id = ${user.id} FOR UPDATE`);
    const currency = items[0].currency;
    if (items.some((i) => i.currency !== currency)) throw new ApiError(422, "basket_currency_mixed");
    const itemsMinor = items.reduce((s, i) => s + i.unitPriceMinor * i.quantity, 0);
    const threshold = freeFromMinor(settings, currency);
    const state = deliveryStateFor(itemsMinor, threshold);
    const [b] = (await tx.execute(sql`INSERT INTO store_baskets (number, client_id, currency_code, items_minor, free_from_minor, delivery_state)
      VALUES ('NL-' || to_char(now(), 'YYMM') || '-' || lpad(nextval('store_basket_number_seq')::text, 5, '0'), ${user.id}, ${currency},
        ${itemsMinor}, ${threshold}, ${state}) RETURNING id, number`)) as unknown as { id: string; number: string }[];
    const orders: { id: string; number: string }[] = [];
    for (const i of items) {
      // Each article: the same order as a single purchase (stock reserved, wallet debited, suppliers called after).
      const o = await createStoreOrderTx(tx, user.id, { ...input, variantId: i.variantId, quantity: i.quantity }, undefined, 0);
      await tx.execute(sql`UPDATE store_orders SET basket_id = ${b.id} WHERE id = ${o.id}`);
      orders.push(o);
    }
    await tx.execute(sql`DELETE FROM store_cart_items WHERE user_id = ${user.id}`);
    await tx.execute(sql`DELETE FROM store_cart_nudges WHERE user_id = ${user.id}`);
    return { basket: b, orders, state, itemsMinor, currency };
  });
  for (const o of result.orders) await afterStoreOrderCreated(c.env, db, o.id, c.executionCtx);
  if (result.state === "discuss") {
    // Below the threshold: NOHIVO calls the client about the delivery fee (Romaric, 2026-12-23).
    for (const a of await adminsWith(db, "store.logistics")) {
      await notify(db, a.id, "store.basket.delivery", { fr: "NOHIVO LINGERIE : frais de livraison à convenir", en: "NOHIVO LINGERIE: delivery fee to agree" },
        { fr: `Corbeille ${result.basket.number} sous le seuil de livraison gratuite : appeler le client.`, en: `Basket ${result.basket.number} below the free delivery amount: call the client.` },
        "/admin/boutique/corbeilles");
    }
  }
  return c.json({ basketId: result.basket.id, number: result.basket.number, delivery: result.state, orders: result.orders }, 201);
});

/** The corbeille an order belongs to, and where its delivery fee stands. */
basketRoutes.get("/of-order/:orderId", async (c) => {
  const user = requireUser(c);
  const id = c.req.param("orderId");
  if (!z.string().uuid().safeParse(id).success) throw new ApiError(404, "order_not_found");
  const [b] = (await c.var.db.execute(sql`SELECT b.id, b.number, b.delivery_state AS "deliveryState", b.delivery_fee_minor::float8 AS "feeMinor",
      b.currency_code AS currency, b.items_minor::float8 AS "itemsMinor", b.free_from_minor::float8 AS "freeFromMinor", b.delivery_note AS note,
      (SELECT count(*)::int FROM store_orders x WHERE x.basket_id = b.id) AS articles,
      (SELECT (balance_minor + bonus_minor + commission_minor + place_minor)::float8 FROM wallets w WHERE w.user_id = b.client_id AND w.currency_code = b.currency_code) AS "walletMinor"
    FROM store_orders o JOIN store_baskets b ON b.id = o.basket_id WHERE o.id = ${id} AND o.client_id = ${user.id}`)) as unknown as Record<string, unknown>[];
  return c.json({ basket: b ?? null });
});

/** The client pays the delivery fee agreed with NOHIVO (from the wallet; Mobile Money first fills the wallet). */
basketRoutes.post("/:id/pay-delivery", async (c) => {
  const user = requireUser(c);
  const id = c.req.param("id");
  if (!z.string().uuid().safeParse(id).success) throw new ApiError(404, "basket_not_found");
  const db = c.var.db;
  await db.transaction(async (tx) => {
    const [b] = (await tx.execute(sql`SELECT id, number, delivery_state AS state, delivery_fee_minor::float8 AS fee, currency_code AS currency
      FROM store_baskets WHERE id = ${id} AND client_id = ${user.id} FOR UPDATE`)) as unknown as { id: string; number: string; state: string; fee: number; currency: string }[];
    if (!b) throw new ApiError(404, "basket_not_found");
    if (b.state !== "due" || !(b.fee > 0)) throw new ApiError(409, "basket_delivery_not_due");
    // The fee goes on the first order of the corbeille that can still leave: its refund and NOHIVO's share then follow the usual steps.
    const [o] = (await tx.execute(sql`SELECT o.id, o.number, o.shop_id AS "shopId" FROM store_orders o WHERE o.basket_id = ${b.id}
      AND o.status IN ('paid', 'confirmed', 'prepared', 'invoiced') ORDER BY o.created_at, o.number LIMIT 1 FOR UPDATE`)) as unknown as { id: string; number: string; shopId: string }[];
    if (!o) throw new ApiError(409, "basket_nothing_to_deliver");
    await move(tx, await walletId(tx, user.id, b.currency), -b.fee, "store_payment", { actorId: user.id, note: `NOHIVO LINGERIE ${b.number} : livraison` });
    await tx.execute(sql`UPDATE store_orders SET delivery_minor = delivery_minor + ${b.fee}, total_minor = total_minor + ${b.fee}, updated_at = now() WHERE id = ${o.id}`);
    await tx.execute(sql`UPDATE store_baskets SET delivery_state = 'paid', fee_paid_at = now() WHERE id = ${b.id}`);
    await financeEntry(tx, { id: o.id, shopId: o.shopId, currency: b.currency }, "payment_received", b.fee, user.id, `Livraison ${b.number}`);
  });
  return c.json({ ok: true });
});

/* ---------------- ADMIN ---------------- */

adminBasketRoutes.get("/", async (c) => {
  requirePermission(c, "store.read");
  const state = z.enum(["discuss", "due", "paid", "free", "all"]).catch("discuss").parse(c.req.query("state") ?? "discuss");
  const rows = await c.var.db.execute(sql`SELECT b.id, b.number, b.delivery_state AS "deliveryState", b.delivery_fee_minor::float8 AS "feeMinor",
      b.items_minor::float8 AS "itemsMinor", b.free_from_minor::float8 AS "freeFromMinor", b.currency_code AS currency, b.delivery_note AS note,
      b.created_at AS "createdAt", b.fee_set_at AS "feeSetAt", b.fee_paid_at AS "feePaidAt",
      trim(coalesce(u.first_name, '') || ' ' || coalesce(u.last_name, '')) AS "clientName", u.member_id AS "clientMemberId",
      o.delivery_name AS "deliveryName", o.delivery_phone AS "deliveryPhone", o.delivery_city AS "deliveryCity", o.delivery_country AS "deliveryCountry",
      o.delivery_address AS "deliveryAddress",
      (SELECT json_agg(json_build_object('id', x.id, 'number', x.number, 'status', x.status, 'productName', x.product_name, 'quantity', x.quantity) ORDER BY x.created_at)
        FROM store_orders x WHERE x.basket_id = b.id) AS orders
    FROM store_baskets b JOIN users u ON u.id = b.client_id
      JOIN LATERAL (SELECT * FROM store_orders y WHERE y.basket_id = b.id ORDER BY y.created_at LIMIT 1) o ON true
    WHERE (${state} = 'all' OR b.delivery_state = ${state})
    ORDER BY b.created_at DESC LIMIT 200`);
  return c.json({ baskets: rows });
});

/** After the call: the agreed fee (0 = NOHIVO offers it). The client is told discreetly and pays it in the app. */
adminBasketRoutes.post("/:id/fee", async (c) => {
  const actor = requirePermission(c, "store.logistics");
  const id = c.req.param("id");
  if (!z.string().uuid().safeParse(id).success) throw new ApiError(404, "basket_not_found");
  const input = await parseBody(c, z.object({ feeMinor: z.number().int().min(0).max(100_000_000), note: z.string().trim().max(300).optional().transform((v) => v || null) }));
  const db = c.var.db;
  const [b] = (await db.execute(sql`UPDATE store_baskets SET delivery_fee_minor = ${input.feeMinor}, delivery_note = ${input.note},
      delivery_state = ${input.feeMinor > 0 ? "due" : "free"}, fee_set_by = ${actor.id}, fee_set_at = now()
    WHERE id = ${id} AND delivery_state IN ('discuss', 'due') RETURNING id, number, client_id AS "clientId", delivery_state AS state`)) as unknown as
    { id: string; number: string; clientId: string; state: string }[];
  if (!b) throw new ApiError(409, "basket_delivery_settled");
  const [first] = (await db.execute(sql`SELECT id FROM store_orders WHERE basket_id = ${b.id} ORDER BY created_at LIMIT 1`)) as unknown as { id: string }[];
  const link = first ? `/boutique/commandes/${first.id}` : "/boutique/commandes";
  await notify(db, b.clientId, "store.basket.fee",
    b.state === "due"
      ? { fr: "NOHIVO : frais de livraison prêts", en: "NOHIVO: delivery fee ready" }
      : { fr: "NOHIVO : livraison offerte", en: "NOHIVO: delivery offered" },
    { fr: b.number, en: b.number }, link);
  await audit(c, "store_basket.fee", "store_basket", b.id, input);
  return c.json({ ok: true, state: b.state });
});

/** Shipping waits until the delivery fee of a lingerie corbeille below the threshold is settled. */
export async function basketDeliveryPending(db: Executor, orderId: string) {
  const [r] = (await db.execute(sql`SELECT b.delivery_state AS state FROM store_orders o JOIN store_baskets b ON b.id = o.basket_id WHERE o.id = ${orderId}`)) as unknown as { state: string }[];
  return !!r && (r.state === "discuss" || r.state === "due");
}
