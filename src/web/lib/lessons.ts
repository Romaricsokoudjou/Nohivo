import { useEffect, useState } from "react";
import { api } from "./api";
import { useI18n } from "./i18n";

export type LessonFormat = "online" | "at_student" | "at_teacher";
export type LearnerLevel = "beginner" | "elementary" | "intermediate" | "upper_intermediate" | "advanced";
export type QuestionKind = "text" | "long_text" | "number" | "yes_no" | "choice" | "multi";

export interface TeachingLanguage {
  code: string;
  name: string;
  teachers: number;
}

export interface Highlight {
  question: string;
  kind: QuestionKind;
  options: { value: string; fr: string; en: string }[];
  answer: unknown;
}

export interface TeacherOffer {
  id: string;
  languageCode: string;
  language: string;
  isNative: boolean;
  level: "native" | "C2" | "C1" | "B2";
  hourlyRateMinor: number;
  currency: string;
  convertedRateMinor: number | null;
  online: boolean;
  atStudent: boolean;
  atTeacher: boolean;
  levelsTaught: LearnerLevel[];
  description: string | null;
  proId: string;
  slug: string;
  displayName: string;
  headline: string | null;
  verified: boolean;
  ratingAvg: number;
  ratingCount: number;
  avatarKey: string | null;
  workshopAddress: string | null;
  city: string;
  country: string;
  countryCode: string;
  lessonsGiven: number;
  lessonsSold: number;
  hoursGiven: number;
  recentReviews: { rating: number; comment: string | null; createdAt: string; author: string }[];
  highlights: Highlight[];
  cityId?: string;
  /* NOHIVO LINGO */
  hoursSold?: number;
  studentsTrained?: number;
  activeStudents?: number;
  cancellationRate?: number | null;
  memberSince?: string;
  specialties?: string[];
  motherTongue?: string | null;
  explainsIn?: string[];
  spoken?: { code: string; level: string }[];
  hasVideo?: boolean;
  badges?: { identity: boolean; language: boolean; diploma: boolean; video: boolean; experienced: boolean };
}

export interface Question {
  id: string;
  audience: "all" | "native" | "non_native";
  kind: QuestionKind;
  promptFr: string;
  promptEn: string;
  options: { value: string; fr: string; en: string }[];
  required: boolean;
  public?: boolean;
}

export const MOTIVATIONS = ["studies_abroad", "new_school", "travel", "work", "exam", "immigration", "child", "family", "culture"] as const;
export type Motivation = (typeof MOTIVATIONS)[number];
export const AVAILABILITY = ["morning", "afternoon", "evening", "weekend"] as const;
export type Availability = (typeof AVAILABILITY)[number];
/** How the learner wants to take lessons: live video or audio in NOHIVO, or in person. */
export type LessonMode = "video" | "audio" | "at_student" | "at_teacher";

/** Answers to the learner questionnaire, kept on the device to personalise the teacher list and the booking form. */
export interface LearnerProfile {
  language: string;
  motivations: Motivation[];
  level: LearnerLevel;
  mode: "video" | "audio" | "in_person" | "any";
  availability: Availability[];
}

const PROFILE_KEY = "nohivo.lessonProfile";
export function loadLearnerProfile(): LearnerProfile | null {
  try {
    const v = JSON.parse(localStorage.getItem(PROFILE_KEY) ?? "null");
    return v && typeof v === "object" && Array.isArray(v.motivations) ? (v as LearnerProfile) : null;
  } catch {
    return null;
  }
}
export function saveLearnerProfile(p: LearnerProfile | null) {
  if (p) localStorage.setItem(PROFILE_KEY, JSON.stringify(p));
  else localStorage.removeItem(PROFILE_KEY);
}

export const LEARNER_LEVELS: LearnerLevel[] = ["beginner", "elementary", "intermediate", "upper_intermediate", "advanced"];
export const FORMATS: LessonFormat[] = ["online", "at_student", "at_teacher"];
export const DOC_KINDS = ["identity", "cv", "language_certificate", "diploma", "teaching_certificate", "native_proof", "other"] as const;

