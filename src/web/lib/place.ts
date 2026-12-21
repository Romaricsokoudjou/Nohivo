import { useCallback, useState } from "react";
import {
  AirVent, Baby, Bath, BedDouble, Briefcase, Car, ChefHat, Coffee, Dumbbell, Flame, Mountain, Plane, PawPrint, Plug, ShieldCheck, Shirt,
  Sparkles, Tv, UtensilsCrossed, Waves, Wifi, Accessibility, Clock, type LucideIcon,
} from "lucide-react";
import { ApiRequestError } from "./api";
import { useI18n } from "./i18n";

/** NOHIVO PLACE: hotels, residences, furnished flats, studios, villas and houses, booked and paid in NOHIVO. */

type T = { fr: string; en: string };
export const tx = (lang: string, t: T) => (lang === "en" ? t.en : t.fr);

export const LODGING_TYPES: Record<string, T> = {
  hotel: { fr: "Hôtel", en: "Hotel" },
  residence: { fr: "Résidence", en: "Residence" },
  apartment: { fr: "Appartement meublé", en: "Furnished flat" },
  studio: { fr: "Studio", en: "Studio" },
  villa: { fr: "Villa", en: "Villa" },
  house: { fr: "Maison", en: "House" },
  guesthouse: { fr: "Maison d'hôtes", en: "Guesthouse" },
  lodge: { fr: "Lodge", en: "Lodge" },
  hostel: { fr: "Auberge", en: "Hostel" },
  other: { fr: "Autre", en: "Other" },
};

export const UNIT_KINDS: Record<string, T> = {
  room: { fr: "Chambre", en: "Room" },
  suite: { fr: "Suite", en: "Suite" },
  apartment: { fr: "Appartement", en: "Flat" },
  studio: { fr: "Studio", en: "Studio" },
  villa: { fr: "Villa", en: "Villa" },
  house: { fr: "Maison", en: "House" },
  dorm: { fr: "Dortoir", en: "Dorm" },
  conference: { fr: "Salle de conférence", en: "Conference room" },
  other: { fr: "Autre", en: "Other" },
};

/** A conference room is booked by the day, everything else by the night (Romaric, 21/12/2026: shown with the rooms and suites). */
export function stayUnit(kind: string | undefined, n: number, lang: string) {
  const day = kind === "conference";
  if (lang === "en") return day ? (n > 1 ? "days" : "day") : (n > 1 ? "nights" : "night");
  return day ? (n > 1 ? "jours" : "jour") : (n > 1 ? "nuits" : "nuit");
}

export const AMENITIES: Record<string, { t: T; icon: LucideIcon }> = {
  wifi: { t: { fr: "Wi-Fi", en: "Wi-Fi" }, icon: Wifi },
  air_conditioning: { t: { fr: "Climatisation", en: "Air conditioning" }, icon: AirVent },
  parking: { t: { fr: "Parking", en: "Parking" }, icon: Car },
  pool: { t: { fr: "Piscine", en: "Pool" }, icon: Waves },
  restaurant: { t: { fr: "Restaurant", en: "Restaurant" }, icon: UtensilsCrossed },
  security: { t: { fr: "Sécurité", en: "Security" }, icon: ShieldCheck },
  hot_water: { t: { fr: "Eau chaude", en: "Hot water" }, icon: Bath },
  kitchen: { t: { fr: "Cuisine équipée", en: "Equipped kitchen" }, icon: ChefHat },
  tv: { t: { fr: "Télévision", en: "TV" }, icon: Tv },
  gym: { t: { fr: "Salle de sport", en: "Gym" }, icon: Dumbbell },
  cleaning: { t: { fr: "Service de nettoyage", en: "Cleaning service" }, icon: Sparkles },
  reception_24h: { t: { fr: "Réception 24h/24", en: "24-hour reception" }, icon: Clock },
  breakfast: { t: { fr: "Petit-déjeuner", en: "Breakfast" }, icon: Coffee },
  airport_shuttle: { t: { fr: "Navette aéroport", en: "Airport shuttle" }, icon: Plane },
  laundry: { t: { fr: "Blanchisserie", en: "Laundry" }, icon: Shirt },
  generator: { t: { fr: "Groupe électrogène", en: "Power generator" }, icon: Plug },
  balcony: { t: { fr: "Balcon ou terrasse", en: "Balcony or terrace" }, icon: Mountain },
  sea_view: { t: { fr: "Vue sur mer", en: "Sea view" }, icon: Waves },
  family: { t: { fr: "Adapté aux familles", en: "Family friendly" }, icon: Baby },
  pets: { t: { fr: "Animaux acceptés", en: "Pets allowed" }, icon: PawPrint },
  accessible: { t: { fr: "Accès handicapés", en: "Wheelchair access" }, icon: Accessibility },
  workspace: { t: { fr: "Espace de travail", en: "Workspace" }, icon: Briefcase },
};
export const BedIcon = BedDouble;
export const FireIcon = Flame;

