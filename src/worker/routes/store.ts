import { Hono, type Context } from "hono";
import { sql } from "drizzle-orm";
import { z } from "zod";
import type { AppEnv } from "../env";
import type { Database } from "../db/client";
import { confirmPayoutDetails } from "../lib/payoutCode";
import { ApiError, parseBody, parseQuery, slugify } from "../lib/http";
import { requirePermission, requireUser } from "../lib/session";
import { randomToken, sha256Hex } from "../lib/crypto";
import { deleteObject, getObject, putObject } from "../lib/storage";
import { notify } from "../lib/notify";
import { sendMail } from "../lib/mailer";
import { audit } from "../lib/audit";
import { getSetting, setSetting } from "../lib/money";
import { DEFAULT_CONTRACT_BODY, DEFAULT_CONTRACT_TITLE, percentText, renderContract } from "../lib/storeContract";

/**
 * NOHIVO STORE, lot 1: sellers' shops.
 *
 * A seller signs in with their NOHIVO account, fills a complete file (identity, company, documents, payout account)
 * and submits it. Signing up never opens the shop: the administration checks the file, can ask for more documents,
 * accepts or refuses it, then sends the commercial contract. The seller reads and signs it electronically; the shop is
 * activated only after that signature and a final validation by the administration.
 *
 * Each shop has its own NOHIVO commission (store_shops.commission_bp, 15 % by default for new shops). Only the
 * administration can change it, with a reason, and every change is kept in store_commission_changes and the audit log.
 * Every status change is kept in store_shop_events and sent to the seller (in-app notification and e-mail).
 */
export const storeRoutes = new Hono<AppEnv>();
export const myStoreRoutes = new Hono<AppEnv>();
export const adminStoreRoutes = new Hono<AppEnv>();

type Ctx = Context<AppEnv>;

export const SHOP_STATUSES = ["draft", "submitted", "pending_review", "incomplete", "under_review", "accepted", "refused",
  "suspended", "contract_pending", "contract_signed", "active"] as const;
export type ShopStatus = (typeof SHOP_STATUSES)[number];
export const SELLER_TYPES = ["physical_shop", "authorized_distributor", "importer", "wholesaler", "company"] as const;
export const DOC_KINDS = ["identity", "rccm", "tax", "activity_proof", "shop_photo", "provenance", "other"] as const;
/** Pieces without which a file cannot be submitted. */
const REQUIRED_DOCS = ["identity", "rccm", "activity_proof", "shop_photo", "provenance"] as const;
const EDITABLE: ShopStatus[] = ["draft", "incomplete"];
const DOC_TYPES: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "application/pdf": "pdf" };
const MAX_DOC = 10 * 1024 * 1024;
const MAX_DOCS = 30;
export const DEFAULT_COMMISSION_BP = 1500;

const STATUS_TEXT: Record<ShopStatus, { fr: string; en: string }> = {
  draft: { fr: "Brouillon", en: "Draft" },
  submitted: { fr: "Dossier soumis", en: "File submitted" },
  pending_review: { fr: "En attente de vérification", en: "Awaiting review" },
  incomplete: { fr: "Documents incomplets", en: "Documents missing" },
  under_review: { fr: "Vérification en cours", en: "Under review" },
  accepted: { fr: "Accepté", en: "Accepted" },
  refused: { fr: "Refusé", en: "Refused" },
  suspended: { fr: "Suspendu", en: "Suspended" },
  contract_pending: { fr: "Contrat à signer", en: "Contract to sign" },
  contract_signed: { fr: "Contrat signé", en: "Contract signed" },
  active: { fr: "Boutique activée", en: "Shop activated" },
};

const defaultCommission = (db: Database) => getSetting<number>(db, "store_default_commission_bp", DEFAULT_COMMISSION_BP);

interface ShopRow {
  id: string;
  code: string;
  ownerId: string;
  status: ShopStatus;
  sellerType: string | null;
  firstName: string | null;
  lastName: string | null;
  phone: string | null;
  email: string | null;
  countryCode: string | null;
  countryName: string | null;
  city: string | null;
  address: string | null;
  companyName: string | null;
  tradeName: string | null;
  slug: string | null;
  rccm: string | null;
  taxId: string | null;
  shopAddress: string | null;
  description: string | null;
  payoutMethod: string | null;
  payoutDetails: Record<string, string>;
  commissionBp: number;
  reviewNote: string | null;
  requestedDocuments: string[];
  submittedAt: string | null;
  reviewedAt: string | null;
  activatedAt: string | null;
  suspendedAt: string | null;
  suspensionReason: string | null;
  sectors: string[];
  restaurantName: string | null;
  restaurantProId: string | null;
  brands: { id: string; sector: string; name: string }[];
  brandsNeeded: string[];
  createdAt: string;
}

const shopSelect = sql`s.id, s.code, s.owner_id AS "ownerId", s.status, s.seller_type AS "sellerType", s.first_name AS "firstName",
  s.last_name AS "lastName", s.phone, s.email, s.country_code AS "countryCode", co.name_fr AS "countryName", s.city, s.address,
  s.company_name AS "companyName", s.trade_name AS "tradeName", s.slug, s.rccm, s.tax_id AS "taxId", s.shop_address AS "shopAddress",
  s.description, s.payout_method AS "payoutMethod", s.payout_details AS "payoutDetails", s.commission_bp AS "commissionBp",
  s.review_note AS "reviewNote", s.requested_documents AS "requestedDocuments", s.submitted_at AS "submittedAt",
  s.reviewed_at AS "reviewedAt", s.activated_at AS "activatedAt", s.suspended_at AS "suspendedAt",
  s.suspension_reason AS "suspensionReason", s.sectors, s.restaurant_name AS "restaurantName",
  s.restaurant_pro_id AS "restaurantProId",
  (SELECT coalesce(json_agg(json_build_object('id', b.id, 'sector', b.sector_code, 'name', b.name) ORDER BY b.created_at), '[]'::json)
    FROM store_shop_brands b WHERE b.shop_id = s.id) AS brands,
  (SELECT coalesce(array_agg(x.code ORDER BY x.sort_order), '{}') FROM store_sectors x WHERE x.needs_brands AND x.code = ANY(s.sectors)) AS "brandsNeeded",
  s.created_at AS "createdAt"`;

