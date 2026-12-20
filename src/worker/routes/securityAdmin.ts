import { Hono } from "hono";
import { sql } from "drizzle-orm";
import { z } from "zod";
import type { AppEnv } from "../env";
import { ApiError, parseBody, parseQuery } from "../lib/http";
import { describeDevice, requirePermission } from "../lib/session";
import { audit } from "../lib/audit";
import { setSetting } from "../lib/money";
import { notify } from "../lib/notify";
import {
  DEFAULT_LIMITS,
  adminSessionHours,
  forgetSecurityCaches,
  rateGuard,
  rateGuardShards,
  rateLimits,
  securityEvent,
  type RateLimits,
} from "../lib/security";

/** ADMIN › Sécurité et performances: traffic, refused requests, failed sign-ins, blocks, sessions and limits. */
export const securityAdminRoutes = new Hono<AppEnv>();

type ShardStats = {
  minutes: { start: number; total: number; rejected: number; errors: number; gps: number; byTier: Record<string, number> }[];
  active: number;
  drivers: number;
  gpsSenders: number;
  top: [string, number][];
  blocks: { principal: string; until: number }[];
};

async function allShardStats(env: AppEnv["Bindings"]): Promise<ShardStats[]> {
  const shards = rateGuardShards(env);
  const results = await Promise.allSettled(shards.map((s) => s.stats() as unknown as Promise<ShardStats>));
  return results.filter((r): r is PromiseFulfilledResult<ShardStats> => r.status === "fulfilled").map((r) => r.value);
}

/** "user:…" principals shown with the member number and name, "ip:…" as they are. */
async function describePrincipals(db: AppEnv["Variables"]["db"], principals: string[]) {
  const ids = principals.filter((p) => p.startsWith("user:")).map((p) => p.slice(5));
  const names = new Map<string, string>();
  if (ids.length) {
    const rows = (await db.execute(sql`SELECT id, member_id || ' · ' || first_name || ' ' || last_name AS label FROM users
      WHERE id IN (${sql.join(ids.map((i) => sql`${i}::uuid`), sql`, `)})`)) as unknown as { id: string; label: string }[];
    for (const r of rows) names.set(r.id, r.label);
  }
  return (p: string) => (p.startsWith("user:") ? names.get(p.slice(5)) ?? p : p.replace(/^ip:/, "IP "));
}

