import { getObject } from "../lib/storage";
import { Hono } from "hono";
import { and, eq, sql } from "drizzle-orm";
import { z } from "zod";
import type { AppEnv } from "../env";
import { schema } from "../db/client";
import { ApiError, parseBody, parseQuery, slugify } from "../lib/http";
import { adminCountry, assertAdminCountry, requirePermission, requireUser } from "../lib/session";
import { audit } from "../lib/audit";
import { eraseAccount } from "../lib/accountDeletion";
import { refundBooking, releaseBooking } from "../lib/wallet";
import { createCommission } from "../lib/commissions";
import { notify } from "../lib/notify";
import { refreshRating } from "./jobs";
import { mobilityAdminRoutes } from "./mobility";
import { adminOverviewRoutes } from "./adminOverview";
import { adminLedgerRoutes } from "./adminLedger";
import { adminTeamRoutes } from "./adminTeam";
import { missingApprovedDocuments, proFileStatus } from "../lib/proFile";
import { proReputation } from "../lib/proReputation";
import { loadProAccountStatus, PRO_ACCOUNT_STATUSES, proAccountStatusSql } from "../lib/proAccount";

export const adminRoutes = new Hono<AppEnv>();

// Every admin route requires an administrative role.
adminRoutes.use(async (c, next) => {
  const user = requireUser(c);
  if (!user.adminRole) throw new ApiError(403, "forbidden");
  await next();
});

// General dashboard and tasks delegated between administrative accounts.
adminRoutes.route("/", adminOverviewRoutes);
adminRoutes.route("/", adminLedgerRoutes);
adminRoutes.route("/", adminTeamRoutes);

/* ---------------- Dashboard ---------------- */

adminRoutes.get("/stats", async (c) => {
  requirePermission(c, "stats.read");
  const [row] = await c.var.db.execute(sql`
    SELECT
      (SELECT count(*) FROM users)::int AS users,
      (SELECT count(*) FROM user_roles WHERE role = 'client')::int AS clients,
      (SELECT count(*) FROM pro_profiles)::int AS pros,
      (SELECT count(*) FROM pro_profiles WHERE verification_status = 'approved')::int AS "verifiedPros",
      (SELECT count(*) FROM pro_profiles WHERE verification_status IN ('pending', 'in_review'))::int AS "pendingVerifications",
      (SELECT count(*) FROM companies)::int AS companies,
      (SELECT count(*) FROM service_requests)::int AS requests,
      (SELECT count(*) FROM bookings)::int AS bookings,
      (SELECT count(*) FROM bookings WHERE status = 'confirmed')::int AS "confirmedBookings",
      (SELECT count(*) FROM disputes WHERE status IN ('open', 'investigating'))::int AS "openDisputes",
      (SELECT count(*) FROM reports WHERE status = 'open')::int AS "openReports",
      (SELECT coalesce(json_agg(json_build_object('currency', currency_code, 'due', due, 'paid', paid)), '[]'::json) FROM (
        SELECT currency_code,
               sum(amount_minor) FILTER (WHERE status = 'due') AS due,
               sum(amount_minor) FILTER (WHERE status = 'paid') AS paid
        FROM commissions GROUP BY currency_code) s) AS commissions`);
  return c.json({ stats: row });
});

/* ---------------- Users ---------------- */

adminRoutes.get("/users", async (c) => {
  requirePermission(c, "users.read");
  const p = parseQuery(
    c,
    z.object({
      q: z.string().trim().max(100).optional(),
      role: z.enum(["client", "pro", "company_member"]).optional(),
      status: z.enum(["active", "suspended", "disabled"]).optional(),
      page: z.coerce.number().int().min(1).default(1),
    }),
  );
  const filters = [sql`true`];
  if (p.q) {
    const term = `%${p.q}%`;
    filters.push(sql`(u.email ILIKE ${term} OR u.phone ILIKE ${term} OR u.whatsapp ILIKE ${term} OR u.member_id ILIKE ${term} OR (u.first_name || ' ' || u.last_name) ILIKE ${term})`);
  }
  if (p.role) filters.push(sql`EXISTS (SELECT 1 FROM user_roles r WHERE r.user_id = u.id AND r.role = ${p.role})`);
  if (p.status) filters.push(sql`u.status = ${p.status}`);
  if (adminCountry(c)) filters.push(sql`u.country_code = ${adminCountry(c)}`);
  const rows = await c.var.db.execute(sql`
    SELECT u.id, u.member_id AS "memberId", u.activated_at IS NOT NULL AS activated,
           u.first_name AS "firstName", u.last_name AS "lastName", u.email, u.phone, u.whatsapp, u.status,
           u.country_code AS "countryCode", u.created_at AS "createdAt", u.last_login_at AS "lastLoginAt",
           u.email_verified_at IS NOT NULL AS "emailVerified",
           (SELECT max(nc.changed_at) FROM name_changes nc WHERE nc.user_id = u.id) AS "lastNameChangeAt",
           u.name_change_reset_at AS "nameChangeResetAt",
           u.blue_badge_at IS NOT NULL AS "blueBadge", u.deleted_at AS "deletedAt",
           (SELECT array_agg(role::text) FROM user_roles r WHERE r.user_id = u.id) AS roles,
           ar.key AS "adminRole", count(*) OVER() AS total
    FROM users u LEFT JOIN admin_roles ar ON ar.id = u.admin_role_id
    WHERE ${sql.join(filters, sql` AND `)}
    ORDER BY u.created_at DESC LIMIT 50 OFFSET ${(p.page - 1) * 50}`);
  return c.json({ users: rows, total: rows.length ? Number((rows[0] as { total: number }).total) : 0 });
});

adminRoutes.post("/users/:id/status", async (c) => {
  const actor = requirePermission(c, "users.manage");
  const id = c.req.param("id");
  const { status, reason } = await parseBody(
    c,
    z.object({ status: z.enum(["active", "suspended", "disabled"]), reason: z.string().trim().min(3).max(500) }),
  );
  if (id === actor.id) throw new ApiError(422, "cannot_change_own_status");
  const [target] = await c.var.db.select({ deletedAt: schema.users.deletedAt }).from(schema.users).where(eq(schema.users.id, id));
  if (!target) throw new ApiError(404, "user_not_found");
  if (target.deletedAt) throw new ApiError(422, "account_deleted");
  const [updated] = await c.var.db
    .update(schema.users)
    .set({ status, updatedAt: new Date() })
    .where(eq(schema.users.id, id))
    .returning({ id: schema.users.id });
  if (!updated) throw new ApiError(404, "user_not_found");
  if (status !== "active") await c.var.db.delete(schema.sessions).where(eq(schema.sessions.userId, id));
  await audit(c, "user.status_changed", "user", id, { status, reason });
  return c.json({ ok: true });
});

