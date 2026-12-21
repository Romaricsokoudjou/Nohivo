import { Hono } from "hono";
import { sql } from "drizzle-orm";
import { z } from "zod";
import type { AppEnv } from "../env";
import { schema } from "../db/client";
import { ApiError, parseBody, parseQuery, slugify } from "../lib/http";
import { getSetting, setSetting } from "../lib/money";
import { requirePermission, requireUser } from "../lib/session";
import { isClientAppRequest } from "../lib/client";
import { putObject } from "../lib/storage";
import { randomToken } from "../lib/crypto";
import { audit } from "../lib/audit";
import { notify } from "../lib/notify";

/**
 * Known businesses (Romaric, 2026-12-21): real, well-known pressings found with public sources, shown in NOHIVO
 * as "Pas encore sur NOHIVO" until their manager claims them in NOHIVO WORKERS and an administrator approves the
 * claim (raison sociale, RCCM, NIU or NIF, papers, conditions accepted). Built so PLACE hotels can use it too.
 */
const KINDS = ["pressing", "hotel"] as const;
const kindSchema = z.enum(KINDS);

type Row = Record<string, unknown>;

/* ---------------- NOHIVO: public lists ---------------- */

export const knownBusinessRoutes = new Hono<AppEnv>();

/** Countries and cities that hold known businesses of one kind, with their counts. */
knownBusinessRoutes.get("/:kind/cities", async (c) => {
  const kind = kindSchema.parse(c.req.param("kind"));
  const rows = await c.var.db.execute(sql`
    SELECT kb.country_code AS "countryCode", co.name_fr AS "countryFr", co.name_en AS "countryEn",
           kb.city_name AS "city", count(*)::int AS "count"
    FROM known_businesses kb JOIN countries co ON co.code = kb.country_code
    WHERE kb.kind = ${kind} AND kb.active
    GROUP BY kb.country_code, co.name_fr, co.name_en, kb.city_name
    ORDER BY co.name_fr, count(*) DESC, kb.city_name`);
  return c.json({ cities: rows });
});

/**
 * Columns shared by the lists and the single page. Romaric (21/12/2026): « Quand les informations sont validées dans les
 * applications professionnelles, elles doivent être disponibles sur Nohivo ». A hotel is "on NOHIVO" as soon as its PLACE
 * listing is verified; it becomes bookable once the owner has added a room with its price.
 */
const PLACE_OPEN = sql`(le.status = 'verified')`;
const PLACE_BOOKABLE = sql`(le.status = 'verified' AND EXISTS (SELECT 1 FROM lodging_units lu WHERE lu.establishment_id = le.id AND lu.active))`;
const PUBLIC_COLUMNS = sql`
  kb.id, kb.kind, kb.name, kb.country_code AS "countryCode", kb.city_name AS "city", kb.districts, kb.address, kb.services,
  kb.category, kb.stars::float8 AS "stars", kb.branches_count AS "branchesCount", kb.photo_url AS "photoUrl",
  kb.photo_fallback_url AS "photoFallbackUrl", kb.photo_credit AS "photoCredit", kb.photo_license AS "photoLicense", kb.photo_page AS "photoPage",
  CASE WHEN kb.kind = 'hotel' THEN coalesce(kb.normal_price_minor, (SELECT (ps.value -> kc.currency_code ->> kb.category)::bigint FROM platform_settings ps WHERE ps.key = 'known_hotel_prices'))::float8 END AS "normalPriceMinor",
  kc.currency_code AS "currency",
  CASE WHEN kb.kind = 'hotel' THEN coalesce(${PLACE_OPEN}, false) ELSE coalesce(kb.status = 'claimed' AND pp.published, false) END AS "onNohivo",
  CASE WHEN kb.status = 'claimed' AND pp.published THEN pp.slug END AS "proSlug",
  CASE WHEN ${PLACE_OPEN} THEN le.code END AS "placeCode",
  CASE WHEN kb.kind = 'hotel' THEN coalesce(${PLACE_BOOKABLE}, false) ELSE coalesce(kb.status = 'claimed' AND pp.published, false) END AS "bookable",
  CASE WHEN kb.status = 'claimed' AND pp.published THEN pp.verification_status = 'approved' ELSE coalesce(${PLACE_OPEN}, false) END AS "verified"`;
const PUBLIC_FROM = sql`known_businesses kb
  JOIN countries kc ON kc.code = kb.country_code
  LEFT JOIN pro_profiles pp ON pp.id = kb.claimed_pro_id
  LEFT JOIN lodging_establishments le ON le.id = kb.claimed_establishment_id`;

