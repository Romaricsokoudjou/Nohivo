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