/** Full card of one account, opened from the list. */
adminRoutes.get("/users/:id", async (c) => {
  requirePermission(c, "users.read");
  const id = c.req.param("id");
  if (!/^[0-9a-f-]{36}$/i.test(id)) throw new ApiError(404, "user_not_found");
  const [row] = await c.var.db.execute(sql`
    SELECT u.id, u.member_id AS "memberId", u.activated_at IS NOT NULL AS activated,
           u.first_name AS "firstName", u.last_name AS "lastName", u.email, u.phone, u.whatsapp, u.status,
           u.country_code AS "countryCode", ci.name AS city, u.created_at AS "createdAt", u.last_login_at AS "lastLoginAt",
           u.email_verified_at IS NOT NULL AS "emailVerified", u.avatar_key AS "avatarKey",
           (SELECT max(nc.changed_at) FROM name_changes nc WHERE nc.user_id = u.id) AS "lastNameChangeAt",
           u.name_change_reset_at AS "nameChangeResetAt",
           u.blue_badge_at IS NOT NULL AS "blueBadge", u.deleted_at AS "deletedAt",
           (SELECT array_agg(role::text) FROM user_roles r WHERE r.user_id = u.id) AS roles,
           ar.key AS "adminRole",
           pp.slug AS "proSlug", pp.display_name AS "proName", pp.published AS "proPublished",
           pp.verification_status AS "proVerification"
    FROM users u
    LEFT JOIN admin_roles ar ON ar.id = u.admin_role_id
    LEFT JOIN cities ci ON ci.id = u.city_id
    LEFT JOIN pro_profiles pp ON pp.user_id = u.id
    WHERE u.id = ${id}`);
  if (!row) throw new ApiError(404, "user_not_found");
  return c.json({ user: row });
});

/**
 * Deletes an account: it is disabled and emptied of its personal data (name, e-mail, phone, WhatsApp, photo,
 * password), its sessions are closed and its public profile is removed. Payments, rides and reviews stay, without a name.
 * The person can sign up again later with the same e-mail. The administrator retypes the member identifier to confirm.
 */
adminRoutes.post("/users/:id/delete", async (c) => {
  const actor = requirePermission(c, "users.manage");
  const id = c.req.param("id");
  const { confirm, reason } = await parseBody(
    c,
    z.object({ confirm: z.string().trim().max(12), reason: z.string().trim().min(3).max(500) }),
  );
  if (id === actor.id) throw new ApiError(422, "cannot_delete_self");
  const [target] = await c.var.db
    .select({ memberId: schema.users.memberId, adminRoleId: schema.users.adminRoleId, deletedAt: schema.users.deletedAt })
    .from(schema.users)
    .where(eq(schema.users.id, id));
  if (!target) throw new ApiError(404, "user_not_found");
  if (target.deletedAt) throw new ApiError(422, "account_deleted");
  if (confirm.toUpperCase() !== target.memberId.toUpperCase()) throw new ApiError(422, "confirm_mismatch");
  // Removing another administrator needs the right to manage administrators.
  if (target.adminRoleId && !actor.permissions.includes("admins.manage")) throw new ApiError(403, "forbidden");
  await eraseAccount(c.var.db, id, actor.id);
  await audit(c, "user.deleted", "user", id, { memberId: target.memberId, reason });
  return c.json({ ok: true });
});

/** Resets the name-change limits: earlier changes no longer count, so the account can change its name again at once. */
adminRoutes.post("/users/:id/name-reset", async (c) => {
  requirePermission(c, "users.manage");
  const id = c.req.param("id");
  const [updated] = await c.var.db
    .update(schema.users)
    .set({ nameChangeResetAt: new Date() })
    .where(eq(schema.users.id, id))
    .returning({ id: schema.users.id });
  if (!updated) throw new ApiError(404, "user_not_found");
  await audit(c, "user.name_changes_reset", "user", id, {});
  return c.json({ ok: true });
});

/** Grants or removes the blue badge, whether or not the account is verified. */
adminRoutes.post("/users/:id/blue-badge", async (c) => {
  const actor = requirePermission(c, "users.manage");
  const id = c.req.param("id");
  const { on } = await parseBody(c, z.object({ on: z.boolean() }));
  const [updated] = await c.var.db
    .update(schema.users)
    .set(on ? { blueBadgeAt: new Date(), blueBadgeBy: actor.id } : { blueBadgeAt: null, blueBadgeBy: null })
    .where(and(eq(schema.users.id, id), sql`${schema.users.deletedAt} IS NULL`))
    .returning({ id: schema.users.id });
  if (!updated) throw new ApiError(404, "user_not_found");
  await audit(c, on ? "user.blue_badge_granted" : "user.blue_badge_removed", "user", id, {});
  return c.json({ ok: true });
});

adminRoutes.post("/users/:id/admin-role", async (c) => {
  const actor = requirePermission(c, "admins.manage");
  const id = c.req.param("id");
  const { role } = await parseBody(c, z.object({ role: z.string().max(40).nullable() }));
  if (id === actor.id) throw new ApiError(422, "cannot_change_own_role");
  let roleId: string | null = null;
  if (role) {
    const [r] = await c.var.db.select({ id: schema.adminRoles.id }).from(schema.adminRoles).where(eq(schema.adminRoles.key, role));
    if (!r) throw new ApiError(422, "role_invalid");
    roleId = r.id;
  }
  // An administrator is active by default; the identifier itself does not change.
  const [updated] = await c.var.db
    .update(schema.users)
    .set(roleId ? { adminRoleId: roleId, activatedAt: sql`coalesce(${schema.users.activatedAt}, now())` } : { adminRoleId: null })
    .where(eq(schema.users.id, id))
    .returning({ id: schema.users.id });
  if (!updated) throw new ApiError(404, "user_not_found");
  await audit(c, "user.admin_role_changed", "user", id, { role });
  return c.json({ ok: true });
});

adminRoutes.get("/roles", async (c) => {
  requirePermission(c, "admins.manage");
  const rows = await c.var.db.execute(sql`
    SELECT r.key, r.name, r.description,
      coalesce((SELECT array_agg(p.permission ORDER BY p.permission) FROM admin_role_permissions p WHERE p.role_id = r.id), '{}') AS permissions
    FROM admin_roles r ORDER BY r.name`);
  return c.json({ roles: rows });
});

/* ---------------- Professional verification ---------------- */

adminRoutes.get("/verifications", async (c) => {
  requirePermission(c, "pros.verify");
  const p = parseQuery(
    c,
    z.object({
      status: z.enum(["pending", "in_review", "approved", "rejected", "draft"]).default("pending"),
      /** PR identifier, name, e-mail, phone, city or country. Searches every status when given. */
      q: z.string().trim().max(100).optional(),
      account: z.enum(PRO_ACCOUNT_STATUSES).optional(),
    }),
  );
  const filters = [];
  if (p.q) {
    const term = `%${p.q}%`;
    filters.push(sql`(u.member_id ILIKE ${term} OR pp.display_name ILIKE ${term} OR (u.first_name || ' ' || u.last_name) ILIKE ${term}
      OR u.email ILIKE ${term} OR u.phone ILIKE ${term} OR ci.name ILIKE ${term} OR pp.country_code ILIKE ${p.q})`);
  } else if (!p.account) {
    filters.push(sql`pp.verification_status = ${p.status}`);
  }
  if (p.account) filters.push(sql`${proAccountStatusSql} = ${p.account}`);
  if (adminCountry(c)) filters.push(sql`u.country_code = ${adminCountry(c)}`);
  if (!filters.length) filters.push(sql`true`);
  const rows = await c.var.db.execute(sql`
    SELECT pp.id, pp.slug, pp.display_name AS "displayName", pp.kind, pp.verification_status AS status,
           ${proAccountStatusSql} AS "accountStatus", u.member_id AS "memberId", pp.country_code AS "countryCode",
           coalesce(pp.submitted_at, pp.updated_at) AS "submittedAt", ci.name AS city, u.email, u.phone,
           u.first_name || ' ' || u.last_name AS "ownerName", pp.info_request IS NOT NULL AS "infoRequested",
           (SELECT count(*) FROM pro_documents d WHERE d.pro_id = pp.id)::int AS documents
    FROM pro_profiles pp JOIN users u ON u.id = pp.user_id JOIN cities ci ON ci.id = pp.city_id
    WHERE ${sql.join(filters, sql` AND `)}
    ORDER BY coalesce(pp.submitted_at, pp.updated_at) ASC LIMIT 100`);
  return c.json({ pros: rows });
});