/** The known businesses of one city (or of a whole country, or matching a name), those on NOHIVO first. */
knownBusinessRoutes.get("/:kind", async (c) => {
  const kind = kindSchema.parse(c.req.param("kind"));
  const q = parseQuery(c, z.object({
    country: z.string().trim().length(2).toUpperCase().optional(),
    city: z.string().trim().max(120).optional(),
    q: z.string().trim().max(80).optional(),
    category: z.enum(["luxe", "affaires", "standard", "resort"]).optional(),
    limit: z.coerce.number().int().min(1).max(200).default(200),
  }));
  const like = q.q ? `%${q.q.replace(/[%_\\]/g, "")}%` : null;
  const rows = await c.var.db.execute(sql`
    SELECT ${PUBLIC_COLUMNS}
    FROM ${PUBLIC_FROM}
    WHERE kb.kind = ${kind} AND kb.active
      ${q.country ? sql`AND kb.country_code = ${q.country}` : sql``}
      ${q.city ? sql`AND lower(unaccent(kb.city_name)) = lower(unaccent(${q.city}))` : sql``}
      ${like ? sql`AND (unaccent(kb.name) ILIKE unaccent(${like}) OR unaccent(kb.city_name) ILIKE unaccent(${like}))` : sql``}
      ${q.category ? sql`AND kb.category = ${q.category}` : sql``}
    ORDER BY "onNohivo" DESC, (kb.photo_url IS NOT NULL) DESC, kb.branches_count DESC NULLS LAST,
      array_position(ARRAY['luxe','affaires','resort','standard']::text[], kb.category::text), kb.name
    LIMIT ${q.limit}`);
  return c.json({ items: rows });
});

/** One known business, for its page in NOHIVO. */
knownBusinessRoutes.get("/:kind/item/:id", async (c) => {
  const kind = kindSchema.parse(c.req.param("kind"));
  const id = z.string().uuid().safeParse(c.req.param("id"));
  if (!id.success) throw new ApiError(404, "business_not_found");
  const [row] = (await c.var.db.execute(sql`
    SELECT ${PUBLIC_COLUMNS}, kc.name_fr AS "countryFr", kc.name_en AS "countryEn"
    FROM ${PUBLIC_FROM}
    WHERE kb.kind = ${kind} AND kb.id = ${id.data} AND kb.active`)) as unknown as Row[];
  if (!row) throw new ApiError(404, "business_not_found");
  return c.json({ item: row });
});

/* ---------------- NOHIVO WORKERS: the manager claims his business ---------------- */

export const myClaimRoutes = new Hono<AppEnv>();

async function ownProfile(c: Parameters<typeof requireUser>[0]) {
  const user = requireUser(c);
  const [profile] = (await c.var.db.execute(sql`SELECT id, country_code AS "countryCode" FROM pro_profiles WHERE user_id = ${user.id}`)) as unknown as { id: string; countryCode: string }[];
  return { user, profile: profile ?? null };
}

/** The manager's claims, newest first. */
myClaimRoutes.get("/", async (c) => {
  const user = requireUser(c);
  const rows = await c.var.db.execute(sql`
    SELECT bc.id, bc.kind, bc.status, bc.review_note AS "reviewNote", bc.created_at AS "createdAt",
           coalesce(kb.name, bc.proposed_name) AS "name", coalesce(kb.city_name, bc.proposed_city) AS "city",
           kb.districts, bc.country_code AS "countryCode"
    FROM business_claims bc LEFT JOIN known_businesses kb ON kb.id = bc.known_business_id
    WHERE bc.user_id = ${user.id}
    ORDER BY bc.created_at DESC`);
  return c.json({ claims: rows });
});

/** Businesses the manager can pick in his country, optionally in one city or matching a name. */
myClaimRoutes.get("/choices/:kind", async (c) => {
  requireUser(c);
  const kind = kindSchema.parse(c.req.param("kind"));
  const q = parseQuery(c, z.object({
    country: z.string().trim().length(2).toUpperCase(),
    city: z.string().trim().max(120).optional(),
    q: z.string().trim().max(80).optional(),
  }));
  const like = q.q ? `%${q.q.replace(/[%_\\]/g, "")}%` : null;
  const [items, cities] = await Promise.all([
    c.var.db.execute(sql`
      SELECT id, name, city_name AS "city", districts, (status = 'claimed') AS "claimed"
      FROM known_businesses
      WHERE kind = ${kind} AND active AND country_code = ${q.country}
        ${q.city ? sql`AND lower(city_name) = lower(${q.city})` : sql``}
        ${like ? sql`AND name ILIKE ${like}` : sql``}
      ORDER BY (status = 'claimed'), name
      LIMIT 60`),
    c.var.db.execute(sql`SELECT DISTINCT city_name AS "city" FROM known_businesses WHERE kind = ${kind} AND active AND country_code = ${q.country} ORDER BY city_name`),
  ]);
  return c.json({ items, cities: (cities as unknown as { city: string }[]).map((x) => x.city) });
});

const DOC_TYPES: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "application/pdf": "pdf" };
const MAX_DOC = 10 * 1024 * 1024;

const claimFields = z.object({
  kind: kindSchema,
  knownBusinessId: z.string().uuid().optional(),
  proposedName: z.string().trim().min(2).max(160).optional(),
  proposedCity: z.string().trim().min(2).max(120).optional(),
  legalName: z.string().trim().min(2).max(200),
  rccm: z.string().trim().min(3).max(80),
  taxId: z.string().trim().min(3).max(80),
  acceptTerms: z.literal("1"),
}).refine((v) => v.knownBusinessId || (v.proposedName && v.proposedCity), { message: "business_required", path: ["knownBusinessId"] });