securityAdminRoutes.get("/overview", async (c) => {
  requirePermission(c, "security.read");
  const db = c.var.db;
  const shards = await allShardStats(c.env);
  const now = Date.now();
  const thisMinute = now - (now % 60_000);

  // Last hour, minute by minute, all shards added up.
  const series = new Map<number, { total: number; rejected: number; errors: number; gps: number }>();
  for (const s of shards) {
    for (const m of s.minutes) {
      const e = series.get(m.start) ?? { total: 0, rejected: 0, errors: 0, gps: 0 };
      e.total += m.total;
      e.rejected += m.rejected;
      e.errors += m.errors;
      e.gps += m.gps;
      series.set(m.start, e);
    }
  }
  const minutes = [...series.entries()].sort((a, b) => a[0] - b[0]).map(([start, v]) => ({ start, ...v }));
  const current = series.get(thisMinute) ?? { total: 0, rejected: 0, errors: 0, gps: 0 };
  const previous = series.get(thisMinute - 60_000) ?? null;
  const elapsed = Math.max(1, (now - thisMinute) / 1000);

  const top = shards.flatMap((s) => s.top).sort((a, b) => b[1] - a[1]).slice(0, 10);
  const autoBlocks = shards.flatMap((s) => s.blocks);
  const label = await describePrincipals(db, [...top.map((t) => t[0]), ...autoBlocks.map((b) => b.principal)]);

  const [counts] = (await db.execute(sql`SELECT
      count(*) FILTER (WHERE kind = 'login_failed')::int AS "loginFailed",
      count(*) FILTER (WHERE kind = 'login_locked')::int AS "loginLocked",
      count(*) FILTER (WHERE kind = 'rate_limited')::int AS "rateLimited",
      count(*) FILTER (WHERE kind = 'auto_block')::int AS "autoBlocks",
      count(*) FILTER (WHERE kind = 'mfa_failed')::int AS "mfaFailed",
      count(*) FILTER (WHERE kind = 'new_device')::int AS "newDevices",
      count(*) FILTER (WHERE kind = 'turnstile_failed')::int AS "turnstileFailed"
    FROM security_events WHERE created_at > now() - interval '24 hours'`)) as unknown as Record<string, number>[];

  const suspiciousIps = (await db.execute(sql`SELECT ip, count(*)::int AS n, max(created_at) AS "lastAt"
    FROM security_events WHERE created_at > now() - interval '24 hours' AND ip IS NOT NULL
      AND kind IN ('login_failed', 'rate_limited', 'auto_block', 'mfa_failed', 'turnstile_failed', 'login_locked')
    GROUP BY ip ORDER BY n DESC LIMIT 10`)) as unknown as { ip: string; n: number; lastAt: string }[];

  const adminsWithout2fa = (await db.execute(sql`SELECT u.id, u.member_id AS "memberId", u.first_name || ' ' || u.last_name AS name, ar.key AS role
    FROM users u JOIN admin_roles ar ON ar.id = u.admin_role_id
    WHERE NOT EXISTS (SELECT 1 FROM user_totp t WHERE t.user_id = u.id AND t.enabled_at IS NOT NULL)
    ORDER BY u.member_id`)) as unknown as { id: string; memberId: string; name: string; role: string }[];

  const manualBlocks = (await db.execute(sql`SELECT b.id, b.subject, b.reason, b.until, b.created_at AS "createdAt", u.member_id AS "byMemberId"
    FROM security_blocks b LEFT JOIN users u ON u.id = b.created_by
    WHERE b.lifted_at IS NULL AND b.until > now() ORDER BY b.created_at DESC`)) as unknown as {
    id: string;
    subject: string;
    reason: string;
    until: string;
    createdAt: string;
    byMemberId: string | null;
  }[];
  const manualLabel = await describePrincipals(db, manualBlocks.map((b) => b.subject));

  // Database: time of a trivial query and open connections.
  const t0 = Date.now();
  const [pg] = (await db.execute(sql`SELECT count(*)::int AS connections FROM pg_stat_activity WHERE datname = current_database()`)) as unknown as { connections: number }[];
  const dbMs = Date.now() - t0;

  return c.json({
    counting: shards.length > 0,
    shardsAnswered: shards.length,
    now: {
      perMinute: previous?.total ?? current.total,
      perSecond: Math.round((current.total / elapsed) * 10) / 10,
      activeAccounts: shards.reduce((s, x) => s + x.active, 0),
      activeDrivers: shards.reduce((s, x) => s + x.drivers, 0),
      gpsSenders: shards.reduce((s, x) => s + x.gpsSenders, 0),
    },
    minutes,
    top: top.map(([p, n]) => ({ principal: p, label: label(p), requests: n })),
    blocks: [
      ...autoBlocks.map((b) => ({ kind: "auto" as const, subject: b.principal, label: label(b.principal), until: new Date(b.until).toISOString(), reason: "Limite dépassée 3 fois en 10 minutes" })),
      ...manualBlocks.map((b) => ({ kind: "manual" as const, subject: b.subject, label: manualLabel(b.subject), until: b.until, reason: b.reason, by: b.byMemberId })),
    ],
    last24h: counts ?? {},
    suspiciousIps,
    adminsWithout2fa,
    database: { queryMs: dbMs, connections: pg?.connections ?? null },
  });
});

const eventsQuery = z.object({
  kind: z.string().max(40).optional(),
  page: z.coerce.number().int().min(1).max(500).default(1),
});

securityAdminRoutes.get("/events", async (c) => {
  requirePermission(c, "security.read");
  const q = parseQuery(c, eventsQuery);
  const rows = (await c.var.db.execute(sql`SELECT e.id, e.kind, e.ip, e.user_agent AS "userAgent", e.details, e.created_at AS "createdAt",
      u.member_id AS "memberId", u.first_name || ' ' || u.last_name AS name
    FROM security_events e LEFT JOIN users u ON u.id = e.user_id
    WHERE ${q.kind ? sql`e.kind = ${q.kind}` : sql`TRUE`}
    ORDER BY e.created_at DESC LIMIT 50 OFFSET ${(q.page - 1) * 50}`)) as unknown as Record<string, unknown>[];
  return c.json({
    events: rows.map((r) => ({ ...r, device: describeDevice((r.userAgent as string | null) ?? null) })),
  });
});