adminRoutes.get("/verifications/:proId", async (c) => {
  requirePermission(c, "pros.verify");
  const proId = c.req.param("proId");
  const [pro] = await c.var.db.execute(sql`
    SELECT pp.id, pp.slug, pp.display_name AS "displayName", pp.kind, pp.verification_status AS status, pp.headline, pp.bio,
           ${proAccountStatusSql} AS "accountStatus", u.member_id AS "memberId", u.status AS "userStatus", u.id AS "userId",
           pp.submitted_at AS "submittedAt", pp.review_started_at AS "reviewStartedAt",
           (SELECT r.first_name || ' ' || r.last_name FROM users r WHERE r.id = pp.review_started_by) AS "reviewer",
           pp.info_request AS "infoRequest", pp.info_requested_at AS "infoRequestedAt", pp.info_request_documents AS "infoRequestDocuments",
           pp.rejection_reason AS "rejectionReason", ci.name AS city, u.avatar_key AS "avatarKey", u.email, u.phone, u.first_name || ' ' || u.last_name AS "ownerName",
           to_char(u.birth_date, 'YYYY-MM-DD') AS "birthDate", u.phone_verified_at IS NOT NULL AS "phoneVerified",
           pp.neighborhood, pp.spoken_languages AS "spokenLanguages", pp.years_experience AS "yearsExperience", pp.workshop_address AS "workshopAddress",
           pp.referee_name AS "refereeName", pp.referee_phone AS "refereePhone", pp.referee_email AS "refereeEmail",
           pp.device_imei AS "deviceImei", pp.device_serial AS "deviceSerial"
    FROM pro_profiles pp JOIN users u ON u.id = pp.user_id JOIN cities ci ON ci.id = pp.city_id WHERE pp.id = ${proId}`);
  if (!pro) throw new ApiError(404, "pro_not_found");
  const documents = await c.var.db.execute(sql`
    SELECT id, kind, file_name AS "fileName", status, review_note AS "reviewNote", created_at AS "createdAt"
    FROM pro_documents WHERE pro_id = ${proId} ORDER BY created_at DESC`);
  const [file, reputation] = await Promise.all([proFileStatus(c.var.db, proId), proReputation(c.var.db, proId)]);
  return c.json({ pro, documents, file, reputation });
});

/** An administrator opens a file: the professional sees "Vérification en cours". */
adminRoutes.post("/verifications/:proId/start-review", async (c) => {
  const actor = requirePermission(c, "pros.verify");
  const proId = c.req.param("proId");
  const [pro] = await c.var.db
    .update(schema.proProfiles)
    .set({ verificationStatus: "in_review", reviewStartedAt: new Date(), reviewStartedBy: actor.id, updatedAt: new Date() })
    .where(and(eq(schema.proProfiles.id, proId), eq(schema.proProfiles.verificationStatus, "pending")))
    .returning({ id: schema.proProfiles.id, userId: schema.proProfiles.userId });
  if (!pro) throw new ApiError(409, "not_pending");
  await notify(c.var.db, pro.userId, "verification.in_review",
    { fr: "Vérification en cours", en: "Verification in progress" },
    { fr: "Un membre de l'équipe NOHIVO examine votre dossier.", en: "A member of the NOHIVO team is reviewing your file." },
    "/pro");
  await audit(c, "pro.verification_started", "pro_profile", proId);
  return c.json({ ok: true, accountStatus: "in_review" });
});

const DOCUMENT_KINDS = ["identity", "identity_back", "identity_selfie", "recommendation", "business_registration", "certificate", "insurance", "other"] as const;

/**
 * Asks the professional for additional documents or information. The file goes back to the professional,
 * who completes it and sends it again; the reason is shown on the NOHIVO PRO home screen.
 */
adminRoutes.post("/verifications/:proId/request-info", async (c) => {
  requirePermission(c, "pros.verify");
  const proId = c.req.param("proId");
  const { message, documents } = await parseBody(
    c,
    z.object({ message: z.string().trim().min(5).max(1000), documents: z.array(z.enum(DOCUMENT_KINDS)).max(5).default([]) }),
  );
  const [pro] = await c.var.db
    .update(schema.proProfiles)
    .set({
      verificationStatus: "draft",
      infoRequest: message,
      infoRequestedAt: new Date(),
      infoRequestDocuments: documents,
      reviewStartedAt: null,
      reviewStartedBy: null,
      updatedAt: new Date(),
    })
    .where(and(eq(schema.proProfiles.id, proId), sql`${schema.proProfiles.verificationStatus} IN ('pending', 'in_review')`))
    .returning({ id: schema.proProfiles.id, userId: schema.proProfiles.userId });
  if (!pro) throw new ApiError(409, "not_under_review");
  await notify(c.var.db, pro.userId, "verification.info_requested",
    { fr: "Documents supplémentaires demandés", en: "Additional documents requested" },
    { fr: message, en: message },
    "/pro");
  await audit(c, "pro.verification_info_requested", "pro_profile", proId, { message, documents });
  return c.json({ ok: true, accountStatus: await loadProAccountStatus(c.var.db, proId) });
});

/** Streams a private verification document to an authorised reviewer. */
adminRoutes.get("/documents/:id/file", async (c) => {
  requirePermission(c, "pros.verify");
  const [doc] = await c.var.db.select().from(schema.proDocuments).where(eq(schema.proDocuments.id, c.req.param("id")));
  if (!doc) throw new ApiError(404, "document_not_found");
  const object = await getObject(c.env, c.var.db, doc.objectKey);
  if (!object) throw new ApiError(404, "file_missing");
  await audit(c, "document.viewed", "pro_document", doc.id);
  return new Response(object.body, {
    headers: {
      "Content-Type": object.contentType,
      "Cache-Control": "private, no-store",
      "Content-Disposition": `inline; filename="${doc.fileName.replace(/"/g, "")}"`,
    },
  });
});

adminRoutes.post("/documents/:id/review", async (c) => {
  const actor = requirePermission(c, "pros.verify");
  const { status, note } = await parseBody(c, z.object({ status: z.enum(["approved", "rejected"]), note: z.string().trim().max(500).optional() }));
  const [doc] = await c.var.db
    .update(schema.proDocuments)
    .set({ status, reviewNote: note ?? null, reviewedBy: actor.id, reviewedAt: new Date() })
    .where(eq(schema.proDocuments.id, c.req.param("id")))
    .returning({ id: schema.proDocuments.id });
  if (!doc) throw new ApiError(404, "document_not_found");
  await audit(c, "document." + status, "pro_document", doc.id, { note });
  return c.json({ ok: true });
});