/** Sends a claim: the business picked (or a new one), the company's papers and the conditions accepted. */
myClaimRoutes.post("/", async (c) => {
  // Professional accounts are created in NOHIVO WORKERS, never in the clients' app.
  if (isClientAppRequest(c)) throw new ApiError(403, "pro_signup_web_only");
  const { user, profile } = await ownProfile(c);
  if (!profile) throw new ApiError(404, "pro_profile_missing");
  const db = c.var.db;

  const form = await c.req.formData().catch(() => null);
  if (!form) throw new ApiError(422, "form_required");
  const parsed = claimFields.safeParse(Object.fromEntries([...form.entries()].filter(([, v]) => typeof v === "string")));
  if (!parsed.success) throw new ApiError(422, parsed.error.issues[0]?.message === "business_required" ? "business_required" : "claim_invalid");
  const input = parsed.data;

  const files: Record<"registration" | "identity", File> = {} as never;
  for (const name of ["registration", "identity"] as const) {
    const file = form.get(name);
    if (!file || typeof file === "string") throw new ApiError(422, `${name}_file_required`);
    if (!DOC_TYPES[file.type]) throw new ApiError(422, "file_type_not_allowed");
    if (file.size > MAX_DOC) throw new ApiError(422, "file_too_large");
    files[name] = file;
  }

  let countryCode = profile.countryCode;
  if (input.knownBusinessId) {
    const [kb] = (await db.execute(sql`SELECT id, status, country_code AS "countryCode" FROM known_businesses WHERE id = ${input.knownBusinessId} AND kind = ${input.kind} AND active`)) as unknown as { id: string; status: string; countryCode: string }[];
    if (!kb) throw new ApiError(404, "business_not_found");
    if (kb.status === "claimed") throw new ApiError(409, "business_already_claimed");
    countryCode = kb.countryCode;
  }
  const [pending] = (await db.execute(sql`SELECT id FROM business_claims WHERE user_id = ${user.id} AND kind = ${input.kind} AND status = 'pending'`)) as unknown as { id: string }[];
  if (pending) throw new ApiError(409, "claim_pending");

  // The papers join the professional's verification documents, so ADMIN sees them in Vérifications too.
  const docIds: Record<"registration" | "identity", string> = { registration: "", identity: "" };
  for (const [name, kind] of [["registration", "business_registration"], ["identity", "identity"]] as const) {
    const file = files[name];
    const key = `private/documents/${profile.id}/${randomToken(16)}.${DOC_TYPES[file.type]}`;
    await putObject(c.env, db, key, file);
    const [doc] = await db.insert(schema.proDocuments)
      .values({ proId: profile.id, kind, objectKey: key, fileName: file.name.slice(0, 200) })
      .returning({ id: schema.proDocuments.id });
    docIds[name] = doc.id;
  }

  const [claim] = (await db.execute(sql`
    INSERT INTO business_claims (kind, known_business_id, proposed_name, proposed_city, country_code, user_id, pro_id,
      legal_name, rccm, tax_id, registration_document_id, identity_document_id, accepted_terms_at)
    VALUES (${input.kind}, ${input.knownBusinessId ?? null}, ${input.knownBusinessId ? null : input.proposedName!},
      ${input.knownBusinessId ? null : input.proposedCity!}, ${countryCode}, ${user.id}, ${profile.id},
      ${input.legalName}, ${input.rccm}, ${input.taxId}, ${docIds.registration}, ${docIds.identity}, now())
    RETURNING id`)) as unknown as { id: string }[];

  // A pressing works as Blanchisseur, with Repassage: set when the professional has no trade yet.
  if (input.kind === "pressing") {
    await db.execute(sql`
      INSERT INTO pro_trades (pro_id, trade_id, is_primary)
      SELECT ${profile.id}, t.id, t.slug = 'blanchisserie' FROM trades t
      WHERE t.slug IN ('blanchisserie', 'repassage') AND t.active
        AND NOT EXISTS (SELECT 1 FROM pro_trades x WHERE x.pro_id = ${profile.id})
      ON CONFLICT DO NOTHING`);
  }
  return c.json({ claim: { id: claim.id, status: "pending" } }, 201);
});

/* ---------------- NOHIVO PLACE: the hotel's director or owner claims his hotel ---------------- */

export const placeClaimRoutes = new Hono<AppEnv>();

/** The person's hotel claims, newest first. */
placeClaimRoutes.get("/", async (c) => {
  const user = requireUser(c);
  const rows = await c.var.db.execute(sql`
    SELECT bc.id, bc.status, bc.review_note AS "reviewNote", bc.created_at AS "createdAt", bc.role,
           coalesce(kb.name, bc.proposed_name) AS "name", coalesce(kb.city_name, bc.proposed_city) AS "city",
           kb.districts, bc.country_code AS "countryCode", bc.establishment_id AS "establishmentId"
    FROM business_claims bc LEFT JOIN known_businesses kb ON kb.id = bc.known_business_id
    WHERE bc.user_id = ${user.id} AND bc.kind = 'hotel'
    ORDER BY bc.created_at DESC`);
  return c.json({ claims: rows });
});