async function loadShop(db: Database, id: string) {
  const rows = await db.execute(sql`SELECT ${shopSelect} FROM store_shops s LEFT JOIN countries co ON co.code = s.country_code WHERE s.id = ${id}`);
  return (rows[0] as unknown as ShopRow | undefined) ?? null;
}

async function ownShop(c: Ctx) {
  const user = requireUser(c);
  const rows = await c.var.db.execute(sql`SELECT ${shopSelect} FROM store_shops s LEFT JOIN countries co ON co.code = s.country_code
    WHERE s.owner_id = ${user.id} ORDER BY s.created_at LIMIT 1`);
  return { user, shop: (rows[0] as unknown as ShopRow | undefined) ?? null };
}

async function requireOwnShop(c: Ctx) {
  const { user, shop } = await ownShop(c);
  if (!shop) throw new ApiError(404, "store_shop_not_found");
  return { user, shop };
}

/**
 * Changes the status (only from one of the allowed statuses), records the event and tells the seller.
 * Returns false when the shop was not in an allowed status (nothing changed).
 */
async function moveStatus(c: Ctx, shopId: string, from: ShopStatus[], to: ShopStatus, note: string | null,
  extra: ReturnType<typeof sql> = sql``) {
  const db = c.var.db;
  const rows = await db.execute(sql`UPDATE store_shops s SET status = ${to}, updated_at = now() ${extra}
    FROM (SELECT id, status AS old FROM store_shops WHERE id = ${shopId} FOR UPDATE) prev
    WHERE s.id = prev.id AND prev.old IN ${sql.raw(`(${from.map((f) => `'${f}'`).join(", ")})`)}
    RETURNING prev.old AS "fromStatus", s.owner_id AS "ownerId", s.email, s.trade_name AS "tradeName"`);
  const row = rows[0] as { fromStatus: ShopStatus; ownerId: string; email: string | null; tradeName: string | null } | undefined;
  if (!row) return false;
  await db.execute(sql`INSERT INTO store_shop_events (shop_id, from_status, to_status, actor_id, note)
    VALUES (${shopId}, ${row.fromStatus}, ${to}, ${c.var.user?.id ?? null}, ${note})`);
  await tellSeller(c, row.ownerId, row.email, to, note);
  return true;
}

/** In-app notification and e-mail to the seller about the new status of their shop. */
async function tellSeller(c: Ctx, ownerId: string, shopEmail: string | null, status: ShopStatus, note: string | null) {
  const db = c.var.db;
  const t = STATUS_TEXT[status];
  const title = { fr: `NOHIVO STORE : ${t.fr}`, en: `NOHIVO STORE: ${t.en}` };
  await notify(db, ownerId, `store.shop.${status}`, title, note ? { fr: note, en: note } : null, "/store");
  const [u] = (await db.execute(sql`SELECT email, language, first_name AS "firstName" FROM users WHERE id = ${ownerId}`)) as unknown as
    { email: string | null; language: string; firstName: string }[];
  const to = shopEmail || u?.email;
  if (!to) return;
  const en = u?.language === "en";
  const lines = en
    ? [`Hello ${u?.firstName ?? ""},`, "", `The status of your NOHIVO STORE shop is now: ${t.en}.`, note ? `\n${note}\n` : "", "Open your seller space: https://nohivo.space/store", "", "NOHIVO STORE"]
    : [`Bonjour ${u?.firstName ?? ""},`, "", `Le statut de votre boutique NOHIVO STORE est maintenant : ${t.fr}.`, note ? `\n${note}\n` : "", "Ouvrir votre espace vendeur : https://nohivo.space/store", "", "NOHIVO STORE"];
  // A mail failure never blocks the decision: the in-app notification is already recorded.
  c.executionCtx.waitUntil(sendMail(c.env, { to, subject: en ? title.en : title.fr, text: lines.join("\n") }).catch(() => false));
}

/** What a file still lacks before it can be submitted. */
function missingForSubmit(shop: ShopRow, docKinds: string[]) {
  const missing: string[] = [];
  const need: [keyof ShopRow, string][] = [["sellerType", "sellerType"], ["firstName", "firstName"], ["lastName", "lastName"], ["phone", "phone"],
    ["email", "email"], ["countryCode", "countryCode"], ["city", "city"], ["address", "address"], ["companyName", "companyName"],
    ["tradeName", "tradeName"], ["rccm", "rccm"], ["shopAddress", "shopAddress"], ["payoutMethod", "payoutMethod"]];
  for (const [k, label] of need) if (!shop[k]) missing.push(label);
  const p = shop.payoutDetails ?? {};
  if (shop.payoutMethod === "mobile_money" && (!p.operator || !p.number || !p.holder)) missing.push("payoutDetails");
  if (shop.payoutMethod === "bank" && (!p.bank || !p.account || !p.holder)) missing.push("payoutDetails");
  if (!shop.sectors?.length) missing.push("sectors");
  else if (shop.sectors.includes("restaurant") && !shop.restaurantName) missing.push("restaurantName");
  if ((shop.brandsNeeded ?? []).some((code) => !(shop.brands ?? []).some((b) => b.sector === code))) missing.push("brands");
  for (const d of REQUIRED_DOCS) if (!docKinds.includes(d)) missing.push(`doc:${d}`);
  return missing;
}

async function documentsOf(db: Database, shopId: string) {
  return (await db.execute(sql`SELECT id, kind, file_name AS "fileName", content_type AS "contentType", size_bytes AS "size", status,
    review_note AS "reviewNote", created_at AS "createdAt" FROM store_shop_documents WHERE shop_id = ${shopId} ORDER BY created_at`)) as unknown as
    { id: string; kind: string; fileName: string; contentType: string; size: number; status: string; reviewNote: string | null; createdAt: string }[];
}

async function contractsOf(db: Database, shopId: string) {
  return (await db.execute(sql`SELECT ct.id, ct.status, ct.body, ct.body_sha256 AS "sha256", ct.commission_bp AS "commissionBp", ct.sent_at AS "sentAt",
    ct.signed_at AS "signedAt", ct.signer_name AS "signerName", v.version, v.title
    FROM store_contracts ct JOIN store_contract_versions v ON v.id = ct.version_id
    WHERE ct.shop_id = ${shopId} ORDER BY ct.sent_at DESC`)) as unknown as
    { id: string; status: string; body: string; sha256: string; commissionBp: number; sentAt: string; signedAt: string | null; signerName: string | null; version: number; title: string }[];
}