securityAdminRoutes.get("/limits", async (c) => {
  requirePermission(c, "security.read");
  return c.json({ limits: await rateLimits(c.var.db), defaults: DEFAULT_LIMITS, adminSessionHours: await adminSessionHours(c.var.db) });
});

const limit = z.coerce.number().int().min(1).max(10_000);
const limitsSchema = z.object({
  limits: z.object({
    user: limit,
    driver: limit,
    admin: limit,
    anonymous: limit,
    search: limit,
    login: z.coerce.number().int().min(3).max(100),
    otp: z.coerce.number().int().min(1).max(100),
    payment: limit,
    gps: z.coerce.number().int().min(12).max(600),
  }),
  adminSessionHours: z.coerce.number().int().min(1).max(72),
});

securityAdminRoutes.put("/limits", async (c) => {
  const admin = requirePermission(c, "security.manage");
  const input = await parseBody(c, limitsSchema);
  const before = await rateLimits(c.var.db);
  await setSetting(c.var.db, "security_rate_limits", input.limits satisfies RateLimits, admin.id);
  await setSetting(c.var.db, "admin_session_hours", input.adminSessionHours, admin.id);
  forgetSecurityCaches();
  await securityEvent(c, "limits_changed", admin.id, { before, after: input.limits, adminSessionHours: input.adminSessionHours });
  await audit(c, "security.limits_changed", "setting", "security_rate_limits", { before, after: input.limits, adminSessionHours: input.adminSessionHours });
  return c.json({ ok: true });
});

/** "AD00001", "UL00012" (account) or an IP address, turned into the principal the counters use. */
async function principalOf(db: AppEnv["Variables"]["db"], subject: string): Promise<string> {
  const s = subject.trim();
  if (/^(user|ip):/.test(s)) return s;
  if (/^[A-Z]{2}\d[0-9A-Z]{4,11}$/i.test(s)) {
    const [u] = (await db.execute(sql`SELECT id FROM users WHERE member_id = ${s.toUpperCase()}`)) as unknown as { id: string }[];
    if (!u) throw new ApiError(404, "user_not_found");
    return `user:${u.id}`;
  }
  if (/^[0-9a-f.:]{3,45}$/i.test(s)) return `ip:${s.toLowerCase()}`;
  throw new ApiError(422, "block_subject_invalid");
}

const blockSchema = z.object({
  subject: z.string().trim().min(3).max(60),
  minutes: z.coerce.number().int().min(5).max(60 * 24 * 30),
  reason: z.string().trim().min(3).max(200),
});

securityAdminRoutes.post("/blocks", async (c) => {
  const admin = requirePermission(c, "security.manage");
  const input = await parseBody(c, blockSchema);
  const subject = await principalOf(c.var.db, input.subject);
  if (subject === `user:${admin.id}`) throw new ApiError(422, "cannot_block_self");
  if (subject === `ip:${c.req.header("cf-connecting-ip") ?? ""}`) throw new ApiError(422, "cannot_block_self");
  const until = new Date(Date.now() + input.minutes * 60_000);
  await c.var.db.execute(sql`INSERT INTO security_blocks (subject, reason, until, created_by) VALUES (${subject}, ${input.reason}, ${until.toISOString()}, ${admin.id})`);
  // A blocked account is also signed out everywhere.
  if (subject.startsWith("user:")) await c.var.db.execute(sql`DELETE FROM sessions WHERE user_id = ${subject.slice(5)}::uuid`);
  forgetSecurityCaches();
  await securityEvent(c, "manual_block", subject.startsWith("user:") ? subject.slice(5) : null, { subject, minutes: input.minutes, reason: input.reason, by: admin.memberId });
  await audit(c, "security.block", "security_block", subject, { minutes: input.minutes, reason: input.reason });
  return c.json({ ok: true });
});