/** Hotels the person can pick in one country, optionally in one city or matching a name. */
placeClaimRoutes.get("/choices", async (c) => {
  requireUser(c);
  const q = parseQuery(c, z.object({
    country: z.string().trim().length(2).toUpperCase(),
    city: z.string().trim().max(120).optional(),
    q: z.string().trim().max(80).optional(),
  }));
  const like = q.q ? `%${q.q.replace(/[%_\\]/g, "")}%` : null;
  const [items, cities] = await Promise.all([
    c.var.db.execute(sql`
      SELECT id, name, city_name AS "city", coalesce(address, districts) AS "districts", (status = 'claimed') AS "claimed"
      FROM known_businesses
      WHERE kind = 'hotel' AND active AND country_code = ${q.country}
        ${q.city ? sql`AND lower(city_name) = lower(${q.city})` : sql``}
        ${like ? sql`AND unaccent(name) ILIKE unaccent(${like})` : sql``}
      ORDER BY (status = 'claimed'), name
      LIMIT 80`),
    c.var.db.execute(sql`SELECT DISTINCT city_name AS "city" FROM known_businesses WHERE kind = 'hotel' AND active AND country_code = ${q.country} ORDER BY city_name`),
  ]);
  return c.json({ items, cities: (cities as unknown as { city: string }[]).map((x) => x.city) });
});

const hotelClaimFields = z.object({
  knownBusinessId: z.string().uuid().optional(),
  proposedName: z.string().trim().min(2).max(160).optional(),
  proposedCity: z.string().trim().min(2).max(120).optional(),
  countryCode: z.string().trim().length(2).toUpperCase(),
  role: z.enum(["director", "owner"]),
  legalName: z.string().trim().min(2).max(200),
  rccm: z.string().trim().min(3).max(80),
  taxId: z.string().trim().min(3).max(80),
  phone: z.string().trim().min(6).max(20),
  acceptTerms: z.literal(true),
}).refine((v) => v.knownBusinessId || (v.proposedName && v.proposedCity), { message: "business_required", path: ["knownBusinessId"] });

/** Sends a hotel claim: the hotel picked (or a new one), the company's information and the conditions accepted. */
placeClaimRoutes.post("/", async (c) => {
  // Professional accounts are created in their own app (NOHIVO PLACE here), never in the clients' app.
  if (isClientAppRequest(c)) throw new ApiError(403, "pro_signup_web_only");
  const user = requireUser(c);
  const db = c.var.db;
  const raw = await c.req.json().catch(() => null);
  const parsed = hotelClaimFields.safeParse(raw);
  if (!parsed.success) throw new ApiError(422, parsed.error.issues[0]?.message === "business_required" ? "business_required" : "claim_invalid");
  const input = parsed.data;

  let countryCode = input.countryCode;
  if (input.knownBusinessId) {
    const [kb] = (await db.execute(sql`SELECT id, status, country_code AS "countryCode" FROM known_businesses WHERE id = ${input.knownBusinessId} AND kind = 'hotel' AND active`)) as unknown as { id: string; status: string; countryCode: string }[];
    if (!kb) throw new ApiError(404, "business_not_found");
    if (kb.status === "claimed") throw new ApiError(409, "business_already_claimed");
    countryCode = kb.countryCode;
  } else {
    const [country] = (await db.execute(sql`SELECT code FROM countries WHERE code = ${countryCode}`)) as unknown as Row[];
    if (!country) throw new ApiError(422, "claim_invalid");
  }
  const [pending] = (await db.execute(sql`SELECT id FROM business_claims WHERE user_id = ${user.id} AND kind = 'hotel' AND status = 'pending'`)) as unknown as { id: string }[];
  if (pending) throw new ApiError(409, "claim_pending");

  const [claim] = (await db.execute(sql`
    INSERT INTO business_claims (kind, known_business_id, proposed_name, proposed_city, country_code, user_id, role, phone,
      legal_name, rccm, tax_id, accepted_terms_at)
    VALUES ('hotel', ${input.knownBusinessId ?? null}, ${input.knownBusinessId ? null : input.proposedName!},
      ${input.knownBusinessId ? null : input.proposedCity!}, ${countryCode}, ${user.id}, ${input.role}, ${input.phone},
      ${input.legalName}, ${input.rccm}, ${input.taxId}, now())
    RETURNING id`)) as unknown as { id: string }[];
  await audit(c, "known_business.claim_sent", "business_claim", claim.id, { kind: "hotel" });
  return c.json({ claim: { id: claim.id, status: "pending" } }, 201);
});

/* ---------------- ADMIN: claims to check ---------------- */

export const adminKnownBusinessRoutes = new Hono<AppEnv>();

