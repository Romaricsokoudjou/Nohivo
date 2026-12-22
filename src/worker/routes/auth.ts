import { Hono, type Context } from "hono";
import { isClientAppRequest } from "../lib/client";
import { and, desc, eq, gt, isNull, sql } from "drizzle-orm";
import { z } from "zod";
import type { AppEnv } from "../env";
import { schema } from "../db/client";
import { ApiError, parseBody } from "../lib/http";
import { hashPassword, verifyPassword } from "../lib/password";
import { destroySession, requireUser, signInResponse } from "../lib/session";
import { identifierHash, maskIdentifier, rateLimits, requireTurnstile, securityEvent } from "../lib/security";
import { randomDigits, sha256Hex } from "../lib/crypto";
import { sendMail } from "../lib/mailer";
import { linkReferral, normalizeCode, unverifiedWorkerSql } from "../lib/referrals";

const phoneSchema = z
  .string()
  .trim()
  .regex(/^\+[1-9]\d{6,14}$/, "Numéro au format international attendu, par exemple +237690000000");

const registerSchema = z
  .object({
    firstName: z.string().trim().min(1).max(80),
    lastName: z.string().trim().min(1).max(80),
    /** Required: the account only opens once the code sent to this address is confirmed. */
    email: z.string({ error: "Adresse e-mail requise" }).trim().toLowerCase().email("Adresse e-mail invalide").max(254),
    phone: phoneSchema.optional(),
    /** WhatsApp contact, optional. Also used as the login phone when no other phone is given and the number is free. */
    whatsapp: phoneSchema.optional(),
    password: z.string().min(8, "8 caractères minimum").max(200),
    countryCode: z.string().length(2).toUpperCase(),
    cityId: z.string().uuid().optional(),
    language: z.enum(["fr", "en"]).default("fr"),
    /** "driver": a driver or rider signing up from NOHIVO RIDE (identifier PR, client account, driver profile created next). */
    accountType: z.enum(["client", "pro", "driver"]).default("client"),
    /** Identifier of the active member who introduces the new account (AD00001, PR00001, UL00001). */
    intermediary: z.string().trim().min(1, "Identifiant de l'intermédiaire requis").max(20),
  });

const loginSchema = z.object({
  identifier: z.string().trim().min(3).max(254),
  password: z.string().min(1).max(200),
});

export const authRoutes = new Hono<AppEnv>();

/** AD00001, PR00001, UL00001 (more digits after 99999). */
const MEMBER_ID = /^(AD|PR|UL)\d{5,7}$/;

/**
 * Active member with this identifier: account in good standing and activated by a first paid order (or an administrator).
 * A driver, professional, home staff member or STORE seller counts only once NOHIVO has verified their account.
 */
async function activeMember(db: AppEnv["Variables"]["db"], memberId: string) {
  if (!MEMBER_ID.test(memberId)) return null;
  const rows = await db.execute<{ id: string; firstName: string; lastName: string }>(sql`
    SELECT u.id, u.first_name AS "firstName", u.last_name AS "lastName" FROM users u
    WHERE u.member_id = ${memberId} AND u.status = 'active' AND u.activated_at IS NOT NULL AND NOT ${unverifiedWorkerSql}`);
  return rows[0] ?? null;
}

/** Name shown to the person signing up: first name and initial of the last name, enough to recognise who introduced them. */
const shownName = (m: { firstName: string; lastName: string }) => {
  const initial = m.lastName.trim().charAt(0).toUpperCase();
  return initial ? `${m.firstName.trim()} ${initial}.` : m.firstName.trim();
};

/** Look-ups allowed per network address in 10 minutes, so that the list of members cannot be read by trying every number. */
const LOOKUPS_PER_10_MIN = 20;

