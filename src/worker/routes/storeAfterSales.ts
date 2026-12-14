import { Hono, type Context } from "hono";
import { sql } from "drizzle-orm";
import { z } from "zod";
import type { AppEnv } from "../env";
import type { Database } from "../db/client";
import { ApiError, parseBody, parseQuery } from "../lib/http";
import { requirePermission, requireUser } from "../lib/session";
import { randomToken } from "../lib/crypto";
import { getObject, putObject } from "../lib/storage";
import { notify } from "../lib/notify";
import { audit } from "../lib/audit";
import { move, platformWalletId, walletId } from "../lib/wallet";
import { endInstallmentPlan, financeEntry, loadCore, orderPaidMinor, setStatus, tell } from "./storeOrders";

/**
 * NOHIVO STORE, lot 4: after-sales service, reviews and promotions.
 *
 * - A client can ask for a return (within the return period), a warranty repair (while the warranty runs), report a delivery
 *   problem or make another complaint. The shop answers in the same conversation; the client can ask NOHIVO to step in.
 *   While a request is open, the seller's payout waits.
 * - Only NOHIVO decides a refund, and only before the seller is paid (order received, not closed): the client's wallet is
 *   credited, the seller receives nothing for that order. After the payout, NOHIVO records the outcome (repair, replacement).
 * - One review per received order (product and shop); NOHIVO can hide a review, the shop can answer it.
 * - A shop asks for a promotion; it only shows, and only lowers the price paid, once NOHIVO approves it, between its dates.
 */
export const storeClaimRoutes = new Hono<AppEnv>();
export const myStoreAfterSalesRoutes = new Hono<AppEnv>();
export const adminStoreAfterSalesRoutes = new Hono<AppEnv>();

