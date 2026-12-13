import { Hono } from "hono";
import { and, desc, eq, gt, isNull, sql } from "drizzle-orm";
import { z } from "zod";
import type { AppEnv } from "../env";
import { schema } from "../db/client";
import { ApiError, parseBody } from "../lib/http";
import { destroySession, loadUser, requireUser } from "../lib/session";
import { applyNameChange, isProAccount, lockNameChanges, nameRule } from "../lib/nameChanges";
import { MAX_AVATAR_BYTES, MAX_BANNER_BYTES, readImage } from "../lib/images";
import { deleteObject, putObject } from "../lib/storage";
import { proAccountStatusSql } from "../lib/proAccount";
import { rideAccountStatusSql } from "../lib/rideAccount";
import { randomDigits, randomToken, sha256Hex } from "../lib/crypto";
import { hashPassword, verifyPassword } from "../lib/password";
import { sendMail } from "../lib/mailer";
import { audit } from "../lib/audit";
import { eraseAccount } from "../lib/accountDeletion";
import { sendSms, smsProvider } from "../lib/sms";

export const meRoutes = new Hono<AppEnv>();

meRoutes.patch("/", async (c) => {
  const user = requireUser(c);
  const input = await parseBody(
    c,
    z.object({
      firstName: z.string().trim().min(1).max(80).optional(),
      lastName: z.string().trim().min(1).max(80).optional(),
      language: z.enum(["fr", "en"]).optional(),
      countryCode: z.string().length(2).toUpperCase().optional(),
      cityId: z.string().uuid().nullable().optional(),
      whatsapp: z.string().trim().regex(/^\+[1-9]\d{6,14}$/).optional(),
    }),
  );
  if (input.cityId) {
    const country = input.countryCode ?? user.countryCode;
    const ok = await c.var.db.execute(sql`SELECT 1 FROM cities WHERE id = ${input.cityId} AND country_code = ${country} AND active`);
    if (!ok.length) throw new ApiError(422, "city_invalid");
  }
  if (input.countryCode) {
    const ok = await c.var.db.execute(sql`SELECT 1 FROM countries WHERE code = ${input.countryCode} AND active`);
    if (!ok.length) throw new ApiError(422, "country_unavailable");
  }
  const firstName = input.firstName ?? user.firstName;
  const lastName = input.lastName ?? user.lastName;
  const nameChanged = firstName !== user.firstName || lastName !== user.lastName;
  await c.var.db.transaction(async (tx) => {
    if (nameChanged) {
      await lockNameChanges(tx, user.id);
      await applyNameChange(tx, {
        userId: user.id, roles: user.roles, subject: "user", subjectId: user.id,
        oldName: `${user.firstName} ${user.lastName}`, newName: `${firstName} ${lastName}`,
      });
    }
    await tx.update(schema.users).set({ ...input, updatedAt: new Date() }).where(eq(schema.users.id, user.id));
  });
  return c.json({ user: await loadUser(c, user.id) });
});

/** What the account may do with its names right now (shown under the name fields). */
/**
 * Who the signed-in person is in each NOHIVO application, for the band under the header of NOHIVO PRO and NOHIVO RIDE:
 * NOHIVO identifier, professional name and account status, driver's plate and account status.
 */
meRoutes.get("/identity", async (c) => {
  const user = requireUser(c);
  const db = c.var.db;
  const [[me], [pro], [ride]] = await Promise.all([
    db.execute(sql`SELECT member_id AS "memberId" FROM users WHERE id = ${user.id}`),
    db.execute(sql`SELECT pp.display_name AS "displayName", ${proAccountStatusSql} AS "accountStatus"
      FROM pro_profiles pp JOIN users u ON u.id = pp.user_id WHERE pp.user_id = ${user.id}`),
    db.execute(sql`SELECT co.plate, ${rideAccountStatusSql} AS "accountStatus"
      FROM couriers co JOIN users u ON u.id = co.user_id WHERE co.user_id = ${user.id}`),
  ]);
  return c.json({ memberId: (me as { memberId: string } | undefined)?.memberId ?? null, pro: pro ?? null, ride: ride ?? null });
});