authRoutes.get("/intermediary/:memberId", async (c) => {
  const db = c.var.db;
  const ip = c.req.header("cf-connecting-ip") ?? "unknown";
  const [count] = await db.execute<{ n: number }>(sql`SELECT count(*)::int AS n FROM member_lookups
    WHERE ip = ${ip} AND created_at > now() - interval '10 minutes'`);
  if (Number(count?.n ?? 0) >= LOOKUPS_PER_10_MIN) throw new ApiError(429, "too_many_lookups");
  await db.execute(sql`INSERT INTO member_lookups (ip) VALUES (${ip})`);

  const memberId = normalizeCode(c.req.param("memberId"));
  const member = await activeMember(db, memberId);
  // Same answer for an unknown identifier and a member not yet active.
  if (!member) throw new ApiError(404, "intermediary_invalid");
  return c.json({ memberId, name: shownName(member) });
});

/** Unique-constraint error on the login phone (users_phone_uq). */
function isPhoneConflict(err: unknown) {
  for (let e = err as { code?: string; constraint_name?: string; cause?: unknown } | undefined, i = 0; e && i < 4; e = e.cause as typeof e, i++) {
    if (e.code === "23505" && (e.constraint_name ?? "").includes("phone")) return true;
  }
  return false;
}

authRoutes.post("/register", async (c) => {
  const input = await parseBody(c, registerSchema);
  await requireTurnstile(c);
  // Professionals sign up in NOHIVO WORKERS or on the website; the clients' app creates client accounts.
  if (input.accountType === "pro" && isClientAppRequest(c)) throw new ApiError(403, "pro_signup_web_only");
  const db = c.var.db;

  const [country] = await db
    .select({ code: schema.countries.code })
    .from(schema.countries)
    .where(and(eq(schema.countries.code, input.countryCode), eq(schema.countries.active, true)));
  if (!country) throw new ApiError(422, "country_unavailable");

  if (input.cityId) {
    const [city] = await db
      .select({ id: schema.cities.id })
      .from(schema.cities)
      .where(and(eq(schema.cities.id, input.cityId), eq(schema.cities.countryCode, input.countryCode)));
    if (!city) throw new ApiError(422, "city_invalid");
  }

  {
    const exists = await db.execute(sql`SELECT 1 FROM users WHERE lower(email) = ${input.email}`);
    if (exists.length) throw new ApiError(409, "email_taken");
  }
  if (input.phone) {
    const exists = await db.execute(sql`SELECT 1 FROM users WHERE phone = ${input.phone}`);
    if (exists.length) throw new ApiError(409, "phone_taken");
  }
  // Without a separate phone, the WhatsApp number becomes the login phone, unless another account already logs in with it.
  let loginPhone = input.phone ?? null;
  if (!loginPhone && input.whatsapp) {
    const used = await db.execute(sql`SELECT 1 FROM users WHERE phone = ${input.whatsapp}`);
    if (!used.length) loginPhone = input.whatsapp;
  }

  // The intermediary must be an active member; an unknown or inactive identifier is refused before the account exists.
  const intermediary = normalizeCode(input.intermediary);
  if (!(await activeMember(db, intermediary))) throw new ApiError(422, "intermediary_invalid");

  const passwordHash = await hashPassword(input.password);
  const prefix = input.accountType === "client" ? "UL" : "PR";
  // One transaction: the identifier number is only used if the whole sign-up succeeds, so numbers follow each other.
  const createAccount = (phone: string | null) => db.transaction(async (tx) => {
    const [created] = await tx
      .insert(schema.users)
      .values({
        email: input.email,
        phone,
        whatsapp: input.whatsapp ?? null,
        passwordHash,
        firstName: input.firstName,
        lastName: input.lastName,
        countryCode: input.countryCode,
        cityId: input.cityId ?? null,
        language: input.language,
        memberId: sql`nohivo_next_member_id(${prefix})`,
      })
      .returning({ id: schema.users.id });

    const roles: ("client" | "pro")[] = input.accountType === "pro" ? ["client", "pro"] : ["client"];
    await tx.insert(schema.userRoles).values(roles.map((role) => ({ userId: created.id, role })));
    // The intermediary is also the sponsor of the user referral programme.
    await linkReferral(tx, { program: "user", code: intermediary, refereeId: created.id, ip: c.req.header("cf-connecting-ip") ?? null });
    return created;
  });
  let user: { id: string };
  try {
    user = await createAccount(loginPhone);
  } catch (err) {
    // Two sign-ups with the same number at the same moment: the second keeps its WhatsApp contact but logs in by e-mail.
    if (!isPhoneConflict(err)) throw err;
    if (input.phone) throw new ApiError(409, "phone_taken");
    user = await createAccount(null);
  }

  // No session yet: the account opens only once the code sent to the e-mail address is confirmed.
  const mail = await sendVerificationCode(c, { id: user.id, email: input.email, firstName: input.firstName, language: input.language });
  return c.json({ verificationRequired: true, email: input.email, mailSent: mail.sent, ...(mail.devCode ? { devCode: mail.devCode } : {}) }, 201);
});

