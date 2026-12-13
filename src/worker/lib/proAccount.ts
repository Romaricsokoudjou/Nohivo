import { sql, type SQL } from "drizzle-orm";
import type { Database as Db } from "../db/client";
import { BUSINESS_KINDS } from "./proFile";

/**
 * The eight states of a professional account, as shown in NOHIVO PRO and NOHIVO ADMIN.
 * They are derived from the verification status of the profile and the status of the user account,
 * so no state can contradict another.
 */
export const PRO_ACCOUNT_STATUSES = [
  "incomplete", // 1. Inscription incomplète
  "documents_submitted", // 2. Documents soumis (au moins un document envoyé, dossier pas encore transmis)
  "pending_review", // 3. En attente de vérification
  "in_review", // 4. Vérification en cours
  "approved", // 5. Compte approuvé
  "rejected", // 6. Compte refusé
  "suspended", // 7. Compte suspendu
  "disabled", // 8. Compte désactivé
] as const;
export type ProAccountStatus = (typeof PRO_ACCOUNT_STATUSES)[number];

export function proAccountStatus(input: {
  verificationStatus: string;
  userStatus: string;
  documents: number;
  /** Suspension decided after reports: a date, or "infinity" when the account is taken out of service. */
  suspendedUntil?: string | Date | null;
}): ProAccountStatus {
  if (input.userStatus === "disabled") return "disabled";
  if (input.userStatus === "suspended") return "suspended";
  const until = input.suspendedUntil;
  if (until === "infinity") return "disabled";
  if (until && new Date(until) > new Date()) return "suspended";
  switch (input.verificationStatus) {
    case "approved":
      return "approved";
    case "rejected":
      return "rejected";
    case "in_review":
      return "in_review";
    case "pending":
      return "pending_review";
    default:
      return input.documents > 0 ? "documents_submitted" : "incomplete";
  }
}

/** Same rule in SQL, for lists and searches. Needs the aliases pp (pro_profiles) and u (users). */
export const proAccountStatusSql: SQL = sql`CASE
  WHEN u.status = 'disabled' THEN 'disabled'
  WHEN u.status = 'suspended' THEN 'suspended'
  WHEN pp.suspended_until = 'infinity' THEN 'disabled'
  WHEN pp.suspended_until > now() THEN 'suspended'
  WHEN pp.verification_status = 'approved' THEN 'approved'
  WHEN pp.verification_status = 'rejected' THEN 'rejected'
  WHEN pp.verification_status = 'in_review' THEN 'in_review'
  WHEN pp.verification_status = 'pending' THEN 'pending_review'
  WHEN EXISTS (SELECT 1 FROM pro_documents d WHERE d.pro_id = pp.id) THEN 'documents_submitted'
  ELSE 'incomplete' END`;

/**
 * A professional offering services is only shown to clients once an administrator has approved the account.
 * Restaurants, rental companies and agencies are shown through their own items (menu, listings), which an
 * administrator approves one by one; language teachers through their approved teaching offers.
 * Needs the aliases pp (pro_profiles) and u (users).
 */
export const proPubliclyVisibleSql: SQL = sql`(pp.published AND u.status = 'active' AND (pp.suspended_until IS NULL OR pp.suspended_until <= now()) AND (
  pp.verification_status = 'approved'
  OR pp.kind IN (${sql.join(BUSINESS_KINDS.map((k) => sql`${k}`), sql`, `)})
  OR EXISTS (SELECT 1 FROM teacher_offers o WHERE o.pro_id = pp.id AND o.status = 'approved')
))`;

/** Status of one professional profile, read from the database. */
export async function loadProAccountStatus(db: Db, proId: string): Promise<ProAccountStatus | null> {
  const rows = (await db.execute(sql`SELECT ${proAccountStatusSql} AS status
    FROM pro_profiles pp JOIN users u ON u.id = pp.user_id WHERE pp.id = ${proId}`)) as unknown as { status: ProAccountStatus }[];
  return rows[0]?.status ?? null;
}