async function eventsOf(db: Database, shopId: string) {
  return db.execute(sql`SELECT e.id, e.from_status AS "fromStatus", e.to_status AS "toStatus", e.note, e.created_at AS "createdAt",
    trim(coalesce(u.first_name, '') || ' ' || coalesce(u.last_name, '')) AS "actorName"
    FROM store_shop_events e LEFT JOIN users u ON u.id = e.actor_id WHERE e.shop_id = ${shopId} ORDER BY e.created_at DESC`);
}

/* ------------------------------------------------------------------ */
/* Public                                                              */
/* ------------------------------------------------------------------ */

storeRoutes.get("/meta", async (c) => {
  return c.json({ sellerTypes: SELLER_TYPES, docKinds: DOC_KINDS, requiredDocs: REQUIRED_DOCS, statuses: SHOP_STATUSES,
    defaultCommissionBp: await defaultCommission(c.var.db) });
});

/* ------------------------------------------------------------------ */
/* Supplier categories (sectors)                                       */
/* ------------------------------------------------------------------ */

/** Under 18 by the date of birth on the account (unknown date: not known as a minor). */
async function knownMinor(db: Database, userId: string) {
  const rows = await db.execute(sql`SELECT 1 FROM users WHERE id = ${userId} AND birth_date IS NOT NULL
    AND birth_date > (current_date - interval '18 years')`);
  return rows.length > 0;
}

interface SectorRow { code: string; nameFr: string; nameEn: string; adult: boolean; restaurant: boolean; needsBrands: boolean }

async function sectorsFor(db: Database, userId: string) {
  // The adult category is never offered to an account known to be under 18.
  const minor = await knownMinor(db, userId);
  // Restaurant comes last: it is the one category that is not a kind of product.
  return (await db.execute(sql`SELECT code, name_fr AS "nameFr", name_en AS "nameEn", adult, restaurant, needs_brands AS "needsBrands"
    FROM store_sectors WHERE active AND app = 'store' ${minor ? sql`AND NOT adult` : sql``} ORDER BY restaurant, sort_order, name_fr`)) as unknown as SectorRow[];
}

/** The categories a supplier can choose (one or more). */
myStoreRoutes.get("/sectors", async (c) => {
  const user = requireUser(c);
  return c.json({ sectors: await sectorsFor(c.var.db, user.id) });
});

/** Restaurants already on NOHIVO, to pick one instead of typing its name. */
myStoreRoutes.get("/restaurants", async (c) => {
  requireUser(c);
  const { q } = parseQuery(c, z.object({ q: z.string().trim().max(80).optional() }));
  const like = q ? `%${q.replace(/[\\%_]/g, (m) => `\\${m}`)}%` : null;
  const rows = await c.var.db.execute(sql`SELECT pp.id, pp.display_name AS name, ci.name AS city
    FROM pro_profiles pp JOIN users u ON u.id = pp.user_id LEFT JOIN cities ci ON ci.id = pp.city_id
    WHERE pp.kind = 'restaurant' AND pp.published AND u.status = 'active'
      ${like ? sql`AND unaccent(pp.display_name) ILIKE unaccent(${like})` : sql``}
    ORDER BY pp.display_name LIMIT 30`);
  return c.json({ restaurants: rows });
});

const sectorsSchema = z.object({
  sectors: z.array(z.string().trim().min(1).max(40)).min(1).max(30),
  restaurantName: z.string().trim().max(160).optional().transform((v) => (v ? v : null)),
  restaurantProId: z.string().uuid().nullable().optional(),
});

const MAX_BRANDS = 50;

/** Adds one brand the supplier sells in a category that needs brands (one brand per addition). */
myStoreRoutes.post("/brands", async (c) => {
  const { user, shop } = await requireOwnShop(c);
  const input = await parseBody(c, z.object({ sector: z.string().trim().min(1).max(40), name: z.string().trim().min(2).max(80) }));
  const db = c.var.db;
  const sector = (await sectorsFor(db, user.id)).find((s) => s.code === input.sector && s.needsBrands);
  if (!sector) throw new ApiError(422, "store_sector_invalid");
  const name = input.name.replace(/\s+/g, " ");
  if ((shop.brands ?? []).length >= MAX_BRANDS) throw new ApiError(422, "store_too_many_brands");
  if ((shop.brands ?? []).some((b) => b.sector === sector.code && b.name.toLowerCase() === name.toLowerCase())) {
    throw new ApiError(409, "store_brand_exists");
  }
  const [row] = (await db.execute(sql`INSERT INTO store_shop_brands (shop_id, sector_code, name) VALUES (${shop.id}, ${sector.code}, ${name})
    ON CONFLICT DO NOTHING RETURNING id`)) as unknown as { id: string }[];
  if (!row) throw new ApiError(409, "store_brand_exists");
  await db.execute(sql`INSERT INTO store_shop_events (shop_id, from_status, to_status, actor_id, note)
    VALUES (${shop.id}, ${shop.status}, ${shop.status}, ${user.id}, ${`Marque ajoutée (${sector.nameFr}) : ${name}`})`);
  return c.json({ id: row.id }, 201);
});

myStoreRoutes.delete("/brands/:id", async (c) => {
  const { user, shop } = await requireOwnShop(c);
  if (!z.string().uuid().safeParse(c.req.param("id")).success) throw new ApiError(404, "store_brand_not_found");
  const rows = await c.var.db.execute<{ name: string }>(sql`DELETE FROM store_shop_brands WHERE id = ${c.req.param("id")} AND shop_id = ${shop.id}
    RETURNING name`);
  if (!rows[0]) throw new ApiError(404, "store_brand_not_found");
  await c.var.db.execute(sql`INSERT INTO store_shop_events (shop_id, from_status, to_status, actor_id, note)
    VALUES (${shop.id}, ${shop.status}, ${shop.status}, ${user.id}, ${`Marque retirée : ${rows[0].name}`})`);
  return c.json({ ok: true });
});

