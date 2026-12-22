export interface Env {
  /** Present when Hyperdrive is configured; otherwise DATABASE_URL is used. */
  HYPERDRIVE?: Hyperdrive;
  DATABASE_URL?: string;
  /** Present once the R2 bucket exists; otherwise files are kept in Postgres. */
  FILES?: R2Bucket;
  ASSETS: Fetcher;
  APP_URL: string;
  APP_ENV: "development" | "production";
  /** Optional: e-mails are sent through Resend when this key is set. */
  RESEND_API_KEY?: string;
  MAIL_FROM?: string;
  /** Optional: online wallet top-ups through Notch Pay when this key is set. */
  NOTCHPAY_PUBLIC_KEY?: string;
  /** Currencies accepted by Notch Pay, comma separated (default XAF). */
  NOTCHPAY_CURRENCIES?: string;
  /** Realtime hub (Durable Object): instant messages, incoming calls and call signalling; its "rate-shard-N" objects count requests. */
  SIGNALS?: DurableObjectNamespace<import("./realtime").SignalHub>;
  /** Optional: Cloudflare Turnstile (anti-robot box at sign-up and sign-in). Both typed by Romaric in the Cloudflare dashboard. */
  TURNSTILE_SITE_KEY?: string;
  TURNSTILE_SECRET_KEY?: string;
  /** Optional: Cloudflare Realtime TURN key, so calls also connect behind strict mobile networks. */
  TURN_KEY_ID?: string;
  TURN_KEY_API_TOKEN?: string;
  /** Optional: fixed VAPID key pair for Web Push. Without them a pair is generated once and kept in the database. */
  VAPID_PUBLIC_KEY?: string;
  VAPID_PRIVATE_KEY?: string;
  /** Optional: contact given to push services (mailto: or https: URL). */
  VAPID_SUBJECT?: string;
  /**
   * Optional: Google Maps key for the browser (Maps JavaScript API and Places API (New)), restricted in Google Cloud
   * to the site's address. Public by design; without it the GO screens use OpenStreetMap and NOHIVO's own places only.
   */
  GOOGLE_MAPS_BROWSER_KEY?: string;
  /** Optional: Geoapify key (free plan, no card) for place search with OpenStreetMap data. Ignored when the Google key is set. */
  GEOAPIFY_API_KEY?: string;
  /** Workers AI (binding, no key): NOHIVO SMART SEARCH and Assistant NOHIVO. Optional: without it, rules only and no assistant. */
  AI?: Ai;
}

export interface SessionUser {
  id: string;
  email: string | null;
  phone: string | null;
  firstName: string;
  lastName: string;
  countryCode: string;
  cityId: string | null;
  language: string;
  status: "active" | "suspended" | "disabled";
  /** AD00001, PR00001 or UL00001. */
  memberId: string;
  /** Null while the account waits for activation (first personal order paid). */
  activatedAt: Date | null;
  /** End of the partnership of a user (90 days from the first order, +30 days per paid order); null before it. */
  partnerUntil: Date | null;
  /** Workers and the NOHIVO team: their partnership never ends. */
  partnerExempt: boolean;
  emailVerifiedAt: Date | null;
  /** Profile photo (every account). */
  avatarKey: string | null;
  /** WhatsApp contact (E.164); missing on accounts created before it was asked. */
  whatsapp: string | null;
  /** Banner of the public profile (professionals and companies only). */
  bannerKey: string | null;
  /** Blue badge granted by the administration. */
  blueBadge: boolean;
  /** Gold crown of merit granted by the administration. */
  meritCrown: boolean;
  roles: string[];
  adminRole: string | null;
  /** Country an administrator works for; null = every country. */
  adminCountry: string | null;
  /** Countries and cities an administrator works for (empty = every country). A zone with a city covers that city only. */
  adminZones: { country: string; city: string | null }[];
  permissions: string[];
  /** Approved rider or driver (NOHIVO RIDE): higher request limit. */
  courier: boolean;
  /**
   * Double verification. admin: "ok" when the administrator confirmed the second factor recently enough; "setup" when no
   * authentication app is linked yet; "verify" when the code must be typed again. Until "ok", the administrator's permissions are empty.
   */
  security: { twoFactor: boolean; admin: "ok" | "setup" | "verify" | null };
}

export type AppEnv = {
  Bindings: Env;
  Variables: {
    db: import("./db/client").Database;
    user: SessionUser | null;
    sessionId: string | null;
    /** Session signed in with the password whose second factor is still to be typed: only /auth/2fa/verify accepts it. */
    mfaPendingUserId: string | null;
  };
};
