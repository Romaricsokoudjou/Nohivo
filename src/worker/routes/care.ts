import { Hono, type Context } from "hono";
import { sql } from "drizzle-orm";
import { z } from "zod";
import type { AppEnv } from "../env";
import type { Database } from "../db/client";
import { ApiError, parseBody, parseQuery } from "../lib/http";
import { requirePermission, requireUser } from "../lib/session";
import { notify } from "../lib/notify";
import { alertAdminsOfReports } from "./cases";
import { deleteObject, getObject, putObject } from "../lib/storage";
import { randomToken } from "../lib/crypto";
import { audit } from "../lib/audit";

/**
 * NOHIVO HOME SERVICES: recruitment, checking, training and placement of home staff.
 *
 * NOHIVO acts as an agency, not as a simple directory:
 * - a user applies (trades, city, experience, documents, references);
 * - the team records each check (identity, documents, references, interview, behaviour, skills, training)
 *   and, for childcare trades, three reinforced checks (criminal record, childcare references, child safety training);
 * - only then can the team validate the candidate. The server refuses the validation while a required check is missing;
 * - clients see validated profiles only, without surname, phone, e-mail, address or documents, and send their request to NOHIVO;
 * - NOHIVO proposes a professional; contact details are exchanged only once the placement is confirmed (trial or active);
 * - a safety report from a client suspends the professional at once while the team investigates.
 */
export const careRoutes = new Hono<AppEnv>();
export const careAdminRoutes = new Hono<AppEnv>();

type Ctx = Context<AppEnv>;
type Db = Database;

export const CARE_STATUSES = ["candidate", "verifying", "training", "awaiting_validation", "validated", "rejected", "suspended"] as const;
const DOC_KINDS = ["identity", "proof_of_address", "criminal_record", "diploma", "certificate", "medical", "reference_letter", "other"] as const;
const AVAILABILITY = ["full_time", "part_time", "occasional", "live_in"] as const;
const BASE_STEPS = ["identity", "documents", "references", "interview", "behaviour", "skills", "training"] as const;
const CHILD_STEPS = ["criminal_record", "child_references", "child_safety_training"] as const;
const STEPS = [...BASE_STEPS, ...CHILD_STEPS] as const;
/** Minimum number of references a candidate gives before sending the file, and that the team must confirm. */
const MIN_REFERENCES = 2;
const DOC_TYPES: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "application/pdf": "pdf" };
const PHOTO_TYPES: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };

const uuid = z.string().uuid();
const idParam = (c: Ctx, name = "id") => {
  const id = c.req.param(name);
  if (!id || !uuid.safeParse(id).success) throw new ApiError(404, "not_found");
  return id;
};

/** Steps that must all be passed before validation. Childcare trades add the reinforced checks. */
async function requiredSteps(db: Db, candidateId: string): Promise<string[]> {
  const [row] = (await db.execute(sql`SELECT EXISTS (SELECT 1 FROM care_candidate_trades ct JOIN care_trades t ON t.slug = ct.trade_slug
      WHERE ct.candidate_id = ${candidateId} AND t.child_care) AS child`)) as unknown as { child: boolean }[];
  return row?.child ? [...BASE_STEPS, ...CHILD_STEPS] : [...BASE_STEPS];
}

/** Public name: first name and initial of the last name. */
const publicNameSql = sql`u.first_name || ' ' || left(u.last_name, 1) || '.'`;

/** Fields shown to clients. Never the surname, phone, e-mail, address or documents. */
const publicFields = sql`
  ca.id, ${publicNameSql} AS "displayName", ca.photo_key AS "photoKey", ca.district, ca.headline, ca.experience_years AS "experienceYears",
  ca.skills, ca.languages, ca.availability, ca.rating_avg::float8 AS "ratingAvg", ca.rating_count AS "ratingCount",
  ci.name AS city, ci.id AS "cityId",
  coalesce((SELECT json_agg(json_build_object('slug', t.slug, 'nameFr', t.name_fr, 'nameEn', t.name_en, 'childCare', t.child_care) ORDER BY t.sort_order)
    FROM care_candidate_trades ct JOIN care_trades t ON t.slug = ct.trade_slug WHERE ct.candidate_id = ca.id), '[]') AS trades,
  EXISTS (SELECT 1 FROM care_checks ck WHERE ck.candidate_id = ca.id AND ck.step = 'child_safety_training' AND ck.result = 'passed')
    AND EXISTS (SELECT 1 FROM care_checks ck WHERE ck.candidate_id = ca.id AND ck.step = 'criminal_record' AND ck.result = 'passed') AS "childCareChecked"`;

/* ------------------------------------------------------------------ */
/* Public                                                              */
/* ------------------------------------------------------------------ */

careRoutes.get("/trades", async (c) => {
  const rows = await c.var.db.execute(sql`SELECT slug, name_fr AS "nameFr", name_en AS "nameEn", description_fr AS "descriptionFr",
      description_en AS "descriptionEn", child_care AS "childCare" FROM care_trades WHERE active ORDER BY sort_order, name_fr`);
  return c.json({ trades: rows });
});

careRoutes.get("/pros", async (c) => {
  const q = parseQuery(c, z.object({
    trade: z.string().max(60).optional(),
    city: uuid.optional(),
    availability: z.enum(AVAILABILITY).optional(),
  }));
  const rows = await c.var.db.execute(sql`
    SELECT ${publicFields}
    FROM care_candidates ca JOIN users u ON u.id = ca.user_id JOIN cities ci ON ci.id = ca.city_id
    WHERE ca.status = 'validated' AND u.status = 'active'
      ${q.city ? sql`AND ca.city_id = ${q.city}` : sql``}
      ${q.trade ? sql`AND EXISTS (SELECT 1 FROM care_candidate_trades ct WHERE ct.candidate_id = ca.id AND ct.trade_slug = ${q.trade})` : sql``}
      ${q.availability ? sql`AND ca.availability @> jsonb_build_array(${q.availability}::text)` : sql``}
    ORDER BY ca.rating_avg DESC, ca.validated_at DESC LIMIT 100`);
  return c.json({ pros: rows });
});

careRoutes.get("/pros/:id", async (c) => {
  const id = idParam(c);
  const [row] = await c.var.db.execute(sql`
    SELECT ${publicFields}, ca.bio
    FROM care_candidates ca JOIN users u ON u.id = ca.user_id JOIN cities ci ON ci.id = ca.city_id
    WHERE ca.id = ${id} AND ca.status = 'validated' AND u.status = 'active'`);
  if (!row) throw new ApiError(404, "care_pro_not_found");
  const reviews = await c.var.db.execute(sql`SELECT r.rating, r.comment, r.created_at AS "createdAt", u.first_name AS "clientName"
    FROM care_reviews r JOIN care_placements p ON p.id = r.placement_id JOIN users u ON u.id = r.client_id
    WHERE p.candidate_id = ${id} ORDER BY r.created_at DESC LIMIT 20`);
  return c.json({ pro: row, reviews });
});

careRoutes.get("/terms", async (c) => {
  const { country } = parseQuery(c, z.object({ country: z.string().length(2).toUpperCase() }));
  const [row] = await c.var.db.execute(sql`SELECT pricing_fr AS "pricingFr", pricing_en AS "pricingEn", contract_fr AS "contractFr",
      contract_en AS "contractEn", updated_at AS "updatedAt" FROM care_terms WHERE country_code = ${country}`);
  return c.json({ terms: row ?? null });
});

/* ------------------------------------------------------------------ */
/* Candidate (own file)                                                */
/* ------------------------------------------------------------------ */

interface OwnCandidate { id: string; userId: string; status: (typeof CARE_STATUSES)[number] }

async function ownCandidate(c: Ctx): Promise<OwnCandidate | null> {
  const user = requireUser(c);
  const [row] = await c.var.db.execute(sql`SELECT id, user_id AS "userId", status FROM care_candidates WHERE user_id = ${user.id}`);
  return (row as unknown as OwnCandidate) ?? null;
}

async function requireCandidate(c: Ctx) {
  const cand = await ownCandidate(c);
  if (!cand) throw new ApiError(404, "care_candidate_not_found");
  return cand;
}