/** Saves the supplier's categories. They can be changed at any time; each change is logged on the file. */
myStoreRoutes.put("/sectors", async (c) => {
  const { user, shop } = await requireOwnShop(c);
  const input = await parseBody(c, sectorsSchema);
  const db = c.var.db;
  const allowed = await sectorsFor(db, user.id);
  const codes = [...new Set(input.sectors)];
  const chosen = codes.map((code) => allowed.find((s) => s.code === code));
  if (chosen.some((s) => !s)) throw new ApiError(422, "store_sector_invalid");
  // Categories that need brands (electric motorbikes): at least one brand added before saving.
  const withoutBrands = chosen.filter((s) => s!.needsBrands && !(shop.brands ?? []).some((b) => b.sector === s!.code));
  if (withoutBrands.length) throw new ApiError(422, "store_brands_required");
  let restaurantName: string | null = null;
  let restaurantProId: string | null = null;
  if (chosen.some((s) => s!.restaurant)) {
    if (input.restaurantProId) {
      const [pro] = (await db.execute(sql`SELECT pp.id, pp.display_name AS name FROM pro_profiles pp JOIN users u ON u.id = pp.user_id
        WHERE pp.id = ${input.restaurantProId} AND pp.kind = 'restaurant' AND pp.published AND u.status = 'active'`)) as unknown as { id: string; name: string }[];
      if (!pro) throw new ApiError(422, "store_restaurant_invalid");
      restaurantName = pro.name;
      restaurantProId = pro.id;
    } else {
      if (!input.restaurantName || input.restaurantName.length < 2) throw new ApiError(422, "store_restaurant_name_required");
      restaurantName = input.restaurantName;
    }
  }
  await db.execute(sql`UPDATE store_shops SET sectors = ${sql`ARRAY[${sql.join(codes.map((v) => sql`${v}`), sql`, `)}]::text[]`},
    restaurant_name = ${restaurantName}, restaurant_pro_id = ${restaurantProId}, updated_at = now() WHERE id = ${shop.id}`);
  const before = [...(shop.sectors ?? [])].sort().join(",");
  if (before !== [...codes].sort().join(",") || (shop.restaurantName ?? null) !== restaurantName) {
    const names = chosen.map((s) => s!.nameFr).join(", ");
    const note = `Catégories : ${names}${restaurantName ? ` (restaurant : ${restaurantName})` : ""}`.slice(0, 1000);
    await db.execute(sql`INSERT INTO store_shop_events (shop_id, from_status, to_status, actor_id, note)
      VALUES (${shop.id}, ${shop.status}, ${shop.status}, ${user.id}, ${note})`);
  }
  return c.json({ ok: true });
});

/* ------------------------------------------------------------------ */
/* Seller space                                                        */
/* ------------------------------------------------------------------ */

myStoreRoutes.get("/", async (c) => {
  const { user, shop } = await ownShop(c);
  if (!shop) {
    return c.json({ shop: null, prefill: { firstName: user.firstName, lastName: user.lastName, phone: user.phone, email: user.email, countryCode: user.countryCode } });
  }
  const db = c.var.db;
  const [documents, contracts, events] = await Promise.all([documentsOf(db, shop.id), contractsOf(db, shop.id), eventsOf(db, shop.id)]);
  return c.json({ shop, documents, contracts, events, missing: missingForSubmit(shop, documents.map((d) => d.kind)) });
});

/** Opens a draft shop for the signed-in account (one shop per account). */
myStoreRoutes.post("/", async (c) => {
  const { user, shop } = await ownShop(c);
  if (shop) return c.json({ id: shop.id });
  const db = c.var.db;
  const bp = await defaultCommission(db);
  const [row] = (await db.execute(sql`INSERT INTO store_shops (owner_id, first_name, last_name, phone, email, country_code, commission_bp)
    VALUES (${user.id}, ${user.firstName}, ${user.lastName}, ${user.phone}, ${user.email}, ${user.countryCode}, ${bp}) RETURNING id`)) as unknown as { id: string }[];
  await db.execute(sql`INSERT INTO store_shop_events (shop_id, from_status, to_status, actor_id, note) VALUES (${row.id}, NULL, 'draft', ${user.id}, NULL)`);
  await db.execute(sql`INSERT INTO store_commission_changes (shop_id, old_bp, new_bp, reason, actor_id)
    VALUES (${row.id}, NULL, ${bp}, 'Taux par défaut des nouvelles boutiques', NULL)`);
  return c.json({ id: row.id }, 201);
});

const optText = (max: number) => z.string().trim().max(max).optional().transform((v) => (v ? v : null));

const applicationSchema = z.object({
  sellerType: z.enum(SELLER_TYPES).nullable().optional(),
  firstName: optText(80),
  lastName: optText(80),
  phone: optText(30),
  email: z.union([z.literal(""), z.string().trim().email().max(254)]).optional().transform((v) => (v ? v : null)),
  countryCode: z.string().length(2).nullable().optional(),
  city: optText(120),
  address: optText(255),
  companyName: optText(160),
  tradeName: optText(120),
  rccm: optText(80),
  taxId: optText(80),
  shopAddress: optText(255),
  description: optText(2000),
  payoutMethod: z.enum(["mobile_money", "bank"]).nullable().optional(),
  payoutDetails: z.record(z.string(), z.string().trim().max(120)).optional(),
  payoutCode: z.string().trim().regex(/^\d{6}$/).optional(),
});

