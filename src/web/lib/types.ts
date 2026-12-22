export interface User {
  id: string;
  email: string | null;
  phone: string | null;
  firstName: string;
  lastName: string;
  countryCode: string;
  cityId: string | null;
  language: "fr" | "en";
  status: string;
  /** AD00001, PR00001 or UL00001. */
  memberId: string;
  /** Null while the account waits for activation (first personal order paid). */
  activatedAt: string | null;
  /** End of the partnership of a user (90 days from the first order, +30 days per paid order); null before it. */
  partnerUntil: string | null;
  /** Workers and the NOHIVO team: their partnership never ends. */
  partnerExempt: boolean;
  emailVerifiedAt: string | null;
  /** Profile photo (every account). */
  avatarKey: string | null;
  /** WhatsApp contact (E.164); missing on accounts created before it was asked. */
  whatsapp: string | null;
  /** Banner of the public profile (professionals and companies only). */
  bannerKey: string | null;
  /** Blue badge granted by the administration. */
  blueBadge: boolean;
  /** Gold crown of merit granted by the administration. */
  meritCrown?: boolean;
  roles: string[];
  adminRole: string | null;
  permissions: string[];
  /** Approved rider or driver. */
  courier?: boolean;
  /** Double verification; admin: "setup" (no app linked yet), "verify" (code to type again) or "ok". */
  security?: { twoFactor: boolean; admin: "ok" | "setup" | "verify" | null };
}

export interface Country {
  code: string;
  name: string;
  phonePrefix: string;
  currencyCode: string;
  defaultLanguage: string;
  timezone: string;
  launched: boolean;
}

export interface City {
  id: string;
  name: string;
  slug: string;
  lat: number;
  lng: number;
  /** Open for orders: the city and its country are both launched. */
  launched?: boolean;
}

export interface Trade {
  id: string;
  slug: string;
  name: string;
  childCare?: boolean;
  skills?: string | null;
  requiredDocuments?: string[];
}

export interface Category {
  id: string;
  slug: string;
  icon: string;
  name: string;
  module?: "workers" | "home";
  familySlug?: string | null;
  familyName?: string | null;
  trades: Trade[];
}

export interface ProCard {
  id: string;
  slug: string;
  displayName: string;
  headline: string | null;
  kind: string;
  verified: boolean;
  /** Blue badge granted by the administration. */
  blueBadge: boolean;
  /** Gold crown of merit granted by the administration. */
  meritCrown?: boolean;
  ratingAvg: number;
  ratingCount: number;
  completedJobs: number;
  offersHome: boolean;
  offersWorkshop: boolean;
  boosted: boolean;
  city: string;
  avatarKey: string | null;
  coverKey: string | null;
  distanceKm: string | null;
  trades: string[] | null;
  priceFrom: { amountMinor: number; currency: string; unit: string } | null;
}
