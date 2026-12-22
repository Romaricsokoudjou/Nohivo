import { Hono, type Context } from "hono";
import { sql, type SQL } from "drizzle-orm";
import { z } from "zod";
import type { AppEnv } from "../env";
import type { Database } from "../db/client";
import { ApiError, parseBody, parseQuery } from "../lib/http";
import { requirePermission, requireUser } from "../lib/session";
import { notify } from "../lib/notify";
import { audit } from "../lib/audit";
import { getSetting } from "../lib/money";
import { move, platformWalletId, walletId } from "../lib/wallet";

/**
 * Reports and surprise bonuses for professionals (NOHIVO PRO) and home staff (NOHIVO HOME SERVICES), on the same rules
 * as drivers and riders:
 * - From the second report made by clients (reports classed unfounded aside), the account is shown in red to the
 *   administration with its reports. Nothing happens to the person automatically: the administrator decides
 *   (ask for an explanation, warn by phone, suspend 30 days, take out of service, pass the file to the police, or close).
 *   A phone warning and a referral to the police are only recorded in the file; nothing is sent to anyone.
 * - With at least the threshold of positive ratings (4 or 5 stars) in a month, the administrator can pay a surprise bonus
 *   from the NOHIVO wallet. The threshold is the one set for drivers.
 * Mounted under /cases (the person) and /admin/cases (the administration).
 */
export const caseRoutes = new Hono<AppEnv>();
export const caseAdminRoutes = new Hono<AppEnv>();
type Ctx = Context<AppEnv>;

export const CASE_SUBJECTS = ["pro", "care"] as const;
type Subject = (typeof CASE_SUBJECTS)[number];
const REPORTS_BEFORE_ALERT = 2;
const SUSPENSION_DAYS = 30;
const BONUS_THRESHOLD_KEY = "monthly_bonus_threshold";
const DEFAULT_BONUS_THRESHOLD = 150;
const LABEL: Record<Subject, string> = { pro: "NOHIVO WORKERS", care: "NOHIVO HOME SERVICES" };
const HOME: Record<Subject, string> = { pro: "/pro", care: "/pro/home-services" };

/** Reports made by clients against a professional (alias pp): reports on the profile and complaints on its jobs. */
const proReportsSql = sql`(
  SELECT r.id, 'report' AS source, r.reason, r.details AS description, r.status::text AS status, r.created_at
  FROM reports r WHERE r.entity_type = 'pro' AND r.entity_id = pp.id
  UNION ALL
  SELECT d.id, 'dispute', d.reason, d.description, d.status::text, d.created_at
  FROM disputes d JOIN bookings b ON b.id = d.booking_id WHERE b.pro_id = pp.id AND d.opened_by = b.client_id)`;
/** Reports made by clients against a member of the home staff (alias ca). */
const careReportsSql = sql`(
  SELECT i.id, 'care' AS source, i.kind AS reason, i.description, i.status, i.created_at
  FROM care_incidents i WHERE i.candidate_id = ca.id AND i.source = 'client')`;
const UNFOUNDED = sql`('dismissed', 'rejected')`;

function reportsSql(s: Subject): SQL {
  return s === "pro" ? proReportsSql : careReportsSql;
}
function alias(s: Subject): SQL {
  return s === "pro" ? sql`pp` : sql`ca`;
}
/** Reports that count for the alert: not classed unfounded, since the last closing decision. */
function inAlertSql(s: Subject): SQL {
  return sql`(SELECT count(*) FROM ${reportsSql(s)} x WHERE x.status NOT IN ${UNFOUNDED}
    AND x.created_at > coalesce(${alias(s)}.complaints_counted_from, '-infinity'::timestamptz))::int`;
}
const FROM: Record<Subject, SQL> = {
  pro: sql`pro_profiles pp JOIN users u ON u.id = pp.user_id JOIN cities ci ON ci.id = pp.city_id JOIN countries cn ON cn.code = pp.country_code`,
  care: sql`care_candidates ca JOIN users u ON u.id = ca.user_id JOIN cities ci ON ci.id = ca.city_id JOIN countries cn ON cn.code = ci.country_code`,
};
const NAME: Record<Subject, SQL> = {
  pro: sql`coalesce(nullif(pp.display_name, ''), u.first_name || ' ' || u.last_name)`,
  care: sql`u.first_name || ' ' || u.last_name`,
};
/** State of the account in words the administration uses. */
const STATE: Record<Subject, SQL> = {
  pro: sql`CASE WHEN pp.suspended_until = 'infinity' THEN 'disabled' WHEN pp.suspended_until > now() THEN 'suspended' ELSE u.status::text END`,
  care: sql`CASE WHEN ca.status = 'suspended' AND ca.suspended_until IS NULL THEN 'disabled' ELSE ca.status END`,
};

