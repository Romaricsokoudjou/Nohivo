import { Hono, type Context } from "hono";
import { sql } from "drizzle-orm";
import { z } from "zod";
import type { AppEnv, Env } from "../env";
import type { Database } from "../db/client";
import { ApiError, parseBody, parseQuery } from "../lib/http";
import { inAdminZone, requirePermission, requireUser } from "../lib/session";
import { randomDigits, randomToken } from "../lib/crypto";
import { getObject, putObject } from "../lib/storage";
import { notify } from "../lib/notify";
import { sendMail } from "../lib/mailer";
import { audit } from "../lib/audit";
import { getSetting, setSetting } from "../lib/money";
import { move, platformWalletId, walletId, type Executor } from "../lib/wallet";
import { sponsorOf } from "../lib/settlement";
import { sendPushToUser } from "../lib/webpush";
import { fromCountrySql, supplierInZone } from "./storeCatalog";
import { lingerieBlock } from "../lib/intimate";

/**
 * NOHIVO STORE, lot 3: orders.
 *
 * 1. The client confirms the order: the variant is reserved and the NOHIVO wallet is debited in one transaction
 *    (a variant with nothing available cannot be sold; two clients cannot buy the last unit). Paying with the wallet is
 *    the only method today: the debit is checked by the server, never a confirmation shown on screen.
 * 2. The seller confirms the availability (or refuses: the client is refunded at once), prepares the device, picks
 *    its IMEI or serial number and sends their invoice to NOHIVO.
 * 3. NOHIVO checks the seller's invoice and issues the client's invoice (numbered, printable as PDF, sent by e-mail).
 *    By default NOHIVO invoices "in the name and on behalf of" the seller: it never assumes it owns the device.
 * 4. NOHIVO organises the delivery (its couriers or an approved carrier). The client gives a 6-digit code at handover;
 *    the code entered by the delivery team proves the reception. The client can also confirm the reception.
 * 5. When the return period is over, the order is closed: the seller's share (price minus the shop's commission, frozen
 *    at order time) goes to the seller's wallet, the commission and the delivery fee to the NOHIVO wallet.
 * Every step is recorded in store_order_events, every amount in store_finance_entries.
 */
export const storeOrderRoutes = new Hono<AppEnv>();
export const myStoreOrderRoutes = new Hono<AppEnv>();
export const adminStoreOrderRoutes = new Hono<AppEnv>();

type Ctx = Context<AppEnv>;
type OrderStatus = "paid" | "confirmed" | "prepared" | "invoiced" | "shipping" | "delivered" | "received" | "closed" | "cancelled" | "returned";

const STATUS_TEXT: Record<OrderStatus, { fr: string; en: string }> = {
  paid: { fr: "Commande payée", en: "Order paid" },
  confirmed: { fr: "Commande confirmée par la boutique", en: "Order confirmed by the shop" },
  prepared: { fr: "Produit préparé", en: "Product prepared" },
  invoiced: { fr: "Facture disponible", en: "Invoice available" },
  shipping: { fr: "Livraison en cours", en: "Out for delivery" },
  delivered: { fr: "Livré", en: "Delivered" },
  received: { fr: "Réception confirmée", en: "Reception confirmed" },
  closed: { fr: "Commande clôturée", en: "Order closed" },
  cancelled: { fr: "Commande annulée et remboursée", en: "Order cancelled and refunded" },
  returned: { fr: "Retour accepté et remboursé", en: "Return accepted and refunded" },
};

export interface InvoiceIdentity { name: string; address: string; taxId: string; email: string }
const getInvoiceMode = (db: Executor) => getSetting<"agent" | "reseller">(db, "store_invoice_mode", "agent");
const getIdentity = (db: Executor) => getSetting<InvoiceIdentity>(db, "store_invoice_identity", { name: "NOHIVO", address: "", taxId: "", email: "no-reply@nohivo.space" });
const getTaxRates = (db: Executor) => getSetting<Record<string, number>>(db, "store_tax_rates", {});

/**
 * Delivery is paid by NOHIVO (Romaric, 2026-12-13): the client and the seller pay nothing for it.
 * The zones only record what a delivery costs NOHIVO in a city (or the country), to follow that cost; null when none is set.
 */
async function deliveryCost(db: Executor, country: string, city: string) {
  const [row] = (await db.execute(sql`SELECT fee_minor::float8 AS fee FROM store_delivery_zones
    WHERE active AND country_code = ${country} AND (lower(city) = lower(${city}) OR city IS NULL)
    ORDER BY (city IS NOT NULL) DESC LIMIT 1`)) as unknown as { fee: number }[];
  return row ? Number(row.fee) : null;
}

export async function recordEvent(db: Executor, orderId: string, from: string | null, to: string, actorId: string | null, note: string | null) {
  await db.execute(sql`INSERT INTO store_order_events (order_id, from_status, to_status, actor_id, note) VALUES (${orderId}, ${from}, ${to}, ${actorId}, ${note})`);
}

export async function financeEntry(db: Executor, o: { id: string; shopId: string; currency: string }, kind: string, amount: number, actorId: string | null, note: string | null = null) {
  await db.execute(sql`INSERT INTO store_finance_entries (order_id, shop_id, kind, amount_minor, currency_code, note, actor_id)
    VALUES (${o.id}, ${o.shopId}, ${kind}, ${amount}, ${o.currency}, ${note}, ${actorId})`);
}

export interface OrderCore {
  id: string; number: string; status: OrderStatus; clientId: string; shopId: string; ownerId: string; variantId: string; quantity: number;
  totalMinor: number; itemsMinor: number; deliveryMinor: number; commissionMinor: number; sellerMinor: number; currency: string;
  productName: string; returnDays: number; warrantyMonths: number; handoverCode: string | null; serialIds: string[]; shopEmail: string | null;
  /** NOHIVO's own catalogue: a supplier who ticked the product takes the order and is paid at reception. */
  isHouse: boolean; supplierId: string | null;
  /** NOHIVO LINGERIE article: notifications stay discreet (no article name), suppliers use the NOHIVO LINGERIE app. */
  isLingerie: boolean;
}

const coreSelect = sql`o.id, o.number, o.status, o.client_id AS "clientId", o.shop_id AS "shopId", s.owner_id AS "ownerId", o.variant_id AS "variantId",
  o.quantity, o.total_minor::float8 AS "totalMinor", o.items_minor::float8 AS "itemsMinor", o.delivery_minor::float8 AS "deliveryMinor",
  o.commission_minor::float8 AS "commissionMinor", o.seller_minor::float8 AS "sellerMinor", o.currency_code AS currency, o.product_name AS "productName",
  o.return_days AS "returnDays", o.warranty_months AS "warrantyMonths", o.handover_code AS "handoverCode", o.serial_ids AS "serialIds", s.email AS "shopEmail",
  s.is_house AS "isHouse", o.supplier_id AS "supplierId",
  coalesce((SELECT p.category_code = 'lingerie' FROM store_products p WHERE p.id = o.product_id), false) AS "isLingerie"`;

export async function loadCore(db: Executor, id: string, lock = false) {
  if (!z.string().uuid().safeParse(id).success) throw new ApiError(404, "order_not_found");
  const rows = await db.execute(sql`SELECT ${coreSelect} FROM store_orders o JOIN store_shops s ON s.id = o.shop_id WHERE o.id = ${id} ${lock ? sql`FOR UPDATE OF o` : sql``}`);
  const o = rows[0] as unknown as OrderCore | undefined;
  if (!o) throw new ApiError(404, "order_not_found");
  return o;
}

/** Moves the order from one of the allowed statuses; false when it was not in one of them (nothing changed). */
export async function setStatus(db: Executor, o: OrderCore, from: OrderStatus[], to: OrderStatus, actorId: string | null, note: string | null, extra = sql``) {
  const rows = await db.execute(sql`UPDATE store_orders SET status = ${to}, updated_at = now() ${extra}
    WHERE id = ${o.id} AND status IN ${sql.raw(`(${from.map((f) => `'${f}'`).join(", ")})`)} RETURNING id`);
  if (!rows[0]) return false;
  await recordEvent(db, o.id, o.status, to, actorId, note);
  return true;
}

/** Tells the client and the seller (in-app, and by e-mail for the client). */
export async function tell(env: Env, db: Database, o: OrderCore, to: OrderStatus, opts: { client?: boolean; seller?: boolean; note?: string | null; ctx?: { waitUntil(p: Promise<unknown>): void } } = {}) {
  if (o.isLingerie) return tellDiscreet(env, db, o, to, opts);
  const t = STATUS_TEXT[to];
  const body = { fr: `${o.number} · ${o.productName}${opts.note ? ` · ${opts.note}` : ""}`, en: `${o.number} · ${o.productName}${opts.note ? ` · ${opts.note}` : ""}` };
  if (opts.client !== false) {
    await notify(db, o.clientId, `store.order.${to}`, { fr: `NOHIVO STORE : ${t.fr}`, en: `NOHIVO STORE: ${t.en}` }, body, `/boutique/commandes/${o.id}`);
    const [u] = (await db.execute(sql`SELECT email, language, first_name AS "firstName" FROM users WHERE id = ${o.clientId}`)) as unknown as { email: string | null; language: string; firstName: string }[];
    if (u?.email) {
      const en = u.language === "en";
      const text = [en ? `Hello ${u.firstName},` : `Bonjour ${u.firstName},`, "", `${o.number} · ${o.productName}`, en ? t.en : t.fr, opts.note ? `\n${opts.note}` : "",
        "", `https://nohivo.space/boutique/commandes/${o.id}`, "", "NOHIVO STORE"].join("\n");
      const p = sendMail(env, { to: u.email, subject: `NOHIVO STORE · ${o.number} · ${en ? t.en : t.fr}`, text }).catch(() => false);
      if (opts.ctx) opts.ctx.waitUntil(p); else await p;
    }
  }
  if (opts.seller && !o.isHouse) {
    await notify(db, o.ownerId, `store.seller.order.${to}`, { fr: `NOHIVO STORE : ${t.fr}`, en: `NOHIVO STORE: ${t.en}` }, body, `/store/vendeur/commandes/${o.id}`);
  }
}

/** Refunds the whole amount paid and frees the reserved units (before the device left the shop). */
/** What the client paid for an order: the full total, or the sum of the instalments paid when it is a paiement échelonné. */
export async function orderPaidMinor(tx: Executor, orderId: string, totalMinor: number) {
  const [r] = (await tx.execute(sql`SELECT pl.id, coalesce((SELECT sum(p.amount_minor) FROM store_installment_payments p WHERE p.plan_id = pl.id AND p.paid_at IS NOT NULL), 0)::float8 AS paid
    FROM store_installment_plans pl WHERE pl.order_id = ${orderId}`)) as unknown as { id: string; paid: number }[];
  return r ? Number(r.paid) : totalMinor;
}

/** Ends the paiement échelonné of a cancelled or returned order: nothing more is asked of the client. */
export async function endInstallmentPlan(tx: Executor, orderId: string, reason: string) {
  await tx.execute(sql`UPDATE store_installment_plans SET status = 'cancelled', cancelled_at = now(), review_note = coalesce(review_note, ${reason.slice(0, 500)}), updated_at = now()
    WHERE order_id = ${orderId} AND status IN ('active', 'late')`);
}

