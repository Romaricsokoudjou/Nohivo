import { Hono, type Context } from "hono";
import { sql } from "drizzle-orm";
import { z } from "zod";
import type { AppEnv } from "../env";
import { ApiError, parseBody, slugify } from "../lib/http";
import { requireUser } from "../lib/session";
import { randomToken } from "../lib/crypto";
import { notify } from "../lib/notify";
import { applyNameChange, lockNameChanges } from "../lib/nameChanges";

/**
 * Company space: a company is attached to its owner's professional profile, which is
 * the public page clients book. The owner adds branches and team members, and assigns
 * bookings to technicians.
 */
export const companyRoutes = new Hono<AppEnv>();

type Ctx = Context<AppEnv>;

interface Membership { companyId: string; role: "owner" | "manager" | "technician"; proId: string | null }

async function membership(c: Ctx): Promise<Membership | null> {
  const user = requireUser(c);
  const rows = await c.var.db.execute(sql`
    SELECT m.company_id AS "companyId", m.role, (SELECT pp.id FROM pro_profiles pp WHERE pp.company_id = m.company_id
      ORDER BY (pp.user_id = co.owner_id) DESC LIMIT 1) AS "proId"
    FROM company_members m JOIN companies co ON co.id = m.company_id
    WHERE m.user_id = ${user.id}
    ORDER BY CASE m.role WHEN 'owner' THEN 0 WHEN 'manager' THEN 1 ELSE 2 END LIMIT 1`);
  return (rows[0] as unknown as Membership) ?? null;
}

async function requireManager(c: Ctx) {
  const m = await membership(c);
  if (!m) throw new ApiError(404, "company_missing");
  if (m.role === "technician") throw new ApiError(403, "forbidden");
  return m;
}

const companySchema = z.object({
  name: z.string().trim().min(2).max(160),
  description: z.string().trim().max(4000).optional(),
  registrationNumber: z.string().trim().max(80).optional(),
  phone: z.string().trim().regex(/^\+[1-9]\d{6,14}$/).optional().or(z.literal("")),
  email: z.string().trim().email().max(254).optional().or(z.literal("")),
  website: z.string().trim().url().max(255).optional().or(z.literal("")),
});

companyRoutes.get("/", async (c) => {
  const user = requireUser(c);
  const m = await membership(c);
  if (!m) return c.json({ company: null });
  const db = c.var.db;
  const [company] = await db.execute(sql`SELECT id, name, slug, description, registration_number AS "registrationNumber", phone, email, website,
    country_code AS "countryCode" FROM companies WHERE id = ${m.companyId}`);
  const [branches, members] = await Promise.all([
    db.execute(sql`SELECT b.id, b.name, b.city_id AS "cityId", ci.name AS city, b.address, b.phone, b.is_workshop AS "isWorkshop"
      FROM company_branches b JOIN cities ci ON ci.id = b.city_id WHERE b.company_id = ${m.companyId} ORDER BY b.created_at`),
    db.execute(sql`SELECT u.id, u.first_name || ' ' || u.last_name AS name, u.email, u.phone, m.role, m.branch_id AS "branchId",
      (SELECT count(*)::int FROM bookings bk WHERE bk.assigned_member_id = u.id AND bk.status IN ('accepted', 'on_the_way', 'arrived', 'in_progress')) AS "activeJobs"
      FROM company_members m JOIN users u ON u.id = m.user_id WHERE m.company_id = ${m.companyId}
      ORDER BY CASE m.role WHEN 'owner' THEN 0 WHEN 'manager' THEN 1 ELSE 2 END, u.first_name`),
  ]);
  return c.json({ company, role: m.role, proId: m.proId, me: user.id, branches, members });
});

