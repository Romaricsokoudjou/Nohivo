import { Hono } from "hono";
import { sql } from "drizzle-orm";
import { z } from "zod";
import type { AppEnv } from "../env";
import type { Database } from "../db/client";
import { ApiError, parseBody } from "../lib/http";
import { requirePermission } from "../lib/session";
import { audit } from "../lib/audit";
import { getSetting, setSetting } from "../lib/money";
import { adminsWith } from "../lib/place";
import { notify } from "../lib/notify";
import { getObject, putObject } from "../lib/storage";
import { randomToken } from "../lib/crypto";

/**
 * REJOINDRE NOHIVO (Romaric, 2026-12-22, étape 2 de son plan) : coordonnées officielles de NOHIVO et demandes
 * « Devenir partenaire » des entreprises. Les deux adresses e-mail viennent de son cahier des charges ; WhatsApp,
 * téléphone, bureau et réseaux sociaux restent vides tant que l'administrateur ne les a pas saisis
 * (« Ne pas inventer de coordonnées manquantes »).
 */
const CONTACTS_KEY = "contact_info";

const optionalText = (max: number) => z.string().trim().max(max).transform((v) => v || null).nullable().optional();
const optionalUrl = z.string().trim().max(300).refine((v) => v === "" || /^https:\/\/[^\s]+$/i.test(v), "url_invalid")
  .transform((v) => v || null).nullable().optional();

export const contactsSchema = z.object({
  emailContact: z.string().trim().email().max(200),
  emailPro: z.string().trim().email().max(200),
  whatsapp: optionalText(40),
  phone: optionalText(40),
  office: optionalText(300),
  website: optionalUrl,
  facebook: optionalUrl,
  tiktok: optionalUrl,
  instagram: optionalUrl,
  linkedin: optionalUrl,
  youtube: optionalUrl,
});
export type Contacts = z.infer<typeof contactsSchema>;

/** The addresses from his brief, and the two social accounts the site already showed. */
export const DEFAULT_CONTACTS: Contacts = {
  emailContact: "Contact@nohivo.space",
  emailPro: "Nohivopro@gmail.com",
  whatsapp: null,
  phone: null,
  office: null,
  website: "https://nohivo.space",
  facebook: "https://www.facebook.com/share/1MSqj6EPL3/?mibextid=wwXIfr",
  tiktok: "https://www.tiktok.com/@nohivopro",
  instagram: null,
  linkedin: null,
  youtube: null,
};

async function readContacts(db: Database): Promise<Contacts> {
  const stored = await getSetting<Partial<Contacts> | null>(db, CONTACTS_KEY, null);
  return { ...DEFAULT_CONTACTS, ...(stored ?? {}) };
}

const STATUSES = ["new", "in_progress", "accepted", "declined"] as const;

const partnerRequestSchema = z.object({
  companyName: z.string().trim().min(2).max(160),
  sector: z.string().trim().min(2).max(120),
  countryCode: z.string().trim().length(2).toUpperCase(),
  city: z.string().trim().min(2).max(120),
  contactName: z.string().trim().min(2).max(120),
  email: z.string().trim().email().max(200),
  phone: z.string().trim().min(6).max(40).regex(/^[+0-9 ().-]+$/),
  website: optionalUrl,
  message: z.string().trim().min(20).max(3000),
});

export const joinRoutes = new Hono<AppEnv>();

joinRoutes.get("/contacts", async (c) => {
  c.header("Cache-Control", "public, max-age=300");
  return c.json({ contacts: await readContacts(c.var.db) });
});

