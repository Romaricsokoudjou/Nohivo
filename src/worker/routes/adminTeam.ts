import { Hono } from "hono";
import { sql } from "drizzle-orm";
import { z } from "zod";
import type { AppEnv } from "../env";
import { ApiError, parseBody } from "../lib/http";
import { requirePermission, requireSuperAdmin } from "../lib/session";
import { audit } from "../lib/audit";
import { notify } from "../lib/notify";

/**
 * ADMIN › Équipe et rôles (Romaric, 2026-12-20: « beaucoup de rôle que je pourrais attribuer pour ne pas être trop occupé »).
 * The super administrator adds a person by identifier with a role and, if wanted, one country; ready-made roles stay as they
 * are, and roles « sur mesure » are made by ticking permissions. Every change goes to the journal.
 */
export const adminTeamRoutes = new Hono<AppEnv>();

/** Never in a role « sur mesure »: managing the team and the security settings stays with the super administrator. */
const RESERVED = ["admins.manage", "security.manage"];
/** NOHIVO ADS was removed (Romaric, 2026-12-22 : « ça ne doit plus exister ») : its permission is no longer offered. */
const RETIRED = ["ads.manage"];

adminTeamRoutes.get("/team", async (c) => {
  requirePermission(c, "admins.manage");
  const db = c.var.db;
  const [members, roles, permissions] = await Promise.all([
    db.execute(sql`SELECT u.id, u.member_id AS "memberId", trim(u.first_name || ' ' || u.last_name) AS name, u.email,
        ar.key AS role, ar.name AS "roleName", u.status,
        coalesce((SELECT json_agg(json_build_object('country', z.country_code, 'cityId', z.city_id, 'cityName', ci.name) ORDER BY z.country_code, ci.name NULLS FIRST)
          FROM admin_zones z LEFT JOIN cities ci ON ci.id = z.city_id WHERE z.user_id = u.id), '[]'::json) AS zones,
        s.amount_minor::float8 AS "salaryMinor", s.currency_code AS "salaryCurrency",
        (SELECT max(sp.month) FROM admin_salary_payments sp WHERE sp.user_id = u.id) AS "lastPaidMonth",
        EXISTS (SELECT 1 FROM user_totp t WHERE t.user_id = u.id AND t.enabled_at IS NOT NULL) AS "twoFactor",
        (SELECT max(a.created_at) FROM audit_logs a WHERE a.actor_id = u.id) AS "lastActionAt"
      FROM users u JOIN admin_roles ar ON ar.id = u.admin_role_id LEFT JOIN admin_salaries s ON s.user_id = u.id
      ORDER BY ar.key = 'super_admin' DESC, u.first_name, u.last_name`),
    db.execute(sql`SELECT r.key, r.name, r.description, r.custom,
        coalesce((SELECT array_agg(p.permission ORDER BY p.permission) FROM admin_role_permissions p WHERE p.role_id = r.id), '{}') AS permissions,
        (SELECT count(*) FROM users u WHERE u.admin_role_id = r.id)::int AS members
      FROM admin_roles r WHERE r.key <> 'ads_manager' ORDER BY r.key = 'super_admin' DESC, r.key = 'delegate_admin' DESC, r.custom, r.name`),
    db.execute(sql`SELECT key, description FROM admin_permissions WHERE key <> ALL(${`{${[...RESERVED, ...RETIRED].join(",")}}`}::text[]) ORDER BY key`),
  ]);
  return c.json({ members, roles, permissions });
});

const memberSchema = z.string().trim().min(3).max(120);
const zonesSchema = z.array(z.object({ country: z.string().length(2).toUpperCase(), city: z.string().uuid().nullable().optional() })).max(40);