/** Saves the file (only while it is a draft or documents were asked for). */
myStoreRoutes.put("/application", async (c) => {
  const { user, shop } = await requireOwnShop(c);
  if (!EDITABLE.includes(shop.status)) throw new ApiError(409, "store_shop_locked");
  const input = await parseBody(c, applicationSchema);
  const db = c.var.db;
  if (input.countryCode) {
    const ok = await db.execute(sql`SELECT 1 FROM countries WHERE code = ${input.countryCode} AND active`);
    if (!ok.length) throw new ApiError(422, "country_invalid");
  }
  const allowedKeys = input.payoutMethod === "bank" ? ["bank", "account", "holder", "iban", "swift"] : ["operator", "number", "holder"];
  const payout = Object.fromEntries(Object.entries(input.payoutDetails ?? {}).filter(([k, v]) => allowedKeys.includes(k) && v));
  // New or changed bank / Mobile Money details are saved only once confirmed by the code sent by e-mail.
  const same = (a: Record<string, string>, b: Record<string, string>) =>
    Object.keys({ ...a, ...b }).every((k) => (a[k] ?? "").trim() === (b[k] ?? "").trim());
  if (Object.keys(payout).length && ((input.payoutMethod ?? null) !== shop.payoutMethod || !same(payout, shop.payoutDetails ?? {}))) {
    const pending = await confirmPayoutDetails(c, user, { method: input.payoutMethod ?? "", ...payout }, input.payoutCode);
    if (pending) return c.json(pending, 202);
  }
  // A slug that reads well in links: trade name, then the shop code if that name is already taken.
  let slug = shop.slug;
  if (input.tradeName) {
    const base = slugify(input.tradeName).slice(0, 100) || shop.code.toLowerCase();
    const taken = await db.execute(sql`SELECT 1 FROM store_shops WHERE slug = ${base} AND id <> ${shop.id}`);
    slug = taken.length ? `${base}-${shop.code.toLowerCase()}` : base;
  }
  await db.execute(sql`UPDATE store_shops SET seller_type = ${input.sellerType ?? null}, first_name = ${input.firstName}, last_name = ${input.lastName},
    phone = ${input.phone}, email = ${input.email}, country_code = ${input.countryCode ?? null}, city = ${input.city}, address = ${input.address},
    company_name = ${input.companyName}, trade_name = ${input.tradeName}, slug = ${slug}, rccm = ${input.rccm}, tax_id = ${input.taxId},
    shop_address = ${input.shopAddress}, description = ${input.description}, payout_method = ${input.payoutMethod ?? null},
    payout_details = ${JSON.stringify(payout)}::jsonb, updated_at = now()
    WHERE id = ${shop.id}`);
  return c.json({ ok: true });
});

myStoreRoutes.post("/documents", async (c) => {
  const { shop } = await requireOwnShop(c);
  if (!EDITABLE.includes(shop.status)) throw new ApiError(409, "store_shop_locked");
  const form = await c.req.formData().catch(() => null);
  const file = form?.get("file");
  if (!file || typeof file === "string") throw new ApiError(422, "file_required");
  const ext = DOC_TYPES[file.type];
  if (!ext) throw new ApiError(422, "file_type_not_allowed");
  if (file.size > MAX_DOC) throw new ApiError(422, "file_too_large");
  const kind = z.enum(DOC_KINDS).safeParse(form!.get("kind"));
  if (!kind.success) throw new ApiError(422, "document_kind_invalid");
  const db = c.var.db;
  const [count] = (await db.execute(sql`SELECT count(*)::int AS n FROM store_shop_documents WHERE shop_id = ${shop.id}`)) as unknown as { n: number }[];
  if (count.n >= MAX_DOCS) throw new ApiError(422, "too_many_documents");
  const key = `private/store/${shop.id}/${randomToken(16)}.${ext}`;
  await putObject(c.env, db, key, file);
  const [doc] = (await db.execute(sql`INSERT INTO store_shop_documents (shop_id, kind, object_key, file_name, content_type, size_bytes)
    VALUES (${shop.id}, ${kind.data}, ${key}, ${file.name.slice(0, 200) || "document"}, ${file.type}, ${file.size}) RETURNING id`)) as unknown as { id: string }[];
  return c.json({ id: doc.id }, 201);
});

myStoreRoutes.delete("/documents/:id", async (c) => {
  const { shop } = await requireOwnShop(c);
  if (!EDITABLE.includes(shop.status)) throw new ApiError(409, "store_shop_locked");
  const rows = await c.var.db.execute<{ key: string }>(sql`DELETE FROM store_shop_documents WHERE id = ${c.req.param("id")} AND shop_id = ${shop.id}
    AND status <> 'approved' RETURNING object_key AS key`);
  if (!rows[0]) throw new ApiError(404, "document_not_found");
  await deleteObject(c.env, c.var.db, rows[0].key).catch(() => undefined);
  return c.json({ ok: true });
});

/** The seller can open their own documents again. */
myStoreRoutes.get("/documents/:id/file", async (c) => {
  const { shop } = await requireOwnShop(c);
  const rows = await c.var.db.execute<{ key: string; name: string }>(sql`SELECT object_key AS key, file_name AS name FROM store_shop_documents
    WHERE id = ${c.req.param("id")} AND shop_id = ${shop.id}`);
  return streamDoc(c, rows[0]);
});

async function streamDoc(c: Ctx, doc: { key: string; name: string } | undefined) {
  if (!doc) throw new ApiError(404, "document_not_found");
  const object = await getObject(c.env, c.var.db, doc.key);
  if (!object) throw new ApiError(404, "file_missing");
  return new Response(object.body, {
    headers: {
      "Content-Type": object.contentType,
      "Cache-Control": "private, no-store",
      "Content-Disposition": `inline; filename="${doc.name.replace(/["\r\n]/g, "")}"`,
      "X-Content-Type-Options": "nosniff",
    },
  });
}

myStoreRoutes.post("/submit", async (c) => {
  const { shop } = await requireOwnShop(c);
  if (!EDITABLE.includes(shop.status)) throw new ApiError(409, "store_shop_locked");
  const docs = await documentsOf(c.var.db, shop.id);
  const missing = missingForSubmit(shop, docs.map((d) => d.kind));
  if (missing.length) return c.json({ error: "store_file_incomplete", missing }, 422);
  // First submission: "File submitted". After documents were asked for: "Awaiting review" again.
  const to: ShopStatus = shop.status === "draft" ? "submitted" : "pending_review";
  const ok = await moveStatus(c, shop.id, EDITABLE, to, null, sql`, submitted_at = now(), requested_documents = '[]'::jsonb`);
  if (!ok) throw new ApiError(409, "store_shop_locked");
  // The sellers team is told that a file waits.
  const admins = await c.var.db.execute<{ id: string }>(sql`SELECT DISTINCT u.id FROM users u JOIN admin_role_permissions p ON p.role_id = u.admin_role_id
    WHERE p.permission = 'store.sellers' AND u.status = 'active'`);
  for (const a of admins) {
    await notify(c.var.db, a.id, "store.admin.file_submitted", { fr: "NOHIVO STORE : dossier vendeur à vérifier", en: "NOHIVO STORE: seller file to review" },
      { fr: shop.tradeName ?? shop.code, en: shop.tradeName ?? shop.code }, `/admin/store/${shop.id}`);
  }
  return c.json({ ok: true, status: to });
});

