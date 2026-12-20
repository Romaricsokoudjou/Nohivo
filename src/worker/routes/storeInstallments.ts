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
import { getSetting, setSetting } from "../lib/money";
import { move, walletId, type Executor } from "../lib/wallet";
import { afterStoreOrderCreated, createStoreOrderTx, financeEntry, storeOrderInput } from "./storeOrders";

/**
 * NOHIVO STORE: paiement échelonné (Romaric, 2026-12-14).
 * "Nohivo propose des téléphones iPhone en paiement échelonné, uniquement les iPhone neufs garantis 1 an et 2 ans.
 *  L'administrateur peut régler le nombre de tranches. Mais la première tranche doit être au moins le 1/4 du prix initial.
 *  Un garant qui a une entreprise légale, ou salarié qui place en garantie la déduction sur son salaire au cas échéant."
 *
 * 1. The client asks from the product page: number of instalments (one of those the admin offers), first instalment
 *    (never under 1/4 of the price), delivery address, the guarantor and their documents. Nothing is paid or reserved.
 * 2. NOHIVO checks the guarantor (by phone, documents) and approves or refuses. The price is frozen for 7 days.
 * 3. The client pays the first instalment from the wallet: the order is created and follows the usual delivery.
 * 4. The other instalments are paid from the wallet, one interval apart. Reminders before each date; a missed date puts
 *    the plan in "late" and NOHIVO turns to the guarantor. Nothing is ever taken automatically from anyone.
 * No interest and no fee: the client pays exactly the price of the phone.
 */
export const storeInstallmentRoutes = new Hono<AppEnv>();
export const adminStoreInstallmentRoutes = new Hono<AppEnv>();

type Ctx = Context<AppEnv>;
type PlanStatus = "pending_review" | "approved" | "rejected" | "active" | "late" | "completed" | "cancelled";

export interface InstallmentSettings { enabled: boolean; counts: number[]; intervalDays: number; minFirstBp: number; approvalDays: number }
const DEFAULTS: InstallmentSettings = { enabled: true, counts: [2, 3, 4], intervalDays: 30, minFirstBp: 2500, approvalDays: 7 };
/** The first instalment is never under 1/4 of the price, whatever is saved. */
const MIN_FIRST_BP = 2500;

export async function installmentSettings(db: Executor): Promise<InstallmentSettings> {
  const s = { ...DEFAULTS, ...(await getSetting<Partial<InstallmentSettings>>(db, "store_installments", {})) };
  const counts = [...new Set((s.counts ?? []).map(Number).filter((n) => Number.isInteger(n) && n >= 2 && n <= 24))].sort((a, b) => a - b);
  return { ...s, counts: counts.length ? counts : DEFAULTS.counts, minFirstBp: Math.max(MIN_FIRST_BP, Math.min(9000, Number(s.minFirstBp) || MIN_FIRST_BP)) };
}