/** Zones of one administrator: whole countries and cities; an empty list = every country. */
async function setZones(db: AppEnv["Variables"]["db"], userId: string, zones: z.infer<typeof zonesSchema>) {
  for (const z0 of zones) {
    const [ok] = z0.city
      ? await db.execute(sql`SELECT 1 FROM cities WHERE id = ${z0.city} AND country_code = ${z0.country}`)
      : await db.execute(sql`SELECT 1 FROM countries WHERE code = ${z0.country}`);
    if (!ok) throw new ApiError(422, z0.city ? "city_invalid" : "country_invalid");
  }
  // A whole country already covers its cities: those cities are not kept twice.
  const whole = new Set(zones.filter((x) => !x.city).map((x) => x.country));
  const kept = zones.filter((x) => !x.city || !whole.has(x.country));
  await db.transaction(async (tx) => {
    await tx.execute(sql`DELETE FROM admin_zones WHERE user_id = ${userId}`);
    for (const x of kept) await tx.execute(sql`INSERT INTO admin_zones (user_id, country_code, city_id) VALUES (${userId}, ${x.country}, ${x.city ?? null}) ON CONFLICT DO NOTHING`);
    // The zones are the only record now; the former single country stays empty so it never adds a zone back.
    await tx.execute(sql`UPDATE users SET admin_country_code = NULL WHERE id = ${userId}`);
  });
  return kept;
}

adminTeamRoutes.post("/team", async (c) => {
  const actor = requirePermission(c, "admins.manage");
  const input = await parseBody(c, z.object({
    member: memberSchema, role: z.string().max(40),
    zones: zonesSchema.optional(),
    country: z.string().length(2).toUpperCase().nullable().optional(),
  }));
  const db = c.var.db;
  const m = input.member.toUpperCase();
  const [u] = (await db.execute(sql`SELECT id, status, first_name AS "firstName" FROM users
    WHERE member_id = ${m} OR upper(email) = ${m} OR phone = ${input.member} OR phone = ${"+" + input.member.replace(/^\+/, "")} LIMIT 1`)) as unknown as
    { id: string; status: string; firstName: string }[];
  if (!u) throw new ApiError(404, "user_not_found");
  if (u.id === actor.id) throw new ApiError(422, "cannot_change_own_role");
  if (u.status !== "active") throw new ApiError(422, "user_not_active");
  const [r] = (await db.execute(sql`SELECT id, key, name FROM admin_roles WHERE key = ${input.role}`)) as unknown as { id: string; key: string; name: string }[];
  if (!r) throw new ApiError(422, "role_invalid");
  const zones = input.zones ?? (input.country ? [{ country: input.country, city: null }] : []);
  await db.execute(sql`UPDATE users SET admin_role_id = ${r.id}, activated_at = coalesce(activated_at, now()) WHERE id = ${u.id}`);
  const kept = await setZones(db, u.id, r.key === "super_admin" ? [] : zones);
  await audit(c, "admin.team_member_set", "user", u.id, { role: input.role, zones: kept });
  await notify(db, u.id, "admin.role_given", { fr: `Rôle NOHIVO ADMIN : ${r.name}`, en: `NOHIVO ADMIN role: ${r.name}` },
    { fr: "Connectez-vous sur admin.nohivo.space et activez la double vérification.", en: "Sign in at admin.nohivo.space and turn on double verification." }, "/parametres#double-verification");
  return c.json({ ok: true, id: u.id });
});

/** Change the zones of someone already in the team. */
adminTeamRoutes.put("/team/:id/zones", async (c) => {
  const actor = requirePermission(c, "admins.manage");
  const id = z.string().uuid().parse(c.req.param("id"));
  const { zones } = await parseBody(c, z.object({ zones: zonesSchema }));
  const db = c.var.db;
  const [u] = (await db.execute(sql`SELECT ar.key FROM users u JOIN admin_roles ar ON ar.id = u.admin_role_id WHERE u.id = ${id}`)) as unknown as { key: string }[];
  if (!u) throw new ApiError(404, "user_not_found");
  if (id === actor.id || u.key === "super_admin") throw new ApiError(422, "cannot_change_own_role");
  const kept = await setZones(db, id, zones);
  await audit(c, "admin.team_zones_set", "user", id, { zones: kept });
  return c.json({ ok: true });
});

