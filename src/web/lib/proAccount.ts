/** The eight states of a professional account (same keys as the API). */
export const PRO_ACCOUNT_STATUSES = [
  "incomplete",
  "documents_submitted",
  "pending_review",
  "in_review",
  "approved",
  "rejected",
  "suspended",
  "disabled",
] as const;
export type ProAccountStatus = (typeof PRO_ACCOUNT_STATUSES)[number];

const LABELS: Record<ProAccountStatus, [string, string]> = {
  incomplete: ["Inscription incomplète", "Registration incomplete"],
  documents_submitted: ["Documents soumis", "Documents submitted"],
  pending_review: ["En attente de vérification", "Awaiting verification"],
  in_review: ["Vérification en cours", "Verification in progress"],
  approved: ["Compte approuvé", "Account approved"],
  rejected: ["Compte refusé", "Account rejected"],
  suspended: ["Compte suspendu", "Account suspended"],
  disabled: ["Compte désactivé", "Account disabled"],
};

export const proAccountLabel = (s: ProAccountStatus, lang: string) => LABELS[s]?.[lang === "en" ? 1 : 0] ?? s;

/** Colour of the status pill. */
export const proAccountTone = (s: ProAccountStatus): string =>
  s === "approved"
    ? "bg-emerald-100 text-emerald-800 ring-emerald-300"
    : s === "rejected" || s === "suspended" || s === "disabled"
      ? "bg-red-100 text-red-800 ring-red-300"
      : s === "pending_review" || s === "in_review"
        ? "bg-gold-100 text-gold-700 ring-gold-300"
        : "bg-slate-100 text-slate-700 ring-slate-300";

/** The path from sign-up to approval, as shown on the NOHIVO PRO home screen. */
export const PRO_ACCOUNT_PATH: ProAccountStatus[] = ["incomplete", "documents_submitted", "pending_review", "in_review", "approved"];

export const DOCUMENT_LABELS: Record<string, [string, string]> = {
  identity: ["CNI recto", "ID card front"],
  identity_back: ["CNI verso", "ID card back"],
  identity_selfie: ["Photo en tenant sa CNI", "Photo holding the ID card"],
  recommendation: ["Preuve ou lettre de recommandation", "Proof or letter of recommendation"],
  business_registration: ["Registre de commerce", "Business registration"],
  certificate: ["Diplôme ou certificat", "Diploma or certificate"],
  insurance: ["Assurance professionnelle", "Professional insurance"],
  other: ["Autre document", "Other document"],
};