careRoutes.get("/me/candidate", async (c) => {
  const found = await ownCandidate(c);
  if (!found) return c.json({ candidate: null });
  const db = c.var.db;
  const [[profile], trades, documents, references, interviews, trainings, checks, placements] = await Promise.all([
    db.execute(sql`SELECT ca.id, ca.status, ca.status_reason AS "statusReason", ca.city_id AS "cityId", ci.name AS city, ci.country_code AS "countryCode",
        ca.district, ca.headline, ca.bio, ca.experience_years AS "experienceYears", ca.skills, ca.languages, ca.availability,
        ca.photo_key AS "photoKey", ca.submitted_at AS "submittedAt", ca.validated_at AS "validatedAt",
        ca.rating_avg::float8 AS "ratingAvg", ca.rating_count AS "ratingCount"
      FROM care_candidates ca JOIN cities ci ON ci.id = ca.city_id WHERE ca.id = ${found.id}`),
    db.execute(sql`SELECT trade_slug AS slug FROM care_candidate_trades WHERE candidate_id = ${found.id}`),
    db.execute(sql`SELECT id, kind, file_name AS "fileName", status, review_note AS "reviewNote", created_at AS "createdAt"
      FROM care_documents WHERE candidate_id = ${found.id} ORDER BY created_at DESC`),
    // The candidate sees the references they gave and whether they were reached, not the team's notes.
    db.execute(sql`SELECT id, kind, name, phone, relation, child_care AS "childCare", status, created_at AS "createdAt"
      FROM care_references WHERE candidate_id = ${found.id} ORDER BY created_at`),
    db.execute(sql`SELECT id, scheduled_at AS "scheduledAt", mode, place, status FROM care_interviews
      WHERE candidate_id = ${found.id} AND status <> 'cancelled' ORDER BY scheduled_at DESC`),
    db.execute(sql`SELECT id, module, starts_on AS "startsOn", ends_on AS "endsOn", status FROM care_trainings
      WHERE candidate_id = ${found.id} ORDER BY created_at DESC`),
    db.execute(sql`SELECT step, result FROM care_checks WHERE candidate_id = ${found.id}`),
    // Client's contact details only once the placement is confirmed.
    db.execute(sql`SELECT p.id, p.status, p.starts_on AS "startsOn", p.ends_on AS "endsOn", r.trade_slug AS "tradeSlug", r.schedule,
        r.tasks, r.district, ci.name AS city, u.first_name AS "clientFirstName",
        CASE WHEN p.status IN ('trial', 'active') THEN u.phone END AS "clientPhone",
        CASE WHEN p.status IN ('trial', 'active') THEN r.address END AS address
      FROM care_placements p JOIN care_requests r ON r.id = p.request_id JOIN users u ON u.id = r.client_id JOIN cities ci ON ci.id = r.city_id
      WHERE p.candidate_id = ${found.id} AND p.status <> 'declined' ORDER BY p.created_at DESC`),
  ]);
  const required = await requiredSteps(db, found.id);
  return c.json({
    candidate: {
      ...profile,
      trades: (trades as unknown as { slug: string }[]).map((t) => t.slug),
      documents, references, interviews, trainings, placements,
      steps: required.map((step) => ({ step, result: (checks as unknown as { step: string; result: string }[]).find((k) => k.step === step)?.result ?? null })),
    },
  });
});

const profileSchema = z.object({
  cityId: uuid,
  district: z.string().trim().max(120).optional().nullable(),
  headline: z.string().trim().min(3).max(160),
  bio: z.string().trim().max(3000).optional().nullable(),
  experienceYears: z.number().int().min(0).max(60),
  skills: z.array(z.string().trim().min(1).max(60)).max(20).default([]),
  languages: z.array(z.string().trim().min(1).max(40)).max(10).default([]),
  availability: z.array(z.enum(AVAILABILITY)).min(1).max(4),
  trades: z.array(z.string().max(60)).min(1).max(6),
});

/** Creates or updates the candidate's file. Trades can only change before the file is sent. */
careRoutes.put("/me/candidate", async (c) => {
  const user = requireUser(c);
  const input = await parseBody(c, profileSchema);
  const db = c.var.db;
  const city = await db.execute(sql`SELECT 1 FROM cities WHERE id = ${input.cityId} AND active`);
  if (!city.length) throw new ApiError(422, "city_invalid");
  const trades = [...new Set(input.trades)];
  const known = await db.execute(sql`SELECT slug FROM care_trades WHERE active AND slug IN (${sql.join(trades.map((t) => sql`${t}`), sql`, `)})`);
  if (known.length !== trades.length) throw new ApiError(422, "care_trade_invalid");
  const existing = await ownCandidate(c);
  if (existing?.status === "rejected") throw new ApiError(409, "care_file_closed");
  await db.transaction(async (tx) => {
    let id = existing?.id;
    if (!id) {
      const [row] = (await tx.execute(sql`INSERT INTO care_candidates (user_id, city_id, district, headline, bio, experience_years, skills, languages, availability)
        VALUES (${user.id}, ${input.cityId}, ${input.district ?? null}, ${input.headline}, ${input.bio ?? null}, ${input.experienceYears},
          ${JSON.stringify(input.skills)}::jsonb, ${JSON.stringify(input.languages)}::jsonb, ${JSON.stringify(input.availability)}::jsonb)
        RETURNING id`)) as unknown as { id: string }[];
      id = row.id;
    } else {
      await tx.execute(sql`UPDATE care_candidates SET city_id = ${input.cityId}, district = ${input.district ?? null}, headline = ${input.headline},
          bio = ${input.bio ?? null}, experience_years = ${input.experienceYears}, skills = ${JSON.stringify(input.skills)}::jsonb,
          languages = ${JSON.stringify(input.languages)}::jsonb, availability = ${JSON.stringify(input.availability)}::jsonb, updated_at = now()
        WHERE id = ${id}`);
    }
    if (!existing || existing.status === "candidate") {
      await tx.execute(sql`DELETE FROM care_candidate_trades WHERE candidate_id = ${id}`);
      for (const t of trades) await tx.execute(sql`INSERT INTO care_candidate_trades (candidate_id, trade_slug) VALUES (${id}, ${t})`);
    } else {
      const current = (await tx.execute(sql`SELECT trade_slug AS slug FROM care_candidate_trades WHERE candidate_id = ${id}`)) as unknown as { slug: string }[];
      const same = current.length === trades.length && current.every((t) => trades.includes(t.slug));
      if (!same) throw new ApiError(409, "care_trades_locked");
    }
  });
  return c.json({ ok: true });
});

/** The candidate's photo is the account's profile photo, chosen in Paramètres › Profil (Romaric, 2026-12-20): a copy is sent for validation. */
careRoutes.post("/me/candidate/photo/from-profile", async (c) => {
  const cand = await requireCandidate(c);
  const user = c.var.user!;
  const [u] = (await c.var.db.execute(sql`SELECT avatar_key AS "avatarKey" FROM users WHERE id = ${user.id}`)) as unknown as { avatarKey: string | null }[];
  if (!u?.avatarKey) throw new ApiError(422, "profile_photo_missing");
  const obj = await getObject(c.env, c.var.db, u.avatarKey);
  if (!obj) throw new ApiError(422, "profile_photo_missing");
  const type = PHOTO_TYPES[obj.contentType] ? obj.contentType : "image/jpeg";
  const ext = PHOTO_TYPES[type];
  const key = `public/care/${cand.id}/${randomToken(16)}.${ext}`;
  const body = new File([await new Response(obj.body).arrayBuffer()], `photo.${ext}`, { type });
  await putObject(c.env, c.var.db, key, body);
  const [old] = (await c.var.db.execute(sql`SELECT photo_key AS "photoKey" FROM care_candidates WHERE id = ${cand.id}`)) as unknown as { photoKey: string | null }[];
  await c.var.db.execute(sql`UPDATE care_candidates SET photo_key = ${key}, updated_at = now() WHERE id = ${cand.id}`);
  if (old?.photoKey) await deleteObject(c.env, c.var.db, old.photoKey);
  return c.json({ photoKey: key }, 201);
});

careRoutes.post("/me/candidate/photo", async (c) => {
  const cand = await requireCandidate(c);
  const form = await c.req.formData().catch(() => null);
  const file = form?.get("file");
  if (!file || typeof file === "string") throw new ApiError(422, "file_required");
  const ext = PHOTO_TYPES[file.type];
  if (!ext) throw new ApiError(422, "file_type_not_allowed");
  if (file.size > 5 * 1024 * 1024) throw new ApiError(422, "file_too_large");
  const key = `public/care/${cand.id}/${randomToken(16)}.${ext}`;
  await putObject(c.env, c.var.db, key, file);
  const [old] = (await c.var.db.execute(sql`SELECT photo_key AS "photoKey" FROM care_candidates WHERE id = ${cand.id}`)) as unknown as { photoKey: string | null }[];
  await c.var.db.execute(sql`UPDATE care_candidates SET photo_key = ${key}, updated_at = now() WHERE id = ${cand.id}`);
  if (old?.photoKey) await deleteObject(c.env, c.var.db, old.photoKey);
  return c.json({ photoKey: key }, 201);
});