/** Electronic signature of the contract that waits: typed full name, explicit acceptance, date, IP and browser kept. */
myStoreRoutes.post("/contract/sign", async (c) => {
  const { user, shop } = await requireOwnShop(c);
  const { contractId, signerName, accept } = await parseBody(c, z.object({
    contractId: z.string().uuid(), signerName: z.string().trim().min(3).max(160), accept: z.literal(true),
  }));
  const db = c.var.db;
  const expected = `${shop.firstName ?? ""} ${shop.lastName ?? ""}`.trim().toLowerCase().replace(/\s+/g, " ");
  if (expected && signerName.toLowerCase().replace(/\s+/g, " ") !== expected) throw new ApiError(422, "store_signer_name_mismatch");
  void accept;
  const ip = c.req.header("cf-connecting-ip") ?? null;
  const ua = (c.req.header("user-agent") ?? "").slice(0, 500);
  const rows = await db.execute(sql`UPDATE store_contracts SET status = 'signed', signed_at = now(), signer_name = ${signerName}, signer_ip = ${ip},
    signer_user_agent = ${ua} WHERE id = ${contractId} AND shop_id = ${shop.id} AND status = 'sent' RETURNING id`);
  if (!rows[0]) throw new ApiError(409, "store_contract_not_pending");
  await db.execute(sql`INSERT INTO store_shop_events (shop_id, from_status, to_status, actor_id, note)
    VALUES (${shop.id}, ${shop.status}, ${shop.status === "contract_pending" ? "contract_signed" : shop.status}, ${user.id}, 'Contrat signé électroniquement')`);
  // A first contract moves the shop to "Contract signed" (the administration then activates it). An amendment signed by
  // an active shop leaves it active.
  if (shop.status === "contract_pending") {
    await db.execute(sql`UPDATE store_shops SET status = 'contract_signed', updated_at = now() WHERE id = ${shop.id} AND status = 'contract_pending'`);
    await tellSeller(c, shop.ownerId, shop.email, "contract_signed", null);
  }
  const admins = await db.execute<{ id: string }>(sql`SELECT DISTINCT u.id FROM users u JOIN admin_role_permissions p ON p.role_id = u.admin_role_id
    WHERE p.permission = 'store.sellers' AND u.status = 'active'`);
  for (const a of admins) {
    await notify(db, a.id, "store.admin.contract_signed", { fr: "NOHIVO STORE : contrat signé", en: "NOHIVO STORE: contract signed" },
      { fr: shop.tradeName ?? shop.code, en: shop.tradeName ?? shop.code }, `/admin/store/${shop.id}`);
  }
  return c.json({ ok: true });
});

/* ------------------------------------------------------------------ */
/* Administration                                                      */
/* ------------------------------------------------------------------ */

adminStoreRoutes.use(async (c, next) => {
  requirePermission(c, "store.read");
  await next();
});

adminStoreRoutes.get("/shops", async (c) => {
  const { status, q } = parseQuery(c, z.object({ status: z.string().optional(), q: z.string().trim().max(80).optional() }));
  const groups: Record<string, ShopStatus[]> = {
    todo: ["submitted", "pending_review", "under_review", "contract_signed"],
    waiting: ["incomplete", "accepted", "contract_pending"],
    active: ["active"],
    suspended: ["suspended"],
    refused: ["refused"],
    draft: ["draft"],
  };
  const list = groups[status ?? "todo"] ?? groups.todo;
  const like = q ? `%${q}%` : null;
  const rows = await c.var.db.execute(sql`SELECT s.id, s.code, s.status, s.trade_name AS "tradeName", s.company_name AS "companyName",
      s.seller_type AS "sellerType", s.city, co.name_fr AS "countryName", s.commission_bp AS "commissionBp", s.submitted_at AS "submittedAt",
      s.updated_at AS "updatedAt", trim(coalesce(s.first_name, '') || ' ' || coalesce(s.last_name, '')) AS "responsible",
      (SELECT count(*)::int FROM store_shop_documents d WHERE d.shop_id = s.id) AS documents
    FROM store_shops s LEFT JOIN countries co ON co.code = s.country_code
    WHERE s.status IN ${sql.raw(`(${list.map((x) => `'${x}'`).join(", ")})`)}
      AND (${like}::text IS NULL OR s.trade_name ILIKE ${like} OR s.company_name ILIKE ${like} OR s.code ILIKE ${like})
    ORDER BY s.submitted_at NULLS LAST, s.created_at DESC LIMIT 200`);
  const counts = await c.var.db.execute(sql`SELECT status, count(*)::int AS n FROM store_shops GROUP BY status`);
  return c.json({ shops: rows, counts });
});

adminStoreRoutes.get("/shops/:id", async (c) => {
  const db = c.var.db;
  const shop = await loadShop(db, c.req.param("id"));
  if (!shop) throw new ApiError(404, "store_shop_not_found");
  const user = c.var.user!;
  // Payout numbers are shown to the finance team and the sellers team only.
  const canSeePayout = user.permissions.includes("store.finance") || user.permissions.includes("store.sellers");
  const [documents, contracts, events, commissionLog, owner] = await Promise.all([
    documentsOf(db, shop.id), contractsOf(db, shop.id), eventsOf(db, shop.id),
    db.execute(sql`SELECT cc.id, cc.old_bp AS "oldBp", cc.new_bp AS "newBp", cc.reason, cc.created_at AS "createdAt",
      trim(coalesce(u.first_name, '') || ' ' || coalesce(u.last_name, '')) AS "actorName"
      FROM store_commission_changes cc LEFT JOIN users u ON u.id = cc.actor_id WHERE cc.shop_id = ${shop.id} ORDER BY cc.created_at DESC`),
    db.execute(sql`SELECT u.member_id AS "memberId", u.email, u.phone, u.status FROM users u WHERE u.id = ${shop.ownerId}`),
  ]);
  return c.json({
    shop: canSeePayout ? shop : { ...shop, payoutDetails: {} },
    owner: owner[0] ?? null, documents, contracts, events, commissionLog,
    missing: missingForSubmit(shop, documents.map((d) => d.kind)),
  });
});

