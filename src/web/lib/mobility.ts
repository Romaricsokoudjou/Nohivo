import { L } from "./jobs";

export type Service = "flash" | "go";
/** The nine vehicle categories of NOHIVO RIDE ("car" is an ordinary car, "van" a light pickup, as before). */
export const VEHICLES = ["moto", "moto_duo", "tricycle", "car", "sedan", "suv", "minibus", "panel_van", "van", "truck"] as const;
export type Vehicle = (typeof VEHICLES)[number];
/** Categories that may carry passengers (NOHIVO GO); every category may deliver. Same rule as the server. */
export const GO_VEHICLES: readonly Vehicle[] = ["moto", "moto_duo", "car", "sedan", "suv", "minibus"];
export const canCarryPassengers = (v: string) => (GO_VEHICLES as readonly string[]).includes(v);
/** Most passengers on a GO ride, by category. */
export const MAX_PASSENGERS: Partial<Record<Vehicle, number>> = { moto: 1, moto_duo: 2, car: 4, sedan: 4, suv: 6, minibus: 15 };
export type RideStatus = "requested" | "accepted" | "in_progress" | "completed" | "cancelled";
export type Point = { lat: number; lng: number };

export interface Tariff {
  id: string; cityId: string | null; service: Service; vehicleType: Vehicle;
  baseMinor: number; perKmMinor: number; minMinor: number; currencyCode: string;
  /** GO "à la durée": price of one hour. Null: not offered for this vehicle. */
  perHourMinor?: number | null;
  /** Shortest ride "à la distance", in metres. 0: no minimum. */
  minDistanceM?: number;
}

export interface Ride {
  id: string; service: Service; status: RideStatus; vehicleType: Vehicle; cityId: string; cityName: string;
  pickupAddress: string; pickupLat: number; pickupLng: number; dropoffAddress: string; dropoffLat: number; dropoffLng: number;
  distanceM: number; priceMinor: number; currencyCode: string; scheduledAt: string | null; passengers: number | null;
  packageDescription: string | null; recipientName: string | null; recipientPhone: string | null; note: string | null;
  acceptedAt: string | null; startedAt: string | null; completedAt: string | null; cancelledAt: string | null; cancelReason: string | null;
  rating: number | null; ratingComment: string | null; createdAt: string;
  paymentMethod?: "cash" | "wallet"; paymentState?: "unpaid" | "held" | "paid" | "refunded" | "fee_due" | "fee_paid"; paidMinor?: number; bonusUsedMinor?: number;
  feeMinor?: number; feeStatus?: "due" | "paid" | "waived" | null;
  /** "duration": a driver booked for `hours`; the destination is then optional (empty address). */
  billing?: "distance" | "duration"; hours?: number | null;
}

export interface RideDetail extends Ride {
  role: "client" | "courier";
  deliveryCode?: string | null;
  courier?: { firstName: string; lastName: string; vehicleType: Vehicle; vehicleLabel: string; plate: string; ratingAvg: number; ratingCount: number; verified: boolean } | null;
  client?: { firstName: string; lastName: string } | null;
  /** Messages and calls in NOHIVO, open while the ride is taken (2026-12-21). */
  chatOpen?: boolean;
  conversationId?: string | null;
  paymentRequestedAt?: string | null; paymentRequestCount?: number; paymentDeclinedAt?: string | null; paymentConfirmedAt?: string | null;
  settlement?: { reference: string; totalMinor: number; createdAt: string; bonusMinor?: number; earningMinor?: number } | null;
  dispute?: { reference: string; status: "open" | "resolved"; resolution: string | null; openerRole: "client" | "courier"; createdAt: string } | null;
  /** Paid pauses asked by the client during a GO ride. */
  pauses?: { id: string; minutes: number; rateMinor: number; amountMinor: number; startsAt: string; endsAt: string }[];
  /** Price of one minute of pause while the ride is under way; null when pauses are not offered. */
  pauseRateMinor?: number | null;
  /** Client, while the partner comes: what cancelling costs now and whether the partner is excessively late. */
  cancelInfo?: { feeMinor: number; freeUntil: string | null; approachM: number; perKmMinor: number; capMinor: number; late: boolean; lateAt: string | null } | null;
  /** Partner, while going to the client: what handing the ride back would cost them. */
  handBack?: { rank: number; sanction: "midnight" | "days" | "disabled"; days: number; windowDays: number } | null;
  cancelFeeMinor?: number | null;
}