function subjectParam(c: Ctx): { subject: Subject; id: string } {
  const subject = c.req.param("subject") as Subject;
  const id = c.req.param("id") ?? "";
  if (!CASE_SUBJECTS.includes(subject) || !z.string().uuid().safeParse(id).success) throw new ApiError(404, "case_not_found");
  return { subject, id };
}

/** Tells the administrators who handle reports that an account has just been put on alert (from the second report). */
export async function alertAdminsOfReports(db: Database, subject: Subject, id: string): Promise<void> {
  const [row] = (await db.execute(sql`SELECT ${inAlertSql(subject)} AS n, ${NAME[subject]} AS name
    FROM ${FROM[subject]} WHERE ${alias(subject)}.id = ${id}`)) as unknown as { n: number; name: string }[];
  if (!row || row.n < REPORTS_BEFORE_ALERT) return;
  const admins = (await db.execute(sql`SELECT DISTINCT u.id FROM users u JOIN admin_role_permissions p ON p.role_id = u.admin_role_id
    WHERE p.permission = 'disputes.manage' AND u.status = 'active'`)) as unknown as { id: string }[];
  for (const a of admins) {
    await notify(db, a.id, "case.flagged", { fr: `${LABEL[subject]} : signalé ${row.n} fois`, en: `${LABEL[subject]}: reported ${row.n} times` },
      { fr: `${row.name} : compte en rouge, à examiner.`, en: `${row.name}: account flagged, to review.` }, "/admin/comptes-signales");
  }
}

/** Ends 30-day suspensions of home staff whose time is over (the professionals' end by itself, it is a date). */
export async function liftDueSuspensions(db: Database): Promise<void> {
  await db.execute(sql`UPDATE care_candidates SET status = 'validated', suspended_until = NULL, status_reason = NULL, updated_at = now()
    WHERE status = 'suspended' AND suspended_until IS NOT NULL AND suspended_until <= now()`);
  await db.execute(sql`UPDATE couriers SET ride_status = 'active', suspended_until = NULL, status_reason = NULL, status_changed_at = now(), updated_at = now()
    WHERE ride_status = 'suspended' AND suspended_until IS NOT NULL AND suspended_until <= now()`);
}

/* ------------------------------------------------------------------ */
/* The professional or the member of the home staff                    */
/* ------------------------------------------------------------------ */

/** Explanation asked by NOHIVO, and the end of a suspension if any. */
caseRoutes.get("/:subject/me", async (c) => {
  const user = requireUser(c);
  const subject = c.req.param("subject") as Subject;
  if (!CASE_SUBJECTS.includes(subject)) throw new ApiError(404, "case_not_found");
  const table = subject === "pro" ? sql`pro_profiles` : sql`care_candidates`;
  const [row] = await c.var.db.execute(sql`SELECT explanation_request AS "explanationRequest", explanation_requested_at AS "explanationRequestedAt",
      explanation_reply AS "explanationReply", explanation_replied_at AS "explanationRepliedAt",
      CASE WHEN suspended_until = 'infinity' THEN NULL ELSE suspended_until END AS "suspendedUntil"
    FROM ${table} WHERE user_id = ${user.id}`);
  return c.json({ case: row ?? null });
});

caseRoutes.post("/:subject/me/explanation", async (c) => {
  const user = requireUser(c);
  const subject = c.req.param("subject") as Subject;
  if (!CASE_SUBJECTS.includes(subject)) throw new ApiError(404, "case_not_found");
  const { text } = await parseBody(c, z.object({ text: z.string().trim().min(10).max(4000) }));
  const table = subject === "pro" ? sql`pro_profiles` : sql`care_candidates`;
  const rows = await c.var.db.execute(sql`UPDATE ${table} SET explanation_reply = ${text}, explanation_replied_at = now(), updated_at = now()
    WHERE user_id = ${user.id} AND explanation_request IS NOT NULL AND explanation_reply IS NULL RETURNING id`);
  const row = rows[0] as { id: string } | undefined;
  if (!row) throw new ApiError(409, "explanation_not_requested");
  await audit(c, `${subject}.explanation_sent`, subject === "pro" ? "pro_profile" : "care_candidate", row.id);
  return c.json({ ok: true });
});

