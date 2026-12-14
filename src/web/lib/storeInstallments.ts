/** NOHIVO STORE: paiement échelonné, shared by the client pages and NOHIVO ADMIN. */

export type PlanStatus = "pending_review" | "approved" | "rejected" | "active" | "late" | "completed" | "cancelled";
export type InstallmentDocKind = "client_id" | "guarantor_id" | "guarantee_signed" | "employment_proof" | "payslip" | "rccm" | "other";

type T = { fr: string; en: string };

export const PLAN_STATUS: Record<PlanStatus, T & { tone: string }> = {
  pending_review: { fr: "Garant en vérification", en: "Guarantor being checked", tone: "bg-sky-100 text-sky-800" },
  approved: { fr: "Accepté, 1re tranche à payer", en: "Approved, first instalment to pay", tone: "bg-amber-100 text-amber-900" },
  rejected: { fr: "Refusé", en: "Refused", tone: "bg-red-100 text-red-800" },
  active: { fr: "En cours", en: "In progress", tone: "bg-emerald-100 text-emerald-800" },
  late: { fr: "En retard", en: "Overdue", tone: "bg-red-600 text-white" },
  completed: { fr: "Entièrement payé", en: "Fully paid", tone: "bg-emerald-600 text-white" },
  cancelled: { fr: "Annulé", en: "Cancelled", tone: "bg-slate-100 text-slate-700" },
};

export const DOC_LABELS: Record<InstallmentDocKind, T> = {
  client_id: { fr: "Votre pièce d'identité", en: "Your ID document" },
  guarantor_id: { fr: "Pièce d'identité du garant", en: "Guarantor's ID document" },
  guarantee_signed: { fr: "Engagement de caution signé par le garant", en: "Guarantee signed by the guarantor" },
  employment_proof: { fr: "Attestation de travail du garant", en: "Guarantor's employment certificate" },
  payslip: { fr: "Dernier bulletin de salaire du garant", en: "Guarantor's last payslip" },
  rccm: { fr: "RCCM de l'entreprise du garant", en: "Trade register (RCCM) of the guarantor's company" },
  other: { fr: "Autre document", en: "Other document" },
};

export const REQUIRED_DOCS: Record<"company" | "employee", InstallmentDocKind[]> = {
  company: ["client_id", "guarantor_id", "guarantee_signed", "rccm"],
  employee: ["client_id", "guarantor_id", "guarantee_signed", "employment_proof"],
};
export const OPTIONAL_DOCS: Record<"company" | "employee", InstallmentDocKind[]> = {
  company: ["other"],
  employee: ["payslip", "other"],
};

/** Same split as the server: the first chosen by the client, the rest even, the last one takes the rounding. */
export function schedule(price: number, count: number, first: number) {
  const rest = price - first;
  const each = Math.floor(rest / (count - 1));
  const out = [first];
  for (let i = 1; i < count; i++) out.push(i === count - 1 ? rest - each * (count - 2) : each);
  return out;
}

export interface Plan {
  id: string; number: string; status: PlanStatus; productId: string; productName: string; variantLabel: string; priceMinor: number; currency: string;
  count: number; firstMinor: number; intervalDays: number; guarantorType: "company" | "employee"; guarantorName: string; guarantorPhone: string;
  guarantorEmail: string | null; guarantorCompany: string | null; guarantorRccm: string | null; guarantorTaxId: string | null; guarantorEmployer: string | null;
  guarantorPosition: string | null; salaryDeduction: boolean; delivery: { deliveryName: string; deliveryPhone: string; deliveryCountry: string; deliveryCity: string; deliveryAddress: string; deliveryNote: string | null };
  reviewNote: string | null; reviewedAt: string | null; approvedUntil: string | null; orderId: string | null; startedAt: string | null; completedAt: string | null;
  cancelledAt: string | null; createdAt: string; paidMinor: number; nextDueOn: string | null; photoKey: string | null; clientId?: string;
  clientName?: string; clientPhone?: string | null; lateCount?: number;
}
export interface PlanPayment { seq: number; dueOn: string; amountMinor: number; paidAt: string | null }
export interface PlanDocument { id: string; kind: InstallmentDocKind; fileName: string; contentType: string; size: number; createdAt: string }

export const planErrors: Record<string, T> = {
  store_installment_not_eligible: { fr: "Ce produit n'est pas proposé en paiement échelonné.", en: "This product is not sold in instalments." },
  store_installment_closed: { fr: "Le paiement échelonné est fermé pour le moment.", en: "Instalment payment is closed for now." },
  store_installment_count_invalid: { fr: "Ce nombre de tranches n'est pas proposé.", en: "This number of instalments is not offered." },
  store_installment_first_too_low: { fr: "La première tranche doit être au moins le quart du prix.", en: "The first instalment must be at least a quarter of the price." },
  store_installment_already_open: { fr: "Vous avez déjà un paiement échelonné en cours ou une demande en attente.", en: "You already have an instalment plan in progress or pending." },
  store_installment_documents_missing: { fr: "Il manque un document obligatoire.", en: "A required document is missing." },
  store_installment_expired: { fr: "Le délai pour payer la première tranche est passé. Faites une nouvelle demande.", en: "The time to pay the first instalment is over. Make a new request." },
  store_installment_nothing_due: { fr: "Il ne reste rien à payer.", en: "Nothing is left to pay." },
  store_installment_not_found: { fr: "Paiement échelonné introuvable.", en: "Instalment plan not found." },
};