adminKnownBusinessRoutes.get("/claims", async (c) => {
  requirePermission(c, "pros.verify", "place.manage");
  const q = parseQuery(c, z.object({ status: z.enum(["pending", "approved", "rejected"]).default("pending") }));
  const [claims, counts] = await Promise.all([
    c.var.db.execute(sql`
      SELECT bc.id, bc.kind, bc.status, bc.legal_name AS "legalName", bc.rccm, bc.tax_id AS "taxId",
             bc.registration_document_id AS "registrationDocumentId", bc.identity_document_id AS "identityDocumentId",
             bc.review_note AS "reviewNote", bc.created_at AS "createdAt", bc.country_code AS "countryCode",
             bc.known_business_id IS NULL AS "isNew", bc.role, bc.phone, bc.establishment_id AS "establishmentId",
             coalesce(kb.name, bc.proposed_name) AS "name", coalesce(kb.city_name, bc.proposed_city) AS "city",
             u.member_id AS "memberId", trim(u.first_name || ' ' || u.last_name) AS "userName",
             pp.id AS "proId", pp.display_name AS "proName"
      FROM business_claims bc
      LEFT JOIN known_businesses kb ON kb.id = bc.known_business_id
      JOIN users u ON u.id = bc.user_id
      LEFT JOIN pro_profiles pp ON pp.id = bc.pro_id
      WHERE bc.status = ${q.status}
      ORDER BY bc.created_at ${q.status === "pending" ? sql`ASC` : sql`DESC`}
      LIMIT 200`),
    c.var.db.execute(sql`
      SELECT (SELECT count(*)::int FROM business_claims WHERE status = 'pending') AS "pending",
             (SELECT count(*)::int FROM known_businesses WHERE active) AS "known",
             (SELECT count(*)::int FROM known_businesses WHERE active AND status = 'claimed') AS "claimed"`),
  ]);
  return c.json({ claims, counts: (counts as unknown as Row[])[0] });
});

type ClaimRow = { role: string | null; phone: string | null; districts: string | null; address: string | null; stars: number | null; id: string; kind: string; status: string; knownBusinessId: string | null; proposedName: string | null; proposedCity: string | null; countryCode: string; userId: string; proId: string | null; registrationDocumentId: string | null; identityDocumentId: string | null; name: string };

async function loadClaim(c: Parameters<typeof requireUser>[0], id: string) {
  const [claim] = (await c.var.db.execute(sql`
    SELECT bc.id, bc.kind, bc.status, bc.known_business_id AS "knownBusinessId", bc.proposed_name AS "proposedName",
           bc.proposed_city AS "proposedCity", bc.country_code AS "countryCode", bc.user_id AS "userId", bc.pro_id AS "proId",
           bc.registration_document_id AS "registrationDocumentId", bc.identity_document_id AS "identityDocumentId",
           coalesce(kb.name, bc.proposed_name) AS "name", bc.role, bc.phone, kb.districts, kb.address, kb.stars::float8 AS "stars"
    FROM business_claims bc LEFT JOIN known_businesses kb ON kb.id = bc.known_business_id
    WHERE bc.id = ${id}`)) as unknown as ClaimRow[];
  if (!claim) throw new ApiError(404, "claim_not_found");
  if (claim.status !== "pending") throw new ApiError(409, "claim_already_reviewed");
  return claim;
}

/** Approves a claim: the business is linked to the manager's NOHIVO WORKERS profile and its papers are accepted. */
adminKnownBusinessRoutes.post("/claims/:id/approve", async (c) => {
  const claim = await loadClaim(c, c.req.param("id"));
  if (claim.kind === "hotel") return approveHotel(c, claim);
  const actor = requirePermission(c, "pros.verify");
  const db = c.var.db;
  await db.transaction(async (tx) => {
    let businessId = claim.knownBusinessId;
    if (businessId) {
      const done = (await tx.execute(sql`
        UPDATE known_businesses SET status = 'claimed', claimed_pro_id = ${claim.proId}, claimed_at = now()
        WHERE id = ${businessId} AND status = 'unclaimed' RETURNING id`)) as unknown as Row[];
      if (!done.length) throw new ApiError(409, "business_already_claimed");
    } else {
      const [created] = (await tx.execute(sql`
        INSERT INTO known_businesses (kind, name, country_code, city_name, status, claimed_pro_id, claimed_at, source_note)
        VALUES (${claim.kind}, ${claim.proposedName!}, ${claim.countryCode}, ${claim.proposedCity!}, 'claimed', ${claim.proId}, now(),
                'Ajouté par son gérant dans NOHIVO WORKERS, validé dans ADMIN.')
        ON CONFLICT (kind, country_code, city_name, name) DO NOTHING RETURNING id`)) as unknown as { id: string }[];
      if (!created) throw new ApiError(409, "business_already_exists");
      businessId = created.id;
      await tx.execute(sql`UPDATE business_claims SET known_business_id = ${businessId} WHERE id = ${claim.id}`);
    }
    await tx.execute(sql`UPDATE business_claims SET status = 'approved', reviewed_by = ${actor.id}, reviewed_at = now() WHERE id = ${claim.id}`);
    // Validated means visible on NOHIVO at once: the pressing's profile is published (its manager can still hide it).
    if (claim.proId) await tx.execute(sql`UPDATE pro_profiles SET published = true, updated_at = now() WHERE id = ${claim.proId} AND NOT published`);
    // Other managers waiting on the same business are told it went to someone else.
    await tx.execute(sql`
      UPDATE business_claims SET status = 'rejected', review_note = 'Établissement validé pour un autre gérant.',
        reviewed_by = ${actor.id}, reviewed_at = now()
      WHERE known_business_id = ${businessId} AND status = 'pending' AND id <> ${claim.id}`);
    const docs = [claim.registrationDocumentId, claim.identityDocumentId].filter((x): x is string => !!x);
    if (docs.length) {
      await tx.execute(sql`
        UPDATE pro_documents SET status = 'approved', reviewed_by = ${actor.id}, reviewed_at = now()
        WHERE id IN (${sql.join(docs.map((d) => sql`${d}`), sql`, `)}) AND status = 'pending'`);
    }
  });
  await audit(c, "known_business.claim_approved", "business_claim", claim.id, { name: claim.name });
  await notify(db, claim.userId, "known_business.claim_approved",
    { fr: `${claim.name} est validé`, en: `${claim.name} is approved` }, null, "/pro");
  return c.json({ ok: true });
});

