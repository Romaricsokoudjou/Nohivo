-- NOHIVO PLACE : réservation d'hébergements (hôtels, résidences, appartements meublés, studios, villas, maisons).
-- Même base, mêmes comptes, même portefeuille et même ADMIN que NOHIVO. Ajouts seulement : aucune table existante modifiée
-- en dehors d'une nouvelle case du portefeuille (place_minor) et de nouvelles valeurs de types.
-- Les tables s'appellent lodging_* : la table « places » existe déjà (Lieux NOHIVO GO).
ALTER TYPE "public"."wallet_tx_kind" ADD VALUE IF NOT EXISTS 'place_payment';
--> statement-breakpoint
ALTER TYPE "public"."wallet_tx_kind" ADD VALUE IF NOT EXISTS 'place_refund';
--> statement-breakpoint
ALTER TYPE "public"."wallet_tx_kind" ADD VALUE IF NOT EXISTS 'place_earning';
--> statement-breakpoint
ALTER TYPE "public"."wallet_tx_kind" ADD VALUE IF NOT EXISTS 'place_commission';
--> statement-breakpoint
ALTER TYPE "public"."wallet_tx_kind" ADD VALUE IF NOT EXISTS 'place_reversal';
--> statement-breakpoint
-- Revenus des propriétaires : une case à part du portefeuille. Elle ne sert qu'aux retraits (pas de paiement, pas de transfert).
ALTER TABLE "wallets" ADD COLUMN IF NOT EXISTS "place_minor" bigint DEFAULT 0 NOT NULL;
--> statement-breakpoint
DO $$ BEGIN
  ALTER TABLE "wallets" ADD CONSTRAINT "wallets_place_positive" CHECK ("place_minor" >= 0);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