careRoutes.post("/me/candidate/documents", async (c) => {
  const cand = await requireCandidate(c);
  if (cand.status === "rejected") throw new ApiError(409, "care_file_closed");
  const form = await c.req.formData().catch(() => null);
  const file = form?.get("file");
  if (!file || typeof file === "string") throw new ApiError(422, "file_required");
  const ext = DOC_TYPES[file.type];
  if (!ext) throw new ApiError(422, "file_type_not_allowed");
  if (file.size > 10 * 1024 * 1024) throw new ApiError(422, "file_too_large");
  const kind = z.enum(DOC_KINDS).safeParse(form!.get("kind"));
  if (!kind.success) throw new ApiError(422, "document_kind_invalid");
  const [count] = (await c.var.db.execute(sql`SELECT count(*)::int AS n FROM care_documents WHERE candidate_id = ${cand.id}`)) as unknown as { n: number }[];
  if (count.n >= 30) throw new ApiError(422, "too_many_documents");
  const key = `private/care/${cand.id}/${randomToken(16)}.${ext}`;
  await putObject(c.env, c.var.db, key, file);
  const [doc] = await c.var.db.execute(sql`INSERT INTO care_documents (candidate_id, kind, object_key, file_name)
    VALUES (${cand.id}, ${kind.data}, ${key}, ${file.name.slice(0, 200) || "document"}) RETURNING id, kind, status`);
  return c.json({ document: doc }, 201);
});

careRoutes.post("/me/candidate/references", async (c) => {
  const cand = await requireCandidate(c);
  if (cand.status !== "candidate" && cand.status !== "verifying") throw new ApiError(409, "care_references_locked");
  const input = await parseBody(c, z.object({
    kind: z.enum(["personal", "professional"]),
    name: z.string().trim().min(2).max(160),
    phone: z.string().trim().min(6).max(30),
    relation: z.string().trim().min(2).max(160),
    childCare: z.boolean().default(false),
  }));
  const [count] = (await c.var.db.execute(sql`SELECT count(*)::int AS n FROM care_references WHERE candidate_id = ${cand.id}`)) as unknown as { n: number }[];
  if (count.n >= 10) throw new ApiError(422, "too_many_references");
  const [row] = await c.var.db.execute(sql`INSERT INTO care_references (candidate_id, kind, name, phone, relation, child_care)
    VALUES (${cand.id}, ${input.kind}, ${input.name}, ${input.phone}, ${input.relation}, ${input.childCare}) RETURNING id`);
  return c.json({ reference: row }, 201);
});

careRoutes.delete("/me/candidate/references/:id", async (c) => {
  const cand = await requireCandidate(c);
  if (cand.status !== "candidate") throw new ApiError(409, "care_references_locked");
  const id = idParam(c);
  await c.var.db.execute(sql`DELETE FROM care_references WHERE id = ${id} AND candidate_id = ${cand.id}`);
  return c.json({ ok: true });
});

/** Sends the file to the NOHIVO team. */
careRoutes.post("/me/candidate/submit", async (c) => {
  const cand = await requireCandidate(c);
  if (cand.status !== "candidate") throw new ApiError(409, "already_submitted");
  const db = c.var.db;
  const kinds = (await db.execute(sql`SELECT DISTINCT kind FROM care_documents WHERE candidate_id = ${cand.id} AND status <> 'rejected'`)) as unknown as { kind: string }[];
  const have = new Set(kinds.map((k) => k.kind));
  const child = (await requiredSteps(db, cand.id)).includes("criminal_record");
  const needed = ["identity", "proof_of_address", ...(child ? ["criminal_record"] : [])];
  if (!needed.every((k) => have.has(k))) throw new ApiError(422, child ? "care_documents_missing_child" : "care_documents_missing");
  const [refs] = (await db.execute(sql`SELECT count(*)::int AS n, count(*) FILTER (WHERE child_care)::int AS child
    FROM care_references WHERE candidate_id = ${cand.id}`)) as unknown as { n: number; child: number }[];
  if (refs.n < MIN_REFERENCES) throw new ApiError(422, "care_references_missing");
  if (child && refs.child < MIN_REFERENCES) throw new ApiError(422, "care_child_references_missing");
  await db.execute(sql`UPDATE care_candidates SET status = 'verifying', status_reason = NULL, submitted_at = now(), updated_at = now() WHERE id = ${cand.id}`);
  return c.json({ ok: true });
});

/* ------------------------------------------------------------------ */
/* Clients                                                             */
/* ------------------------------------------------------------------ */

const requestSchema = z.object({
  tradeSlug: z.string().max(60),
  cityId: uuid,
  district: z.string().trim().max(120).optional().nullable(),
  address: z.string().trim().max(500).optional().nullable(),
  preferredCandidateId: uuid.optional().nullable(),
  schedule: z.enum(AVAILABILITY),
  startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().nullable(),
  tasks: z.string().trim().min(10).max(3000),
  details: z.string().trim().max(3000).optional().nullable(),
  childrenCount: z.number().int().min(0).max(20).optional().nullable(),
  childrenAges: z.string().trim().max(120).optional().nullable(),
});

careRoutes.post("/requests", async (c) => {
  const user = requireUser(c);
  const input = await parseBody(c, requestSchema);
  const db = c.var.db;
  const [trade] = (await db.execute(sql`SELECT child_care AS "childCare" FROM care_trades WHERE slug = ${input.tradeSlug} AND active`)) as unknown as { childCare: boolean }[];
  if (!trade) throw new ApiError(422, "care_trade_invalid");
  if (trade.childCare && !input.childrenCount) throw new ApiError(422, "care_children_required");
  const city = await db.execute(sql`SELECT 1 FROM cities WHERE id = ${input.cityId} AND active`);
  if (!city.length) throw new ApiError(422, "city_invalid");
  if (input.preferredCandidateId) {
    const ok = await db.execute(sql`SELECT 1 FROM care_candidates WHERE id = ${input.preferredCandidateId} AND status = 'validated'`);
    if (!ok.length) throw new ApiError(422, "care_pro_not_found");
  }
  const [open] = (await db.execute(sql`SELECT count(*)::int AS n FROM care_requests WHERE client_id = ${user.id} AND status IN ('new', 'in_review', 'proposed')`)) as unknown as { n: number }[];
  if (open.n >= 5) throw new ApiError(429, "too_many_open_requests");
  const [row] = await db.execute(sql`INSERT INTO care_requests (client_id, trade_slug, city_id, district, address, preferred_candidate_id, schedule,
      start_date, tasks, details, children_count, children_ages)
    VALUES (${user.id}, ${input.tradeSlug}, ${input.cityId}, ${input.district ?? null}, ${input.address ?? null}, ${input.preferredCandidateId ?? null},
      ${input.schedule}, ${input.startDate ?? null}, ${input.tasks}, ${input.details ?? null}, ${input.childrenCount ?? null}, ${input.childrenAges ?? null})
    RETURNING id`);
  return c.json({ request: row }, 201);
});

careRoutes.get("/requests", async (c) => {
  const user = requireUser(c);
  const db = c.var.db;
  const requests = await db.execute(sql`SELECT r.id, r.trade_slug AS "tradeSlug", t.name_fr AS "tradeFr", t.name_en AS "tradeEn", r.schedule,
      r.start_date AS "startDate", r.tasks, r.details, r.district, ci.name AS city, r.status, r.created_at AS "createdAt"
    FROM care_requests r JOIN care_trades t ON t.slug = r.trade_slug JOIN cities ci ON ci.id = r.city_id
    WHERE r.client_id = ${user.id} ORDER BY r.created_at DESC LIMIT 50`);
  // The professional's phone is shown only once the placement is confirmed.
  const placements = await db.execute(sql`SELECT p.id, p.request_id AS "requestId", p.status, p.starts_on AS "startsOn", p.ends_on AS "endsOn", p.terms,
      ca.id AS "candidateId", ${publicNameSql} AS "displayName", ca.photo_key AS "photoKey",
      CASE WHEN p.status IN ('trial', 'active') THEN u.phone END AS phone,
      (SELECT rating FROM care_reviews rv WHERE rv.placement_id = p.id) AS "myRating"
    FROM care_placements p JOIN care_requests r ON r.id = p.request_id JOIN care_candidates ca ON ca.id = p.candidate_id JOIN users u ON u.id = ca.user_id
    WHERE r.client_id = ${user.id} AND p.status <> 'declined' ORDER BY p.created_at DESC`);
  return c.json({ requests, placements });
});

careRoutes.post("/requests/:id/cancel", async (c) => {
  const user = requireUser(c);
  const id = idParam(c);
  const rows = await c.var.db.execute(sql`UPDATE care_requests SET status = 'cancelled', updated_at = now()
    WHERE id = ${id} AND client_id = ${user.id} AND status IN ('new', 'in_review', 'proposed') RETURNING id`);
  if (!rows.length) throw new ApiError(409, "care_request_status_invalid");
  await c.var.db.execute(sql`UPDATE care_placements SET status = 'declined', updated_at = now() WHERE request_id = ${id} AND status = 'proposed'`);
  return c.json({ ok: true });
});