export const POLICIES: Record<string, { t: T; d: T }> = {
  flexible: { t: { fr: "Flexible", en: "Flexible" }, d: { fr: "Remboursé en entier jusqu'à 24 h avant l'arrivée, puis sans la première nuit.", en: "Full refund until 24 h before arrival, then all but the first night." } },
  moderate: { t: { fr: "Modérée", en: "Moderate" }, d: { fr: "Remboursé en entier jusqu'à 5 jours avant l'arrivée, puis à moitié.", en: "Full refund until 5 days before arrival, then half." } },
  strict: { t: { fr: "Stricte", en: "Strict" }, d: { fr: "Remboursé à moitié jusqu'à 7 jours avant l'arrivée, puis plus de remboursement.", en: "Half refunded until 7 days before arrival, then no refund." } },
  non_refundable: { t: { fr: "Non remboursable", en: "Non-refundable" }, d: { fr: "Pas de remboursement en cas d'annulation.", en: "No refund if you cancel." } },
};

export const STAY_STATES: Record<string, { t: T; tone: string }> = {
  confirmed: { t: { fr: "Réservation confirmée", en: "Booking confirmed" }, tone: "bg-brand-50 text-brand-800" },
  arrival_expected: { t: { fr: "Arrivée attendue", en: "Arrival expected" }, tone: "bg-gold-100 text-brand-900" },
  in_stay: { t: { fr: "Séjour en cours", en: "Stay in progress" }, tone: "bg-emerald-100 text-emerald-800" },
  departing: { t: { fr: "Départ imminent", en: "Departure soon" }, tone: "bg-amber-100 text-amber-800" },
  finished: { t: { fr: "Séjour terminé", en: "Stay finished" }, tone: "bg-slate-100 text-slate-700" },
  cancelled: { t: { fr: "Annulé", en: "Cancelled" }, tone: "bg-red-100 text-red-800" },
  no_show: { t: { fr: "Client non venu", en: "No-show" }, tone: "bg-red-100 text-red-800" },
};

export const ESTABLISHMENT_STATUS: Record<string, { t: T; tone: string }> = {
  pending: { t: { fr: "En attente de vérification", en: "Waiting for verification" }, tone: "bg-amber-100 text-amber-800" },
  verified: { t: { fr: "Vérifié", en: "Verified" }, tone: "bg-emerald-100 text-emerald-800" },
  refused: { t: { fr: "Refusé", en: "Refused" }, tone: "bg-red-100 text-red-800" },
  suspended: { t: { fr: "Suspendu", en: "Suspended" }, tone: "bg-red-100 text-red-800" },
};

export interface PlaceResult {
  id: string; code: string; name: string; type: string; stars: number | null; district: string | null; address: string; city: string; country: string;
  lat: number | null; lng: number | null; currency: string; fromPriceMinor: number | null; rating: number | null; reviews: number; photoKey: string | null;
  amenities: string[]; distanceKm: number | null;
}

export interface PlaceUnit {
  id: string; name: string; kind: string; description: string; maxGuests: number; beds: string | null; sizeM2: number | null;
  priceNightMinor: number; stayFeeMinor: number; minNights: number; amenities: string[];
  stay?: { available: number; totalMinor?: number; nights?: number; error?: string };
}

export interface PlacePhoto { id: string; unitId: string | null; key: string; caption: string | null; status: string }

export interface PlacePage {
  establishment: {
    id: string; code: string; name: string; type: string; stars: number | null; country: string; countryFr: string; countryEn: string; city: string;
    district: string | null; address: string; lat: number | null; lng: number | null; phone: string; email: string | null; description: string;
    amenities: string[]; checkinFrom: string; checkoutUntil: string; houseRules: string | null; cancellationPolicy: string; currency: string;
    status: string; verifiedAt: string | null; rating: number | null; reviews: number;
  };
  photos: PlacePhoto[];
  units: PlaceUnit[];
  reviews: { id: string; rating: number; scores: Record<string, number>; comment: string | null; ownerReply: string | null; createdAt: string; firstName: string; stayMonth: string }[];
  scores: { key: string; avg: number }[];
}