meRoutes.get("/name-rules", async (c) => {
  const user = requireUser(c);
  const db = c.var.db;
  const [pro] = (await db.execute(sql`SELECT id FROM pro_profiles WHERE user_id = ${user.id}`)) as unknown as { id: string }[];
  const [company] = (await db.execute(sql`SELECT id FROM companies WHERE owner_id = ${user.id} ORDER BY created_at LIMIT 1`)) as unknown as { id: string }[];
  return c.json({
    rule: isProAccount(user.roles) ? "pro" : "user",
    user: await nameRule(db, user.id, user.roles, "user", user.id),
    pro: pro ? await nameRule(db, user.id, user.roles, "pro", pro.id) : null,
    company: company ? await nameRule(db, user.id, user.roles, "company", company.id) : null,
  });
});

/* ---------------- Profile photo (every account) and banner (professionals and companies) ---------------- */

meRoutes.post("/avatar", async (c) => {
  const user = requireUser(c);
  const { file, ext } = await readImage(c, MAX_AVATAR_BYTES);
  const key = `public/avatars/${user.id}/${randomToken(12)}.${ext}`;
  await putObject(c.env, c.var.db, key, file);
  const [previous] = await c.var.db.select({ avatarKey: schema.users.avatarKey }).from(schema.users).where(eq(schema.users.id, user.id));
  await c.var.db.update(schema.users).set({ avatarKey: key, updatedAt: new Date() }).where(eq(schema.users.id, user.id));
  if (previous?.avatarKey) await deleteObject(c.env, c.var.db, previous.avatarKey).catch(() => undefined);
  return c.json({ avatarKey: key }, 201);
});

meRoutes.delete("/avatar", async (c) => {
  const user = requireUser(c);
  const [previous] = await c.var.db.select({ avatarKey: schema.users.avatarKey }).from(schema.users).where(eq(schema.users.id, user.id));
  await c.var.db.update(schema.users).set({ avatarKey: null, updatedAt: new Date() }).where(eq(schema.users.id, user.id));
  if (previous?.avatarKey) await deleteObject(c.env, c.var.db, previous.avatarKey).catch(() => undefined);
  return c.json({ ok: true });
});

/** The banner belongs to the professional profile: simple user accounts have a profile photo only. */
async function ownProfileForBanner(c: Parameters<typeof requireUser>[0]) {
  const user = requireUser(c);
  if (!isProAccount(user.roles)) throw new ApiError(403, "banner_pro_only");
  const [profile] = await c.var.db
    .select({ id: schema.proProfiles.id, bannerKey: schema.proProfiles.bannerKey })
    .from(schema.proProfiles)
    .where(eq(schema.proProfiles.userId, user.id));
  if (!profile) throw new ApiError(422, "pro_profile_required");
  return profile;
}

meRoutes.post("/banner", async (c) => {
  const profile = await ownProfileForBanner(c);
  const { file, ext } = await readImage(c, MAX_BANNER_BYTES);
  const key = `public/banners/${profile.id}/${randomToken(12)}.${ext}`;
  await putObject(c.env, c.var.db, key, file);
  await c.var.db.update(schema.proProfiles).set({ bannerKey: key, updatedAt: new Date() }).where(eq(schema.proProfiles.id, profile.id));
  if (profile.bannerKey) await deleteObject(c.env, c.var.db, profile.bannerKey).catch(() => undefined);
  return c.json({ bannerKey: key }, 201);
});

meRoutes.delete("/banner", async (c) => {
  const profile = await ownProfileForBanner(c);
  await c.var.db.update(schema.proProfiles).set({ bannerKey: null, updatedAt: new Date() }).where(eq(schema.proProfiles.id, profile.id));
  if (profile.bannerKey) await deleteObject(c.env, c.var.db, profile.bannerKey).catch(() => undefined);
  return c.json({ ok: true });
});

meRoutes.get("/notifications", async (c) => {
  const user = requireUser(c);
  const rows = await c.var.db
    .select()
    .from(schema.notifications)
    .where(eq(schema.notifications.userId, user.id))
    .orderBy(desc(schema.notifications.createdAt))
    .limit(50);
  const [{ unread }] = (await c.var.db.execute(
    sql`SELECT count(*)::int AS unread FROM notifications WHERE user_id = ${user.id} AND read_at IS NULL`,
  )) as unknown as [{ unread: number }];
  return c.json({ notifications: rows, unread });
});

/** Light count for the badge on the phone's bottom bar. */
meRoutes.get("/notifications/unread", async (c) => {
  const user = requireUser(c);
  const [{ unread }] = (await c.var.db.execute(
    sql`SELECT count(*)::int AS unread FROM notifications WHERE user_id = ${user.id} AND read_at IS NULL`,
  )) as unknown as [{ unread: number }];
  return c.json({ unread });
});