/** The client accepts or declines a proposed professional. */
careRoutes.post("/placements/:id/answer", async (c) => {
  const user = requireUser(c);
  const id = idParam(c);
  const { accept } = await parseBody(c, z.object({ accept: z.boolean() }));
  const db = c.var.db;
  const [p] = (await db.execute(sql`SELECT p.id, p.request_id AS "requestId" FROM care_placements p JOIN care_requests r ON r.id = p.request_id
    WHERE p.id = ${id} AND r.client_id = ${user.id} AND p.status = 'proposed'`)) as unknown as { id: string; requestId: string }[];
  if (!p) throw new ApiError(409, "care_placement_status_invalid");
  await db.execute(sql`UPDATE care_placements SET status = ${accept ? "trial" : "declined"}, updated_at = now() WHERE id = ${id}`);
  if (accept) await db.execute(sql`UPDATE care_requests SET status = 'placed', updated_at = now() WHERE id = ${p.requestId}`);
  return c.json({ ok: true });
});

careRoutes.post("/placements/:id/review", async (c) => {
  const user = requireUser(c);
  const id = idParam(c);
  const input = await parseBody(c, z.object({ rating: z.number().int().min(1).max(5), comment: z.string().trim().max(2000).optional() }));
  const db = c.var.db;
  const [p] = (await db.execute(sql`SELECT p.candidate_id AS "candidateId" FROM care_placements p JOIN care_requests r ON r.id = p.request_id
    WHERE p.id = ${id} AND r.client_id = ${user.id} AND p.status IN ('trial', 'active', 'ended', 'interrupted')`)) as unknown as { candidateId: string }[];
  if (!p) throw new ApiError(409, "care_placement_status_invalid");
  const done = await db.execute(sql`INSERT INTO care_reviews (placement_id, client_id, rating, comment) VALUES (${id}, ${user.id}, ${input.rating}, ${input.comment ?? null})
    ON CONFLICT (placement_id) DO NOTHING RETURNING id`);
  if (!done.length) throw new ApiError(409, "already_reviewed");
  await db.execute(sql`UPDATE care_candidates SET
      rating_avg = (SELECT avg(rv.rating) FROM care_reviews rv JOIN care_placements pl ON pl.id = rv.placement_id WHERE pl.candidate_id = ${p.candidateId}),
      rating_count = (SELECT count(*) FROM care_reviews rv JOIN care_placements pl ON pl.id = rv.placement_id WHERE pl.candidate_id = ${p.candidateId})
    WHERE id = ${p.candidateId}`);
  return c.json({ ok: true }, 201);
});

/**
 * A client or a professional reports a problem. A safety report made by the client of a confirmed placement
 * suspends the professional at once: their profile disappears from the app until the team decides.
 */
careRoutes.post("/reports", async (c) => {
  const user = requireUser(c);
  const input = await parseBody(c, z.object({
    placementId: uuid.optional(),
    requestId: uuid.optional(),
    kind: z.enum(["complaint", "incident", "safety", "quality"]),
    description: z.string().trim().min(10).max(4000),
  }));
  const db = c.var.db;
  let candidateId: string | null = null;
  let requestId: string | null = input.requestId ?? null;
  let source: "client" | "candidate" = "client";
  let clientOfPlacement = false;
  if (input.placementId) {
    const [p] = (await db.execute(sql`SELECT p.candidate_id AS "candidateId", p.request_id AS "requestId", p.status, r.client_id AS "clientId", ca.user_id AS "proUserId"
      FROM care_placements p JOIN care_requests r ON r.id = p.request_id JOIN care_candidates ca ON ca.id = p.candidate_id WHERE p.id = ${input.placementId}`)) as unknown as {
      candidateId: string; requestId: string; status: string; clientId: string; proUserId: string;
    }[];
    if (!p || (p.clientId !== user.id && p.proUserId !== user.id)) throw new ApiError(404, "care_placement_not_found");
    candidateId = p.candidateId;
    requestId = p.requestId;
    source = p.clientId === user.id ? "client" : "candidate";
    clientOfPlacement = source === "client" && ["trial", "active", "ended", "interrupted"].includes(p.status);
  } else if (requestId) {
    const own = await db.execute(sql`SELECT 1 FROM care_requests WHERE id = ${requestId} AND client_id = ${user.id}`);
    if (!own.length) throw new ApiError(404, "care_request_not_found");
  } else {
    const cand = await ownCandidate(c);
    if (!cand) throw new ApiError(422, "care_report_target_required");
    source = "candidate";
  }
  const severity = input.kind === "safety" ? "critical" : "medium";
  const [row] = (await db.execute(sql`INSERT INTO care_incidents (candidate_id, placement_id, request_id, reported_by, source, kind, severity, description)
    VALUES (${candidateId}, ${input.placementId ?? null}, ${requestId}, ${user.id}, ${source}, ${input.kind}, ${severity}, ${input.description})
    RETURNING id`)) as unknown as { id: string }[];
  let suspended = false;
  if (input.kind === "safety" && clientOfPlacement && candidateId) {
    suspended = await suspend(db, candidateId, null, "Signalement de sécurité en cours d'examen");
    if (suspended) await audit(c, "care_candidate.auto_suspended", "care_candidate", candidateId, { incidentId: row.id });
  }
  if (source === "client" && candidateId) await alertAdminsOfReports(db, "care", candidateId);
  return c.json({ incident: row, suspended }, 201);
});

async function suspend(db: Db, candidateId: string, actorId: string | null, reason: string) {
  const rows = await db.execute(sql`UPDATE care_candidates SET status = 'suspended', status_reason = ${reason}, suspended_at = now(),
      suspended_by = ${actorId}, updated_at = now()
    WHERE id = ${candidateId} AND status NOT IN ('suspended', 'rejected') RETURNING user_id AS "userId"`);
  const row = rows[0] as { userId: string } | undefined;
  if (row) {
    await notify(db, row.userId, "care.suspended", { fr: "Votre profil NOHIVO HOME SERVICES est suspendu", en: "Your NOHIVO HOME SERVICES profile is suspended" },
      { fr: "Notre équipe va vous contacter.", en: "Our team will contact you." }, "/care/candidater");
  }
  return !!row;
}

/* ------------------------------------------------------------------ */
/* Administration (mounted under /admin/care)                          */
/* ------------------------------------------------------------------ */

careAdminRoutes.use(async (c, next) => {
  requirePermission(c, "care.manage");
  await next();
});

careAdminRoutes.get("/overview", async (c) => {
  const db = c.var.db;
  const [statuses, [counts]] = await Promise.all([
    db.execute(sql`SELECT status, count(*)::int AS n FROM care_candidates GROUP BY status`),
    db.execute(sql`SELECT
        (SELECT count(*) FROM care_requests WHERE status IN ('new', 'in_review'))::int AS "openRequests",
        (SELECT count(*) FROM care_placements WHERE status IN ('trial', 'active'))::int AS "activePlacements",
        (SELECT count(*) FROM care_incidents WHERE status IN ('open', 'investigating'))::int AS "openIncidents",
        (SELECT count(*) FROM care_incidents WHERE status IN ('open', 'investigating') AND severity IN ('high', 'critical'))::int AS "seriousIncidents"`),
  ]);
  return c.json({ statuses, ...counts });
});

careAdminRoutes.get("/candidates", async (c) => {
  const { status, q } = parseQuery(c, z.object({ status: z.enum(CARE_STATUSES).optional(), q: z.string().trim().max(80).optional() }));
  const rows = await c.var.db.execute(sql`
    SELECT ca.id, ca.status, u.first_name || ' ' || u.last_name AS name, u.phone, u.email, ci.name AS city, ca.headline,
           ca.submitted_at AS "submittedAt", ca.updated_at AS "updatedAt",
           coalesce((SELECT string_agg(t.name_fr, ', ' ORDER BY t.sort_order) FROM care_candidate_trades ct JOIN care_trades t ON t.slug = ct.trade_slug
             WHERE ct.candidate_id = ca.id), '') AS trades,
           EXISTS (SELECT 1 FROM care_candidate_trades ct JOIN care_trades t ON t.slug = ct.trade_slug WHERE ct.candidate_id = ca.id AND t.child_care) AS "childCare",
           (SELECT count(*) FROM care_incidents i WHERE i.candidate_id = ca.id AND i.status IN ('open', 'investigating'))::int AS "openIncidents"
    FROM care_candidates ca JOIN users u ON u.id = ca.user_id JOIN cities ci ON ci.id = ca.city_id
    WHERE TRUE ${status ? sql`AND ca.status = ${status}` : sql``}
      ${q ? sql`AND (u.first_name || ' ' || u.last_name || ' ' || coalesce(u.phone, '') || ' ' || coalesce(u.email, '')) ILIKE ${"%" + q + "%"}` : sql``}
    ORDER BY ca.updated_at DESC LIMIT 200`);
  return c.json({ candidates: rows });
});

