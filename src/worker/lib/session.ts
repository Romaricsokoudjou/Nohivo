import type { Context } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import { createMiddleware } from "hono/factory";
import { and, eq, gt, sql, type SQL } from "drizzle-orm";
import type { AppEnv, SessionUser } from "../env";
import { schema } from "../db/client";
import { randomToken, sha256Hex } from "./crypto";
import { ApiError } from "./http";
import { notify } from "./notify";
import { adminSessionHours, securityEvent } from "./security";

export const SESSION_COOKIE = "nohivo_session";
const SESSION_DAYS = 30;

export type SignInVia = "password" | "code" | "passkey" | "reset";

/**
 * Opens a session. With double verification switched on, a sign-in by password or e-mail code opens a session "waiting
 * for the second factor": it opens nothing until the authentication-app code is typed (POST /auth/2fa/verify).
 * A passkey (fingerprint or face on the phone) already proves two things and counts as verified.
 * Every sign-in is written in the security journal; a device never seen before for an administrator, or an account with
 * double verification, is told to its owner.
 */
export async function createSession(
  c: Context<AppEnv>,
  userId: string,
  via: SignInVia = "password",
): Promise<{ token: string; mfaPending: boolean; mfaVerifiedAt: Date | null }> {
  const token = randomToken(32);
  const expiresAt = new Date(Date.now() + SESSION_DAYS * 86_400_000);
  const [info] = (await c.var.db.execute(sql`
    SELECT EXISTS (SELECT 1 FROM user_totp t WHERE t.user_id = u.id AND t.enabled_at IS NOT NULL) AS "twoFactor",
           u.admin_role_id IS NOT NULL AS admin
    FROM users u WHERE u.id = ${userId}`)) as unknown as { twoFactor: boolean; admin: boolean }[];
  const twoFactor = !!info?.twoFactor;
  const mfaPending = twoFactor && via !== "passkey";
  const mfaVerifiedAt = twoFactor && via === "passkey" ? new Date() : null;
  const userAgent = c.req.header("user-agent")?.slice(0, 400) ?? null;
  await c.var.db.insert(schema.sessions).values({
    userId,
    tokenHash: await sha256Hex(token),
    userAgent,
    ip: c.req.header("cf-connecting-ip") ?? null,
    expiresAt,
    mfaPending,
    mfaVerifiedAt,
  });
  setCookie(c, SESSION_COOKIE, token, {
    httpOnly: true,
    secure: c.env.APP_ENV === "production",
    sameSite: "Lax",
    path: "/",
    expires: expiresAt,
  });
  try {
    const device = await sha256Hex(`device:${userAgent ?? ""}`);
    const [seen] = (await c.var.db.execute(sql`SELECT EXISTS (SELECT 1 FROM security_events
      WHERE user_id = ${userId} AND kind = 'login' AND details->>'device' = ${device}) AS seen`)) as unknown as { seen: boolean }[];
    await securityEvent(c, "login", userId, { via, device, pending: mfaPending });
    if (!seen?.seen && (info?.admin || twoFactor)) {
      const [first] = (await c.var.db.execute(sql`SELECT count(*)::int AS n FROM security_events WHERE user_id = ${userId} AND kind = 'login'`)) as unknown as { n: number }[];
      // The very first sign-in recorded is not a "new" device.
      if ((first?.n ?? 0) > 1) {
        await securityEvent(c, "new_device", userId, { admin: info?.admin, device });
        await notify(
          c.var.db,
          userId,
          "security.new_device",
          { fr: "Connexion depuis un nouvel appareil", en: "Sign-in from a new device" },
          {
            fr: `Votre compte NOHIVO vient d'être ouvert sur un appareil inconnu (${describeDevice(userAgent)}). Si ce n'est pas vous, changez votre mot de passe tout de suite.`,
            en: `Your NOHIVO account was just opened on an unknown device (${describeDevice(userAgent)}). If it was not you, change your password now.`,
          },
          "/parametres#double-verification",
        );
      }
    }
  } catch (err) {
    console.error("sign-in journal", (err as Error).message);
  }
  return { token, mfaPending, mfaVerifiedAt };
}