meRoutes.post("/notifications/read", async (c) => {
  const user = requireUser(c);
  await c.var.db
    .update(schema.notifications)
    .set({ readAt: new Date() })
    .where(and(eq(schema.notifications.userId, user.id), isNull(schema.notifications.readAt)));
  return c.json({ ok: true });
});

/* ---------------- E-mail address change: confirmed by a code sent to the new address ---------------- */

const EMAIL_CHANGE = "change_email";

meRoutes.post("/email/request", async (c) => {
  const user = requireUser(c);
  const { email, password } = await parseBody(
    c,
    z.object({ email: z.string().trim().toLowerCase().email().max(254), password: z.string().min(1).max(200) }),
  );
  const db = c.var.db;
  const [row] = await db.select({ passwordHash: schema.users.passwordHash }).from(schema.users).where(eq(schema.users.id, user.id));
  if (!row || !(await verifyPassword(password, row.passwordHash))) throw new ApiError(422, "password_invalid");
  if (user.email && user.email.toLowerCase() === email) throw new ApiError(422, "email_unchanged");
  const taken = await db.execute(sql`SELECT 1 FROM users WHERE lower(email) = ${email} AND id <> ${user.id}`);
  if (taken.length) throw new ApiError(409, "email_taken");
  const recent = await db.execute(
    sql`SELECT 1 FROM verification_codes WHERE user_id = ${user.id} AND purpose = ${EMAIL_CHANGE} AND created_at > now() - interval '60 seconds'`,
  );
  if (recent.length) throw new ApiError(429, "too_many_requests");

  const code = randomDigits(6);
  await db.insert(schema.verificationCodes).values({
    userId: user.id,
    purpose: EMAIL_CHANGE,
    target: email,
    codeHash: await sha256Hex(`${user.id}:${EMAIL_CHANGE}:${code}`),
    expiresAt: new Date(Date.now() + 15 * 60_000),
  });
  const fr = user.language !== "en";
  const sent = await sendMail(c.env, {
    to: email,
    subject: fr ? "Votre code NOHIVO pour changer d'adresse e-mail" : "Your NOHIVO code to change your e-mail address",
    text: fr
      ? `Bonjour ${user.firstName},\n\nVotre code est : ${code}\nIl est valable 15 minutes.\n\nSi vous n'avez rien demandé, ignorez ce message.\n\nL'équipe NOHIVO`
      : `Hello ${user.firstName},\n\nYour code is: ${code}\nIt is valid for 15 minutes.\n\nIf you did not ask for it, ignore this message.\n\nThe NOHIVO team`,
  });
  if (!sent && c.env.APP_ENV !== "production") return c.json({ ok: true, devCode: code });
  if (!sent) throw new ApiError(500, "mail_unavailable");
  return c.json({ ok: true });
});

meRoutes.post("/email/confirm", async (c) => {
  const user = requireUser(c);
  const { code } = await parseBody(c, z.object({ code: z.string().trim().regex(/^\d{6}$/) }));
  const db = c.var.db;
  const [row] = await db
    .select()
    .from(schema.verificationCodes)
    .where(
      and(
        eq(schema.verificationCodes.userId, user.id),
        eq(schema.verificationCodes.purpose, EMAIL_CHANGE),
        isNull(schema.verificationCodes.usedAt),
        gt(schema.verificationCodes.expiresAt, new Date()),
      ),
    )
    .orderBy(desc(schema.verificationCodes.createdAt))
    .limit(1);
  if (!row || row.attempts >= 5) throw new ApiError(422, "code_invalid");
  if (row.codeHash !== (await sha256Hex(`${user.id}:${EMAIL_CHANGE}:${code}`))) {
    await db.update(schema.verificationCodes).set({ attempts: row.attempts + 1 }).where(eq(schema.verificationCodes.id, row.id));
    throw new ApiError(422, "code_invalid");
  }
  const taken = await db.execute(sql`SELECT 1 FROM users WHERE lower(email) = ${row.target} AND id <> ${user.id}`);
  if (taken.length) throw new ApiError(409, "email_taken");

  const previous = user.email;
  await db.update(schema.verificationCodes).set({ usedAt: new Date() }).where(eq(schema.verificationCodes.id, row.id));
  await db.update(schema.users).set({ email: row.target, emailVerifiedAt: new Date(), updatedAt: new Date() }).where(eq(schema.users.id, user.id));
  // The former address is told, so that a change made by someone else does not go unnoticed.
  if (previous) {
    const fr = user.language !== "en";
    await sendMail(c.env, {
      to: previous,
      subject: fr ? "Votre adresse e-mail NOHIVO a changé" : "Your NOHIVO e-mail address has changed",
      text: fr
        ? `Bonjour ${user.firstName},\n\nL'adresse e-mail de votre compte NOHIVO vient d'être changée. Si ce n'est pas vous, contactez-nous.\n\nL'équipe NOHIVO`
        : `Hello ${user.firstName},\n\nThe e-mail address of your NOHIVO account has just been changed. If this was not you, contact us.\n\nThe NOHIVO team`,
    }).catch(() => false);
  }
  return c.json({ user: await loadUser(c, user.id) });
});

