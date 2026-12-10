import { Hono } from "hono";
import { isAppRequest } from "../lib/client";
import { and, desc, eq, gt, isNull, sql } from "drizzle-orm";
import { z } from "zod";
import type { AppEnv } from "../env";
import { schema } from "../db/client";
import { ApiError, parseBody } from "../lib/http";
import { hashPassword, verifyPassword } from "../lib/password";
import { createSession, destroySession, loadUser, requireUser } from "../lib/session";
import { randomDigits, sha256Hex } from "../lib/crypto";
import { sendMail } from "../lib/mailer";
import { ensureReferralCode, linkReferral, normalizeCode } from "../lib/referrals";

const phoneSchema = z
  .string()
  .trim()
  .regex(/^\+[1-9]\d{6,14}$/, "Numéro au format international attendu, par exemple +237690000000");

const registerSchema = z
  .object({
    firstName: z.string().trim().min(1).max(80),
    lastName: z.string().trim().min(1).max(80),
    email: z.string().trim().toLowerCase().email().max(254).optional(),
    phone: phoneSchema.optional(),
    password: z.string().min(8, "8 caractères minimum").max(200),
    countryCode: z.string().length(2).toUpperCase(),
    cityId: z.string().uuid().optional(),
    language: z.enum(["fr", "en"]).default("fr"),
    accountType: z.enum(["client", "pro"]).default("client"),
    /** Code of the person who recommended NOHIVO. */
    referralCode: z.string().trim().max(20).optional(),
  })
  .refine((v) => v.email || v.phone, { message: "E-mail ou téléphone requis", path: ["email"] });

const loginSchema = z.object({
  identifier: z.string().trim().min(3).max(254),
  password: z.string().min(1).max(200),
});

export const authRoutes = new Hono<AppEnv>();

authRoutes.post("/register", async (c) => {
  const input = await parseBody(c, registerSchema);
  // Professionals sign up on the website only; the mobile apps create client accounts.
  if (input.accountType === "pro" && isAppRequest(c)) throw new ApiError(403, "pro_signup_web_only");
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

  if (input.email) {
    const exists = await db.execute(sql`SELECT 1 FROM users WHERE lower(email) = ${input.email}`);
    if (exists.length) throw new ApiError(409, "email_taken");
  }
  if (input.phone) {
    const exists = await db.execute(sql`SELECT 1 FROM users WHERE phone = ${input.phone}`);
    if (exists.length) throw new ApiError(409, "phone_taken");
  }

  // An unknown sponsor code is refused before the account exists, so the person can correct it.
  const referralCode = input.referralCode ? normalizeCode(input.referralCode) : "";
  if (referralCode) {
    const sponsor = await db.execute(sql`SELECT 1 FROM users WHERE referral_code = ${referralCode} AND status = 'active'`);
    if (!sponsor.length) throw new ApiError(422, "referral_code_invalid");
  }

  const passwordHash = await hashPassword(input.password);
  const [user] = await db
    .insert(schema.users)
    .values({
      email: input.email ?? null,
      phone: input.phone ?? null,
      passwordHash,
      firstName: input.firstName,
      lastName: input.lastName,
      countryCode: input.countryCode,
      cityId: input.cityId ?? null,
      language: input.language,
    })
    .returning({ id: schema.users.id });

  const roles: ("client" | "pro")[] = input.accountType === "pro" ? ["client", "pro"] : ["client"];
  await db.insert(schema.userRoles).values(roles.map((role) => ({ userId: user.id, role })));
  await ensureReferralCode(db, user.id);
  if (referralCode) {
    await linkReferral(db, { program: "user", code: referralCode, refereeId: user.id, ip: c.req.header("cf-connecting-ip") ?? null });
  }

  await createSession(c, user.id);
  return c.json({ user: await loadUser(c, user.id) }, 201);
});

authRoutes.post("/login", async (c) => {
  const { identifier, password } = await parseBody(c, loginSchema);
  const isEmail = identifier.includes("@");
  const rows = await c.var.db.execute<{ id: string; password_hash: string; status: string }>(
    isEmail
      ? sql`SELECT id, password_hash, status FROM users WHERE lower(email) = ${identifier.toLowerCase()}`
      : sql`SELECT id, password_hash, status FROM users WHERE phone = ${identifier.replace(/\s+/g, "")}`,
  );
  const row = rows[0];
  // Same answer for unknown account and wrong password.
  if (!row || !(await verifyPassword(password, row.password_hash))) {
    throw new ApiError(401, "invalid_credentials");
  }
  if (row.status !== "active") throw new ApiError(403, "account_" + row.status);

  await c.var.db.update(schema.users).set({ lastLoginAt: new Date() }).where(eq(schema.users.id, row.id));
  await createSession(c, row.id);
  return c.json({ user: await loadUser(c, row.id) });
});

authRoutes.post("/logout", async (c) => {
  await destroySession(c);
  return c.json({ ok: true });
});

authRoutes.get("/me", (c) => c.json({ user: c.var.user }));

/* ---------------- E-mail verification ---------------- */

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