adminStoreRoutes.get("/documents/:id/file", async (c) => {
  requirePermission(c, "store.sellers");
  const rows = await c.var.db.execute<{ key: string; name: string; id: string }>(sql`SELECT id, object_key AS key, file_name AS name
    FROM store_shop_documents WHERE id = ${c.req.param("id")}`);
  if (rows[0]) await audit(c, "store_document.viewed", "store_shop_document", rows[0].id);
  return streamDoc(c, rows[0]);
});

adminStoreRoutes.post("/documents/:id/review", async (c) => {
  const actor = requirePermission(c, "store.sellers");
  const { status, note } = await parseBody(c, z.object({ status: z.enum(["approved", "rejected"]), note: z.string().trim().max(500).optional() }));
  const rows = await c.var.db.execute(sql`UPDATE store_shop_documents SET status = ${status}, review_note = ${note ?? null}, reviewed_by = ${actor.id},
    reviewed_at = now() WHERE id = ${c.req.param("id")} RETURNING shop_id AS "shopId"`);
  if (!rows[0]) throw new ApiError(404, "document_not_found");
  await audit(c, `store_document.${status}`, "store_shop_document", c.req.param("id"), { note });
  return c.json({ ok: true });
});

const decisionSchema = z.object({
  action: z.enum(["start_review", "request_documents", "accept", "refuse", "activate", "suspend", "reactivate"]),
  note: z.string().trim().max(2000).optional(),
  documents: z.array(z.enum(DOC_KINDS)).max(DOC_KINDS.length).optional(),
  /** Commission of the shop, set at acceptance (percent, e.g. 15 or 12.5). */
  commissionPercent: z.number().min(0).max(100).optional(),
});

adminStoreRoutes.post("/shops/:id/decision", async (c) => {
  const actor = requirePermission(c, "store.sellers");
  const id = c.req.param("id");
  const input = await parseBody(c, decisionSchema);
  const db = c.var.db;
  const shop = await loadShop(db, id);
  if (!shop) throw new ApiError(404, "store_shop_not_found");
  const note = input.note || null;
  let ok = false;
  switch (input.action) {
    case "start_review":
      ok = await moveStatus(c, id, ["submitted", "pending_review"], "under_review", note, sql`, reviewed_by = ${actor.id}`);
      break;
    case "request_documents": {
      if (!note && !input.documents?.length) throw new ApiError(422, "store_note_required");
      ok = await moveStatus(c, id, ["submitted", "pending_review", "under_review"], "incomplete", note,
        sql`, requested_documents = ${JSON.stringify(input.documents ?? [])}::jsonb, review_note = ${note}, reviewed_by = ${actor.id}, reviewed_at = now()`);
      break;
    }
    case "accept": {
      if (input.commissionPercent !== undefined) {
        requirePermission(c, "store.finance");
        await changeCommission(c, shop, Math.round(input.commissionPercent * 100), "Taux fixé à l'acceptation du dossier");
      }
      ok = await moveStatus(c, id, ["submitted", "pending_review", "under_review"], "accepted", note,
        sql`, review_note = ${note}, reviewed_by = ${actor.id}, reviewed_at = now()`);
      break;
    }
    case "refuse":
      if (!note) throw new ApiError(422, "store_note_required");
      ok = await moveStatus(c, id, ["submitted", "pending_review", "under_review", "incomplete", "accepted", "contract_pending"], "refused", note,
        sql`, review_note = ${note}, reviewed_by = ${actor.id}, reviewed_at = now()`);
      if (ok) await db.execute(sql`UPDATE store_contracts SET status = 'void', voided_at = now() WHERE shop_id = ${id} AND status = 'sent'`);
      break;
    case "activate":
      // Final validation: the shop opens only once the contract is signed.
      ok = await moveStatus(c, id, ["contract_signed"], "active", note, sql`, activated_at = now(), reviewed_by = ${actor.id}, reviewed_at = now()`);
      break;
    case "suspend":
      if (!note) throw new ApiError(422, "store_note_required");
      ok = await moveStatus(c, id, ["active", "contract_signed", "contract_pending", "accepted"], "suspended", note,
        sql`, suspended_at = now(), suspension_reason = ${note}`);
      break;
    case "reactivate": {
      // Back to "active" when a signed contract exists; otherwise back to "accepted" to send the contract.
      const signed = await db.execute(sql`SELECT 1 FROM store_contracts WHERE shop_id = ${id} AND status = 'signed' LIMIT 1`);
      ok = await moveStatus(c, id, ["suspended"], signed.length ? "active" : "accepted", note, sql`, suspended_at = NULL, suspension_reason = NULL`);
      break;
    }
  }
  if (!ok) throw new ApiError(409, "store_status_conflict");
  await audit(c, `store_shop.${input.action}`, "store_shop", id, { note, documents: input.documents });
  return c.json({ ok: true });
});

/** Records a new commission for a shop: journal, audit log and notice to the seller. */
async function changeCommission(c: Ctx, shop: ShopRow, newBp: number, reason: string) {
  if (!Number.isInteger(newBp) || newBp < 0 || newBp > 10000) throw new ApiError(422, "store_commission_invalid");
  if (newBp === shop.commissionBp) return false;
  const db = c.var.db;
  await db.execute(sql`UPDATE store_shops SET commission_bp = ${newBp}, updated_at = now() WHERE id = ${shop.id}`);
  await db.execute(sql`INSERT INTO store_commission_changes (shop_id, old_bp, new_bp, reason, actor_id)
    VALUES (${shop.id}, ${shop.commissionBp}, ${newBp}, ${reason}, ${c.var.user!.id})`);
  await audit(c, "store_shop.commission_changed", "store_shop", shop.id, { oldBp: shop.commissionBp, newBp, reason });
  const p = percentText(newBp);
  await notify(db, shop.ownerId, "store.shop.commission", { fr: `NOHIVO STORE : commission de ${p} %`, en: `NOHIVO STORE: ${p} % commission` },
    { fr: `La commission NOHIVO de votre boutique est maintenant de ${p} %.`, en: `The NOHIVO commission of your shop is now ${p} %.` }, "/store");
  // A contract that waits for signature still shows the old rate: it is withdrawn, to be sent again with the new rate.
  const voided = await db.execute(sql`UPDATE store_contracts SET status = 'void', voided_at = now() WHERE shop_id = ${shop.id} AND status = 'sent' RETURNING id`);
  if (voided.length && shop.status === "contract_pending") {
    await moveStatus(c, shop.id, ["contract_pending"], "accepted", "Contrat à renvoyer avec la nouvelle commission");
  }
  return true;
}