export interface PlaceBooking {
  id: string; number: string; reference: string; status: string; state: string; progress: number; payoutState: string; checkin: string; checkout: string;
  nights: number; guests: number; guestName: string; unitName: string; totalMinor: number; refundedMinor: number; currency: string;
  nightly: { date: string; priceMinor: number }[]; nightsMinor: number; stayFeeMinor: number; cancellationPolicy: string; checkinAt: string; checkoutAt: string;
  cancelledAt: string | null; cancelledBy: string | null; cancelReason: string | null; createdAt: string; establishmentId: string; establishmentCode: string;
  establishmentName: string; address: string; district: string | null; city: string; phone: string; lat: number | null; lng: number | null; photoKey: string | null;
  checkinFrom?: string; checkoutUntil?: string; onsiteName?: string | null; onsitePhone?: string | null; reviewed?: boolean; refundIfCancelled?: number | null;
}

export const SCORE_KEYS: Record<string, T> = {
  welcome: { fr: "Accueil", en: "Welcome" },
  cleanliness: { fr: "Propreté", en: "Cleanliness" },
  comfort: { fr: "Confort", en: "Comfort" },
  safety: { fr: "Sécurité", en: "Safety" },
  prices: { fr: "Respect des tarifs", en: "Fair prices" },
  equipment: { fr: "Équipements", en: "Equipment" },
  photos: { fr: "Conformité des photos", en: "Photos match" },
  staff: { fr: "Personnel", en: "Staff" },
  overall: { fr: "Séjour", en: "Stay" },
};

/** Nights between two dates (YYYY-MM-DD). */
export function nightsBetween(a: string, b: string) {
  return Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86400000);
}

