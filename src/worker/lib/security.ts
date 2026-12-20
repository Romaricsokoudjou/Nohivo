import type { Context } from "hono";
import { createMiddleware } from "hono/factory";
import { sql } from "drizzle-orm";
import type { AppEnv, Env } from "../env";
import type { Database } from "../db/client";
import { getSetting } from "./money";
import { sha256Hex, timingSafeEqual } from "./crypto";
import { ApiError } from "./http";

/* ------------------------------------------------------------------ */
/* Double verification: codes of an authentication app (TOTP, RFC 6238) */
/* ------------------------------------------------------------------ */

const B32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

export function base32Encode(bytes: Uint8Array): string {
  let bits = 0;
  let value = 0;
  let out = "";
  for (const b of bytes) {
    value = (value << 8) | b;
    bits += 8;
    while (bits >= 5) {
      out += B32[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += B32[(value << (5 - bits)) & 31];
  return out;
}

export function base32Decode(text: string): Uint8Array {
  const clean = text.toUpperCase().replace(/[^A-Z2-7]/g, "");
  let bits = 0;
  let value = 0;
  const out: number[] = [];
  for (const ch of clean) {
    value = (value << 5) | B32.indexOf(ch);
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return new Uint8Array(out);
}

/** A new secret for Google Authenticator, Microsoft Authenticator or any TOTP app: 160 random bits. */
export function newTotpSecret(): string {
  return base32Encode(crypto.getRandomValues(new Uint8Array(20)));
}

/** otpauth:// address read by the authentication apps (QR code, or a tap on the phone that has the app). */
export function totpUri(secret: string, account: string): string {
  const label = encodeURIComponent(`NOHIVO:${account}`);
  return `otpauth://totp/${label}?secret=${secret}&issuer=NOHIVO&algorithm=SHA1&digits=6&period=30`;
}

const STEP_SECONDS = 30;

export async function totpCode(secret: string, step: number): Promise<string> {
  const key = await crypto.subtle.importKey("raw", base32Decode(secret), { name: "HMAC", hash: "SHA-1" }, false, ["sign"]);
  const counter = new Uint8Array(8);
  let n = step;
  for (let i = 7; i >= 0; i--) {
    counter[i] = n & 0xff;
    n = Math.floor(n / 256);
  }
  const mac = new Uint8Array(await crypto.subtle.sign("HMAC", key, counter));
  const offset = mac[mac.length - 1] & 0x0f;
  const bin = ((mac[offset] & 0x7f) << 24) | (mac[offset + 1] << 16) | (mac[offset + 2] << 8) | mac[offset + 3];
  return String(bin % 1_000_000).padStart(6, "0");
}

/**
 * Checks a 6-digit code against the current 30-second step and the one before and after (phone clocks drift).
 * A step already used is refused, so a code seen over someone's shoulder cannot be typed a second time.
 * Returns the step that matched, or null.
 */
export async function verifyTotp(secret: string, code: string, lastStep: number, now = Date.now()): Promise<number | null> {
  const digits = code.replace(/\s+/g, "");
  if (!/^\d{6}$/.test(digits)) return null;
  const current = Math.floor(now / 1000 / STEP_SECONDS);
  const enc = new TextEncoder();
  for (const step of [current - 1, current, current + 1]) {
    if (step <= lastStep) continue;
    if (timingSafeEqual(enc.encode(await totpCode(secret, step)), enc.encode(digits))) return step;
  }
  return null;
}

/* Recovery codes: ten single-use codes, kept only as SHA-256 hashes. */

const RECOVERY_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

export function newRecoveryCodes(count = 10): string[] {
  const codes: string[] = [];
  for (let i = 0; i < count; i++) {
    const bytes = crypto.getRandomValues(new Uint8Array(8));
    const raw = Array.from(bytes, (b) => RECOVERY_ALPHABET[b % RECOVERY_ALPHABET.length]).join("");
    codes.push(`${raw.slice(0, 4)}-${raw.slice(4)}`);
  }
  return codes;
}

export function normalizeRecoveryCode(code: string): string {
  return code.toUpperCase().replace(/[^A-Z0-9]/g, "");
}

export async function hashRecoveryCode(code: string): Promise<string> {
  return sha256Hex(`nohivo-recovery:${normalizeRecoveryCode(code)}`);
}

/* ------------------------------------------------------------------ */
/* Security journal                                                   */
/* ------------------------------------------------------------------ */

export type SecurityEventKind =
  | "login"
  | "login_failed"
  | "login_locked"
  | "new_device"
  | "mfa_enabled"
  | "mfa_disabled"
  | "mfa_failed"
  | "mfa_ok"
  | "recovery_used"
  | "recovery_regenerated"
  | "mfa_reset_by_admin"
  | "rate_limited"
  | "auto_block"
  | "manual_block"
  | "unblock"
  | "turnstile_failed"
  | "session_revoked"
  | "limits_changed"
  | "admin_denied";

export function clientIp(c: Context<AppEnv>): string {
  return c.req.header("cf-connecting-ip") ?? "0.0.0.0";
}

export async function logSecurityEvent(
  db: Database,
  e: { kind: SecurityEventKind; userId?: string | null; ip?: string | null; userAgent?: string | null; details?: Record<string, unknown> },
) {
  await db.execute(sql`INSERT INTO security_events (kind, user_id, ip, user_agent, details)
    VALUES (${e.kind}, ${e.userId ?? null}, ${e.ip ?? null}, ${e.userAgent?.slice(0, 400) ?? null}, ${e.details ? JSON.stringify(e.details) : null}::jsonb)`);
}

/** Same as logSecurityEvent, with the IP and device of the request. Never fails the request. */
export async function securityEvent(c: Context<AppEnv>, kind: SecurityEventKind, userId: string | null, details?: Record<string, unknown>) {
  try {
    await logSecurityEvent(c.var.db, { kind, userId, ip: clientIp(c), userAgent: c.req.header("user-agent") ?? null, details });
  } catch (err) {
    console.error("security event not saved", kind, (err as Error).message);
  }
}

/** co***@gmail.com or +2376****12: enough to recognise an account in the journal without writing it out. */
export function maskIdentifier(identifier: string): string {
  const v = identifier.trim();
  if (v.includes("@")) {
    const [name, domain] = v.split("@");
    return `${name.slice(0, 2)}***@${domain}`;
  }
  return v.length > 6 ? `${v.slice(0, 5)}****${v.slice(-2)}` : "****";
}

export async function identifierHash(identifier: string): Promise<string> {
  return sha256Hex(`nohivo-login:${identifier.trim().toLowerCase().replace(/\s+/g, "")}`);
}

/* ------------------------------------------------------------------ */
/* Settings kept a minute in each Worker instance                     */
/* ------------------------------------------------------------------ */

export type RateLimits = {
  user: number;
  driver: number;
  admin: number;
  anonymous: number;
  search: number;
  login: number;
  otp: number;
  payment: number;
  gps: number;
};

export const DEFAULT_LIMITS: RateLimits = { user: 60, driver: 120, admin: 120, anonymous: 300, search: 30, login: 5, otp: 5, payment: 10, gps: 30 };

type Cached<T> = { at: number; value: T };
let limitsCache: Cached<RateLimits> | null = null;
let hoursCache: Cached<number> | null = null;
let blocksCache: Cached<Map<string, number>> | null = null;
const CACHE_MS = 60_000;

export async function rateLimits(db: Database): Promise<RateLimits> {
  if (limitsCache && Date.now() - limitsCache.at < CACHE_MS) return limitsCache.value;
  const stored = await getSetting<Partial<RateLimits>>(db, "security_rate_limits", {});
  const value = { ...DEFAULT_LIMITS, ...stored };
  limitsCache = { at: Date.now(), value };
  return value;
}

/** Hours an administrator works before the authentication-app code is asked again (12 by default). */
export async function adminSessionHours(db: Database): Promise<number> {
  if (hoursCache && Date.now() - hoursCache.at < CACHE_MS) return hoursCache.value;
  const value = Number(await getSetting<number>(db, "admin_session_hours", 12)) || 12;
  hoursCache = { at: Date.now(), value };
  return value;
}

/** Blocks placed by an administrator (IP or account), read again every minute. */
async function manualBlocks(db: Database): Promise<Map<string, number>> {
  if (blocksCache && Date.now() - blocksCache.at < CACHE_MS) return blocksCache.value;
  const rows = (await db.execute(sql`SELECT subject, extract(epoch FROM until) * 1000 AS until FROM security_blocks
    WHERE lifted_at IS NULL AND until > now()`)) as unknown as { subject: string; until: number }[];
  const value = new Map(rows.map((r) => [r.subject, Number(r.until)]));
  blocksCache = { at: Date.now(), value };
  return value;
}

/** Called after an administrator changes limits or blocks: this instance sees it at once, the others within a minute. */
export function forgetSecurityCaches() {
  limitsCache = null;
  hoursCache = null;
  blocksCache = null;
}

/* ------------------------------------------------------------------ */
/* Request limits                                                     */
/* ------------------------------------------------------------------ */

export const RATE_SHARDS = 8;

function shardOf(principal: string): number {
  let h = 2166136261;
  for (let i = 0; i < principal.length; i++) h = Math.imul(h ^ principal.charCodeAt(i), 16777619);
  return (h >>> 0) % RATE_SHARDS;
}

/** Counters live in SignalHub objects named "rate-shard-N" (user hubs are named by user id, so they never collide). */
export function rateGuard(env: Env, principal: string) {
  if (!env.SIGNALS) return null;
  return env.SIGNALS.get(env.SIGNALS.idFromName(`rate-shard-${shardOf(principal)}`));
}

export function rateGuardShards(env: Env) {
  if (!env.SIGNALS) return [];
  return Array.from({ length: RATE_SHARDS }, (_, i) => env.SIGNALS!.get(env.SIGNALS!.idFromName(`rate-shard-${i}`)));
}

type Bucket = "search" | "login" | "otp" | "payment" | "gps";

/** Which special limit a request falls under, besides the general one (null: general only). */
export function bucketOf(method: string, path: string): Bucket | null {
  if (method === "POST" && path === "/mobility/courier/position") return "gps";
  if (method === "POST" && (path === "/auth/login" || path.startsWith("/auth/passkey/login"))) return "login";
  if (method === "POST" && /^\/auth\/(verify-email\/(send|request)|password\/forgot)$/.test(path)) return "otp";
  if (path.startsWith("/search") || path.startsWith("/places/search")) return "search";
  if (method === "POST" && /^\/(me\/wallet|store\/orders|store\/installments|me\/place\/bookings)(\/|$)/.test(path)) return "payment";
  return null;
}

/** Addresses never counted: health check, reference lists, provider callbacks, the session check of every screen. */
function exempt(method: string, path: string): boolean {
  if (path === "/health" || path.startsWith("/webhooks/")) return true;
  if (method === "GET" && (path.startsWith("/ref/") || path === "/ref" || path === "/auth/me" || path === "/auth/config")) return true;
  return false;
}

function tooMany(c: Context<AppEnv>, retryAfter: number, code = "too_many_requests") {
  const seconds = Math.max(1, Math.ceil(retryAfter));
  c.header("Retry-After", String(seconds));
  return c.json({ error: code, retryAfter: seconds }, 429);
}

/**
 * Limits per minute by account (or by IP address without an account), with separate limits for sign-in, codes sent by
 * e-mail, searches, payments and GPS positions. Every Worker instance counts in the same Durable Objects. If the counter
 * cannot be reached, the request goes through: a counting failure never blocks a customer.
 */
export const rateLimitMiddleware = createMiddleware<AppEnv>(async (c, next) => {
  const path = c.req.path.replace(/^\/api\/v1/, "") || "/";
  const method = c.req.method;
  if (method === "OPTIONS" || exempt(method, path)) return next();

  const ip = clientIp(c);
  const user = c.var.user;
  const db = c.var.db;

  const blocks = await manualBlocks(db).catch(() => new Map<string, number>());
  const blockedUntil = Math.max(blocks.get(`ip:${ip}`) ?? 0, user ? blocks.get(`user:${user.id}`) ?? 0 : 0);
  if (blockedUntil > Date.now()) return tooMany(c, (blockedUntil - Date.now()) / 1000, "temporarily_blocked");

  const guard = rateGuard(c.env, user ? `user:${user.id}` : `ip:${ip}`);
  if (!guard) return next();

  const limits = await rateLimits(db);
  const bucket = bucketOf(method, path);
  const tier = user ? (user.adminRole ? "admin" : user.courier ? "driver" : "user") : "anonymous";
  const principal = user ? `user:${user.id}` : `ip:${ip}`;
  const checks: { key: string; limit: number }[] = [];
  // GPS positions are counted apart: a driver sending his position every few seconds never uses up his general limit.
  if (bucket !== "gps") checks.push({ key: `${tier}:${principal}`, limit: limits[tier] });
  // Many phones share one IP address at the mobile operators (Cameroon and elsewhere): per address, sign-in and e-mail
  // codes allow six times the per-account limit, which the sign-in and code routes check per account themselves.
  if (bucket) checks.push({ key: `${bucket}:${principal}`, limit: !user && (bucket === "login" || bucket === "otp") ? limits[bucket] * 6 : limits[bucket] });

  let verdict: Awaited<ReturnType<NonNullable<typeof guard>["hit"]>> | null = null;
  try {
    // Only accounts are blocked for fifteen minutes after repeated excess: an IP address may be shared by many customers.
    verdict = await guard.hit({ principal, tier, bucket, checks, autoBlock: !!user });
  } catch (err) {
    console.error("rate guard unavailable", (err as Error).message);
  }
  if (verdict && !verdict.ok) {
    if (verdict.firstOver || verdict.autoBlocked) {
      c.executionCtx.waitUntil(
        logSecurityEvent(db, {
          kind: verdict.autoBlocked ? "auto_block" : "rate_limited",
          userId: user?.id ?? null,
          ip,
          userAgent: c.req.header("user-agent") ?? null,
          details: { key: verdict.key, path, limit: verdict.limit, retryAfter: Math.ceil(verdict.retryAfter) },
        }).catch(() => undefined),
      );
    }
    return tooMany(c, verdict.retryAfter, verdict.blocked ? "temporarily_blocked" : "too_many_requests");
  }
  await next();
  if (c.res.status >= 500 && guard) c.executionCtx.waitUntil(guard.error().catch(() => undefined));
});

/* ------------------------------------------------------------------ */
/* Cloudflare Turnstile                                               */
/* ------------------------------------------------------------------ */

/**
 * Checks the Turnstile answer sent with a sign-up or sign-in (header X-Turnstile-Token).
 * Inactive while the secret key is not set in Cloudflare: nothing is asked then.
 */
export async function requireTurnstile(c: Context<AppEnv>) {
  const secret = c.env.TURNSTILE_SECRET_KEY;
  if (!secret || !c.env.TURNSTILE_SITE_KEY) return;
  const token = c.req.header("x-turnstile-token");
  if (!token) throw new ApiError(422, "turnstile_required");
  const form = new FormData();
  form.append("secret", secret);
  form.append("response", token);
  form.append("remoteip", clientIp(c));
  let ok = false;
  try {
    const res = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", { method: "POST", body: form });
    const data = (await res.json()) as { success?: boolean; hostname?: string };
    ok = !!data.success;
  } catch (err) {
    // Turnstile unreachable: the sign-in goes on; the account limits still apply.
    console.error("turnstile unreachable", (err as Error).message);
    return;
  }
  if (!ok) {
    await securityEvent(c, "turnstile_failed", null, { path: c.req.path });
    throw new ApiError(422, "turnstile_failed");
  }
}