export const serviceName = (s: Service) => (s === "flash" ? "NOHIVO DELIVERY" : "NOHIVO GO");

export function vehicleLabel(v: Vehicle, lang: string) {
  const l = L(lang);
  return ({
    moto: l("Moto 1 place", "Motorbike, 1 seat"), moto_duo: l("Moto 2 places", "Motorbike, 2 seats"), tricycle: l("Tricycle", "Tricycle"), car: l("Voiture Classique", "Classic car"), sedan: l("Voiture VIP", "VIP car"),
    suv: l("Voiture VIP PLUS", "VIP PLUS car"), minibus: l("Minibus", "Minibus"), panel_van: l("Fourgonnette", "Panel van"), van: l("Camionnette", "Pickup van"),
    truck: l("Camion", "Truck"),
  } as Record<string, string>)[v] ?? v;
}

/**
 * The three ranges of NOHIVO GO cars: Classique (no air conditioning), VIP (air-conditioned) and VIP PLUS (very large luxury cars).
 * Each range is a vehicle category, checked by NOHIVO when the vehicle is validated.
 */
export function vehicleHint(v: Vehicle, lang: string) {
  const l = L(lang);
  return ({
    car: l("Sans climatisation", "No air conditioning"),
    sedan: l("Climatisée", "Air-conditioned"),
    suv: l("Grande voiture de luxe, climatisée", "Large luxury car, air-conditioned"),
  } as Record<string, string>)[v] ?? "";
}

export function rideStatusLabel(s: RideStatus, service: Service, lang: string) {
  const l = L(lang);
  const flash = service === "flash";
  return {
    requested: flash ? l("Recherche d'un livreur", "Looking for a rider") : l("Recherche d'un chauffeur", "Looking for a driver"),
    accepted: flash ? l("Livreur en route vers le colis", "Rider on the way to pick up") : l("Chauffeur en route", "Driver on the way"),
    in_progress: flash ? l("Colis en cours de livraison", "Parcel on its way") : l("Course en cours", "Ride in progress"),
    completed: flash ? l("Livré", "Delivered") : l("Terminée", "Completed"),
    cancelled: l("Annulée", "Cancelled"),
  }[s];
}

export function rideStatusColor(s: RideStatus) {
  if (s === "completed") return "bg-brand-50 text-brand-700";
  if (s === "cancelled") return "bg-slate-100 text-slate-600";
  if (s === "requested") return "bg-amber-50 text-amber-800";
  return "bg-gold-100 text-gold-700";
}

export const formatKm = (m: number, lang: string) =>
  `${new Intl.NumberFormat(lang === "en" ? "en-US" : "fr-FR", { maximumFractionDigits: 1 }).format(m / 1000)} km`;

/** Directions from the phone's current position, in its map application. */
export const directionsUrl = (to: Point) => `https://www.google.com/maps/dir/?api=1&destination=${to.lat},${to.lng}`;
/** Same, in Waze. */
export const wazeUrl = (to: Point) => `https://waze.com/ul?ll=${to.lat},${to.lng}&navigate=yes`;

export const isActive = (s: RideStatus) => s === "requested" || s === "accepted" || s === "in_progress";

/** "Akwa → Bonapriso", or for a ride by the hour "Akwa · 2 h" (and its destination when one was given). */
export function rideRoute(r: { pickupAddress: string; dropoffAddress: string; billing?: string; hours?: number | null }) {
  if (r.billing === "duration") return `${r.pickupAddress} · ${r.hours ?? "?"} h${r.dropoffAddress ? ` → ${r.dropoffAddress}` : ""}`;
  return `${r.pickupAddress} → ${r.dropoffAddress}`;
}

/** Straight-line distance in kilometres (to find the nearest city). */
export function haversineKm(a: Point, b: Point) {
  const rad = (d: number) => (d * Math.PI) / 180;
  const h = Math.sin(rad(b.lat - a.lat) / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(rad(b.lng - a.lng) / 2) ** 2;
  return 12_742 * Math.asin(Math.sqrt(h));
}