export function addDays(d: string, n: number) {
  return new Date(Date.parse(`${d}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
}

export const today = () => new Date().toISOString().slice(0, 10);

export function formatDay(d: string, lang: string, withYear = false) {
  return new Intl.DateTimeFormat(lang === "en" ? "en-GB" : "fr-FR", { weekday: "short", day: "numeric", month: "short", ...(withYear ? { year: "numeric" } : {}), timeZone: "UTC" })
    .format(new Date(`${d}T00:00:00Z`));
}

const ERRORS: Record<string, T> = {
  email_required: { fr: "Ajoutez une adresse e-mail dans Paramètres pour recevoir le reçu.", en: "Add an e-mail address in Settings to get the receipt." },
  mail_unavailable: { fr: "Le reçu n'a pas pu partir. Réessayez dans un instant.", en: "The receipt could not be sent. Try again in a moment." },
  place_dates_invalid: { fr: "Choisissez une date de départ après la date d'arrivée.", en: "Pick a departure date after the arrival date." },
  place_dates_past: { fr: "La date d'arrivée est déjà passée.", en: "The arrival date has passed." },
  place_unit_not_found: { fr: "Ce logement n'est plus proposé.", en: "This room is no longer offered." },
  place_too_many_guests: { fr: "Trop de personnes pour ce logement.", en: "Too many guests for this room." },
  place_min_nights: { fr: "Ce logement demande plus de nuits.", en: "This room needs more nights." },
  place_max_nights: { fr: "Séjour trop long pour ce logement.", en: "Stay too long for this room." },
  place_not_available: { fr: "Plus de logement libre à ces dates. Essayez d'autres dates.", en: "Nothing free on these dates. Try other dates." },
  place_own_establishment: { fr: "Vous ne pouvez pas réserver dans votre propre établissement.", en: "You can't book your own property." },
  place_booking_retry: { fr: "Réessayez dans un instant.", en: "Try again in a moment." },
  place_cancel_not_allowed: { fr: "Cette réservation ne peut plus être annulée.", en: "This booking can no longer be cancelled." },
  place_cancel_too_late: { fr: "L'heure d'arrivée est passée : écrivez-nous depuis « Signaler un problème ».", en: "The arrival time has passed: write to us from \"Report a problem\"." },
  place_refund_too_high: { fr: "Le remboursement dépasse le montant payé.", en: "The refund is more than the amount paid." },
  place_clawback_insufficient: { fr: "Les revenus du propriétaire ne couvrent plus ce remboursement.", en: "The owner's earnings no longer cover this refund." },
  place_payout_not_held: { fr: "La part du propriétaire a déjà été versée ou rendue.", en: "The owner's share was already paid or refunded." },
  place_quantity_below_bookings: { fr: "Des réservations existent déjà pour plus de logements à certaines dates.", en: "Bookings already exist for more rooms on some dates." },
  place_unit_has_bookings: { fr: "Ce logement a des réservations à venir.", en: "This room has upcoming bookings." },
  place_block_conflict: { fr: "Ces dates ont déjà des réservations : impossible de les bloquer toutes.", en: "These dates already have bookings: they can't all be blocked." },
  place_nights_invalid: { fr: "Le nombre maximum de nuits doit être au moins égal au minimum.", en: "The maximum nights must be at least the minimum." },
  place_needs_unit: { fr: "Ajoutez au moins un logement avant de vérifier.", en: "Add at least one room before verifying." },
  place_needs_photo: { fr: "Validez au moins une photo avant de vérifier.", en: "Approve at least one photo before verifying." },
  place_suspended: { fr: "Votre établissement est suspendu. Contactez NOHIVO.", en: "Your property is suspended. Contact NOHIVO." },
  place_currency_locked: { fr: "Des séjours sont en cours : la devise ne peut pas changer.", en: "Stays are in progress: the currency can't change." },
  place_owner_email_missing: { fr: "Le compte du propriétaire n'a pas d'e-mail.", en: "The owner's account has no e-mail." },
  place_status_conflict: { fr: "Cette action n'est pas possible à cette étape du séjour.", en: "This action is not possible at this stage of the stay." },
  withdrawal_below_threshold: { fr: "Montant en dessous du minimum de retrait.", en: "Amount below the withdrawal minimum." },
  insufficient_funds: { fr: "Solde du portefeuille insuffisant. Rechargez-le puis réessayez.", en: "Not enough in your wallet. Top it up and try again." },
  note_required: { fr: "Écrivez la raison.", en: "Write the reason." },
  too_many_photos: { fr: "Nombre maximal de photos atteint.", en: "Maximum number of photos reached." },
  image_type_not_allowed: { fr: "Format accepté : JPG, PNG ou WEBP.", en: "Accepted formats: JPG, PNG or WEBP." },
  file_type_not_allowed: { fr: "Format accepté : PDF, JPG, PNG ou WEBP.", en: "Accepted formats: PDF, JPG, PNG or WEBP." },
  file_too_large: { fr: "Fichier trop lourd.", en: "File too large." },
  forbidden: { fr: "Votre rôle ne permet pas cette action.", en: "Your role does not allow this action." },
  city_invalid: { fr: "Choisissez la ville.", en: "Pick the city." },
  place_report_closed: { fr: "Ce dossier est clos.", en: "This case is closed." },
  place_review_exists: { fr: "Vous avez déjà donné votre avis sur ce séjour.", en: "You already reviewed this stay." },
  place_review_not_allowed: { fr: "L'avis s'ouvre une fois le séjour commencé.", en: "Reviews open once the stay has started." },
  place_review_replied: { fr: "Une réponse a déjà été publiée.", en: "A reply was already posted." },
  place_followup_answered: { fr: "Vous avez déjà répondu.", en: "You already answered." },
  place_booking_not_found: { fr: "Réservation introuvable.", en: "Booking not found." },
  place_not_found: { fr: "Établissement introuvable.", en: "Property not found." },
  too_many_requests: { fr: "Patientez une minute avant d'envoyer un autre signalement.", en: "Wait a minute before sending another report." },
};

export function placeError(lang: string, code: string, fallback: (code: string) => string) {
  const own = ERRORS[code];
  return own ? tx(lang, own) : fallback(code);
}

/** Runs an action and keeps a message, with the NOHIVO PLACE error texts first. */
export function usePlaceAction() {
  const { lang, errorText } = useI18n();
  const [msg, setMsg] = useState<{ kind: "success" | "error"; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const run = useCallback(async (fn: () => Promise<unknown>, success?: string | ((result: unknown) => string | undefined)) => {
    setMsg(null);
    setBusy(true);
    try {
      const result = await fn();
      const text = typeof success === "function" ? success(result) : success;
      if (text) setMsg({ kind: "success", text });
      return true;
    } catch (e) {
      const err = e as ApiRequestError;
      setMsg({ kind: "error", text: err.issues?.length ? errorText("validation_failed") : placeError(lang, err.code, errorText) });
      return false;
    } finally {
      setBusy(false);
    }
  }, [lang, errorText]);
  return { msg, setMsg, busy, run };
}