adminKnownBusinessRoutes.post("/claims/:id/reject", async (c) => {
  const actor = requirePermission(c, "pros.verify", "place.manage");
  const { note } = await parseBody(c, z.object({ note: z.string().trim().min(3).max(500) }));
  const claim = await loadClaim(c, c.req.param("id"));
  await c.var.db.execute(sql`
    UPDATE business_claims SET status = 'rejected', review_note = ${note}, reviewed_by = ${actor.id}, reviewed_at = now()
    WHERE id = ${claim.id}`);
  await audit(c, "known_business.claim_rejected", "business_claim", claim.id, { name: claim.name, note });
  await notify(c.var.db, claim.userId, "known_business.claim_rejected",
    { fr: `${claim.name} : demande refusée`, en: `${claim.name}: claim declined` }, { fr: note, en: note }, claim.kind === "hotel" ? "/place" : "/pro");
  return c.json({ ok: true });
});

/**
 * Approves a hotel claim: NOHIVO PLACE opens the hotel's listing (verified, 15 % by default) with the claimant as its owner.
 * The listing becomes bookable once the owner has added rooms and prices in NOHIVO PLACE.
 */
async function approveHotel(c: Parameters<typeof requireUser>[0], claim: ClaimRow) {
  const actor = requirePermission(c, "place.manage");
  const { cityId } = await parseBody(c, z.object({ cityId: z.string().uuid().optional() }).default({}));
  const db = c.var.db;
  const city = (await db.execute(sql`
    SELECT ci.id, ci.name, co.currency_code AS currency FROM cities ci JOIN countries co ON co.code = ci.country_code
    WHERE ci.country_code = ${claim.countryCode}
      AND ${cityId ? sql`ci.id = ${cityId}` : sql`lower(unaccent(ci.name)) = lower(unaccent(${claim.knownBusinessId ? sql`(SELECT city_name FROM known_businesses WHERE id = ${claim.knownBusinessId})` : claim.proposedCity!}))`}
    LIMIT 1`)) as unknown as { id: string; name: string; currency: string }[];
  if (!city[0]) throw new ApiError(422, "city_required");
  const commission = Number(await getSetting<number>(db, "place_default_commission_bp", 1500));
  const stars = claim.stars && Number.isInteger(claim.stars) && claim.stars >= 1 && claim.stars <= 5 ? claim.stars : null;
  let establishmentId = "";
  await db.transaction(async (tx) => {
    const [e] = (await tx.execute(sql`
      INSERT INTO lodging_establishments (owner_id, trade_name, slug, type, stars, country_code, city_id, district, address, phone,
        currency_code, commission_bp, status, verified_at, verified_by, created_by)
      VALUES (${claim.userId}, ${claim.name.slice(0, 120)}, ${`${slugify(claim.name) || "hotel"}-${randomToken(3)}`}, 'hotel', ${stars},
        ${claim.countryCode}, ${city[0].id}, ${claim.districts?.slice(0, 120) ?? null}, ${(claim.address ?? city[0].name).slice(0, 255)},
        ${claim.phone ?? ""}, ${city[0].currency}, ${commission}, 'verified', now(), ${actor.id}, ${actor.id})
      RETURNING id`)) as unknown as { id: string }[];
    establishmentId = e.id;
    let businessId = claim.knownBusinessId;
    if (businessId) {
      const done = (await tx.execute(sql`
        UPDATE known_businesses SET status = 'claimed', claimed_establishment_id = ${e.id}, claimed_at = now()
        WHERE id = ${businessId} AND status = 'unclaimed' RETURNING id`)) as unknown as Row[];
      if (!done.length) throw new ApiError(409, "business_already_claimed");
    } else {
      const [created] = (await tx.execute(sql`
        INSERT INTO known_businesses (kind, name, country_code, city_name, status, claimed_establishment_id, claimed_at, source_note)
        VALUES ('hotel', ${claim.proposedName!}, ${claim.countryCode}, ${claim.proposedCity!}, 'claimed', ${e.id}, now(),
                'Ajouté par son directeur ou propriétaire dans NOHIVO PLACE, validé dans ADMIN.')
        ON CONFLICT (kind, country_code, city_name, name) DO NOTHING RETURNING id`)) as unknown as { id: string }[];
      if (!created) throw new ApiError(409, "business_already_exists");
      businessId = created.id;
    }
    await tx.execute(sql`UPDATE business_claims SET status = 'approved', known_business_id = ${businessId}, establishment_id = ${e.id},
      reviewed_by = ${actor.id}, reviewed_at = now() WHERE id = ${claim.id}`);
    await tx.execute(sql`
      UPDATE business_claims SET status = 'rejected', review_note = 'Hôtel validé pour un autre demandeur.',
        reviewed_by = ${actor.id}, reviewed_at = now()
      WHERE known_business_id = ${businessId} AND status = 'pending' AND id <> ${claim.id}`);
  });
  await audit(c, "known_business.claim_approved", "business_claim", claim.id, { name: claim.name, establishmentId });
  await notify(db, claim.userId, "known_business.claim_approved",
    { fr: `${claim.name} est validé sur NOHIVO PLACE`, en: `${claim.name} is approved on NOHIVO PLACE` }, null, "/place");
  return c.json({ ok: true, establishmentId });
}