type Ctx = Context<AppEnv>;
const OPEN = sql`('open', 'answered', 'escalated')`;
const KIND_TEXT: Record<string, { fr: string; en: string }> = {
  return: { fr: "Retour", en: "Return" }, warranty: { fr: "Garantie", en: "Warranty" }, delivery: { fr: "Problème de livraison", en: "Delivery problem" },
  other: { fr: "Réclamation", en: "Complaint" },
};
const FILE_TYPES: Record<string, string> = { "application/pdf": "pdf", "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "video/mp4": "mp4" };

async function admins(db: Database, permission: string) {
  return (await db.execute(sql`SELECT DISTINCT u.id FROM users u JOIN admin_role_permissions p ON p.role_id = u.admin_role_id
    WHERE p.permission = ${permission} AND u.status = 'active'`)) as unknown as { id: string }[];
}

/** Reads the optional message and attachment of a multipart or JSON body. */
async function readMessage(c: Ctx) {
  const type = c.req.header("content-type") ?? "";
  if (type.includes("multipart/form-data")) {
    const form = await c.req.formData().catch(() => null);
    const body = String(form?.get("body") ?? "").trim();
    const file = form?.get("file");
    let fileOut: File | null = null;
    if (file && typeof file !== "string" && file.size > 0) {
      if (!FILE_TYPES[file.type]) throw new ApiError(422, "file_type_not_allowed");
      if (file.size > 15 * 1024 * 1024) throw new ApiError(422, "file_too_large");
      fileOut = file;
    }
    return { body, file: fileOut, extra: form, json: null as Record<string, unknown> | null };
  }
  const json = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
  return { body: String(json.body ?? json.reason ?? "").trim(), file: null as File | null, extra: null, json };
}

async function addMessage(c: Ctx, claimId: string, role: "client" | "seller" | "admin", body: string, file: File | null) {
  if (body.length < 2 && !file) throw new ApiError(422, "validation_failed");
  if (body.length > 4000) throw new ApiError(422, "validation_failed");
  let key: string | null = null;
  if (file) {
    key = `private/store-claims/${claimId}/${randomToken(16)}.${FILE_TYPES[file.type]}`;
    await putObject(c.env, c.var.db, key, file);
  }
  await c.var.db.execute(sql`INSERT INTO store_claim_messages (claim_id, author_id, author_role, body, attachment_key)
    VALUES (${claimId}, ${c.var.user!.id}, ${role}, ${body || "(pièce jointe)"}, ${key})`);
  await c.var.db.execute(sql`UPDATE store_claims SET updated_at = now() WHERE id = ${claimId}`);
}

const claimSelect = sql`cl.id, cl.number, cl.kind, cl.reason, cl.status, cl.resolution, cl.refund_minor::float8 AS "refundMinor", cl.created_at AS "createdAt",
  cl.updated_at AS "updatedAt", cl.closed_at AS "closedAt", o.id AS "orderId", o.number AS "orderNumber", o.status AS "orderStatus", o.product_name AS "productName",
  o.variant_label AS "variantLabel", o.total_minor::float8 AS "totalMinor", o.items_minor::float8 AS "itemsMinor", o.refunded_minor::float8 AS "refundedMinor",
  o.currency_code AS currency, s.trade_name AS "shopName", s.code AS "shopCode", s.id AS "shopId"`;

async function claimMessages(db: Database, claimId: string) {
  return db.execute(sql`SELECT m.id, m.author_role AS role, m.body, m.attachment_key IS NOT NULL AS "hasFile", m.created_at AS "createdAt",
      trim(coalesce(u.first_name, '') || ' ' || coalesce(u.last_name, '')) AS "authorName"
    FROM store_claim_messages m LEFT JOIN users u ON u.id = m.author_id WHERE m.claim_id = ${claimId} ORDER BY m.created_at`);
}

async function streamAttachment(c: Ctx, claimWhere: ReturnType<typeof sql>) {
  const rows = await c.var.db.execute<{ key: string | null }>(sql`SELECT m.attachment_key AS key FROM store_claim_messages m JOIN store_claims cl ON cl.id = m.claim_id
    WHERE m.id = ${c.req.param("messageId")} AND cl.id = ${c.req.param("id")} AND ${claimWhere}`);
  const key = rows[0]?.key;
  if (!key) throw new ApiError(404, "file_missing");
  const object = await getObject(c.env, c.var.db, key);
  if (!object) throw new ApiError(404, "file_missing");
  return new Response(object.body, { headers: { "Content-Type": object.contentType, "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" } });
}

const isUuid = (v: string | undefined) => !!v && z.string().uuid().safeParse(v).success;

/* ------------------------------------------------------------------ */
/* Client: after-sales of an order, requests, reviews                  */
/* ------------------------------------------------------------------ */

/** What the client can do after delivery: review, return, warranty; with the requests already made. */
storeClaimRoutes.get("/orders/:id", async (c) => {
  const user = requireUser(c);
  const id = c.req.param("id");
  if (!isUuid(id)) throw new ApiError(404, "order_not_found");
  const db = c.var.db;
  const [o] = (await db.execute(sql`SELECT o.id, o.status, o.received_at AS "receivedAt", o.return_days AS "returnDays",
      (o.received_at + make_interval(days => o.return_days)) > now() AS "inReturn",
      EXISTS (SELECT 1 FROM store_warranties w WHERE w.order_id = o.id AND w.ends_on >= current_date) AS "inWarranty"
    FROM store_orders o WHERE o.id = ${id} AND o.client_id = ${user.id}`)) as unknown as {
      id: string; status: string; inReturn: boolean | null; inWarranty: boolean;
    }[];
  if (!o) throw new ApiError(404, "order_not_found");
  const [review, claims] = await Promise.all([
    db.execute(sql`SELECT id, rating, shop_rating AS "shopRating", comment, status, seller_reply AS "sellerReply", created_at AS "createdAt"
      FROM store_reviews WHERE order_id = ${id}`),
    db.execute(sql`SELECT id, number, kind, status, created_at AS "createdAt" FROM store_claims WHERE order_id = ${id} ORDER BY created_at DESC`),
  ]);
  const delivered = ["received", "closed"].includes(o.status);
  const hasOpen = (claims as unknown as { status: string }[]).some((cl) => ["open", "answered", "escalated"].includes(cl.status));
  return c.json({
    review: review[0] ?? null,
    claims,
    can: {
      review: delivered && !review[0],
      return: o.status === "received" && !!o.inReturn && !hasOpen,
      warranty: delivered && o.inWarranty && !hasOpen,
      delivery: ["shipping", "received"].includes(o.status) && !hasOpen,
      other: ["paid", "confirmed", "prepared", "invoiced", "shipping", "received", "closed"].includes(o.status) && !hasOpen,
    },
  });
});

storeClaimRoutes.post("/orders/:id/review", async (c) => {
  const user = requireUser(c);
  const input = await parseBody(c, z.object({
    rating: z.number().int().min(1).max(5), shopRating: z.number().int().min(1).max(5),
    comment: z.string().trim().max(2000).optional().transform((v) => v || null),
  }));
  const db = c.var.db;
  const o = await loadCore(db, c.req.param("id"));
  if (o.clientId !== user.id) throw new ApiError(404, "order_not_found");
  if (!["received", "closed"].includes(o.status)) throw new ApiError(409, "store_review_not_allowed");
  const [p] = (await db.execute(sql`SELECT product_id AS "productId" FROM store_orders WHERE id = ${o.id}`)) as unknown as { productId: string }[];
  const rows = await db.execute(sql`INSERT INTO store_reviews (order_id, product_id, shop_id, client_id, rating, shop_rating, comment)
    VALUES (${o.id}, ${p.productId}, ${o.shopId}, ${user.id}, ${input.rating}, ${input.shopRating}, ${input.comment}) ON CONFLICT (order_id) DO NOTHING RETURNING id`);
  if (!rows[0]) throw new ApiError(409, "store_review_exists");
  await notify(db, o.ownerId, "store.seller.review", { fr: "NOHIVO STORE : nouvel avis", en: "NOHIVO STORE: new review" },
    { fr: `${input.rating}/5 · ${o.productName}`, en: `${input.rating}/5 · ${o.productName}` }, "/store/vendeur/avis");
  return c.json({ ok: true }, 201);
});

storeClaimRoutes.post("/", async (c) => {
  const user = requireUser(c);
  const msg = await readMessage(c);
  const fields = z.object({ orderId: z.string().uuid(), kind: z.enum(["return", "warranty", "delivery", "other"]), reason: z.string().trim().min(10).max(4000) })
    .safeParse(msg.extra ? { orderId: msg.extra.get("orderId"), kind: msg.extra.get("kind"), reason: msg.body } : { ...msg.json, reason: msg.body });
  if (!fields.success) throw new ApiError(422, "validation_failed");
  const { orderId, kind, reason } = fields.data;
  const db = c.var.db;
  const o = await loadCore(db, orderId);
  if (o.clientId !== user.id) throw new ApiError(404, "order_not_found");
  const [st] = (await db.execute(sql`SELECT (received_at + make_interval(days => return_days)) > now() AS "inReturn",
      EXISTS (SELECT 1 FROM store_warranties w WHERE w.order_id = ${o.id} AND w.ends_on >= current_date) AS "inWarranty"
    FROM store_orders WHERE id = ${o.id}`)) as unknown as { inReturn: boolean | null; inWarranty: boolean }[];
  const ok = kind === "return" ? o.status === "received" && !!st.inReturn
    : kind === "warranty" ? ["received", "closed"].includes(o.status) && st.inWarranty
    : kind === "delivery" ? ["shipping", "received"].includes(o.status)
    : !["cancelled", "returned"].includes(o.status);
  if (!ok) throw new ApiError(409, kind === "return" ? "store_return_period_over" : kind === "warranty" ? "store_warranty_over" : "store_claim_not_allowed");
  let claimId: string;
  try {
    const [row] = (await db.execute(sql`INSERT INTO store_claims (order_id, client_id, shop_id, kind, reason) VALUES (${o.id}, ${user.id}, ${o.shopId}, ${kind}, ${reason})
      RETURNING id, number`)) as unknown as { id: string; number: string }[];
    claimId = row.id;
  } catch {
    throw new ApiError(409, "store_claim_already_open");
  }
  if (msg.file) await addMessage(c, claimId, "client", "Pièce jointe à la demande", msg.file);
  const t = KIND_TEXT[kind];
  await notify(db, o.ownerId, "store.seller.claim", { fr: `NOHIVO STORE : demande SAV (${t.fr})`, en: `NOHIVO STORE: after-sales request (${t.en})` },
    { fr: `${o.number} · ${o.productName}`, en: `${o.number} · ${o.productName}` }, `/store/vendeur/sav/${claimId}`);
  for (const a of await admins(db, "store.support")) {
    await notify(db, a.id, "store.admin.claim", { fr: `NOHIVO STORE : demande SAV (${t.fr})`, en: `NOHIVO STORE: after-sales request (${t.en})` },
      { fr: o.number, en: o.number }, `/admin/store/sav/${claimId}`);
  }
  return c.json({ id: claimId }, 201);
});

storeClaimRoutes.get("/", async (c) => {
  const user = requireUser(c);
  const rows = await c.var.db.execute(sql`SELECT ${claimSelect} FROM store_claims cl JOIN store_orders o ON o.id = cl.order_id JOIN store_shops s ON s.id = cl.shop_id
    WHERE cl.client_id = ${user.id} ORDER BY cl.updated_at DESC LIMIT 100`);
  return c.json({ claims: rows });
});

storeClaimRoutes.get("/:id", async (c) => {
  const user = requireUser(c);
  if (!isUuid(c.req.param("id"))) throw new ApiError(404, "claim_not_found");
  const db = c.var.db;
  const rows = await db.execute(sql`SELECT ${claimSelect} FROM store_claims cl JOIN store_orders o ON o.id = cl.order_id JOIN store_shops s ON s.id = cl.shop_id
    WHERE cl.id = ${c.req.param("id")} AND cl.client_id = ${user.id}`);
  if (!rows[0]) throw new ApiError(404, "claim_not_found");
  return c.json({ claim: rows[0], messages: await claimMessages(db, c.req.param("id")) });
});

storeClaimRoutes.get("/:id/messages/:messageId/file", async (c) => {
  const user = requireUser(c);
  return streamAttachment(c, sql`cl.client_id = ${user.id}`);
});

async function clientClaim(c: Ctx) {
  const user = requireUser(c);
  if (!isUuid(c.req.param("id"))) throw new ApiError(404, "claim_not_found");
  const [cl] = (await c.var.db.execute(sql`SELECT cl.id, cl.number, cl.status, cl.order_id AS "orderId", s.owner_id AS "ownerId"
    FROM store_claims cl JOIN store_shops s ON s.id = cl.shop_id WHERE cl.id = ${c.req.param("id")} AND cl.client_id = ${user.id}`)) as unknown as {
      id: string; number: string; status: string; orderId: string; ownerId: string;
    }[];
  if (!cl) throw new ApiError(404, "claim_not_found");
  return cl;
}

storeClaimRoutes.post("/:id/messages", async (c) => {
  const cl = await clientClaim(c);
  if (!["open", "answered", "escalated"].includes(cl.status)) throw new ApiError(409, "store_claim_closed");
  const msg = await readMessage(c);
  await addMessage(c, cl.id, "client", msg.body, msg.file);
  await notify(c.var.db, cl.ownerId, "store.seller.claim_message", { fr: "NOHIVO STORE : nouveau message SAV", en: "NOHIVO STORE: new after-sales message" },
    { fr: cl.number, en: cl.number }, `/store/vendeur/sav/${cl.id}`);
  return c.json({ ok: true });
});

/** The client asks NOHIVO to step in. */
storeClaimRoutes.post("/:id/escalate", async (c) => {
  const cl = await clientClaim(c);
  const db = c.var.db;
  const rows = await db.execute(sql`UPDATE store_claims SET status = 'escalated', updated_at = now() WHERE id = ${cl.id} AND status IN ('open', 'answered') RETURNING id`);
  if (!rows[0]) throw new ApiError(409, "store_claim_closed");
  await db.execute(sql`INSERT INTO store_claim_messages (claim_id, author_id, author_role, body) VALUES (${cl.id}, ${c.var.user!.id}, 'client', 'Demande l''aide de NOHIVO.')`);
  for (const a of await admins(db, "store.support")) {
    await notify(db, a.id, "store.admin.claim_escalated", { fr: "NOHIVO STORE : un client demande votre aide", en: "NOHIVO STORE: a client asks for help" },
      { fr: cl.number, en: cl.number }, `/admin/store/sav/${cl.id}`);
  }
  return c.json({ ok: true });
});

/** The client says the problem is settled. */
storeClaimRoutes.post("/:id/close", async (c) => {
  const cl = await clientClaim(c);
  const rows = await c.var.db.execute(sql`UPDATE store_claims SET status = 'resolved', resolution = coalesce(resolution, 'Réglé selon le client'), closed_at = now(), updated_at = now()
    WHERE id = ${cl.id} AND status IN ${OPEN} RETURNING id`);
  if (!rows[0]) throw new ApiError(409, "store_claim_closed");
  return c.json({ ok: true });
});

/* ------------------------------------------------------------------ */
/* Seller: requests, reviews, promotions                               */
/* ------------------------------------------------------------------ */

async function sellerShop(c: Ctx) {
  const user = requireUser(c);
  const [shop] = (await c.var.db.execute(sql`SELECT id, status FROM store_shops WHERE owner_id = ${user.id} ORDER BY created_at LIMIT 1`)) as unknown as { id: string; status: string }[];
  if (!shop) throw new ApiError(404, "store_shop_not_found");
  return { user, shop };
}

myStoreAfterSalesRoutes.get("/claims", async (c) => {
  const { shop } = await sellerShop(c);
  const rows = await c.var.db.execute(sql`SELECT ${claimSelect} FROM store_claims cl JOIN store_orders o ON o.id = cl.order_id JOIN store_shops s ON s.id = cl.shop_id
    WHERE cl.shop_id = ${shop.id} ORDER BY (cl.status IN ${OPEN}) DESC, cl.updated_at DESC LIMIT 200`);
  return c.json({ claims: rows });
});

myStoreAfterSalesRoutes.get("/claims/:id", async (c) => {
  const { shop } = await sellerShop(c);
  if (!isUuid(c.req.param("id"))) throw new ApiError(404, "claim_not_found");
  const db = c.var.db;
  const rows = await db.execute(sql`SELECT ${claimSelect} FROM store_claims cl JOIN store_orders o ON o.id = cl.order_id JOIN store_shops s ON s.id = cl.shop_id
    WHERE cl.id = ${c.req.param("id")} AND cl.shop_id = ${shop.id}`);
  if (!rows[0]) throw new ApiError(404, "claim_not_found");
  return c.json({ claim: rows[0], messages: await claimMessages(db, c.req.param("id")) });
});

myStoreAfterSalesRoutes.get("/claims/:id/messages/:messageId/file", async (c) => {
  const { shop } = await sellerShop(c);
  return streamAttachment(c, sql`cl.shop_id = ${shop.id}`);
});

myStoreAfterSalesRoutes.post("/claims/:id/messages", async (c) => {
  const { shop } = await sellerShop(c);
  if (!isUuid(c.req.param("id"))) throw new ApiError(404, "claim_not_found");
  const db = c.var.db;
  const [cl] = (await db.execute(sql`SELECT id, number, status, client_id AS "clientId" FROM store_claims WHERE id = ${c.req.param("id")} AND shop_id = ${shop.id}`)) as unknown as {
    id: string; number: string; status: string; clientId: string;
  }[];
  if (!cl) throw new ApiError(404, "claim_not_found");
  if (!["open", "answered", "escalated"].includes(cl.status)) throw new ApiError(409, "store_claim_closed");
  const msg = await readMessage(c);
  await addMessage(c, cl.id, "seller", msg.body, msg.file);
  if (cl.status === "open") await db.execute(sql`UPDATE store_claims SET status = 'answered' WHERE id = ${cl.id} AND status = 'open'`);
  await notify(db, cl.clientId, "store.claim.message", { fr: "NOHIVO STORE : la boutique vous a répondu", en: "NOHIVO STORE: the shop answered you" },
    { fr: cl.number, en: cl.number }, `/boutique/sav/${cl.id}`);
  return c.json({ ok: true });
});

myStoreAfterSalesRoutes.get("/reviews", async (c) => {
  const { shop } = await sellerShop(c);
  const rows = await c.var.db.execute(sql`SELECT r.id, r.rating, r.shop_rating AS "shopRating", r.comment, r.status, r.seller_reply AS "sellerReply",
      r.created_at AS "createdAt", o.number AS "orderNumber", o.product_name AS "productName", o.variant_label AS "variantLabel"
    FROM store_reviews r JOIN store_orders o ON o.id = r.order_id WHERE r.shop_id = ${shop.id} ORDER BY r.created_at DESC LIMIT 200`);
  return c.json({ reviews: rows });
});

myStoreAfterSalesRoutes.post("/reviews/:id/reply", async (c) => {
  const { shop } = await sellerShop(c);
  const { reply } = await parseBody(c, z.object({ reply: z.string().trim().min(2).max(1500) }));
  if (!isUuid(c.req.param("id"))) throw new ApiError(404, "review_not_found");
  const rows = await c.var.db.execute(sql`UPDATE store_reviews SET seller_reply = ${reply}, seller_replied_at = now() WHERE id = ${c.req.param("id")} AND shop_id = ${shop.id} RETURNING id`);
  if (!rows[0]) throw new ApiError(404, "review_not_found");
  return c.json({ ok: true });
});

myStoreAfterSalesRoutes.get("/promotions", async (c) => {
  const { shop } = await sellerShop(c);
  const db = c.var.db;
  const [promotions, products] = await Promise.all([
    db.execute(sql`SELECT pr.id, pr.title, pr.percent_bp AS "percentBp", pr.starts_at AS "startsAt", pr.ends_at AS "endsAt", pr.status, pr.review_note AS "reviewNote",
        pr.product_id AS "productId", p.name AS "productName", (pr.status = 'approved' AND pr.starts_at <= now() AND pr.ends_at > now()) AS live
      FROM store_promotions pr LEFT JOIN store_products p ON p.id = pr.product_id WHERE pr.shop_id = ${shop.id} ORDER BY pr.created_at DESC LIMIT 100`),
    db.execute(sql`SELECT id, name FROM store_products WHERE shop_id = ${shop.id} AND status IN ('approved', 'pending') ORDER BY name`),
  ]);
  return c.json({ promotions, products });
});

myStoreAfterSalesRoutes.post("/promotions", async (c) => {
  const { user, shop } = await sellerShop(c);
  if (shop.status !== "active") throw new ApiError(409, "store_shop_not_active");
  const input = await parseBody(c, z.object({
    productId: z.string().uuid().nullable().optional(), title: z.string().trim().min(3).max(120), percent: z.number().min(1).max(70),
    startsAt: z.string().datetime({ offset: true }), endsAt: z.string().datetime({ offset: true }),
  }));
  if (new Date(input.endsAt) <= new Date(input.startsAt) || new Date(input.endsAt) <= new Date()) throw new ApiError(422, "store_promotion_dates_invalid");
  const db = c.var.db;
  if (input.productId) {
    const ok = await db.execute(sql`SELECT 1 FROM store_products WHERE id = ${input.productId} AND shop_id = ${shop.id}`);
    if (!ok.length) throw new ApiError(404, "product_not_found");
  }
  const [row] = (await db.execute(sql`INSERT INTO store_promotions (shop_id, product_id, title, percent_bp, starts_at, ends_at, created_by)
    VALUES (${shop.id}, ${input.productId ?? null}, ${input.title}, ${Math.round(input.percent * 100)}, ${input.startsAt}, ${input.endsAt}, ${user.id}) RETURNING id`)) as unknown as { id: string }[];
  for (const a of await admins(db, "store.products")) {
    await notify(db, a.id, "store.admin.promotion", { fr: "NOHIVO STORE : promotion à valider", en: "NOHIVO STORE: promotion to approve" },
      { fr: input.title, en: input.title }, "/admin/store/promotions");
  }
  return c.json({ id: row.id }, 201);
});

myStoreAfterSalesRoutes.post("/promotions/:id/stop", async (c) => {
  const { shop } = await sellerShop(c);
  if (!isUuid(c.req.param("id"))) throw new ApiError(404, "promotion_not_found");
  const rows = await c.var.db.execute(sql`UPDATE store_promotions SET status = 'stopped' WHERE id = ${c.req.param("id")} AND shop_id = ${shop.id}
    AND status IN ('pending', 'approved') RETURNING id`);
  if (!rows[0]) throw new ApiError(404, "promotion_not_found");
  return c.json({ ok: true });
});

/* ------------------------------------------------------------------ */
/* Administration                                                      */
/* ------------------------------------------------------------------ */

adminStoreAfterSalesRoutes.use(async (c, next) => {
  requirePermission(c, "store.read");
  await next();
});

adminStoreAfterSalesRoutes.get("/claims", async (c) => {
  const { status } = parseQuery(c, z.object({ status: z.enum(["open", "escalated", "closed", "all"]).optional() }));
  const where = status === "closed" ? sql`cl.status NOT IN ${OPEN}` : status === "escalated" ? sql`cl.status = 'escalated'` : status === "all" ? sql`true` : sql`cl.status IN ${OPEN}`;
  const db = c.var.db;
  const [rows, counts] = await Promise.all([
    db.execute(sql`SELECT ${claimSelect} FROM store_claims cl JOIN store_orders o ON o.id = cl.order_id JOIN store_shops s ON s.id = cl.shop_id
      WHERE ${where} ORDER BY (cl.status = 'escalated') DESC, cl.updated_at DESC LIMIT 300`),
    db.execute(sql`SELECT status, count(*)::int AS n FROM store_claims GROUP BY status`),
  ]);
  return c.json({ claims: rows, counts });
});

adminStoreAfterSalesRoutes.get("/claims/:id", async (c) => {
  if (!isUuid(c.req.param("id"))) throw new ApiError(404, "claim_not_found");
  const db = c.var.db;
  const rows = await db.execute(sql`SELECT ${claimSelect}, o.received_at AS "receivedAt", o.payout_due_at AS "payoutDueAt", o.closed_at AS "orderClosedAt"
    FROM store_claims cl JOIN store_orders o ON o.id = cl.order_id JOIN store_shops s ON s.id = cl.shop_id WHERE cl.id = ${c.req.param("id")}`);
  if (!rows[0]) throw new ApiError(404, "claim_not_found");
  return c.json({ claim: rows[0], messages: await claimMessages(db, c.req.param("id")) });
});

adminStoreAfterSalesRoutes.get("/claims/:id/messages/:messageId/file", async (c) => {
  requirePermission(c, "store.support");
  await audit(c, "store_claim.file_viewed", "store_claim", c.req.param("id"));
  return streamAttachment(c, sql`true`);
});

async function claimParties(db: Database, id: string) {
  const [cl] = (await db.execute(sql`SELECT cl.id, cl.number, cl.status, cl.kind, cl.order_id AS "orderId", cl.client_id AS "clientId", s.owner_id AS "ownerId"
    FROM store_claims cl JOIN store_shops s ON s.id = cl.shop_id WHERE cl.id = ${id}`)) as unknown as {
      id: string; number: string; status: string; kind: string; orderId: string; clientId: string; ownerId: string;
    }[];
  if (!cl) throw new ApiError(404, "claim_not_found");
  return cl;
}

adminStoreAfterSalesRoutes.post("/claims/:id/messages", async (c) => {
  requirePermission(c, "store.support");
  if (!isUuid(c.req.param("id"))) throw new ApiError(404, "claim_not_found");
  const db = c.var.db;
  const cl = await claimParties(db, c.req.param("id"));
  const msg = await readMessage(c);
  await addMessage(c, cl.id, "admin", msg.body, msg.file);
  for (const [uid, link] of [[cl.clientId, `/boutique/sav/${cl.id}`], [cl.ownerId, `/store/vendeur/sav/${cl.id}`]] as const) {
    await notify(db, uid, "store.claim.admin_message", { fr: "NOHIVO STORE : message de NOHIVO", en: "NOHIVO STORE: message from NOHIVO" }, { fr: cl.number, en: cl.number }, link);
  }
  return c.json({ ok: true });
});

/**
 * Decision on a request. A refund needs store.finance and an order not yet paid out: the client's wallet is credited,
 * the order becomes "returned", the seller receives nothing for it and NOHIVO keeps what was not refunded.
 */
adminStoreAfterSalesRoutes.post("/claims/:id/decide", async (c) => {
  const actor = requirePermission(c, "store.support");
  const input = await parseBody(c, z.object({
    decision: z.enum(["accept", "refuse", "resolve"]), resolution: z.string().trim().min(3).max(2000), refundMinor: z.number().int().min(0).max(1e13).optional(),
  }));
  if (!isUuid(c.req.param("id"))) throw new ApiError(404, "claim_not_found");
  const db = c.var.db;
  const refund = input.decision === "accept" ? input.refundMinor ?? 0 : 0;
  if (refund > 0) requirePermission(c, "store.finance");
  const cl = await db.transaction(async (tx) => {
    const [cl] = (await tx.execute(sql`SELECT id, number, status, order_id AS "orderId" FROM store_claims WHERE id = ${c.req.param("id")} FOR UPDATE`)) as unknown as {
      id: string; number: string; status: string; orderId: string;
    }[];
    if (!cl) throw new ApiError(404, "claim_not_found");
    if (!["open", "answered", "escalated"].includes(cl.status)) throw new ApiError(409, "store_claim_closed");
    const status = input.decision === "accept" ? "accepted" : input.decision === "refuse" ? "refused" : "resolved";
    if (refund > 0) {
      const o = await loadCore(tx, cl.orderId, true);
      if (o.status !== "received") throw new ApiError(409, "store_refund_after_payout");
      // A paiement échelonné can only give back what the client paid so far.
      const paid = await orderPaidMinor(tx, o.id, o.totalMinor);
      if (refund > paid) throw new ApiError(422, "store_refund_too_high");
      const ok = await setStatus(tx, o, ["received"], "returned", actor.id, input.resolution,
        sql`, returned_at = now(), refunded_minor = ${refund}`);
      if (!ok) throw new ApiError(409, "store_status_conflict");
      await move(tx, await walletId(tx, o.clientId, o.currency), refund, "store_refund", { actorId: actor.id, note: `NOHIVO STORE ${o.number} : ${cl.number}` });
      await financeEntry(tx, o, "refund", -refund, actor.id, cl.number);
      await financeEntry(tx, o, "cancellation", -o.sellerMinor, actor.id, `Part du vendeur annulée (${cl.number})`);
      await endInstallmentPlan(tx, o.id, `Retour ${cl.number}`);
      const kept = paid - refund;
      if (kept > 0) {
        await move(tx, await platformWalletId(tx, o.currency), kept, "store_commission", { actorId: actor.id, counterpartyId: o.clientId, note: `NOHIVO STORE ${o.number} : non remboursé` });
        await financeEntry(tx, o, "correction", kept, actor.id, "Montant non remboursé gardé par NOHIVO");
      }
      await tx.execute(sql`UPDATE store_serials SET status = 'returned' WHERE order_id = ${o.id} AND status = 'sold'`);
      await tx.execute(sql`UPDATE store_warranties SET ends_on = current_date WHERE order_id = ${o.id} AND ends_on > current_date`);
    }
    await tx.execute(sql`UPDATE store_claims SET status = ${status}, resolution = ${input.resolution}, refund_minor = ${refund}, decided_by = ${actor.id},
      closed_at = now(), updated_at = now() WHERE id = ${cl.id}`);
    await tx.execute(sql`INSERT INTO store_claim_messages (claim_id, author_id, author_role, body) VALUES (${cl.id}, ${actor.id}, 'admin', ${input.resolution})`);
    return cl;
  });
  await audit(c, "store_claim.decided", "store_claim", cl.id, { decision: input.decision, refund });
  const parties = await claimParties(db, cl.id);
  const label = input.decision === "accept" ? { fr: "acceptée", en: "accepted" } : input.decision === "refuse" ? { fr: "refusée", en: "refused" } : { fr: "réglée", en: "settled" };
  await notify(db, parties.clientId, "store.claim.decided", { fr: `NOHIVO STORE : demande ${label.fr}`, en: `NOHIVO STORE: request ${label.en}` },
    { fr: `${cl.number} · ${input.resolution}`.slice(0, 200), en: `${cl.number} · ${input.resolution}`.slice(0, 200) }, `/boutique/sav/${cl.id}`);
  await notify(db, parties.ownerId, "store.seller.claim_decided", { fr: `NOHIVO STORE : demande ${label.fr}`, en: `NOHIVO STORE: request ${label.en}` },
    { fr: cl.number, en: cl.number }, `/store/vendeur/sav/${cl.id}`);
  if (refund > 0) {
    const o = await loadCore(db, cl.orderId);
    await tell(c.env, db, o, "returned", { client: false, seller: true, ctx: c.executionCtx });
  }
  return c.json({ ok: true });
});

adminStoreAfterSalesRoutes.get("/reviews", async (c) => {
  const { status } = parseQuery(c, z.object({ status: z.enum(["visible", "hidden"]).optional() }));
  const rows = await c.var.db.execute(sql`SELECT r.id, r.rating, r.shop_rating AS "shopRating", r.comment, r.status, r.hidden_reason AS "hiddenReason",
      r.seller_reply AS "sellerReply", r.created_at AS "createdAt", o.number AS "orderNumber", o.product_name AS "productName", s.trade_name AS "shopName",
      trim(coalesce(u.first_name, '') || ' ' || coalesce(u.last_name, '')) AS "clientName"
    FROM store_reviews r JOIN store_orders o ON o.id = r.order_id JOIN store_shops s ON s.id = r.shop_id JOIN users u ON u.id = r.client_id
    WHERE (${status ?? null}::text IS NULL OR r.status = ${status ?? null}) ORDER BY r.created_at DESC LIMIT 300`);
  return c.json({ reviews: rows });
});

adminStoreAfterSalesRoutes.post("/reviews/:id/moderate", async (c) => {
  requirePermission(c, "store.support");
  const input = await parseBody(c, z.object({ hide: z.boolean(), reason: z.string().trim().max(500).optional() }));
  if (input.hide && !(input.reason && input.reason.length >= 3)) throw new ApiError(422, "store_note_required");
  if (!isUuid(c.req.param("id"))) throw new ApiError(404, "review_not_found");
  const rows = await c.var.db.execute(sql`UPDATE store_reviews SET status = ${input.hide ? "hidden" : "visible"}, hidden_reason = ${input.hide ? input.reason! : null}
    WHERE id = ${c.req.param("id")} RETURNING id`);
  if (!rows[0]) throw new ApiError(404, "review_not_found");
  await audit(c, input.hide ? "store_review.hidden" : "store_review.shown", "store_review", c.req.param("id"), { reason: input.reason });
  return c.json({ ok: true });
});

adminStoreAfterSalesRoutes.get("/promotions", async (c) => {
  const { status } = parseQuery(c, z.object({ status: z.enum(["pending", "approved", "rejected", "stopped"]).optional() }));
  const rows = await c.var.db.execute(sql`SELECT pr.id, pr.title, pr.percent_bp AS "percentBp", pr.starts_at AS "startsAt", pr.ends_at AS "endsAt", pr.status,
      pr.review_note AS "reviewNote", pr.created_at AS "createdAt", p.name AS "productName", p.id AS "productId", s.trade_name AS "shopName", s.id AS "shopId",
      (pr.status = 'approved' AND pr.starts_at <= now() AND pr.ends_at > now()) AS live
    FROM store_promotions pr JOIN store_shops s ON s.id = pr.shop_id LEFT JOIN store_products p ON p.id = pr.product_id
    WHERE (${status ?? null}::text IS NULL OR pr.status = ${status ?? null}) ORDER BY (pr.status = 'pending') DESC, pr.created_at DESC LIMIT 300`);
  return c.json({ promotions: rows });
});

adminStoreAfterSalesRoutes.post("/promotions/:id/decide", async (c) => {
  const actor = requirePermission(c, "store.products");
  const input = await parseBody(c, z.object({ decision: z.enum(["approve", "reject", "stop"]), note: z.string().trim().max(500).optional() }));
  if (input.decision !== "approve" && !(input.note && input.note.length >= 3)) throw new ApiError(422, "store_note_required");
  if (!isUuid(c.req.param("id"))) throw new ApiError(404, "promotion_not_found");
  const db = c.var.db;
  const status = input.decision === "approve" ? "approved" : input.decision === "reject" ? "rejected" : "stopped";
  const from = input.decision === "stop" ? sql`('approved')` : sql`('pending')`;
  const [row] = (await db.execute(sql`UPDATE store_promotions SET status = ${status}, review_note = ${input.note ?? null}, reviewed_by = ${actor.id}, reviewed_at = now()
    WHERE id = ${c.req.param("id")} AND status IN ${from} RETURNING title, shop_id AS "shopId"`)) as unknown as { title: string; shopId: string }[];
  if (!row) throw new ApiError(409, "store_status_conflict");
  await audit(c, `store_promotion.${status}`, "store_promotion", c.req.param("id"), input);
  const [s] = (await db.execute(sql`SELECT owner_id AS "ownerId" FROM store_shops WHERE id = ${row.shopId}`)) as unknown as { ownerId: string }[];
  const t = status === "approved" ? { fr: "approuvée", en: "approved" } : status === "rejected" ? { fr: "refusée", en: "refused" } : { fr: "arrêtée", en: "stopped" };
  await notify(db, s.ownerId, "store.seller.promotion", { fr: `NOHIVO STORE : promotion ${t.fr}`, en: `NOHIVO STORE: promotion ${t.en}` },
    { fr: [row.title, input.note].filter(Boolean).join(" · "), en: [row.title, input.note].filter(Boolean).join(" · ") }, "/store/vendeur/promotions");
  return c.json({ ok: true });
});