adminRoutes.post("/verifications/:proId/decision", async (c) => {
  const actor = requirePermission(c, "pros.verify");
  const proId = c.req.param("proId");
  if (z.string().uuid().safeParse(proId).success) await assertAdminCountry(c, sql`SELECT user_id FROM pro_profiles WHERE id = ${proId}`);
  const { decision, reason } = await parseBody(
    c,
    z.object({ decision: z.enum(["approved", "rejected"]), reason: z.string().trim().max(1000).optional() }),
  );
  if (decision === "rejected" && !reason) throw new ApiError(422, "reason_required");
  if (decision === "approved") {
    // The green badge is only granted on a complete file whose documents have been approved one by one.
    const file = await proFileStatus(c.var.db, proId);
    if (!file.complete) return c.json({ error: "pro_file_incomplete", missing: file.missing }, 422);
    const docs = await missingApprovedDocuments(c.var.db, proId);
    if (docs.length) return c.json({ error: "approved_documents_required", missing: docs }, 422);
  }
  const [pro] = await c.var.db
    .update(schema.proProfiles)
    .set({
      verificationStatus: decision,
      verifiedAt: decision === "approved" ? new Date() : null,
      verifiedBy: decision === "approved" ? actor.id : null,
      rejectionReason: decision === "rejected" ? reason : null,
      updatedAt: new Date(),
    })
    .where(and(eq(schema.proProfiles.id, proId), sql`${schema.proProfiles.verificationStatus} IN ('pending', 'in_review')`))
    .returning({ id: schema.proProfiles.id, userId: schema.proProfiles.userId });
  if (!pro) throw new ApiError(409, "not_pending");
  // Validated means visible on NOHIVO at once (Romaric, 21/12/2026), even if the professional had not published yet.
  if (decision === "approved") {
    await c.var.db.update(schema.proProfiles).set({ published: true }).where(and(eq(schema.proProfiles.id, proId), eq(schema.proProfiles.published, false)));
  }
  await c.var.db.insert(schema.notifications).values({
    userId: pro.userId,
    type: "verification." + decision,
    title: decision === "approved" ? "Votre compte est approuvé" : "Votre compte a été refusé",
    body: decision === "approved" ? "Votre profil est maintenant visible des clients NOHIVO, avec le badge Vérifié." : reason,
    link: "/pro",
  });
  await audit(c, "pro.verification_" + decision, "pro_profile", proId, { reason });
  return c.json({ ok: true });
});

/* ---------------- Professional services (NOHIVO PRO) ---------------- */

/** Every service and price offered by professionals, to check them and mask a non-compliant one. */
adminRoutes.get("/services", async (c) => {
  requirePermission(c, "moderation.manage");
  const p = parseQuery(c, z.object({
    q: z.string().trim().max(100).optional(),
    hidden: z.enum(["1", "0"]).optional(),
    country: z.string().length(2).optional(),
    page: z.coerce.number().int().min(1).default(1),
  }));
  const filters = [sql`true`];
  if (p.q) {
    const term = `%${p.q}%`;
    filters.push(sql`(pr.label ILIKE ${term} OR pr.description ILIKE ${term} OR pp.display_name ILIKE ${term} OR u.member_id ILIKE ${term})`);
  }
  if (p.hidden === "1") filters.push(sql`pr.hidden_at IS NOT NULL`);
  if (p.hidden === "0") filters.push(sql`pr.hidden_at IS NULL`);
  if (p.country) filters.push(sql`pp.country_code = ${p.country.toUpperCase()}`);
  const rows = await c.var.db.execute(sql`
    SELECT pr.id, pr.label, pr.unit, pr.amount_minor::float8 AS "amountMinor", pr.currency_code AS currency,
           pr.description, pr.conditions, pr.hidden_at AS "hiddenAt", pr.hidden_reason AS "hiddenReason", pr.updated_at AS "updatedAt",
           pp.id AS "proId", pp.display_name AS "proName", pp.slug AS "proSlug", pp.country_code AS "countryCode", u.member_id AS "memberId",
           ci.name AS city, count(*) OVER() AS total
    FROM pro_prices pr JOIN pro_profiles pp ON pp.id = pr.pro_id JOIN users u ON u.id = pp.user_id JOIN cities ci ON ci.id = pp.city_id
    WHERE ${sql.join(filters, sql` AND `)}
    ORDER BY pr.updated_at DESC LIMIT 50 OFFSET ${(p.page - 1) * 50}`);
  return c.json({ services: rows.map(({ total: _t, ...r }) => r), total: rows.length ? Number((rows[0] as { total: number }).total) : 0 });
});

adminRoutes.post("/services/:id/hide", async (c) => {
  const actor = requirePermission(c, "moderation.manage");
  const { reason } = await parseBody(c, z.object({ reason: z.string().trim().min(5).max(500) }));
  const id = c.req.param("id");
  const [row] = (await c.var.db.execute(sql`UPDATE pro_prices pr SET hidden_at = now(), hidden_by = ${actor.id}, hidden_reason = ${reason}
    FROM pro_profiles pp WHERE pr.id = ${id} AND pp.id = pr.pro_id RETURNING pp.user_id AS "userId", pr.label`)) as unknown as { userId: string; label: string }[];
  if (!row) throw new ApiError(404, "price_not_found");
  await notify(c.var.db, row.userId, "service.hidden",
    { fr: `Prestation masquée : ${row.label}`, en: `Service hidden: ${row.label}` },
    { fr: reason, en: reason }, "/pro/profil");
  await audit(c, "service.hidden", "pro_price", id, { reason });
  return c.json({ ok: true });
});

adminRoutes.post("/services/:id/unhide", async (c) => {
  requirePermission(c, "moderation.manage");
  const id = c.req.param("id");
  const [row] = (await c.var.db.execute(sql`UPDATE pro_prices pr SET hidden_at = NULL, hidden_by = NULL, hidden_reason = NULL
    FROM pro_profiles pp WHERE pr.id = ${id} AND pp.id = pr.pro_id RETURNING pp.user_id AS "userId", pr.label`)) as unknown as { userId: string; label: string }[];
  if (!row) throw new ApiError(404, "price_not_found");
  await notify(c.var.db, row.userId, "service.visible",
    { fr: `Prestation de nouveau visible : ${row.label}`, en: `Service visible again: ${row.label}` }, null, "/pro/profil");
  await audit(c, "service.unhidden", "pro_price", id);
  return c.json({ ok: true });
});

/* ---------------- Catalogue ---------------- */

const translationsSchema = z.object({ fr: z.string().trim().min(2).max(120), en: z.string().trim().min(2).max(120) });
/** Documents an administrator can ask for a trade, on top of the identity papers. */
const requiredDocumentsSchema = z.array(z.enum(["certificate", "insurance", "business_registration"])).max(3);

adminRoutes.get("/catalog", async (c) => {
  requirePermission(c, "catalog.manage");
  const rows = await c.var.db.execute(sql`
    SELECT cat.id, cat.slug, cat.icon, cat.sort_order AS "sortOrder", cat.active, cat.module, cat.parent_id AS "parentId",
      (SELECT json_object_agg(language, name) FROM category_translations WHERE category_id = cat.id) AS names,
      coalesce((SELECT json_agg(json_build_object('id', t.id, 'slug', t.slug, 'active', t.active, 'sortOrder', t.sort_order,
          'regulated', t.regulated, 'childCare', t.child_care, 'skills', t.skills, 'requiredDocuments', t.required_documents,
          'keywords', (SELECT keywords FROM trade_translations WHERE trade_id = t.id AND language = 'fr'),
          'names', (SELECT json_object_agg(language, name) FROM trade_translations WHERE trade_id = t.id),
          'homeCandidates', (SELECT count(*) FROM care_candidate_trades x WHERE x.trade_slug = t.slug),
          'pros', (SELECT count(*) FROM pro_trades x WHERE x.trade_id = t.id)) ORDER BY t.sort_order)
        FROM trades t WHERE t.category_id = cat.id), '[]'::json) AS trades
    FROM categories cat ORDER BY cat.sort_order`);
  return c.json({ categories: rows });
});