const isUuid = (v: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
const FILE_TYPES: Record<string, string> = { "application/pdf": "pdf", "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };
const DOC_KINDS = ["client_id", "guarantor_id", "guarantee_signed", "employment_proof", "payslip", "rccm", "other"] as const;
type DocKind = (typeof DOC_KINDS)[number];
const REQUIRED: Record<"company" | "employee", DocKind[]> = {
  company: ["client_id", "guarantor_id", "guarantee_signed", "rccm"],
  employee: ["client_id", "guarantor_id", "guarantee_signed", "employment_proof"],
};

/** Only new iPhones (confirmed new by NOHIVO) with a 12- or 24-month warranty, on sale in an active shop. */
async function eligibleVariant(db: Executor, variantId: string) {
  const [v] = (await db.execute(sql`SELECT v.id, p.id AS "productId", p.name AS "productName", p.currency_code AS currency,
      store_promo_price(v.price_minor, store_promo_bp(p.id))::float8 AS "priceMinor", (v.stock_on_hand - v.stock_reserved) AS available,
      v.color, v.storage, v.ram, v.size, v.config, s.owner_id AS "ownerId",
      (p.category_code = 'iphone' AND p.brand_code = 'apple' AND p.new_confirmed AND p.warranty_months IN (12, 24)) AS eligible
    FROM store_product_variants v JOIN store_products p ON p.id = v.product_id JOIN store_shops s ON s.id = p.shop_id
    WHERE v.id = ${variantId} AND v.active AND p.status = 'approved' AND s.status = 'active'`)) as unknown as {
    id: string; productId: string; productName: string; currency: string; priceMinor: number; available: number; color: string | null; storage: string | null;
    ram: string | null; size: string | null; config: string | null; ownerId: string; eligible: boolean;
  }[];
  return v ?? null;
}

const variantText = (v: { storage: string | null; ram: string | null; color: string | null; size: string | null; config: string | null }) =>
  [v.storage?.replace("GB", " Go").replace("TB", " To"), v.ram && `${v.ram.replace("GB", " Go")} RAM`, v.color, v.size, v.config].filter(Boolean).join(" · ") || "Standard";

/** Amounts of each instalment: the first chosen by the client, the rest split evenly (the last one takes the rounding). */
export function schedule(price: number, count: number, first: number) {
  const rest = price - first;
  const each = Math.floor(rest / (count - 1));
  const out = [first];
  for (let i = 1; i < count; i++) out.push(i === count - 1 ? rest - each * (count - 2) : each);
  return out;
}

const money = (n: number, cur: string) => (cur === "XAF" || cur === "XOF" ? `${Math.round(n).toLocaleString("fr-FR")} FCFA` : `${n} ${cur}`);
const minFirst = (price: number, bp: number) => Math.ceil((price * bp) / 10000);
const ACTIVE = sql`('pending_review', 'approved', 'active', 'late')`;

async function admins(db: Executor, permission: string) {
  return (await db.execute(sql`SELECT DISTINCT u.id FROM users u JOIN admin_role_permissions p ON p.role_id = u.admin_role_id
    WHERE p.permission = ${permission} AND u.status = 'active'`)) as unknown as { id: string }[];
}

const tellAdmins = async (db: Database, title: string, body: string, link: string) => {
  for (const a of await admins(db, "store.finance")) await notify(db, a.id, "store.installment.admin", { fr: title, en: title }, { fr: body, en: body }, link);
};

/* ------------------------------------------------------------------ */
/* Client                                                              */
/* ------------------------------------------------------------------ */

/** What the product page needs: is this variant sold in instalments, and with which choices. */
storeInstallmentRoutes.get("/offer", async (c) => {
  const q = parseQuery(c, z.object({ variantId: z.string().uuid() }));
  const db = c.var.db;
  const s = await installmentSettings(db);
  const v = await eligibleVariant(db, q.variantId);
  if (!s.enabled || !v || !v.eligible) return c.json({ eligible: false });
  return c.json({
    eligible: true, counts: s.counts, intervalDays: s.intervalDays, minFirstBp: s.minFirstBp, priceMinor: v.priceMinor, currency: v.currency,
    minFirstMinor: minFirst(v.priceMinor, s.minFirstBp), productName: v.productName, variantLabel: variantText(v), available: v.available,
  });
});

const applyInput = z.object({
  variantId: z.string().uuid(),
  count: z.number().int().min(2).max(24),
  firstMinor: z.number().int().positive(),
  delivery: storeOrderInput.omit({ variantId: true, quantity: true }),
  guarantor: z.discriminatedUnion("type", [
    z.object({
      type: z.literal("company"), name: z.string().trim().min(3).max(160), phone: z.string().trim().min(6).max(30), email: z.string().trim().email().max(160).optional(),
      company: z.string().trim().min(2).max(200), rccm: z.string().trim().min(3).max(80), taxId: z.string().trim().max(80).optional(),
      position: z.string().trim().max(160).optional(),
    }),
    z.object({
      type: z.literal("employee"), name: z.string().trim().min(3).max(160), phone: z.string().trim().min(6).max(30), email: z.string().trim().email().max(160).optional(),
      employer: z.string().trim().min(2).max(200), position: z.string().trim().min(2).max(160), salaryDeduction: z.literal(true),
    }),
  ]),
  accepted: z.literal(true),
});

/** The client's request: data as JSON in the "data" field, documents as files named after their kind. Nothing is paid yet. */
storeInstallmentRoutes.post("/", async (c) => {
  const user = requireUser(c);
  const form = await c.req.formData().catch(() => null);
  if (!form) throw new ApiError(422, "validation_failed");
  let raw: unknown;
  try { raw = JSON.parse(String(form.get("data") ?? "")); } catch { throw new ApiError(422, "validation_failed"); }
  const parsed = applyInput.safeParse(raw);
  if (!parsed.success) throw new ApiError(422, "validation_failed");
  const input = parsed.data;
  const files: { kind: DocKind; file: File }[] = [];
  for (const kind of DOC_KINDS) {
    for (const f of form.getAll(kind)) {
      if (typeof f === "string" || f.size === 0) continue;
      if (!FILE_TYPES[f.type]) throw new ApiError(422, "file_type_not_allowed");
      if (f.size > 10 * 1024 * 1024) throw new ApiError(422, "file_too_large");
      files.push({ kind, file: f });
    }
  }
  if (files.length > 10) throw new ApiError(422, "too_many_documents");
  const missing = REQUIRED[input.guarantor.type].filter((k) => !files.some((f) => f.kind === k));
  if (missing.length) throw new ApiError(422, "store_installment_documents_missing");
  const db = c.var.db;
  const s = await installmentSettings(db);
  if (!s.enabled) throw new ApiError(409, "store_installment_closed");
  const v = await eligibleVariant(db, input.variantId);
  if (!v || !v.eligible) throw new ApiError(422, "store_installment_not_eligible");
  if (v.ownerId === user.id) throw new ApiError(422, "store_own_product");
  if (v.available <= 0) throw new ApiError(409, "store_out_of_stock");
  if (!s.counts.includes(input.count)) throw new ApiError(422, "store_installment_count_invalid");
  if (input.firstMinor < minFirst(v.priceMinor, s.minFirstBp) || input.firstMinor >= v.priceMinor) throw new ApiError(422, "store_installment_first_too_low");
  if (schedule(v.priceMinor, input.count, input.firstMinor).some((a) => a <= 0)) throw new ApiError(422, "store_installment_first_too_low");
  const [open] = (await db.execute(sql`SELECT 1 FROM store_installment_plans WHERE client_id = ${user.id} AND status IN ${ACTIVE} LIMIT 1`)) as unknown[];
  if (open) throw new ApiError(409, "store_installment_already_open");
  const g = input.guarantor;
  const [plan] = (await db.execute(sql`INSERT INTO store_installment_plans (client_id, variant_id, product_id, product_name, variant_label, price_minor, currency_code,
      installments_count, first_minor, interval_days, guarantor_type, guarantor_name, guarantor_phone, guarantor_email, guarantor_company, guarantor_rccm,
      guarantor_tax_id, guarantor_employer, guarantor_position, guarantor_salary_deduction, delivery)
    VALUES (${user.id}, ${v.id}, ${v.productId}, ${v.productName}, ${variantText(v)}, ${v.priceMinor}, ${v.currency}, ${input.count}, ${input.firstMinor},
      ${s.intervalDays}, ${g.type}, ${g.name}, ${g.phone}, ${g.email ?? null}, ${g.type === "company" ? g.company : null}, ${g.type === "company" ? g.rccm : null},
      ${g.type === "company" ? g.taxId || null : null}, ${g.type === "employee" ? g.employer : null}, ${g.position || null}, ${g.type === "employee"},
      ${JSON.stringify(input.delivery)}::jsonb)
    RETURNING id, number`)) as unknown as { id: string; number: string }[];
  for (const f of files) {
    const key = `private/store-installments/${plan.id}/${randomToken(16)}.${FILE_TYPES[f.file.type]}`;
    await putObject(c.env, db, key, f.file);
    await db.execute(sql`INSERT INTO store_installment_documents (plan_id, kind, object_key, file_name, content_type, size)
      VALUES (${plan.id}, ${f.kind}, ${key}, ${f.file.name.slice(0, 255) || f.kind}, ${f.file.type}, ${f.file.size})`);
  }
  await notify(db, user.id, "store.installment.received", { fr: "Paiement échelonné : demande reçue", en: "Instalment payment: request received" },
    { fr: `${plan.number} · NOHIVO vérifie votre garant avant de valider.`, en: `${plan.number} · NOHIVO checks your guarantor before approving.` }, `/boutique/echelonne/${plan.id}`);
  await tellAdmins(db, "Paiement échelonné : nouvelle demande", `${plan.number} · ${v.productName} · garant à vérifier`, `/admin/store/echelonne/${plan.id}`);
  return c.json({ id: plan.id, number: plan.number }, 201);
});

const planSelect = sql`pl.id, pl.number, pl.status, pl.product_id AS "productId", pl.product_name AS "productName", pl.variant_label AS "variantLabel",
  pl.price_minor::float8 AS "priceMinor", pl.currency_code AS currency, pl.installments_count AS count, pl.first_minor::float8 AS "firstMinor",
  pl.interval_days AS "intervalDays", pl.guarantor_type AS "guarantorType", pl.guarantor_name AS "guarantorName", pl.guarantor_phone AS "guarantorPhone",
  pl.guarantor_email AS "guarantorEmail", pl.guarantor_company AS "guarantorCompany", pl.guarantor_rccm AS "guarantorRccm", pl.guarantor_tax_id AS "guarantorTaxId",
  pl.guarantor_employer AS "guarantorEmployer", pl.guarantor_position AS "guarantorPosition", pl.guarantor_salary_deduction AS "salaryDeduction",
  pl.delivery, pl.review_note AS "reviewNote", pl.reviewed_at AS "reviewedAt", pl.approved_until AS "approvedUntil", pl.order_id AS "orderId",
  pl.started_at AS "startedAt", pl.completed_at AS "completedAt", pl.cancelled_at AS "cancelledAt", pl.created_at AS "createdAt",
  coalesce((SELECT sum(p.amount_minor) FROM store_installment_payments p WHERE p.plan_id = pl.id AND p.paid_at IS NOT NULL), 0)::float8 AS "paidMinor",
  (SELECT min(p.due_on) FROM store_installment_payments p WHERE p.plan_id = pl.id AND p.paid_at IS NULL) AS "nextDueOn",
  (SELECT ph.object_key FROM store_product_photos ph WHERE ph.product_id = pl.product_id ORDER BY ph.sort_order, ph.created_at LIMIT 1) AS "photoKey"`;

interface PlanRow { id: string; number: string; status: PlanStatus; clientId: string; variantId: string; priceMinor: number; currency: string; count: number; firstMinor: number;
  intervalDays: number; approvedUntil: string | null; orderId: string | null; delivery: Record<string, unknown> }

async function lockPlan(tx: Executor, id: string) {
  if (!isUuid(id)) throw new ApiError(404, "store_installment_not_found");
  const [p] = (await tx.execute(sql`SELECT id, number, status, client_id AS "clientId", variant_id AS "variantId", price_minor::float8 AS "priceMinor",
      currency_code AS currency, installments_count AS count, first_minor::float8 AS "firstMinor", interval_days AS "intervalDays",
      approved_until AS "approvedUntil", order_id AS "orderId", delivery
    FROM store_installment_plans WHERE id = ${id} FOR UPDATE`)) as unknown as PlanRow[];
  if (!p) throw new ApiError(404, "store_installment_not_found");
  return p;
}

async function planDetail(db: Executor, id: string) {
  const [plan] = (await db.execute(sql`SELECT ${planSelect}, pl.client_id AS "clientId" FROM store_installment_plans pl WHERE pl.id = ${id}`)) as unknown as Record<string, unknown>[];
  const payments = await db.execute(sql`SELECT seq, due_on AS "dueOn", amount_minor::float8 AS "amountMinor", paid_at AS "paidAt"
    FROM store_installment_payments WHERE plan_id = ${id} ORDER BY seq`);
  const documents = await db.execute(sql`SELECT id, kind, file_name AS "fileName", content_type AS "contentType", size, created_at AS "createdAt"
    FROM store_installment_documents WHERE plan_id = ${id} ORDER BY created_at`);
  return { plan, payments, documents };
}

storeInstallmentRoutes.get("/", async (c) => {
  const user = requireUser(c);
  const plans = await c.var.db.execute(sql`SELECT ${planSelect} FROM store_installment_plans pl WHERE pl.client_id = ${user.id} ORDER BY pl.created_at DESC LIMIT 50`);
  return c.json({ plans });
});

storeInstallmentRoutes.get("/:id", async (c) => {
  const user = requireUser(c);
  const id = c.req.param("id");
  if (!isUuid(id)) throw new ApiError(404, "store_installment_not_found");
  const d = await planDetail(c.var.db, id);
  if (!d.plan || d.plan.clientId !== user.id) throw new ApiError(404, "store_installment_not_found");
  const [w] = (await c.var.db.execute(sql`SELECT (balance_minor + bonus_minor + commission_minor + place_minor)::float8 AS balance FROM wallets WHERE user_id = ${user.id} AND currency_code = ${d.plan.currency as string}`)) as unknown as { balance: number }[];
  return c.json({ ...d, walletMinor: Number(w?.balance ?? 0) });
});

/** The client pays the first instalment of an approved plan: the order is created and the phone is reserved. */
storeInstallmentRoutes.post("/:id/start", async (c) => {
  const user = requireUser(c);
  const db = c.var.db;
  const res = await db.transaction(async (tx) => {
    const p = await lockPlan(tx, c.req.param("id"));
    if (p.clientId !== user.id) throw new ApiError(404, "store_installment_not_found");
    if (p.status !== "approved") throw new ApiError(409, "store_status_conflict");
    if (p.approvedUntil && new Date(p.approvedUntil).getTime() < Date.now()) throw new ApiError(409, "store_installment_expired");
    const amounts = schedule(p.priceMinor, p.count, p.firstMinor);
    const order = await createStoreOrderTx(tx, user.id, { ...(p.delivery as Omit<z.infer<typeof storeOrderInput>, "variantId" | "quantity">), variantId: p.variantId, quantity: 1 } as z.infer<typeof storeOrderInput>,
      { planId: p.id, unitPriceMinor: p.priceMinor, firstMinor: p.firstMinor, label: `Paiement échelonné ${p.number}, tranche 1/${p.count}` });
    for (let i = 0; i < amounts.length; i++) {
      await tx.execute(sql`INSERT INTO store_installment_payments (plan_id, seq, due_on, amount_minor, paid_at)
        VALUES (${p.id}, ${i + 1}, (current_date + ${i * p.intervalDays}::int), ${amounts[i]}, ${i === 0 ? sql`now()` : null})`);
    }
    await tx.execute(sql`UPDATE store_installment_plans SET status = 'active', order_id = ${order.id}, started_at = now(), updated_at = now() WHERE id = ${p.id}`);
    return { order, plan: p };
  });
  await afterStoreOrderCreated(c.env, db, res.order.id, c.executionCtx);
  return c.json({ orderId: res.order.id, orderNumber: res.order.number });
});

/** The client pays the next instalment (or everything left, with all: true). */
storeInstallmentRoutes.post("/:id/pay", async (c) => {
  const user = requireUser(c);
  const { all } = await parseBody(c, z.object({ all: z.boolean().optional() }));
  const db = c.var.db;
  const res = await db.transaction(async (tx) => {
    const p = await lockPlan(tx, c.req.param("id"));
    if (p.clientId !== user.id) throw new ApiError(404, "store_installment_not_found");
    if (!["active", "late"].includes(p.status) || !p.orderId) throw new ApiError(409, "store_status_conflict");
    const due = (await tx.execute(sql`SELECT id, seq, amount_minor::float8 AS amount FROM store_installment_payments
      WHERE plan_id = ${p.id} AND paid_at IS NULL ORDER BY seq ${all ? sql`` : sql`LIMIT 1`}`)) as unknown as { id: string; seq: number; amount: number }[];
    if (!due.length) throw new ApiError(409, "store_installment_nothing_due");
    const [o] = (await tx.execute(sql`SELECT id, number, shop_id AS "shopId", currency_code AS currency, status FROM store_orders WHERE id = ${p.orderId}`)) as unknown as {
      id: string; number: string; shopId: string; currency: string; status: string }[];
    if (["cancelled", "returned"].includes(o.status)) throw new ApiError(409, "store_status_conflict");
    const wallet = await walletId(tx, user.id, p.currency);
    for (const d of due) {
      const label = `Paiement échelonné ${p.number}, tranche ${d.seq}/${p.count}`;
      await move(tx, wallet, -d.amount, "store_payment", { actorId: user.id, note: `NOHIVO STORE ${o.number} : ${label}` });
      await tx.execute(sql`UPDATE store_installment_payments SET paid_at = now() WHERE id = ${d.id}`);
      await financeEntry(tx, o, "payment_received", d.amount, user.id, label);
    }
    const [left] = (await tx.execute(sql`SELECT count(*)::int AS n, count(*) FILTER (WHERE due_on < current_date)::int AS late
      FROM store_installment_payments WHERE plan_id = ${p.id} AND paid_at IS NULL`)) as unknown as { n: number; late: number }[];
    const status: PlanStatus = left.n === 0 ? "completed" : left.late > 0 ? "late" : "active";
    await tx.execute(sql`UPDATE store_installment_plans SET status = ${status}, completed_at = ${status === "completed" ? sql`now()` : null}, updated_at = now() WHERE id = ${p.id}`);
    return { status, plan: p, paid: due.reduce((t, d) => t + d.amount, 0) };
  });
  if (res.status === "completed") {
    await notify(db, user.id, "store.installment.completed", { fr: "Paiement échelonné terminé", en: "Instalment payment completed" },
      { fr: `${res.plan.number} · Votre téléphone est entièrement payé. Merci.`, en: `${res.plan.number} · Your phone is fully paid. Thank you.` }, `/boutique/echelonne/${res.plan.id}`);
  }
  return c.json({ ok: true, status: res.status, paidMinor: res.paid });
});

/** The client withdraws a request not started yet. */
storeInstallmentRoutes.post("/:id/cancel", async (c) => {
  const user = requireUser(c);
  await c.var.db.transaction(async (tx) => {
    const p = await lockPlan(tx, c.req.param("id"));
    if (p.clientId !== user.id) throw new ApiError(404, "store_installment_not_found");
    if (!["pending_review", "approved"].includes(p.status)) throw new ApiError(409, "store_status_conflict");
    await tx.execute(sql`UPDATE store_installment_plans SET status = 'cancelled', cancelled_at = now(), updated_at = now() WHERE id = ${p.id}`);
  });
  return c.json({ ok: true });
});

async function sendDocument(c: Ctx, planId: string, docId: string, clientId: string | null) {
  if (!isUuid(planId) || !isUuid(docId)) throw new ApiError(404, "not_found");
  const [d] = (await c.var.db.execute(sql`SELECT d.object_key AS key, pl.client_id AS "clientId" FROM store_installment_documents d
    JOIN store_installment_plans pl ON pl.id = d.plan_id WHERE d.id = ${docId} AND d.plan_id = ${planId}`)) as unknown as { key: string; clientId: string }[];
  if (!d || (clientId && d.clientId !== clientId)) throw new ApiError(404, "not_found");
  const object = await getObject(c.env, c.var.db, d.key);
  if (!object) throw new ApiError(404, "not_found");
  return new Response(object.body, { headers: { "Content-Type": object.contentType, "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" } });
}

storeInstallmentRoutes.get("/:id/documents/:docId", async (c) => {
  const user = requireUser(c);
  return sendDocument(c, c.req.param("id"), c.req.param("docId"), user.id);
});

/* ------------------------------------------------------------------ */
/* NOHIVO ADMIN                                                        */
/* ------------------------------------------------------------------ */

adminStoreInstallmentRoutes.get("/settings", async (c) => {
  requirePermission(c, "store.read");
  return c.json({ settings: await installmentSettings(c.var.db), minFirstBp: MIN_FIRST_BP });
});

adminStoreInstallmentRoutes.put("/settings", async (c) => {
  const actor = requirePermission(c, "store.finance");
  const input = await parseBody(c, z.object({
    enabled: z.boolean(), counts: z.array(z.number().int().min(2).max(24)).min(1).max(12), intervalDays: z.number().int().min(7).max(92),
    minFirstBp: z.number().int().min(MIN_FIRST_BP).max(9000), approvalDays: z.number().int().min(1).max(30),
  }));
  await setSetting(c.var.db, "store_installments", { ...input, counts: [...new Set(input.counts)].sort((a, b) => a - b) }, actor.id);
  await audit(c, "store_installments.settings", "platform_setting", null, input);
  return c.json({ settings: await installmentSettings(c.var.db) });
});

adminStoreInstallmentRoutes.get("/", async (c) => {
  requirePermission(c, "store.read");
  const q = parseQuery(c, z.object({ status: z.enum(["pending_review", "approved", "rejected", "active", "late", "completed", "cancelled"]).optional() }));
  const db = c.var.db;
  const plans = await db.execute(sql`SELECT ${planSelect}, u.first_name || ' ' || u.last_name AS "clientName", u.phone AS "clientPhone",
      (SELECT count(*) FROM store_installment_payments p WHERE p.plan_id = pl.id AND p.paid_at IS NULL AND p.due_on < current_date)::int AS "lateCount"
    FROM store_installment_plans pl JOIN users u ON u.id = pl.client_id
    ${q.status ? sql`WHERE pl.status = ${q.status}` : sql``}
    ORDER BY (pl.status = 'late') DESC, (pl.status = 'pending_review') DESC, pl.created_at DESC LIMIT 200`);
  const counts = await db.execute(sql`SELECT status, count(*)::int AS n FROM store_installment_plans GROUP BY status`);
  return c.json({ plans, counts });
});

adminStoreInstallmentRoutes.get("/:id", async (c) => {
  requirePermission(c, "store.read");
  const id = c.req.param("id");
  if (!isUuid(id)) throw new ApiError(404, "store_installment_not_found");
  const d = await planDetail(c.var.db, id);
  if (!d.plan) throw new ApiError(404, "store_installment_not_found");
  const [client] = await c.var.db.execute(sql`SELECT u.id, u.first_name AS "firstName", u.last_name AS "lastName", u.phone, u.email, u.created_at AS "createdAt",
      (SELECT count(*) FROM store_orders o WHERE o.client_id = u.id AND o.status IN ('received', 'closed'))::int AS "ordersReceived",
      (SELECT count(*) FROM store_installment_plans x WHERE x.client_id = u.id AND x.status = 'completed')::int AS "plansCompleted"
    FROM users u WHERE u.id = ${d.plan.clientId as string}`);
  return c.json({ ...d, client });
});

adminStoreInstallmentRoutes.get("/:id/documents/:docId", async (c) => {
  requirePermission(c, "store.read");
  return sendDocument(c, c.req.param("id"), c.req.param("docId"), null);
});

/** NOHIVO approves after checking the guarantor: the client then has a few days to pay the first instalment at this price. */
adminStoreInstallmentRoutes.post("/:id/approve", async (c) => {
  const actor = requirePermission(c, "store.finance");
  const { note } = await parseBody(c, z.object({ note: z.string().trim().max(1000).optional() }));
  const db = c.var.db;
  const s = await installmentSettings(db);
  const p = await db.transaction(async (tx) => {
    const p = await lockPlan(tx, c.req.param("id"));
    if (p.status !== "pending_review") throw new ApiError(409, "store_status_conflict");
    await tx.execute(sql`UPDATE store_installment_plans SET status = 'approved', review_note = ${note || null}, reviewed_by = ${actor.id}, reviewed_at = now(),
      approved_until = now() + make_interval(days => ${s.approvalDays}), updated_at = now() WHERE id = ${p.id}`);
    return p;
  });
  await audit(c, "store_installment.approved", "store_installment_plan", p.id, { note });
  await notify(db, p.clientId, "store.installment.approved", { fr: "Paiement échelonné accepté", en: "Instalment payment approved" },
    { fr: `${p.number} · Payez la première tranche dans les ${s.approvalDays} jours pour lancer la commande.`, en: `${p.number} · Pay the first instalment within ${s.approvalDays} days to place the order.` },
    `/boutique/echelonne/${p.id}`);
  return c.json({ ok: true });
});

adminStoreInstallmentRoutes.post("/:id/reject", async (c) => {
  const actor = requirePermission(c, "store.finance");
  const { reason } = await parseBody(c, z.object({ reason: z.string().trim().min(3).max(1000) }));
  const db = c.var.db;
  const p = await db.transaction(async (tx) => {
    const p = await lockPlan(tx, c.req.param("id"));
    if (!["pending_review", "approved"].includes(p.status)) throw new ApiError(409, "store_status_conflict");
    await tx.execute(sql`UPDATE store_installment_plans SET status = 'rejected', review_note = ${reason}, reviewed_by = ${actor.id}, reviewed_at = now(), updated_at = now()
      WHERE id = ${p.id}`);
    return p;
  });
  await audit(c, "store_installment.rejected", "store_installment_plan", p.id, { reason });
  await notify(db, p.clientId, "store.installment.rejected", { fr: "Paiement échelonné refusé", en: "Instalment payment refused" },
    { fr: `${p.number} · ${reason}`.slice(0, 200), en: `${p.number} · ${reason}`.slice(0, 200) }, `/boutique/echelonne/${p.id}`);
  return c.json({ ok: true });
});

/* ------------------------------------------------------------------ */
/* Every 10 minutes                                                    */
/* ------------------------------------------------------------------ */

/** Reminders 3 days before each date, "late" status and notices (client and NOHIVO) once a date has passed, expired approvals. */
export async function runInstallmentJobs(db: Database) {
  await db.execute(sql`UPDATE store_installment_plans SET status = 'cancelled', cancelled_at = now(), review_note = coalesce(review_note, 'Première tranche non payée à temps'),
    updated_at = now() WHERE status = 'approved' AND approved_until < now()`);
  const soon = (await db.execute(sql`UPDATE store_installment_payments p SET reminded_at = now()
    FROM store_installment_plans pl WHERE pl.id = p.plan_id AND pl.status IN ('active', 'late') AND p.paid_at IS NULL AND p.reminded_at IS NULL
      AND p.due_on <= current_date + 3 AND p.due_on >= current_date
    RETURNING pl.id, pl.number, pl.client_id AS "clientId", pl.installments_count AS count, p.seq, p.due_on AS "dueOn", p.amount_minor::float8 AS amount, pl.currency_code AS currency`)) as unknown as {
    id: string; number: string; clientId: string; count: number; seq: number; dueOn: string; amount: number; currency: string }[];
  for (const r of soon) {
    const day = new Date(r.dueOn).toLocaleDateString("fr-FR");
    await notify(db, r.clientId, "store.installment.reminder", { fr: "Paiement échelonné : tranche à payer", en: "Instalment due soon" },
      { fr: `${r.number} · Tranche ${r.seq}/${r.count} de ${money(r.amount, r.currency)} à payer au plus tard le ${day}.`, en: `${r.number} · Instalment ${r.seq}/${r.count} of ${money(r.amount, r.currency)} due by ${day}.` },
      `/boutique/echelonne/${r.id}`);
  }
  const late = (await db.execute(sql`UPDATE store_installment_payments p SET late_notified_at = now()
    FROM store_installment_plans pl WHERE pl.id = p.plan_id AND pl.status IN ('active', 'late') AND p.paid_at IS NULL AND p.late_notified_at IS NULL AND p.due_on < current_date
    RETURNING pl.id, pl.number, pl.client_id AS "clientId", pl.installments_count AS count, p.seq, pl.guarantor_name AS guarantor`)) as unknown as {
    id: string; number: string; clientId: string; count: number; seq: number; guarantor: string }[];
  if (late.length) await db.execute(sql`UPDATE store_installment_plans pl SET status = 'late', updated_at = now() WHERE pl.status = 'active'
    AND EXISTS (SELECT 1 FROM store_installment_payments p WHERE p.plan_id = pl.id AND p.paid_at IS NULL AND p.due_on < current_date)`);
  for (const r of late) {
    await notify(db, r.clientId, "store.installment.late", { fr: "Paiement échelonné en retard", en: "Instalment overdue" },
      { fr: `${r.number} · La tranche ${r.seq}/${r.count} n'est pas payée. Payez-la depuis votre portefeuille pour éviter que NOHIVO contacte votre garant.`,
        en: `${r.number} · Instalment ${r.seq}/${r.count} is unpaid. Pay it from your wallet so NOHIVO does not have to contact your guarantor.` }, `/boutique/echelonne/${r.id}`);
    await tellAdmins(db, "Paiement échelonné en retard", `${r.number} · tranche ${r.seq}/${r.count} impayée · garant : ${r.guarantor}`, `/admin/store/echelonne/${r.id}`);
  }
  return soon.length + late.length;
}