/** « Devenir partenaire » : open to anyone, signed in or not; the team answers by e-mail or phone. */
joinRoutes.post("/partner-requests", async (c) => {
  const body = await parseBody(c, partnerRequestSchema);
  const db = c.var.db;
  const [country] = (await db.execute(sql`SELECT code FROM countries WHERE code = ${body.countryCode}`)) as unknown as { code: string }[];
  if (!country) throw new ApiError(422, "country_invalid");
  const email = body.email.toLowerCase();
  // The same company writing again the same day is one request, not a flood of them.
  const [recent] = (await db.execute(sql`SELECT id FROM partner_requests
    WHERE lower(email) = ${email} AND created_at > now() - interval '1 day' LIMIT 1`)) as unknown as { id: string }[];
  if (recent) return c.json({ ok: true, id: recent.id });
  const [row] = (await db.execute(sql`INSERT INTO partner_requests
      (company_name, sector, country_code, city, contact_name, email, phone, website, message, user_id)
    VALUES (${body.companyName}, ${body.sector}, ${body.countryCode}, ${body.city}, ${body.contactName}, ${email}, ${body.phone},
      ${body.website ?? null}, ${body.message}, ${c.var.user?.id ?? null})
    RETURNING id`)) as unknown as { id: string }[];
  for (const admin of await adminsWith(db, "catalog.manage")) {
    await notify(db, admin.id, "partner_request",
      { fr: `Nouvelle demande de partenariat : ${body.companyName}`, en: `New partnership request: ${body.companyName}` },
      { fr: `${body.sector} · ${body.city}`, en: `${body.sector} · ${body.city}` }, "/admin/rejoindre");
  }
  return c.json({ ok: true, id: row.id }, 201);
});

export const joinAdminRoutes = new Hono<AppEnv>();

joinAdminRoutes.get("/contacts", async (c) => {
  requirePermission(c, "catalog.manage");
  return c.json({ contacts: await readContacts(c.var.db) });
});

joinAdminRoutes.put("/contacts", async (c) => {
  const actor = requirePermission(c, "catalog.manage");
  const body = await parseBody(c, contactsSchema);
  const db = c.var.db;
  const before = await readContacts(db);
  await setSetting(db, CONTACTS_KEY, body, actor.id);
  await audit(c, "join.contacts_updated", "setting", CONTACTS_KEY, { before, after: body });
  return c.json({ contacts: await readContacts(db) });
});

joinAdminRoutes.get("/partner-requests", async (c) => {
  requirePermission(c, "catalog.manage");
  const status = z.enum(STATUSES).optional().parse(c.req.query("status") || undefined);
  const rows = await c.var.db.execute(sql`
    SELECT r.id, r.company_name AS "companyName", r.sector, r.country_code AS "countryCode", co.name_fr AS "country", r.city,
           r.contact_name AS "contactName", r.email, r.phone, r.website, r.message, r.status, r.admin_note AS "adminNote",
           r.created_at AS "createdAt", r.updated_at AS "updatedAt",
           NULLIF(trim(concat_ws(' ', h.first_name, h.last_name)), '') AS "handledBy"
    FROM partner_requests r
    LEFT JOIN countries co ON co.code = r.country_code
    LEFT JOIN users h ON h.id = r.handled_by
    ${status ? sql`WHERE r.status = ${status}` : sql``}
    ORDER BY (r.status = 'new') DESC, r.created_at DESC
    LIMIT 300`);
  const [counts] = (await c.var.db.execute(sql`SELECT
      count(*) FILTER (WHERE status = 'new')::int AS "new", count(*) FILTER (WHERE status = 'in_progress')::int AS "inProgress",
      count(*) FILTER (WHERE status = 'accepted')::int AS "accepted", count(*) FILTER (WHERE status = 'declined')::int AS "declined"
    FROM partner_requests`)) as unknown as Record<string, number>[];
  return c.json({ requests: rows, counts });
});

joinAdminRoutes.patch("/partner-requests/:id", async (c) => {
  const actor = requirePermission(c, "catalog.manage");
  const id = z.string().uuid().parse(c.req.param("id"));
  const body = await parseBody(c, z.object({ status: z.enum(STATUSES).optional(), adminNote: z.string().trim().max(2000).nullable().optional() }));
  const db = c.var.db;
  const [before] = (await db.execute(sql`SELECT status, admin_note AS "adminNote" FROM partner_requests WHERE id = ${id}`)) as unknown as
    { status: string; adminNote: string | null }[];
  if (!before) throw new ApiError(404, "not_found");
  await db.execute(sql`UPDATE partner_requests SET
      status = ${body.status ?? before.status},
      admin_note = ${body.adminNote === undefined ? before.adminNote : body.adminNote || null},
      handled_by = ${actor.id}, updated_at = now()
    WHERE id = ${id}`);
  await audit(c, "join.partner_request_updated", "partner_request", id, { before, after: body });
  return c.json({ ok: true });
});