adminRoutes.post("/categories", async (c) => {
  requirePermission(c, "catalog.manage");
  const input = await parseBody(c, z.object({
    names: translationsSchema, icon: z.string().max(40).default("tools"),
    module: z.enum(["workers", "home"]).default("workers"), parentId: z.string().uuid().nullable().optional(),
  }));
  const db = c.var.db;
  // A category placed in a family takes its family's module; a family stays one level deep.
  let module = input.module;
  if (input.parentId) {
    const [fam] = (await db.execute(sql`SELECT module, parent_id AS "parentId" FROM categories WHERE id = ${input.parentId}`)) as unknown as { module: string; parentId: string | null }[];
    if (!fam || fam.parentId) throw new ApiError(422, "family_invalid");
    module = fam.module as "workers" | "home";
  }
  const [{ next }] = (await db.execute(sql`SELECT coalesce(max(sort_order), 0) + 1 AS next FROM categories`)) as unknown as [{ next: number }];
  const [cat] = await db
    .insert(schema.categories)
    .values({ slug: slugify(input.names.fr), icon: input.icon, sortOrder: Number(next), module, parentId: input.parentId ?? null })
    .onConflictDoNothing()
    .returning();
  if (!cat) throw new ApiError(409, "slug_taken");
  await db.insert(schema.categoryTranslations).values([
    { categoryId: cat.id, language: "fr", name: input.names.fr },
    { categoryId: cat.id, language: "en", name: input.names.en },
  ]);
  await audit(c, "category.created", "category", cat.id, input);
  return c.json({ category: cat }, 201);
});

adminRoutes.patch("/categories/:id", async (c) => {
  requirePermission(c, "catalog.manage");
  const id = c.req.param("id");
  const input = await parseBody(
    c,
    z.object({
      names: translationsSchema.optional(), icon: z.string().max(40).optional(), active: z.boolean().optional(), sortOrder: z.number().int().optional(),
      module: z.enum(["workers", "home"]).optional(), parentId: z.string().uuid().nullable().optional(),
    }),
  );
  const db = c.var.db;
  const patch: Partial<typeof schema.categories.$inferInsert> = {};
  if (input.parentId !== undefined) {
    if (input.parentId) {
      const [fam] = (await db.execute(sql`SELECT module, parent_id AS "parentId" FROM categories WHERE id = ${input.parentId}`)) as unknown as { module: string; parentId: string | null }[];
      const [kids] = (await db.execute(sql`SELECT count(*)::int AS n FROM categories WHERE parent_id = ${id}`)) as unknown as { n: number }[];
      if (!fam || fam.parentId || input.parentId === id || Number(kids.n) > 0) throw new ApiError(422, "family_invalid");
      patch.module = fam.module;
    }
    patch.parentId = input.parentId;
  }
  if (input.module !== undefined && patch.module === undefined) patch.module = input.module;
  if (input.icon !== undefined) patch.icon = input.icon;
  if (input.active !== undefined) patch.active = input.active;
  if (input.sortOrder !== undefined) patch.sortOrder = input.sortOrder;
  if (Object.keys(patch).length) {
    const [u] = await db.update(schema.categories).set(patch).where(eq(schema.categories.id, id)).returning({ id: schema.categories.id });
    if (!u) throw new ApiError(404, "category_not_found");
    // A family's categories follow it into WORKERS or HOME SERVICES.
    if (patch.module) await db.execute(sql`UPDATE categories SET module = ${patch.module} WHERE parent_id = ${id}`);
  }
  if (input.names) {
    for (const [language, name] of Object.entries(input.names)) {
      await db
        .insert(schema.categoryTranslations)
        .values({ categoryId: id, language, name })
        .onConflictDoUpdate({ target: [schema.categoryTranslations.categoryId, schema.categoryTranslations.language], set: { name } });
    }
  }
  await audit(c, "category.updated", "category", id, input);
  return c.json({ ok: true });
});

adminRoutes.post("/trades", async (c) => {
  requirePermission(c, "catalog.manage");
  const input = await parseBody(
    c,
    z.object({
      categoryId: z.string().uuid(), names: translationsSchema, keywords: z.string().max(300).optional(), regulated: z.boolean().default(false),
      childCare: z.boolean().default(false), skills: z.string().trim().max(500).optional(), requiredDocuments: requiredDocumentsSchema.default([]),
    }),
  );
  const db = c.var.db;
  // Trades go in a category, never directly in a family.
  const [kids] = (await db.execute(sql`SELECT count(*)::int AS n FROM categories WHERE parent_id = ${input.categoryId}`)) as unknown as { n: number }[];
  if (Number(kids.n) > 0) throw new ApiError(422, "family_invalid");
  // The same trade never under two names (Romaric, 2026-12-22).
  const same = await db.execute(sql`SELECT 1 FROM trade_translations WHERE language = 'fr' AND lower(unaccent(name)) = lower(unaccent(${input.names.fr}))`);
  if (same.length) throw new ApiError(409, "trade_name_taken");
  const [{ next }] = (await db.execute(sql`SELECT coalesce(max(sort_order), 0) + 1 AS next FROM trades WHERE category_id = ${input.categoryId}`)) as unknown as [{ next: number }];
  const [trade] = await db
    .insert(schema.trades)
    .values({ categoryId: input.categoryId, slug: slugify(input.names.fr), sortOrder: Number(next), regulated: input.regulated,
      childCare: input.childCare, skills: input.skills || null, requiredDocuments: input.requiredDocuments })
    .onConflictDoNothing()
    .returning();
  if (!trade) throw new ApiError(409, "slug_taken");
  await db.insert(schema.tradeTranslations).values([
    { tradeId: trade.id, language: "fr", name: input.names.fr, keywords: input.keywords ?? null },
    { tradeId: trade.id, language: "en", name: input.names.en },
  ]);
  await audit(c, "trade.created", "trade", trade.id, input);
  return c.json({ trade }, 201);
});

adminRoutes.patch("/trades/:id", async (c) => {
  requirePermission(c, "catalog.manage");
  const id = c.req.param("id");
  const input = await parseBody(
    c,
    z.object({
      names: translationsSchema.optional(),
      active: z.boolean().optional(),
      regulated: z.boolean().optional(),
      categoryId: z.string().uuid().optional(),
      sortOrder: z.number().int().optional(),
      childCare: z.boolean().optional(),
      skills: z.string().trim().max(500).nullable().optional(),
      requiredDocuments: requiredDocumentsSchema.optional(),
      keywords: z.string().trim().max(300).nullable().optional(),
    }),
  );
  const db = c.var.db;
  const patch: Partial<typeof schema.trades.$inferInsert> = {};
  if (input.categoryId !== undefined) {
    const [kids] = (await db.execute(sql`SELECT count(*)::int AS n FROM categories WHERE parent_id = ${input.categoryId}`)) as unknown as { n: number }[];
    if (Number(kids.n) > 0) throw new ApiError(422, "family_invalid");
    patch.categoryId = input.categoryId;
  }
  if (input.names) {
    const same = await db.execute(sql`SELECT 1 FROM trade_translations WHERE language = 'fr' AND trade_id <> ${id} AND lower(unaccent(name)) = lower(unaccent(${input.names.fr}))`);
    if (same.length) throw new ApiError(409, "trade_name_taken");
  }
  // Deactivating hides the trade from sign-up and search; the professionals who already have it keep it.
  if (input.active !== undefined) patch.active = input.active;
  if (input.regulated !== undefined) patch.regulated = input.regulated;
  if (input.sortOrder !== undefined) patch.sortOrder = input.sortOrder;
  if (input.childCare !== undefined) patch.childCare = input.childCare;
  if (input.skills !== undefined) patch.skills = input.skills || null;
  if (input.requiredDocuments !== undefined) patch.requiredDocuments = input.requiredDocuments;
  if (Object.keys(patch).length) {
    const [u] = await db.update(schema.trades).set(patch).where(eq(schema.trades.id, id)).returning({ id: schema.trades.id });
    if (!u) throw new ApiError(404, "trade_not_found");
  }
  if (input.names) {
    for (const [language, name] of Object.entries(input.names)) {
      await db
        .insert(schema.tradeTranslations)
        .values({ tradeId: id, language, name })
        .onConflictDoUpdate({ target: [schema.tradeTranslations.tradeId, schema.tradeTranslations.language], set: { name } });
    }
  }
  if (input.keywords !== undefined) await db.execute(sql`UPDATE trade_translations SET keywords = ${input.keywords || null} WHERE trade_id = ${id} AND language = 'fr'`);
  // A HOME SERVICES trade that becomes a childcare trade sends its validated professionals back for the reinforced checks.
  if (input.childCare) {
    await db.execute(sql`UPDATE care_candidates ca SET status = 'awaiting_validation', status_reason = 'Contrôles renforcés garde d''enfants à faire', updated_at = now()
      WHERE ca.status = 'validated' AND EXISTS (SELECT 1 FROM care_candidate_trades ct JOIN trades t ON t.slug = ct.trade_slug WHERE ct.candidate_id = ca.id AND t.id = ${id})
        AND NOT (SELECT bool_and(EXISTS (SELECT 1 FROM care_checks k WHERE k.candidate_id = ca.id AND k.step = s AND k.result = 'passed'))
                 FROM unnest(ARRAY['criminal_record', 'child_references', 'child_safety_training']) AS s)`);
  }
  await audit(c, "trade.updated", "trade", id, input);
  return c.json({ ok: true });
});