/* ------------------------------------------------------------------ */
/* Administration                                                      */
/* ------------------------------------------------------------------ */

/** Accounts on alert (in red) of both apps, the most reported first. */
caseAdminRoutes.get("/", async (c) => {
  requirePermission(c, "disputes.manage");
  const db = c.var.db;
  const list = async (s: Subject) => db.execute(sql`SELECT ${alias(s)}.id, ${s}::text AS subject, ${NAME[s]} AS name, u.member_id AS "memberId", u.phone,
      ci.name AS city, ${STATE[s]} AS state, ${inAlertSql(s)} AS reports,
      ${alias(s)}.explanation_request IS NOT NULL AND ${alias(s)}.explanation_reply IS NULL AS "awaitingExplanation"
    FROM ${FROM[s]} WHERE ${inAlertSql(s)} >= ${REPORTS_BEFORE_ALERT}`);
  const [pros, care] = await Promise.all([list("pro"), list("care")]);
  const accounts = [...(pros as unknown as { reports: number }[]), ...(care as unknown as { reports: number }[])].sort((a, b) => b.reports - a.reports);
  return c.json({ accounts, threshold: REPORTS_BEFORE_ALERT });
});

/* ---------------- Surprise bonus of the month ---------------- */

/** Positive ratings of the month, per account: reviews of the professional's jobs, or of the placements of the home staff. */
function positiveSql(s: Subject, month: string): SQL {
  const from = sql`${month + "-01"}::date`;
  return s === "pro"
    ? sql`(SELECT count(*) FROM reviews rv WHERE rv.pro_id = pp.id AND rv.rating >= 4 AND NOT rv.hidden
        AND rv.created_at >= ${from} AND rv.created_at < (${from} + interval '1 month'))::int`
    : sql`(SELECT count(*) FROM care_reviews rv JOIN care_placements pl ON pl.id = rv.placement_id WHERE pl.candidate_id = ca.id AND rv.rating >= 4
        AND rv.created_at >= ${from} AND rv.created_at < (${from} + interval '1 month'))::int`;
}

caseAdminRoutes.get("/bonuses/:subject", async (c) => {
  requirePermission(c, "finance.read");
  const s = c.req.param("subject") as Subject;
  if (!CASE_SUBJECTS.includes(s)) throw new ApiError(404, "case_not_found");
  const { month } = parseQuery(c, z.object({ month: z.string().regex(/^\d{4}-\d{2}$/).optional() }));
  const m = month ?? new Date().toISOString().slice(0, 7);
  const threshold = await getSetting<number>(c.var.db, BONUS_THRESHOLD_KEY, DEFAULT_BONUS_THRESHOLD);
  const rows = await c.var.db.execute(sql`SELECT * FROM (
      SELECT ${alias(s)}.id, ${NAME[s]} AS name, u.member_id AS "memberId", ci.name AS city, cn.currency_code AS currency,
             ${positiveSql(s, m)} AS positive,
             b.amount_minor::float8 AS "paidMinor", b.currency_code AS "paidCurrency", b.created_at AS "paidAt"
      FROM ${FROM[s]} LEFT JOIN partner_monthly_bonuses b ON b.subject = ${s} AND b.subject_id = ${alias(s)}.id AND b.month = ${m + "-01"}::date
    ) t WHERE t.positive >= ${threshold} ORDER BY t.positive DESC`);
  return c.json({ month: m, threshold, accounts: rows });
});

