/** Car rental, real estate and restaurants: shared types and labels. */
import { L } from "./jobs";

export const BUSINESS_KINDS = ["car_rental", "real_estate", "restaurant"] as const;
export const isBusinessKind = (k: string | null | undefined) => !!k && (BUSINESS_KINDS as readonly string[]).includes(k);
/** The space where a business manages its listings, menu and orders. */
export const businessSpace = (k: string) => (k === "car_rental" ? "/pro/location" : k === "real_estate" ? "/pro/immobilier" : "/pro/restaurant");

export interface Photo { id: string; objectKey: string }

export interface Vehicle {
  id: string; brand: string; model: string; year: number; category: string; transmission: "automatic" | "manual"; seats: number;
  fuel: string; airConditioning: boolean; withDriver: boolean; priceDayMinor: number; priceWeekMinor: number | null;
  priceMonthMinor: number | null; driverDayMinor: number | null; depositMinor: number | null; kmPerDay: number | null;
  conditions: string | null; currency: string; status: "draft" | "pending" | "approved" | "rejected"; reviewNote: string | null;
  city: string; cityId: string; photoKey?: string | null; photos?: Photo[];
  companyName?: string; companySlug?: string; companyVerified?: boolean; ratingAvg?: number; ratingCount?: number;
  companyPhone?: string | null; companyAddress?: string | null; pendingRequests?: number; booked?: boolean;
}

export interface Property {
  id: string; offer: "rent" | "sale" | "short_stay"; type: string; title: string; district: string; priceMinor: number;
  period: "night" | "week" | "month" | null; currency: string; bedrooms: number | null; bathrooms: number | null; surfaceM2: number | null;
  furnished: boolean; deposit: string | null; agencyFee: string | null; description: string; videoUrl: string | null;
  status: "draft" | "pending" | "approved" | "rejected"; reviewNote: string | null; city: string; cityId: string;
  photoKey?: string | null; photos?: Photo[];
  companyName?: string; companySlug?: string; companyVerified?: boolean; ratingAvg?: number; ratingCount?: number;
  companyPhone?: string | null; companyAddress?: string | null; pendingRequests?: number; booked?: boolean;
}

export interface ListingRequest {
  id: string; kind: "vehicle" | "property"; status: "pending" | "accepted" | "declined" | "cancelled";
  startDate: string | null; endDate: string | null; withDriver: boolean; visitAt: string | null; message: string | null;
  totalMinor: number | null; currency: string | null; declineReason: string | null; createdAt: string; listingName: string;
  photoKey: string | null; vehicleId: string | null; propertyId: string | null;
  clientName?: string; clientPhone?: string | null; companyName?: string; companyPhone?: string | null;
}

export const vehicleCategories = (lang: string) => {
  const l = L(lang);
  return [
    ["city", l("Citadine", "City car")], ["sedan", l("Berline", "Sedan")], ["suv", "SUV"], ["4x4", "4x4"],
    ["minibus", l("Minibus", "Minibus")], ["van", l("Utilitaire", "Van")], ["moto", l("Moto", "Motorbike")],
  ] as const;
};
export const fuels = (lang: string) => {
  const l = L(lang);
  return [["petrol", l("Essence", "Petrol")], ["diesel", "Diesel"], ["hybrid", l("Hybride", "Hybrid")], ["electric", l("Électrique", "Electric")]] as const;
};
export const propertyTypes = (lang: string) => {
  const l = L(lang);
  return [
    ["house", l("Maison", "House")], ["apartment", l("Appartement", "Apartment")], ["studio", "Studio"], ["room", l("Chambre", "Room")],
    ["land", l("Terrain", "Land")], ["office", l("Bureau", "Office")], ["shop", l("Local commercial", "Shop")],
  ] as const;
};
export const propertyOffers = (lang: string) => {
  const l = L(lang);
  return [["rent", l("À louer", "For rent")], ["sale", l("À vendre", "For sale")], ["short_stay", l("Courte durée", "Short stay")]] as const;
};
export const labelOf = (list: readonly (readonly [string, string])[], key: string) => list.find(([k]) => k === key)?.[1] ?? key;
export const periodLabel = (p: string | null, lang: string) => {
  const l = L(lang);
  return p === "night" ? l("/nuit", "/night") : p === "week" ? l("/semaine", "/week") : p === "month" ? l("/mois", "/month") : "";
};
export const statusLabel = (s: string, lang: string) => {
  const l = L(lang);
  return ({
    draft: l("Brouillon", "Draft"), pending: l("En vérification", "Under review"), approved: l("En ligne", "Live"), rejected: l("Refusée", "Declined"),
  } as Record<string, string>)[s] ?? s;
};
export const statusStyle: Record<string, string> = {
  draft: "bg-slate-100 text-slate-700", pending: "bg-amber-50 text-amber-800", approved: "bg-brand-50 text-brand-800", rejected: "bg-red-50 text-red-700",
};
export const requestStatusLabel = (s: string, lang: string) => {
  const l = L(lang);
  return ({ pending: l("En attente", "Pending"), accepted: l("Acceptée", "Accepted"), declined: l("Refusée", "Declined"), cancelled: l("Annulée", "Cancelled") } as Record<string, string>)[s] ?? s;
};