careAdminRoutes.get("/candidates/:id", async (c) => {
  const id = idParam(c);
  const db = c.var.db;
  const [candidate] = await db.execute(sql`
    SELECT ca.id, ca.status, ca.status_reason AS "statusReason", ca.user_id AS "userId", u.first_name AS "firstName", u.last_name AS "lastName",
           u.phone, u.email, u.status AS "accountStatus", ci.name AS city, ca.district, ca.headline, ca.bio, ca.experience_years AS "experienceYears",
           ca.skills, ca.languages, ca.availability, ca.photo_key AS "photoKey", ca.submitted_at AS "submittedAt", ca.validated_at AS "validatedAt",
           ca.suspended_at AS "suspendedAt", ca.rating_avg::float8 AS "ratingAvg", ca.rating_count AS "ratingCount", ca.created_at AS "createdAt",
           coalesce((SELECT json_agg(json_build_object('slug', t.slug, 'name', t.name_fr, 'childCare', t.child_care) ORDER BY t.sort_order)
             FROM care_candidate_trades ct JOIN care_trades t ON t.slug = ct.trade_slug WHERE ct.candidate_id = ca.id), '[]') AS trades
    FROM care_candidates ca JOIN users u ON u.id = ca.user_id JOIN cities ci ON ci.id = ca.city_id WHERE ca.id = ${id}`);
  if (!candidate) throw new ApiError(404, "care_candidate_not_found");
  const [documents, references, interviews, checks, trainings, placements, incidents] = await Promise.all([
    db.execute(sql`SELECT id, kind, file_name AS "fileName", status, review_note AS "reviewNote", created_at AS "createdAt"
      FROM care_documents WHERE candidate_id = ${id} ORDER BY created_at DESC`),
    db.execute(sql`SELECT r.id, r.kind, r.name, r.phone, r.relation, r.child_care AS "childCare", r.status, r.notes, r.checked_at AS "checkedAt",
        u.first_name || ' ' || u.last_name AS "checkedBy"
      FROM care_references r LEFT JOIN users u ON u.id = r.checked_by WHERE r.candidate_id = ${id} ORDER BY r.created_at`),
    db.execute(sql`SELECT i.id, i.scheduled_at AS "scheduledAt", i.mode, i.place, i.status, i.outcome, i.notes,
        u.first_name || ' ' || u.last_name AS interviewer
      FROM care_interviews i LEFT JOIN users u ON u.id = i.interviewer_id WHERE i.candidate_id = ${id} ORDER BY i.scheduled_at DESC`),
    db.execute(sql`SELECT k.step, k.result, k.note, k.checked_at AS "checkedAt", u.first_name || ' ' || u.last_name AS "checkedBy"
      FROM care_checks k LEFT JOIN users u ON u.id = k.checked_by WHERE k.candidate_id = ${id}`),
    db.execute(sql`SELECT id, module, starts_on AS "startsOn", ends_on AS "endsOn", status, notes FROM care_trainings
      WHERE candidate_id = ${id} ORDER BY created_at DESC`),
    db.execute(sql`SELECT p.id, p.status, p.starts_on AS "startsOn", p.ends_on AS "endsOn", r.id AS "requestId",
        u.first_name || ' ' || u.last_name AS client, ci.name AS city
      FROM care_placements p JOIN care_requests r ON r.id = p.request_id JOIN users u ON u.id = r.client_id JOIN cities ci ON ci.id = r.city_id
      WHERE p.candidate_id = ${id} ORDER BY p.created_at DESC`),
    db.execute(sql`SELECT id, kind, severity, status, source, description, created_at AS "createdAt" FROM care_incidents
      WHERE candidate_id = ${id} ORDER BY created_at DESC`),
  ]);
  return c.json({ candidate, requiredSteps: await requiredSteps(db, id), documents, references, interviews, checks, trainings, placements, incidents });
});

careAdminRoutes.get("/documents/:id/file", async (c) => {
  const id = idParam(c);
  const [doc] = (await c.var.db.execute(sql`SELECT id, object_key AS "objectKey", file_name AS "fileName" FROM care_documents WHERE id = ${id}`)) as unknown as {
    id: string; objectKey: string; fileName: string;
  }[];
  if (!doc) throw new ApiError(404, "document_not_found");
  const object = await getObject(c.env, c.var.db, doc.objectKey);
  if (!object) throw new ApiError(404, "file_missing");
  await audit(c, "care_document.viewed", "care_document", doc.id);
  return new Response(object.body, {
    headers: {
      "Content-Type": object.contentType,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
      "Content-Disposition": `inline; filename="${doc.fileName.replace(/["\r\n]/g, "")}"`,
    },
  });
});

careAdminRoutes.post("/documents/:id/review", async (c) => {
  const actor = requireUser(c);
  const id = idParam(c);
  const { status, note } = await parseBody(c, z.object({ status: z.enum(["approved", "rejected"]), note: z.string().trim().max(500).optional() }));
  const rows = await c.var.db.execute(sql`UPDATE care_documents SET status = ${status}, review_note = ${note ?? null},
      reviewed_by = ${actor.id}, reviewed_at = now() WHERE id = ${id} RETURNING id`);
  if (!rows.length) throw new ApiError(404, "document_not_found");
  await audit(c, "care_document." + status, "care_document", id, { note });
  return c.json({ ok: true });
});

careAdminRoutes.post("/references/:id", async (c) => {
  const actor = requireUser(c);
  const id = idParam(c);
  const input = await parseBody(c, z.object({ status: z.enum(["confirmed", "unreachable", "negative"]), notes: z.string().trim().max(2000).optional() }));
  const rows = await c.var.db.execute(sql`UPDATE care_references SET status = ${input.status}, notes = ${input.notes ?? null},
      checked_by = ${actor.id}, checked_at = now() WHERE id = ${id} RETURNING candidate_id AS "candidateId"`);
  if (!rows.length) throw new ApiError(404, "not_found");
  await audit(c, "care_reference." + input.status, "care_candidate", (rows[0] as { candidateId: string }).candidateId, { referenceId: id });
  return c.json({ ok: true });
});

/** Moves a file through the working steps. Validation, refusal and suspension have their own routes. */
careAdminRoutes.post("/candidates/:id/status", async (c) => {
  const id = idParam(c);
  const { status, note } = await parseBody(c, z.object({
    status: z.enum(["verifying", "training", "awaiting_validation"]),
    note: z.string().trim().max(1000).optional(),
  }));
  const db = c.var.db;
  // A suspended professional goes back to the queue and must be validated again.
  const rows = await db.execute(sql`UPDATE care_candidates SET status = ${status}, status_reason = ${note ?? null}, updated_at = now()
    WHERE id = ${id} AND status IN ('verifying', 'training', 'awaiting_validation', 'suspended') RETURNING user_id AS "userId"`);
  const row = rows[0] as { userId: string } | undefined;
  if (!row) throw new ApiError(409, "care_status_invalid");
  await audit(c, "care_candidate.status", "care_candidate", id, { status, note });
  const text = {
    verifying: { fr: "Votre dossier NOHIVO HOME SERVICES est en vérification", en: "Your NOHIVO HOME SERVICES file is being checked" },
    training: { fr: "Votre formation NOHIVO HOME SERVICES commence", en: "Your NOHIVO HOME SERVICES training is starting" },
    awaiting_validation: { fr: "Votre dossier NOHIVO HOME SERVICES attend la validation finale", en: "Your NOHIVO HOME SERVICES file awaits final validation" },
  }[status];
  await notify(db, row.userId, "care.status", text, null, "/care/candidater");
  return c.json({ ok: true });
});

const checkPreconditions: Record<string, (db: Db, id: string) => Promise<string | null>> = {
  identity: async (db, id) => ((await db.execute(sql`SELECT 1 FROM care_documents WHERE candidate_id = ${id} AND kind = 'identity' AND status = 'approved'`)).length
    ? null : "care_identity_not_approved"),
  documents: async (db, id) => ((await db.execute(sql`SELECT 1 FROM care_documents WHERE candidate_id = ${id} AND status = 'pending'`)).length
    ? "care_documents_pending" : null),
  references: async (db, id) => {
    const [r] = (await db.execute(sql`SELECT count(*) FILTER (WHERE status = 'confirmed')::int AS ok, count(*) FILTER (WHERE status = 'negative')::int AS bad
      FROM care_references WHERE candidate_id = ${id}`)) as unknown as { ok: number; bad: number }[];
    return r.ok >= MIN_REFERENCES ? null : "care_references_not_confirmed";
  },
  interview: async (db, id) => ((await db.execute(sql`SELECT 1 FROM care_interviews WHERE candidate_id = ${id} AND status = 'done' AND outcome = 'passed'`)).length
    ? null : "care_interview_not_passed"),
  training: async (db, id) => ((await db.execute(sql`SELECT 1 FROM care_trainings WHERE candidate_id = ${id} AND status = 'passed'`)).length
    ? null : "care_training_not_passed"),
  criminal_record: async (db, id) => ((await db.execute(sql`SELECT 1 FROM care_documents WHERE candidate_id = ${id} AND kind = 'criminal_record' AND status = 'approved'`)).length
    ? null : "care_criminal_record_not_approved"),
  child_references: async (db, id) => {
    const [r] = (await db.execute(sql`SELECT count(*)::int AS n FROM care_references WHERE candidate_id = ${id} AND child_care AND status = 'confirmed'`)) as unknown as { n: number }[];
    return r.n >= MIN_REFERENCES ? null : "care_child_references_not_confirmed";
  },
};