/** Ten wrong passwords on the same account within fifteen minutes: the account is closed to passwords for fifteen minutes. */
const LOCK_FAILURES = 10;
const LOCK_MINUTES = 15;

authRoutes.post("/login", async (c) => {
  const { identifier, password } = await parseBody(c, loginSchema);
  const db = c.var.db;
  // Per account, wherever the attempts come from: the limit set in ADMIN › Sécurité per minute, and a lock after ten failures.
  const idh = await identifierHash(identifier);
  const limits = await rateLimits(db);
  const [failures] = (await db.execute(sql`
    SELECT count(*) FILTER (WHERE created_at > now() - interval '1 minute')::int AS "lastMinute",
           count(*)::int AS "window",
           extract(epoch FROM min(created_at) + make_interval(mins => ${LOCK_MINUTES}) - now())::int AS "lockLeft"
    FROM security_events
    WHERE kind = 'login_failed' AND details->>'idh' = ${idh} AND created_at > now() - make_interval(mins => ${LOCK_MINUTES})`)) as unknown as {
    lastMinute: number;
    window: number;
    lockLeft: number | null;
  }[];
  if ((failures?.window ?? 0) >= LOCK_FAILURES) {
    const wait = Math.max(60, failures?.lockLeft ?? LOCK_MINUTES * 60);
    c.header("Retry-After", String(wait));
    await securityEvent(c, "login_locked", null, { idh, who: maskIdentifier(identifier) });
    return c.json({ error: "account_locked", retryAfter: wait }, 429);
  }
  if ((failures?.lastMinute ?? 0) >= limits.login) {
    c.header("Retry-After", "60");
    return c.json({ error: "too_many_requests", retryAfter: 60 }, 429);
  }
  await requireTurnstile(c);

  // « Une personne peut se connecter uniquement avec son adresse e-mail ou son identifiant, jamais son numéro de téléphone » (Romaric, 2026-12-22).
  const isEmail = identifier.includes("@");
  const rows = await db.execute<AccountRow & { password_hash: string }>(
    isEmail
      ? sql`SELECT ${ACCOUNT_COLUMNS}, password_hash FROM users WHERE lower(email) = ${identifier.toLowerCase()}`
      : sql`SELECT ${ACCOUNT_COLUMNS}, password_hash FROM users WHERE member_id = ${identifier.replace(/\s+/g, "").toUpperCase()}`,
  );
  const row = rows[0];
  // Same answer for unknown account and wrong password.
  if (!row || !(await verifyPassword(password, row.password_hash))) {
    await securityEvent(c, "login_failed", row?.id ?? null, { idh, who: maskIdentifier(identifier), admin: !!row?.admin });
    throw new ApiError(401, "invalid_credentials");
  }
  if (row.status !== "active") throw new ApiError(403, "account_" + row.status);

  // An address not confirmed yet: a code is sent and the account opens once it is typed.
  if (needsEmailCheck(row)) {
    const mail = await sendVerificationCode(c, { ...row, email: row.email! }, { quiet: true });
    return c.json({ error: "email_not_verified", email: maskEmail(row.email!), mailSent: mail.sent, ...(mail.devCode ? { devCode: mail.devCode } : {}) }, 403);
  }

  await db.update(schema.users).set({ lastLoginAt: new Date() }).where(eq(schema.users.id, row.id));
  return signInResponse(c, row.id, "password");
});

