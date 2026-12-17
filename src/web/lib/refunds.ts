/** NOHIVO central refund system: types and labels shared by the client pages and ADMIN « Gestion des remboursements ». */

export type RefundStatus = "pending" | "reviewing" | "info_requested" | "approved" | "rejected" | "processing" | "refunded" | "cancelled";
export type RefundService = "go" | "delivery" | "workers" | "place" | "store" | "food";
export type SourceType = "ride" | "booking" | "lodging" | "store" | "food";

export interface RefundRow {
  id: string;
  number: string;
  sourceType: SourceType;
  sourceId: string;
  service: RefundService;
  sourceRef: string;
  currency: string;
  paidMinor: number;
  requestedMinor: number;
  approvedMinor: number | null;
  refundedMinor: number;
  reason: string;
  description: string;
  status: RefundStatus;
  method: "wallet" | "mobile_money" | "other" | null;
  providerReference: string | null;
  executedVia: "service" | "nohivo" | null;
  autoRule: string | null;
  createdAt: string;
  updatedAt: string;
  executedAt: string | null;
  clientName?: string;
  memberId?: string;
}

export interface RefundEvent {
  id: string;
  role: "client" | "admin" | "system";
  action: string;
  from: string | null;
  to: string | null;
  amountMinor: number | null;
  method: string | null;
  reference: string | null;
  note: string | null;
  createdAt: string;
  actorName: string | null;
}

export interface RefundDetail extends RefundRow {
  events: RefundEvent[];
  files: { id: string; contentType: string; createdAt: string }[];
  payoutAccount?: string | null;
  payoutName?: string | null;
  lastError?: string | null;
  phone?: string | null;
  email?: string | null;
  source?: { title: string; paidMinor: number; moduleRefundedMinor: number; held: boolean; cancelled: boolean; refundableMinor: number; createdAt: string } | null;
}

export interface EligibleOperation {
  type: SourceType;
  id: string;
  service: RefundService;
  ref: string;
  title: string;
  currency: string;
  paidMinor: number;
  moduleRefundedMinor: number;
  cancelled: boolean;
  createdAt: string;
  refundableMinor: number;
}

export const SERVICE_LABEL: Record<RefundService, string> = {
  go: "NOHIVO GO", delivery: "NOHIVO DELIVERY", workers: "NOHIVO WORKERS", place: "NOHIVO PLACE", store: "NOHIVO STORE", food: "NOHIVO RESTAURANTS",
};

type Pair = [string, string];
export const STATUS_LABEL: Record<RefundStatus, Pair> = {
  pending: ["En attente", "Pending"],
  reviewing: ["En vérification", "Under review"],
  info_requested: ["Informations demandées", "Information requested"],
  approved: ["Approuvé", "Approved"],
  rejected: ["Refusé", "Refused"],
  processing: ["Remboursement en cours", "Refund in progress"],
  refunded: ["Remboursé", "Refunded"],
  cancelled: ["Annulé", "Cancelled"],
};

/** Badge colours, readable in light and dark themes. */
export const STATUS_TONE: Record<RefundStatus, string> = {
  pending: "bg-slate-100 text-slate-700",
  reviewing: "bg-indigo-100 text-indigo-800",
  info_requested: "bg-orange-100 text-orange-800",
  approved: "bg-sky-100 text-sky-800",
  rejected: "bg-red-100 text-red-800",
  processing: "bg-amber-100 text-amber-900",
  refunded: "bg-emerald-100 text-emerald-900",
  cancelled: "bg-slate-100 text-slate-500",
};

export const REASON_LABEL: Record<string, Pair> = {
  driver_absent: ["Le chauffeur ne s'est pas présenté", "The driver did not show up"],
  ride_cancelled: ["Course annulée", "Ride cancelled"],
  paid_not_done: ["Course payée mais non effectuée", "Paid but not done"],
  billing_error: ["Erreur de facturation", "Billing error"],
  not_delivered: ["Non livré", "Not delivered"],
  package_lost: ["Colis perdu", "Package lost"],
  package_damaged: ["Colis endommagé", "Package damaged"],
  wrong_delivery: ["Mauvaise livraison", "Wrong delivery"],
  pro_absent: ["Professionnel absent", "Professional absent"],
  not_done: ["Prestation non exécutée", "Service not done"],
  partially_done: ["Prestation partiellement réalisée", "Service partly done"],
  quality_dispute: ["Contestation de la prestation", "Dispute about the service"],
  booking_cancelled: ["Réservation annulée", "Booking cancelled"],
  unavailable: ["Logement indisponible", "Lodging unavailable"],
  not_honoured: ["Réservation non honorée", "Booking not honoured"],
  not_compliant: ["Logement non conforme", "Lodging not as described"],
  wrong_product: ["Produit incorrect", "Wrong product"],
  damaged: ["Produit endommagé", "Damaged product"],
  warranty_defect: ["Défaut couvert par la garantie", "Defect under warranty"],
  order_cancelled: ["Commande annulée", "Order cancelled"],
  wrong_order: ["Commande incorrecte", "Wrong order"],
  other: ["Autre", "Other"],
};

export const METHOD_LABEL: Record<string, Pair> = {
  wallet: ["Portefeuille NOHIVO", "NOHIVO wallet"],
  mobile_money: ["Mobile Money", "Mobile Money"],
  other: ["Autre moyen", "Other way"],
};

export const ACTION_LABEL: Record<string, Pair> = {
  created: ["Demande envoyée", "Request sent"],
  auto_approved: ["Approuvé automatiquement", "Approved automatically"],
  review: ["En vérification", "Under review"],
  approve_full: ["Approuvé", "Approved"],
  approve_partial: ["Approuvé en partie", "Partly approved"],
  reject: ["Refusé", "Refused"],
  request_info: ["Informations demandées", "Information requested"],
  info_added: ["Informations ajoutées", "Information added"],
  processing: ["Remboursement en cours", "Refund in progress"],
  refunded: ["Remboursé", "Refunded"],
  execution_failed: ["Échec du remboursement", "Refund failed"],
  cancelled: ["Demande annulée", "Request cancelled"],
};

/** The steps a client follows, in order, for the progress list of a request. */
export const CLIENT_STEPS: RefundStatus[] = ["pending", "reviewing", "approved", "processing", "refunded"];

export const pick = (lang: string, p: Pair | undefined, fallback = "") => (p ? (lang === "en" ? p[1] : p[0]) : fallback);