/** Asks the claimant for more (a document, a correction) without deciding yet. */
adminKnownBusinessRoutes.post("/claims/:id/ask", async (c) => {
  requirePermission(c, "pros.verify", "place.manage");
  const { note } = await parseBody(c, z.object({ note: z.string().trim().min(3).max(500) }));
  const claim = await loadClaim(c, c.req.param("id"));
  await c.var.db.execute(sql`UPDATE business_claims SET review_note = ${note} WHERE id = ${claim.id}`);
  await audit(c, "known_business.claim_asked", "business_claim", claim.id, { name: claim.name, note });
  await notify(c.var.db, claim.userId, "known_business.claim_asked",
    { fr: `${claim.name} : NOHIVO vous demande un complément`, en: `${claim.name}: NOHIVO needs more from you` }, { fr: note, en: note },
    claim.kind === "hotel" ? "/place" : "/pro");
  return c.json({ ok: true });
});

/* ---------------- ADMIN: the list of known businesses ---------------- */

adminKnownBusinessRoutes.get("/businesses", async (c) => {
  requirePermission(c, "pros.verify", "place.manage");
  const q = parseQuery(c, z.object({
    kind: kindSchema.default("hotel"),
    country: z.string().trim().length(2).toUpperCase().optional(),
    q: z.string().trim().max(80).optional(),
    show: z.enum(["all", "visible", "hidden"]).default("all"),
  }));
  const like = q.q ? `%${q.q.replace(/[%_\\]/g, "")}%` : null;
  const [items, counts] = await Promise.all([
    c.var.db.execute(sql`
      SELECT id, kind, name, country_code AS "countryCode", city_name AS "city", districts, address, category, stars::float8 AS stars,
             website, source_urls AS "sourceUrls", source_note AS "sourceNote", photo_url AS "photoUrl", photo_credit AS "photoCredit",
             photo_license AS "photoLicense", photo_page AS "photoPage", status, active,
             normal_price_minor::float8 AS "normalPriceMinor", (SELECT currency_code FROM countries co WHERE co.code = known_businesses.country_code) AS currency
      FROM known_businesses
      WHERE kind = ${q.kind}
        ${q.country ? sql`AND country_code = ${q.country}` : sql``}
        ${like ? sql`AND (unaccent(name) ILIKE unaccent(${like}) OR unaccent(city_name) ILIKE unaccent(${like}))` : sql``}
        ${q.show === "visible" ? sql`AND active` : q.show === "hidden" ? sql`AND NOT active` : sql``}
      ORDER BY country_code, city_name, name LIMIT 500`),
    c.var.db.execute(sql`
      SELECT country_code AS "countryCode", count(*)::int AS total, count(*) FILTER (WHERE active)::int AS visible,
             count(*) FILTER (WHERE photo_url IS NOT NULL)::int AS photos, count(*) FILTER (WHERE status = 'claimed')::int AS claimed
      FROM known_businesses WHERE kind = ${q.kind} GROUP BY country_code ORDER BY total DESC`),
  ]);
  return c.json({ items, counts });
});

const businessFields = z.object({
  name: z.string().trim().min(2).max(160),
  countryCode: z.string().trim().length(2).toUpperCase(),
  city: z.string().trim().min(2).max(120),
  districts: z.string().trim().max(255).nullish(),
  address: z.string().trim().max(255).nullish(),
  category: z.enum(["luxe", "affaires", "standard", "resort"]).nullish(),
  stars: z.number().min(1).max(5).nullish(),
  website: z.string().trim().url().max(255).nullish(),
  sourceUrls: z.array(z.string().trim().url().max(500)).max(10).default([]),
  sourceNote: z.string().trim().max(1000).nullish(),
  photoUrl: z.string().trim().url().max(500).nullish(),
  photoCredit: z.string().trim().max(200).nullish(),
  photoLicense: z.string().trim().max(80).nullish(),
  photoPage: z.string().trim().url().max(500).nullish(),
  normalPriceMinor: z.number().int().min(0).max(1_000_000_000_000).nullish(),
  active: z.boolean().default(true),
});