authRoutes.post("/logout", async (c) => {
  await destroySession(c);
  return c.json({ ok: true });
});

authRoutes.get("/me", (c) => c.json({ user: c.var.user, mfaPending: !c.var.user && !!c.var.mfaPendingUserId }));

/** Public settings of the sign-in screens: the Turnstile site key once Romaric has set both keys in Cloudflare. */
authRoutes.get("/config", (c) =>
  c.json({ turnstileSiteKey: c.env.TURNSTILE_SITE_KEY && c.env.TURNSTILE_SECRET_KEY ? c.env.TURNSTILE_SITE_KEY : null }),
);

/* ---------------- E-mail verification ---------------- */

type AccountRow = { id: string; email: string | null; firstName: string; language: string; status: string; verified: boolean; admin: boolean };
const ACCOUNT_COLUMNS = sql.raw(`id, email, first_name AS "firstName", language, status,
  email_verified_at IS NOT NULL AS verified, admin_role_id IS NOT NULL AS admin`);

/** Accounts that must confirm their e-mail address before they can use the app. Administrators are created already confirmed. */
export const needsEmailCheck = (u: { email: string | null; verified: boolean; admin: boolean }) => !!u.email && !u.verified && !u.admin;

/** co***@gmail.com: enough to recognise the address without giving it away. */
const maskEmail = (email: string) => {
  const [name, domain] = email.split("@");
  return `${name.slice(0, 2)}***@${domain}`;
};

/** Account found by e-mail address or identifier (member number); never by phone. */
async function accountByIdentifier(db: AppEnv["Variables"]["db"], identifier: string) {
  const id = identifier.trim();
  const rows = await db.execute<AccountRow>(
    id.includes("@")
      ? sql`SELECT ${ACCOUNT_COLUMNS} FROM users WHERE lower(email) = ${id.toLowerCase()}`
      : sql`SELECT ${ACCOUNT_COLUMNS} FROM users WHERE member_id = ${id.replace(/\s+/g, "").toUpperCase()}`,
  );
  return rows[0] ?? null;
}

/**
 * Sends a new 6-digit code to confirm the account's address: at most one a minute and five an hour.
 * With quiet, a request over the limit is skipped without an error (the last code still works).
 */
async function sendVerificationCode(
  c: Context<AppEnv>,
  user: { id: string; email: string; firstName: string; language: string },
  opts: { quiet?: boolean } = {},
): Promise<{ sent: boolean; devCode?: string }> {
  const db = c.var.db;
  const [recent] = await db.execute<{ lastMinute: number; lastHour: number }>(sql`
    SELECT count(*) FILTER (WHERE created_at > now() - interval '60 seconds' AND used_at IS NULL)::int AS "lastMinute", count(*)::int AS "lastHour"
    FROM verification_codes WHERE user_id = ${user.id} AND purpose = 'verify_email' AND created_at > now() - interval '1 hour'`);
  if (Number(recent?.lastMinute ?? 0) > 0 || Number(recent?.lastHour ?? 0) >= 5) {
    if (opts.quiet) return { sent: true };
    throw new ApiError(429, "too_many_requests");
  }

  const code = randomDigits(6);
  await db.insert(schema.verificationCodes).values({
    userId: user.id,
    purpose: "verify_email",
    target: user.email,
    codeHash: await sha256Hex(`${user.id}:${code}`),
    expiresAt: new Date(Date.now() + 15 * 60_000),
  });
  const fr = user.language !== "en";
  let sent = false;
  try {
    sent = await sendMail(c.env, {
      to: user.email,
      subject: fr ? `${code} est votre code NOHIVO` : `${code} is your NOHIVO code`,
      text: fr
        ? `Bonjour ${user.firstName},\n\nVotre code pour confirmer votre adresse e-mail est : ${code}\nIl est valable 15 minutes.\n\nSi vous n'avez pas créé de compte NOHIVO, ignorez ce message.\n\nL'équipe NOHIVO`
        : `Hello ${user.firstName},\n\nYour code to confirm your e-mail address is: ${code}\nIt is valid for 15 minutes.\n\nIf you did not create a NOHIVO account, ignore this message.\n\nThe NOHIVO team`,
    });
  } catch {
    sent = false;
  }
  // Without a mail provider, the code is only returned outside production.
  if (!sent && c.env.APP_ENV !== "production") return { sent: false, devCode: code };
  return { sent };
}