/** A WhatsApp link for a company phone number, or null. */
export const whatsappLink = (phone: string | null | undefined) => {
  const digits = (phone ?? "").replace(/[^0-9]/g, "");
  return digits.length >= 8 ? `https://wa.me/${digits}` : null;
};

export const minorUnits = (currency: string) => (["XAF", "XOF", "GNF", "RWF"].includes(currency) ? 0 : 2);
export const fromMinor = (v: number | null | undefined, currency: string) => (v == null ? "" : String(v / 10 ** minorUnits(currency)));
export const toMinorOrNull = (v: string, currency: string) => {
  const n = Number(v.replace(/\s/g, "").replace(",", "."));
  return v.trim() === "" || !Number.isFinite(n) ? null : Math.round(n * 10 ** minorUnits(currency));
};

/* ------------------------------------------------------------------ */
/* Restaurants                                                         */
/* ------------------------------------------------------------------ */

export interface DishOption { name: string; extraMinor: number }
export interface Dish {
  id: string; category: string; name: string; description: string | null; priceMinor: number; currency: string;
  options: DishOption[]; delivery: boolean; photoKey: string | null; available?: boolean; sortOrder?: number;
}
export interface Restaurant {
  id: string; slug: string; name: string; headline: string | null; address: string | null; city: string; cityId: string; verified: boolean;
  ratingAvg: number; ratingCount: number; logoKey: string | null; bannerKey: string | null; currency: string; cuisine: string | null;
  isOpen: boolean; delivery: boolean; takeaway: boolean; prepMinutes: number; photoKey: string | null; fromMinor: number | null; phone?: string | null;
}
export interface FoodOrder {
  id: string; number: number; mode: "delivery" | "takeaway";
  items: { dishId: string; name: string; option: string | null; quantity: number; unitMinor: number; totalMinor: number }[];
  subtotalMinor: number; deliveryMinor: number; totalMinor: number; currency: string; paymentMethod: "wallet" | "cash"; paymentState: string;
  dropoffAddress: string | null; note: string | null; status: string; prepMinutes: number | null; rideId: string | null; rideStatus: string | null;
  refuseReason: string | null; createdAt: string; acceptedAt: string | null; readyAt: string | null; completedAt: string | null;
  restaurantName?: string; restaurantSlug?: string; restaurantAddress?: string | null; restaurantPhone?: string | null;
  clientName?: string; clientPhone?: string | null;
}
export const FOOD_ACTIVE = ["pending", "accepted", "ready", "picked_up"];
export const foodStatusLabel = (s: string, mode: string, lang: string) => {
  const l = L(lang);
  return ({
    pending: l("En attente du restaurant", "Waiting for the restaurant"), accepted: l("En préparation", "Being prepared"),
    ready: mode === "delivery" ? l("Prête, livreur appelé", "Ready, rider called") : l("Prête à récupérer", "Ready to collect"),
    picked_up: l("Livreur en route", "Rider on the way"), completed: mode === "delivery" ? l("Livrée", "Delivered") : l("Récupérée", "Collected"),
    refused: l("Refusée", "Declined"), cancelled: l("Annulée", "Cancelled"),
  } as Record<string, string>)[s] ?? s;
};