/** « Je peux organiser et fixer des salaires des administrateurs » : the super administrator alone. */
adminTeamRoutes.put("/team/:id/salary", async (c) => {
  const actor = requireSuperAdmin(c);
  const id = z.string().uuid().parse(c.req.param("id"));
  const input = await parseBody(c, z.object({
    amountMinor: z.number().int().min(0).max(1e12), currency: z.string().length(3).toUpperCase(), note: z.string().trim().max(300).nullish(),
  }));
  const db = c.var.db;
  const [u] = await db.execute(sql`SELECT 1 FROM users WHERE id = ${id} AND admin_role_id IS NOT NULL`);
  if (!u) throw new ApiError(404, "user_not_found");
  const [cur] = await db.execute(sql`SELECT 1 FROM currencies WHERE code = ${input.currency}`);
  if (!cur) throw new ApiError(422, "currency_invalid");
  await db.execute(sql`INSERT INTO admin_salaries (user_id, amount_minor, currency_code, note, updated_by) VALUES (${id}, ${input.amountMinor}, ${input.currency}, ${input.note ?? null}, ${actor.id})
    ON CONFLICT (user_id) DO UPDATE SET amount_minor = EXCLUDED.amount_minor, currency_code = EXCLUDED.currency_code, note = EXCLUDED.note,
      updated_by = EXCLUDED.updated_by, updated_at = now()`);
  await audit(c, "admin.salary_set", "user", id, { amountMinor: input.amountMinor, currency: input.currency });
  return c.json({ ok: true });
});

/** A salary paid outside NOHIVO (Mobile Money, bank, cash), written down once per month. */
adminTeamRoutes.post("/team/:id/salary-payments", async (c) => {
  const actor = requireSuperAdmin(c);
  const id = z.string().uuid().parse(c.req.param("id"));
  const input = await parseBody(c, z.object({
    month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/),
    method: z.enum(["mobile_money", "bank_transfer", "cash", "other"]),
    reference: z.string().trim().max(120).nullish(),
  }));
  const db = c.var.db;
  const [s] = (await db.execute(sql`SELECT amount_minor::float8 AS amount, currency_code AS currency FROM admin_salaries WHERE user_id = ${id}`)) as unknown as { amount: number; currency: string }[];
  if (!s || !s.amount) throw new ApiError(422, "salary_missing");
  const rows = await db.execute(sql`INSERT INTO admin_salary_payments (user_id, month, amount_minor, currency_code, method, reference, paid_by)
    VALUES (${id}, ${input.month}, ${s.amount}, ${s.currency}, ${input.method}, ${input.reference ?? null}, ${actor.id})
    ON CONFLICT (user_id, month) DO NOTHING RETURNING id`);
  if (!rows.length) throw new ApiError(409, "salary_already_paid");
  await audit(c, "admin.salary_paid", "user", id, { month: input.month, amountMinor: s.amount, currency: s.currency, method: input.method });
  return c.json({ ok: true }, 201);
});

adminTeamRoutes.get("/team/:id/salary-payments", async (c) => {
  requireSuperAdmin(c);
  const id = z.string().uuid().parse(c.req.param("id"));
  const rows = await c.var.db.execute(sql`SELECT p.id, p.month, p.amount_minor::float8 AS "amountMinor", p.currency_code AS currency, p.method, p.reference,
      p.created_at AS "createdAt" FROM admin_salary_payments p WHERE p.user_id = ${id} ORDER BY p.month DESC LIMIT 36`);
  return c.json({ payments: rows });
});

adminTeamRoutes.delete("/team/:id", async (c) => {
  const actor = requirePermission(c, "admins.manage");
  const id = c.req.param("id");
  if (!z.string().uuid().safeParse(id).success) throw new ApiError(404, "user_not_found");
  if (id === actor.id) throw new ApiError(422, "cannot_change_own_role");
  const done = await c.var.db.execute(sql`UPDATE users SET admin_role_id = NULL, admin_country_code = NULL WHERE id = ${id} AND admin_role_id IS NOT NULL RETURNING id`);
  if (done.length) await c.var.db.execute(sql`DELETE FROM admin_zones WHERE user_id = ${id}`);
  if (!done.length) throw new ApiError(404, "user_not_found");
  await audit(c, "admin.team_member_removed", "user", id, {});
  return c.json({ ok: true });
});