/** Creates the company of the current professional, or updates it. */
companyRoutes.put("/", async (c) => {
  const user = requireUser(c);
  const input = await parseBody(c, companySchema);
  const db = c.var.db;
  const existing = await membership(c);
  if (existing) {
    if (existing.role !== "owner") throw new ApiError(403, "forbidden");
    await db.transaction(async (tx) => {
      const [current] = (await tx.execute(sql`SELECT name FROM companies WHERE id = ${existing.companyId}`)) as unknown as { name: string }[];
      if (current && current.name !== input.name) {
        await lockNameChanges(tx, user.id);
        await applyNameChange(tx, {
          userId: user.id, roles: user.roles, subject: "company", subjectId: existing.companyId,
          oldName: current.name, newName: input.name,
        });
      }
      await tx.execute(sql`UPDATE companies SET name = ${input.name}, description = ${input.description || null},
        registration_number = ${input.registrationNumber || null}, phone = ${input.phone || null}, email = ${input.email || null},
        website = ${input.website || null}, updated_at = now() WHERE id = ${existing.companyId}`);
    });
    return c.json({ ok: true });
  }
  const pros = await db.execute(sql`SELECT id, country_code AS "countryCode" FROM pro_profiles WHERE user_id = ${user.id}`);
  const pro = pros[0] as { id: string; countryCode: string } | undefined;
  if (!pro) throw new ApiError(422, "pro_profile_required");
  const rows = await db.execute(sql`INSERT INTO companies (owner_id, name, slug, description, country_code, registration_number, phone, email, website)
    VALUES (${user.id}, ${input.name}, ${slugify(input.name) + "-" + randomToken(3)}, ${input.description || null}, ${pro.countryCode},
            ${input.registrationNumber || null}, ${input.phone || null}, ${input.email || null}, ${input.website || null})
    RETURNING id`);
  const companyId = (rows[0] as { id: string }).id;
  await db.execute(sql`INSERT INTO company_members (company_id, user_id, role) VALUES (${companyId}, ${user.id}, 'owner')`);
  await db.execute(sql`UPDATE pro_profiles SET company_id = ${companyId}, kind = 'company', updated_at = now() WHERE id = ${pro.id}`);
  await db.execute(sql`INSERT INTO user_roles (user_id, role) VALUES (${user.id}, 'company_member') ON CONFLICT DO NOTHING`);
  return c.json({ ok: true }, 201);
});

/* ---------------- Branches ---------------- */

const branchSchema = z.object({
  name: z.string().trim().min(2).max(160),
  cityId: z.string().uuid(),
  address: z.string().trim().min(3).max(255),
  phone: z.string().trim().regex(/^\+[1-9]\d{6,14}$/).optional().or(z.literal("")),
  isWorkshop: z.boolean().default(true),
  lat: z.number().min(-90).max(90).optional(),
  lng: z.number().min(-180).max(180).optional(),
});

async function checkCity(c: Ctx, companyId: string, cityId: string) {
  const ok = await c.var.db.execute(sql`SELECT 1 FROM cities ci JOIN companies co ON co.country_code = ci.country_code
    WHERE ci.id = ${cityId} AND co.id = ${companyId} AND ci.active`);
  if (!ok.length) throw new ApiError(422, "city_invalid");
}

companyRoutes.post("/branches", async (c) => {
  const m = await requireManager(c);
  const input = await parseBody(c, branchSchema);
  await checkCity(c, m.companyId, input.cityId);
  const point = input.lat !== undefined && input.lng !== undefined
    ? sql`ST_SetSRID(ST_MakePoint(${input.lng}, ${input.lat}), 4326)::geography`
    : sql`(SELECT location FROM cities WHERE id = ${input.cityId})`;
  const rows = await c.var.db.execute(sql`INSERT INTO company_branches (company_id, name, city_id, address, location, phone, is_workshop)
    VALUES (${m.companyId}, ${input.name}, ${input.cityId}, ${input.address}, ${point}, ${input.phone || null}, ${input.isWorkshop}) RETURNING id`);
  return c.json({ branch: rows[0] }, 201);
});

companyRoutes.put("/branches/:id", async (c) => {
  const m = await requireManager(c);
  const input = await parseBody(c, branchSchema);
  await checkCity(c, m.companyId, input.cityId);
  const rows = await c.var.db.execute(sql`UPDATE company_branches SET name = ${input.name}, city_id = ${input.cityId}, address = ${input.address},
    phone = ${input.phone || null}, is_workshop = ${input.isWorkshop}
    WHERE id = ${c.req.param("id")} AND company_id = ${m.companyId} RETURNING id`);
  if (!rows.length) throw new ApiError(404, "branch_not_found");
  return c.json({ ok: true });
});

companyRoutes.delete("/branches/:id", async (c) => {
  const m = await requireManager(c);
  await c.var.db.execute(sql`UPDATE company_members SET branch_id = NULL WHERE branch_id = ${c.req.param("id")} AND company_id = ${m.companyId}`);
  const rows = await c.var.db.execute(sql`DELETE FROM company_branches WHERE id = ${c.req.param("id")} AND company_id = ${m.companyId} RETURNING id`);
  if (!rows.length) throw new ApiError(404, "branch_not_found");
  return c.json({ ok: true });
});