/* ------------------------------------------------------------------ */
/* Offres d'emploi NOHIVO (étape 3) : postes au sein de NOHIVO          */
/* ------------------------------------------------------------------ */

const CONTRACTS = ["cdi", "cdd", "stage", "freelance", "part_time"] as const;
const OFFER_STATUSES = ["draft", "published", "suspended", "closed"] as const;
const APPLICATION_STATUSES = ["new", "reviewed", "interview", "rejected", "hired"] as const;
const CV_TYPES: Record<string, string> = {
  "application/pdf": "pdf",
  "application/msword": "doc",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": "docx",
  "image/jpeg": "jpg",
  "image/png": "png",
};
const MAX_CV = 5 * 1024 * 1024;

/** Offers visible to everyone: published, and not past their closing day. */
const OPEN = sql`o.status = 'published' AND (o.closes_on IS NULL OR o.closes_on >= current_date)`;
const OFFER_FIELDS = sql`o.id, o.title, o.description, o.missions, o.skills, o.place, o.country_code AS "countryCode",
  co.name_fr AS "countryFr", co.name_en AS "countryEn", o.contract_type AS "contractType", o.conditions,
  o.how_to_apply AS "howToApply", o.closes_on::text AS "closesOn", o.published_at AS "publishedAt"`;

joinRoutes.get("/jobs", async (c) => {
  const rows = await c.var.db.execute(sql`SELECT ${OFFER_FIELDS} FROM job_offers o LEFT JOIN countries co ON co.code = o.country_code
    WHERE ${OPEN} ORDER BY o.published_at DESC NULLS LAST LIMIT 100`);
  return c.json({ offers: rows });
});

joinRoutes.get("/jobs/:id", async (c) => {
  const id = c.req.param("id");
  if (!z.string().uuid().safeParse(id).success) throw new ApiError(404, "job_not_found");
  const [offer] = (await c.var.db.execute(sql`SELECT ${OFFER_FIELDS} FROM job_offers o LEFT JOIN countries co ON co.code = o.country_code
    WHERE o.id = ${id} AND ${OPEN}`)) as unknown as Record<string, unknown>[];
  if (!offer) throw new ApiError(404, "job_not_found");
  return c.json({ offer });
});

const applicationSchema = z.object({
  fullName: z.string().trim().min(2).max(120),
  email: z.string().trim().email().max(200),
  phone: z.string().trim().min(6).max(40).regex(/^[+0-9 ().-]+$/),
  message: z.string().trim().max(3000).optional(),
});

/** « Postuler » : name, e-mail, phone, a short message and the CV (PDF, Word or a photo, 5 MB at most). */
joinRoutes.post("/jobs/:id/apply", async (c) => {
  const id = c.req.param("id");
  if (!z.string().uuid().safeParse(id).success) throw new ApiError(404, "job_not_found");
  const form = await c.req.formData().catch(() => null);
  if (!form) throw new ApiError(400, "validation_failed");
  const parsed = applicationSchema.safeParse({
    fullName: form.get("fullName"), email: form.get("email"), phone: form.get("phone"), message: form.get("message") || undefined,
  });
  if (!parsed.success) throw new ApiError(400, "validation_failed");
  const cv = form.get("cv");
  if (!cv || typeof cv === "string") throw new ApiError(422, "cv_required");
  if (!CV_TYPES[cv.type]) throw new ApiError(422, "file_type_not_allowed");
  if (cv.size > MAX_CV) throw new ApiError(422, "file_too_large");
  const db = c.var.db;
  const [offer] = (await db.execute(sql`SELECT o.id, o.title FROM job_offers o WHERE o.id = ${id} AND ${OPEN}`)) as unknown as { id: string; title: string }[];
  if (!offer) throw new ApiError(404, "job_not_found");
  const email = parsed.data.email.toLowerCase();
  const [already] = (await db.execute(sql`SELECT id FROM job_applications WHERE offer_id = ${id} AND lower(email) = ${email} LIMIT 1`)) as unknown as { id: string }[];
  if (already) throw new ApiError(409, "already_applied");
  const key = `private/jobs/${id}/${randomToken(16)}.${CV_TYPES[cv.type]}`;
  await putObject(c.env, db, key, cv);
  const [row] = (await db.execute(sql`INSERT INTO job_applications (offer_id, user_id, full_name, email, phone, message, cv_key, cv_name)
    VALUES (${id}, ${c.var.user?.id ?? null}, ${parsed.data.fullName}, ${email}, ${parsed.data.phone}, ${parsed.data.message ?? null},
      ${key}, ${cv.name.slice(0, 200) || "cv"})
    RETURNING id`)) as unknown as { id: string }[];
  for (const admin of await adminsWith(db, "catalog.manage")) {
    await notify(db, admin.id, "job_application",
      { fr: `Nouvelle candidature : ${offer.title}`, en: `New application: ${offer.title}` },
      { fr: parsed.data.fullName, en: parsed.data.fullName }, "/admin/rejoindre#emplois");
  }
  return c.json({ ok: true, id: row.id }, 201);
});