async function refundAndRelease(tx: Executor, o: OrderCore, actorId: string | null, reason: string) {
  // A paiement échelonné refunds what the client paid so far; the instalments still to come are dropped with the plan.
  const paid = await orderPaidMinor(tx, o.id, o.totalMinor);
  const client = await walletId(tx, o.clientId, o.currency);
  if (paid > 0) await move(tx, client, paid, "store_refund", { actorId, note: `NOHIVO STORE ${o.number} : ${reason}`.slice(0, 250) });
  await financeEntry(tx, o, "refund", -paid, actorId, reason);
  await endInstallmentPlan(tx, o.id, reason);
  const rows = await tx.execute(sql`UPDATE store_product_variants SET stock_reserved = stock_reserved - ${o.quantity}, updated_at = now()
    WHERE id = ${o.variantId} AND stock_reserved >= ${o.quantity} RETURNING stock_on_hand AS "onHand", stock_reserved AS reserved`);
  const after = rows[0] as { onHand: number; reserved: number } | undefined;
  if (after) {
    await tx.execute(sql`INSERT INTO store_stock_movements (variant_id, kind, quantity, on_hand_after, reserved_after, reason, order_id, actor_id)
      VALUES (${o.variantId}, 'release', ${o.quantity}, ${after.onHand}, ${after.reserved}, ${`Commande ${o.number} annulée`}, ${o.id}, ${actorId})`);
  }
  if (o.serialIds.length) {
    await tx.execute(sql`UPDATE store_serials SET status = 'available', order_id = NULL WHERE order_id = ${o.id} AND status = 'reserved'`);
  }
}

/* ------------------------------------------------------------------ */
/* Client                                                              */
/* ------------------------------------------------------------------ */

const orderInput = z.object({
  variantId: z.string().uuid(),
  quantity: z.number().int().min(1).max(10),
  deliveryName: z.string().trim().min(2).max(160),
  deliveryPhone: z.string().trim().min(6).max(30),
  deliveryCountry: z.string().length(2),
  deliveryCity: z.string().trim().min(2).max(120),
  deliveryAddress: z.string().trim().min(4).max(255),
  deliveryNote: z.string().trim().max(500).optional().transform((v) => v || null),
  deliveryLat: z.number().min(-90).max(90).nullable().optional(),
  deliveryLng: z.number().min(-180).max(180).nullable().optional(),
  /** The zone the client chose in the Boutique: only the suppliers there are called. */
  zone: z.object({
    country: z.string().length(2).toUpperCase().nullable().optional(),
    km: z.number().int().refine((v) => [10, 25, 50].includes(v)).nullable().optional(),
    lat: z.number().min(-90).max(90).nullable().optional(),
    lng: z.number().min(-180).max(180).nullable().optional(),
  }).nullable().optional(),
});

interface VariantForSale {
  variantId: string; productId: string; shopId: string; ownerId: string; productName: string; productModel: string; brand: string;
  color: string | null; storage: string | null; ram: string | null; size: string | null; config: string | null; priceMinor: number; available: number;
  currency: string; commissionBp: number; warrantyMonths: number; returnDays: number; shopCountry: string | null; isHouse: boolean;
}

async function variantForSale(db: Executor, variantId: string) {
  const rows = await db.execute(sql`SELECT v.id AS "variantId", p.id AS "productId", s.id AS "shopId", s.owner_id AS "ownerId", p.name AS "productName",
      p.model AS "productModel", b.name AS brand, v.color, v.storage, v.ram, v.size, v.config, store_promo_price(v.price_minor, store_promo_bp(p.id))::float8 AS "priceMinor",
      (v.stock_on_hand - v.stock_reserved) AS available, p.currency_code AS currency, s.commission_bp AS "commissionBp",
      p.warranty_months AS "warrantyMonths", p.return_days AS "returnDays", s.country_code AS "shopCountry", s.is_house AS "isHouse"
    FROM store_product_variants v JOIN store_products p ON p.id = v.product_id JOIN store_shops s ON s.id = p.shop_id JOIN store_brands b ON b.code = p.brand_code
    WHERE v.id = ${variantId} AND v.active AND p.status = 'approved' AND s.status = 'active'`);
  return (rows[0] as unknown as VariantForSale | undefined) ?? null;
}

/**
 * NOHIVO LINGERIE orders: the client is told « NOHIVO : ta commande … » with the order number only, never the article
 * (lock screen, e-mail subject and text), as the plan said: « Ta commande est en route », sans nom d'article.
 */
const DISCREET_TEXT: Partial<Record<OrderStatus, { fr: string; en: string }>> = {
  paid: { fr: "Ta commande est enregistrée", en: "Your order is registered" },
  confirmed: { fr: "Ta commande est en préparation", en: "Your order is being prepared" },
  shipping: { fr: "Ta commande est en route", en: "Your order is on its way" },
  delivered: { fr: "Ta commande est livrée", en: "Your order is delivered" },
  cancelled: { fr: "Ta commande est annulée et remboursée", en: "Your order is cancelled and refunded" },
  returned: { fr: "Ton retour est remboursé", en: "Your return is refunded" },
};

async function tellDiscreet(env: Env, db: Database, o: OrderCore, to: OrderStatus, opts: { client?: boolean; note?: string | null; ctx?: { waitUntil(p: Promise<unknown>): void } }) {
  const t = DISCREET_TEXT[to];
  if (!t || opts.client === false) return;
  await notify(db, o.clientId, `store.order.${to}`, { fr: `NOHIVO : ${t.fr}`, en: `NOHIVO: ${t.en}` }, { fr: o.number, en: o.number }, `/boutique/commandes/${o.id}`);
  const [u] = (await db.execute(sql`SELECT email, language, first_name AS "firstName" FROM users WHERE id = ${o.clientId}`)) as unknown as { email: string | null; language: string; firstName: string }[];
  if (u?.email) {
    const en = u.language === "en";
    const text = [en ? `Hello ${u.firstName},` : `Bonjour ${u.firstName},`, "", `${en ? t.en : t.fr} (${o.number}).`, "",
      `https://nohivo.space/boutique/commandes/${o.id}`, "", "NOHIVO"].join("\n");
    const p = sendMail(env, { to: u.email, subject: `NOHIVO · ${o.number}`, text }).catch(() => false);
    if (opts.ctx) opts.ctx.waitUntil(p); else await p;
  }
}

const variantText = (v: { storage: string | null; ram: string | null; color: string | null; size: string | null; config: string | null }) =>
  [v.storage?.replace("GB", " Go").replace("TB", " To"), v.ram && `${v.ram.replace("GB", " Go")} RAM`, v.color, v.size, v.config].filter(Boolean).join(" · ") || "Standard";

/** Amounts before ordering: price, delivery fee of the city, total and the client's wallet balance. */
storeOrderRoutes.get("/quote", async (c) => {
  const user = requireUser(c);
  const q = parseQuery(c, z.object({ variantId: z.string().uuid(), quantity: z.coerce.number().int().min(1).max(10), country: z.string().length(2), city: z.string().trim().min(1).max(120) }));
  const db = c.var.db;
  const v = await variantForSale(db, q.variantId);
  if (!v) throw new ApiError(404, "product_not_found");
  const blocked = await lingerieBlock(db, v.productId, user.id, q.country.toUpperCase());
  if (blocked) throw new ApiError(403, blocked);
  const fee = 0;
  const [w] = (await db.execute(sql`SELECT (balance_minor + bonus_minor + commission_minor + place_minor)::float8 AS balance FROM wallets WHERE user_id = ${user.id} AND currency_code = ${v.currency}`)) as unknown as { balance: number }[];
  const items = v.priceMinor * q.quantity;
  // Free delivery when the product leaves from the delivery country (Romaric, 2026-12-20). From another country NOHIVO
  // still pays it for now (no fee chosen for that case yet); `sameCountry` tells the client which one applies.
  const [same] = (await db.execute(sql`SELECT ${fromCountrySql(q.country.toUpperCase())} AS ok FROM store_product_variants v
    JOIN store_products p ON p.id = v.product_id JOIN store_shops s ON s.id = p.shop_id WHERE v.id = ${q.variantId}`)) as unknown as { ok: boolean }[];
  return c.json({
    currency: v.currency, unitPriceMinor: v.priceMinor, itemsMinor: items, deliveryMinor: fee, totalMinor: items + fee, deliveryFree: true,
    sameCountry: !!same?.ok,
    // NOHIVO's catalogue leaving from another country: the administration sets the delivery price first (Romaric, 2026-12-20).
    needsDeliveryQuote: v.isHouse && !same?.ok,
    available: v.available, walletMinor: Number(w?.balance ?? 0), variantLabel: variantText(v), productName: v.productName,
  });
});

export type StoreOrderInput = z.infer<typeof orderInput>;
export const storeOrderInput = orderInput;

/**
 * Creates a paid order inside the caller's transaction: reserves the variant, debits the client's wallet and records it.
 * A NOHIVO paiement échelonné passes `installment`: the price frozen when the plan was approved, and only the first
 * instalment is debited now (the order still records the full price; later instalments are recorded as they are paid).
 */
