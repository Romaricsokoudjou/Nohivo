import { Hono } from "hono";
import { sql } from "drizzle-orm";
import { z } from "zod";
import type { AppEnv } from "../env";
import type { Database } from "../db/client";
import { ApiError, parseBody } from "../lib/http";
import { requireUser } from "../lib/session";
import { audit } from "../lib/audit";
import {
  hashRecoveryCode,
  newRecoveryCodes,
  newTotpSecret,
  securityEvent,
  totpUri,
  verifyTotp,
} from "../lib/security";

/**
 * Double verification with an authentication app (Google Authenticator, Microsoft Authenticator or any TOTP app).
 * Compulsory for administrators, optional for everyone else. Ten single-use recovery codes, kept only as hashes.
 */
export const twoFactorRoutes = new Hono<AppEnv>();

/** Five wrong codes within ten minutes: the code check waits ten minutes. */
const MAX_FAILURES = 5;

const codeSchema = z.object({ code: z.string().trim().min(6).max(20) });

type Totp = { secret: string; enabledAt: Date | null; lastStep: number };

async function totpOf(db: Database, userId: string): Promise<Totp | null> {
  const [row] = (await db.execute(sql`SELECT secret, enabled_at AS "enabledAt", last_step::float8 AS "lastStep"
    FROM user_totp WHERE user_id = ${userId}`)) as unknown as Totp[];
  return row ?? null;
}

async function recentFailures(db: Database, userId: string): Promise<number> {
  const [row] = (await db.execute(sql`SELECT count(*)::int AS n FROM security_events
    WHERE user_id = ${userId} AND kind = 'mfa_failed' AND created_at > now() - interval '10 minutes'`)) as unknown as { n: number }[];
  return row?.n ?? 0;
}

async function storeRecoveryCodes(db: Database, userId: string): Promise<string[]> {
  const codes = newRecoveryCodes();
  await db.execute(sql`DELETE FROM user_recovery_codes WHERE user_id = ${userId}`);
  for (const code of codes) {
    await db.execute(sql`INSERT INTO user_recovery_codes (user_id, code_hash) VALUES (${userId}, ${await hashRecoveryCode(code)})`);
  }
  return codes;
}

/**
 * Checks an authentication-app code, or a recovery code (used once). Counts the failures.
 * Returns how the person proved it, or throws.
 */
async function checkCode(c: Parameters<typeof securityEvent>[0], userId: string, code: string): Promise<"totp" | "recovery"> {
  const db = c.var.db;
  if ((await recentFailures(db, userId)) >= MAX_FAILURES) {
    c.header("Retry-After", "600");
    throw new ApiError(429, "too_many_attempts");
  }
  const totp = await totpOf(db, userId);
  if (!totp?.enabledAt) throw new ApiError(409, "two_factor_off");
  const step = await verifyTotp(totp.secret, code, totp.lastStep);
  if (step !== null) {
    // Only one sign-in per code: the step is kept, a second use of the same code is refused.
    const updated = (await db.execute(sql`UPDATE user_totp SET last_step = ${step} WHERE user_id = ${userId} AND last_step < ${step} RETURNING user_id`)) as unknown as unknown[];
    if (updated.length) return "totp";
  } else if (code.replace(/\s+/g, "").length > 6) {
    const used = (await db.execute(sql`UPDATE user_recovery_codes SET used_at = now()
      WHERE user_id = ${userId} AND code_hash = ${await hashRecoveryCode(code)} AND used_at IS NULL RETURNING id`)) as unknown as unknown[];
    if (used.length) {
      await securityEvent(c, "recovery_used", userId);
      return "recovery";
    }
  }
  await securityEvent(c, "mfa_failed", userId);
  throw new ApiError(422, "code_invalid");
}

twoFactorRoutes.get("/status", async (c) => {
  const user = requireUser(c);
  const totp = await totpOf(c.var.db, user.id);
  const [left] = (await c.var.db.execute(sql`SELECT count(*)::int AS n FROM user_recovery_codes WHERE user_id = ${user.id} AND used_at IS NULL`)) as unknown as { n: number }[];
  return c.json({ enabled: !!totp?.enabledAt, enabledAt: totp?.enabledAt ?? null, recoveryLeft: left?.n ?? 0, required: !!user.adminRole });
});