adminKnownBusinessRoutes.post("/businesses", async (c) => {
  requirePermission(c, "pros.verify", "place.manage");
  const input = await parseBody(c, businessFields.extend({ kind: kindSchema }));
  const [row] = (await c.var.db.execute(sql`
    INSERT INTO known_businesses (kind, name, country_code, city_name, districts, address, category, stars, website, source_urls, source_note,
      photo_url, photo_credit, photo_license, photo_page, active, normal_price_minor)
    VALUES (${input.kind}, ${input.name}, ${input.countryCode}, ${input.city}, ${input.districts ?? null}, ${input.address ?? null},
      ${input.category ?? null}, ${input.stars ?? null}, ${input.website ?? null}, ${`{${input.sourceUrls.map((u) => `"${u.replace(/"/g, "")}"`).join(",")}}`}::text[],
      ${input.sourceNote ?? null}, ${input.photoUrl ?? null}, ${input.photoCredit ?? null}, ${input.photoLicense ?? null}, ${input.photoPage ?? null}, ${input.active}, ${input.normalPriceMinor ?? null})
    ON CONFLICT (kind, country_code, city_name, name) DO NOTHING RETURNING id`)) as unknown as { id: string }[];
  if (!row) throw new ApiError(409, "business_already_exists");
  await audit(c, "known_business.created", "known_business", row.id, { name: input.name });
  return c.json({ id: row.id }, 201);
});

adminKnownBusinessRoutes.patch("/businesses/:id", async (c) => {
  requirePermission(c, "pros.verify", "place.manage");
  const id = z.string().uuid().parse(c.req.param("id"));
  const input = await parseBody(c, businessFields.partial());
  const sets: ReturnType<typeof sql>[] = [];
  const col = (name: string, v: unknown) => sets.push(sql`${sql.raw(name)} = ${v ?? null}`);
  if (input.name !== undefined) col("name", input.name);
  if (input.countryCode !== undefined) col("country_code", input.countryCode);
  if (input.city !== undefined) col("city_name", input.city);
  if (input.districts !== undefined) col("districts", input.districts);
  if (input.address !== undefined) col("address", input.address);
  if (input.category !== undefined) col("category", input.category);
  if (input.stars !== undefined) col("stars", input.stars);
  if (input.website !== undefined) col("website", input.website);
  if (input.sourceNote !== undefined) col("source_note", input.sourceNote);
  if (input.photoUrl !== undefined) col("photo_url", input.photoUrl);
  if (input.photoCredit !== undefined) col("photo_credit", input.photoCredit);
  if (input.photoLicense !== undefined) col("photo_license", input.photoLicense);
  if (input.photoPage !== undefined) col("photo_page", input.photoPage);
  if (input.active !== undefined) col("active", input.active);
  if (input.normalPriceMinor !== undefined) col("normal_price_minor", input.normalPriceMinor);
  if (input.sourceUrls !== undefined) sets.push(sql`source_urls = ${`{${input.sourceUrls.map((u) => `"${u.replace(/"/g, "")}"`).join(",")}}`}::text[]`);
  if (input.photoUrl !== undefined) sets.push(sql`photo_fallback_url = NULL`);
  if (!sets.length) return c.json({ ok: true });
  const rows = (await c.var.db.execute(sql`UPDATE known_businesses SET ${sql.join(sets, sql`, `)} WHERE id = ${id} RETURNING id`)) as unknown as Row[];
  if (!rows.length) throw new ApiError(404, "business_not_found");
  await audit(c, "known_business.updated", "known_business", id, { fields: Object.keys(input) });
  return c.json({ ok: true });
});

/* ---------------- ADMIN: normal hotel prices by category ---------------- */

const HOTEL_CATEGORIES = ["luxe", "affaires", "resort", "standard"] as const;
type HotelPrices = Record<string, Partial<Record<(typeof HOTEL_CATEGORIES)[number], number>>>;

/**
 * Romaric, 2026-12-21: "Fix des prix normal et l'administrateur doit pouvoir modifier". A normal price per night
 * for each category and currency; a hotel's own price, when set in the list, replaces it.
 */
adminKnownBusinessRoutes.get("/hotel-prices", async (c) => {
  requirePermission(c, "pros.verify", "place.manage");
  const [prices, currencies] = await Promise.all([
    getSetting<HotelPrices>(c.var.db, "known_hotel_prices", {}),
    c.var.db.execute(sql`SELECT DISTINCT co.currency_code AS code FROM known_businesses kb JOIN countries co ON co.code = kb.country_code
      WHERE kb.kind = 'hotel' ORDER BY 1`),
  ]);
  return c.json({ prices, currencies: (currencies as unknown as { code: string }[]).map((r) => r.code), categories: HOTEL_CATEGORIES });
});

adminKnownBusinessRoutes.put("/hotel-prices", async (c) => {
  const actor = requirePermission(c, "place.manage");
  const amount = z.number().int().min(0).max(1_000_000_000_000).nullable();
  const input = await parseBody(c, z.record(z.string().trim().length(3).toUpperCase(), z.object({
    luxe: amount.optional(), affaires: amount.optional(), resort: amount.optional(), standard: amount.optional(),
  })));
  const clean: HotelPrices = {};
  for (const [cur, row] of Object.entries(input)) {
    const kept = Object.fromEntries(Object.entries(row).filter(([, v]) => v != null && v > 0));
    if (Object.keys(kept).length) clean[cur] = kept;
  }
  await setSetting(c.var.db, "known_hotel_prices", clean, actor.id);
  await audit(c, "known_business.hotel_prices", "platform_setting", "known_hotel_prices", { prices: clean });
  return c.json({ prices: clean });
});