/* ---------------- Team ---------------- */

companyRoutes.post("/members", async (c) => {
  const m = await requireManager(c);
  const input = await parseBody(c, z.object({
    identifier: z.string().trim().min(3).max(254),
    role: z.enum(["manager", "technician"]).default("technician"),
    branchId: z.string().uuid().nullable().optional(),
  }));
  if (input.role === "manager" && m.role !== "owner") throw new ApiError(403, "forbidden");
  const id = input.identifier.toLowerCase();
  const users = await c.var.db.execute(sql`SELECT id FROM users WHERE (lower(email) = ${id} OR phone = ${input.identifier}) AND status = 'active'`);
  const target = users[0] as { id: string } | undefined;
  if (!target) throw new ApiError(404, "member_account_not_found");
  const taken = await c.var.db.execute(sql`SELECT 1 FROM company_members WHERE user_id = ${target.id}`);
  if (taken.length) throw new ApiError(409, "member_already_in_company");
  await c.var.db.execute(sql`INSERT INTO company_members (company_id, user_id, role, branch_id) VALUES (${m.companyId}, ${target.id}, ${input.role}, ${input.branchId ?? null})`);
  await c.var.db.execute(sql`INSERT INTO user_roles (user_id, role) VALUES (${target.id}, 'company_member') ON CONFLICT DO NOTHING`);
  const [co] = await c.var.db.execute(sql`SELECT name FROM companies WHERE id = ${m.companyId}`);
  const name = (co as { name: string }).name;
  await notify(c.var.db, target.id, "company.member_added", { fr: `Vous avez rejoint l'équipe ${name}`, en: `You joined the ${name} team` }, null, "/entreprise");
  return c.json({ ok: true }, 201);
});

companyRoutes.patch("/members/:userId", async (c) => {
  const m = await requireManager(c);
  const input = await parseBody(c, z.object({ role: z.enum(["manager", "technician"]).optional(), branchId: z.string().uuid().nullable().optional() }));
  if (input.role && m.role !== "owner") throw new ApiError(403, "forbidden");
  const rows = await c.var.db.execute(sql`UPDATE company_members SET
      role = coalesce(${input.role ?? null}::company_member_role, role),
      branch_id = ${input.branchId === undefined ? sql`branch_id` : input.branchId}
    WHERE company_id = ${m.companyId} AND user_id = ${c.req.param("userId")} AND role <> 'owner' RETURNING user_id`);
  if (!rows.length) throw new ApiError(404, "member_not_found");
  return c.json({ ok: true });
});

companyRoutes.delete("/members/:userId", async (c) => {
  const m = await requireManager(c);
  const userId = c.req.param("userId");
  const rows = await c.var.db.execute(sql`DELETE FROM company_members WHERE company_id = ${m.companyId} AND user_id = ${userId} AND role <> 'owner'
    ${m.role === "manager" ? sql`AND role = 'technician'` : sql``} RETURNING user_id`);
  if (!rows.length) throw new ApiError(404, "member_not_found");
  await c.var.db.execute(sql`UPDATE bookings SET assigned_member_id = NULL WHERE assigned_member_id = ${userId} AND status IN ('accepted', 'on_the_way', 'arrived', 'in_progress')`);
  await c.var.db.execute(sql`DELETE FROM user_roles WHERE user_id = ${userId} AND role = 'company_member'`);
  return c.json({ ok: true });
});

/* ---------------- Assignment and activity ---------------- */

companyRoutes.post("/bookings/:id/assign", async (c) => {
  const m = await requireManager(c);
  const { memberId } = await parseBody(c, z.object({ memberId: z.string().uuid().nullable() }));
  if (memberId) {
    const ok = await c.var.db.execute(sql`SELECT 1 FROM company_members WHERE company_id = ${m.companyId} AND user_id = ${memberId}`);
    if (!ok.length) throw new ApiError(404, "member_not_found");
  }
  const rows = await c.var.db.execute(sql`UPDATE bookings b SET assigned_member_id = ${memberId}, updated_at = now()
    FROM pro_profiles pp WHERE b.id = ${c.req.param("id")} AND pp.id = b.pro_id AND pp.company_id = ${m.companyId}
      AND b.status IN ('accepted', 'on_the_way', 'arrived', 'in_progress')
    RETURNING b.request_id AS "requestId"`);
  const booking = rows[0] as { requestId: string } | undefined;
  if (!booking) throw new ApiError(404, "booking_not_found");
  if (memberId) {
    await notify(c.var.db, memberId, "company.assigned", { fr: "Nouvelle intervention affectée", en: "New job assigned to you" }, null, `/demandes/${booking.requestId}`);
  }
  return c.json({ ok: true });
});