/* ---------------- Password change (signed in) and account deletion by its owner ---------------- */

async function checkPassword(c: Parameters<typeof requireUser>[0], userId: string, password: string) {
  const [row] = await c.var.db.select({ passwordHash: schema.users.passwordHash }).from(schema.users).where(eq(schema.users.id, userId));
  if (!row || !(await verifyPassword(password, row.passwordHash))) throw new ApiError(422, "password_invalid");
}

/** New password, after the current one; the account's other sessions are closed. */
meRoutes.post("/password", async (c) => {
  const user = requireUser(c);
  const { current, next } = await parseBody(
    c,
    z.object({ current: z.string().min(1).max(200), next: z.string().min(8).max(200) }),
  );
  await checkPassword(c, user.id, current);
  if (current === next) throw new ApiError(422, "password_unchanged");
  const db = c.var.db;
  await db.update(schema.users).set({ passwordHash: await hashPassword(next), updatedAt: new Date() }).where(eq(schema.users.id, user.id));
  if (c.var.sessionId) {
    await db.execute(sql`DELETE FROM sessions WHERE user_id = ${user.id} AND id <> ${c.var.sessionId}`);
  } else {
    await db.execute(sql`DELETE FROM sessions WHERE user_id = ${user.id}`);
  }
  await audit(c, "user.password_changed", "user", user.id, {});
  if (user.email) {
    const fr = user.language !== "en";
    await sendMail(c.env, {
      to: user.email,
      subject: fr ? "Votre mot de passe NOHIVO a changé" : "Your NOHIVO password has changed",
      text: fr
        ? `Bonjour ${user.firstName},\n\nLe mot de passe de votre compte NOHIVO vient d'être changé. Si ce n'est pas vous, contactez-nous.\n\nL'équipe NOHIVO`
        : `Hello ${user.firstName},\n\nThe password of your NOHIVO account has just been changed. If this was not you, contact us.\n\nThe NOHIVO team`,
    }).catch(() => false);
  }
  return c.json({ ok: true });
});

/**
 * The owner deletes the account: member identifier retyped and password. Refused while money remains in
 * the wallet (or a withdrawal is pending) and for administrator accounts, which the administration removes.
 */
meRoutes.post("/delete", async (c) => {
  const user = requireUser(c);
  const { confirm, password } = await parseBody(
    c,
    z.object({ confirm: z.string().trim().max(12), password: z.string().min(1).max(200) }),
  );
  if (confirm.toUpperCase() !== user.memberId.toUpperCase()) throw new ApiError(422, "confirm_mismatch");
  await checkPassword(c, user.id, password);
  if (user.adminRole) throw new ApiError(422, "admin_self_delete");
  const db = c.var.db;
  const money = await db.execute(sql`
    SELECT 1 FROM wallets w WHERE w.user_id = ${user.id}
      AND (w.balance_minor > 0 OR EXISTS (SELECT 1 FROM withdrawals x WHERE x.wallet_id = w.id AND x.status = 'pending'))
    LIMIT 1`);
  if (money.length) throw new ApiError(422, "wallet_not_empty");
  await eraseAccount(db, user.id, user.id);
  await audit(c, "user.deleted_by_owner", "user", user.id, { memberId: user.memberId });
  await destroySession(c);
  return c.json({ ok: true });
});

/* ---------------- Phone number confirmed by SMS code (OTP) ---------------- */

const VERIFY_PHONE = "verify_phone";

