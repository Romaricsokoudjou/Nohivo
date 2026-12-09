import { getObject } from "../lib/storage";
import { Hono } from "hono";
import { and, eq, sql } from "drizzle-orm";
import { z } from "zod";
import type { AppEnv } from "../env";
import { schema } from "../db/client";
import { ApiError, parseBody, parseQuery, slugify } from "../lib/http";
import { requirePermission, requireUser } from "../lib/session";
import { audit } from "../lib/audit";

export const adminRoutes = new Hono<AppEnv>();

// Every admin route requires an administrative role.
adminRoutes.use(async (c, next) => {
  const user = requireUser(c);
  if (!user.adminRole) throw new ApiError(403, "forbidden");
  await next();
});

/* ---------------- Dashboard ---------------- */

adminRoutes.get("/stats", async (c) => {
  requirePermission(c, "stats.read");
  const [row] = await c.var.db.execute(sql`
    SELECT
      (SELECT count(*) FROM users)::int AS users,
      (SELECT count(*) FROM user_roles WHERE role = 'client')::int AS clients,
      (SELECT count(*) FROM pro_profiles)::int AS pros,
      (SELECT count(*) FROM pro_profiles WHERE verification_status = 'approved')::int AS "verifiedPros",
      (SELECT count(*) FROM pro_profiles WHERE verification_status = 'pending')::int AS "pendingVerifications",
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
    filters.push(sql`(u.email ILIKE ${term} OR u.phone ILIKE ${term} OR (u.first_name || ' ' || u.last_name) ILIKE ${term})`);
  }
  if (p.role) filters.push(sql`EXISTS (SELECT 1 FROM user_roles r WHERE r.user_id = u.id AND r.role = ${p.role})`);
  if (p.status) filters.push(sql`u.status = ${p.status}`);
  const rows = await c.var.db.execute(sql`
    SELECT u.id, u.first_name AS "firstName", u.last_name AS "lastName", u.email, u.phone, u.status,
           u.country_code AS "countryCode", u.created_at AS "createdAt", u.last_login_at AS "lastLoginAt",
           u.email_verified_at IS NOT NULL AS "emailVerified",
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
  const [updated] = await c.var.db.update(schema.users).set({ adminRoleId: roleId }).where(eq(schema.users.id, id)).returning({ id: schema.users.id });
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
  const { status } = parseQuery(c, z.object({ status: z.enum(["pending", "approved", "rejected", "draft"]).default("pending") }));
  const rows = await c.var.db.execute(sql`
    SELECT pp.id, pp.slug, pp.display_name AS "displayName", pp.kind, pp.verification_status AS status,
           pp.updated_at AS "submittedAt", ci.name AS city, u.email, u.phone,
           u.first_name || ' ' || u.last_name AS "ownerName",
           (SELECT count(*) FROM pro_documents d WHERE d.pro_id = pp.id)::int AS documents
    FROM pro_profiles pp JOIN users u ON u.id = pp.user_id JOIN cities ci ON ci.id = pp.city_id
    WHERE pp.verification_status = ${status}
    ORDER BY pp.updated_at ASC LIMIT 100`);
  return c.json({ pros: rows });
});

adminRoutes.get("/verifications/:proId", async (c) => {
  requirePermission(c, "pros.verify");
  const proId = c.req.param("proId");
  const [pro] = await c.var.db.execute(sql`
    SELECT pp.id, pp.slug, pp.display_name AS "displayName", pp.kind, pp.verification_status AS status, pp.headline, pp.bio,
           pp.rejection_reason AS "rejectionReason", ci.name AS city, u.email, u.phone, u.first_name || ' ' || u.last_name AS "ownerName"
    FROM pro_profiles pp JOIN users u ON u.id = pp.user_id JOIN cities ci ON ci.id = pp.city_id WHERE pp.id = ${proId}`);
  if (!pro) throw new ApiError(404, "pro_not_found");
  const documents = await c.var.db.execute(sql`
    SELECT id, kind, file_name AS "fileName", status, review_note AS "reviewNote", created_at AS "createdAt"
    FROM pro_documents WHERE pro_id = ${proId} ORDER BY created_at DESC`);
  return c.json({ pro, documents });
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
  const { decision, reason } = await parseBody(
    c,
    z.object({ decision: z.enum(["approved", "rejected"]), reason: z.string().trim().max(1000).optional() }),
  );
  if (decision === "rejected" && !reason) throw new ApiError(422, "reason_required");
  if (decision === "approved") {
    const ok = await c.var.db.execute(
      sql`SELECT 1 FROM pro_documents WHERE pro_id = ${proId} AND kind = 'identity' AND status = 'approved' LIMIT 1`,
    );
    if (!ok.length) throw new ApiError(422, "approved_identity_document_required");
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
    .where(and(eq(schema.proProfiles.id, proId), eq(schema.proProfiles.verificationStatus, "pending")))
    .returning({ id: schema.proProfiles.id, userId: schema.proProfiles.userId });
  if (!pro) throw new ApiError(409, "not_pending");
  await c.var.db.insert(schema.notifications).values({
    userId: pro.userId,
    type: "verification." + decision,
    title: decision === "approved" ? "Votre profil est vérifié" : "Votre dossier de vérification a été refusé",
    body: decision === "approved" ? "Le badge Vérifié est maintenant visible sur votre profil." : reason,
    link: "/pro",
  });
  await audit(c, "pro.verification_" + decision, "pro_profile", proId, { reason });
  return c.json({ ok: true });
});

/* ---------------- Catalogue ---------------- */

const translationsSchema = z.object({ fr: z.string().trim().min(2).max(120), en: z.string().trim().min(2).max(120) });

adminRoutes.get("/catalog", async (c) => {
  requirePermission(c, "catalog.manage");
  const rows = await c.var.db.execute(sql`
    SELECT cat.id, cat.slug, cat.icon, cat.sort_order AS "sortOrder", cat.active,
      (SELECT json_object_agg(language, name) FROM category_translations WHERE category_id = cat.id) AS names,
      coalesce((SELECT json_agg(json_build_object('id', t.id, 'slug', t.slug, 'active', t.active, 'sortOrder', t.sort_order,
          'regulated', t.regulated,
          'names', (SELECT json_object_agg(language, name) FROM trade_translations WHERE trade_id = t.id),
          'pros', (SELECT count(*) FROM pro_trades x WHERE x.trade_id = t.id)) ORDER BY t.sort_order)
        FROM trades t WHERE t.category_id = cat.id), '[]'::json) AS trades
    FROM categories cat ORDER BY cat.sort_order`);
  return c.json({ categories: rows });
});

adminRoutes.post("/categories", async (c) => {
  requirePermission(c, "catalog.manage");
  const input = await parseBody(c, z.object({ names: translationsSchema, icon: z.string().max(40).default("tools") }));
  const db = c.var.db;
  const [{ next }] = (await db.execute(sql`SELECT coalesce(max(sort_order), 0) + 1 AS next FROM categories`)) as unknown as [{ next: number }];
  const [cat] = await db
    .insert(schema.categories)
    .values({ slug: slugify(input.names.fr), icon: input.icon, sortOrder: Number(next) })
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
    z.object({ names: translationsSchema.optional(), icon: z.string().max(40).optional(), active: z.boolean().optional(), sortOrder: z.number().int().optional() }),
  );
  const db = c.var.db;
  const patch: Partial<typeof schema.categories.$inferInsert> = {};
  if (input.icon !== undefined) patch.icon = input.icon;
  if (input.active !== undefined) patch.active = input.active;
  if (input.sortOrder !== undefined) patch.sortOrder = input.sortOrder;
  if (Object.keys(patch).length) {
    const [u] = await db.update(schema.categories).set(patch).where(eq(schema.categories.id, id)).returning({ id: schema.categories.id });
    if (!u) throw new ApiError(404, "category_not_found");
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
    z.object({ categoryId: z.string().uuid(), names: translationsSchema, keywords: z.string().max(300).optional(), regulated: z.boolean().default(false) }),
  );
  const db = c.var.db;
  const [{ next }] = (await db.execute(sql`SELECT coalesce(max(sort_order), 0) + 1 AS next FROM trades WHERE category_id = ${input.categoryId}`)) as unknown as [{ next: number }];
  const [trade] = await db
    .insert(schema.trades)
    .values({ categoryId: input.categoryId, slug: slugify(input.names.fr), sortOrder: Number(next), regulated: input.regulated })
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
    }),
  );
  const db = c.var.db;
  const patch: Partial<typeof schema.trades.$inferInsert> = {};
  if (input.active !== undefined) patch.active = input.active;
  if (input.regulated !== undefined) patch.regulated = input.regulated;
  if (input.categoryId !== undefined) patch.categoryId = input.categoryId;
  if (input.sortOrder !== undefined) patch.sortOrder = input.sortOrder;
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
  await audit(c, "trade.updated", "trade", id, input);
  return c.json({ ok: true });
});

/* ---------------- Countries, cities, commissions ---------------- */

adminRoutes.get("/countries", async (c) => {
  requirePermission(c, "geo.manage");
  const rows = await c.var.db.execute(sql`
    SELECT c.code, c.name_fr AS "nameFr", c.name_en AS "nameEn", c.phone_prefix AS "phonePrefix", c.currency_code AS "currencyCode",
           c.timezone, c.active, c.launched, c.payment_methods AS "paymentMethods", c.legal_notes AS "legalNotes",
           (SELECT count(*) FROM cities ci WHERE ci.country_code = c.code)::int AS cities
    FROM countries c ORDER BY c.launched DESC, c.name_fr`);
  return c.json({ countries: rows });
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
    })
    .onConflictDoNothing()
    .returning({ id: schema.cities.id });
  if (!city) throw new ApiError(409, "city_exists");
  await audit(c, "city.created", "city", city.id, input);
  return c.json({ city }, 201);
});

adminRoutes.patch("/cities/:id", async (c) => {
  requirePermission(c, "geo.manage");
  const input = await parseBody(c, z.object({ active: z.boolean() }));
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
  requirePermission(c, "finance.manage");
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
  requirePermission(c, "finance.manage");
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