/** Records the result of a check. A check can only be passed when what it rests on has been done. */
careAdminRoutes.post("/candidates/:id/checks", async (c) => {
  const actor = requireUser(c);
  const id = idParam(c);
  const input = await parseBody(c, z.object({ step: z.enum(STEPS), result: z.enum(["passed", "failed"]), note: z.string().trim().max(2000).optional() }));
  const db = c.var.db;
  const [cand] = (await db.execute(sql`SELECT status FROM care_candidates WHERE id = ${id}`)) as unknown as { status: string }[];
  if (!cand) throw new ApiError(404, "care_candidate_not_found");
  if (cand.status === "candidate" || cand.status === "rejected") throw new ApiError(409, "care_status_invalid");
  if (input.result === "passed") {
    const failed = await checkPreconditions[input.step]?.(db, id);
    if (failed) throw new ApiError(422, failed);
  }
  if (input.result === "failed" && !input.note) throw new ApiError(422, "reason_required");
  await db.execute(sql`INSERT INTO care_checks (candidate_id, step, result, note, checked_by) VALUES (${id}, ${input.step}, ${input.result}, ${input.note ?? null}, ${actor.id})
    ON CONFLICT (candidate_id, step) DO UPDATE SET result = EXCLUDED.result, note = EXCLUDED.note, checked_by = EXCLUDED.checked_by, checked_at = now()`);
  // A validated professional who fails a required check is taken off the app until validated again.
  if (input.result === "failed" && cand.status === "validated" && (await requiredSteps(db, id)).includes(input.step)) {
    await db.execute(sql`UPDATE care_candidates SET status = 'awaiting_validation', status_reason = ${input.note!}, updated_at = now() WHERE id = ${id}`);
  }
  await audit(c, "care_check." + input.result, "care_candidate", id, { step: input.step, note: input.note });
  return c.json({ ok: true });
});

careAdminRoutes.post("/candidates/:id/interviews", async (c) => {
  const actor = requireUser(c);
  const id = idParam(c);
  const input = await parseBody(c, z.object({
    scheduledAt: z.string().datetime({ offset: true }),
    mode: z.enum(["in_person", "video", "phone"]),
    place: z.string().trim().max(255).optional(),
  }));
  const db = c.var.db;
  const [cand] = (await db.execute(sql`SELECT user_id AS "userId", status FROM care_candidates WHERE id = ${id}`)) as unknown as { userId: string; status: string }[];
  if (!cand) throw new ApiError(404, "care_candidate_not_found");
  if (cand.status === "candidate" || cand.status === "rejected") throw new ApiError(409, "care_status_invalid");
  const [row] = await db.execute(sql`INSERT INTO care_interviews (candidate_id, scheduled_at, mode, place, interviewer_id)
    VALUES (${id}, ${input.scheduledAt}, ${input.mode}, ${input.place ?? null}, ${actor.id}) RETURNING id`);
  await notify(db, cand.userId, "care.interview", { fr: "Entretien NOHIVO HOME SERVICES programmé", en: "NOHIVO HOME SERVICES interview scheduled" },
    { fr: "Consultez la date et le lieu dans votre dossier.", en: "See the date and place in your file." }, "/care/candidater");
  await audit(c, "care_interview.scheduled", "care_candidate", id, input);
  return c.json({ interview: row }, 201);
});

careAdminRoutes.patch("/interviews/:id", async (c) => {
  const id = idParam(c);
  const input = await parseBody(c, z.object({
    status: z.enum(["scheduled", "done", "missed", "cancelled"]),
    outcome: z.enum(["passed", "failed"]).nullable().optional(),
    notes: z.string().trim().max(4000).optional(),
  }));
  if (input.outcome && input.status !== "done") throw new ApiError(422, "care_outcome_needs_done");
  const rows = await c.var.db.execute(sql`UPDATE care_interviews SET status = ${input.status}, outcome = ${input.outcome ?? null}, notes = ${input.notes ?? null}
    WHERE id = ${id} RETURNING candidate_id AS "candidateId"`);
  if (!rows.length) throw new ApiError(404, "not_found");
  await audit(c, "care_interview.updated", "care_candidate", (rows[0] as { candidateId: string }).candidateId, { interviewId: id, status: input.status, outcome: input.outcome });
  return c.json({ ok: true });
});

const dateStr = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

careAdminRoutes.post("/candidates/:id/trainings", async (c) => {
  const actor = requireUser(c);
  const id = idParam(c);
  const input = await parseBody(c, z.object({
    module: z.string().trim().min(2).max(160),
    startsOn: dateStr.optional().nullable(),
    endsOn: dateStr.optional().nullable(),
  }));
  const exists = await c.var.db.execute(sql`SELECT 1 FROM care_candidates WHERE id = ${id} AND status NOT IN ('candidate', 'rejected')`);
  if (!exists.length) throw new ApiError(409, "care_status_invalid");
  const [row] = await c.var.db.execute(sql`INSERT INTO care_trainings (candidate_id, module, starts_on, ends_on, recorded_by)
    VALUES (${id}, ${input.module}, ${input.startsOn ?? null}, ${input.endsOn ?? null}, ${actor.id}) RETURNING id`);
  await audit(c, "care_training.planned", "care_candidate", id, input);
  return c.json({ training: row }, 201);
});

careAdminRoutes.patch("/trainings/:id", async (c) => {
  const id = idParam(c);
  const input = await parseBody(c, z.object({ status: z.enum(["planned", "in_progress", "passed", "failed"]), notes: z.string().trim().max(2000).optional() }));
  const rows = await c.var.db.execute(sql`UPDATE care_trainings SET status = ${input.status}, notes = ${input.notes ?? null}
    WHERE id = ${id} RETURNING candidate_id AS "candidateId"`);
  if (!rows.length) throw new ApiError(404, "not_found");
  await audit(c, "care_training." + input.status, "care_candidate", (rows[0] as { candidateId: string }).candidateId, { trainingId: id });
  return c.json({ ok: true });
});

/** Final validation: refused while any required check is missing or failed. */
careAdminRoutes.post("/candidates/:id/validate", async (c) => {
  const actor = requireUser(c);
  const id = idParam(c);
  const db = c.var.db;
  const [cand] = (await db.execute(sql`SELECT ca.status, ca.user_id AS "userId", u.status AS "accountStatus" FROM care_candidates ca JOIN users u ON u.id = ca.user_id
    WHERE ca.id = ${id}`)) as unknown as { status: string; userId: string; accountStatus: string }[];
  if (!cand) throw new ApiError(404, "care_candidate_not_found");
  if (cand.status !== "awaiting_validation") throw new ApiError(409, "care_not_awaiting_validation");
  if (cand.accountStatus !== "active") throw new ApiError(409, "account_not_active");
  const required = await requiredSteps(db, id);
  const passed = new Set(((await db.execute(sql`SELECT step FROM care_checks WHERE candidate_id = ${id} AND result = 'passed'`)) as unknown as { step: string }[]).map((r) => r.step));
  const missing = required.filter((s) => !passed.has(s));
  if (missing.length) {
    return c.json({ error: "care_checks_incomplete", missing }, 422);
  }
  // The documents and references that the checks rest on must still hold.
  for (const step of required) {
    const failed = await checkPreconditions[step]?.(db, id);
    if (failed) throw new ApiError(422, failed);
  }
  await db.transaction(async (tx) => {
    await tx.execute(sql`INSERT INTO care_checks (candidate_id, step, result, checked_by) VALUES (${id}, 'final', 'passed', ${actor.id})
      ON CONFLICT (candidate_id, step) DO UPDATE SET result = 'passed', note = NULL, checked_by = EXCLUDED.checked_by, checked_at = now()`);
    await tx.execute(sql`UPDATE care_candidates SET status = 'validated', status_reason = NULL, validated_at = now(), validated_by = ${actor.id},
        suspended_at = NULL, suspended_by = NULL, updated_at = now() WHERE id = ${id}`);
  });
  await audit(c, "care_candidate.validated", "care_candidate", id);
  await notify(db, cand.userId, "care.validated", { fr: "Vous êtes validé NOHIVO HOME SERVICES", en: "You are a validated NOHIVO HOME SERVICES professional" },
    { fr: "Votre profil est maintenant visible des clients.", en: "Your profile is now visible to clients." }, "/care/candidater");
  return c.json({ ok: true });
});