export async function createStoreOrderTx(tx: Executor, userId: string, input: StoreOrderInput,
  installment?: { planId: string; unitPriceMinor: number; firstMinor: number; label: string }, deliveryFeeMinor = 0) {
    const v = await variantForSale(tx, input.variantId);
    if (!v) throw new ApiError(404, "product_not_found");
    if (v.ownerId === userId) throw new ApiError(422, "store_own_product");
    // NOHIVO LINGERIE: adult articles only for a client confirmed 18+, delivered in a country where they are open.
    const blocked = await lingerieBlock(tx, v.productId, userId, input.deliveryCountry.toUpperCase());
    if (blocked) throw new ApiError(403, blocked);
    if (installment) v.priceMinor = installment.unitPriceMinor;
    // Free delivery for the client: NOHIVO pays it. Its cost, when NOHIVO set one for this city, is recorded below.
    // From another country, the price the administration set after looking at the order (store_delivery_quotes).
    const fee = deliveryFeeMinor;
    const cost = await deliveryCost(tx, input.deliveryCountry, input.deliveryCity);
    // Reservation: in the same statement as the availability check, so the last unit can only be sold once.
    const reserved = await tx.execute(sql`UPDATE store_product_variants SET stock_reserved = stock_reserved + ${input.quantity}, updated_at = now()
      WHERE id = ${v.variantId} AND stock_on_hand - stock_reserved >= ${input.quantity} RETURNING stock_on_hand AS "onHand", stock_reserved AS reserved`);
    const after = reserved[0] as { onHand: number; reserved: number } | undefined;
    if (!after) throw new ApiError(409, "store_out_of_stock");
    const items = v.priceMinor * input.quantity;
    const commission = Math.floor((items * v.commissionBp) / 10000);
    const seller = items - commission;
    const total = items + fee;
    const taxBp = Number((await getTaxRates(tx))[v.shopCountry ?? ""] ?? 0);
    const code = randomDigits(6);
    const [o] = (await tx.execute(sql`INSERT INTO store_orders (client_id, shop_id, product_id, variant_id, product_name, product_model, brand_name, variant_label,
        quantity, unit_price_minor, items_minor, delivery_minor, total_minor, currency_code, commission_bp, commission_minor, seller_minor, tax_bp,
        warranty_months, return_days, delivery_name, delivery_phone, delivery_country, delivery_city, delivery_address, delivery_lat, delivery_lng,
        delivery_note, handover_code)
      VALUES (${userId}, ${v.shopId}, ${v.productId}, ${v.variantId}, ${v.productName}, ${v.productModel}, ${v.brand}, ${variantText(v)},
        ${input.quantity}, ${v.priceMinor}, ${items}, ${fee}, ${total}, ${v.currency}, ${v.commissionBp}, ${commission}, ${seller}, ${taxBp},
        ${v.warrantyMonths}, ${v.returnDays}, ${input.deliveryName}, ${input.deliveryPhone}, ${input.deliveryCountry}, ${input.deliveryCity},
        ${input.deliveryAddress}, ${input.deliveryLat ?? null}, ${input.deliveryLng ?? null}, ${input.deliveryNote}, ${code})
      RETURNING id, number`)) as unknown as { id: string; number: string }[];
    // The client's wallet is debited now; a balance too low cancels the whole order (nothing reserved, nothing recorded).
    const charged = installment ? installment.firstMinor : total;
    const wallet = await walletId(tx, userId, v.currency);
    await move(tx, wallet, -charged, "store_payment", { actorId: userId, note: installment ? `NOHIVO STORE ${o.number} : ${installment.label}` : `NOHIVO STORE ${o.number}` });
    await tx.execute(sql`UPDATE store_orders SET payment_ref = ${installment ? `installment:${o.number}` : `wallet:${o.number}`},
      installment_plan_id = ${installment?.planId ?? null} WHERE id = ${o.id}`);
    // NOHIVO's catalogue: the suppliers who ticked the product have 2 hours to make it available.
    if (v.isHouse) {
      const z = input.zone ?? null;
      const near = z?.km && z.lat != null && z.lng != null;
      await tx.execute(sql`UPDATE store_orders SET supplier_deadline_at = now() + interval '2 hours',
        zone_country = ${z?.country ?? null}, zone_km = ${near ? z!.km! : null}, zone_lat = ${near ? z!.lat! : null}, zone_lng = ${near ? z!.lng! : null}
        WHERE id = ${o.id}`);
    }
    await tx.execute(sql`INSERT INTO store_stock_movements (variant_id, kind, quantity, on_hand_after, reserved_after, reason, order_id, actor_id)
      VALUES (${v.variantId}, 'reserve', ${input.quantity}, ${after.onHand}, ${after.reserved}, ${`Commande ${o.number}`}, ${o.id}, ${userId})`);
    await recordEvent(tx, o.id, null, "paid", userId, installment ? installment.label : null);
    const core = { id: o.id, shopId: v.shopId, currency: v.currency };
    await financeEntry(tx, core, "payment_received", charged, userId, installment ? installment.label : null);
    await financeEntry(tx, core, "commission", commission, null, `${v.commissionBp / 100} %`);
    await financeEntry(tx, core, "seller_due", seller, null);
    if (cost && cost > 0) await financeEntry(tx, core, "delivery_fee", -cost, null, "Livraison payée par NOHIVO");
    await tx.execute(sql`INSERT INTO user_roles (user_id, role) VALUES (${userId}, 'client') ON CONFLICT DO NOTHING`);
    return o;
}

/** After the order's transaction: tells the seller (and the suppliers of NOHIVO's catalogue). */
export async function afterStoreOrderCreated(env: Env, db: Database, orderId: string, ctx?: { waitUntil(p: Promise<unknown>): void }) {
  const core = await loadCore(db, orderId);
  await tell(env, db, core, "paid", { seller: true, ctx });
  if (core.isHouse) await askSuppliers(db, core, env);
}

/** True when the product of NOHIVO's catalogue has no supplier in the delivery country: its delivery price is set by the administration. */
async function needsDeliveryQuote(db: Executor, variantId: string, country: string) {
  const [r] = (await db.execute(sql`SELECT s.is_house AS house, ${fromCountrySql(country.toUpperCase())} AS same FROM store_product_variants v
    JOIN store_products p ON p.id = v.product_id JOIN store_shops s ON s.id = p.shop_id WHERE v.id = ${variantId}`)) as unknown as { house: boolean; same: boolean }[];
  return !!r?.house && !r.same;
}

storeOrderRoutes.post("/", async (c) => {
  const user = requireUser(c);
  const input = await parseBody(c, orderInput);
  const db = c.var.db;
  if (await needsDeliveryQuote(db, input.variantId, input.deliveryCountry)) throw new ApiError(409, "delivery_quote_required");
  const order = await db.transaction((tx) => createStoreOrderTx(tx, user.id, input));
  await afterStoreOrderCreated(c.env, db, order.id, c.executionCtx);
  return c.json({ id: order.id, number: order.number }, 201);
});

const clientOrderSelect = sql`o.id, o.number, o.status, o.product_id AS "productId", o.product_name AS "productName", o.brand_name AS brand,
  o.product_model AS model, o.variant_label AS "variantLabel", o.quantity, o.unit_price_minor::float8 AS "unitPriceMinor", o.items_minor::float8 AS "itemsMinor",
  o.delivery_minor::float8 AS "deliveryMinor", o.total_minor::float8 AS "totalMinor", o.currency_code AS currency, o.warranty_months AS "warrantyMonths",
  o.return_days AS "returnDays", o.delivery_name AS "deliveryName", o.delivery_phone AS "deliveryPhone", o.delivery_city AS "deliveryCity",
  o.delivery_address AS "deliveryAddress", o.carrier_kind AS "carrierKind", o.carrier_name AS "carrierName", o.carrier_phone AS "carrierPhone",
  o.tracking_ref AS "trackingRef", o.invoice_number AS "invoiceNumber", o.refusal_reason AS "refusalReason", o.cancel_reason AS "cancelReason",
  o.created_at AS "createdAt", o.shipped_at AS "shippedAt", o.received_at AS "receivedAt", o.payout_due_at AS "returnUntil",
  s.trade_name AS "shopName", s.slug AS "shopSlug", o.installment_plan_id AS "installmentPlanId",
  (SELECT ph.object_key FROM store_product_photos ph WHERE ph.product_id = o.product_id ORDER BY ph.sort_order, ph.created_at LIMIT 1) AS "photoKey"`;

/* ---------------- Delivery from another country: price set by the administration ---------------- */

const quoteSelect = sql`q.id, q.status, q.quantity, q.fee_minor::float8 AS "feeMinor", q.currency_code AS currency, q.admin_note AS "adminNote",
  q.expires_at AS "expiresAt", q.created_at AS "createdAt", q.order_id AS "orderId", q.delivery, p.name AS "productName", p.id AS "productId",
  store_promo_price(v.price_minor, store_promo_bp(p.id))::float8 AS "unitPriceMinor",
  (SELECT ph.object_key FROM store_product_photos ph WHERE ph.product_id = p.id ORDER BY ph.sort_order LIMIT 1) AS "photoKey",
  CASE WHEN q.status = 'quoted' AND q.expires_at < now() THEN 'expired' ELSE q.status END AS state`;

/** The client asks NOHIVO for the delivery price; nothing is paid or reserved yet. */
storeOrderRoutes.post("/delivery-quotes", async (c) => {
  const user = requireUser(c);
  const input = await parseBody(c, orderInput);
  const db = c.var.db;
  const v = await variantForSale(db, input.variantId);
  if (!v) throw new ApiError(404, "product_not_found");
  if (!(await needsDeliveryQuote(db, input.variantId, input.deliveryCountry))) throw new ApiError(409, "delivery_quote_not_needed");
  const [open] = await db.execute(sql`SELECT 1 FROM store_delivery_quotes WHERE client_id = ${user.id} AND status IN ('pending', 'quoted')
    AND (expires_at IS NULL OR expires_at > now()) HAVING count(*) >= 5`);
  if (open) throw new ApiError(429, "delivery_quote_too_many");
  const { variantId, quantity, ...delivery } = input;
  const [q] = (await db.execute(sql`INSERT INTO store_delivery_quotes (client_id, variant_id, quantity, delivery, currency_code)
    VALUES (${user.id}, ${variantId}, ${quantity}, ${JSON.stringify(delivery)}::jsonb, ${v.currency}) RETURNING id`)) as unknown as { id: string }[];
  const admins = (await db.execute(sql`SELECT DISTINCT u.id FROM users u JOIN admin_role_permissions p ON p.role_id = u.admin_role_id
    WHERE p.permission IN ('store.orders', 'rates.manage') AND u.status = 'active'
      AND (NOT EXISTS (SELECT 1 FROM admin_zones z WHERE z.user_id = u.id)
        OR EXISTS (SELECT 1 FROM admin_zones z WHERE z.user_id = u.id AND z.country_code = ${input.deliveryCountry.toUpperCase()}))`)) as unknown as { id: string }[];
  for (const a of admins) {
    await notify(db, a.id, "store.delivery_quote_asked", { fr: "Prix de livraison à fixer", en: "Delivery price to set" },
      { fr: `${v.productName} vers ${input.deliveryCity}, ${input.deliveryCountry}`, en: `${v.productName} to ${input.deliveryCity}, ${input.deliveryCountry}` },
      "/admin/store/livraisons");
  }
  return c.json({ id: q.id }, 201);
});

storeOrderRoutes.get("/delivery-quotes", async (c) => {
  const user = requireUser(c);
  const rows = await c.var.db.execute(sql`SELECT ${quoteSelect}
    FROM store_delivery_quotes q JOIN store_product_variants v ON v.id = q.variant_id JOIN store_products p ON p.id = v.product_id
    WHERE q.client_id = ${user.id} AND q.created_at > now() - interval '30 days' ORDER BY q.created_at DESC LIMIT 20`);
  return c.json({ quotes: rows });
});

/** The client accepts the price: the order is created and paid with the wallet, delivery included. */
storeOrderRoutes.post("/delivery-quotes/:id/accept", async (c) => {
  const user = requireUser(c);
  const id = c.req.param("id");
  if (!z.string().uuid().safeParse(id).success) throw new ApiError(404, "delivery_quote_not_found");
  const db = c.var.db;
  const order = await db.transaction(async (tx) => {
    const [q] = (await tx.execute(sql`SELECT variant_id AS "variantId", quantity, delivery, fee_minor::float8 AS fee, status, expires_at < now() AS expired
      FROM store_delivery_quotes WHERE id = ${id} AND client_id = ${user.id} FOR UPDATE`)) as unknown as
      { variantId: string; quantity: number; delivery: Omit<StoreOrderInput, "variantId" | "quantity">; fee: number; status: string; expired: boolean }[];
    if (!q) throw new ApiError(404, "delivery_quote_not_found");
    if (q.status !== "quoted") throw new ApiError(409, "delivery_quote_not_ready");
    if (q.expired) throw new ApiError(409, "delivery_quote_expired");
    const o = await createStoreOrderTx(tx, user.id, { ...q.delivery, variantId: q.variantId, quantity: q.quantity } as StoreOrderInput, undefined, Number(q.fee));
    await tx.execute(sql`UPDATE store_delivery_quotes SET status = 'ordered', order_id = ${o.id}, updated_at = now() WHERE id = ${id}`);
    return o;
  });
  await afterStoreOrderCreated(c.env, db, order.id, c.executionCtx);
  return c.json({ id: order.id, number: order.number }, 201);
});