/** Sends a new code to an account that has not confirmed its address yet. Same answer when there is no such account. */
authRoutes.post("/verify-email/send", async (c) => {
  const { identifier } = await parseBody(c, z.object({ identifier: z.string().trim().min(3).max(254) }));
  const account = await accountByIdentifier(c.var.db, identifier);
  if (!account || account.status !== "active" || !needsEmailCheck(account)) return c.json({ ok: true });
  const mail = await sendVerificationCode(c, { ...account, email: account.email! });
  if (!mail.sent && !mail.devCode) throw new ApiError(500, "mail_unavailable");
  return c.json({ ok: true, ...(mail.devCode ? { devCode: mail.devCode } : {}) });
});

/** Confirms the address with the code, then opens the account. */
authRoutes.post("/verify-email/complete", async (c) => {
  const { identifier, code } = await parseBody(
    c,
    z.object({ identifier: z.string().trim().min(3).max(254), code: z.string().trim().regex(/^\d{6}$/) }),
  );
  const db = c.var.db;
  const account = await accountByIdentifier(db, identifier);
  if (!account || account.status !== "active" || !account.email) throw new ApiError(422, "code_invalid");
  const [row] = await db
    .select()
    .from(schema.verificationCodes)
    .where(
      and(
        eq(schema.verificationCodes.userId, account.id),
        eq(schema.verificationCodes.purpose, "verify_email"),
        isNull(schema.verificationCodes.usedAt),
        gt(schema.verificationCodes.expiresAt, new Date()),
      ),
    )
    .orderBy(desc(schema.verificationCodes.createdAt))
    .limit(1);
  if (!row || row.attempts >= 5) throw new ApiError(422, "code_invalid");
  if (row.codeHash !== (await sha256Hex(`${account.id}:${code}`))) {
    await db.update(schema.verificationCodes).set({ attempts: row.attempts + 1 }).where(eq(schema.verificationCodes.id, row.id));
    throw new ApiError(422, "code_invalid");
  }

  await db.update(schema.verificationCodes).set({ usedAt: new Date() }).where(eq(schema.verificationCodes.id, row.id));
  await db
    .update(schema.users)
    .set({ emailVerifiedAt: sql`coalesce(${schema.users.emailVerifiedAt}, now())`, lastLoginAt: new Date(), updatedAt: new Date() })
    .where(eq(schema.users.id, account.id));
  return signInResponse(c, account.id, "code");
});

