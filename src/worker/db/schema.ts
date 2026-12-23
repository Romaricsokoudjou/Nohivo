import { sql } from "drizzle-orm";
import {
  bigint,
  boolean,
  char,
  check,
  customType,
  date,
  doublePrecision,
  index,
  integer,
  jsonb,
  numeric,
  pgEnum,
  pgTable,
  primaryKey,
  smallint,
  text,
  time,
  timestamp,
  uniqueIndex,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";

/**
 * Geographic point stored as PostGIS geography(Point, 4326).
 * Written as { lng, lat } and read back as { lng, lat }.
 */
export const geoPoint = customType<{ data: { lng: number; lat: number }; driverData: string }>({
  dataType() {
    return "geography(Point, 4326)";
  },
  toDriver(value) {
    return sql`ST_SetSRID(ST_MakePoint(${value.lng}, ${value.lat}), 4326)::geography` as unknown as string;
  },
});

const id = () => uuid("id").primaryKey().default(sql`gen_random_uuid()`);
const createdAt = () => timestamp("created_at", { withTimezone: true }).notNull().defaultNow();
const updatedAt = () => timestamp("updated_at", { withTimezone: true }).notNull().defaultNow();

/* ------------------------------------------------------------------ */
/* Enums                                                               */
/* ------------------------------------------------------------------ */

export const userStatus = pgEnum("user_status", ["active", "suspended", "disabled"]);
export const userRole = pgEnum("user_role", ["client", "pro", "company_member"]);
export const proKind = pgEnum("pro_kind", ["independent", "artisan", "technician", "company", "car_rental", "real_estate", "restaurant"]);
export const verificationStatus = pgEnum("verification_status", [
  "draft",
  "pending",
  "in_review",
  "approved",
  "rejected",
]);
export const documentKind = pgEnum("document_kind", [
  "identity",
  "business_registration",
  "certificate",
  "insurance",
  "other",
  // Romaric, 2026-12-16: the back of the ID card, a photo of the person holding it, and a recommendation.
  "identity_back",
  "identity_selfie",
  "recommendation",
]);
export const documentStatus = pgEnum("document_status", ["pending", "approved", "rejected"]);
export const serviceLocation = pgEnum("service_location", ["at_home", "at_workshop", "online"]);
export const priceUnit = pgEnum("price_unit", ["fixed", "hourly", "from", "on_quote", "daily", "per_job"]);
export const requestStatus = pgEnum("request_status", [
  "open",
  "quoted",
  "booked",
  "cancelled",
  "expired",
]);
export const quoteStatus = pgEnum("quote_status", ["sent", "accepted", "declined", "withdrawn"]);
export const bookingStatus = pgEnum("booking_status", [
  "pending",
  "accepted",
  "on_the_way",
  "arrived",
  "declined",
  "in_progress",
  "completed",
  "confirmed",
  "cancelled",
  "disputed",
]);
export const disputeStatus = pgEnum("dispute_status", ["open", "investigating", "resolved", "rejected"]);
export const reportStatus = pgEnum("report_status", ["open", "reviewed", "dismissed"]);
export const commissionStatus = pgEnum("commission_status", ["due", "paid", "waived"]);
export const paymentStatus = pgEnum("payment_status", ["pending", "succeeded", "failed", "refunded"]);
export const notificationChannel = pgEnum("notification_channel", ["in_app", "email", "sms", "whatsapp", "push"]);
export const walletTxKind = pgEnum("wallet_tx_kind", [
  "topup",
  "booking_payment",
  "booking_refund",
  "booking_earning",
  "commission",
  "withdrawal",
  "withdrawal_reversal",
  "adjustment",
  "subscription",
]);
export const topupStatus = pgEnum("topup_status", ["pending", "succeeded", "failed", "cancelled"]);
export const withdrawalStatus = pgEnum("withdrawal_status", ["pending", "paid", "rejected", "cancelled"]);
export const companyMemberRole = pgEnum("company_member_role", ["owner", "manager", "technician"]);

/* ------------------------------------------------------------------ */
/* International reference data                                        */
/* ------------------------------------------------------------------ */

export const currencies = pgTable("currencies", {
  code: char("code", { length: 3 }).primaryKey(), // ISO 4217
  name: varchar("name", { length: 80 }).notNull(),
  symbol: varchar("symbol", { length: 8 }).notNull(),
  minorUnits: smallint("minor_units").notNull().default(2),
  active: boolean("active").notNull().default(true),
});

export const exchangeRates = pgTable(
  "exchange_rates",
  {
    base: char("base", { length: 3 }).notNull().references(() => currencies.code),
    quote: char("quote", { length: 3 }).notNull().references(() => currencies.code),
    rate: numeric("rate", { precision: 20, scale: 10 }).notNull(),
    source: varchar("source", { length: 40 }).notNull(),
    fetchedAt: timestamp("fetched_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.base, t.quote] })],
);

export const languages = pgTable("languages", {
  code: varchar("code", { length: 8 }).primaryKey(), // BCP 47, e.g. fr, en
  name: varchar("name", { length: 60 }).notNull(),
  nativeName: varchar("native_name", { length: 60 }).notNull(),
  active: boolean("active").notNull().default(true),
});

export const countries = pgTable("countries", {
  code: char("code", { length: 2 }).primaryKey(), // ISO 3166-1 alpha-2
  nameFr: varchar("name_fr", { length: 100 }).notNull(),
  nameEn: varchar("name_en", { length: 100 }).notNull(),
  phonePrefix: varchar("phone_prefix", { length: 8 }).notNull(),
  currencyCode: char("currency_code", { length: 3 }).notNull().references(() => currencies.code),
  defaultLanguage: varchar("default_language", { length: 8 }).notNull().references(() => languages.code),
  timezone: varchar("timezone", { length: 64 }).notNull(),
  /** Visible in country selectors and searchable. */
  active: boolean("active").notNull().default(false),
  /** Commercial launch done (marketing, payment methods configured). */
  launched: boolean("launched").notNull().default(false),
  /** Local rules shown to users: terms, legal notices, regulated trades. */
  legalNotes: text("legal_notes"),
  paymentMethods: jsonb("payment_methods").$type<string[]>().notNull().default(sql`'[]'::jsonb`),
  /** NOHIVO accounts that receive wallet top-ups sent by Mobile Money or bank transfer. */
  collectionAccounts: jsonb("collection_accounts")
    .$type<{ method: string; number: string; holder: string }[]>()
    .notNull()
    .default(sql`'[]'::jsonb`),
});

export const regions = pgTable(
  "regions",
  {
    id: id(),
    countryCode: char("country_code", { length: 2 }).notNull().references(() => countries.code),
    name: varchar("name", { length: 120 }).notNull(),
  },
  (t) => [uniqueIndex("regions_country_name_uq").on(t.countryCode, t.name)],
);

export const cities = pgTable(
  "cities",
  {
    id: id(),
    countryCode: char("country_code", { length: 2 }).notNull().references(() => countries.code),
    regionId: uuid("region_id").references(() => regions.id),
    name: varchar("name", { length: 120 }).notNull(),
    slug: varchar("slug", { length: 140 }).notNull(),
    location: geoPoint("location").notNull(),
    timezone: varchar("timezone", { length: 64 }).notNull(),
    active: boolean("active").notNull().default(true),
    /** Open for orders (requests, deliveries, rides) when its country is launched too. */
    launched: boolean("launched").notNull().default(false),
  },
  (t) => [
    uniqueIndex("cities_country_slug_uq").on(t.countryCode, t.slug),
    index("cities_location_gix").using("gist", t.location),
  ],
);

/* ------------------------------------------------------------------ */
/* Accounts                                                            */
/* ------------------------------------------------------------------ */

export const users = pgTable(
  "users",
  {
    id: id(),
    email: varchar("email", { length: 254 }),
    phone: varchar("phone", { length: 20 }), // E.164
    passwordHash: text("password_hash").notNull(),
    firstName: varchar("first_name", { length: 80 }).notNull(),
    lastName: varchar("last_name", { length: 80 }).notNull(),
    avatarKey: text("avatar_key"),
    /** Background picture behind the name on the public profile (migration 0058). */
    coverKey: text("cover_key"),
    /** WhatsApp contact (E.164), asked at sign-up. Not a login identifier, and not unique. */
    whatsapp: varchar("whatsapp", { length: 20 }),
    /** Date of birth, asked to professionals at sign-up (identity check, minimum age). */
    birthDate: date("birth_date"),
    countryCode: char("country_code", { length: 2 }).notNull().references(() => countries.code),
    cityId: uuid("city_id").references(() => cities.id),
    language: varchar("language", { length: 8 }).notNull().references(() => languages.code),
    emailVerifiedAt: timestamp("email_verified_at", { withTimezone: true }),
    phoneVerifiedAt: timestamp("phone_verified_at", { withTimezone: true }),
    status: userStatus("status").notNull().default("active"),
    adminRoleId: uuid("admin_role_id").references(() => adminRoles.id),
    referralCode: varchar("referral_code", { length: 12 }),
    /** Member identifier: AD00001 (administrator), PR00001 (professional), UL00001 (user). Also the referral code. */
    memberId: varchar("member_id", { length: 12 }).notNull(),
    /** Empty while the account waits for activation (first personal order paid). */
    activatedAt: timestamp("activated_at", { withTimezone: true }),
    /** End of the user's partnership (90 days at the first order, +30 days per paid order). Null for workers and team. */
    partnerUntil: timestamp("partner_until", { withTimezone: true }),
    partnerRemindedFor: timestamp("partner_reminded_for", { withTimezone: true }),
    partnerEndedFor: timestamp("partner_ended_for", { withTimezone: true }),
    /** Last reset of the name-change limits by the administration: earlier changes no longer count. */
    nameChangeResetAt: timestamp("name_change_reset_at", { withTimezone: true }),
    /** Blue badge, granted or removed by the administration to any account, verified or not. */
    blueBadgeAt: timestamp("blue_badge_at", { withTimezone: true }),
    blueBadgeBy: uuid("blue_badge_by"),
    /** Gold crown of merit, granted or removed by the administration (Romaric, 2026-12-21). */
    meritCrownAt: timestamp("merit_crown_at", { withTimezone: true }),
    meritCrownBy: uuid("merit_crown_by"),
    /** NOHIVO LINGERIE: when the client confirmed being 18 or older at the door of the Intime space (migration 0088). */
    intimateAdultAt: timestamp("intimate_adult_at", { withTimezone: true }),
    /** The client hid the Intime space (Paramètres › Confidentialité). */
    intimateHidden: boolean("intimate_hidden").notNull().default(false),
    /** Names of Intime articles hidden in Activité and in notifications. */
    intimateHideNames: boolean("intimate_hide_names").notNull().default(true),
    /** Account deleted by the administration: personal data wiped, history kept without a name. */
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
    deletedBy: uuid("deleted_by"),
    lastLoginAt: timestamp("last_login_at", { withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex("users_email_uq").on(sql`lower(${t.email})`),
    uniqueIndex("users_phone_uq").on(t.phone),
    uniqueIndex("users_member_id_uq").on(t.memberId),
  ],
);

export const userRoles = pgTable(
  "user_roles",
  {
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    role: userRole("role").notNull(),
    createdAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.role] })],
);

export const sessions = pgTable(
  "sessions",
  {
    id: id(),
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    tokenHash: char("token_hash", { length: 64 }).notNull(),
    userAgent: text("user_agent"),
    ip: varchar("ip", { length: 64 }),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    /** Signed in with the password but the second factor (authentication app) is not typed yet: the session opens nothing. */
    mfaPending: boolean("mfa_pending").notNull().default(false),
    /** Last time the second factor was confirmed on this session (administrators must confirm it again after a few hours). */
    mfaVerifiedAt: timestamp("mfa_verified_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("sessions_token_uq").on(t.tokenHash), index("sessions_user_idx").on(t.userId)],
);

/** Passkeys (fingerprint or face on a device): one per device, the private key never leaves it. */
export const passkeys = pgTable(
  "passkeys",
  {
    id: id(),
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    credentialId: text("credential_id").notNull(),
    publicKey: text("public_key").notNull(),
    counter: bigint("counter", { mode: "number" }).notNull().default(0),
    transports: text("transports").array(),
    deviceName: varchar("device_name", { length: 80 }),
    createdAt: createdAt(),
    lastUsedAt: timestamp("last_used_at", { withTimezone: true }),
  },
  (t) => [uniqueIndex("passkeys_credential_uq").on(t.credentialId), index("passkeys_user_idx").on(t.userId)],
);

/** One-time WebAuthn challenges (5 minutes): adding a passkey, or signing in with one. */
export const webauthnChallenges = pgTable(
  "webauthn_challenges",
  {
    id: id(),
    userId: uuid("user_id").references(() => users.id, { onDelete: "cascade" }),
    purpose: varchar("purpose", { length: 20 }).notNull(),
    challenge: text("challenge").notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    createdAt: createdAt(),
  },
  (t) => [index("webauthn_challenges_expires_idx").on(t.expiresAt)],
);

export const verificationCodes = pgTable(
  "verification_codes",
  {
    id: id(),
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    purpose: varchar("purpose", { length: 30 }).notNull(), // verify_email, verify_phone, reset_password
    target: varchar("target", { length: 254 }).notNull(),
    codeHash: char("code_hash", { length: 64 }).notNull(),
    attempts: smallint("attempts").notNull().default(0),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    usedAt: timestamp("used_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [index("verification_codes_user_idx").on(t.userId, t.purpose)],
);

export const addresses = pgTable("addresses", {
  id: id(),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  label: varchar("label", { length: 60 }),
  cityId: uuid("city_id").notNull().references(() => cities.id),
  line: varchar("line", { length: 255 }).notNull(),
  landmark: varchar("landmark", { length: 255 }),
  location: geoPoint("location"),
  createdAt: createdAt(),
});

/* ------------------------------------------------------------------ */
/* Administration                                                      */
/* ------------------------------------------------------------------ */

export const adminRoles = pgTable("admin_roles", {
  id: id(),
  key: varchar("key", { length: 40 }).notNull().unique(),
  name: varchar("name", { length: 80 }).notNull(),
  description: text("description"),
});

export const adminPermissions = pgTable("admin_permissions", {
  key: varchar("key", { length: 60 }).primaryKey(),
  description: text("description").notNull(),
});

export const adminRolePermissions = pgTable(
  "admin_role_permissions",
  {
    roleId: uuid("role_id").notNull().references(() => adminRoles.id, { onDelete: "cascade" }),
    permission: varchar("permission", { length: 60 }).notNull().references(() => adminPermissions.key, { onDelete: "cascade" }),
  },
  (t) => [primaryKey({ columns: [t.roleId, t.permission] })],
);

export const auditLogs = pgTable(
  "audit_logs",
  {
    id: id(),
    actorId: uuid("actor_id").references(() => users.id),
    action: varchar("action", { length: 80 }).notNull(),
    entityType: varchar("entity_type", { length: 60 }).notNull(),
    entityId: varchar("entity_id", { length: 80 }),
    details: jsonb("details"),
    ip: varchar("ip", { length: 64 }),
    createdAt: createdAt(),
  },
  (t) => [index("audit_logs_entity_idx").on(t.entityType, t.entityId), index("audit_logs_created_idx").on(t.createdAt)],
);

export const adminTaskStatus = pgEnum("admin_task_status", ["todo", "in_progress", "done", "cancelled"]);
export const adminTaskPriority = pgEnum("admin_task_priority", ["low", "normal", "high", "urgent"]);

/** Work handed by an administrator to another administrative account. */
export const adminTasks = pgTable(
  "admin_tasks",
  {
    id: id(),
    title: varchar("title", { length: 160 }).notNull(),
    description: text("description"),
    /** verification, dispute, report, finance, catalog, support, other */
    category: varchar("category", { length: 30 }).notNull().default("other"),
    priority: adminTaskPriority("priority").notNull().default("normal"),
    status: adminTaskStatus("status").notNull().default("todo"),
    assigneeId: uuid("assignee_id").notNull().references(() => users.id),
    createdBy: uuid("created_by").notNull().references(() => users.id),
    dueAt: timestamp("due_at", { withTimezone: true }),
    /** Optional in-app link to the item concerned, e.g. /admin/verifications/... */
    link: varchar("link", { length: 255 }),
    completedAt: timestamp("completed_at", { withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("admin_tasks_assignee_idx").on(t.assigneeId, t.status), index("admin_tasks_status_idx").on(t.status, t.dueAt)],
);

export const adminTaskNotes = pgTable(
  "admin_task_notes",
  {
    id: id(),
    taskId: uuid("task_id").notNull().references(() => adminTasks.id, { onDelete: "cascade" }),
    authorId: uuid("author_id").notNull().references(() => users.id),
    body: text("body").notNull(),
    createdAt: createdAt(),
  },
  (t) => [index("admin_task_notes_task_idx").on(t.taskId, t.createdAt)],
);

/* ------------------------------------------------------------------ */
/* Catalogue                                                           */
/* ------------------------------------------------------------------ */

export const categories = pgTable("categories", {
  id: id(),
  slug: varchar("slug", { length: 80 }).notNull().unique(),
  icon: varchar("icon", { length: 40 }).notNull().default("tools"),
  sortOrder: integer("sort_order").notNull().default(0),
  active: boolean("active").notNull().default(true),
  /** WORKERS or HOME SERVICES: one list of trades feeds both modules (Romaric, 2026-12-22). */
  module: varchar("module", { length: 12 }).notNull().default("workers"),
  /** The family of trades this category belongs to; a family has no trades of its own. */
  parentId: uuid("parent_id"),
  createdAt: createdAt(),
});

export const categoryTranslations = pgTable(
  "category_translations",
  {
    categoryId: uuid("category_id").notNull().references(() => categories.id, { onDelete: "cascade" }),
    language: varchar("language", { length: 8 }).notNull().references(() => languages.code),
    name: varchar("name", { length: 120 }).notNull(),
    description: text("description"),
  },
  (t) => [primaryKey({ columns: [t.categoryId, t.language] })],
);

export const trades = pgTable(
  "trades",
  {
    id: id(),
    categoryId: uuid("category_id").notNull().references(() => categories.id),
    slug: varchar("slug", { length: 100 }).notNull().unique(),
    sortOrder: integer("sort_order").notNull().default(0),
    active: boolean("active").notNull().default(true),
    /** Trades that require extra checks (e.g. phone unlocking). */
    regulated: boolean("regulated").notNull().default(false),
    /** Childcare trades of HOME SERVICES: reinforced checks. */
    childCare: boolean("child_care").notNull().default(false),
    /** Skills offered to the professional for this trade, comma-separated. */
    skills: text("skills"),
    /** Documents asked on top of the identity papers: certificate, insurance, business_registration. */
    requiredDocuments: jsonb("required_documents").$type<string[]>().notNull().default([]),
    createdAt: createdAt(),
  },
  (t) => [index("trades_category_idx").on(t.categoryId)],
);

export const tradeTranslations = pgTable(
  "trade_translations",
  {
    tradeId: uuid("trade_id").notNull().references(() => trades.id, { onDelete: "cascade" }),
    language: varchar("language", { length: 8 }).notNull().references(() => languages.code),
    name: varchar("name", { length: 120 }).notNull(),
    keywords: text("keywords"),
  },
  (t) => [
    primaryKey({ columns: [t.tradeId, t.language] }),
    index("trade_translations_name_trgm").using("gin", sql`${t.name} gin_trgm_ops`),
  ],
);

/* ------------------------------------------------------------------ */
/* Companies                                                           */
/* ------------------------------------------------------------------ */

export const companies = pgTable("companies", {
  id: id(),
  ownerId: uuid("owner_id").notNull().references(() => users.id),
  name: varchar("name", { length: 160 }).notNull(),
  slug: varchar("slug", { length: 180 }).notNull().unique(),
  description: text("description"),
  logoKey: text("logo_key"),
  countryCode: char("country_code", { length: 2 }).notNull().references(() => countries.code),
  registrationNumber: varchar("registration_number", { length: 80 }),
  phone: varchar("phone", { length: 20 }),
  email: varchar("email", { length: 254 }),
  website: varchar("website", { length: 255 }),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export const companyBranches = pgTable(
  "company_branches",
  {
    id: id(),
    companyId: uuid("company_id").notNull().references(() => companies.id, { onDelete: "cascade" }),
    name: varchar("name", { length: 160 }).notNull(),
    cityId: uuid("city_id").notNull().references(() => cities.id),
    address: varchar("address", { length: 255 }).notNull(),
    location: geoPoint("location"),
    phone: varchar("phone", { length: 20 }),
    isWorkshop: boolean("is_workshop").notNull().default(true),
    createdAt: createdAt(),
  },
  (t) => [index("company_branches_location_gix").using("gist", t.location)],
);

export const companyMembers = pgTable(
  "company_members",
  {
    companyId: uuid("company_id").notNull().references(() => companies.id, { onDelete: "cascade" }),
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    role: companyMemberRole("role").notNull().default("technician"),
    branchId: uuid("branch_id").references(() => companyBranches.id),
    createdAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.companyId, t.userId] })],
);

/* ------------------------------------------------------------------ */
/* Professionals                                                       */
/* ------------------------------------------------------------------ */

export const proProfiles = pgTable(
  "pro_profiles",
  {
    id: id(),
    userId: uuid("user_id").notNull().unique().references(() => users.id, { onDelete: "cascade" }),
    companyId: uuid("company_id").references(() => companies.id),
    kind: proKind("kind").notNull().default("independent"),
    displayName: varchar("display_name", { length: 160 }).notNull(),
    slug: varchar("slug", { length: 180 }).notNull().unique(),
    headline: varchar("headline", { length: 200 }),
    bio: text("bio"),
    yearsExperience: smallint("years_experience"),
    countryCode: char("country_code", { length: 2 }).notNull().references(() => countries.code),
    cityId: uuid("city_id").notNull().references(() => cities.id),
    workshopAddress: varchar("workshop_address", { length: 255 }),
    /** District of the professional's base (quartier). */
    neighborhood: varchar("neighborhood", { length: 120 }),
    /** Languages the professional speaks with clients, as codes (fr, en, ewo...). */
    spokenLanguages: text("spoken_languages").array().notNull().default(sql`'{}'::text[]`),
    location: geoPoint("location"),
    /** Distance the professional travels around their base, in kilometres. */
    travelRadiusKm: smallint("travel_radius_km").notNull().default(10),
    offersHomeService: boolean("offers_home_service").notNull().default(true),
    offersWorkshopService: boolean("offers_workshop_service").notNull().default(false),
    publicPhone: varchar("public_phone", { length: 20 }),
    /** Banner of the public profile (professionals and companies). */
    bannerKey: text("banner_key"),
    verificationStatus: verificationStatus("verification_status").notNull().default("draft"),
    verifiedAt: timestamp("verified_at", { withTimezone: true }),
    verifiedBy: uuid("verified_by").references(() => users.id),
    rejectionReason: text("rejection_reason"),
    /** When the file was last sent for verification. */
    submittedAt: timestamp("submitted_at", { withTimezone: true }),
    /** An administrator opened the file: the account shows "Vérification en cours". */
    reviewStartedAt: timestamp("review_started_at", { withTimezone: true }),
    reviewStartedBy: uuid("review_started_by").references(() => users.id),
    /** Additional documents or information requested by an administrator, with the reason. */
    infoRequest: text("info_request"),
    infoRequestedAt: timestamp("info_requested_at", { withTimezone: true }),
    infoRequestDocuments: text("info_request_documents").array(),
    /** Who recommends the professional, reachable by WhatsApp or call (phone) or by e-mail. */
    refereeName: varchar("referee_name", { length: 120 }),
    refereePhone: varchar("referee_phone", { length: 30 }),
    refereeEmail: varchar("referee_email", { length: 160 }),
    /** IMEI and serial number of the phone that carries NOHIVO WORKERS, typed at registration (Romaric, 2026-12-16). */
    deviceImei: varchar("device_imei", { length: 15 }),
    deviceSerial: varchar("device_serial", { length: 40 }),
    published: boolean("published").notNull().default(false),
    ratingAvg: numeric("rating_avg", { precision: 3, scale: 2 }).notNull().default("0"),
    ratingCount: integer("rating_count").notNull().default(0),
    completedJobs: integer("completed_jobs").notNull().default(0),
    premiumUntil: timestamp("premium_until", { withTimezone: true }),
    boostedUntil: timestamp("boosted_until", { withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("pro_profiles_city_idx").on(t.cityId),
    index("pro_profiles_location_gix").using("gist", t.location),
  ],
);

export const proTrades = pgTable(
  "pro_trades",
  {
    proId: uuid("pro_id").notNull().references(() => proProfiles.id, { onDelete: "cascade" }),
    tradeId: uuid("trade_id").notNull().references(() => trades.id),
    isPrimary: boolean("is_primary").notNull().default(false),
  },
  (t) => [primaryKey({ columns: [t.proId, t.tradeId] }), index("pro_trades_trade_idx").on(t.tradeId)],
);

export const proServiceAreas = pgTable(
  "pro_service_areas",
  {
    proId: uuid("pro_id").notNull().references(() => proProfiles.id, { onDelete: "cascade" }),
    cityId: uuid("city_id").notNull().references(() => cities.id),
  },
  (t) => [primaryKey({ columns: [t.proId, t.cityId] })],
);

export const proAvailability = pgTable("pro_availability", {
  id: id(),
  proId: uuid("pro_id").notNull().references(() => proProfiles.id, { onDelete: "cascade" }),
  weekday: smallint("weekday").notNull(), // 0 = Sunday
  startTime: time("start_time").notNull(),
  endTime: time("end_time").notNull(),
});

export const proPhotos = pgTable("pro_photos", {
  id: id(),
  proId: uuid("pro_id").notNull().references(() => proProfiles.id, { onDelete: "cascade" }),
  objectKey: text("object_key").notNull(),
  caption: varchar("caption", { length: 200 }),
  sortOrder: integer("sort_order").notNull().default(0),
  createdAt: createdAt(),
});

export const proDocuments = pgTable("pro_documents", {
  id: id(),
  proId: uuid("pro_id").notNull().references(() => proProfiles.id, { onDelete: "cascade" }),
  kind: documentKind("kind").notNull(),
  objectKey: text("object_key").notNull(),
  fileName: varchar("file_name", { length: 200 }).notNull(),
  status: documentStatus("status").notNull().default("pending"),
  reviewedBy: uuid("reviewed_by").references(() => users.id),
  reviewedAt: timestamp("reviewed_at", { withTimezone: true }),
  reviewNote: text("review_note"),
  createdAt: createdAt(),
});

export const proPrices = pgTable("pro_prices", {
  id: id(),
  proId: uuid("pro_id").notNull().references(() => proProfiles.id, { onDelete: "cascade" }),
  tradeId: uuid("trade_id").references(() => trades.id),
  label: varchar("label", { length: 160 }).notNull(),
  unit: priceUnit("unit").notNull().default("fixed"),
  amountMinor: bigint("amount_minor", { mode: "number" }),
  currencyCode: char("currency_code", { length: 3 }).notNull().references(() => currencies.code),
  /** What the service includes. */
  description: text("description"),
  /** Conditions: travel costs, parts not included, deposit, guarantee... */
  conditions: text("conditions"),
  sortOrder: integer("sort_order").notNull().default(0),
  /** Hidden by an administrator (non-compliant service): clients no longer see it. */
  hiddenAt: timestamp("hidden_at", { withTimezone: true }),
  hiddenBy: uuid("hidden_by").references(() => users.id),
  hiddenReason: text("hidden_reason"),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

/* ------------------------------------------------------------------ */
/* Requests, quotes, bookings                                          */
/* ------------------------------------------------------------------ */

export const serviceRequests = pgTable(
  "service_requests",
  {
    id: id(),
    clientId: uuid("client_id").notNull().references(() => users.id),
    tradeId: uuid("trade_id").notNull().references(() => trades.id),
    /** Set when the client addresses one professional directly. */
    proId: uuid("pro_id").references(() => proProfiles.id),
    cityId: uuid("city_id").notNull().references(() => cities.id),
    location: serviceLocation("location").notNull(),
    address: varchar("address", { length: 255 }),
    title: varchar("title", { length: 160 }).notNull(),
    description: text("description").notNull(),
    wantsQuote: boolean("wants_quote").notNull().default(false),
    preferredDate: date("preferred_date"),
    preferredTime: varchar("preferred_time", { length: 40 }),
    status: requestStatus("status").notNull().default("open"),
    /** Reason given by the professional who declined the request (shown to the client). */
    declineReason: text("decline_reason"),
    declinedAt: timestamp("declined_at", { withTimezone: true }),
    /** Position shared by the client for a job at home, for the map and the route. */
    clientLat: doublePrecision("client_lat"),
    clientLng: doublePrecision("client_lng"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("service_requests_client_idx").on(t.clientId), index("service_requests_pro_idx").on(t.proId)],
);

export const requestPhotos = pgTable("request_photos", {
  id: id(),
  requestId: uuid("request_id").notNull().references(() => serviceRequests.id, { onDelete: "cascade" }),
  objectKey: text("object_key").notNull(),
  createdAt: createdAt(),
});

export const quotes = pgTable("quotes", {
  id: id(),
  requestId: uuid("request_id").notNull().references(() => serviceRequests.id, { onDelete: "cascade" }),
  proId: uuid("pro_id").notNull().references(() => proProfiles.id),
  amountMinor: bigint("amount_minor", { mode: "number" }).notNull(),
  currencyCode: char("currency_code", { length: 3 }).notNull().references(() => currencies.code),
  message: text("message"),
  validUntil: date("valid_until"),
  status: quoteStatus("status").notNull().default("sent"),
  createdAt: createdAt(),
});

export const bookings = pgTable(
  "bookings",
  {
    id: id(),
    requestId: uuid("request_id").references(() => serviceRequests.id),
    quoteId: uuid("quote_id").references(() => quotes.id),
    clientId: uuid("client_id").notNull().references(() => users.id),
    proId: uuid("pro_id").notNull().references(() => proProfiles.id),
    assignedMemberId: uuid("assigned_member_id").references(() => users.id),
    tradeId: uuid("trade_id").notNull().references(() => trades.id),
    cityId: uuid("city_id").notNull().references(() => cities.id),
    location: serviceLocation("location").notNull(),
    address: varchar("address", { length: 255 }),
    scheduledAt: timestamp("scheduled_at", { withTimezone: true }).notNull(),
    priceMinor: bigint("price_minor", { mode: "number" }),
    currencyCode: char("currency_code", { length: 3 }).notNull().references(() => currencies.code),
    status: bookingStatus("status").notNull().default("pending"),
    completedAt: timestamp("completed_at", { withTimezone: true }),
    confirmedAt: timestamp("confirmed_at", { withTimezone: true }),
    cancelReason: text("cancel_reason"),
    /** Estimated travel time announced by the professional when leaving. */
    etaMinutes: smallint("eta_minutes"),
    onTheWayAt: timestamp("on_the_way_at", { withTimezone: true }),
    arrivedAt: timestamp("arrived_at", { withTimezone: true }),
    /** Amount the client paid from the wallet, held by NOHIVO until the job is confirmed. */
    paidMinor: bigint("paid_minor", { mode: "number" }),
    /** unpaid, held (paid and kept by NOHIVO), released (sent to the pro) or refunded (back to the client). */
    paymentState: varchar("payment_state", { length: 20 }).notNull().default("unpaid"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("bookings_client_idx").on(t.clientId),
    index("bookings_pro_idx").on(t.proId, t.scheduledAt),
  ],
);

export const bookingStatusHistory = pgTable("booking_status_history", {
  id: id(),
  bookingId: uuid("booking_id").notNull().references(() => bookings.id, { onDelete: "cascade" }),
  fromStatus: bookingStatus("from_status"),
  toStatus: bookingStatus("to_status").notNull(),
  actorId: uuid("actor_id").references(() => users.id),
  note: text("note"),
  createdAt: createdAt(),
});

export const reviews = pgTable(
  "reviews",
  {
    id: id(),
    bookingId: uuid("booking_id").notNull().unique().references(() => bookings.id),
    proId: uuid("pro_id").notNull().references(() => proProfiles.id),
    clientId: uuid("client_id").notNull().references(() => users.id),
    rating: smallint("rating").notNull(),
    comment: text("comment"),
    proReply: text("pro_reply"),
    hidden: boolean("hidden").notNull().default(false),
    createdAt: createdAt(),
  },
  (t) => [index("reviews_pro_idx").on(t.proId)],
);

export const disputes = pgTable("disputes", {
  id: id(),
  bookingId: uuid("booking_id").notNull().references(() => bookings.id),
  openedBy: uuid("opened_by").notNull().references(() => users.id),
  reason: varchar("reason", { length: 80 }).notNull(),
  description: text("description").notNull(),
  status: disputeStatus("status").notNull().default("open"),
  resolution: text("resolution"),
  handledBy: uuid("handled_by").references(() => users.id),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export const reports = pgTable("reports", {
  id: id(),
  reporterId: uuid("reporter_id").notNull().references(() => users.id),
  entityType: varchar("entity_type", { length: 40 }).notNull(), // pro, review, message, user
  entityId: uuid("entity_id").notNull(),
  reason: varchar("reason", { length: 80 }).notNull(),
  details: text("details"),
  status: reportStatus("status").notNull().default("open"),
  handledBy: uuid("handled_by").references(() => users.id),
  createdAt: createdAt(),
});

/* ------------------------------------------------------------------ */
/* Messaging and notifications                                         */
/* ------------------------------------------------------------------ */

export const conversations = pgTable(
  "conversations",
  {
    id: id(),
    clientId: uuid("client_id").notNull().references(() => users.id),
    /** The WORKERS professional; empty for a ride or delivery, where partnerUserId is the driver or courier. */
    proId: uuid("pro_id").references(() => proProfiles.id),
    requestId: uuid("request_id").references(() => serviceRequests.id),
    bookingId: uuid("booking_id").references(() => bookings.id),
    /** NOHIVO GO / DELIVERY: the ride and its driver or courier (2026-12-21). */
    rideId: uuid("ride_id").references(() => rides.id),
    partnerUserId: uuid("partner_user_id").references(() => users.id),
    lastMessageAt: timestamp("last_message_at", { withTimezone: true }).notNull().defaultNow(),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("conversations_pair_uq").on(t.clientId, t.proId)],
);

export const messages = pgTable(
  "messages",
  {
    id: id(),
    conversationId: uuid("conversation_id").notNull().references(() => conversations.id, { onDelete: "cascade" }),
    senderId: uuid("sender_id").notNull().references(() => users.id),
    body: text("body"),
    /** text, image, file, audio (voice message) or call (call summary). */
    kind: varchar("kind", { length: 12 }).notNull().default("text"),
    attachmentKey: text("attachment_key"),
    attachmentName: varchar("attachment_name", { length: 200 }),
    attachmentType: varchar("attachment_type", { length: 100 }),
    attachmentSize: integer("attachment_size"),
    durationSec: integer("duration_sec"),
    callId: uuid("call_id"),
    readAt: timestamp("read_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [index("messages_conversation_idx").on(t.conversationId, t.createdAt)],
);

/** In-app audio and video calls (WebRTC). Signalling goes through the SignalHub Durable Object. */
export const calls = pgTable(
  "calls",
  {
    id: id(),
    conversationId: uuid("conversation_id").notNull().references(() => conversations.id, { onDelete: "cascade" }),
    callerId: uuid("caller_id").notNull().references(() => users.id),
    calleeId: uuid("callee_id").notNull().references(() => users.id),
    video: boolean("video").notNull().default(false),
    /** ringing, active, ended, missed, declined, cancelled */
    status: varchar("status", { length: 12 }).notNull().default("ringing"),
    offer: text("offer"),
    answer: text("answer"),
    createdAt: createdAt(),
    answeredAt: timestamp("answered_at", { withTimezone: true }),
    endedAt: timestamp("ended_at", { withTimezone: true }),
  },
  (t) => [
    index("calls_callee_status_idx").on(t.calleeId, t.status, t.createdAt),
    index("calls_conversation_idx").on(t.conversationId, t.createdAt),
  ],
);

export const notifications = pgTable(
  "notifications",
  {
    id: id(),
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    type: varchar("type", { length: 60 }).notNull(),
    title: varchar("title", { length: 200 }).notNull(),
    body: text("body"),
    link: varchar("link", { length: 255 }),
    readAt: timestamp("read_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [index("notifications_user_idx").on(t.userId, t.createdAt)],
);

/** Devices registered for Web Push (calls ring even when the app is closed). */
export const pushSubscriptions = pgTable(
  "push_subscriptions",
  {
    id: id(),
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    endpoint: text("endpoint").notNull().unique(),
    p256dh: varchar("p256dh", { length: 200 }).notNull(),
    auth: varchar("auth", { length: 64 }).notNull(),
    userAgent: varchar("user_agent", { length: 255 }),
    createdAt: createdAt(),
    lastSuccessAt: timestamp("last_success_at", { withTimezone: true }),
  },
  (t) => [index("push_subscriptions_user_idx").on(t.userId)],
);

/** Technical keys generated once by the platform (e.g. the VAPID pair for Web Push). */
export const platformKeys = pgTable("platform_keys", {
  name: varchar("name", { length: 40 }).primaryKey(),
  value: text("value").notNull(),
  createdAt: createdAt(),
});

export const notificationPreferences = pgTable(
  "notification_preferences",
  {
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    channel: notificationChannel("channel").notNull(),
    enabled: boolean("enabled").notNull().default(true),
  },
  (t) => [primaryKey({ columns: [t.userId, t.channel] })],
);

/* ------------------------------------------------------------------ */
/* Finance                                                             */
/* ------------------------------------------------------------------ */

export const commissionRules = pgTable(
  "commission_rules",
  {
    id: id(),
    countryCode: char("country_code", { length: 2 }).notNull().references(() => countries.code),
    /** Null means every category of the country. */
    categoryId: uuid("category_id").references(() => categories.id),
    /** Null means every trade of the category. */
    tradeId: uuid("trade_id").references(() => trades.id),
    /** Null means both home and workshop services. */
    location: serviceLocation("location"),
    flatMinor: bigint("flat_minor", { mode: "number" }).notNull().default(0),
    /** Basis points applied to the booking price (250 = 2.5 %). */
    percentBp: integer("percent_bp").notNull().default(0),
    minMinor: bigint("min_minor", { mode: "number" }),
    maxMinor: bigint("max_minor", { mode: "number" }),
    currencyCode: char("currency_code", { length: 3 }).notNull().references(() => currencies.code),
    active: boolean("active").notNull().default(true),
    createdAt: createdAt(),
  },
  (t) => [index("commission_rules_country_idx").on(t.countryCode)],
);

export const commissions = pgTable(
  "commissions",
  {
    id: id(),
    bookingId: uuid("booking_id").notNull().unique().references(() => bookings.id),
    proId: uuid("pro_id").notNull().references(() => proProfiles.id),
    ruleId: uuid("rule_id").references(() => commissionRules.id),
    amountMinor: bigint("amount_minor", { mode: "number" }).notNull(),
    currencyCode: char("currency_code", { length: 3 }).notNull().references(() => currencies.code),
    status: commissionStatus("status").notNull().default("due"),
    paidAt: timestamp("paid_at", { withTimezone: true }),
    paymentId: uuid("payment_id"),
    createdAt: createdAt(),
  },
  (t) => [index("commissions_pro_idx").on(t.proId, t.status)],
);

export const payments = pgTable("payments", {
  id: id(),
  payerId: uuid("payer_id").notNull().references(() => users.id),
  purpose: varchar("purpose", { length: 40 }).notNull(), // commission, subscription, boost
  amountMinor: bigint("amount_minor", { mode: "number" }).notNull(),
  currencyCode: char("currency_code", { length: 3 }).notNull().references(() => currencies.code),
  provider: varchar("provider", { length: 40 }).notNull(), // manual, notchpay, stripe
  providerRef: varchar("provider_ref", { length: 120 }),
  method: varchar("method", { length: 40 }), // mtn_momo, orange_money, card, cash
  status: paymentStatus("status").notNull().default("pending"),
  recordedBy: uuid("recorded_by").references(() => users.id),
  createdAt: createdAt(),
});

export const subscriptionPlans = pgTable("subscription_plans", {
  id: id(),
  key: varchar("key", { length: 40 }).notNull(),
  countryCode: char("country_code", { length: 2 }).notNull().references(() => countries.code),
  name: varchar("name", { length: 80 }).notNull(),
  priceMinor: bigint("price_minor", { mode: "number" }).notNull(),
  currencyCode: char("currency_code", { length: 3 }).notNull().references(() => currencies.code),
  periodDays: smallint("period_days").notNull().default(30),
  features: jsonb("features").$type<string[]>().notNull().default(sql`'[]'::jsonb`),
  active: boolean("active").notNull().default(true),
});

export const subscriptions = pgTable("subscriptions", {
  id: id(),
  proId: uuid("pro_id").notNull().references(() => proProfiles.id),
  planId: uuid("plan_id").notNull().references(() => subscriptionPlans.id),
  startsAt: timestamp("starts_at", { withTimezone: true }).notNull(),
  endsAt: timestamp("ends_at", { withTimezone: true }).notNull(),
  paymentId: uuid("payment_id").references(() => payments.id),
  createdAt: createdAt(),
});

export const boosts = pgTable("boosts", {
  id: id(),
  proId: uuid("pro_id").notNull().references(() => proProfiles.id),
  cityId: uuid("city_id").references(() => cities.id),
  tradeId: uuid("trade_id").references(() => trades.id),
  startsAt: timestamp("starts_at", { withTimezone: true }).notNull(),
  endsAt: timestamp("ends_at", { withTimezone: true }).notNull(),
  paymentId: uuid("payment_id").references(() => payments.id),
  createdAt: createdAt(),
});

/* ------------------------------------------------------------------ */
/* Wallets                                                             */
/* ------------------------------------------------------------------ */

/** One balance per user and currency. Every change goes through wallet_transactions. */
export const wallets = pgTable(
  "wallets",
  {
    id: id(),
    userId: uuid("user_id").notNull().references(() => users.id),
    currencyCode: char("currency_code", { length: 3 }).notNull().references(() => currencies.code),
    balanceMinor: bigint("balance_minor", { mode: "number" }).notNull().default(0),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex("wallets_user_currency_uq").on(t.userId, t.currencyCode),
    check("wallets_balance_positive", sql`${t.balanceMinor} >= 0`),
  ],
);

/** Ledger: signed amounts, with the balance right after each movement. */
export const walletTransactions = pgTable(
  "wallet_transactions",
  {
    id: id(),
    walletId: uuid("wallet_id").notNull().references(() => wallets.id),
    kind: walletTxKind("kind").notNull(),
    amountMinor: bigint("amount_minor", { mode: "number" }).notNull(),
    balanceAfterMinor: bigint("balance_after_minor", { mode: "number" }).notNull(),
    bookingId: uuid("booking_id").references(() => bookings.id),
    topupId: uuid("topup_id"),
    withdrawalId: uuid("withdrawal_id"),
    actorId: uuid("actor_id").references(() => users.id),
    note: text("note"),
    createdAt: createdAt(),
  },
  (t) => [index("wallet_transactions_wallet_idx").on(t.walletId, t.createdAt)],
);

export const walletTopups = pgTable(
  "wallet_topups",
  {
    id: id(),
    userId: uuid("user_id").notNull().references(() => users.id),
    walletId: uuid("wallet_id").notNull().references(() => wallets.id),
    amountMinor: bigint("amount_minor", { mode: "number" }).notNull(),
    currencyCode: char("currency_code", { length: 3 }).notNull().references(() => currencies.code),
    /** manual (transfer checked by the finance team) or notchpay (online payment). */
    provider: varchar("provider", { length: 40 }).notNull(),
    method: varchar("method", { length: 40 }).notNull(),
    payerPhone: varchar("payer_phone", { length: 32 }),
    /** Mobile Money transaction id given by the client, or the payment provider's reference. */
    providerRef: varchar("provider_ref", { length: 120 }),
    status: topupStatus("status").notNull().default("pending"),
    note: text("note"),
    /** Made at the moment of paying a purchase (Mobile Money): it does not pay a debt first (2026-12-21). */
    paysOrder: boolean("pays_order").notNull().default(false),
    reviewedBy: uuid("reviewed_by").references(() => users.id),
    reviewedAt: timestamp("reviewed_at", { withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("wallet_topups_status_idx").on(t.status, t.createdAt),
    index("wallet_topups_user_idx").on(t.userId, t.createdAt),
    uniqueIndex("wallet_topups_provider_ref_uq").on(t.provider, t.providerRef),
  ],
);

export const withdrawals = pgTable(
  "withdrawals",
  {
    id: id(),
    userId: uuid("user_id").notNull().references(() => users.id),
    walletId: uuid("wallet_id").notNull().references(() => wallets.id),
    amountMinor: bigint("amount_minor", { mode: "number" }).notNull(),
    currencyCode: char("currency_code", { length: 3 }).notNull().references(() => currencies.code),
    method: varchar("method", { length: 40 }).notNull(),
    accountNumber: varchar("account_number", { length: 64 }).notNull(),
    accountName: varchar("account_name", { length: 120 }).notNull(),
    status: withdrawalStatus("status").notNull().default("pending"),
    /** Transfer reference entered by the finance team once the money is sent. */
    reference: varchar("reference", { length: 120 }),
    note: text("note"),
    processedBy: uuid("processed_by").references(() => users.id),
    processedAt: timestamp("processed_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [
    index("withdrawals_status_idx").on(t.status, t.createdAt),
    index("withdrawals_user_idx").on(t.userId, t.createdAt),
  ],
);

export type GeoPoint = { lng: number; lat: number };

const bytea = customType<{ data: Uint8Array; driverData: Uint8Array }>({
  dataType() {
    return "bytea";
  },
});

/**
 * Fallback file storage used only while the R2 bucket is not available.
 * Once R2 is enabled, new files go to R2 and these rows can be migrated.
 */
export const storedFiles = pgTable("stored_files", {
  key: text("key").primaryKey(),
  contentType: varchar("content_type", { length: 100 }).notNull(),
  size: integer("size").notNull(),
  data: bytea("data").notNull(),
  createdAt: createdAt(),
});

/* ------------------------------------------------------------------ */
/* NOHIVO DELIVERY (delivery) and NOHIVO GO (transport)                   */
/* ------------------------------------------------------------------ */

export const mobilityService = pgEnum("mobility_service", ["flash", "go"]);
export const vehicleType = pgEnum("vehicle_type", ["moto", "car", "tricycle", "van", "sedan", "suv", "minibus", "panel_van", "truck", "moto_duo"]);
export const rideStatus = pgEnum("ride_status", ["requested", "accepted", "in_progress", "completed", "cancelled"]);

/** Delivery riders and drivers. Verified by the team before they can take any ride. */
export const couriers = pgTable(
  "couriers",
  {
    id: id(),
    userId: uuid("user_id").notNull().unique().references(() => users.id, { onDelete: "cascade" }),
    cityId: uuid("city_id").notNull().references(() => cities.id),
    vehicleType: vehicleType("vehicle_type").notNull(),
    /** Make, model and colour, shown to the client. */
    vehicleLabel: varchar("vehicle_label", { length: 120 }).notNull(),
    plate: varchar("plate", { length: 20 }).notNull(),
    offersFlash: boolean("offers_flash").notNull().default(true),
    offersGo: boolean("offers_go").notNull().default(false),
    verificationStatus: verificationStatus("verification_status").notNull().default("draft"),
    rejectionReason: text("rejection_reason"),
    verifiedAt: timestamp("verified_at", { withTimezone: true }),
    verifiedBy: uuid("verified_by").references(() => users.id),
    available: boolean("available").notNull().default(false),
    /** Last position sent by NOHIVO RIDE while online, to alert the nearest partners for a new order. */
    lastLat: doublePrecision("last_lat"),
    lastLng: doublePrecision("last_lng"),
    locatedAt: timestamp("located_at", { withTimezone: true }),
    ratingAvg: numeric("rating_avg", { precision: 3, scale: 2 }).notNull().default("0"),
    ratingCount: integer("rating_count").notNull().default(0),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("couriers_city_idx").on(t.cityId, t.verificationStatus, t.available)],
);

export const courierDocuments = pgTable("courier_documents", {
  id: id(),
  courierId: uuid("courier_id").notNull().references(() => couriers.id, { onDelete: "cascade" }),
  /** identity, driving_license, vehicle_registration, insurance, other */
  kind: varchar("kind", { length: 40 }).notNull(),
  objectKey: text("object_key").notNull(),
  fileName: varchar("file_name", { length: 200 }).notNull(),
  status: documentStatus("status").notNull().default("pending"),
  reviewNote: text("review_note"),
  reviewedBy: uuid("reviewed_by").references(() => users.id),
  reviewedAt: timestamp("reviewed_at", { withTimezone: true }),
  createdAt: createdAt(),
});

/**
 * Price grid per country (and optionally per city), service and vehicle.
 * Price = base + per km x distance, never below the minimum.
 * The platform fee is a share of that price, in basis points.
 */
export const mobilityTariffs = pgTable(
  "mobility_tariffs",
  {
    id: id(),
    countryCode: char("country_code", { length: 2 }).notNull().references(() => countries.code),
    /** Null means every city of the country. */
    cityId: uuid("city_id").references(() => cities.id),
    service: mobilityService("service").notNull(),
    vehicleType: vehicleType("vehicle_type").notNull(),
    baseMinor: bigint("base_minor", { mode: "number" }).notNull().default(0),
    perKmMinor: bigint("per_km_minor", { mode: "number" }).notNull().default(0),
    minMinor: bigint("min_minor", { mode: "number" }).notNull().default(0),
    /** GO "à la durée": price of one hour with a driver. Null: not offered for this vehicle. */
    perHourMinor: bigint("per_hour_minor", { mode: "number" }),
    /** GO: price of one minute of pause asked by the client during the ride. Null: 200 for XAF, no pause elsewhere. */
    pausePerMinuteMinor: bigint("pause_per_minute_minor", { mode: "number" }),
    minDistanceM: integer("min_distance_m").notNull().default(0),
    feeBp: integer("fee_bp").notNull().default(0),
    currencyCode: char("currency_code", { length: 3 }).notNull().references(() => currencies.code),
    active: boolean("active").notNull().default(true),
    createdAt: createdAt(),
  },
  (t) => [index("mobility_tariffs_country_idx").on(t.countryCode, t.service)],
);

export const partnerPlan = pgEnum("partner_plan", ["driver_car", "driver_moto", "delivery"]);

/** Price of the 30-day partner subscription, per country and plan. No row means the plan is free there. */
export const partnerPlanPrices = pgTable(
  "partner_plan_prices",
  {
    id: id(),
    countryCode: char("country_code", { length: 2 }).notNull().references(() => countries.code),
    plan: partnerPlan("plan").notNull(),
    priceMinor: bigint("price_minor", { mode: "number" }).notNull(),
    currencyCode: char("currency_code", { length: 3 }).notNull().references(() => currencies.code),
    durationDays: smallint("duration_days").notNull().default(30),
    updatedBy: uuid("updated_by").references(() => users.id),
    updatedAt: updatedAt(),
  },
  (t) => [uniqueIndex("partner_plan_prices_country_plan_unique").on(t.countryCode, t.plan)],
);

/** One paid subscription period of a rider or driver. */
export const courierSubscriptions = pgTable(
  "courier_subscriptions",
  {
    id: id(),
    courierId: uuid("courier_id").notNull().references(() => couriers.id, { onDelete: "cascade" }),
    plan: partnerPlan("plan").notNull(),
    priceMinor: bigint("price_minor", { mode: "number" }).notNull(),
    currencyCode: char("currency_code", { length: 3 }).notNull().references(() => currencies.code),
    startsAt: timestamp("starts_at", { withTimezone: true }).notNull(),
    endsAt: timestamp("ends_at", { withTimezone: true }).notNull(),
    /** wallet or cash. */
    method: varchar("method", { length: 20 }).notNull(),
    recordedBy: uuid("recorded_by").references(() => users.id),
    note: varchar("note", { length: 255 }),
    createdAt: createdAt(),
  },
  (t) => [index("courier_subscriptions_courier_idx").on(t.courierId, t.endsAt), index("courier_subscriptions_created_idx").on(t.createdAt)],
);

export const rides = pgTable(
  "rides",
  {
    id: id(),
    service: mobilityService("service").notNull(),
    clientId: uuid("client_id").notNull().references(() => users.id),
    courierId: uuid("courier_id").references(() => couriers.id),
    cityId: uuid("city_id").notNull().references(() => cities.id),
    vehicleType: vehicleType("vehicle_type").notNull(),
    pickupAddress: varchar("pickup_address", { length: 255 }).notNull(),
    pickupLat: numeric("pickup_lat", { precision: 9, scale: 6, mode: "number" }).notNull(),
    pickupLng: numeric("pickup_lng", { precision: 9, scale: 6, mode: "number" }).notNull(),
    dropoffAddress: varchar("dropoff_address", { length: 255 }).notNull(),
    dropoffLat: numeric("dropoff_lat", { precision: 9, scale: 6, mode: "number" }).notNull(),
    dropoffLng: numeric("dropoff_lng", { precision: 9, scale: 6, mode: "number" }).notNull(),
    distanceM: integer("distance_m").notNull(),
    /** "distance" (price from A to B) or "duration" (a driver for a number of hours; B optional). */
    billing: varchar("billing", { length: 10 }).notNull().default("distance"),
    /** Hours booked for a "duration" ride. */
    hours: smallint("hours"),
    tariffId: uuid("tariff_id").references(() => mobilityTariffs.id),
    priceMinor: bigint("price_minor", { mode: "number" }).notNull(),
    feeMinor: bigint("fee_minor", { mode: "number" }).notNull().default(0),
    currencyCode: char("currency_code", { length: 3 }).notNull().references(() => currencies.code),
    /** Null means as soon as possible. */
    scheduledAt: timestamp("scheduled_at", { withTimezone: true }),
    passengers: smallint("passengers"),
    packageDescription: varchar("package_description", { length: 255 }),
    recipientName: varchar("recipient_name", { length: 120 }),
    recipientPhone: varchar("recipient_phone", { length: 20 }),
    /** Given by the recipient to the rider to prove the parcel was handed over. */
    deliveryCode: varchar("delivery_code", { length: 6 }),
    note: varchar("note", { length: 500 }),
    status: rideStatus("status").notNull().default("requested"),
    feeStatus: commissionStatus("fee_status"),
    feePaidAt: timestamp("fee_paid_at", { withTimezone: true }),
    acceptedAt: timestamp("accepted_at", { withTimezone: true }),
    startedAt: timestamp("started_at", { withTimezone: true }),
    completedAt: timestamp("completed_at", { withTimezone: true }),
    cancelledAt: timestamp("cancelled_at", { withTimezone: true }),
    cancelledBy: uuid("cancelled_by").references(() => users.id),
    cancelReason: varchar("cancel_reason", { length: 500 }),
    rating: smallint("rating"),
    ratingComment: varchar("rating_comment", { length: 1000 }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("rides_client_idx").on(t.clientId, t.createdAt),
    index("rides_courier_idx").on(t.courierId, t.status),
    index("rides_open_idx").on(t.cityId, t.status, t.service),
  ],
);

/* ------------------------------------------------------------------ */
/* Language lessons                                                    */
/* ------------------------------------------------------------------ */

/** Languages that can be taught (separate from the interface languages). */
export const teachingLanguages = pgTable("teaching_languages", {
  code: varchar("code", { length: 12 }).primaryKey(),
  nameFr: varchar("name_fr", { length: 80 }).notNull(),
  nameEn: varchar("name_en", { length: 80 }).notNull(),
  sortOrder: integer("sort_order").notNull().default(100),
  active: boolean("active").notNull().default(true),
  createdAt: createdAt(),
});

/** Aptitude questionnaire, managed by administrators. audience: all, native or non_native. */
export const teacherQuestions = pgTable("teacher_questions", {
  id: id(),
  audience: varchar("audience", { length: 12 }).notNull().default("all"),
  kind: varchar("kind", { length: 12 }).notNull().default("long_text"),
  promptFr: text("prompt_fr").notNull(),
  promptEn: text("prompt_en").notNull(),
  options: jsonb("options").$type<{ value: string; fr: string; en: string }[]>().notNull().default(sql`'[]'::jsonb`),
  required: boolean("required").notNull().default(true),
  /** The answer is shown on the teacher's public profile once approved. */
  public: boolean("public").notNull().default(false),
  sortOrder: integer("sort_order").notNull().default(100),
  active: boolean("active").notNull().default(true),
  createdAt: createdAt(),
});

/** One language taught by one professional, reviewed by an administrator before it is shown. */
export const teacherOffers = pgTable(
  "teacher_offers",
  {
    id: id(),
    proId: uuid("pro_id").notNull().references(() => proProfiles.id, { onDelete: "cascade" }),
    languageCode: varchar("language_code", { length: 12 }).notNull().references(() => teachingLanguages.code),
    isNative: boolean("is_native").notNull(),
    level: varchar("level", { length: 8 }).notNull(), // native, C2, C1, B2
    hourlyRateMinor: bigint("hourly_rate_minor", { mode: "number" }).notNull(),
    currencyCode: char("currency_code", { length: 3 }).notNull().references(() => currencies.code),
    teachesOnline: boolean("teaches_online").notNull().default(true),
    teachesAtStudent: boolean("teaches_at_student").notNull().default(false),
    teachesAtTeacher: boolean("teaches_at_teacher").notNull().default(false),
    levelsTaught: jsonb("levels_taught").$type<string[]>().notNull().default(sql`'[]'::jsonb`),
    description: text("description"),
    answers: jsonb("answers").$type<Record<string, unknown>>().notNull().default(sql`'{}'::jsonb`),
    status: verificationStatus("status").notNull().default("draft"),
    submittedAt: timestamp("submitted_at", { withTimezone: true }),
    reviewedBy: uuid("reviewed_by").references(() => users.id),
    reviewedAt: timestamp("reviewed_at", { withTimezone: true }),
    reviewNote: text("review_note"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [uniqueIndex("teacher_offers_pro_language_uq").on(t.proId, t.languageCode), index("teacher_offers_language_idx").on(t.languageCode, t.status)],
);

export const teacherOfferDocuments = pgTable(
  "teacher_offer_documents",
  {
    id: id(),
    offerId: uuid("offer_id").notNull().references(() => teacherOffers.id, { onDelete: "cascade" }),
    kind: varchar("kind", { length: 30 }).notNull(),
    objectKey: text("object_key").notNull(),
    fileName: varchar("file_name", { length: 200 }).notNull(),
    createdAt: createdAt(),
  },
  (t) => [index("teacher_offer_documents_offer_idx").on(t.offerId)],
);

/** Lesson details attached to a service request; billed by the hour. */
export const lessonRequests = pgTable(
  "lesson_requests",
  {
    requestId: uuid("request_id").primaryKey().references(() => serviceRequests.id, { onDelete: "cascade" }),
    offerId: uuid("offer_id").notNull().references(() => teacherOffers.id),
    languageCode: varchar("language_code", { length: 12 }).notNull().references(() => teachingLanguages.code),
    format: varchar("format", { length: 12 }).notNull(), // online, at_student, at_teacher
    hours: smallint("hours").notNull(),
    hourlyRateMinor: bigint("hourly_rate_minor", { mode: "number" }).notNull(),
    totalMinor: bigint("total_minor", { mode: "number" }).notNull(),
    currencyCode: char("currency_code", { length: 3 }).notNull().references(() => currencies.code),
    learnerLevel: varchar("learner_level", { length: 20 }).notNull(),
    createdAt: createdAt(),
  },
  (t) => [index("lesson_requests_offer_idx").on(t.offerId)],
);

/** Sponsor and referee, per programme (driver 5 %, user 3 %). One level only. Migration 0010. */
export const referrals = pgTable(
  "referrals",
  {
    id: id(),
    program: varchar("program", { length: 10 }).notNull(),
    referrerId: uuid("referrer_id").notNull().references(() => users.id),
    refereeId: uuid("referee_id").notNull().references(() => users.id),
    code: varchar("code", { length: 12 }).notNull(),
    signupIp: varchar("signup_ip", { length: 64 }),
    flags: text("flags").array().notNull().default(sql`'{}'::text[]`),
    status: varchar("status", { length: 10 }).notNull().default("active"),
    blockedReason: varchar("blocked_reason", { length: 255 }),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("referrals_program_referee_unique").on(t.program, t.refereeId), index("referrals_referrer_idx").on(t.referrerId, t.program, t.createdAt)],
);

/** Order bonuses and referral commissions, one per kind and source payment. Migration 0010. */
export const referralRewards = pgTable(
  "referral_rewards",
  {
    id: id(),
    kind: varchar("kind", { length: 20 }).notNull(),
    beneficiaryId: uuid("beneficiary_id").notNull().references(() => users.id),
    referralId: uuid("referral_id").references(() => referrals.id),
    sourceType: varchar("source_type", { length: 20 }).notNull(),
    sourceId: uuid("source_id").notNull(),
    sourceUserId: uuid("source_user_id").notNull().references(() => users.id),
    baseMinor: bigint("base_minor", { mode: "number" }).notNull(),
    rateBp: integer("rate_bp").notNull(),
    amountMinor: bigint("amount_minor", { mode: "number" }).notNull(),
    currencyCode: char("currency_code", { length: 3 }).notNull().references(() => currencies.code),
    status: varchar("status", { length: 12 }).notNull().default("pending"),
    flags: text("flags").array().notNull().default(sql`'{}'::text[]`),
    availableAt: timestamp("available_at", { withTimezone: true }).notNull(),
    creditedAt: timestamp("credited_at", { withTimezone: true }),
    cancelledAt: timestamp("cancelled_at", { withTimezone: true }),
    cancelReason: varchar("cancel_reason", { length: 255 }),
    reviewedBy: uuid("reviewed_by").references(() => users.id),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex("referral_rewards_once").on(t.kind, t.sourceType, t.sourceId),
    index("referral_rewards_beneficiary_idx").on(t.beneficiaryId, t.createdAt),
    index("referral_rewards_due_idx").on(t.status, t.availableAt),
  ],
);

/** NOHIVO GO: a paid pause asked by the client during a ride, for a number of minutes chosen in advance. */
export const ridePauses = pgTable(
  "ride_pauses",
  {
    id: id(),
    rideId: uuid("ride_id").notNull().references(() => rides.id, { onDelete: "cascade" }),
    minutes: integer("minutes").notNull(),
    rateMinor: bigint("rate_minor", { mode: "number" }).notNull(),
    amountMinor: bigint("amount_minor", { mode: "number" }).notNull(),
    currencyCode: char("currency_code", { length: 3 }).notNull().references(() => currencies.code),
    startsAt: timestamp("starts_at", { withTimezone: true }).notNull(),
    endsAt: timestamp("ends_at", { withTimezone: true }).notNull(),
    createdBy: uuid("created_by").notNull().references(() => users.id),
    createdAt: createdAt(),
  },
  (t) => [index("ride_pauses_ride_idx").on(t.rideId)],
);