storeOrderRoutes.post("/delivery-quotes/:id/cancel", async (c) => {
  const user = requireUser(c);
  const id = c.req.param("id");
  if (!z.string().uuid().safeParse(id).success) throw new ApiError(404, "delivery_quote_not_found");
  const done = await c.var.db.execute(sql`UPDATE store_delivery_quotes SET status = 'cancelled', updated_at = now()
    WHERE id = ${id} AND client_id = ${user.id} AND status IN ('pending', 'quoted') RETURNING id`);
  if (!done.length) throw new ApiError(409, "delivery_quote_not_ready");
  return c.json({ ok: true });
});

storeOrderRoutes.get("/", async (c) => {
  const user = requireUser(c);
  const rows = (await c.var.db.execute(sql`SELECT ${clientOrderSelect},
      coalesce((SELECT p.category_code = 'lingerie' FROM store_products p WHERE p.id = o.product_id), false) AS "lingerie",
      (SELECT intimate_hide_names FROM users WHERE id = ${user.id}) AS "hideNames"
    FROM store_orders o JOIN store_shops s ON s.id = o.shop_id
    WHERE o.client_id = ${user.id} ORDER BY o.created_at DESC LIMIT 200`)) as unknown as Record<string, unknown>[];
  // NOHIVO LINGERIE: in lists (Activité, Mes commandes), the article's name and photo stay hidden when the client asked so.
  const orders = rows.map(({ lingerie, hideNames, ...o }) => (lingerie && hideNames !== false
    ? { ...o, productName: user.language === "en" ? "NOHIVO order" : "Commande NOHIVO", brand: "", model: "", variantLabel: "", photoKey: null }
    : o));
  return c.json({ orders });
});

storeOrderRoutes.get("/warranties", async (c) => {
  const user = requireUser(c);
  const rows = await c.var.db.execute(sql`SELECT w.id, w.starts_on AS "startsOn", w.ends_on AS "endsOn", o.id AS "orderId", o.number, o.product_name AS "productName",
      o.variant_label AS "variantLabel", s.trade_name AS "shopName", se.kind AS "serialKind", se.value AS "serialValue"
    FROM store_warranties w JOIN store_orders o ON o.id = w.order_id JOIN store_shops s ON s.id = o.shop_id LEFT JOIN store_serials se ON se.id = w.serial_id
    WHERE w.client_id = ${user.id} ORDER BY w.ends_on DESC`);
  return c.json({ warranties: rows });
});

storeOrderRoutes.get("/:id", async (c) => {
  const user = requireUser(c);
  const id = c.req.param("id");
  if (!z.string().uuid().safeParse(id).success) throw new ApiError(404, "order_not_found");
  const db = c.var.db;
  const rows = await db.execute(sql`SELECT ${clientOrderSelect}, o.handover_code AS "handoverCode" FROM store_orders o JOIN store_shops s ON s.id = o.shop_id
    WHERE o.id = ${id} AND o.client_id = ${user.id}`);
  const order = rows[0] as Record<string, unknown> | undefined;
  if (!order) throw new ApiError(404, "order_not_found");
  // The handover code is useful only while the device is on its way.
  if (!["invoiced", "shipping"].includes(String(order.status))) order.handoverCode = null;
  const [events, serials] = await Promise.all([
    db.execute(sql`SELECT to_status AS status, note, created_at AS "createdAt" FROM store_order_events WHERE order_id = ${id} ORDER BY created_at`),
    db.execute(sql`SELECT kind, value FROM store_serials WHERE order_id = ${id} AND status = 'sold'`),
  ]);
  return c.json({ order, events, serials });
});

storeOrderRoutes.post("/:id/cancel", async (c) => {
  const user = requireUser(c);
  const { reason } = await parseBody(c, z.object({ reason: z.string().trim().max(500).optional() }));
  const db = c.var.db;
  const o = await db.transaction(async (tx) => {
    const o = await loadCore(tx, c.req.param("id"), true);
    if (o.clientId !== user.id) throw new ApiError(404, "order_not_found");
    const note = reason || "Annulée par le client";
    if (!(await setStatus(tx, o, ["paid", "confirmed"], "cancelled", user.id, note, sql`, cancelled_at = now(), cancelled_by = ${user.id}, cancel_reason = ${note}`))) {
      throw new ApiError(409, "store_order_cannot_cancel");
    }
    await refundAndRelease(tx, o, user.id, note);
    return o;
  });
  await tell(c.env, db, o, "cancelled", { seller: true, ctx: c.executionCtx });
  return c.json({ ok: true });
});

/** The client confirms they received the device (also possible while the delivery is under way). */
storeOrderRoutes.post("/:id/received", async (c) => {
  const user = requireUser(c);
  const db = c.var.db;
  const o = await db.transaction(async (tx) => {
    const o = await loadCore(tx, c.req.param("id"), true);
    if (o.clientId !== user.id) throw new ApiError(404, "order_not_found");
    if (!(await markReceived(tx, o, user.id, "Réception confirmée par le client"))) throw new ApiError(409, "store_status_conflict");
    return o;
  });
  await tell(c.env, db, o, "received", { seller: true, client: false });
  await paySupplierAtReception(db, o);
  return c.json({ ok: true });
});

/** Reception: warranty starts, the return period runs until payout_due_at. */
async function markReceived(tx: Executor, o: OrderCore, actorId: string | null, note: string) {
  const ok = await setStatus(tx, o, ["shipping", "delivered"], "received", actorId, note,
    sql`, received_at = now(), delivered_at = coalesce(delivered_at, now()),
      payout_due_at = ${o.isHouse ? sql`now()` : sql`now() + make_interval(days => ${o.returnDays})`}`);
  if (!ok) return false;
  const serials = (await tx.execute(sql`SELECT id FROM store_serials WHERE order_id = ${o.id} AND status = 'sold'`)) as unknown as { id: string }[];
  const ends = sql`(current_date + make_interval(months => ${o.warrantyMonths}))::date`;
  if (serials.length) {
    for (const s of serials) await tx.execute(sql`INSERT INTO store_warranties (order_id, client_id, serial_id, starts_on, ends_on) VALUES (${o.id}, ${o.clientId}, ${s.id}, current_date, ${ends})`);
  } else {
    for (let i = 0; i < o.quantity; i++) await tx.execute(sql`INSERT INTO store_warranties (order_id, client_id, starts_on, ends_on) VALUES (${o.id}, ${o.clientId}, current_date, ${ends})`);
  }
  return true;
}

/* ------------------------------------------------------------------ */
/* Invoice (HTML, printable as PDF)                                    */
/* ------------------------------------------------------------------ */

const esc = (s: unknown) => String(s ?? "").replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch]!);

function money(minor: number, currency: string) {
  const zero = ["XAF", "XOF", "GNF", "RWF"].includes(currency);
  const v = minor / (zero ? 1 : 100);
  const n = new Intl.NumberFormat("fr-FR", { minimumFractionDigits: zero ? 0 : 2, maximumFractionDigits: zero ? 0 : 2 }).format(v);
  return currency === "XAF" || currency === "XOF" ? `${n} FCFA` : `${n} ${currency}`;
}

async function invoiceHtml(db: Database, orderId: string) {
  const rows = await db.execute(sql`SELECT o.*, o.total_minor::float8 AS total, o.items_minor::float8 AS items, o.delivery_minor::float8 AS delivery,
      o.unit_price_minor::float8 AS unit, s.company_name AS "sellerCompany", s.trade_name AS "sellerTrade", s.rccm AS "sellerRccm", s.tax_id AS "sellerTax",
      s.shop_address AS "sellerAddress", s.city AS "sellerCity", co.name_fr AS "sellerCountry", dc.name_fr AS "deliveryCountryName",
      u.email AS "clientEmail", u.member_id AS "clientMemberId"
    FROM store_orders o JOIN store_shops s ON s.id = o.shop_id LEFT JOIN countries co ON co.code = s.country_code
    LEFT JOIN countries dc ON dc.code = o.delivery_country JOIN users u ON u.id = o.client_id WHERE o.id = ${orderId}`);
  const o = rows[0] as Record<string, string | number | null> | undefined;
  if (!o || !o.invoice_number) return null;
  const [mode, id, serials] = await Promise.all([
    getInvoiceMode(db), getIdentity(db),
    db.execute(sql`SELECT kind, value FROM store_serials WHERE order_id = ${orderId} AND status IN ('sold', 'reserved')`) as unknown as Promise<{ kind: string; value: string }[]>,
  ]);
  const cur = String(o.currency_code);
  const total = Number(o.total);
  const taxBp = Number(o.tax_bp);
  const tax = taxBp > 0 ? Math.round((total * taxBp) / (10000 + taxBp)) : 0;
  const seller = `${esc(o.sellerCompany || o.sellerTrade)}${o.sellerRccm ? `, RCCM ${esc(o.sellerRccm)}` : ""}${o.sellerTax ? `, NIF ${esc(o.sellerTax)}` : ""}, ${esc([o.sellerAddress, o.sellerCity, o.sellerCountry].filter(Boolean).join(", "))}`;
  const issuer = mode === "agent"
    ? `<p>Facture émise par ${esc(id.name)} au nom et pour le compte du vendeur : ${seller}.</p>`
    : `<p>Vendeur : ${esc(id.name)}. Produit fourni par ${seller}.</p>`;
  return `<!DOCTYPE html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Facture ${esc(o.invoice_number)} - NOHIVO STORE</title>
<style>body{font-family:system-ui,-apple-system,"Segoe UI",sans-serif;color:#0f1a15;max-width:800px;margin:0 auto;padding:32px;font-size:14px}
h1{font-size:22px;margin:0}.brand{font-weight:800;letter-spacing:.2em;color:#9c7534}.row{display:flex;justify-content:space-between;gap:24px;flex-wrap:wrap}
table{width:100%;border-collapse:collapse;margin:24px 0}th,td{padding:8px;border-bottom:1px solid #e2e8f0;text-align:left}th{font-size:12px;text-transform:uppercase;color:#64748b}
td.n{text-align:right}.total td{font-weight:700;font-size:16px}.muted{color:#64748b;font-size:12px}.box{border:1px solid #e2e8f0;border-radius:12px;padding:12px;margin-top:16px}
@media print{button{display:none}body{padding:0}}</style></head><body>
<button onclick="window.print()" style="float:right;padding:8px 14px;border-radius:999px;border:1px solid #0f1a15;background:#0f1a15;color:#fff;cursor:pointer">Télécharger en PDF</button>
<p class="brand">NOHIVO STORE</p><h1>Facture ${esc(o.invoice_number)}</h1>
<div class="row" style="margin-top:16px"><div><strong>${esc(id.name)}</strong><br>${esc(id.address)}${id.taxId ? `<br>Identifiant fiscal : ${esc(id.taxId)}` : ""}<br>${esc(id.email)}</div>
<div><strong>Client</strong><br>${esc(o.delivery_name)} (${esc(o.clientMemberId)})<br>${esc(o.delivery_address)}<br>${esc(o.delivery_city)}, ${esc(o.deliveryCountryName)}<br>${esc(o.delivery_phone)}${o.clientEmail ? `<br>${esc(o.clientEmail)}` : ""}</div></div>
<p class="muted">Date de facture : ${new Date(String(o.invoiced_at)).toLocaleDateString("fr-FR")} · Commande ${esc(o.number)} du ${new Date(String(o.created_at)).toLocaleDateString("fr-FR")} · Référence de paiement : ${esc(o.payment_ref)}</p>
<table><thead><tr><th>Désignation</th><th>Qté</th><th class="n">Prix unitaire</th><th class="n">Montant</th></tr></thead><tbody>
<tr><td><strong>${esc(o.product_name)}</strong><br><span class="muted">Marque ${esc(o.brand_name)} · Modèle ${esc(o.product_model)} · ${esc(o.variant_label)}</span></td><td>${esc(o.quantity)}</td><td class="n">${money(Number(o.unit), cur)}</td><td class="n">${money(Number(o.items), cur)}</td></tr>
<tr><td>Livraison${Number(o.delivery) === 0 ? " offerte par NOHIVO" : ""}</td><td>1</td><td class="n">${money(Number(o.delivery), cur)}</td><td class="n">${money(Number(o.delivery), cur)}</td></tr>
${taxBp > 0 ? `<tr><td colspan="3">Dont taxes (${(taxBp / 100).toString().replace(".", ",")} %)</td><td class="n">${money(tax, cur)}</td></tr>` : ""}
<tr class="total"><td colspan="3">Total payé</td><td class="n">${money(total, cur)}</td></tr></tbody></table>
<div class="box"><strong>Garantie</strong><br>${esc(o.warranty_months)} mois à compter de la réception.${serials.length ? `<br>${serials.map((s) => `${s.kind === "imei" ? "IMEI" : "N° de série"} ${esc(s.value)}`).join("<br>")}` : ""}</div>
<div class="box">${issuer}<p class="muted">Paiement reçu par le portefeuille NOHIVO. Produit neuf, garanti au moins 12 mois.</p></div>
</body></html>`;
}

