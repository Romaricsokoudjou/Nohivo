import { sql, type SQL } from "drizzle-orm";
import type { Executor } from "./wallet";

/**
 * The six states of a driver or rider account, as shown in NOHIVO RIDE and NOHIVO ADMIN.
 * They are derived from the verification of the file, the driving activity status set by the administration
 * and the status of the NOHIVO account, so no state can contradict another.
 * Suspending or disabling the driving activity leaves the NOHIVO account itself (client side, wallet) open.
 */
export const RIDE_ACCOUNT_STATUSES = [
  "pending", // 1. En attente de vérification
  "rejected", // 2. Vérification refusée
  "documents_incomplete", // 3. Documents incomplets (dossier pas encore envoyé, ou documents demandés par l'administration)
  "active", // 4. Compte vérifié et actif
  "suspended", // 5. Compte suspendu
  "disabled", // 6. Compte désactivé
] as const;
export type RideAccountStatus = (typeof RIDE_ACCOUNT_STATUSES)[number];

export function rideAccountStatus(input: { verificationStatus: string; rideStatus: string; userStatus: string }): RideAccountStatus {
  if (input.userStatus === "disabled" || input.rideStatus === "disabled") return "disabled";
  if (input.userStatus === "suspended" || input.rideStatus === "suspended") return "suspended";
  switch (input.verificationStatus) {
    case "approved":
      return "active";
    case "rejected":
      return "rejected";
    case "pending":
    case "in_review":
      return "pending";
    default:
      return "documents_incomplete";
  }
}

/** Same rule in SQL, for lists and searches. Needs the aliases co (couriers) and u (users). */
export const rideAccountStatusSql: SQL = sql`CASE
  WHEN u.status = 'disabled' OR co.ride_status = 'disabled' THEN 'disabled'
  WHEN u.status = 'suspended' OR co.ride_status = 'suspended' THEN 'suspended'
  WHEN co.verification_status = 'approved' THEN 'active'
  WHEN co.verification_status = 'rejected' THEN 'rejected'
  WHEN co.verification_status IN ('pending', 'in_review') THEN 'pending'
  ELSE 'documents_incomplete' END`;

/** Every kind of document a driver or rider can send. */
export const RIDE_DOC_KINDS = [
  "identity", // Carte nationale d'identité ou passeport
  "driving_license", // Permis de conduire
  "photo", // Photo récente du conducteur
  "proof_of_address", // Justificatif de domicile
  "insurance", // Assurance
  "vehicle_registration", // Carte grise
  "technical_inspection", // Visite technique
  "vehicle_photo", // Photo du véhicule
  "other",
] as const;

/** Documents that must be sent before the file can go to the team, and approved before the account can be activated. */
export const RIDE_REQUIRED_DOCS = ["identity", "driving_license", "photo"] as const;

/** Documents that carry an expiry date. */
export const RIDE_EXPIRING_DOCS = ["identity", "driving_license", "insurance", "vehicle_registration", "technical_inspection"] as const;

/**
 * Kinds of document whose approved copy has expired, with no newer approved copy still valid.
 * A driver with an expired document cannot go online or accept missions until a new copy is approved.
 */
export async function expiredDocumentKinds(db: Executor, courierId: string): Promise<string[]> {
  const rows = (await db.execute(sql`
    SELECT DISTINCT d.kind FROM courier_documents d
    WHERE d.courier_id = ${courierId} AND d.status = 'approved' AND d.expires_at < current_date
      -- Driver documents, and those of the vehicle in use only: an expired insurance on a car left at home does not block the motorbike.
      AND (d.vehicle_id IS NULL OR d.vehicle_id = (SELECT co.active_vehicle_id FROM couriers co WHERE co.id = d.courier_id))
      AND NOT EXISTS (SELECT 1 FROM courier_documents v WHERE v.courier_id = d.courier_id AND v.kind = d.kind AND v.status = 'approved'
                      AND v.vehicle_id IS NOT DISTINCT FROM d.vehicle_id
                      AND (v.expires_at IS NULL OR v.expires_at >= current_date))
    ORDER BY d.kind`)) as unknown as { kind: string }[];
  return rows.map((r) => r.kind);
}
