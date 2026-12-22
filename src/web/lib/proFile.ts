/** Checklist of a professional's file, shared by the guided sign-up and the professional space. */

export type ProFileItemKey =
  | "profile"
  | "personal"
  | "trades"
  | "location"
  | "hours"
  | "avatar"
  | "identity"
  | "business_registration"
  | "recommendation"
  | "trade_documents"
  | "work_photos"
  | "prices";

export interface ProFileChecklist {
  status?: "draft" | "pending" | "in_review" | "approved" | "rejected";
  accountStatus?: import("./proAccount").ProAccountStatus;
  memberId?: string | null;
  infoRequest?: { message: string; documents: string[]; requestedAt: string | null } | null;
  published?: boolean;
  avatarKey?: string | null;
  items: { key: ProFileItemKey; required: boolean; done: boolean }[];
  complete: boolean;
  missing: ProFileItemKey[];
}

/** Steps of the guided sign-up, in order. */
export const ONBOARDING_STEPS = [
  "bienvenue",
  "compte",
  "activite",
  /** Only for a pressing: the manager picks his well-known pressing and sends the company's papers. */
  "pressing",
  "metiers",
  "experience",
  "lieu",
  "horaires",
  "tarifs",
  "photos",
  "documents",
  "fin",
] as const;
export type OnboardingStep = (typeof ONBOARDING_STEPS)[number];

/** Step of the guided sign-up where each checklist item is filled in. */
export const ITEM_STEP: Record<ProFileItemKey, OnboardingStep> = {
  profile: "experience",
  personal: "experience",
  trades: "metiers",
  location: "lieu",
  hours: "horaires",
  avatar: "photos",
  identity: "documents",
  business_registration: "documents",
  recommendation: "documents",
  trade_documents: "documents",
  work_photos: "photos",
  prices: "tarifs",
};

const LABELS: Record<ProFileItemKey, [string, string]> = {
  profile: ["Présentation : accroche, expérience et description", "Introduction: headline, experience and description"],
  personal: ["Date de naissance, langues parlées, IMEI et numéro de série du téléphone", "Date of birth, languages spoken, phone IMEI and serial number"],
  trades: ["Vos métiers", "Your trades"],
  location: ["Lieu d'intervention et quartier", "Where you work and district"],
  hours: ["Horaires de travail", "Working hours"],
  avatar: ["Photo de profil", "Profile photo"],
  identity: ["CNI recto et verso, et photo avec votre CNI", "ID card front and back, and photo with your ID card"],
  business_registration: ["Registre de commerce ou patente", "Business registration"],
  recommendation: ["Preuve ou lettre de recommandation, avec un contact", "Proof or letter of recommendation, with a contact"],
  trade_documents: ["Documents demandés pour votre métier", "Papers asked for your trade"],
  work_photos: ["Photos de vos réalisations", "Photos of your work"],
  prices: ["Tarifs", "Prices"],
};

export function itemLabel(key: ProFileItemKey, lang: string) {
  return lang === "en" ? LABELS[key][1] : LABELS[key][0];
}

/** A professional chooses one or two trades, no more (the server refuses a third). */
export const MAX_TRADES = 2;