--> statement-breakpoint
CREATE SEQUENCE IF NOT EXISTS "lodging_establishment_code_seq" START WITH 1;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "lodging_establishments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"code" varchar(12) DEFAULT ('PL' || lpad(nextval('lodging_establishment_code_seq')::text, 5, '0')) NOT NULL,
	"owner_id" uuid NOT NULL REFERENCES "users"("id"),
	"trade_name" varchar(120) NOT NULL,
	"slug" varchar(140) NOT NULL,
	"type" varchar(14) NOT NULL,
	"country_code" char(2) NOT NULL REFERENCES "countries"("code"),
	"city_id" uuid NOT NULL REFERENCES "cities"("id"),
	"district" varchar(120),
	"address" varchar(255) NOT NULL,
	"lat" numeric(9, 6),
	"lng" numeric(9, 6),
	"phone" varchar(20) NOT NULL,
	"email" varchar(254),
	"description" text NOT NULL DEFAULT '',
	"amenities" text[] DEFAULT '{}' NOT NULL,
	"stars" smallint,
	"checkin_from" time DEFAULT '14:00' NOT NULL,
	"checkout_until" time DEFAULT '11:00' NOT NULL,
	"house_rules" text,
	"cancellation_policy" varchar(16) DEFAULT 'moderate' NOT NULL,
	"currency_code" char(3) NOT NULL REFERENCES "currencies"("code"),
	-- 15 % par défaut ; figé sur chaque réservation au moment du paiement.
	"commission_bp" integer DEFAULT 1500 NOT NULL,
	"onsite_contact_name" varchar(120),
	"onsite_contact_phone" varchar(20),
	"safety_info" text,
	"status" varchar(10) DEFAULT 'pending' NOT NULL,
	"status_note" text,
	"verified_at" timestamp with time zone,
	"verified_by" uuid REFERENCES "users"("id"),
	-- Vrai quand le propriétaire a changé un texte depuis le dernier contrôle de NOHIVO.
	"needs_review" boolean DEFAULT false NOT NULL,
	"created_by" uuid REFERENCES "users"("id"),
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "lodging_establishments_code_unique" UNIQUE ("code"),
	CONSTRAINT "lodging_establishments_slug_unique" UNIQUE ("slug"),
	CONSTRAINT "lodging_establishments_type_ck" CHECK ("type" IN ('hotel', 'residence', 'apartment', 'studio', 'villa', 'house', 'guesthouse', 'lodge', 'hostel', 'other')),
	CONSTRAINT "lodging_establishments_status_ck" CHECK ("status" IN ('pending', 'verified', 'refused', 'suspended')),
	CONSTRAINT "lodging_establishments_policy_ck" CHECK ("cancellation_policy" IN ('flexible', 'moderate', 'strict', 'non_refundable')),
	CONSTRAINT "lodging_establishments_commission_ck" CHECK ("commission_bp" BETWEEN 0 AND 5000),
	CONSTRAINT "lodging_establishments_stars_ck" CHECK ("stars" IS NULL OR "stars" BETWEEN 1 AND 5)
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "lodging_establishments_search_idx" ON "lodging_establishments" ("status", "country_code", "city_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "lodging_establishments_owner_idx" ON "lodging_establishments" ("owner_id");
--> statement-breakpoint
-- Justificatifs (identité, propriété ou autorisation de gestion) : fichiers privés, vus par l'administration seulement.
CREATE TABLE IF NOT EXISTS "lodging_documents" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"establishment_id" uuid NOT NULL REFERENCES "lodging_establishments"("id") ON DELETE CASCADE,
	"kind" varchar(14) NOT NULL,
	"object_key" text NOT NULL,
	"file_name" varchar(200),
	"content_type" varchar(100),
	"status" varchar(10) DEFAULT 'pending' NOT NULL,
	"note" text,
	"uploaded_by" uuid REFERENCES "users"("id"),
	"reviewed_by" uuid REFERENCES "users"("id"),
	"reviewed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "lodging_documents_kind_ck" CHECK ("kind" IN ('identity', 'ownership', 'authorization', 'business', 'safety', 'contract', 'other')),
	CONSTRAINT "lodging_documents_status_ck" CHECK ("status" IN ('pending', 'approved', 'rejected'))
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "lodging_documents_establishment_idx" ON "lodging_documents" ("establishment_id");
--> statement-breakpoint
-- Chambres et logements : une ligne par catégorie (ex. « Chambre double » x 12).
CREATE TABLE IF NOT EXISTS "lodging_units" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"establishment_id" uuid NOT NULL REFERENCES "lodging_establishments"("id") ON DELETE CASCADE,
	"name" varchar(120) NOT NULL,
	"kind" varchar(12) DEFAULT 'room' NOT NULL,
	"description" text NOT NULL DEFAULT '',
	"max_guests" smallint DEFAULT 2 NOT NULL,
	"beds" varchar(120),
	"size_m2" integer,
	"quantity" smallint DEFAULT 1 NOT NULL,
	"price_night_minor" bigint NOT NULL,
	-- Frais fixes par séjour (ménage, par exemple), en plus des nuits.
	"stay_fee_minor" bigint DEFAULT 0 NOT NULL,
	"min_nights" smallint DEFAULT 1 NOT NULL,
	"max_nights" smallint DEFAULT 90 NOT NULL,
	"amenities" text[] DEFAULT '{}' NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"sort_order" integer DEFAULT 100 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "lodging_units_kind_ck" CHECK ("kind" IN ('room', 'suite', 'apartment', 'studio', 'villa', 'house', 'dorm', 'other')),
	CONSTRAINT "lodging_units_numbers_ck" CHECK ("max_guests" BETWEEN 1 AND 50 AND "quantity" BETWEEN 1 AND 500 AND "price_night_minor" > 0
		AND "stay_fee_minor" >= 0 AND "min_nights" BETWEEN 1 AND 365 AND "max_nights" BETWEEN "min_nights" AND 365 AND coalesce("size_m2", 1) BETWEEN 1 AND 100000)
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "lodging_units_establishment_idx" ON "lodging_units" ("establishment_id");
--> statement-breakpoint
-- Tarif par nuit différent sur une période (haute saison, fêtes...). Le dernier ajouté l'emporte quand deux périodes se chevauchent.
CREATE TABLE IF NOT EXISTS "lodging_rates" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"unit_id" uuid NOT NULL REFERENCES "lodging_units"("id") ON DELETE CASCADE,
	"start_date" date NOT NULL,
	"end_date" date NOT NULL,
	"price_night_minor" bigint NOT NULL,
	"label" varchar(80),
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "lodging_rates_ck" CHECK ("end_date" > "start_date" AND "price_night_minor" > 0)
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "lodging_rates_unit_idx" ON "lodging_rates" ("unit_id", "start_date");
--> statement-breakpoint
-- Dates bloquées par le propriétaire (travaux, usage personnel, vente hors NOHIVO). Fin exclue.
CREATE TABLE IF NOT EXISTS "lodging_blocks" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"unit_id" uuid NOT NULL REFERENCES "lodging_units"("id") ON DELETE CASCADE,
	"start_date" date NOT NULL,
	"end_date" date NOT NULL,
	"quantity" smallint NOT NULL,
	"reason" varchar(200),
	"created_by" uuid REFERENCES "users"("id"),
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "lodging_blocks_ck" CHECK ("end_date" > "start_date" AND "quantity" >= 1)
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "lodging_blocks_unit_idx" ON "lodging_blocks" ("unit_id", "start_date");
--> statement-breakpoint
-- Photos de l'établissement (unit_id vide) ou d'un logement. Publiques seulement une fois approuvées par NOHIVO.
CREATE TABLE IF NOT EXISTS "lodging_photos" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"establishment_id" uuid NOT NULL REFERENCES "lodging_establishments"("id") ON DELETE CASCADE,
	"unit_id" uuid REFERENCES "lodging_units"("id") ON DELETE CASCADE,
	"object_key" text NOT NULL,
	"caption" varchar(120),
	"sort_order" integer DEFAULT 100 NOT NULL,
	"status" varchar(10) DEFAULT 'pending' NOT NULL,
	"uploaded_by" uuid REFERENCES "users"("id"),
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "lodging_photos_status_ck" CHECK ("status" IN ('pending', 'approved', 'rejected'))
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "lodging_photos_establishment_idx" ON "lodging_photos" ("establishment_id", "sort_order");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "lodging_bookings" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"number" bigint GENERATED ALWAYS AS IDENTITY (START WITH 100001) NOT NULL,
	"establishment_id" uuid NOT NULL REFERENCES "lodging_establishments"("id"),
	"unit_id" uuid NOT NULL REFERENCES "lodging_units"("id"),
	"client_id" uuid NOT NULL REFERENCES "users"("id"),
	-- Clé envoyée par l'appli à chaque tentative : un double envoi ne paie jamais deux fois.
	"request_key" uuid NOT NULL,
	"checkin_date" date NOT NULL,
	"checkout_date" date NOT NULL,
	"nights" smallint NOT NULL,
	"guests" smallint NOT NULL,
	"guest_name" varchar(120) NOT NULL,
	"guest_phone" varchar(20),
	"note" text,
	"unit_name" varchar(120) NOT NULL,
	"nightly" jsonb NOT NULL,
	"nights_minor" bigint NOT NULL,
	"stay_fee_minor" bigint DEFAULT 0 NOT NULL,
	"total_minor" bigint NOT NULL,
	-- Devise de la transaction et du règlement (aujourd'hui la même : celle de l'établissement).
	"currency_code" char(3) NOT NULL REFERENCES "currencies"("code"),
	"settlement_currency" char(3) NOT NULL REFERENCES "currencies"("code"),
	"commission_bp" integer NOT NULL,
	"commission_minor" bigint NOT NULL,
	"owner_minor" bigint NOT NULL,
	-- Frais du prestataire de paiement, payés par NOHIVO : ne changent jamais la règle des 15 %.
	"provider_fee_minor" bigint DEFAULT 0 NOT NULL,
	"cancellation_policy" varchar(16) NOT NULL,
	"payment_method" varchar(10) DEFAULT 'wallet' NOT NULL,
	"payment_ref" varchar(80),
	"status" varchar(12) DEFAULT 'confirmed' NOT NULL,
	"payout_state" varchar(10) DEFAULT 'held' NOT NULL,
	"refunded_minor" bigint DEFAULT 0 NOT NULL,
	"checkin_at" timestamp with time zone NOT NULL,
	"checkout_at" timestamp with time zone NOT NULL,
	"release_at" timestamp with time zone NOT NULL,
	"released_at" timestamp with time zone,
	"checked_in_at" timestamp with time zone,
	"checked_out_at" timestamp with time zone,
	"cancelled_at" timestamp with time zone,
	"cancelled_by" varchar(8),
	"cancel_reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "lodging_bookings_number_unique" UNIQUE ("number"),
	CONSTRAINT "lodging_bookings_request_unique" UNIQUE ("client_id", "request_key"),
	CONSTRAINT "lodging_bookings_status_ck" CHECK ("status" IN ('confirmed', 'checked_in', 'completed', 'cancelled', 'no_show')),
	CONSTRAINT "lodging_bookings_payout_ck" CHECK ("payout_state" IN ('held', 'released', 'refunded')),
	CONSTRAINT "lodging_bookings_cancelled_by_ck" CHECK ("cancelled_by" IS NULL OR "cancelled_by" IN ('client', 'owner', 'admin')),
	CONSTRAINT "lodging_bookings_dates_ck" CHECK ("checkout_date" > "checkin_date" AND "nights" = "checkout_date" - "checkin_date" AND "guests" >= 1),
	CONSTRAINT "lodging_bookings_amounts_ck" CHECK ("total_minor" = "nights_minor" + "stay_fee_minor" AND "total_minor" > 0
		AND "commission_minor" + "owner_minor" = "total_minor" - "refunded_minor" AND "refunded_minor" BETWEEN 0 AND "total_minor"
		AND "commission_minor" >= 0 AND "owner_minor" >= 0 AND "provider_fee_minor" >= 0)
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "lodging_bookings_unit_dates_idx" ON "lodging_bookings" ("unit_id", "checkin_date", "checkout_date");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "lodging_bookings_establishment_idx" ON "lodging_bookings" ("establishment_id", "checkin_date");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "lodging_bookings_client_idx" ON "lodging_bookings" ("client_id", "created_at");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "lodging_bookings_release_idx" ON "lodging_bookings" ("payout_state", "release_at");
--> statement-breakpoint
-- Journal financier de NOHIVO PLACE : chaque montant (paiement, commission, part du propriétaire, remboursement, versement).
CREATE TABLE IF NOT EXISTS "lodging_finance_entries" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"booking_id" uuid REFERENCES "lodging_bookings"("id"),
	"establishment_id" uuid NOT NULL REFERENCES "lodging_establishments"("id"),
	"kind" varchar(20) NOT NULL,
	"amount_minor" bigint NOT NULL,
	"currency_code" char(3) NOT NULL REFERENCES "currencies"("code"),
	"note" text,
	"actor_id" uuid REFERENCES "users"("id"),
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "lodging_finance_kind_ck" CHECK ("kind" IN ('payment_received', 'commission', 'owner_due', 'refund', 'commission_adjusted',
		'owner_adjusted', 'owner_paid', 'commission_paid', 'clawback', 'provider_fee', 'payment_failed'))
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "lodging_finance_booking_idx" ON "lodging_finance_entries" ("booking_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "lodging_finance_establishment_idx" ON "lodging_finance_entries" ("establishment_id", "created_at");
--> statement-breakpoint
-- Historique des statuts d'une réservation.
CREATE TABLE IF NOT EXISTS "lodging_booking_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"booking_id" uuid NOT NULL REFERENCES "lodging_bookings"("id") ON DELETE CASCADE,
	"event" varchar(30) NOT NULL,
	"actor_id" uuid REFERENCES "users"("id"),
	"note" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "lodging_booking_events_booking_idx" ON "lodging_booking_events" ("booking_id", "created_at");
--> statement-breakpoint
-- Suivi du séjour : questions envoyées au client à des moments choisis, et ses réponses.
CREATE TABLE IF NOT EXISTS "lodging_followups" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"booking_id" uuid NOT NULL REFERENCES "lodging_bookings"("id") ON DELETE CASCADE,
	"step" varchar(20) NOT NULL,
	"sent_at" timestamp with time zone DEFAULT now() NOT NULL,
	"answer" varchar(40),
	"comment" text,
	"answered_at" timestamp with time zone,
	CONSTRAINT "lodging_followups_unique" UNIQUE ("booking_id", "step")
);
--> statement-breakpoint
-- Préférences du client : 'all' (suivi complet) ou 'essential' (réservation et sécurité seulement).
CREATE TABLE IF NOT EXISTS "lodging_preferences" (
	"user_id" uuid PRIMARY KEY NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
	"followups" varchar(10) DEFAULT 'all' NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "lodging_preferences_ck" CHECK ("followups" IN ('all', 'essential'))
);
--> statement-breakpoint
CREATE SEQUENCE IF NOT EXISTS "lodging_report_number_seq" START WITH 1;
--> statement-breakpoint
-- Signalements et plaintes : jamais modifiables ni supprimables par le propriétaire, qui peut seulement répondre.
CREATE TABLE IF NOT EXISTS "lodging_reports" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"number" varchar(14) DEFAULT ('SP' || lpad(nextval('lodging_report_number_seq')::text, 6, '0')) NOT NULL,
	"kind" varchar(12) DEFAULT 'stay' NOT NULL,
	"booking_id" uuid REFERENCES "lodging_bookings"("id"),
	"establishment_id" uuid NOT NULL REFERENCES "lodging_establishments"("id"),
	"client_id" uuid NOT NULL REFERENCES "users"("id"),
	"category" varchar(16) NOT NULL,
	"rating" smallint,
	"quick_answer" varchar(30),
	"comment" text,
	"priority" varchar(10) DEFAULT 'normal' NOT NULL,
	"status" varchar(12) DEFAULT 'open' NOT NULL,
	"source" varchar(10) DEFAULT 'client' NOT NULL,
	"resolution" text,
	"handled_by" uuid REFERENCES "users"("id"),
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"closed_at" timestamp with time zone,
	CONSTRAINT "lodging_reports_number_unique" UNIQUE ("number"),
	CONSTRAINT "lodging_reports_kind_ck" CHECK ("kind" IN ('stay', 'listing')),
	CONSTRAINT "lodging_reports_category_ck" CHECK ("category" IN ('welcome', 'cleanliness', 'comfort', 'safety', 'prices', 'equipment', 'photos',
		'staff', 'overall', 'fake_listing', 'not_existing', 'fraud', 'other')),
	CONSTRAINT "lodging_reports_rating_ck" CHECK ("rating" IS NULL OR "rating" BETWEEN 1 AND 5),
	CONSTRAINT "lodging_reports_priority_ck" CHECK ("priority" IN ('normal', 'important', 'urgent', 'critical')),
	CONSTRAINT "lodging_reports_status_ck" CHECK ("status" IN ('open', 'in_progress', 'resolved', 'closed')),
	CONSTRAINT "lodging_reports_source_ck" CHECK ("source" IN ('client', 'followup')),
	CONSTRAINT "lodging_reports_stay_ck" CHECK ("kind" = 'listing' OR "booking_id" IS NOT NULL)
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "lodging_reports_status_idx" ON "lodging_reports" ("status", "priority", "created_at");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "lodging_reports_establishment_idx" ON "lodging_reports" ("establishment_id", "created_at");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "lodging_report_messages" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"report_id" uuid NOT NULL REFERENCES "lodging_reports"("id") ON DELETE CASCADE,
	"author_role" varchar(8) NOT NULL,
	"author_id" uuid REFERENCES "users"("id"),
	"body" text NOT NULL,
	"internal" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "lodging_report_messages_role_ck" CHECK ("author_role" IN ('client', 'owner', 'admin', 'system'))
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "lodging_report_messages_report_idx" ON "lodging_report_messages" ("report_id", "created_at");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "lodging_report_photos" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"report_id" uuid NOT NULL REFERENCES "lodging_reports"("id") ON DELETE CASCADE,
	"object_key" text NOT NULL,
	"content_type" varchar(100),
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
-- Avis publics : un par réservation dont le séjour a eu lieu.
CREATE TABLE IF NOT EXISTS "lodging_reviews" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"booking_id" uuid NOT NULL REFERENCES "lodging_bookings"("id"),
	"establishment_id" uuid NOT NULL REFERENCES "lodging_establishments"("id"),
	"client_id" uuid NOT NULL REFERENCES "users"("id"),
	"rating" smallint NOT NULL,
	"scores" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"comment" text,
	"owner_reply" text,
	"owner_replied_at" timestamp with time zone,
	"hidden" boolean DEFAULT false NOT NULL,
	"hidden_reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "lodging_reviews_booking_unique" UNIQUE ("booking_id"),
	CONSTRAINT "lodging_reviews_rating_ck" CHECK ("rating" BETWEEN 1 AND 5)
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "lodging_reviews_establishment_idx" ON "lodging_reviews" ("establishment_id", "created_at");
--> statement-breakpoint
-- Versement des 85 % au propriétaire : 24 heures après l'heure d'arrivée, si le séjour n'est ni annulé ni bloqué par un signalement grave.
INSERT INTO "platform_settings" ("key", "value") VALUES ('place_release_hours', '24'::jsonb), ('place_default_commission_bp', '1500'::jsonb)
ON CONFLICT ("key") DO NOTHING;
--> statement-breakpoint
INSERT INTO "admin_permissions" ("key", "description") VALUES
('place.read', 'NOHIVO PLACE : consulter les établissements, réservations, séjours et statistiques'),
('place.manage', 'NOHIVO PLACE : créer et modifier les établissements et les comptes propriétaires, vérifier, suspendre'),
('place.finance', 'NOHIVO PLACE : paiements, commissions, remboursements et versements aux propriétaires'),
('place.support', 'NOHIVO PLACE : plaintes, signalements, litiges et messages aux clients et propriétaires')
ON CONFLICT ("key") DO UPDATE SET "description" = EXCLUDED."description";
--> statement-breakpoint
INSERT INTO "admin_roles" ("key", "name", "description") VALUES
('place_manager', 'PLACE · Responsable des établissements', 'NOHIVO PLACE : établissements, propriétaires et vérifications'),
('place_finance', 'PLACE · Responsable financier', 'NOHIVO PLACE : paiements, commissions et remboursements'),
('place_support', 'PLACE · Service client', 'NOHIVO PLACE : plaintes, signalements et suivi des séjours')
ON CONFLICT ("key") DO NOTHING;
--> statement-breakpoint
INSERT INTO "admin_role_permissions" ("role_id", "permission")
SELECT r.id, v.perm FROM (VALUES
('super_admin', 'place.read'), ('super_admin', 'place.manage'), ('super_admin', 'place.finance'), ('super_admin', 'place.support'),
('place_manager', 'place.read'), ('place_manager', 'place.manage'),
('place_finance', 'place.read'), ('place_finance', 'place.finance'), ('place_finance', 'finance.read'),
('place_support', 'place.read'), ('place_support', 'place.support')
) AS v(role_key, perm) JOIN "admin_roles" r ON r.key = v.role_key JOIN "admin_permissions" ap ON ap.key = v.perm
ON CONFLICT DO NOTHING;