securityAdminRoutes.post("/blocks/lift", async (c) => {
  const admin = requirePermission(c, "security.manage");
  const { subject } = await parseBody(c, z.object({ subject: z.string().trim().min(3).max(60) }));
  const principal = await principalOf(c.var.db, subject);
  await c.var.db.execute(sql`UPDATE security_blocks SET lifted_at = now(), lifted_by = ${admin.id} WHERE subject = ${principal} AND lifted_at IS NULL`);
  await rateGuard(c.env, principal)?.unblock(principal).catch(() => undefined);
  forgetSecurityCaches();
  await securityEvent(c, "unblock", principal.startsWith("user:") ? principal.slice(5) : null, { subject: principal, by: admin.memberId });
  await audit(c, "security.unblock", "security_block", principal);
  return c.json({ ok: true });
});

/** Open sessions of administrators (and of one account, with ?memberId=). */
securityAdminRoutes.get("/sessions", async (c) => {
  requirePermission(c, "security.read");
  const memberId = c.req.query("memberId")?.trim().toUpperCase();
  const rows = (await c.var.db.execute(sql`SELECT s.id, s.user_agent AS "userAgent", s.ip, s.created_at AS "createdAt", s.expires_at AS "expiresAt",
      s.mfa_pending AS "mfaPending", s.mfa_verified_at AS "mfaVerifiedAt",
      u.member_id AS "memberId", u.first_name || ' ' || u.last_name AS name, ar.key AS role
    FROM sessions s JOIN users u ON u.id = s.user_id LEFT JOIN admin_roles ar ON ar.id = u.admin_role_id
    WHERE s.expires_at > now() AND ${memberId ? sql`u.member_id = ${memberId}` : sql`u.admin_role_id IS NOT NULL`}
    ORDER BY s.created_at DESC LIMIT 100`)) as unknown as Record<string, unknown>[];
  return c.json({
    sessions: rows.map((r) => ({ ...r, device: describeDevice((r.userAgent as string | null) ?? null), current: r.id === c.var.sessionId })),
  });
});

securityAdminRoutes.delete("/sessions/:id", async (c) => {
  const admin = requirePermission(c, "security.manage");
  const id = c.req.param("id");
  if (!/^[0-9a-f-]{36}$/i.test(id)) throw new ApiError(404, "not_found");
  if (id === c.var.sessionId) throw new ApiError(422, "cannot_close_own_session");
  const [row] = (await c.var.db.execute(sql`DELETE FROM sessions WHERE id = ${id}::uuid RETURNING user_id AS "userId"`)) as unknown as { userId: string }[];
  if (!row) throw new ApiError(404, "not_found");
  await securityEvent(c, "session_revoked", row.userId, { by: admin.memberId });
  await audit(c, "security.session_revoked", "session", id, { userId: row.userId });
  return c.json({ ok: true });
});

/** An administrator who lost the phone and the recovery codes: another administrator removes the link, the next sign-in asks for a new one. */
securityAdminRoutes.post("/users/:memberId/reset-2fa", async (c) => {
  const admin = requirePermission(c, "security.manage");
  const memberId = c.req.param("memberId").toUpperCase();
  const [u] = (await c.var.db.execute(sql`SELECT id FROM users WHERE member_id = ${memberId}`)) as unknown as { id: string }[];
  if (!u) throw new ApiError(404, "user_not_found");
  if (u.id === admin.id) throw new ApiError(422, "cannot_reset_own_two_factor");
  await c.var.db.execute(sql`DELETE FROM user_recovery_codes WHERE user_id = ${u.id}`);
  await c.var.db.execute(sql`DELETE FROM user_totp WHERE user_id = ${u.id}`);
  await c.var.db.execute(sql`DELETE FROM sessions WHERE user_id = ${u.id}`);
  await securityEvent(c, "mfa_reset_by_admin", u.id, { by: admin.memberId });
  await audit(c, "security.two_factor_reset", "user", u.id);
  await notify(
    c.var.db,
    u.id,
    "security.two_factor_reset",
    { fr: "Double vérification réinitialisée", en: "Double verification reset" },
    {
      fr: "Un administrateur a retiré l'application d'authentification de votre compte. À la prochaine connexion, vous en lierez une nouvelle.",
      en: "An administrator removed the authentication app from your account. At your next sign-in you will link a new one.",
    },
    "/parametres#double-verification",
  );
  return c.json({ ok: true });
});
