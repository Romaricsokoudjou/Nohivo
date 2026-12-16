import type { Context } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import { createMiddleware } from "hono/factory";
import { and, eq, gt, sql } from "drizzle-orm";
import type { AppEnv, SessionUser } from "../env";
import { schema } from "../db/client";
import { randomToken, sha256Hex } from "./crypto";
import { ApiError } from "./http";

export const SESSION_COOKIE = "nohivo_session";
const SESSION_DAYS = 30;

export async function createSession(c: Context<AppEnv>, userId: string): Promise<string> {
  const token = randomToken(32);
  const expiresAt = new Date(Date.now() + SESSION_DAYS * 86_400_000);
  await c.var.db.insert(schema.sessions).values({
    userId,
    tokenHash: await sha256Hex(token),
    userAgent: c.req.header("user-agent")?.slice(0, 400) ?? null,
    ip: c.req.header("cf-connecting-ip") ?? null,
    expiresAt,
  });
  setCookie(c, SESSION_COOKIE, token, {
    httpOnly: true,
    secure: c.env.APP_ENV === "production",
    sameSite: "Lax",
    path: "/",
    expires: expiresAt,
  });
  return token;
}

export async function destroySession(c: Context<AppEnv>) {
  if (c.var.sessionId) {
    await c.var.db.delete(schema.sessions).where(eq(schema.sessions.id, c.var.sessionId));
  }
  deleteCookie(c, SESSION_COOKIE, { path: "/" });
}

function readToken(c: Context<AppEnv>): string | null {
  const header = c.req.header("authorization");
  if (header?.startsWith("Bearer ")) return header.slice(7).trim() || null;
  return getCookie(c, SESSION_COOKIE) ?? null;
}

export async function loadUser(c: Context<AppEnv>, userId: string): Promise<SessionUser | null> {
  const rows = await c.var.db.execute<{
    id: string;
    email: string | null;
    phone: string | null;
    first_name: string;
    last_name: string;
    country_code: string;
    city_id: string | null;
    language: string;
    status: SessionUser["status"];
    member_id: string;
    activated_at: Date | null;
    partner_until: Date | null;
    partner_exempt: boolean;
    email_verified_at: Date | null;
    avatar_key: string | null;
    whatsapp: string | null;
    banner_key: string | null;
    blue_badge: boolean;
    roles: string[] | null;
    admin_role: string | null;
    permissions: string[] | null;
  }>(sql`
    SELECT u.id, u.email, u.phone, u.first_name, u.last_name, u.country_code, u.city_id, u.language,
           u.status, u.member_id, u.activated_at, u.partner_until, nohivo_partner_exempt(u.id) AS partner_exempt, u.email_verified_at, u.avatar_key, u.whatsapp,
           u.blue_badge_at IS NOT NULL AS blue_badge,
           (SELECT pp.banner_key FROM pro_profiles pp WHERE pp.user_id = u.id) AS banner_key,
           (SELECT array_agg(r.role::text) FROM user_roles r WHERE r.user_id = u.id) AS roles,
           ar.key AS admin_role,
           (SELECT array_agg(p.permission) FROM admin_role_permissions p WHERE p.role_id = u.admin_role_id) AS permissions
    FROM users u
    LEFT JOIN admin_roles ar ON ar.id = u.admin_role_id
    WHERE u.id = ${userId}
  `);
  const r = rows[0];
  if (!r) return null;
  return {
    id: r.id,
    email: r.email,
    phone: r.phone,
    firstName: r.first_name,
    lastName: r.last_name,
    countryCode: r.country_code,
    cityId: r.city_id,
    language: r.language,
    status: r.status,
    memberId: r.member_id,
    activatedAt: r.activated_at,
    partnerUntil: r.partner_until,
    partnerExempt: r.partner_exempt,
    emailVerifiedAt: r.email_verified_at,
    avatarKey: r.avatar_key,
    whatsapp: r.whatsapp,
    bannerKey: r.banner_key,
    blueBadge: r.blue_badge,
    roles: r.roles ?? [],
    adminRole: r.admin_role,
    permissions: r.permissions ?? [],
  };
}

/** Resolves the current user from the session cookie or Bearer token. */
export const sessionMiddleware = createMiddleware<AppEnv>(async (c, next) => {
  c.set("user", null);
  c.set("sessionId", null);
  const token = readToken(c);
  if (token) {
    const [session] = await c.var.db
      .select({ id: schema.sessions.id, userId: schema.sessions.userId })
      .from(schema.sessions)
      .where(and(eq(schema.sessions.tokenHash, await sha256Hex(token)), gt(schema.sessions.expiresAt, new Date())))
      .limit(1);
    if (session) {
      const user = await loadUser(c, session.userId);
      // An account whose e-mail address is not confirmed yet stays closed until the code is typed (administrators excepted).
      const unconfirmed = !!user?.email && !user.emailVerifiedAt && !user.adminRole;
      if (user && user.status === "active" && !unconfirmed) {
        c.set("user", user);
        c.set("sessionId", session.id);
      }
    }
  }
  await next();
});

export function requireUser(c: Context<AppEnv>): SessionUser {
  const user = c.var.user;
  if (!user) throw new ApiError(401, "unauthenticated");
  return user;
}

export function requirePermission(c: Context<AppEnv>, permission: string): SessionUser {
  const user = requireUser(c);
  if (!user.permissions.includes(permission)) throw new ApiError(403, "forbidden");
  return user;
}