storeOrderRoutes.get("/:id/invoice", async (c) => {
  const user = requireUser(c);
  const id = c.req.param("id");
  if (!z.string().uuid().safeParse(id).success) throw new ApiError(404, "order_not_found");
  const own = await c.var.db.execute(sql`SELECT 1 FROM store_orders WHERE id = ${id} AND client_id = ${user.id}`);
  const admin = user.permissions.includes("store.orders") || user.permissions.includes("store.finance");
  if (!own.length && !admin) throw new ApiError(404, "order_not_found");
  const html = await invoiceHtml(c.var.db, id);
  if (!html) throw new ApiError(404, "store_invoice_not_ready");
  return c.html(html, 200, { "Cache-Control": "private, no-store" });
});

/* ------------------------------------------------------------------ */
/* Seller                                                              */
/* ------------------------------------------------------------------ */

async function sellerShopId(c: Ctx) {
  const user = requireUser(c);
  const rows = await c.var.db.execute(sql`SELECT id FROM store_shops WHERE owner_id = ${user.id} ORDER BY created_at LIMIT 1`);
  const shop = rows[0] as { id: string } | undefined;
  if (!shop) throw new ApiError(404, "store_shop_not_found");
  return { user, shopId: shop.id };
}

/** Seller side: no client contact details, only what preparing the order needs. */
const sellerOrderSelect = sql`o.id, o.number, o.status, o.product_id AS "productId", o.product_name AS "productName", o.variant_label AS "variantLabel",
  o.variant_id AS "variantId", o.quantity, o.items_minor::float8 AS "itemsMinor", o.commission_bp AS "commissionBp", o.commission_minor::float8 AS "commissionMinor",
  o.seller_minor::float8 AS "sellerMinor", o.currency_code AS currency, o.delivery_city AS "deliveryCity", o.carrier_kind AS "carrierKind",
  o.carrier_name AS "carrierName", o.tracking_ref AS "trackingRef", o.seller_invoice_number AS "sellerInvoiceNumber", o.refusal_reason AS "refusalReason",
  o.cancel_reason AS "cancelReason", o.created_at AS "createdAt", o.received_at AS "receivedAt", o.payout_due_at AS "payoutDueAt", o.closed_at AS "closedAt"`;

myStoreOrderRoutes.get("/", async (c) => {
  const { shopId } = await sellerShopId(c);
  const rows = await c.var.db.execute(sql`SELECT ${sellerOrderSelect} FROM store_orders o WHERE o.shop_id = ${shopId} ORDER BY o.created_at DESC LIMIT 300`);
  return c.json({ orders: rows });
});

/** Seller dashboard: sales, orders by status, commission, net revenue, payouts, stock. */
myStoreOrderRoutes.get("/dashboard", async (c) => {
  const { shopId } = await sellerShopId(c);
  const db = c.var.db;
  const [byStatus, money, stock] = await Promise.all([
    db.execute(sql`SELECT status, count(*)::int AS n FROM store_orders WHERE shop_id = ${shopId} GROUP BY status`),
    db.execute(sql`SELECT currency_code AS currency,
        coalesce(sum(items_minor) FILTER (WHERE status NOT IN ('cancelled', 'returned')), 0)::float8 AS "revenueMinor",
        count(*) FILTER (WHERE status NOT IN ('cancelled', 'returned'))::int AS sales,
        coalesce(sum(commission_minor) FILTER (WHERE status NOT IN ('cancelled', 'returned')), 0)::float8 AS "commissionMinor",
        coalesce(sum(seller_minor) FILTER (WHERE status NOT IN ('cancelled', 'returned')), 0)::float8 AS "netMinor",
        coalesce(sum(seller_minor) FILTER (WHERE status NOT IN ('cancelled', 'returned', 'closed')), 0)::float8 AS "pendingMinor",
        coalesce(sum(seller_minor) FILTER (WHERE status = 'closed'), 0)::float8 AS "paidMinor"
      FROM store_orders WHERE shop_id = ${shopId} GROUP BY currency_code`),
    db.execute(sql`SELECT count(*) FILTER (WHERE v.stock_on_hand - v.stock_reserved > 0)::int AS "inStock",
        count(*) FILTER (WHERE v.stock_on_hand - v.stock_reserved <= 0)::int AS "outOfStock",
        count(*) FILTER (WHERE v.stock_on_hand - v.stock_reserved > 0 AND v.stock_on_hand - v.stock_reserved <= v.low_stock_threshold)::int AS low
      FROM store_product_variants v JOIN store_products p ON p.id = v.product_id
      WHERE p.shop_id = ${shopId} AND v.active AND p.status IN ('approved', 'pending', 'draft')`),
  ]);
  return c.json({ byStatus, money, stock: stock[0] });
});

myStoreOrderRoutes.get("/:id", async (c) => {
  const { shopId } = await sellerShopId(c);
  const id = c.req.param("id");
  if (!z.string().uuid().safeParse(id).success) throw new ApiError(404, "order_not_found");
  const db = c.var.db;
  const rows = await db.execute(sql`SELECT ${sellerOrderSelect} FROM store_orders o WHERE o.id = ${id} AND o.shop_id = ${shopId}`);
  const order = rows[0] as { variantId: string } | undefined;
  if (!order) throw new ApiError(404, "order_not_found");
  const [events, serials, available] = await Promise.all([
    db.execute(sql`SELECT to_status AS status, note, created_at AS "createdAt" FROM store_order_events WHERE order_id = ${id} ORDER BY created_at`),
    db.execute(sql`SELECT id, kind, value, status FROM store_serials WHERE order_id = ${id}`),
    db.execute(sql`SELECT id, kind, value FROM store_serials WHERE variant_id = ${order.variantId} AND status = 'available' ORDER BY created_at LIMIT 200`),
  ]);
  return c.json({ order, events, serials, availableSerials: available });
});

myStoreOrderRoutes.post("/:id/confirm", async (c) => {
  const { user, shopId } = await sellerShopId(c);
  const db = c.var.db;
  const o = await loadCore(db, c.req.param("id"));
  if (o.shopId !== shopId) throw new ApiError(404, "order_not_found");
  if (!(await setStatus(db, o, ["paid"], "confirmed", user.id, null, sql`, confirmed_at = now()`))) throw new ApiError(409, "store_status_conflict");
  await tell(c.env, db, o, "confirmed", { ctx: c.executionCtx });
  return c.json({ ok: true });
});

myStoreOrderRoutes.post("/:id/refuse", async (c) => {
  const { user, shopId } = await sellerShopId(c);
  const { reason } = await parseBody(c, z.object({ reason: z.string().trim().min(3).max(500) }));
  const db = c.var.db;
  const o = await db.transaction(async (tx) => {
    const o = await loadCore(tx, c.req.param("id"), true);
    if (o.shopId !== shopId) throw new ApiError(404, "order_not_found");
    if (!(await setStatus(tx, o, ["paid", "confirmed"], "cancelled", user.id, reason,
      sql`, cancelled_at = now(), cancelled_by = ${user.id}, refusal_reason = ${reason}, cancel_reason = ${"Refusée par la boutique"}`))) {
      throw new ApiError(409, "store_status_conflict");
    }
    await refundAndRelease(tx, o, user.id, `Refusée par la boutique : ${reason}`);
    return o;
  });
  await tell(c.env, db, o, "cancelled", { note: reason, ctx: c.executionCtx });
  return c.json({ ok: true });
});

const INVOICE_TYPES: Record<string, string> = { "application/pdf": "pdf", "image/jpeg": "jpg", "image/png": "png" };