careAdminRoutes.post("/candidates/:id/reject", async (c) => {
  const id = idParam(c);
  const { reason } = await parseBody(c, z.object({ reason: z.string().trim().min(3).max(1000) }));
  const rows = await c.var.db.execute(sql`UPDATE care_candidates SET status = 'rejected', status_reason = ${reason}, updated_at = now()
    WHERE id = ${id} AND status <> 'rejected' RETURNING user_id AS "userId"`);
  const row = rows[0] as { userId: string } | undefined;
  if (!row) throw new ApiError(409, "care_status_invalid");
  await audit(c, "care_candidate.rejected", "care_candidate", id, { reason });
  await notify(c.var.db, row.userId, "care.rejected", { fr: "Votre candidature NOHIVO HOME SERVICES n'a pas été retenue", en: "Your NOHIVO HOME SERVICES application was not accepted" },
    { fr: reason, en: reason }, "/care/candidater");
  return c.json({ ok: true });
});

/** Immediate suspension: the profile leaves the app at once. */
careAdminRoutes.post("/candidates/:id/suspend", async (c) => {
  const actor = requireUser(c);
  const id = idParam(c);
  const { reason } = await parseBody(c, z.object({ reason: z.string().trim().min(3).max(1000) }));
  const done = await suspend(c.var.db, id, actor.id, reason);
  if (!done) throw new ApiError(409, "care_status_invalid");
  await audit(c, "care_candidate.suspended", "care_candidate", id, { reason });
  return c.json({ ok: true });
});

/* ---------------- Trades ---------------- */

careAdminRoutes.get("/trades", async (c) => {
  const rows = await c.var.db.execute(sql`SELECT slug, name_fr AS "nameFr", name_en AS "nameEn", description_fr AS "descriptionFr", description_en AS "descriptionEn",
      child_care AS "childCare", sort_order AS "sortOrder", active FROM care_trades ORDER BY sort_order, name_fr`);
  return c.json({ trades: rows });
});

const tradeSchema = z.object({
  slug: z.string().trim().regex(/^[a-z0-9-]{2,60}$/),
  nameFr: z.string().trim().min(2).max(120),
  nameEn: z.string().trim().min(2).max(120),
  descriptionFr: z.string().trim().max(500).optional().nullable(),
  descriptionEn: z.string().trim().max(500).optional().nullable(),
  childCare: z.boolean(),
  sortOrder: z.number().int().min(0).max(10000).default(100),
  active: z.boolean().default(true),
});

/** Adds or updates a trade. A trade that becomes a childcare trade sends its validated professionals back for the reinforced checks. */
careAdminRoutes.put("/trades", async (c) => {
  const t = await parseBody(c, tradeSchema);
  const db = c.var.db;
  await db.execute(sql`INSERT INTO care_trades (slug, name_fr, name_en, description_fr, description_en, child_care, sort_order, active)
    VALUES (${t.slug}, ${t.nameFr}, ${t.nameEn}, ${t.descriptionFr ?? null}, ${t.descriptionEn ?? null}, ${t.childCare}, ${t.sortOrder}, ${t.active})
    ON CONFLICT (slug) DO UPDATE SET name_fr = EXCLUDED.name_fr, name_en = EXCLUDED.name_en, description_fr = EXCLUDED.description_fr,
      description_en = EXCLUDED.description_en, child_care = EXCLUDED.child_care, sort_order = EXCLUDED.sort_order, active = EXCLUDED.active`);
  if (t.childCare) {
    await db.execute(sql`UPDATE care_candidates ca SET status = 'awaiting_validation', status_reason = 'Contrôles renforcés garde d''enfants à faire', updated_at = now()
      WHERE ca.status = 'validated' AND EXISTS (SELECT 1 FROM care_candidate_trades ct WHERE ct.candidate_id = ca.id AND ct.trade_slug = ${t.slug})
        AND NOT (SELECT bool_and(EXISTS (SELECT 1 FROM care_checks k WHERE k.candidate_id = ca.id AND k.step = s AND k.result = 'passed'))
                 FROM unnest(ARRAY['criminal_record', 'child_references', 'child_safety_training']) AS s)`);
  }
  await audit(c, "care_trade.saved", "care_trade", null, t);
  return c.json({ ok: true });
});

/* ---------------- Requests and placements ---------------- */

careAdminRoutes.get("/requests", async (c) => {
  const { status } = parseQuery(c, z.object({ status: z.enum(["new", "in_review", "proposed", "placed", "closed", "cancelled"]).optional() }));
  const rows = await c.var.db.execute(sql`SELECT r.id, r.status, t.name_fr AS trade, t.child_care AS "childCare", r.schedule, r.start_date AS "startDate",
      ci.name AS city, r.district, u.first_name || ' ' || u.last_name AS client, u.phone, r.created_at AS "createdAt",
      (SELECT count(*) FROM care_placements p WHERE p.request_id = r.id AND p.status <> 'declined')::int AS placements
    FROM care_requests r JOIN care_trades t ON t.slug = r.trade_slug JOIN cities ci ON ci.id = r.city_id JOIN users u ON u.id = r.client_id
    WHERE TRUE ${status ? sql`AND r.status = ${status}` : sql`AND r.status IN ('new', 'in_review', 'proposed')`}
    ORDER BY r.created_at ASC LIMIT 200`);
  return c.json({ requests: rows });
});

careAdminRoutes.get("/requests/:id", async (c) => {
  const id = idParam(c);
  const db = c.var.db;
  const [request] = await db.execute(sql`SELECT r.id, r.status, r.trade_slug AS "tradeSlug", t.name_fr AS trade, t.child_care AS "childCare", r.schedule,
      r.start_date AS "startDate", r.tasks, r.details, r.children_count AS "childrenCount", r.children_ages AS "childrenAges", r.city_id AS "cityId",
      ci.name AS city, r.district, r.address, r.admin_note AS "adminNote", r.preferred_candidate_id AS "preferredCandidateId", r.created_at AS "createdAt",
      u.first_name || ' ' || u.last_name AS client, u.phone, u.email
    FROM care_requests r JOIN care_trades t ON t.slug = r.trade_slug JOIN cities ci ON ci.id = r.city_id JOIN users u ON u.id = r.client_id WHERE r.id = ${id}`);
  if (!request) throw new ApiError(404, "care_request_not_found");
  const req = request as { tradeSlug: string; cityId: string };
  const [placements, matches, incidents] = await Promise.all([
    db.execute(sql`SELECT p.id, p.status, p.starts_on AS "startsOn", p.ends_on AS "endsOn", p.terms, ca.id AS "candidateId",
        u.first_name || ' ' || u.last_name AS name, u.phone
      FROM care_placements p JOIN care_candidates ca ON ca.id = p.candidate_id JOIN users u ON u.id = ca.user_id
      WHERE p.request_id = ${id} ORDER BY p.created_at DESC`),
    // Validated professionals of the trade, in the same city first.
    db.execute(sql`SELECT ca.id, u.first_name || ' ' || u.last_name AS name, ci.name AS city, ca.district, ca.experience_years AS "experienceYears",
        ca.availability, ca.rating_avg::float8 AS "ratingAvg"
      FROM care_candidates ca JOIN users u ON u.id = ca.user_id JOIN cities ci ON ci.id = ca.city_id
      WHERE ca.status = 'validated' AND EXISTS (SELECT 1 FROM care_candidate_trades ct WHERE ct.candidate_id = ca.id AND ct.trade_slug = ${req.tradeSlug})
      ORDER BY (ca.city_id = ${req.cityId}) DESC, ca.rating_avg DESC LIMIT 30`),
    db.execute(sql`SELECT id, kind, severity, status, description, created_at AS "createdAt" FROM care_incidents WHERE request_id = ${id} ORDER BY created_at DESC`),
  ]);
  return c.json({ request, placements, matches, incidents });
});

careAdminRoutes.patch("/requests/:id", async (c) => {
  const id = idParam(c);
  const input = await parseBody(c, z.object({
    status: z.enum(["new", "in_review", "proposed", "placed", "closed", "cancelled"]),
    adminNote: z.string().trim().max(4000).optional().nullable(),
  }));
  const rows = await c.var.db.execute(sql`UPDATE care_requests SET status = ${input.status}, admin_note = ${input.adminNote ?? null}, updated_at = now()
    WHERE id = ${id} RETURNING client_id AS "clientId"`);
  if (!rows.length) throw new ApiError(404, "care_request_not_found");
  await audit(c, "care_request.updated", "care_request", id, { status: input.status });
  return c.json({ ok: true });
});