const labels = {
  fr: {
    beginner: "Débutant",
    elementary: "Élémentaire",
    intermediate: "Intermédiaire",
    upper_intermediate: "Intermédiaire avancé",
    advanced: "Avancé",
    online: "En ligne",
    video: "En direct, en vidéo",
    audio: "En audio",
    studies_abroad: "Étudier à l'étranger",
    new_school: "Intégrer une nouvelle école",
    travel: "Voyager",
    work: "Travail et carrière",
    exam: "Réussir un examen (TOEFL, IELTS, DELF, HSK...)",
    immigration: "M'installer dans un autre pays",
    child: "Aider mon enfant à l'école",
    family: "Parler avec ma famille ou mes proches",
    culture: "Culture et plaisir personnel",
    morning: "Le matin",
    afternoon: "L'après-midi",
    evening: "Le soir",
    weekend: "Le week-end",
    at_student: "Chez l'élève",
    at_teacher: "Chez le professeur",
    native: "Langue maternelle",
    C2: "Niveau C2 (maîtrise)",
    C1: "Niveau C1 (avancé)",
    B2: "Niveau B2 (indépendant)",
    identity: "Pièce d'identité",
    cv: "CV ou parcours d'enseignant",
    language_certificate: "Certificat de langue (DELF, TOEFL, IELTS, Goethe, DELE, HSK...)",
    diploma: "Diplôme dans cette langue",
    teaching_certificate: "Diplôme ou attestation d'enseignement",
    native_proof: "Justificatif de langue maternelle (acte de naissance, scolarité...)",
    other: "Autre document",
    draft: "Brouillon",
    pending: "En cours de vérification",
    approved: "Validé, visible des clients",
    rejected: "Refusé, à corriger",
  },
  en: {
    beginner: "Beginner",
    elementary: "Elementary",
    intermediate: "Intermediate",
    upper_intermediate: "Upper intermediate",
    advanced: "Advanced",
    online: "Online",
    video: "Live video",
    audio: "Audio",
    studies_abroad: "Study abroad",
    new_school: "Join a new school",
    travel: "Travel",
    work: "Work and career",
    exam: "Pass an exam (TOEFL, IELTS, DELF, HSK...)",
    immigration: "Move to another country",
    child: "Help my child at school",
    family: "Talk with family or loved ones",
    culture: "Culture and personal enjoyment",
    morning: "Mornings",
    afternoon: "Afternoons",
    evening: "Evenings",
    weekend: "Weekends",
    at_student: "At the learner's place",
    at_teacher: "At the teacher's place",
    native: "Native speaker",
    C2: "C2 level (proficient)",
    C1: "C1 level (advanced)",
    B2: "B2 level (independent)",
    identity: "Identity document",
    cv: "CV or teaching background",
    language_certificate: "Language certificate (DELF, TOEFL, IELTS, Goethe, DELE, HSK...)",
    diploma: "Diploma in this language",
    teaching_certificate: "Teaching diploma or certificate",
    native_proof: "Proof of mother tongue (birth certificate, schooling...)",
    other: "Other document",
    draft: "Draft",
    pending: "Under review",
    approved: "Approved, visible to clients",
    rejected: "Declined, to correct",
  },
};

export type LessonLabel = keyof (typeof labels)["fr"];
export const lessonLabel = (key: string, lang: string) => (lang === "en" ? labels.en : labels.fr)[key as LessonLabel] ?? key;

/** Short badge for a teacher: "Natif" or the certified level. */
export const levelBadge = (o: { isNative: boolean; level: string }, lang: string) =>
  o.isNative ? (lang === "en" ? "Native" : "Natif") : lang === "en" ? `${o.level} level` : `Niveau ${o.level}`;

export function formatAnswer(h: { kind: QuestionKind; options: { value: string; fr: string; en: string }[]; answer: unknown }, lang: string) {
  const opt = (v: unknown) => h.options.find((o) => o.value === v)?.[lang === "en" ? "en" : "fr"] ?? String(v);
  if (h.kind === "yes_no") return h.answer ? (lang === "en" ? "Yes" : "Oui") : lang === "en" ? "No" : "Non";
  if (h.kind === "choice") return opt(h.answer);
  if (h.kind === "multi") return Array.isArray(h.answer) ? h.answer.map(opt).join(", ") : "";
  if (h.kind === "number") return String(h.answer);
  return String(h.answer ?? "");
}

export function useTeachingLanguages() {
  const { lang } = useI18n();
  const [languages, setLanguages] = useState<TeachingLanguage[] | null>(null);
  useEffect(() => {
    api.get<{ languages: TeachingLanguage[] }>(`/lessons/languages?lang=${lang}`).then((r) => setLanguages(r.languages)).catch(() => setLanguages([]));
  }, [lang]);
  return languages;
}