/** The device is ready: the seller sends their invoice to NOHIVO and, when the variant has numbers, picks the device's IMEI or serial. */
myStoreOrderRoutes.post("/:id/prepare", async (c) => {
  const { user, shopId } = await sellerShopId(c);
  const form = await c.req.formData().catch(() => null);
  const file = form?.get("file");
  if (!file || typeof file === "string") throw new ApiError(422, "store_seller_invoice_required");
  const ext = INVOICE_TYPES[file.type];
  if (!ext) throw new ApiError(422, "file_type_not_allowed");
  if (file.size > 10 * 1024 * 1024) throw new ApiError(422, "file_too_large");
  const fields = z.object({
    number: z.string().trim().min(1).max(60),
    date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    amountMinor: z.coerce.number().int().min(0).max(1e13),
    serialIds: z.string().optional(),
  }).safeParse({ number: form!.get("number"), date: form!.get("date"), amountMinor: form!.get("amountMinor"), serialIds: form!.get("serialIds") ?? undefined });
  if (!fields.success) throw new ApiError(422, "validation_failed");
  const serialIds = (fields.data.serialIds ?? "").split(",").filter((s) => z.string().uuid().safeParse(s).success);
  const db = c.var.db;
  const key = `private/store-invoices/${shopId}/${randomToken(16)}.${ext}`;
  const o = await db.transaction(async (tx) => {
    const o = await loadCore(tx, c.req.param("id"), true);
    if (o.shopId !== shopId) throw new ApiError(404, "order_not_found");
    if (o.status !== "confirmed") throw new ApiError(409, "store_status_conflict");
    const withNumbers = await tx.execute(sql`SELECT 1 FROM store_serials WHERE variant_id = ${o.variantId} LIMIT 1`);
    if (withNumbers.length) {
      if (serialIds.length !== o.quantity) throw new ApiError(422, "store_serials_required");
      const taken = await tx.execute(sql`UPDATE store_serials SET status = 'reserved', order_id = ${o.id}
        WHERE variant_id = ${o.variantId} AND status = 'available' AND id IN (${sql.join(serialIds.map((s) => sql`${s}`), sql`, `)}) RETURNING id`);
      if (taken.length !== o.quantity) throw new ApiError(409, "store_serials_unavailable");
    }
    await putObject(c.env, db, key, file);
    await setStatus(tx, o, ["confirmed"], "prepared", user.id, null, sql`, prepared_at = now(), seller_invoice_key = ${key},
      seller_invoice_number = ${fields.data.number}, seller_invoice_date = ${fields.data.date}::date, seller_invoice_amount_minor = ${fields.data.amountMinor},
      serial_ids = ${JSON.stringify(serialIds)}::jsonb`);
    return o;
  });
  const admins = await db.execute<{ id: string }>(sql`SELECT DISTINCT u.id FROM users u JOIN admin_role_permissions p ON p.role_id = u.admin_role_id
    WHERE p.permission = 'store.orders' AND u.status = 'active'`);
  for (const a of admins) {
    await notify(db, a.id, "store.admin.order_prepared", { fr: "NOHIVO STORE : facture vendeur à contrôler", en: "NOHIVO STORE: seller invoice to check" },
      { fr: o.number, en: o.number }, `/admin/store/commandes/${o.id}`);
  }
  await tell(c.env, db, o, "prepared", { ctx: c.executionCtx });
  return c.json({ ok: true });
});

myStoreOrderRoutes.get("/:id/seller-invoice", async (c) => {
  const { shopId } = await sellerShopId(c);
  const rows = await c.var.db.execute<{ key: string | null }>(sql`SELECT seller_invoice_key AS key FROM store_orders WHERE id = ${c.req.param("id")} AND shop_id = ${shopId}`);
  return streamPrivate(c, rows[0]?.key ?? null);
});

async function streamPrivate(c: Ctx, key: string | null) {
  if (!key) throw new ApiError(404, "file_missing");
  const object = await getObject(c.env, c.var.db, key);
  if (!object) throw new ApiError(404, "file_missing");
  return new Response(object.body, { headers: { "Content-Type": object.contentType, "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" } });
}

/* ------------------------------------------------------------------ */
/* Administration: orders, delivery, payouts, finance, settings        */
/* ------------------------------------------------------------------ */

adminStoreOrderRoutes.use(async (c, next) => {
  requirePermission(c, "store.read");
  await next();
});

adminStoreOrderRoutes.get("/orders", async (c) => {
  const { status, q } = parseQuery(c, z.object({ status: z.string().max(20).optional(), q: z.string().trim().max(80).optional() }));
  const like = q ? `%${q.toLowerCase()}%` : null;
  const db = c.var.db;
  const [rows, counts] = await Promise.all([
    db.execute(sql`SELECT o.id, o.number, o.status, o.product_name AS "productName", o.variant_label AS "variantLabel", o.quantity,
        o.total_minor::float8 AS "totalMinor", o.currency_code AS currency, o.delivery_city AS "deliveryCity", o.created_at AS "createdAt",
        o.payout_due_at AS "payoutDueAt", s.trade_name AS "shopName", s.code AS "shopCode"
      FROM store_orders o JOIN store_shops s ON s.id = o.shop_id
      WHERE (${status ?? null}::text IS NULL OR o.status = ${status ?? null})
        AND (${like}::text IS NULL OR lower(o.number || ' ' || o.product_name || ' ' || coalesce(s.trade_name, '') || ' ' || o.delivery_name) LIKE ${like})
      ORDER BY o.created_at DESC LIMIT 300`),
    db.execute(sql`SELECT status, count(*)::int AS n FROM store_orders GROUP BY status`),
  ]);
  return c.json({ orders: rows, counts });
});

adminStoreOrderRoutes.get("/orders/:id", async (c) => {
  const id = c.req.param("id");
  if (!z.string().uuid().safeParse(id).success) throw new ApiError(404, "order_not_found");
  const db = c.var.db;
  const rows = await db.execute(sql`SELECT o.id, o.number, o.status, o.product_id AS "productId", o.product_name AS "productName", o.brand_name AS brand,
      o.product_model AS model, o.variant_label AS "variantLabel", o.quantity, o.unit_price_minor::float8 AS "unitPriceMinor", o.items_minor::float8 AS "itemsMinor",
      o.delivery_minor::float8 AS "deliveryMinor", o.total_minor::float8 AS "totalMinor", o.currency_code AS currency, o.commission_bp AS "commissionBp",
      o.commission_minor::float8 AS "commissionMinor", o.seller_minor::float8 AS "sellerMinor", o.tax_bp AS "taxBp", o.payment_ref AS "paymentRef",
      o.delivery_name AS "deliveryName", o.delivery_phone AS "deliveryPhone", o.delivery_country AS "deliveryCountry", o.delivery_city AS "deliveryCity",
      o.delivery_address AS "deliveryAddress", o.delivery_note AS "deliveryNote", o.delivery_lat AS "deliveryLat", o.delivery_lng AS "deliveryLng",
      o.carrier_kind AS "carrierKind", o.carrier_name AS "carrierName", o.carrier_phone AS "carrierPhone", o.tracking_ref AS "trackingRef",
      o.delivery_proof AS "deliveryProof", o.seller_invoice_number AS "sellerInvoiceNumber", o.seller_invoice_date AS "sellerInvoiceDate",
      o.seller_invoice_amount_minor::float8 AS "sellerInvoiceAmountMinor", o.seller_invoice_key IS NOT NULL AS "hasSellerInvoice",
      o.invoice_number AS "invoiceNumber", o.refusal_reason AS "refusalReason", o.cancel_reason AS "cancelReason",
      o.created_at AS "createdAt", o.received_at AS "receivedAt", o.payout_due_at AS "payoutDueAt", o.closed_at AS "closedAt",
      s.id AS "shopId", s.code AS "shopCode", s.trade_name AS "shopName", s.phone AS "shopPhone", s.shop_address AS "shopAddress", s.city AS "shopCity",
      u.member_id AS "clientMemberId", s.is_house AS "isHouse", o.supplier_deadline_at AS "supplierDeadlineAt", o.supplier_accepted_at AS "supplierAcceptedAt",
      o.supplier_id AS "supplierId", sp.nif AS "supplierNif", su.member_id AS "supplierMemberId", su.phone AS "supplierPhone",
      trim(coalesce(su.first_name, '') || ' ' || coalesce(su.last_name, '')) AS "supplierName"
    FROM store_orders o JOIN store_shops s ON s.id = o.shop_id JOIN users u ON u.id = o.client_id
      LEFT JOIN users su ON su.id = o.supplier_id LEFT JOIN store_suppliers sp ON sp.user_id = o.supplier_id WHERE o.id = ${id}`);
  const order = rows[0];
  if (!order) throw new ApiError(404, "order_not_found");
  const [events, serials, finance, candidates] = await Promise.all([
    db.execute(sql`SELECT e.to_status AS status, e.note, e.created_at AS "createdAt", trim(coalesce(u.first_name, '') || ' ' || coalesce(u.last_name, '')) AS "actorName"
      FROM store_order_events e LEFT JOIN users u ON u.id = e.actor_id WHERE e.order_id = ${id} ORDER BY e.created_at`),
    db.execute(sql`SELECT kind, value, status FROM store_serials WHERE order_id = ${id}`),
    db.execute(sql`SELECT kind, amount_minor::float8 AS "amountMinor", currency_code AS currency, note, created_at AS "createdAt" FROM store_finance_entries
      WHERE order_id = ${id} ORDER BY created_at`),
    // NOHIVO's catalogue: the suppliers who ticked the product, to call or to choose.
    db.execute(sql`SELECT sp.user_id AS "userId", sp.nif, u.member_id AS "memberId", u.phone,
        trim(coalesce(u.first_name, '') || ' ' || coalesce(u.last_name, '')) AS name
      FROM store_orders o JOIN store_supplier_offers so ON so.product_id = o.product_id JOIN store_suppliers sp ON sp.user_id = so.supplier_id
      JOIN users u ON u.id = sp.user_id WHERE o.id = ${id} AND sp.status = 'active' ORDER BY u.first_name`),
  ]);
  return c.json({ order, events, serials, finance, candidates });
});

adminStoreOrderRoutes.get("/orders/:id/seller-invoice", async (c) => {
  requirePermission(c, "store.orders");
  const rows = await c.var.db.execute<{ key: string | null }>(sql`SELECT seller_invoice_key AS key FROM store_orders WHERE id = ${c.req.param("id")}`);
  await audit(c, "store_order.seller_invoice_viewed", "store_order", c.req.param("id"));
  return streamPrivate(c, rows[0]?.key ?? null);
});

/** NOHIVO checked the seller's invoice: the client's invoice gets its number and is sent. */
adminStoreOrderRoutes.post("/orders/:id/invoice", async (c) => {
  const actor = requirePermission(c, "store.orders");
  const db = c.var.db;
  const o = await loadCore(db, c.req.param("id"));
  const year = new Date().getUTCFullYear();
  const ok = await setStatus(db, o, ["prepared"], "invoiced", actor.id, null,
    sql`, invoiced_at = now(), invoice_number = ${`NS-${year}-`} || lpad(nextval('store_invoice_number_seq')::text, 6, '0')`);
  if (!ok) throw new ApiError(409, "store_status_conflict");
  await audit(c, "store_order.invoiced", "store_order", o.id);
  await tell(c.env, db, o, "invoiced", { seller: true, ctx: c.executionCtx });
  return c.json({ ok: true });
});