/** "Android, Chrome" or "iPhone, Safari": what the owner of the account recognises. */
export function describeDevice(ua: string | null): string {
  if (!ua) return "?";
  const os = /iPhone|iPad/.test(ua) ? "iPhone" : /Android/.test(ua) ? "Android" : /Windows/.test(ua) ? "Windows" : /Mac OS/.test(ua) ? "Mac" : /Linux/.test(ua) ? "Linux" : "?";
  const app = /Nohivo\w*App/.test(ua) ? "app NOHIVO" : /Edg\//.test(ua) ? "Edge" : /Chrome\//.test(ua) ? "Chrome" : /Firefox\//.test(ua) ? "Firefox" : /Safari\//.test(ua) ? "Safari" : "navigateur";
  return `${os}, ${app}`;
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
    merit_crown: boolean;
    roles: string[] | null;
    admin_role: string | null;
    admin_country: string | null;
    admin_zones: { country: string; city: string | null }[] | null;
    permissions: string[] | null;
    courier: boolean;
    two_factor: boolean;
  }>(sql`
    SELECT u.id, u.email, u.phone, u.first_name, u.last_name, u.country_code, u.city_id, u.language,
           u.status, u.member_id, u.activated_at, u.partner_until, nohivo_partner_exempt(u.id) AS partner_exempt, u.email_verified_at, u.avatar_key, u.whatsapp,
           u.blue_badge_at IS NOT NULL AS blue_badge, u.merit_crown_at IS NOT NULL AS merit_crown,
           (SELECT pp.banner_key FROM pro_profiles pp WHERE pp.user_id = u.id) AS banner_key,
           (SELECT array_agg(r.role::text) FROM user_roles r WHERE r.user_id = u.id) AS roles,
           ar.key AS admin_role, CASE WHEN ar.key IS NULL THEN NULL ELSE u.admin_country_code END AS admin_country,
           CASE WHEN ar.key IS NULL THEN NULL ELSE (SELECT json_agg(json_build_object('country', z.country_code, 'city', z.city_id) ORDER BY z.created_at)
             FROM admin_zones z WHERE z.user_id = u.id) END AS admin_zones,
           CASE WHEN ar.key = 'delegate_admin'
             THEN (SELECT array_agg(ap.key) FROM admin_permissions ap WHERE ap.key NOT IN ('admins.manage', 'security.manage'))
             ELSE (SELECT array_agg(p.permission) FROM admin_role_permissions p WHERE p.role_id = u.admin_role_id) END AS permissions,
           EXISTS (SELECT 1 FROM couriers co WHERE co.user_id = u.id AND co.verification_status = 'approved') AS courier,
           EXISTS (SELECT 1 FROM user_totp t WHERE t.user_id = u.id AND t.enabled_at IS NOT NULL) AS two_factor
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
    meritCrown: r.merit_crown,
    roles: r.roles ?? [],
    adminRole: r.admin_role,
    adminCountry: r.admin_country,
    adminZones: r.admin_zones ?? (r.admin_country ? [{ country: r.admin_country, city: null }] : []),
    permissions: r.permissions ?? [],
    courier: r.courier,
    security: { twoFactor: r.two_factor, admin: r.admin_role ? "ok" : null },
  };
}

/**
 * Administrators: double verification is compulsory, and confirmed again after a few hours of work (12 by default).
 * Until then the account keeps no permission at all, whatever its role.
 */
async function applyAdminCheck(c: Context<AppEnv>, user: SessionUser, mfaVerifiedAt: Date | null) {
  if (!user.adminRole) return;
  const hours = await adminSessionHours(c.var.db);
  const fresh = !!mfaVerifiedAt && Date.now() - mfaVerifiedAt.getTime() < hours * 3_600_000;
  const state = !user.security.twoFactor ? "setup" : fresh ? "ok" : "verify";
  user.security = { ...user.security, admin: state };
  if (state !== "ok") user.permissions = [];
}

/**
 * Answer of every sign-in: the account as the new session sees it, or "mfa_required" (401) when the
 * authentication-app code must be typed first. The session cookie is set in both cases.
 */
export async function signInResponse(c: Context<AppEnv>, userId: string, via: SignInVia, extra?: Record<string, unknown>) {
  const { mfaPending, mfaVerifiedAt } = await createSession(c, userId, via);
  if (mfaPending) return c.json({ error: "mfa_required" }, 401);
  const user = await loadUser(c, userId);
  if (user) await applyAdminCheck(c, user, mfaVerifiedAt);
  return c.json({ user, ...extra });
}

/** Resolves the current user from the session cookie or Bearer token. */
export const sessionMiddleware = createMiddleware<AppEnv>(async (c, next) => {
  c.set("user", null);
  c.set("sessionId", null);
  c.set("mfaPendingUserId", null);
  const token = readToken(c);
  if (token) {
    const [session] = await c.var.db
      .select({ id: schema.sessions.id, userId: schema.sessions.userId, mfaPending: schema.sessions.mfaPending, mfaVerifiedAt: schema.sessions.mfaVerifiedAt })
      .from(schema.sessions)
      .where(and(eq(schema.sessions.tokenHash, await sha256Hex(token)), gt(schema.sessions.expiresAt, new Date())))
      .limit(1);
    if (session?.mfaPending) {
      // Password typed, authentication-app code not yet: nothing opens but the code check.
      c.set("mfaPendingUserId", session.userId);
      c.set("sessionId", session.id);
    } else if (session) {
      const user = await loadUser(c, session.userId);
      // An account whose e-mail address is not confirmed yet stays closed until the code is typed (administrators excepted).
      const unconfirmed = !!user?.email && !user.emailVerifiedAt && !user.adminRole;
      if (user && user.status === "active" && !unconfirmed) {
        await applyAdminCheck(c, user, session.mfaVerifiedAt);
        c.set("user", user);
        c.set("sessionId", session.id);
      }
    }
  }
  await next();
});

export function requireUser(c: Context<AppEnv>): SessionUser {
  const user = c.var.user;
  if (!user && c.var.mfaPendingUserId) throw new ApiError(401, "mfa_required");
  if (!user) throw new ApiError(401, "unauthenticated");
  return user;
}

/** One of the permissions is enough (ADMIN, 2026-12-20: narrower roles such as « Caisse » sit beside the wider ones). */
export function requirePermission(c: Context<AppEnv>, ...permissions: [string, ...string[]]): SessionUser {
  const user = requireUser(c);
  if (!permissions.some((p) => user.permissions.includes(p))) throw new ApiError(403, "forbidden");
  return user;
}

/** Zones an administrator works for: countries and cities; empty = every country (the super administrator, most roles). */
export const adminZones = (c: Context<AppEnv>) => c.var.user?.adminZones ?? [];

/** The super administrator: « Le super administrateur détient la gestion totale » (Romaric, 2026-12-22). */
export const isSuperAdmin = (c: Context<AppEnv>) => c.var.user?.adminRole === "super_admin" && (c.var.user?.permissions.length ?? 0) > 0;

/** Only the super administrator: the company account, the salaries, validating money that leaves NOHIVO. */
export function requireSuperAdmin(c: Context<AppEnv>): SessionUser {
  const user = requireUser(c);
  if (!isSuperAdmin(c)) throw new ApiError(403, "super_admin_only");
  return user;
}

/**
 * SQL condition: the row (its country, and its city when known) is inside the administrator's zones. A whole country covers
 * every city of it; a city zone covers that city only, so a row with no city is outside it.
 */
export function inAdminZone(c: Context<AppEnv>, country: SQL, city?: SQL): SQL {
  const zones = adminZones(c);
  if (!zones.length) return sql`true`;
  const parts = zones.map((z) => (z.city ? (city ? sql`(${country} = ${z.country} AND ${city} = ${z.city}::uuid)` : sql`false`) : sql`${country} = ${z.country}`));
  return sql`(${sql.join(parts, sql` OR `)})`;
}

/** Countries the administrator may change as a whole (country-wide settings); null = every country. */
export function adminWholeCountries(c: Context<AppEnv>): string[] | null {
  const zones = adminZones(c);
  return zones.length ? zones.filter((z) => !z.city).map((z) => z.country) : null;
}

/** Countries where the administrator has at least one zone; null = every country. */
export function adminZoneCountries(c: Context<AppEnv>): string[] | null {
  const zones = adminZones(c);
  return zones.length ? [...new Set(zones.map((z) => z.country))] : null;
}

/** An administrator of some zones acts only on accounts living there. `whose` is SQL returning the account's user id. */
export async function assertAdminZone(c: Context<AppEnv>, whose: SQL) {
  if (!adminZones(c).length) return;
  const [u] = (await c.var.db.execute(sql`SELECT ${inAdminZone(c, sql`u.country_code`, sql`u.city_id`)} AS ok FROM users u WHERE u.id = (${whose})`)) as unknown as { ok: boolean }[];
  if (u && !u.ok) throw new ApiError(403, "admin_other_country");
}
/** Former name, kept for the routes written before the zones. */
export const assertAdminCountry = assertAdminZone;