const offerSchema = z.object({
  title: z.string().trim().min(3).max(160),
  description: z.string().trim().min(20).max(5000),
  missions: z.string().trim().min(10).max(5000),
  skills: z.string().trim().min(3).max(3000),
  place: z.string().trim().min(2).max(160),
  countryCode: z.string().trim().length(2).toUpperCase().nullable().optional(),
  contractType: z.enum(CONTRACTS),
  conditions: z.string().trim().max(3000).nullable().optional(),
  howToApply: z.string().trim().max(2000).nullable().optional(),
  closesOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
});

joinAdminRoutes.get("/jobs", async (c) => {
  requirePermission(c, "catalog.manage");
  const rows = await c.var.db.execute(sql`SELECT ${OFFER_FIELDS}, o.status, o.created_at AS "createdAt", o.updated_at AS "updatedAt",
      (SELECT count(*)::int FROM job_applications a WHERE a.offer_id = o.id) AS "applications",
      (SELECT count(*)::int FROM job_applications a WHERE a.offer_id = o.id AND a.status = 'new') AS "newApplications"
    FROM job_offers o LEFT JOIN countries co ON co.code = o.country_code
    ORDER BY (o.status = 'published') DESC, o.updated_at DESC LIMIT 200`);
  return c.json({ offers: rows });
});

async function checkCountry(db: Database, code: string | null | undefined) {
  if (!code) return;
  const [row] = (await db.execute(sql`SELECT code FROM countries WHERE code = ${code}`)) as unknown as { code: string }[];
  if (!row) throw new ApiError(422, "country_invalid");
}

/** A new offer is a draft: nobody sees it until the administrator publishes it. */
joinAdminRoutes.post("/jobs", async (c) => {
  const actor = requirePermission(c, "catalog.manage");
  const b = await parseBody(c, offerSchema);
  await checkCountry(c.var.db, b.countryCode);
  const [row] = (await c.var.db.execute(sql`INSERT INTO job_offers
      (title, description, missions, skills, place, country_code, contract_type, conditions, how_to_apply, closes_on, created_by)
    VALUES (${b.title}, ${b.description}, ${b.missions}, ${b.skills}, ${b.place}, ${b.countryCode ?? null}, ${b.contractType},
      ${b.conditions || null}, ${b.howToApply || null}, ${b.closesOn ?? null}, ${actor.id})
    RETURNING id`)) as unknown as { id: string }[];
  await audit(c, "join.job_created", "job_offer", row.id, { title: b.title });
  return c.json({ id: row.id }, 201);
});