/** First step: a new secret, shown as a QR code and as a link that opens the authentication app on the phone. */
twoFactorRoutes.post("/setup", async (c) => {
  const user = requireUser(c);
  const db = c.var.db;
  const current = await totpOf(db, user.id);
  if (current?.enabledAt) throw new ApiError(409, "two_factor_on");
  const secret = newTotpSecret();
  await db.execute(sql`INSERT INTO user_totp (user_id, secret) VALUES (${user.id}, ${secret})
    ON CONFLICT (user_id) DO UPDATE SET secret = EXCLUDED.secret, last_step = 0, created_at = now() WHERE user_totp.enabled_at IS NULL`);
  return c.json({ secret, uri: totpUri(secret, user.email ?? user.memberId) });
});

/** Second step: the first code of the app switches double verification on and gives the ten recovery codes, once. */
twoFactorRoutes.post("/enable", async (c) => {
  const user = requireUser(c);
  const { code } = await parseBody(c, codeSchema);
  const db = c.var.db;
  const totp = await totpOf(db, user.id);
  if (!totp) throw new ApiError(409, "two_factor_setup_first");
  if (totp.enabledAt) throw new ApiError(409, "two_factor_on");
  const step = await verifyTotp(totp.secret, code, 0);
  if (step === null) {
    await securityEvent(c, "mfa_failed", user.id, { during: "setup" });
    throw new ApiError(422, "code_invalid");
  }
  await db.execute(sql`UPDATE user_totp SET enabled_at = now(), last_step = ${step} WHERE user_id = ${user.id}`);
  const recoveryCodes = await storeRecoveryCodes(db, user.id);
  // This session has just proved the second factor.
  if (c.var.sessionId) await db.execute(sql`UPDATE sessions SET mfa_verified_at = now(), mfa_pending = false WHERE id = ${c.var.sessionId}`);
  await securityEvent(c, "mfa_enabled", user.id, { admin: !!user.adminRole });
  await audit(c, "security.two_factor_enabled", "user", user.id);
  return c.json({ ok: true, recoveryCodes });
});

/**
 * The code of the app (or a recovery code): opens a session waiting for it, or confirms an administrator's session
 * again after a few hours of work.
 */
twoFactorRoutes.post("/verify", async (c) => {
  const userId = c.var.mfaPendingUserId ?? c.var.user?.id;
  if (!userId || !c.var.sessionId) throw new ApiError(401, "unauthenticated");
  const { code } = await parseBody(c, codeSchema);
  const how = await checkCode(c, userId, code);
  await c.var.db.execute(sql`UPDATE sessions SET mfa_pending = false, mfa_verified_at = now() WHERE id = ${c.var.sessionId}`);
  await securityEvent(c, "mfa_ok", userId, { how });
  const [left] = (await c.var.db.execute(sql`SELECT count(*)::int AS n FROM user_recovery_codes WHERE user_id = ${userId} AND used_at IS NULL`)) as unknown as { n: number }[];
  return c.json({ ok: true, recoveryLeft: left?.n ?? 0 });
});

/** Ten new recovery codes (the old ones stop working), on a code of the app. */
twoFactorRoutes.post("/recovery-codes", async (c) => {
  const user = requireUser(c);
  const { code } = await parseBody(c, codeSchema);
  if ((await checkCode(c, user.id, code)) !== "totp") throw new ApiError(422, "code_invalid");
  const recoveryCodes = await storeRecoveryCodes(c.var.db, user.id);
  await securityEvent(c, "recovery_regenerated", user.id);
  return c.json({ recoveryCodes });
});

/** Switching it off: refused to administrators, for whom it is compulsory. */
twoFactorRoutes.post("/disable", async (c) => {
  const user = requireUser(c);
  if (user.adminRole) throw new ApiError(403, "two_factor_required_for_admins");
  const { code } = await parseBody(c, codeSchema);
  await checkCode(c, user.id, code);
  await c.var.db.execute(sql`DELETE FROM user_recovery_codes WHERE user_id = ${user.id}`);
  await c.var.db.execute(sql`DELETE FROM user_totp WHERE user_id = ${user.id}`);
  await securityEvent(c, "mfa_disabled", user.id);
  await audit(c, "security.two_factor_disabled", "user", user.id);
  return c.json({ ok: true });
});