/** Proposes a validated professional to the client. */
careAdminRoutes.post("/requests/:id/placements", async (c) => {
  const actor = requireUser(c);
  const id = idParam(c);
  const input = await parseBody(c, z.object({
    candidateId: uuid,
    startsOn: dateStr.optional().nullable(),
    terms: z.string().trim().max(4000).optional().nullable(),
  }));
  const db = c.var.db;
  const [req] = (await db.execute(sql`SELECT client_id AS "clientId", trade_slug AS "tradeSlug", status FROM care_requests WHERE id = ${id}`)) as unknown as {
    clientId: string; tradeSlug: string; status: string;
  }[];
  if (!req) throw new ApiError(404, "care_request_not_found");
  if (!["new", "in_review", "proposed"].includes(req.status)) throw new ApiError(409, "care_request_status_invalid");
  const ok = await db.execute(sql`SELECT 1 FROM care_candidates ca WHERE ca.id = ${input.candidateId} AND ca.status = 'validated'
    AND EXISTS (SELECT 1 FROM care_candidate_trades ct WHERE ct.candidate_id = ca.id AND ct.trade_slug = ${req.tradeSlug})`);
  if (!ok.length) throw new ApiError(422, "care_candidate_not_validated");
  const [row] = await db.execute(sql`INSERT INTO care_placements (request_id, candidate_id, starts_on, terms, created_by)
    VALUES (${id}, ${input.candidateId}, ${input.startsOn ?? null}, ${input.terms ?? null}, ${actor.id}) RETURNING id`);
  await db.execute(sql`UPDATE care_requests SET status = 'proposed', updated_at = now() WHERE id = ${id}`);
  await audit(c, "care_placement.proposed", "care_request", id, { candidateId: input.candidateId });
  await notify(db, req.clientId, "care.proposed", { fr: "NOHIVO HOME SERVICES vous propose un professionnel", en: "NOHIVO HOME SERVICES has a professional for you" },
    { fr: "Consultez la proposition et répondez.", en: "See the proposal and reply." }, "/care/demandes");
  return c.json({ placement: row }, 201);
});

careAdminRoutes.patch("/placements/:id", async (c) => {
  const id = idParam(c);
  const input = await parseBody(c, z.object({
    status: z.enum(["proposed", "trial", "active", "ended", "interrupted", "declined"]),
    startsOn: dateStr.optional().nullable(),
    endsOn: dateStr.optional().nullable(),
    terms: z.string().trim().max(4000).optional().nullable(),
  }));
  const db = c.var.db;
  if (input.status === "trial" || input.status === "active") {
    const ok = await db.execute(sql`SELECT 1 FROM care_placements p JOIN care_candidates ca ON ca.id = p.candidate_id WHERE p.id = ${id} AND ca.status = 'validated'`);
    if (!ok.length) throw new ApiError(422, "care_candidate_not_validated");
  }
  const rows = await db.execute(sql`UPDATE care_placements SET status = ${input.status},
      starts_on = coalesce(${input.startsOn ?? null}::date, starts_on), ends_on = coalesce(${input.endsOn ?? null}::date, ends_on),
      terms = coalesce(${input.terms ?? null}, terms), updated_at = now()
    WHERE id = ${id} RETURNING request_id AS "requestId"`);
  if (!rows.length) throw new ApiError(404, "care_placement_not_found");
  if (input.status === "trial" || input.status === "active") {
    await db.execute(sql`UPDATE care_requests SET status = 'placed', updated_at = now() WHERE id = ${(rows[0] as { requestId: string }).requestId}`);
  }
  await audit(c, "care_placement.updated", "care_placement", id, { status: input.status });
  return c.json({ ok: true });
});

careAdminRoutes.get("/placements", async (c) => {
  const rows = await c.var.db.execute(sql`SELECT p.id, p.status, p.starts_on AS "startsOn", p.ends_on AS "endsOn", r.id AS "requestId", t.name_fr AS trade,
      uc.first_name || ' ' || uc.last_name AS client, up.first_name || ' ' || up.last_name AS professional, ca.id AS "candidateId", ca.status AS "candidateStatus",
      ci.name AS city
    FROM care_placements p JOIN care_requests r ON r.id = p.request_id JOIN care_trades t ON t.slug = r.trade_slug JOIN users uc ON uc.id = r.client_id
      JOIN care_candidates ca ON ca.id = p.candidate_id JOIN users up ON up.id = ca.user_id JOIN cities ci ON ci.id = r.city_id
    WHERE p.status IN ('proposed', 'trial', 'active') ORDER BY p.updated_at DESC LIMIT 200`);
  return c.json({ placements: rows });
});

/* ---------------- Incidents ---------------- */

careAdminRoutes.get("/incidents", async (c) => {
  const { status } = parseQuery(c, z.object({ status: z.enum(["open", "investigating", "resolved", "dismissed"]).optional() }));
  const rows = await c.var.db.execute(sql`SELECT i.id, i.kind, i.severity, i.status, i.source, i.description, i.resolution, i.created_at AS "createdAt",
      i.candidate_id AS "candidateId", i.request_id AS "requestId", i.placement_id AS "placementId",
      ur.first_name || ' ' || ur.last_name AS "reportedBy", up.first_name || ' ' || up.last_name AS professional, ca.status AS "candidateStatus"
    FROM care_incidents i LEFT JOIN users ur ON ur.id = i.reported_by LEFT JOIN care_candidates ca ON ca.id = i.candidate_id LEFT JOIN users up ON up.id = ca.user_id
    WHERE TRUE ${status ? sql`AND i.status = ${status}` : sql`AND i.status IN ('open', 'investigating')`}
    ORDER BY (i.severity = 'critical') DESC, (i.severity = 'high') DESC, i.created_at ASC LIMIT 200`);
  return c.json({ incidents: rows });
});

careAdminRoutes.post("/incidents", async (c) => {
  const actor = requireUser(c);
  const input = await parseBody(c, z.object({
    candidateId: uuid.optional().nullable(),
    requestId: uuid.optional().nullable(),
    placementId: uuid.optional().nullable(),
    kind: z.enum(["complaint", "incident", "safety", "quality"]),
    severity: z.enum(["low", "medium", "high", "critical"]),
    description: z.string().trim().min(5).max(4000),
    suspend: z.boolean().default(false),
  }));
  const [row] = (await c.var.db.execute(sql`INSERT INTO care_incidents (candidate_id, placement_id, request_id, reported_by, source, kind, severity, description)
    VALUES (${input.candidateId ?? null}, ${input.placementId ?? null}, ${input.requestId ?? null}, ${actor.id}, 'admin', ${input.kind}, ${input.severity}, ${input.description})
    RETURNING id`)) as unknown as { id: string }[];
  if (input.suspend && input.candidateId) await suspend(c.var.db, input.candidateId, actor.id, input.description.slice(0, 500));
  await audit(c, "care_incident.recorded", "care_incident", row.id, { kind: input.kind, severity: input.severity, suspend: input.suspend });
  return c.json({ incident: row }, 201);
});

careAdminRoutes.patch("/incidents/:id", async (c) => {
  const actor = requireUser(c);
  const id = idParam(c);
  const input = await parseBody(c, z.object({
    status: z.enum(["open", "investigating", "resolved", "dismissed"]),
    resolution: z.string().trim().max(4000).optional().nullable(),
  }));
  if ((input.status === "resolved" || input.status === "dismissed") && !input.resolution) throw new ApiError(422, "reason_required");
  const closing = input.status === "resolved" || input.status === "dismissed";
  const rows = await c.var.db.execute(sql`UPDATE care_incidents SET status = ${input.status}, resolution = ${input.resolution ?? null}, handled_by = ${actor.id},
      resolved_at = ${closing ? sql`now()` : sql`NULL`} WHERE id = ${id} RETURNING id`);
  if (!rows.length) throw new ApiError(404, "not_found");
  await audit(c, "care_incident." + input.status, "care_incident", id, { resolution: input.resolution });
  return c.json({ ok: true });
});

/* ---------------- Terms ---------------- */

careAdminRoutes.put("/terms/:country", async (c) => {
  const actor = requireUser(c);
  const country = (c.req.param("country") ?? "").toUpperCase();
  const input = await parseBody(c, z.object({
    pricingFr: z.string().trim().max(10000).nullable(),
    pricingEn: z.string().trim().max(10000).nullable(),
    contractFr: z.string().trim().max(30000).nullable(),
    contractEn: z.string().trim().max(30000).nullable(),
  }));
  const ok = await c.var.db.execute(sql`SELECT 1 FROM countries WHERE code = ${country}`);
  if (!ok.length) throw new ApiError(422, "country_unavailable");
  await c.var.db.execute(sql`INSERT INTO care_terms (country_code, pricing_fr, pricing_en, contract_fr, contract_en, updated_by, updated_at)
    VALUES (${country}, ${input.pricingFr}, ${input.pricingEn}, ${input.contractFr}, ${input.contractEn}, ${actor.id}, now())
    ON CONFLICT (country_code) DO UPDATE SET pricing_fr = EXCLUDED.pricing_fr, pricing_en = EXCLUDED.pricing_en, contract_fr = EXCLUDED.contract_fr,
      contract_en = EXCLUDED.contract_en, updated_by = EXCLUDED.updated_by, updated_at = now()`);
  await audit(c, "care_terms.updated", "country", country);
  return c.json({ ok: true });
});