const roleSchema = z.object({
  name: z.string().trim().min(3).max(80),
  description: z.string().trim().max(200).nullish(),
  permissions: z.array(z.string().max(60)).min(1).max(60),
});

async function checkPermissions(db: AppEnv["Variables"]["db"], perms: string[]) {
  if (perms.some((p) => RESERVED.includes(p))) throw new ApiError(422, "permission_reserved");
  const rows = (await db.execute(sql`SELECT key FROM admin_permissions WHERE key = ANY(${`{${perms.join(",")}}`}::text[])`)) as unknown as { key: string }[];
  if (rows.length !== new Set(perms).size) throw new ApiError(422, "permission_invalid");
}

adminTeamRoutes.post("/team/roles", async (c) => {
  requirePermission(c, "admins.manage");
  const input = await parseBody(c, roleSchema);
  const db = c.var.db;
  await checkPermissions(db, input.permissions);
  const key = `custom_${crypto.randomUUID().slice(0, 8)}`;
  await db.transaction(async (tx) => {
    const [r] = (await tx.execute(sql`INSERT INTO admin_roles (key, name, description, custom) VALUES (${key}, ${input.name}, ${input.description ?? null}, true)
      RETURNING id`)) as unknown as { id: string }[];
    for (const p of new Set(input.permissions)) await tx.execute(sql`INSERT INTO admin_role_permissions (role_id, permission) VALUES (${r.id}, ${p})`);
  });
  await audit(c, "admin.role_created", "admin_role", key, { name: input.name, permissions: input.permissions });
  return c.json({ key }, 201);
});

adminTeamRoutes.put("/team/roles/:key", async (c) => {
  requirePermission(c, "admins.manage");
  const key = c.req.param("key");
  const input = await parseBody(c, roleSchema);
  const db = c.var.db;
  await checkPermissions(db, input.permissions);
  await db.transaction(async (tx) => {
    const [r] = (await tx.execute(sql`UPDATE admin_roles SET name = ${input.name}, description = ${input.description ?? null}
      WHERE key = ${key} AND custom RETURNING id`)) as unknown as { id: string }[];
    if (!r) throw new ApiError(404, "role_not_found");
    await tx.execute(sql`DELETE FROM admin_role_permissions WHERE role_id = ${r.id} AND permission <> ALL(${`{${input.permissions.join(",")}}`}::text[])`);
    for (const p of new Set(input.permissions)) await tx.execute(sql`INSERT INTO admin_role_permissions (role_id, permission) VALUES (${r.id}, ${p}) ON CONFLICT DO NOTHING`);
  });
  await audit(c, "admin.role_updated", "admin_role", key, { name: input.name, permissions: input.permissions });
  return c.json({ ok: true });
});

/** Only a role « sur mesure » that nobody holds any more. */
adminTeamRoutes.delete("/team/roles/:key", async (c) => {
  requirePermission(c, "admins.manage");
  const key = c.req.param("key");
  const db = c.var.db;
  const [r] = (await db.execute(sql`SELECT id, custom, (SELECT count(*) FROM users u WHERE u.admin_role_id = r.id)::int AS members
    FROM admin_roles r WHERE key = ${key}`)) as unknown as { id: string; custom: boolean; members: number }[];
  if (!r || !r.custom) throw new ApiError(404, "role_not_found");
  if (r.members > 0) throw new ApiError(409, "role_in_use");
  await db.execute(sql`DELETE FROM admin_roles WHERE id = ${r.id}`);
  await audit(c, "admin.role_deleted", "admin_role", key, {});
  return c.json({ ok: true });
});

