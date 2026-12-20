import { Hono } from "hono";
import { sql } from "drizzle-orm";
import { z } from "zod";
import type { AppEnv } from "../env";
import { ApiError, parseBody } from "../lib/http";
import { requirePermission } from "../lib/session";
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

adminTeamRoutes.get("/team", async (c) => {
  requirePermission(c, "admins.manage");
  const db = c.var.db;
  const [members, roles, permissions] = await Promise.all([
    db.execute(sql`SELECT u.id, u.member_id AS "memberId", trim(u.first_name || ' ' || u.last_name) AS name, u.email,
        ar.key AS role, ar.name AS "roleName", u.admin_country_code AS country, u.status,
        EXISTS (SELECT 1 FROM user_totp t WHERE t.user_id = u.id AND t.enabled_at IS NOT NULL) AS "twoFactor",
        (SELECT max(a.created_at) FROM audit_logs a WHERE a.actor_id = u.id) AS "lastActionAt"
      FROM users u JOIN admin_roles ar ON ar.id = u.admin_role_id
      ORDER BY ar.key = 'super_admin' DESC, u.first_name, u.last_name`),
    db.execute(sql`SELECT r.key, r.name, r.description, r.custom,
        coalesce((SELECT array_agg(p.permission ORDER BY p.permission) FROM admin_role_permissions p WHERE p.role_id = r.id), '{}') AS permissions,
        (SELECT count(*) FROM users u WHERE u.admin_role_id = r.id)::int AS members
      FROM admin_roles r ORDER BY r.key = 'super_admin' DESC, r.custom, r.name`),
    db.execute(sql`SELECT key, description FROM admin_permissions WHERE key <> ALL(${`{${RESERVED.join(",")}}`}::text[]) ORDER BY key`),
  ]);
  return c.json({ members, roles, permissions });
});

const memberSchema = z.string().trim().min(3).max(120);

adminTeamRoutes.post("/team", async (c) => {
  const actor = requirePermission(c, "admins.manage");
  const input = await parseBody(c, z.object({ member: memberSchema, role: z.string().max(40), country: z.string().length(2).toUpperCase().nullable().optional() }));
  const db = c.var.db;
  const m = input.member.toUpperCase();
  const [u] = (await db.execute(sql`SELECT id, status, first_name AS "firstName" FROM users
    WHERE member_id = ${m} OR upper(email) = ${m} OR phone = ${input.member} OR phone = ${"+" + input.member.replace(/^\+/, "")} LIMIT 1`)) as unknown as
    { id: string; status: string; firstName: string }[];
  if (!u) throw new ApiError(404, "user_not_found");
  if (u.id === actor.id) throw new ApiError(422, "cannot_change_own_role");
  if (u.status !== "active") throw new ApiError(422, "user_not_active");
  const [r] = (await db.execute(sql`SELECT id, name FROM admin_roles WHERE key = ${input.role}`)) as unknown as { id: string; name: string }[];
  if (!r) throw new ApiError(422, "role_invalid");
  if (input.country) {
    const [k] = await db.execute(sql`SELECT 1 FROM countries WHERE code = ${input.country}`);
    if (!k) throw new ApiError(422, "country_invalid");
  }
  await db.execute(sql`UPDATE users SET admin_role_id = ${r.id}, admin_country_code = ${input.country ?? null},
      activated_at = coalesce(activated_at, now()) WHERE id = ${u.id}`);
  await audit(c, "admin.team_member_set", "user", u.id, { role: input.role, country: input.country ?? null });
  await notify(db, u.id, "admin.role_given", { fr: `Rôle NOHIVO ADMIN : ${r.name}`, en: `NOHIVO ADMIN role: ${r.name}` },
    { fr: "Connectez-vous sur admin.nohivo.space et activez la double vérification.", en: "Sign in at admin.nohivo.space and turn on double verification." }, "/parametres#double-verification");
  return c.json({ ok: true, id: u.id });
});

adminTeamRoutes.delete("/team/:id", async (c) => {
  const actor = requirePermission(c, "admins.manage");
  const id = c.req.param("id");
  if (!z.string().uuid().safeParse(id).success) throw new ApiError(404, "user_not_found");
  if (id === actor.id) throw new ApiError(422, "cannot_change_own_role");
  const done = await c.var.db.execute(sql`UPDATE users SET admin_role_id = NULL, admin_country_code = NULL WHERE id = ${id} AND admin_role_id IS NOT NULL RETURNING id`);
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

