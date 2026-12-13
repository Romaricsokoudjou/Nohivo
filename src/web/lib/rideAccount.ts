/** NOHIVO RIDE: the six account states of a driver or rider and the documents of the file (same rules as the server). */

export type RideAccountStatus = "pending" | "rejected" | "documents_incomplete" | "active" | "suspended" | "disabled";

/** Order shown to the administration. */
export const RIDE_ACCOUNT_STATUSES: RideAccountStatus[] = ["pending", "documents_incomplete", "active", "rejected", "suspended", "disabled"];

export function rideAccountLabel(status: RideAccountStatus, lang: string) {
  const en = lang === "en";
  return {
    pending: en ? "Awaiting verification" : "En attente de vérification",
    rejected: en ? "Verification declined" : "Vérification refusée",
    documents_incomplete: en ? "Documents incomplete" : "Documents incomplets",
    active: en ? "Verified and active" : "Compte vérifié et actif",
    suspended: en ? "Account suspended" : "Compte suspendu",
    disabled: en ? "Account disabled" : "Compte désactivé",
  }[status];
}

/** Colours of the status pill (light background). */
export function rideAccountTone(status: RideAccountStatus) {
  return {
    pending: "bg-amber-50 text-amber-800 ring-amber-200",
    rejected: "bg-red-50 text-red-700 ring-red-200",
    documents_incomplete: "bg-slate-100 text-slate-700 ring-slate-200",
    active: "bg-emerald-50 text-emerald-700 ring-emerald-200",
    suspended: "bg-orange-50 text-orange-800 ring-orange-200",
    disabled: "bg-red-100 text-red-800 ring-red-300",
  }[status];
}

export const RIDE_DOC_KINDS = ["identity", "driving_license", "photo", "proof_of_address", "insurance", "vehicle_registration", "technical_inspection", "vehicle_photo", "other"] as const;
export type RideDocKind = (typeof RIDE_DOC_KINDS)[number];

/** Sent before the file goes to the team, approved before the account is activated. */
export const RIDE_REQUIRED_DOCS: RideDocKind[] = ["identity", "driving_license", "photo"];

/** Documents that carry an expiry date. */
export const RIDE_EXPIRING_DOCS: RideDocKind[] = ["identity", "driving_license", "insurance", "vehicle_registration", "technical_inspection"];

/** Documents that belong to one vehicle (shown under "Mes véhicules"). */
export const VEHICLE_DOC_KINDS: RideDocKind[] = ["vehicle_registration", "insurance", "technical_inspection", "vehicle_photo"];
/** Needed before a new vehicle can be sent for checking. */
export const VEHICLE_REQUIRED_DOCS: RideDocKind[] = ["vehicle_registration", "insurance", "vehicle_photo"];
/** Documents of the driver himself or herself. */
export const DRIVER_DOC_KINDS: RideDocKind[] = RIDE_DOC_KINDS.filter((k) => !VEHICLE_DOC_KINDS.includes(k));

export type VehicleStatus = "draft" | "pending" | "approved" | "rejected" | "withdrawn";

export function vehicleStatusLabel(s: VehicleStatus, lang: string) {
  const en = lang === "en";
  return {
    draft: en ? "Papers to send" : "Documents à envoyer",
    pending: en ? "Being checked" : "En cours de contrôle",
    approved: en ? "Approved" : "Validé",
    rejected: en ? "Declined" : "Refusé",
    withdrawn: en ? "Withdrawn" : "Retiré",
  }[s];
}

export function vehicleStatusTone(s: VehicleStatus) {
  return {
    draft: "bg-slate-100 text-slate-700",
    pending: "bg-amber-50 text-amber-800",
    approved: "bg-emerald-50 text-emerald-700",
    rejected: "bg-red-50 text-red-700",
    withdrawn: "bg-slate-100 text-slate-500",
  }[s];
}

export function rideDocLabel(kind: string, lang: string) {
  const en = lang === "en";
  return ({
    identity: en ? "National ID card or passport" : "Carte d'identité ou passeport",
    driving_license: en ? "Driving licence" : "Permis de conduire",
    photo: en ? "Recent photo of the driver" : "Photo récente du conducteur",
    proof_of_address: en ? "Proof of address" : "Justificatif de domicile",
    insurance: en ? "Insurance" : "Assurance",
    vehicle_registration: en ? "Vehicle registration" : "Carte grise",
    technical_inspection: en ? "Technical inspection" : "Visite technique",
    vehicle_photo: en ? "Photo of the vehicle" : "Photo du véhicule",
    other: en ? "Other document" : "Autre justificatif",
  } as Record<string, string>)[kind] ?? kind;
}
