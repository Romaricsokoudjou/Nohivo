import { useEffect, useState } from "react";
import { api } from "./api";
import { useI18n } from "./i18n";
import { L, pick } from "./lang";

/** NOHIVO HOME SERVICES: home staff recruited, checked and trained by NOHIVO. */

export interface CareTrade { slug: string; nameFr: string; nameEn: string; descriptionFr?: string | null; descriptionEn?: string | null; childCare: boolean }

export interface CarePro {
  id: string; displayName: string; photoKey: string | null; district: string | null; headline: string | null; experienceYears: number;
  skills: string[]; languages: string[]; availability: CareAvailability[]; ratingAvg: number; ratingCount: number; city: string; cityId: string;
  trades: { slug: string; nameFr: string; nameEn: string; childCare: boolean }[]; childCareChecked: boolean; bio?: string | null;
}

export type CareAvailability = "full_time" | "part_time" | "occasional" | "live_in";
export const AVAILABILITIES: CareAvailability[] = ["full_time", "part_time", "occasional", "live_in"];

export type CareStatus = "candidate" | "verifying" | "training" | "awaiting_validation" | "validated" | "rejected" | "suspended";
export const CARE_STATUSES: CareStatus[] = ["candidate", "verifying", "training", "awaiting_validation", "validated", "rejected", "suspended"];

const T = L;

export function availabilityLabel(a: string, lang: string) {
  const l = T(lang);
  return ({
    full_time: l("Temps plein", "Full time"),
    part_time: l("Temps partiel", "Part time"),
    occasional: l("Ponctuel", "Occasional"),
    live_in: l("Logé sur place", "Live-in"),
  } as Record<string, string>)[a] ?? a;
}

export function careStatusLabel(s: string, lang: string) {
  const l = T(lang);
  return ({
    candidate: l("Candidat", "Applicant"),
    verifying: l("En vérification", "Being checked"),
    training: l("En formation", "In training"),
    awaiting_validation: l("En attente de validation", "Awaiting validation"),
    validated: l("Validé", "Validated"),
    rejected: l("Refusé", "Declined"),
    suspended: l("Suspendu", "Suspended"),
  } as Record<string, string>)[s] ?? s;
}

export function careStatusColor(s: string) {
  if (s === "validated") return "bg-emerald-100 text-emerald-800";
  if (s === "rejected" || s === "suspended") return "bg-red-100 text-red-800";
  if (s === "candidate") return "bg-slate-100 text-slate-700";
  return "bg-amber-100 text-amber-900";
}

export function stepLabel(step: string, lang: string) {
  const l = T(lang);
  return ({
    identity: l("Vérification de l'identité", "Identity check"),
    documents: l("Vérification des justificatifs", "Supporting documents check"),
    references: l("Vérification des références", "Reference check"),
    interview: l("Entretien individuel", "One-to-one interview"),
    behaviour: l("Évaluation du comportement et du sérieux", "Behaviour and reliability assessment"),
    skills: l("Vérification des compétences pratiques", "Practical skills check"),
    training: l("Formation adaptée au métier", "Trade training"),
    final: l("Validation finale", "Final validation"),
    criminal_record: l("Extrait de casier judiciaire (garde d'enfants)", "Criminal record extract (childcare)"),
    child_references: l("Références en garde d'enfants confirmées", "Childcare references confirmed"),
    child_safety_training: l("Formation sécurité de l'enfant et premiers secours", "Child safety and first aid training"),
  } as Record<string, string>)[step] ?? step;
}

export function docKindLabel(kind: string, lang: string) {
  const l = T(lang);
  return ({
    identity: l("Pièce d'identité", "ID document"),
    proof_of_address: l("Justificatif de domicile", "Proof of address"),
    criminal_record: l("Extrait de casier judiciaire", "Criminal record extract"),
    diploma: l("Diplôme", "Diploma"),
    certificate: l("Attestation ou certificat", "Certificate"),
    medical: l("Certificat médical", "Medical certificate"),
    reference_letter: l("Lettre de recommandation", "Reference letter"),
    other: l("Autre", "Other"),
  } as Record<string, string>)[kind] ?? kind;
}
export const DOC_KINDS = ["identity", "proof_of_address", "criminal_record", "diploma", "certificate", "medical", "reference_letter", "other"];

export function requestStatusLabel(s: string, lang: string) {
  const l = T(lang);
  return ({
    new: l("Reçue", "Received"),
    in_review: l("À l'étude", "Under review"),
    proposed: l("Proposition faite", "Proposal sent"),
    placed: l("Placement en cours", "Placement under way"),
    closed: l("Terminée", "Closed"),
    cancelled: l("Annulée", "Cancelled"),
  } as Record<string, string>)[s] ?? s;
}

export function placementStatusLabel(s: string, lang: string) {
  const l = T(lang);
  return ({
    proposed: l("Proposé", "Proposed"),
    trial: l("Période d'essai", "Trial period"),
    active: l("En poste", "In place"),
    ended: l("Terminé", "Ended"),
    interrupted: l("Interrompu", "Interrupted"),
    declined: l("Décliné", "Declined"),
  } as Record<string, string>)[s] ?? s;
}

export const tradeName = (t: { nameFr: string; nameEn: string }, lang: string) => pick(lang, t.nameFr, t.nameEn);

export function useCareTrades() {
  const [trades, setTrades] = useState<CareTrade[] | null>(null);
  useEffect(() => { api.get<{ trades: CareTrade[] }>("/care/trades").then((r) => setTrades(r.trades)).catch(() => setTrades([])); }, []);
  return trades;
}

export function useCareTerms(country: string) {
  const { lang } = useI18n();
  const [terms, setTerms] = useState<{ pricing: string | null; contract: string | null } | null | undefined>(undefined);
  useEffect(() => {
    api.get<{ terms: { pricingFr: string | null; pricingEn: string | null; contractFr: string | null; contractEn: string | null } | null }>(`/care/terms?country=${country}`)
      .then((r) => setTerms(r.terms ? { pricing: r.terms.pricingFr ? pick(lang, r.terms.pricingFr, r.terms.pricingEn ?? r.terms.pricingFr) : r.terms.pricingFr, contract: r.terms.contractFr ? pick(lang, r.terms.contractFr, r.terms.contractEn ?? r.terms.contractFr) : r.terms.contractFr } : null))
      .catch(() => setTerms(null));
  }, [country, lang]);
  return terms;
}