/** Delivery handed to NOHIVO's couriers, an approved carrier or the seller: the stock leaves the shop. */
adminStoreOrderRoutes.post("/orders/:id/ship", async (c) => {
  const actor = requirePermission(c, "store.logistics");
  const input = await parseBody(c, z.object({
    carrierKind: z.enum(["nohivo", "carrier", "seller"]), carrierName: z.string().trim().min(2).max(160),
    carrierPhone: z.string().trim().max(30).optional().transform((v) => v || null), trackingRef: z.string().trim().max(80).optional().transform((v) => v || null),
  }));
  const db = c.var.db;
  const o = await db.transaction(async (tx) => {
    const o = await loadCore(tx, c.req.param("id"), true);
    if (o.isHouse && !o.supplierId) throw new ApiError(409, "store_supplier_missing");
    // NOHIVO LINGERIE corbeille below the free delivery amount: nothing leaves before the fee agreed with the client is settled.
    const [pending] = (await tx.execute(sql`SELECT 1 FROM store_orders x JOIN store_baskets b ON b.id = x.basket_id
      WHERE x.id = ${o.id} AND b.delivery_state IN ('discuss', 'due')`)) as unknown[];
    if (pending) throw new ApiError(409, "basket_delivery_fee_pending");
    const ok = await setStatus(tx, o, o.isHouse ? ["confirmed", "prepared", "invoiced"] : ["invoiced"], "shipping", actor.id, input.carrierName, sql`, shipped_at = now(), carrier_kind = ${input.carrierKind},
      carrier_name = ${input.carrierName}, carrier_phone = ${input.carrierPhone}, tracking_ref = ${input.trackingRef}${o.isHouse
        ? sql`, invoiced_at = coalesce(invoiced_at, now()), invoice_number = coalesce(invoice_number, ${`NS-${new Date().getUTCFullYear()}-`} || lpad(nextval('store_invoice_number_seq')::text, 6, '0'))`
        : sql``}`);
    if (!ok) throw new ApiError(409, "store_status_conflict");
    const rows = await tx.execute(sql`UPDATE store_product_variants SET stock_on_hand = stock_on_hand - ${o.quantity}, stock_reserved = stock_reserved - ${o.quantity},
      updated_at = now() WHERE id = ${o.variantId} AND stock_reserved >= ${o.quantity} RETURNING stock_on_hand AS "onHand", stock_reserved AS reserved`);
    const after = rows[0] as { onHand: number; reserved: number } | undefined;
    if (!after) throw new ApiError(409, "store_stock_below_reserved");
    await tx.execute(sql`INSERT INTO store_stock_movements (variant_id, kind, quantity, on_hand_after, reserved_after, reason, order_id, actor_id)
      VALUES (${o.variantId}, 'sale', ${-o.quantity}, ${after.onHand}, ${after.reserved}, ${`Commande ${o.number}`}, ${o.id}, ${actor.id})`);
    await tx.execute(sql`UPDATE store_serials SET status = 'sold' WHERE order_id = ${o.id} AND status = 'reserved'`);
    return o;
  });
  await audit(c, "store_order.shipped", "store_order", o.id, input);
  await tell(c.env, db, o, "shipping", { seller: true, ctx: c.executionCtx });
  return c.json({ ok: true });
});

/** Handover: the delivery team enters the client's 6-digit code, which proves the reception. */
adminStoreOrderRoutes.post("/orders/:id/deliver", async (c) => {
  const actor = requirePermission(c, "store.logistics");
  const { code, proof } = await parseBody(c, z.object({ code: z.string().trim().regex(/^\d{6}$/), proof: z.string().trim().max(255).optional() }));
  const db = c.var.db;
  const o = await db.transaction(async (tx) => {
    const o = await loadCore(tx, c.req.param("id"), true);
    if (o.status !== "shipping") throw new ApiError(409, "store_status_conflict");
    if (o.handoverCode !== code) throw new ApiError(422, "store_handover_code_invalid");
    await tx.execute(sql`UPDATE store_orders SET delivered_at = now(), delivery_proof = ${proof ?? "Code de remise vérifié"} WHERE id = ${o.id}`);
    if (!(await markReceived(tx, o, actor.id, "Remis au client avec le code"))) throw new ApiError(409, "store_status_conflict");
    return o;
  });
  await audit(c, "store_order.delivered", "store_order", o.id, { proof });
  await tell(c.env, db, o, "received", { seller: true, ctx: c.executionCtx });
  await paySupplierAtReception(db, o);
  return c.json({ ok: true });
});

/** Cancellation by NOHIVO before the device leaves the shop: full refund to the client's wallet. */
adminStoreOrderRoutes.post("/orders/:id/cancel", async (c) => {
  const actor = requirePermission(c, "store.orders");
  const { reason } = await parseBody(c, z.object({ reason: z.string().trim().min(3).max(500) }));
  const db = c.var.db;
  const o = await db.transaction(async (tx) => {
    const o = await loadCore(tx, c.req.param("id"), true);
    if (!(await setStatus(tx, o, ["paid", "confirmed", "prepared", "invoiced"], "cancelled", actor.id, reason,
      sql`, cancelled_at = now(), cancelled_by = ${actor.id}, cancel_reason = ${reason}`))) throw new ApiError(409, "store_status_conflict");
    await refundAndRelease(tx, o, actor.id, reason);
    return o;
  });
  await audit(c, "store_order.cancelled", "store_order", o.id, { reason });
  await tell(c.env, db, o, "cancelled", { seller: true, note: reason, ctx: c.executionCtx });
  return c.json({ ok: true });
});

/** Share of an order of NOHIVO's catalogue for the supplier's intermediary, in basis points of the price (3 %). */
export const STORE_SPONSOR_BP_DEFAULT = 300;

async function payStoreSponsor(tx: Executor, o: OrderCore, actorId: string | null) {
  if (!o.supplierId) return 0;
  const sponsor = await sponsorOf(tx, o.supplierId);
  if (!sponsor || sponsor.referrerId === o.supplierId) return 0;
  const bp = await getSetting<number>(tx, "store_sponsor_bp", STORE_SPONSOR_BP_DEFAULT);
  const amount = Math.min(Math.floor((o.itemsMinor * bp) / 10000), o.commissionMinor);
  if (!(amount > 0)) return 0;
  const rows = await tx.execute(sql`INSERT INTO referral_rewards (kind, beneficiary_id, referral_id, source_type, source_id, source_user_id,
      base_minor, rate_bp, amount_minor, currency_code, status, available_at, credited_at)
    VALUES ('user_referral', ${sponsor.referrerId}, ${sponsor.id}, 'store_order', ${o.id}, ${o.supplierId}, ${o.itemsMinor}, ${bp},
      ${amount}, ${o.currency}, 'available', now(), now())
    ON CONFLICT (kind, source_type, source_id) DO NOTHING RETURNING id`);
  const rewardId = (rows[0] as { id: string } | undefined)?.id;
  if (!rewardId) return 0;
  await move(tx, await walletId(tx, sponsor.referrerId, o.currency), amount, "user_referral", {
    bucket: "commission", rewardId, counterpartyId: o.supplierId, actorId, note: `NOHIVO STORE ${o.number}`,
  });
  return amount;
}

/**
 * Closes a received order whose return period is over: the seller's share goes to the seller's wallet, the commission and
 * the delivery fee to the NOHIVO wallet. Returns false when the order is not due (nothing paid).
 */
export async function closeStoreOrder(db: Database, orderId: string, actorId: string | null) {
  return db.transaction(async (tx) => {
    const o = await loadCore(tx, orderId, true);
    // An open after-sales request freezes the payout until NOHIVO settles it.
    const open = await tx.execute(sql`SELECT 1 FROM store_claims WHERE order_id = ${o.id} AND status IN ('open', 'answered', 'escalated')`);
    if (open.length) throw new ApiError(409, "store_claim_open");
    const ok = await setStatus(tx, o, ["received"], "closed", actorId, null, sql`, closed_at = now()`);
    if (!ok) return null;
    const [due] = (await tx.execute(sql`SELECT payout_due_at <= now() AS due FROM store_orders WHERE id = ${o.id}`)) as unknown as { due: boolean }[];
    if (!due.due) throw new ApiError(409, "store_payout_not_due");
    if (o.sellerMinor > 0) {
      // NOHIVO's catalogue: the supplier who made the product available is paid; otherwise the shop's owner.
      const payee = o.isHouse && o.supplierId ? o.supplierId : o.ownerId;
      await move(tx, await walletId(tx, payee, o.currency), o.sellerMinor, "store_earning", { actorId, counterpartyId: o.clientId, note: `NOHIVO STORE ${o.number}` });
    }
    // NOHIVO's catalogue (Romaric, 2026-12-20): of the 10 % kept, 3 % go to the supplier's intermediary (whoever brought
    // them to NOHIVO, same sponsor rules as WORKERS) and 7 % stay with NOHIVO. Without an intermediary NOHIVO keeps the 10 %.
    const sponsorPaid = o.isHouse && o.supplierId ? await payStoreSponsor(tx, o, actorId) : 0;
    const platform = o.commissionMinor + o.deliveryMinor - sponsorPaid;
    if (platform > 0) {
      await move(tx, await platformWalletId(tx, o.currency), platform, "store_commission", { actorId, counterpartyId: o.clientId, note: `NOHIVO STORE ${o.number}` });
    }
    await financeEntry(tx, o, "seller_paid", o.sellerMinor, actorId);
    return o;
  });
}

adminStoreOrderRoutes.post("/orders/:id/close", async (c) => {
  const actor = requirePermission(c, "store.finance");
  const o = await closeStoreOrder(c.var.db, c.req.param("id"), actor.id);
  if (!o) throw new ApiError(409, "store_status_conflict");
  await audit(c, "store_order.closed", "store_order", o.id);
  await notify(c.var.db, o.ownerId, "store.seller.paid", { fr: "NOHIVO STORE : paiement reçu", en: "NOHIVO STORE: payment received" },
    { fr: o.number, en: o.number }, "/portefeuille");
  return c.json({ ok: true });
});

/** Every 10 minutes: received orders whose return period is over are closed and the sellers paid. */
export async function closeDueStoreOrders(db: Database) {
  const due = (await db.execute(sql`SELECT id FROM store_orders WHERE status = 'received' AND payout_due_at <= now()
    AND NOT EXISTS (SELECT 1 FROM store_claims cl WHERE cl.order_id = store_orders.id AND cl.status IN ('open', 'answered', 'escalated'))
    ORDER BY payout_due_at LIMIT 50`)) as unknown as { id: string }[];
  let n = 0;
  for (const d of due) {
    const o = await closeStoreOrder(db, d.id, null).catch((e) => { console.error("store order close failed", d.id, e); return null; });
    if (o) {
      n++;
      await notify(db, o.isHouse && o.supplierId ? o.supplierId : o.ownerId, "store.seller.paid", { fr: "NOHIVO STORE : paiement reçu", en: "NOHIVO STORE: payment received" }, { fr: o.number, en: o.number }, "/portefeuille");
    }
  }
  return n;
}

