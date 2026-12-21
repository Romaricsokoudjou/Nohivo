import { Hono } from "hono";
import { sql } from "drizzle-orm";
import { z } from "zod";
import type { AppEnv } from "../env";
import { schema } from "../db/client";
import { ApiError, parseBody, parseQuery } from "../lib/http";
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

/** The known businesses of one city (or of a whole country), claimed ones first. */
knownBusinessRoutes.get("/:kind", async (c) => {
  const kind = kindSchema.parse(c.req.param("kind"));
  const q = parseQuery(c, z.object({
    country: z.string().trim().length(2).toUpperCase().optional(),
    city: z.string().trim().max(120).optional(),
  }));
  const rows = await c.var.db.execute(sql`
    SELECT kb.id, kb.name, kb.country_code AS "countryCode", kb.city_name AS "city", kb.districts, kb.services,
           kb.branches_count AS "branchesCount", kb.photo_url AS "photoUrl", kb.photo_credit AS "photoCredit",
           kb.photo_license AS "photoLicense",
           (kb.status = 'claimed' AND pp.published) AS "onNohivo",
           CASE WHEN kb.status = 'claimed' AND pp.published THEN pp.slug END AS "proSlug",
           CASE WHEN kb.status = 'claimed' AND pp.published THEN pp.verification_status = 'approved' ELSE false END AS "verified"
    FROM known_businesses kb LEFT JOIN pro_profiles pp ON pp.id = kb.claimed_pro_id
    WHERE kb.kind = ${kind} AND kb.active
      ${q.country ? sql`AND kb.country_code = ${q.country}` : sql``}
      ${q.city ? sql`AND lower(kb.city_name) = lower(${q.city})` : sql``}
    ORDER BY (kb.status = 'claimed' AND coalesce(pp.published, false)) DESC, kb.branches_count DESC NULLS LAST, kb.name`);
  return c.json({ items: rows });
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

/* ---------------- ADMIN: claims to check ---------------- */

export const adminKnownBusinessRoutes = new Hono<AppEnv>();

adminKnownBusinessRoutes.get("/claims", async (c) => {
  requirePermission(c, "pros.verify");
  const q = parseQuery(c, z.object({ status: z.enum(["pending", "approved", "rejected"]).default("pending") }));
  const [claims, counts] = await Promise.all([
    c.var.db.execute(sql`
      SELECT bc.id, bc.kind, bc.status, bc.legal_name AS "legalName", bc.rccm, bc.tax_id AS "taxId",
             bc.registration_document_id AS "registrationDocumentId", bc.identity_document_id AS "identityDocumentId",
             bc.review_note AS "reviewNote", bc.created_at AS "createdAt", bc.country_code AS "countryCode",
             bc.known_business_id IS NULL AS "isNew",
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

type ClaimRow = { id: string; kind: string; status: string; knownBusinessId: string | null; proposedName: string | null; proposedCity: string | null; countryCode: string; userId: string; proId: string | null; registrationDocumentId: string | null; identityDocumentId: string | null; name: string };

async function loadClaim(c: Parameters<typeof requireUser>[0], id: string) {
  const [claim] = (await c.var.db.execute(sql`
    SELECT bc.id, bc.kind, bc.status, bc.known_business_id AS "knownBusinessId", bc.proposed_name AS "proposedName",
           bc.proposed_city AS "proposedCity", bc.country_code AS "countryCode", bc.user_id AS "userId", bc.pro_id AS "proId",
           bc.registration_document_id AS "registrationDocumentId", bc.identity_document_id AS "identityDocumentId",
           coalesce(kb.name, bc.proposed_name) AS "name"
    FROM business_claims bc LEFT JOIN known_businesses kb ON kb.id = bc.known_business_id
    WHERE bc.id = ${id}`)) as unknown as ClaimRow[];
  if (!claim) throw new ApiError(404, "claim_not_found");
  if (claim.status !== "pending") throw new ApiError(409, "claim_already_reviewed");
  return claim;
}

/** Approves a claim: the business is linked to the manager's NOHIVO WORKERS profile and its papers are accepted. */
adminKnownBusinessRoutes.post("/claims/:id/approve", async (c) => {
  const actor = requirePermission(c, "pros.verify");
  const claim = await loadClaim(c, c.req.param("id"));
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
  const actor = requirePermission(c, "pros.verify");
  const { note } = await parseBody(c, z.object({ note: z.string().trim().min(3).max(500) }));
  const claim = await loadClaim(c, c.req.param("id"));
  await c.var.db.execute(sql`
    UPDATE business_claims SET status = 'rejected', review_note = ${note}, reviewed_by = ${actor.id}, reviewed_at = now()
    WHERE id = ${claim.id}`);
  await audit(c, "known_business.claim_rejected", "business_claim", claim.id, { name: claim.name, note });
  await notify(c.var.db, claim.userId, "known_business.claim_rejected",
    { fr: `${claim.name} : demande refusée`, en: `${claim.name}: claim declined` }, { fr: note, en: note }, "/pro");
  return c.json({ ok: true });
});