adminStoreRoutes.put("/shops/:id/commission", async (c) => {
  requirePermission(c, "store.finance");
  const { percent, reason } = await parseBody(c, z.object({ percent: z.number().min(0).max(100), reason: z.string().trim().min(3).max(500) }));
  const shop = await loadShop(c.var.db, c.req.param("id"));
  if (!shop) throw new ApiError(404, "store_shop_not_found");
  const changed = await changeCommission(c, shop, Math.round(percent * 100), reason);
  return c.json({ ok: true, changed });
});

async function activeContractVersion(db: Database, actorId: string | null) {
  const [row] = (await db.execute(sql`SELECT id, version, title, body FROM store_contract_versions WHERE active LIMIT 1`)) as unknown as
    { id: string; version: number; title: string; body: string }[];
  if (row) return row;
  const [created] = (await db.execute(sql`INSERT INTO store_contract_versions (version, title, body, active, created_by)
    VALUES (1, ${DEFAULT_CONTRACT_TITLE}, ${DEFAULT_CONTRACT_BODY}, true, ${actorId}) ON CONFLICT DO NOTHING RETURNING id, version, title, body`)) as unknown as
    { id: string; version: number; title: string; body: string }[];
  if (created) return created;
  const [again] = (await db.execute(sql`SELECT id, version, title, body FROM store_contract_versions WHERE active LIMIT 1`)) as unknown as
    { id: string; version: number; title: string; body: string }[];
  return again;
}

/** Sends the contract filled with the shop's identity and commission. Also used for an amendment of an active shop. */
adminStoreRoutes.post("/shops/:id/contract", async (c) => {
  const actor = requirePermission(c, "store.sellers");
  const db = c.var.db;
  const shop = await loadShop(db, c.req.param("id"));
  if (!shop) throw new ApiError(404, "store_shop_not_found");
  if (!["accepted", "active", "contract_signed"].includes(shop.status)) throw new ApiError(409, "store_status_conflict");
  const version = await activeContractVersion(db, actor.id);
  const body = renderContract(version.body, {
    code: shop.code, companyName: shop.companyName, tradeName: shop.tradeName, sellerType: shop.sellerType, rccm: shop.rccm,
    taxId: shop.taxId, shopAddress: shop.shopAddress, city: shop.city, countryName: shop.countryName, firstName: shop.firstName,
    lastName: shop.lastName, commissionBp: shop.commissionBp,
  }, version.version);
  const hash = await sha256Hex(body);
  await db.execute(sql`UPDATE store_contracts SET status = 'void', voided_at = now() WHERE shop_id = ${shop.id} AND status = 'sent'`);
  await db.execute(sql`INSERT INTO store_contracts (shop_id, version_id, body, body_sha256, commission_bp, sent_by)
    VALUES (${shop.id}, ${version.id}, ${body}, ${hash}, ${shop.commissionBp}, ${actor.id})`);
  if (shop.status === "accepted") {
    await moveStatus(c, shop.id, ["accepted"], "contract_pending", null);
  } else {
    await notify(db, shop.ownerId, "store.shop.contract_amendment", { fr: "NOHIVO STORE : nouveau contrat à signer", en: "NOHIVO STORE: new contract to sign" },
      null, "/store");
  }
  await audit(c, "store_shop.contract_sent", "store_shop", shop.id, { version: version.version, sha256: hash });
  return c.json({ ok: true });
});

/* Settings: default commission of new shops, contract template. */

adminStoreRoutes.get("/settings", async (c) => {
  const db = c.var.db;
  const [bp, versions] = await Promise.all([
    defaultCommission(db),
    db.execute(sql`SELECT id, version, title, body, active, created_at AS "createdAt" FROM store_contract_versions ORDER BY version DESC`),
  ]);
  return c.json({ defaultCommissionBp: bp, contractVersions: versions, defaultContract: { title: DEFAULT_CONTRACT_TITLE, body: DEFAULT_CONTRACT_BODY } });
});

adminStoreRoutes.put("/settings/commission", async (c) => {
  const actor = requirePermission(c, "store.finance");
  const { percent, reason } = await parseBody(c, z.object({ percent: z.number().min(0).max(100), reason: z.string().trim().min(3).max(500) }));
  const db = c.var.db;
  const old = await defaultCommission(db);
  const bp = Math.round(percent * 100);
  await setSetting(db, "store_default_commission_bp", bp, actor.id);
  await audit(c, "store.default_commission_changed", "platform_setting", null, { oldBp: old, newBp: bp, reason });
  return c.json({ ok: true });
});

/** A new version of the contract template becomes the one used for the next contracts sent. */
adminStoreRoutes.post("/settings/contract", async (c) => {
  const actor = requirePermission(c, "store.sellers");
  const { title, body } = await parseBody(c, z.object({ title: z.string().trim().min(3).max(200), body: z.string().trim().min(200).max(60000) }));
  const db = c.var.db;
  const [max] = (await db.execute(sql`SELECT coalesce(max(version), 0)::int AS v FROM store_contract_versions`)) as unknown as { v: number }[];
  await db.execute(sql`UPDATE store_contract_versions SET active = false WHERE active`);
  await db.execute(sql`INSERT INTO store_contract_versions (version, title, body, active, created_by) VALUES (${max.v + 1}, ${title}, ${body}, true, ${actor.id})`);
  await audit(c, "store.contract_version_created", "store_contract_version", null, { version: max.v + 1 });
  return c.json({ ok: true, version: max.v + 1 });
});