/* ---------------- Countries, cities, commissions ---------------- */

adminRoutes.get("/countries", async (c) => {
  requirePermission(c, "geo.manage");
  const rows = await c.var.db.execute(sql`
    SELECT c.code, c.name_fr AS "nameFr", c.name_en AS "nameEn", c.phone_prefix AS "phonePrefix", c.currency_code AS "currencyCode",
           c.timezone, c.active, c.launched, c.payment_methods AS "paymentMethods", c.legal_notes AS "legalNotes",
           (SELECT count(*) FROM cities ci WHERE ci.country_code = c.code)::int AS cities,
           (SELECT count(*) FROM cities ci WHERE ci.country_code = c.code AND ci.active AND ci.launched)::int AS "launchedCities",
           (SELECT count(*) FROM mobility_tariffs t WHERE t.country_code = c.code AND t.active)::int AS "mobilityTariffs",
           (SELECT count(*) FROM partner_plan_prices p WHERE p.country_code = c.code)::int AS "partnerPrices"
    FROM countries c ORDER BY c.launched DESC, c.active DESC, c.name_fr`);
  return c.json({ countries: rows });
});

/** Every city of a country, open or not, for the launch settings. */
adminRoutes.get("/countries/:code/cities", async (c) => {
  requirePermission(c, "geo.manage");
  const code = c.req.param("code").toUpperCase();
  const rows = await c.var.db.execute(sql`
    SELECT ci.id, ci.name, ci.active, ci.launched, ST_Y(ci.location::geometry) AS lat, ST_X(ci.location::geometry) AS lng
    FROM cities ci WHERE ci.country_code = ${code} ORDER BY ci.launched DESC, ci.name`);
  return c.json({ cities: rows });
});

adminRoutes.patch("/countries/:code", async (c) => {
  requirePermission(c, "geo.manage");
  const code = c.req.param("code").toUpperCase();
  const input = await parseBody(
    c,
    z.object({
      active: z.boolean().optional(),
      launched: z.boolean().optional(),
      legalNotes: z.string().max(10000).nullable().optional(),
      paymentMethods: z.array(z.string().max(40)).max(20).optional(),
    }),
  );
  // A launched country is necessarily visible, and a hidden country cannot stay launched.
  if (input.launched === true) input.active = true;
  if (input.active === false) input.launched = false;
  const [u] = await c.var.db.update(schema.countries).set(input).where(eq(schema.countries.code, code)).returning({ code: schema.countries.code });
  if (!u) throw new ApiError(404, "country_not_found");
  await audit(c, "country.updated", "country", code, input);
  return c.json({ ok: true });
});

adminRoutes.post("/cities", async (c) => {
  requirePermission(c, "geo.manage");
  const input = await parseBody(
    c,
    z.object({
      countryCode: z.string().length(2).toUpperCase(),
      name: z.string().trim().min(2).max(120),
      lat: z.number().min(-90).max(90),
      lng: z.number().min(-180).max(180),
      timezone: z.string().max(64).optional(),
      launched: z.boolean().optional(),
    }),
  );
  const [country] = await c.var.db.select().from(schema.countries).where(eq(schema.countries.code, input.countryCode));
  if (!country) throw new ApiError(422, "country_invalid");
  const [city] = await c.var.db
    .insert(schema.cities)
    .values({
      countryCode: input.countryCode,
      name: input.name,
      slug: slugify(input.name),
      location: { lat: input.lat, lng: input.lng },
      timezone: input.timezone ?? country.timezone,
      launched: input.launched ?? false,
    })
    .onConflictDoNothing()
    .returning({ id: schema.cities.id });
  if (!city) throw new ApiError(409, "city_exists");
  await audit(c, "city.created", "city", city.id, input);
  return c.json({ city }, 201);
});

adminRoutes.patch("/cities/:id", async (c) => {
  requirePermission(c, "geo.manage");
  const input = await parseBody(c, z.object({ active: z.boolean().optional(), launched: z.boolean().optional() }).refine((v) => v.active !== undefined || v.launched !== undefined));
  if (input.launched === true) input.active = true;
  if (input.active === false) input.launched = false;
  const [u] = await c.var.db.update(schema.cities).set(input).where(eq(schema.cities.id, c.req.param("id"))).returning({ id: schema.cities.id });
  if (!u) throw new ApiError(404, "city_not_found");
  await audit(c, "city.updated", "city", u.id, input);
  return c.json({ ok: true });
});

adminRoutes.get("/commission-rules", async (c) => {
  requirePermission(c, "finance.read");
  const { country } = parseQuery(c, z.object({ country: z.string().length(2).toUpperCase().default("CM") }));
  const rows = await c.var.db.execute(sql`
    SELECT r.id, r.country_code AS "countryCode", r.category_id AS "categoryId", ct.name AS "categoryName",
           r.trade_id AS "tradeId", tt.name AS "tradeName", r.location, r.flat_minor AS "flatMinor", r.percent_bp AS "percentBp",
           r.min_minor AS "minMinor", r.max_minor AS "maxMinor", r.currency_code AS "currencyCode", r.active
    FROM commission_rules r
    LEFT JOIN category_translations ct ON ct.category_id = r.category_id AND ct.language = 'fr'
    LEFT JOIN trade_translations tt ON tt.trade_id = r.trade_id AND tt.language = 'fr'
    WHERE r.country_code = ${country}
    ORDER BY r.category_id NULLS FIRST, ct.name, tt.name`);
  return c.json({ rules: rows });
});

const ruleSchema = z.object({
  countryCode: z.string().length(2).toUpperCase(),
  categoryId: z.string().uuid().nullable().default(null),
  tradeId: z.string().uuid().nullable().default(null),
  location: z.enum(["at_home", "at_workshop"]).nullable().default(null),
  flatMinor: z.number().int().min(0).default(0),
  percentBp: z.number().int().min(0).max(5000).default(0),
  minMinor: z.number().int().min(0).nullable().default(null),
  maxMinor: z.number().int().min(0).nullable().default(null),
  active: z.boolean().default(true),
});