authRoutes.post("/verify-email/request", async (c) => {
  const user = requireUser(c);
  if (!user.email) throw new ApiError(422, "no_email");
  if (user.emailVerifiedAt) return c.json({ ok: true, alreadyVerified: true });

  const db = c.var.db;
  const recent = await db.execute(
    sql`SELECT 1 FROM verification_codes WHERE user_id = ${user.id} AND purpose = 'verify_email' AND created_at > now() - interval '60 seconds'`,
  );
  if (recent.length) throw new ApiError(429, "too_many_requests");

  const code = randomDigits(6);
  await db.insert(schema.verificationCodes).values({
    userId: user.id,
    purpose: "verify_email",
    target: user.email,
    codeHash: await sha256Hex(`${user.id}:${code}`),
    expiresAt: new Date(Date.now() + 15 * 60_000),
  });

  const fr = user.language === "fr";
  const sent = await sendMail(c.env, {
    to: user.email,
    subject: fr ? "Votre code de vérification NOHIVO" : "Your NOHIVO verification code",
    text: fr
      ? `Bonjour ${user.firstName},\n\nVotre code de vérification est : ${code}\nIl est valable 15 minutes.\n\nL'équipe NOHIVO`
      : `Hello ${user.firstName},\n\nYour verification code is: ${code}\nIt is valid for 15 minutes.\n\nThe NOHIVO team`,
  });

  // Without a mail provider, the code is only returned outside production.
  if (!sent && c.env.APP_ENV !== "production") return c.json({ ok: true, devCode: code });
  if (!sent) throw new ApiError(500, "mail_unavailable");
  return c.json({ ok: true });
});

authRoutes.post("/verify-email/confirm", async (c) => {
  const user = requireUser(c);
  const { code } = await parseBody(c, z.object({ code: z.string().trim().regex(/^\d{6}$/) }));
  const db = c.var.db;
  const [row] = await db
    .select()
    .from(schema.verificationCodes)
    .where(
      and(
        eq(schema.verificationCodes.userId, user.id),
        eq(schema.verificationCodes.purpose, "verify_email"),
        isNull(schema.verificationCodes.usedAt),
        gt(schema.verificationCodes.expiresAt, new Date()),
      ),
    )
    .orderBy(desc(schema.verificationCodes.createdAt))
    .limit(1);
  if (!row || row.attempts >= 5) throw new ApiError(422, "code_invalid");

  if (row.codeHash !== (await sha256Hex(`${user.id}:${code}`))) {
    await db
      .update(schema.verificationCodes)
      .set({ attempts: row.attempts + 1 })
      .where(eq(schema.verificationCodes.id, row.id));
    throw new ApiError(422, "code_invalid");
  }

  await db.update(schema.verificationCodes).set({ usedAt: new Date() }).where(eq(schema.verificationCodes.id, row.id));
  await db.update(schema.users).set({ emailVerifiedAt: new Date() }).where(eq(schema.users.id, user.id));
  return c.json({ ok: true });
});

/* ---------------- Forgotten password: a code sent to the account's e-mail address ---------------- */

const RESET = "reset_password";
const emailSchema = z.string().trim().toLowerCase().email().max(254);

/** Active account with this e-mail address, or nothing. */
async function accountByEmail(db: AppEnv["Variables"]["db"], email: string) {
  const rows = await db.execute<{ id: string; firstName: string; language: string }>(sql`
    SELECT id, first_name AS "firstName", language FROM users WHERE lower(email) = ${email} AND status = 'active'`);
  return rows[0] ?? null;
}