/** Phone of the account and whether SMS codes can be sent from this installation. */
meRoutes.get("/phone", async (c) => {
  const user = requireUser(c);
  const [row] = await c.var.db
    .select({ phone: schema.users.phone, verifiedAt: schema.users.phoneVerifiedAt })
    .from(schema.users)
    .where(eq(schema.users.id, user.id));
  const smsAvailable = !!smsProvider(c.env);
  // Outside production, codes come back in the response: the flow can be tried without an SMS provider.
  return c.json({ phone: row?.phone ?? null, verified: !!row?.verifiedAt, smsAvailable, canVerify: smsAvailable || c.env.APP_ENV !== "production" });
});

/** Sends a 6-digit code by SMS to the given number: at most one a minute and five an hour. */
meRoutes.post("/phone/verify/request", async (c) => {
  const user = requireUser(c);
  const { phone } = await parseBody(c, z.object({ phone: z.string().trim().transform((v) => v.replace(/[\s.-]/g, "")).pipe(z.string().regex(/^\+[1-9]\d{6,14}$/)) }));
  const db = c.var.db;
  const taken = await db.execute(sql`SELECT 1 FROM users WHERE phone = ${phone} AND id <> ${user.id}`);
  if (taken.length) throw new ApiError(409, "phone_taken");
  const [recent] = await db.execute<{ lastMinute: number; lastHour: number }>(sql`
    SELECT count(*) FILTER (WHERE created_at > now() - interval '60 seconds')::int AS "lastMinute", count(*)::int AS "lastHour"
    FROM verification_codes WHERE user_id = ${user.id} AND purpose = ${VERIFY_PHONE} AND created_at > now() - interval '1 hour'`);
  if (Number(recent?.lastMinute ?? 0) > 0 || Number(recent?.lastHour ?? 0) >= 5) throw new ApiError(429, "too_many_requests");

  const code = randomDigits(6);
  const [row] = await db
    .insert(schema.verificationCodes)
    .values({ userId: user.id, purpose: VERIFY_PHONE, target: phone, codeHash: await sha256Hex(`${user.id}:${code}`), expiresAt: new Date(Date.now() + 10 * 60_000) })
    .returning({ id: schema.verificationCodes.id });
  const fr = user.language !== "en";
  const sent = await sendSms(c.env, phone, fr ? `${code} est votre code NOHIVO. Valable 10 minutes.` : `${code} is your NOHIVO code. Valid for 10 minutes.`);
  if (sent) return c.json({ ok: true, sent: true });
  // Outside production the code comes back so that the flow can be tested without an SMS provider.
  if (c.env.APP_ENV !== "production") return c.json({ ok: true, sent: false, devCode: code });
  await db.delete(schema.verificationCodes).where(eq(schema.verificationCodes.id, row.id));
  throw new ApiError(503, smsProvider(c.env) ? "sms_failed" : "sms_unavailable");
});

/** Confirms the code: the number becomes the account's login phone, marked as verified. */
meRoutes.post("/phone/verify/complete", async (c) => {
  const user = requireUser(c);
  const { code } = await parseBody(c, z.object({ code: z.string().trim().regex(/^\d{6}$/) }));
  const db = c.var.db;
  const [row] = await db
    .select()
    .from(schema.verificationCodes)
    .where(and(eq(schema.verificationCodes.userId, user.id), eq(schema.verificationCodes.purpose, VERIFY_PHONE), isNull(schema.verificationCodes.usedAt), gt(schema.verificationCodes.expiresAt, new Date())))
    .orderBy(desc(schema.verificationCodes.createdAt))
    .limit(1);
  if (!row || row.attempts >= 5) throw new ApiError(422, "code_invalid");
  if (row.codeHash !== (await sha256Hex(`${user.id}:${code}`))) {
    await db.update(schema.verificationCodes).set({ attempts: row.attempts + 1 }).where(eq(schema.verificationCodes.id, row.id));
    throw new ApiError(422, "code_invalid");
  }
  await db.update(schema.verificationCodes).set({ usedAt: new Date() }).where(eq(schema.verificationCodes.id, row.id));
  try {
    await db.update(schema.users).set({ phone: row.target, phoneVerifiedAt: new Date(), updatedAt: new Date() }).where(eq(schema.users.id, user.id));
  } catch (e) {
    if ((e as { code?: string }).code === "23505") throw new ApiError(409, "phone_taken");
    throw e;
  }
  await audit(c, "user.phone_verified", "user", user.id);
  return c.json({ ok: true, phone: row.target, verified: true });
});