/** Pays the surprise bonus of a month from the NOHIVO wallet to the person's wallet. Once per account and month. */
caseAdminRoutes.post("/bonuses/:subject", async (c) => {
  const actor = requirePermission(c, "finance.manage");
  const s = c.req.param("subject") as Subject;
  if (!CASE_SUBJECTS.includes(s)) throw new ApiError(404, "case_not_found");
  const input = await parseBody(c, z.object({
    id: z.string().uuid(),
    month: z.string().regex(/^\d{4}-\d{2}$/),
    amountMinor: z.number().int().positive().max(1e12),
    currency: z.string().length(3).toUpperCase(),
  }));
  const db = c.var.db;
  const threshold = await getSetting<number>(db, BONUS_THRESHOLD_KEY, DEFAULT_BONUS_THRESHOLD);
  const [acc] = (await db.execute(sql`SELECT u.id AS "userId", ${positiveSql(s, input.month)} AS positive
    FROM ${FROM[s]} WHERE ${alias(s)}.id = ${input.id}`)) as unknown as { userId: string; positive: number }[];
  if (!acc) throw new ApiError(404, "case_not_found");
  if (acc.positive < threshold) throw new ApiError(409, "bonus_not_reached");
  await db.transaction(async (tx) => {
    const ins = await tx.execute(sql`INSERT INTO partner_monthly_bonuses (subject, subject_id, month, positive_ratings, amount_minor, currency_code, awarded_by)
      VALUES (${s}, ${input.id}, ${input.month + "-01"}::date, ${acc.positive}, ${input.amountMinor}, ${input.currency}, ${actor.id})
      ON CONFLICT (subject, subject_id, month) DO NOTHING RETURNING id`);
    if (!ins.length) throw new ApiError(409, "bonus_already_paid");
    const exists = await tx.execute(sql`SELECT 1 FROM wallets WHERE owner = 'platform' AND currency_code = ${input.currency}`);
    if (!exists.length) throw new ApiError(409, "insufficient_funds");
    const note = `Prime surprise ${input.month}`;
    await move(tx, await platformWalletId(tx, input.currency), -input.amountMinor, "performance_reward", { actorId: actor.id, counterpartyId: acc.userId, note });
    await move(tx, await walletId(tx, acc.userId, input.currency), input.amountMinor, "performance_reward", { actorId: actor.id, note });
  });
  await notify(db, acc.userId, "case.bonus", { fr: "Prime surprise NOHIVO", en: "NOHIVO surprise bonus" },
    { fr: "Merci pour vos excellentes notes ce mois-ci : une prime vient d'être versée sur votre portefeuille.", en: "Thank you for your excellent ratings this month: a bonus was paid to your wallet." }, "/portefeuille");
  await audit(c, `${s}.bonus_paid`, s === "pro" ? "pro_profile" : "care_candidate", input.id, input);
  return c.json({ ok: true });
});

/** File of one account: its reports, the explanation and the decisions already taken. */
caseAdminRoutes.get("/:subject/:id", async (c) => {
  requirePermission(c, "disputes.manage");
  const { subject: s, id } = subjectParam(c);
  const db = c.var.db;
  const [account] = await db.execute(sql`SELECT ${alias(s)}.id, ${NAME[s]} AS name, u.member_id AS "memberId", u.phone, u.email, ci.name AS city,
      ${STATE[s]} AS state, ${inAlertSql(s)} AS "reportsInAlert", ${REPORTS_BEFORE_ALERT}::int AS threshold,
      CASE WHEN ${alias(s)}.suspended_until = 'infinity' THEN NULL ELSE ${alias(s)}.suspended_until END AS "suspendedUntil",
      ${alias(s)}.explanation_request AS "explanationRequest", ${alias(s)}.explanation_requested_at AS "explanationRequestedAt",
      ${alias(s)}.explanation_reply AS "explanationReply", ${alias(s)}.explanation_replied_at AS "explanationRepliedAt"
    FROM ${FROM[s]} WHERE ${alias(s)}.id = ${id}`);
  if (!account) throw new ApiError(404, "case_not_found");
  const reports = await db.execute(sql`SELECT x.id, x.source, x.reason, x.description, x.status, x.created_at AS "createdAt",
      x.status NOT IN ${UNFOUNDED} AND x.created_at > coalesce(${alias(s)}.complaints_counted_from, '-infinity'::timestamptz) AS "inAlert"
    FROM ${FROM[s]} CROSS JOIN LATERAL ${reportsSql(s)} x WHERE ${alias(s)}.id = ${id} ORDER BY x.created_at DESC LIMIT 30`);
  const history = await db.execute(sql`SELECT a.action, a.created_at AS "createdAt", a.details, coalesce(u.first_name || ' ' || u.last_name, '') AS actor
    FROM audit_logs a LEFT JOIN users u ON u.id = a.actor_id
    WHERE a.entity_type = ${s === "pro" ? "pro_profile" : "care_candidate"} AND a.entity_id = ${id} AND a.action LIKE ${s + ".case_%"}
    ORDER BY a.created_at DESC LIMIT 30`);
  return c.json({ account, reports, history });
});