adminRoutes.post("/commission-rules", async (c) => {
  requirePermission(c, "finance.manage", "rates.manage");
  const input = await parseBody(c, ruleSchema);
  const [country] = await c.var.db.select().from(schema.countries).where(eq(schema.countries.code, input.countryCode));
  if (!country) throw new ApiError(422, "country_invalid");
  const [rule] = await c.var.db
    .insert(schema.commissionRules)
    .values({ ...input, currencyCode: country.currencyCode })
    .returning({ id: schema.commissionRules.id });
  await audit(c, "commission_rule.created", "commission_rule", rule.id, input);
  return c.json({ rule }, 201);
});

adminRoutes.patch("/commission-rules/:id", async (c) => {
  requirePermission(c, "finance.manage", "rates.manage");
  const input = await parseBody(c, ruleSchema.partial().omit({ countryCode: true }));
  const [u] = await c.var.db
    .update(schema.commissionRules)
    .set(input)
    .where(eq(schema.commissionRules.id, c.req.param("id")))
    .returning({ id: schema.commissionRules.id });
  if (!u) throw new ApiError(404, "rule_not_found");
  await audit(c, "commission_rule.updated", "commission_rule", u.id, input);
  return c.json({ ok: true });
});

/* ---------------- Audit log ---------------- */

adminRoutes.get("/audit", async (c) => {
  requirePermission(c, "audit.read");
  const { page } = parseQuery(c, z.object({ page: z.coerce.number().int().min(1).default(1) }));
  const rows = await c.var.db.execute(sql`
    SELECT a.id, a.action, a.entity_type AS "entityType", a.entity_id AS "entityId", a.details, a.ip, a.created_at AS "createdAt",
           u.first_name || ' ' || u.last_name AS actor
    FROM audit_logs a LEFT JOIN users u ON u.id = a.actor_id
    ORDER BY a.created_at DESC LIMIT 100 OFFSET ${(page - 1) * 100}`);
  return c.json({ entries: rows });
});

/* ---------------- Interventions ---------------- */

adminRoutes.get("/bookings", async (c) => {
  requirePermission(c, "bookings.read");
  const p = parseQuery(c, z.object({
    status: z.enum(["pending", "accepted", "on_the_way", "arrived", "declined", "in_progress", "completed", "confirmed", "cancelled", "disputed"]).optional(),
    page: z.coerce.number().int().min(1).max(200).default(1),
  }));
  const rows = await c.var.db.execute(sql`
    SELECT b.id, b.status, b.scheduled_at AS "scheduledAt", b.price_minor::float8 AS "priceMinor", b.currency_code AS currency,
           b.created_at AS "createdAt", r.title, pp.display_name AS "proName", pp.slug AS "proSlug",
           u.first_name || ' ' || u.last_name AS "clientName", ci.name AS city, ci.country_code AS "countryCode",
           cm.amount_minor::float8 AS "commissionMinor", cm.status AS "commissionStatus",
           count(*) OVER() AS total
    FROM bookings b
    JOIN service_requests r ON r.id = b.request_id
    JOIN pro_profiles pp ON pp.id = b.pro_id
    JOIN users u ON u.id = b.client_id
    JOIN cities ci ON ci.id = b.city_id
    LEFT JOIN commissions cm ON cm.booking_id = b.id
    WHERE ${p.status ? sql`b.status = ${p.status}` : sql`true`}
    ORDER BY b.updated_at DESC LIMIT 50 OFFSET ${(p.page - 1) * 50}`);
  const total = rows.length ? Number((rows[0] as { total: number }).total) : 0;
  return c.json({ bookings: rows.map(({ total: _t, ...r }) => r), total });
});

/* ---------------- Disputes ---------------- */

adminRoutes.get("/disputes", async (c) => {
  requirePermission(c, "disputes.manage");
  const status = c.req.query("status");
  const rows = await c.var.db.execute(sql`
    SELECT d.id, d.reason, d.description, d.status, d.resolution, d.created_at AS "createdAt",
           b.id AS "bookingId", b.status AS "bookingStatus", b.price_minor::float8 AS "priceMinor", b.currency_code AS currency,
           r.title, pp.display_name AS "proName", pp.slug AS "proSlug",
           cu.first_name || ' ' || cu.last_name AS "clientName", cu.email AS "clientEmail", cu.phone AS "clientPhone",
           ou.first_name || ' ' || ou.last_name AS "openedByName", (d.opened_by = b.client_id) AS "openedByClient",
           (SELECT h.from_status FROM booking_status_history h WHERE h.booking_id = b.id AND h.to_status = 'disputed'
              ORDER BY h.created_at DESC LIMIT 1) AS "previousStatus"
    FROM disputes d
    JOIN bookings b ON b.id = d.booking_id
    JOIN service_requests r ON r.id = b.request_id
    JOIN pro_profiles pp ON pp.id = b.pro_id
    JOIN users cu ON cu.id = b.client_id
    JOIN users ou ON ou.id = d.opened_by
    WHERE ${status === "closed" ? sql`d.status IN ('resolved', 'rejected')` : sql`d.status IN ('open', 'investigating')`}
    ORDER BY d.created_at DESC LIMIT 100`);
  return c.json({ disputes: rows });
});

adminRoutes.post("/disputes/:id", async (c) => {
  const actor = requirePermission(c, "disputes.manage");
  const input = await parseBody(c, z.object({
    status: z.enum(["investigating", "resolved", "rejected"]),
    resolution: z.string().trim().max(2000).optional(),
    /** Booking outcome when the dispute is closed. */
    bookingOutcome: z.enum(["restore", "cancelled", "confirmed"]).optional(),
  }));
  const id = c.req.param("id");
  const rows = await c.var.db.execute(sql`
    SELECT d.id, d.booking_id AS "bookingId", b.client_id AS "clientId", pp.user_id AS "proUserId", b.request_id AS "requestId", b.status AS "bookingStatus",
           (SELECT h.from_status FROM booking_status_history h WHERE h.booking_id = b.id AND h.to_status = 'disputed'
              ORDER BY h.created_at DESC LIMIT 1) AS "previousStatus"
    FROM disputes d JOIN bookings b ON b.id = d.booking_id JOIN pro_profiles pp ON pp.id = b.pro_id
    WHERE d.id = ${id} AND d.status IN ('open', 'investigating')`);
  const d = rows[0] as { id: string; bookingId: string; clientId: string; proUserId: string; requestId: string; bookingStatus: string; previousStatus: string | null } | undefined;
  if (!d) throw new ApiError(404, "dispute_not_found");
  const closing = input.status !== "investigating";
  if (closing && !input.resolution) throw new ApiError(422, "resolution_required");
  await c.var.db.execute(sql`UPDATE disputes SET status = ${input.status}, resolution = ${input.resolution ?? null},
    handled_by = ${actor.id}, updated_at = now() WHERE id = ${d.id}`);
  if (closing && d.bookingStatus === "disputed") {
    const outcome = input.bookingOutcome ?? "restore";
    const target = outcome === "restore" ? (d.previousStatus ?? "accepted") : outcome;
    await c.var.db.execute(sql`UPDATE bookings SET status = ${target}::booking_status, updated_at = now()
      ${target === "confirmed" ? sql`, confirmed_at = coalesce(confirmed_at, now())` : sql``} WHERE id = ${d.bookingId}`);
    await c.var.db.execute(sql`INSERT INTO booking_status_history (booking_id, from_status, to_status, actor_id, note)
      VALUES (${d.bookingId}, 'disputed', ${target}::booking_status, ${actor.id}, ${input.resolution ?? null})`);
    if (target === "confirmed" && d.previousStatus !== "confirmed") {
      await createCommission(c.var.db, d.bookingId);
    }
    // Money paid from the wallet follows the decision: sent to the pro, or given back to the client.
    if (target === "confirmed") await releaseBooking(c.var.db, d.bookingId, actor.id);
    if (target === "cancelled") await refundBooking(c.var.db, d.bookingId, actor.id);
  }
  for (const userId of [d.clientId, d.proUserId]) {
    await notify(c.var.db, userId, "dispute." + input.status,
      closing ? { fr: "Réclamation traitée", en: "Complaint handled" } : { fr: "Réclamation en cours d'examen", en: "Complaint under review" },
      input.resolution ? { fr: input.resolution, en: input.resolution } : null, `/demandes/${d.requestId}`);
  }
  await audit(c, "dispute." + input.status, "dispute", d.id, { resolution: input.resolution, outcome: input.bookingOutcome });
  return c.json({ ok: true });
});

