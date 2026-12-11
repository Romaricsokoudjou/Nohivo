import { sql } from "drizzle-orm";
import { HTTPException } from "hono/http-exception";
import type { Database } from "../db/client";

/**
 * Limits on name changes.
 *
 * - Simple user: at most 3 name changes over 30 rolling days.
 * - Professional or company account: after the name is first entered, one correction is allowed;
 *   after that, at most one change every 30 days. The rule covers every name of the account
 *   (personal name, name shown to clients, company name).
 * - "Reset" by the administration (users.name_change_reset_at): earlier changes no longer count,
 *   so the account can change its name again at once.
 *
 * Only real changes count: saving the same name again is free.
 */
export type NameSubject = "user" | "pro" | "company";

export const USER_MAX_CHANGES = 3;
export const PRO_FREE_CORRECTIONS = 1;
export const NAME_WINDOW_DAYS = 30;
const WINDOW_MS = NAME_WINDOW_DAYS * 24 * 60 * 60 * 1000;

export interface NameRule {
  /** Which rule applies: "user" (3 per 30 days) or "pro" (one correction, then every 30 days). */
  rule: "user" | "pro";
  canChange: boolean;
  /** Changes still possible now (user: in the 30-day window; pro: free corrections left, or 1 once 30 days have passed). */
  remaining: number;
  /** When the next change becomes possible, if none is possible now. */
  nextAllowedAt: string | null;
}

type Exec = Pick<Database, "execute">;

/** Professional and company accounts follow the professional rule. */
export function isProAccount(roles: string[] | null | undefined) {
  return !!roles && (roles.includes("pro") || roles.includes("company_member"));
}

export async function nameRule(db: Exec, userId: string, roles: string[], subject: NameSubject, subjectId: string): Promise<NameRule> {
  const rows = (await db.execute(sql`
    SELECT nc.changed_at AS "changedAt" FROM name_changes nc
    WHERE nc.subject = ${subject} AND nc.subject_id = ${subjectId}
      AND nc.changed_at > coalesce((SELECT name_change_reset_at FROM users WHERE id = ${userId}), '-infinity'::timestamptz)
    ORDER BY nc.changed_at DESC LIMIT 20`)) as unknown as { changedAt: string | Date }[];
  const dates = rows.map((r) => new Date(r.changedAt).getTime());
  const now = Date.now();

  if (!isProAccount(roles)) {
    const recent = dates.filter((d) => now - d < WINDOW_MS);
    if (recent.length < USER_MAX_CHANGES) return { rule: "user", canChange: true, remaining: USER_MAX_CHANGES - recent.length, nextAllowedAt: null };
    // The change that has to leave the window before a new one is allowed.
    const next = new Date(recent[USER_MAX_CHANGES - 1] + WINDOW_MS).toISOString();
    return { rule: "user", canChange: false, remaining: 0, nextAllowedAt: next };
  }

  if (dates.length < PRO_FREE_CORRECTIONS) return { rule: "pro", canChange: true, remaining: PRO_FREE_CORRECTIONS - dates.length, nextAllowedAt: null };
  const next = dates[0] + WINDOW_MS;
  if (now >= next) return { rule: "pro", canChange: true, remaining: 1, nextAllowedAt: null };
  return { rule: "pro", canChange: false, remaining: 0, nextAllowedAt: new Date(next).toISOString() };
}

/**
 * Checks that the name may change now, and records the change. Call inside a transaction,
 * after lockNameChanges, so two saves at the same moment cannot both pass.
 */
export async function applyNameChange(
  db: Exec,
  input: { userId: string; roles: string[]; subject: NameSubject; subjectId: string; oldName: string; newName: string },
) {
  const rule = await nameRule(db, input.userId, input.roles, input.subject, input.subjectId);
  if (!rule.canChange) {
    const error = rule.rule === "user" ? "name_change_limit" : "name_change_locked";
    throw new HTTPException(422, { res: Response.json({ error, nextAllowedAt: rule.nextAllowedAt }, { status: 422 }) });
  }
  await db.execute(sql`INSERT INTO name_changes (user_id, subject, subject_id, old_name, new_name)
    VALUES (${input.userId}, ${input.subject}, ${input.subjectId}, ${input.oldName.slice(0, 200)}, ${input.newName.slice(0, 200)})`);
}

/** Serialises the name changes of one account (row lock on the user until the end of the transaction). */
export async function lockNameChanges(db: Exec, userId: string) {
  await db.execute(sql`SELECT 1 FROM users WHERE id = ${userId} FOR UPDATE`);
}
