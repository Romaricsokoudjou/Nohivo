import type { Context } from "hono";
import { and, desc, eq, gt, isNull, sql } from "drizzle-orm";
import type { AppEnv } from "../env";
import { schema } from "../db/client";
import { ApiError } from "./http";
import { randomDigits, sha256Hex } from "./crypto";
import { sendMail } from "./mailer";

const PURPOSE = "confirm_payout";

type PayoutUser = { id: string; email: string | null; firstName: string; language: string };

/** Fingerprint of bank or Mobile Money details: the same account always gives the same value, whatever the spacing or case. */
async function fingerprint(userId: string, details: Record<string, string | null | undefined>) {
  const canonical = Object.keys(details)
    .sort()
    .map((k) => [k, (details[k] ?? "").toLowerCase().replace(/[\s\-.]/g, "")] as const)
    .filter(([, v]) => v)
    .map(([k, v]) => `${k}=${v}`)
    .join("|");
  return sha256Hex(`${userId}:payout:${canonical}`);
}

/** Result when the details still need their e-mail code: the code has just been sent (or is still valid). */
export interface PayoutCodePending {
  codeRequired: true;
  sent: boolean;
  email: string;
  devCode?: string;
}

/**
 * Bank or Mobile Money details are saved only once confirmed by a 6-digit code sent by e-mail.
 * - Details already confirmed by this person: nothing to do (returns null).
 * - No code given: a code is sent (at most one a minute, five an hour) and the pending answer is returned.
 * - A code given: it is checked (five tries at most) and the details count as confirmed from then on.
 */
export async function confirmPayoutDetails(
  c: Context<AppEnv>,
  user: PayoutUser,
  details: Record<string, string | null | undefined>,
  code: string | undefined,
): Promise<PayoutCodePending | null> {
  const db = c.var.db;
  const target = await fingerprint(user.id, details);
  const done = await db.execute(sql`SELECT 1 FROM verification_codes
    WHERE user_id = ${user.id} AND purpose = ${PURPOSE} AND target = ${target} AND used_at IS NOT NULL LIMIT 1`);
  if (done.length) return null;
  if (!user.email) throw new ApiError(422, "email_required_for_payout");

  if (code) {
    const [row] = await db
      .select()
      .from(schema.verificationCodes)
      .where(and(
        eq(schema.verificationCodes.userId, user.id),
        eq(schema.verificationCodes.purpose, PURPOSE),
        eq(schema.verificationCodes.target, target),
        isNull(schema.verificationCodes.usedAt),
        gt(schema.verificationCodes.expiresAt, new Date()),
      ))
      .orderBy(desc(schema.verificationCodes.createdAt))
      .limit(1);
    if (!row || row.attempts >= 5) throw new ApiError(422, "code_invalid");
    if (row.codeHash !== (await sha256Hex(`${user.id}:${code}`))) {
      await db.update(schema.verificationCodes).set({ attempts: row.attempts + 1 }).where(eq(schema.verificationCodes.id, row.id));
      throw new ApiError(422, "code_invalid");
    }
    await db.update(schema.verificationCodes).set({ usedAt: new Date() }).where(eq(schema.verificationCodes.id, row.id));
    return null;
  }

  const [recent] = await db.execute<{ lastMinute: number; lastHour: number }>(sql`
    SELECT count(*) FILTER (WHERE created_at > now() - interval '60 seconds')::int AS "lastMinute", count(*)::int AS "lastHour"
    FROM verification_codes WHERE user_id = ${user.id} AND purpose = ${PURPOSE} AND created_at > now() - interval '1 hour'`);
  // A code sent less than a minute ago for the same details still works: no new mail.
  if (Number(recent?.lastMinute ?? 0) > 0) {
    const same = await db.execute(sql`SELECT 1 FROM verification_codes WHERE user_id = ${user.id} AND purpose = ${PURPOSE}
      AND target = ${target} AND used_at IS NULL AND created_at > now() - interval '60 seconds' LIMIT 1`);
    if (same.length) return { codeRequired: true, sent: true, email: user.email };
    throw new ApiError(429, "too_many_requests");
  }
  if (Number(recent?.lastHour ?? 0) >= 5) throw new ApiError(429, "too_many_requests");

  const newCode = randomDigits(6);
  await db.insert(schema.verificationCodes).values({
    userId: user.id,
    purpose: PURPOSE,
    target,
    codeHash: await sha256Hex(`${user.id}:${newCode}`),
    expiresAt: new Date(Date.now() + 15 * 60_000),
  });
  const fr = user.language !== "en";
  let sent = false;
  try {
    sent = await sendMail(c.env, {
      to: user.email,
      subject: fr ? `${newCode} : confirmez vos coordonnées de paiement NOHIVO` : `${newCode}: confirm your NOHIVO payment details`,
      text: fr
        ? `Bonjour ${user.firstName},\n\nQuelqu'un vient de renseigner des coordonnées bancaires ou Mobile Money sur votre compte NOHIVO.\nVotre code de confirmation est : ${newCode}\nIl est valable 15 minutes.\n\nSi ce n'est pas vous, ne communiquez ce code à personne et changez votre mot de passe.\n\nL'équipe NOHIVO`
        : `Hello ${user.firstName},\n\nBank or Mobile Money details were just entered on your NOHIVO account.\nYour confirmation code is: ${newCode}\nIt is valid for 15 minutes.\n\nIf this was not you, do not share this code and change your password.\n\nThe NOHIVO team`,
    });
  } catch {
    sent = false;
  }
  if (!sent && c.env.APP_ENV !== "production") return { codeRequired: true, sent: false, email: user.email, devCode: newCode };
  if (!sent) throw new ApiError(500, "mail_unavailable");
  return { codeRequired: true, sent: true, email: user.email };
}