companyRoutes.get("/activity", async (c) => {
  const user = requireUser(c);
  const m = await membership(c);
  if (!m) throw new ApiError(404, "company_missing");
  const scope = m.role === "technician" ? sql`AND b.assigned_member_id = ${user.id}` : sql``;
  const db = c.var.db;
  const [bookings, stats, perMember] = await Promise.all([
    db.execute(sql`
      SELECT b.id, b.request_id AS "requestId", b.status, b.scheduled_at AS "scheduledAt", b.price_minor::float8 AS "priceMinor",
             b.currency_code AS currency, r.title, ci.name AS city, b.location,
             cu.first_name || ' ' || cu.last_name AS "clientName", b.assigned_member_id AS "assignedMemberId",
             au.first_name || ' ' || au.last_name AS "assignedName"
      FROM bookings b JOIN pro_profiles pp ON pp.id = b.pro_id JOIN service_requests r ON r.id = b.request_id
      JOIN cities ci ON ci.id = b.city_id JOIN users cu ON cu.id = b.client_id LEFT JOIN users au ON au.id = b.assigned_member_id
      WHERE pp.company_id = ${m.companyId} ${scope}
        AND (b.status IN ('accepted', 'on_the_way', 'arrived', 'in_progress', 'completed', 'disputed') OR b.updated_at > now() - interval '30 days')
      ORDER BY (b.status IN ('accepted', 'on_the_way', 'arrived', 'in_progress')) DESC, b.scheduled_at LIMIT 200`),
    m.role === "technician" ? Promise.resolve([]) : db.execute(sql`
      SELECT b.currency_code AS currency,
             count(*) FILTER (WHERE b.created_at > now() - interval '30 days')::int AS "bookings30d",
             count(*) FILTER (WHERE b.status = 'confirmed')::int AS "confirmed",
             count(*) FILTER (WHERE b.status IN ('accepted', 'on_the_way', 'arrived', 'in_progress'))::int AS "upcoming",
             coalesce(sum(b.price_minor) FILTER (WHERE b.status = 'confirmed'), 0)::float8 AS "revenueMinor",
             coalesce(sum(b.price_minor) FILTER (WHERE b.status = 'confirmed' AND b.confirmed_at > now() - interval '30 days'), 0)::float8 AS "revenue30dMinor",
             (SELECT coalesce(sum(cm.amount_minor), 0)::float8 FROM commissions cm JOIN pro_profiles p2 ON p2.id = cm.pro_id
                WHERE p2.company_id = ${m.companyId} AND cm.status = 'due') AS "commissionDueMinor",
             (SELECT count(*)::int FROM service_requests sr JOIN pro_profiles p3 ON p3.id = sr.pro_id
                WHERE p3.company_id = ${m.companyId} AND sr.status IN ('open', 'quoted')) AS "openRequests"
      FROM bookings b JOIN pro_profiles pp ON pp.id = b.pro_id WHERE pp.company_id = ${m.companyId}
      GROUP BY b.currency_code`),
    m.role === "technician" ? Promise.resolve([]) : db.execute(sql`
      SELECT u.id, u.first_name || ' ' || u.last_name AS name,
             count(b.*) FILTER (WHERE b.status = 'confirmed')::int AS confirmed,
             count(b.*) FILTER (WHERE b.status IN ('accepted', 'on_the_way', 'arrived', 'in_progress'))::int AS active
      FROM company_members m JOIN users u ON u.id = m.user_id LEFT JOIN bookings b ON b.assigned_member_id = u.id
      WHERE m.company_id = ${m.companyId} GROUP BY u.id, u.first_name, u.last_name ORDER BY confirmed DESC`),
  ]);
  return c.json({ role: m.role, bookings, stats, perMember });
});