joinAdminRoutes.put("/jobs/:id", async (c) => {
  requirePermission(c, "catalog.manage");
  const id = z.string().uuid().parse(c.req.param("id"));
  const b = await parseBody(c, offerSchema);
  await checkCountry(c.var.db, b.countryCode);
  const [row] = (await c.var.db.execute(sql`UPDATE job_offers SET title = ${b.title}, description = ${b.description}, missions = ${b.missions},
      skills = ${b.skills}, place = ${b.place}, country_code = ${b.countryCode ?? null}, contract_type = ${b.contractType},
      conditions = ${b.conditions || null}, how_to_apply = ${b.howToApply || null}, closes_on = ${b.closesOn ?? null}, updated_at = now()
    WHERE id = ${id} RETURNING id`)) as unknown as { id: string }[];
  if (!row) throw new ApiError(404, "job_not_found");
  await audit(c, "join.job_updated", "job_offer", id, { title: b.title });
  return c.json({ ok: true });
});

/** Publish, suspend or close an offer. Nothing is deleted: a closed offer keeps its applications. */
joinAdminRoutes.post("/jobs/:id/status", async (c) => {
  requirePermission(c, "catalog.manage");
  const id = z.string().uuid().parse(c.req.param("id"));
  const { status } = await parseBody(c, z.object({ status: z.enum(OFFER_STATUSES).exclude(["draft"]) }));
  const [row] = (await c.var.db.execute(sql`UPDATE job_offers SET status = ${status}, updated_at = now(),
      published_at = CASE WHEN ${status} = 'published' AND published_at IS NULL THEN now() ELSE published_at END
    WHERE id = ${id} RETURNING id`)) as unknown as { id: string }[];
  if (!row) throw new ApiError(404, "job_not_found");
  await audit(c, "join.job_status", "job_offer", id, { status });
  return c.json({ ok: true });
});

joinAdminRoutes.get("/jobs/:id/applications", async (c) => {
  requirePermission(c, "catalog.manage");
  const id = z.string().uuid().parse(c.req.param("id"));
  const rows = await c.var.db.execute(sql`SELECT a.id, a.full_name AS "fullName", a.email, a.phone, a.message, a.cv_name AS "cvName",
      a.status, a.admin_note AS "adminNote", a.created_at AS "createdAt", a.updated_at AS "updatedAt",
      NULLIF(trim(concat_ws(' ', h.first_name, h.last_name)), '') AS "handledBy"
    FROM job_applications a LEFT JOIN users h ON h.id = a.handled_by
    WHERE a.offer_id = ${id} ORDER BY a.created_at DESC LIMIT 500`);
  return c.json({ applications: rows });
});

joinAdminRoutes.patch("/applications/:id", async (c) => {
  const actor = requirePermission(c, "catalog.manage");
  const id = z.string().uuid().parse(c.req.param("id"));
  const b = await parseBody(c, z.object({ status: z.enum(APPLICATION_STATUSES).optional(), adminNote: z.string().trim().max(2000).nullable().optional() }));
  const [before] = (await c.var.db.execute(sql`SELECT status, admin_note AS "adminNote" FROM job_applications WHERE id = ${id}`)) as unknown as
    { status: string; adminNote: string | null }[];
  if (!before) throw new ApiError(404, "not_found");
  await c.var.db.execute(sql`UPDATE job_applications SET status = ${b.status ?? before.status},
      admin_note = ${b.adminNote === undefined ? before.adminNote : b.adminNote || null}, handled_by = ${actor.id}, updated_at = now()
    WHERE id = ${id}`);
  await audit(c, "join.application_updated", "job_application", id, { before, after: b });
  return c.json({ ok: true });
});

/** The CV, for the team only (never cached, never shown in the page). */
joinAdminRoutes.get("/applications/:id/cv", async (c) => {
  requirePermission(c, "catalog.manage");
  const id = z.string().uuid().parse(c.req.param("id"));
  const [row] = (await c.var.db.execute(sql`SELECT cv_key AS key, cv_name AS name FROM job_applications WHERE id = ${id}`)) as unknown as { key: string; name: string }[];
  if (!row) throw new ApiError(404, "file_missing");
  const object = await getObject(c.env, c.var.db, row.key);
  if (!object) throw new ApiError(404, "file_missing");
  await audit(c, "join.cv_opened", "job_application", id);
  return new Response(object.body, { headers: {
    "Content-Type": object.contentType, "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff",
    "Content-Disposition": `inline; filename="${row.name.replace(/[^\w.\- ]/g, "_")}"`,
  } });
});