const CASE_TITLES = {
  explain: { fr: "Demande d'explication de NOHIVO", en: "NOHIVO asks for an explanation" },
  suspend: { fr: `Compte suspendu ${SUSPENSION_DAYS} jours`, en: `Account suspended for ${SUSPENSION_DAYS} days` },
  disable: { fr: "Compte mis hors service", en: "Account taken out of service" },
} as const;

/**
 * Decision of the administrator on an account on alert, recorded in its history. Only "explain", "suspend" and "disable"
 * reach the person; "suspend", "disable" and "close" end the alert. Lifting a suspension is done from the account itself.
 */
caseAdminRoutes.post("/:subject/:id", async (c) => {
  const actor = requirePermission(c, "disputes.manage");
  const { subject: s, id } = subjectParam(c);
  const { action, note } = await parseBody(c, z.object({
    action: z.enum(["explain", "warn_call", "suspend", "disable", "police", "close", "reactivate"]),
    note: z.string().trim().max(2000).optional(),
  }));
  if (action !== "close" && action !== "reactivate" && !note) throw new ApiError(422, "reason_required");
  const ask = action === "explain" || action === "suspend" || action === "disable";
  const ends = action === "suspend" || action === "disable" || action === "close";
  const explanation = ask ? sql`explanation_request = ${note!}, explanation_requested_at = now(), explanation_reply = NULL, explanation_replied_at = NULL,` : sql``;
  const reset = ends ? sql`complaints_counted_from = now(),` : sql``;
  let status = sql``;
  if (s === "pro") {
    if (action === "suspend") status = sql`suspended_until = now() + make_interval(days => ${SUSPENSION_DAYS}), case_reason = ${note!},`;
    if (action === "disable") status = sql`suspended_until = 'infinity', case_reason = ${note!},`;
    if (action === "reactivate") status = sql`suspended_until = NULL, case_reason = NULL,`;
  } else {
    if (action === "suspend") status = sql`status = 'suspended', suspended_until = now() + make_interval(days => ${SUSPENSION_DAYS}), status_reason = ${note!}, suspended_at = now(), suspended_by = ${actor.id},`;
    if (action === "disable") status = sql`status = 'suspended', suspended_until = NULL, status_reason = ${note!}, suspended_at = now(), suspended_by = ${actor.id},`;
    if (action === "reactivate") status = sql`status = 'validated', suspended_until = NULL, status_reason = NULL,`;
  }
  const table = s === "pro" ? sql`pro_profiles` : sql`care_candidates`;
  const guard = s === "care" && action === "suspend" ? sql`AND status = 'validated'`
    : s === "care" && action === "reactivate" ? sql`AND status = 'suspended' AND validated_at IS NOT NULL` : sql``;
  const rows = await c.var.db.execute(sql`UPDATE ${table} SET ${status} ${explanation} ${reset} updated_at = now()
    WHERE id = ${id} ${guard} RETURNING user_id AS "userId", suspended_until AS "suspendedUntil"`);
  const row = rows[0] as { userId: string; suspendedUntil: string | null } | undefined;
  if (!row) throw new ApiError(409, "case_status_unchanged");
  await audit(c, `${s}.case_${action}`, s === "pro" ? "pro_profile" : "care_candidate", id, { reason: note ?? null });
  if (action === "explain" || action === "suspend" || action === "disable") {
    await notify(c.var.db, row.userId, `case.${action}`, CASE_TITLES[action],
      { fr: `${note} Répondez depuis ${LABEL[s]}.`, en: `${note} Reply from ${LABEL[s]}.` }, HOME[s]);
  } else if (action === "reactivate") {
    await notify(c.var.db, row.userId, "case.reactivate", { fr: "Votre compte est réactivé", en: "Your account is active again" }, null, HOME[s]);
  }
  return c.json({ ok: true, suspendedUntil: action === "suspend" ? row.suspendedUntil : null });
});