/** Revenue of NOHIVO and of each seller, by period, shop, country and category. Real orders only. */
adminStoreOrderRoutes.get("/finance", async (c) => {
  requirePermission(c, "store.finance");
  const { from, to } = parseQuery(c, z.object({ from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(), to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional() }));
  const db = c.var.db;
  const where = sql`o.created_at >= coalesce(${from ?? null}::date, '1970-01-01') AND o.created_at < coalesce(${to ?? null}::date + 1, '2999-01-01')`;
  const sums = sql`o.currency_code AS currency, count(*) FILTER (WHERE o.status NOT IN ('cancelled', 'returned'))::int AS orders,
    coalesce(sum(o.items_minor) FILTER (WHERE o.status NOT IN ('cancelled', 'returned')), 0)::float8 AS "salesMinor",
    coalesce(sum(o.commission_minor) FILTER (WHERE o.status NOT IN ('cancelled', 'returned')), 0)::float8 AS "commissionMinor",
    coalesce(sum((SELECT -sum(f.amount_minor) FROM store_finance_entries f WHERE f.order_id = o.id AND f.kind = 'delivery_fee' AND f.amount_minor < 0)), 0)::float8 AS "deliveryMinor",
    coalesce(sum(o.seller_minor) FILTER (WHERE o.status NOT IN ('cancelled', 'returned', 'closed')), 0)::float8 AS "sellerPendingMinor",
    coalesce(sum(o.seller_minor) FILTER (WHERE o.status = 'closed'), 0)::float8 AS "sellerPaidMinor",
    (coalesce(sum(o.total_minor) FILTER (WHERE o.status = 'cancelled'), 0) + coalesce(sum(o.refunded_minor), 0))::float8 AS "refundedMinor"`;
  const [total, byShop, byCountry, byCategory] = await Promise.all([
    db.execute(sql`SELECT ${sums} FROM store_orders o WHERE ${where} GROUP BY o.currency_code`),
    db.execute(sql`SELECT s.trade_name AS name, s.code, ${sums} FROM store_orders o JOIN store_shops s ON s.id = o.shop_id WHERE ${where}
      GROUP BY s.trade_name, s.code, o.currency_code ORDER BY "salesMinor" DESC LIMIT 100`),
    db.execute(sql`SELECT o.delivery_country AS name, ${sums} FROM store_orders o WHERE ${where} GROUP BY o.delivery_country, o.currency_code ORDER BY "salesMinor" DESC`),
    db.execute(sql`SELECT cat.name_fr AS name, ${sums} FROM store_orders o JOIN store_products p ON p.id = o.product_id
      JOIN store_categories cat ON cat.code = p.category_code WHERE ${where} GROUP BY cat.name_fr, o.currency_code ORDER BY "salesMinor" DESC`),
  ]);
  return c.json({ total, byShop, byCountry, byCategory });
});

adminStoreOrderRoutes.get("/delivery-zones", async (c) => {
  const rows = await c.var.db.execute(sql`SELECT z.id, z.country_code AS "countryCode", co.name_fr AS "countryName", co.currency_code AS currency, z.city,
      z.fee_minor::float8 AS "feeMinor", z.active FROM store_delivery_zones z JOIN countries co ON co.code = z.country_code ORDER BY co.name_fr, z.city NULLS FIRST`);
  return c.json({ zones: rows });
});

adminStoreOrderRoutes.post("/delivery-zones", async (c) => {
  const actor = requirePermission(c, "store.logistics");
  const z0 = await parseBody(c, z.object({ countryCode: z.string().length(2), city: z.string().trim().max(120).optional().transform((v) => v || null), feeMinor: z.number().int().min(0).max(1e10), active: z.boolean().default(true) }));
  const db = c.var.db;
  const ok = await db.execute(sql`SELECT 1 FROM countries WHERE code = ${z0.countryCode}`);
  if (!ok.length) throw new ApiError(422, "country_invalid");
  await db.execute(sql`INSERT INTO store_delivery_zones (country_code, city, fee_minor, active, updated_by) VALUES (${z0.countryCode}, ${z0.city}, ${z0.feeMinor}, ${z0.active}, ${actor.id})
    ON CONFLICT (country_code, lower(coalesce(city, ''))) DO UPDATE SET fee_minor = excluded.fee_minor, active = excluded.active, updated_by = excluded.updated_by, updated_at = now()`);
  await audit(c, "store.delivery_zone_saved", "store_delivery_zone", null, z0);
  return c.json({ ok: true });
});

adminStoreOrderRoutes.get("/billing", async (c) => {
  const db = c.var.db;
  const [mode, identity, taxRates] = await Promise.all([getInvoiceMode(db), getIdentity(db), getTaxRates(db)]);
  return c.json({ mode, identity, taxRates });
});

adminStoreOrderRoutes.put("/billing", async (c) => {
  const actor = requirePermission(c, "store.finance");
  const input = await parseBody(c, z.object({
    mode: z.enum(["agent", "reseller"]),
    identity: z.object({ name: z.string().trim().min(2).max(160), address: z.string().trim().max(300), taxId: z.string().trim().max(80), email: z.string().trim().max(254) }),
    taxRates: z.record(z.string().length(2), z.number().int().min(0).max(5000)),
  }));
  const db = c.var.db;
  await setSetting(db, "store_invoice_mode", input.mode, actor.id);
  await setSetting(db, "store_invoice_identity", input.identity, actor.id);
  await setSetting(db, "store_tax_rates", input.taxRates, actor.id);
  await audit(c, "store.billing_settings_changed", "platform_setting", null, input);
  return c.json({ ok: true });
});

/* ------------------------------------------------------------------ */
/* NOHIVO's catalogue: suppliers                                       */
/* ------------------------------------------------------------------ */

/**
 * Every active supplier who ticked the product (and so validated NOHIVO's price) inside the zone the client chose is called:
 * a notification and a push that rings like a call (Romaric, 2026-12-20); the first one who confirms takes the order and
 * has 2 hours. When nobody is inside the zone (a location given later, a supplier gone), every supplier of the product is
 * called rather than leaving the client's paid order without anyone.
 */
export async function askSuppliers(db: Database, o: OrderCore, env?: Env) {
  const [zone] = (await db.execute(sql`SELECT zone_country AS country, zone_km AS km, coalesce(delivery_lat, zone_lat) AS lat,
      coalesce(delivery_lng, zone_lng) AS lng FROM store_orders WHERE id = ${o.id}`)) as unknown as { country: string | null; km: number | null; lat: number | null; lng: number | null }[];
  const z = zone?.km && zone.lat != null && zone.lng != null
    ? { zone: "near" as const, km: zone.km, lat: zone.lat, lng: zone.lng }
    : zone?.country ? { zone: "country" as const, zoneCountry: zone.country } : { zone: "all" as const };
  const eligible = (inZone: ReturnType<typeof sql>) => db.execute(sql`SELECT so.supplier_id AS id FROM store_supplier_offers so
    JOIN store_suppliers sp ON sp.user_id = so.supplier_id JOIN users su ON su.id = sp.user_id
    JOIN store_orders ord ON ord.product_id = so.product_id
    WHERE ord.id = ${o.id} AND sp.status = 'active' AND so.supplier_id <> ${o.clientId} AND ${inZone}`) as unknown as Promise<{ id: string }[]>;
  let rows = await eligible(supplierInZone(z));
  if (!rows.length && z.zone !== "all") rows = await eligible(sql`true`);
  const app = o.isLingerie ? { name: "NOHIVO LINGERIE", url: "/lingerie" } : { name: "NOHIVO STORE", url: "/store" };
  const title = { fr: `${app.name} : nouvelle demande`, en: `${app.name}: new request` };
  const body = { fr: `${o.productName} · à mettre à disposition sous 2 heures`, en: `${o.productName} · make it available within 2 hours` };
  if (rows.length) {
    await db.execute(sql`INSERT INTO store_order_calls (order_id, supplier_id)
      SELECT ${o.id}, x FROM unnest(${`{${rows.map((r) => r.id).join(",")}}`}::uuid[]) AS x ON CONFLICT DO NOTHING`);
  }
  for (const r of rows) {
    await notify(db, r.id, "store.supplier.request", title, body, app.url);
    if (env) {
      await sendPushToUser(env, db, r.id, { kind: "store", title: title.fr, body: body.fr, tag: `store-request-${o.id}`, url: app.url },
        { ttl: 600, urgency: "high" }).catch(() => 0);
    }
  }
  return rows.length;
}

/** NOHIVO's catalogue: the supplier is paid as soon as the client confirmed the reception (90 %, NOHIVO keeps 10 %). */
async function paySupplierAtReception(db: Database, o: OrderCore) {
  if (!o.isHouse || !o.supplierId) return;
  const closed = await closeStoreOrder(db, o.id, null).catch((e) => { console.error("store supplier payout failed", o.id, e); return null; });
  if (closed) {
    await notify(db, o.supplierId, "store.seller.paid", { fr: "NOHIVO STORE : paiement reçu", en: "NOHIVO STORE: payment received" }, { fr: o.number, en: o.number }, "/portefeuille");
  }
}

/* ---------------- Delivery prices to set (another country) ---------------- */

adminStoreOrderRoutes.get("/delivery-quotes", async (c) => {
  requirePermission(c, "store.orders", "rates.manage");
  const { status } = parseQuery(c, z.object({ status: z.enum(["pending", "quoted", "ordered", "cancelled", "all"]).default("pending") }));
  const rows = await c.var.db.execute(sql`SELECT ${quoteSelect}, u.member_id AS "memberId", trim(u.first_name || ' ' || u.last_name) AS "clientName",
      (SELECT string_agg(DISTINCT sp.country_code, ', ') FROM store_supplier_offers so JOIN store_suppliers sp ON sp.user_id = so.supplier_id
        WHERE so.product_id = p.id AND sp.country_code IS NOT NULL) AS "supplierCountries",
      qb.first_name || ' ' || qb.last_name AS "quotedBy"
    FROM store_delivery_quotes q JOIN store_product_variants v ON v.id = q.variant_id JOIN store_products p ON p.id = v.product_id
    JOIN users u ON u.id = q.client_id LEFT JOIN users qb ON qb.id = q.quoted_by
    WHERE (${status} = 'all' OR q.status = ${status})
      AND ${inAdminZone(c, sql`(q.delivery->>'deliveryCountry')`)}
    ORDER BY q.created_at ${status === "pending" ? sql`ASC` : sql`DESC`} LIMIT 200`);
  return c.json({ quotes: rows });
});

/** The administration sets the delivery price after looking at the order; the client has 48 hours to pay or cancel. */
adminStoreOrderRoutes.post("/delivery-quotes/:id", async (c) => {
  const actor = requirePermission(c, "store.orders", "rates.manage");
  const id = c.req.param("id");
  if (!z.string().uuid().safeParse(id).success) throw new ApiError(404, "delivery_quote_not_found");
  const input = await parseBody(c, z.object({ feeMinor: z.number().int().min(0).max(1e10), note: z.string().trim().max(500).optional() }));
  const db = c.var.db;
  const [q] = (await db.execute(sql`UPDATE store_delivery_quotes SET status = 'quoted', fee_minor = ${input.feeMinor}, admin_note = ${input.note ?? null},
      quoted_by = ${actor.id}, quoted_at = now(), expires_at = now() + interval '48 hours', updated_at = now()
    WHERE id = ${id} AND status IN ('pending', 'quoted')
      AND ${inAdminZone(c, sql`(delivery->>'deliveryCountry')`)}
    RETURNING client_id AS "clientId", currency_code AS currency`)) as unknown as { clientId: string; currency: string }[];
  if (!q) throw new ApiError(409, "delivery_quote_not_ready");
  const [cur] = (await db.execute(sql`SELECT minor_units AS units FROM currencies WHERE code = ${q.currency}`)) as unknown as { units: number }[];
  const amount = `${(input.feeMinor / 10 ** Number(cur?.units ?? 0)).toLocaleString("fr-FR")} ${q.currency}`;
  await notify(db, q.clientId, "store.delivery_quote_ready", { fr: `Livraison : ${amount}`, en: `Delivery: ${amount}` },
    { fr: "NOHIVO a fixé le prix de livraison. Vous pouvez payer ou annuler sous 48 h.", en: "NOHIVO set the delivery price. You can pay or cancel within 48 hours." },
    "/boutique/commandes");
  await audit(c, "store.delivery_quote_set", "store_delivery_quote", id, { feeMinor: input.feeMinor, note: input.note });
  return c.json({ ok: true });
});