/* ---------------- Reports and reviews ---------------- */

adminRoutes.get("/reports", async (c) => {
  requirePermission(c, "moderation.manage");
  const status = c.req.query("status") === "closed" ? sql`r.status <> 'open'` : sql`r.status = 'open'`;
  const rows = await c.var.db.execute(sql`
    SELECT r.id, r.entity_type AS "entityType", r.entity_id AS "entityId", r.reason, r.details, r.status, r.created_at AS "createdAt",
           u.first_name || ' ' || u.last_name AS "reporterName",
           CASE r.entity_type
             WHEN 'pro' THEN (SELECT display_name FROM pro_profiles WHERE id = r.entity_id)
             WHEN 'review' THEN (SELECT left(coalesce(comment, rating || '/5'), 200) FROM reviews WHERE id = r.entity_id)
             WHEN 'message' THEN (SELECT left(coalesce(body, ''), 200) FROM messages WHERE id = r.entity_id)
             WHEN 'user' THEN (SELECT first_name || ' ' || last_name FROM users WHERE id = r.entity_id)
           END AS "entityLabel",
           CASE WHEN r.entity_type = 'pro' THEN (SELECT slug FROM pro_profiles WHERE id = r.entity_id) END AS "proSlug",
           CASE WHEN r.entity_type = 'review' THEN (SELECT hidden FROM reviews WHERE id = r.entity_id) END AS "reviewHidden"
    FROM reports r JOIN users u ON u.id = r.reporter_id
    WHERE ${status} ORDER BY r.created_at DESC LIMIT 100`);
  return c.json({ reports: rows });
});

adminRoutes.post("/reports/:id", async (c) => {
  const actor = requirePermission(c, "moderation.manage");
  const { status } = await parseBody(c, z.object({ status: z.enum(["reviewed", "dismissed"]) }));
  const rows = await c.var.db.execute(sql`UPDATE reports SET status = ${status}, handled_by = ${actor.id} WHERE id = ${c.req.param("id")} RETURNING id`);
  if (!rows.length) throw new ApiError(404, "report_not_found");
  await audit(c, "report." + status, "report", c.req.param("id"));
  return c.json({ ok: true });
});

adminRoutes.post("/reviews/:id/visibility", async (c) => {
  requirePermission(c, "moderation.manage");
  const { hidden } = await parseBody(c, z.object({ hidden: z.boolean() }));
  const rows = await c.var.db.execute(sql`UPDATE reviews SET hidden = ${hidden} WHERE id = ${c.req.param("id")} RETURNING pro_id AS "proId"`);
  const review = rows[0] as { proId: string } | undefined;
  if (!review) throw new ApiError(404, "review_not_found");
  await refreshRating(c.var.db, review.proId);
  await audit(c, hidden ? "review.hidden" : "review.shown", "review", c.req.param("id"));
  return c.json({ ok: true });
});

/* ---------------- Commissions owed and payments ---------------- */

adminRoutes.get("/commissions", async (c) => {
  requirePermission(c, "finance.read");
  const p = parseQuery(c, z.object({ status: z.enum(["due", "paid", "waived"]).default("due"), q: z.string().trim().max(100).optional() }));
  const search = p.q ? sql`AND unaccent(pp.display_name) ILIKE unaccent(${"%" + p.q + "%"})` : sql``;
  const [rows, byPro] = await Promise.all([
    c.var.db.execute(sql`
      SELECT cm.id, cm.amount_minor::float8 AS "amountMinor", cm.currency_code AS currency, cm.status, cm.paid_at AS "paidAt",
             cm.created_at AS "createdAt", pp.display_name AS "proName", pp.slug AS "proSlug", r.title,
             b.price_minor::float8 AS "priceMinor", p.method, p.provider_ref AS reference
      FROM commissions cm
      JOIN pro_profiles pp ON pp.id = cm.pro_id
      JOIN bookings b ON b.id = cm.booking_id
      JOIN service_requests r ON r.id = b.request_id
      LEFT JOIN payments p ON p.id = cm.payment_id
      WHERE cm.status = ${p.status} ${search}
      ORDER BY cm.created_at DESC LIMIT 200`),
    c.var.db.execute(sql`
      SELECT pp.display_name AS "proName", pp.slug AS "proSlug", cm.currency_code AS currency,
             sum(cm.amount_minor)::float8 AS "dueMinor", count(*)::int AS count
      FROM commissions cm JOIN pro_profiles pp ON pp.id = cm.pro_id
      WHERE cm.status = 'due' GROUP BY pp.id, pp.display_name, pp.slug, cm.currency_code
      ORDER BY sum(cm.amount_minor) DESC LIMIT 50`),
  ]);
  return c.json({ commissions: rows, duePerPro: byPro });
});

adminRoutes.post("/commissions/:id/settle", async (c) => {
  const actor = requirePermission(c, "finance.manage", "cash.manage");
  const input = await parseBody(c, z.object({
    action: z.enum(["paid", "waived"]),
    method: z.enum(["mtn_momo", "orange_money", "cash", "bank_transfer", "card", "other"]).optional(),
    reference: z.string().trim().max(120).optional(),
  }));
  const id = c.req.param("id");
  const rows = await c.var.db.execute(sql`SELECT cm.id, cm.amount_minor::float8 AS "amountMinor", cm.currency_code AS currency, pp.user_id AS "proUserId"
    FROM commissions cm JOIN pro_profiles pp ON pp.id = cm.pro_id WHERE cm.id = ${id} AND cm.status = 'due'`);
  const cm = rows[0] as { id: string; amountMinor: number; currency: string; proUserId: string } | undefined;
  if (!cm) throw new ApiError(404, "commission_not_due");
  if (input.action === "paid") {
    if (!input.method) throw new ApiError(422, "method_required");
    const pay = await c.var.db.execute(sql`INSERT INTO payments (payer_id, purpose, amount_minor, currency_code, provider, provider_ref, method, status, recorded_by)
      VALUES (${cm.proUserId}, 'commission', ${cm.amountMinor}, ${cm.currency}, 'manual', ${input.reference ?? null}, ${input.method}, 'succeeded', ${actor.id})
      RETURNING id`);
    await c.var.db.execute(sql`UPDATE commissions SET status = 'paid', paid_at = now(), payment_id = ${(pay[0] as { id: string }).id} WHERE id = ${cm.id}`);
  } else {
    await c.var.db.execute(sql`UPDATE commissions SET status = 'waived' WHERE id = ${cm.id}`);
  }
  await audit(c, "commission." + input.action, "commission", cm.id, { method: input.method, reference: input.reference });
  return c.json({ ok: true });
});

/* ---------------- NOHIVO FLASH and NOHIVO GO ---------------- */

adminRoutes.route("/mobility", mobilityAdminRoutes);
