/** NOHIVO STORE orders: statuses and labels shared by the client, the seller and the administration. */

export type StoreOrderStatus = "paid" | "confirmed" | "prepared" | "invoiced" | "shipping" | "delivered" | "received" | "closed" | "cancelled" | "returned";

export const ORDER_STATUS: Record<StoreOrderStatus, { fr: string; en: string; tone: string }> = {
  paid: { fr: "Payée, en attente de la boutique", en: "Paid, waiting for the shop", tone: "bg-sky-100 text-sky-800" },
  confirmed: { fr: "Confirmée par la boutique", en: "Confirmed by the shop", tone: "bg-sky-100 text-sky-800" },
  prepared: { fr: "Préparée", en: "Prepared", tone: "bg-sky-100 text-sky-800" },
  invoiced: { fr: "Facturée, livraison en préparation", en: "Invoiced, delivery being arranged", tone: "bg-amber-100 text-amber-900" },
  shipping: { fr: "En cours de livraison", en: "Out for delivery", tone: "bg-amber-100 text-amber-900" },
  delivered: { fr: "Livrée", en: "Delivered", tone: "bg-emerald-100 text-emerald-800" },
  received: { fr: "Reçue", en: "Received", tone: "bg-emerald-100 text-emerald-800" },
  closed: { fr: "Terminée", en: "Completed", tone: "bg-emerald-600 text-white" },
  cancelled: { fr: "Annulée et remboursée", en: "Cancelled and refunded", tone: "bg-slate-100 text-slate-600" },
  returned: { fr: "Retournée et remboursée", en: "Returned and refunded", tone: "bg-slate-100 text-slate-600" },
};

export const ORDER_ACTIVE: StoreOrderStatus[] = ["paid", "confirmed", "prepared", "invoiced", "shipping", "delivered"];

export const orderStatusLabel = (s: string, lang: string) => {
  const v = ORDER_STATUS[s as StoreOrderStatus];
  return v ? (lang === "en" ? v.en : v.fr) : s;
};

export interface ClientOrder {
  id: string; number: string; status: StoreOrderStatus; productId: string; productName: string; brand: string; model: string; variantLabel: string;
  quantity: number; unitPriceMinor: number; itemsMinor: number; deliveryMinor: number; totalMinor: number; currency: string; warrantyMonths: number;
  returnDays: number; deliveryName: string; deliveryPhone: string; deliveryCity: string; deliveryAddress: string; carrierKind: string | null;
  carrierName: string | null; carrierPhone: string | null; trackingRef: string | null; invoiceNumber: string | null; refusalReason: string | null;
  cancelReason: string | null; createdAt: string; shippedAt: string | null; receivedAt: string | null; returnUntil: string | null;
  shopName: string; shopSlug: string; photoKey: string | null; handoverCode?: string | null; installmentPlanId?: string | null;
}