authRoutes.post("/password/forgot", async (c) => {
  const { email } = await parseBody(c, z.object({ email: emailSchema }));
  const db = c.var.db;
  const user = await accountByEmail(db, email);
  // Same answer whether or not the address has an account, so that addresses cannot be tested one by one.
  if (!user) return c.json({ ok: true });

  const [recent] = await db.execute<{ lastMinute: number; lastHour: number }>(sql`
    SELECT count(*) FILTER (WHERE created_at > now() - interval '60 seconds')::int AS "lastMinute",
           count(*)::int AS "lastHour"
    FROM verification_codes WHERE user_id = ${user.id} AND purpose = ${RESET} AND created_at > now() - interval '1 hour'`);
  if (Number(recent?.lastMinute ?? 0) > 0 || Number(recent?.lastHour ?? 0) >= 5) throw new ApiError(429, "too_many_requests");

  const code = randomDigits(6);
  await db.insert(schema.verificationCodes).values({
    userId: user.id,
    purpose: RESET,
    target: email,
    codeHash: await sha256Hex(`${user.id}:${RESET}:${code}`),
    expiresAt: new Date(Date.now() + 15 * 60_000),
  });
  const fr = user.language !== "en";
  const sent = await sendMail(c.env, {
    to: email,
    subject: fr ? "Votre code NOHIVO pour changer de mot de passe" : "Your NOHIVO code to reset your password",
    text: fr
      ? `Bonjour ${user.firstName},\n\nVotre code est : ${code}\nIl est valable 15 minutes.\n\nSi vous n'avez rien demandé, ignorez ce message : votre mot de passe ne change pas.\n\nL'équipe NOHIVO`
      : `Hello ${user.firstName},\n\nYour code is: ${code}\nIt is valid for 15 minutes.\n\nIf you did not ask for it, ignore this message: your password stays the same.\n\nThe NOHIVO team`,
  });
  if (!sent && c.env.APP_ENV !== "production") return c.json({ ok: true, devCode: code });
  if (!sent) throw new ApiError(500, "mail_unavailable");
  return c.json({ ok: true });
});

authRoutes.post("/password/reset", async (c) => {
  const { email, code, password } = await parseBody(
    c,
    z.object({
      email: emailSchema,
      code: z.string().trim().regex(/^\d{6}$/),
      password: z.string().min(8, "8 caractères minimum").max(200),
    }),
  );
  const db = c.var.db;
  const user = await accountByEmail(db, email);
  if (!user) throw new ApiError(422, "code_invalid");
  const [row] = await db
    .select()
    .from(schema.verificationCodes)
    .where(
      and(
        eq(schema.verificationCodes.userId, user.id),
        eq(schema.verificationCodes.purpose, RESET),
        isNull(schema.verificationCodes.usedAt),
        gt(schema.verificationCodes.expiresAt, new Date()),
      ),
    )
    .orderBy(desc(schema.verificationCodes.createdAt))
    .limit(1);
  if (!row || row.attempts >= 5) throw new ApiError(422, "code_invalid");
  if (row.codeHash !== (await sha256Hex(`${user.id}:${RESET}:${code}`))) {
    await db.update(schema.verificationCodes).set({ attempts: row.attempts + 1 }).where(eq(schema.verificationCodes.id, row.id));
    throw new ApiError(422, "code_invalid");
  }

  await db.update(schema.verificationCodes).set({ usedAt: new Date() }).where(eq(schema.verificationCodes.id, row.id));
  // The code proves the address belongs to the person: it is marked as verified.
  await db
    .update(schema.users)
    .set({ passwordHash: await hashPassword(password), emailVerifiedAt: sql`coalesce(${schema.users.emailVerifiedAt}, now())`, lastLoginAt: new Date(), updatedAt: new Date() })
    .where(eq(schema.users.id, user.id));
  // Every other open session is closed, in case someone else was using the old password.
  await db.execute(sql`DELETE FROM sessions WHERE user_id = ${user.id}`);
  const fr = user.language !== "en";
  await sendMail(c.env, {
    to: email,
    subject: fr ? "Votre mot de passe NOHIVO a changé" : "Your NOHIVO password has changed",
    text: fr
      ? `Bonjour ${user.firstName},\n\nLe mot de passe de votre compte NOHIVO vient d'être changé. Si ce n'est pas vous, contactez-nous.\n\nL'équipe NOHIVO`
      : `Hello ${user.firstName},\n\nThe password of your NOHIVO account has just been changed. If this was not you, contact us.\n\nThe NOHIVO team`,
  }).catch(() => false);
  return signInResponse(c, user.id, "reset");
});
