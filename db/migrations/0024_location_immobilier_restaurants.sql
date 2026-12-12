-- Location de véhicules, immobilier et restaurants : trois nouveaux modèles d'activité pour les professionnels.
-- Les loueurs publient leurs véhicules et leurs tarifs, les agences leurs biens ; chaque annonce est vérifiée par
-- l'administration avant d'être visible. Les restaurants publient leur menu et reçoivent des commandes, livrées par NOHIVO DELIVERY.
ALTER TYPE "public"."pro_kind" ADD VALUE IF NOT EXISTS 'car_rental';
--> statement-breakpoint
ALTER TYPE "public"."pro_kind" ADD VALUE IF NOT EXISTS 'real_estate';
--> statement-breakpoint
ALTER TYPE "public"."pro_kind" ADD VALUE IF NOT EXISTS 'restaurant';
--> statement-breakpoint
ALTER TYPE "public"."wallet_tx_kind" ADD VALUE IF NOT EXISTS 'food_payment';
--> statement-breakpoint
ALTER TYPE "public"."wallet_tx_kind" ADD VALUE IF NOT EXISTS 'food_refund';
--> statement-breakpoint
ALTER TYPE "public"."wallet_tx_kind" ADD VALUE IF NOT EXISTS 'food_earning';
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "rental_vehicles" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"pro_id" uuid NOT NULL REFERENCES "pro_profiles"("id") ON DELETE CASCADE,
	"brand" varchar(60) NOT NULL,
	"model" varchar(80) NOT NULL,
	"year" smallint NOT NULL,
	"category" varchar(12) NOT NULL,
	"transmission" varchar(10) NOT NULL,
	"seats" smallint NOT NULL,
	"fuel" varchar(10) DEFAULT 'petrol' NOT NULL,
	"air_conditioning" boolean DEFAULT true NOT NULL,
	"with_driver" boolean DEFAULT false NOT NULL,
	"price_day_minor" bigint NOT NULL,
	"price_week_minor" bigint,
	"price_month_minor" bigint,
	"driver_day_minor" bigint,
	"deposit_minor" bigint,
	"km_per_day" integer,
	"conditions" text,
	"currency_code" char(3) NOT NULL REFERENCES "currencies"("code"),
	"city_id" uuid NOT NULL REFERENCES "cities"("id"),
	"status" "verification_status" DEFAULT 'draft' NOT NULL,
	"submitted_at" timestamp with time zone,
	"reviewed_by" uuid REFERENCES "users"("id"),
	"reviewed_at" timestamp with time zone,
	"review_note" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "rental_vehicles_category_ck" CHECK ("category" IN ('city', 'sedan', 'suv', '4x4', 'minibus', 'van', 'moto')),
	CONSTRAINT "rental_vehicles_transmission_ck" CHECK ("transmission" IN ('automatic', 'manual')),
	CONSTRAINT "rental_vehicles_fuel_ck" CHECK ("fuel" IN ('petrol', 'diesel', 'hybrid', 'electric')),
	CONSTRAINT "rental_vehicles_seats_ck" CHECK ("seats" BETWEEN 1 AND 60),
	CONSTRAINT "rental_vehicles_year_ck" CHECK ("year" BETWEEN 1980 AND 2100),
	CONSTRAINT "rental_vehicles_price_ck" CHECK ("price_day_minor" > 0 AND coalesce("price_week_minor", 1) > 0 AND coalesce("price_month_minor", 1) > 0
		AND coalesce("driver_day_minor", 0) >= 0 AND coalesce("deposit_minor", 0) >= 0 AND coalesce("km_per_day", 1) > 0)
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "rental_vehicles_status_idx" ON "rental_vehicles" ("status", "city_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "rental_vehicles_pro_idx" ON "rental_vehicles" ("pro_id");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "rental_vehicle_photos" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"vehicle_id" uuid NOT NULL REFERENCES "rental_vehicles"("id") ON DELETE CASCADE,
	"object_key" text NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "rental_vehicle_photos_vehicle_idx" ON "rental_vehicle_photos" ("vehicle_id");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "properties" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"pro_id" uuid NOT NULL REFERENCES "pro_profiles"("id") ON DELETE CASCADE,
	"offer" varchar(10) NOT NULL,
	"type" varchar(12) NOT NULL,
	"title" varchar(120) NOT NULL,
	"city_id" uuid NOT NULL REFERENCES "cities"("id"),
	"district" varchar(120) NOT NULL,
	"price_minor" bigint NOT NULL,
	"period" varchar(8),
	"currency_code" char(3) NOT NULL REFERENCES "currencies"("code"),
	"bedrooms" smallint,
	"bathrooms" smallint,
	"surface_m2" integer,
	"furnished" boolean DEFAULT false NOT NULL,
	"deposit" varchar(60),
	"agency_fee" varchar(60),
	"description" text NOT NULL,
	"video_url" varchar(500),
	"status" "verification_status" DEFAULT 'draft' NOT NULL,
	"submitted_at" timestamp with time zone,
	"reviewed_by" uuid REFERENCES "users"("id"),
	"reviewed_at" timestamp with time zone,
	"review_note" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "properties_offer_ck" CHECK ("offer" IN ('rent', 'sale', 'short_stay')),
	CONSTRAINT "properties_type_ck" CHECK ("type" IN ('house', 'apartment', 'studio', 'room', 'land', 'office', 'shop')),
	CONSTRAINT "properties_period_ck" CHECK (("offer" = 'sale' AND "period" IS NULL) OR ("offer" <> 'sale' AND "period" IN ('night', 'week', 'month'))),
	CONSTRAINT "properties_price_ck" CHECK ("price_minor" > 0),
	CONSTRAINT "properties_sizes_ck" CHECK (coalesce("bedrooms", 0) BETWEEN 0 AND 50 AND coalesce("bathrooms", 0) BETWEEN 0 AND 50
		AND coalesce("surface_m2", 1) BETWEEN 1 AND 10000000)
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "properties_status_idx" ON "properties" ("status", "city_id", "offer");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "properties_pro_idx" ON "properties" ("pro_id");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "property_photos" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"property_id" uuid NOT NULL REFERENCES "properties"("id") ON DELETE CASCADE,
	"object_key" text NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "property_photos_property_idx" ON "property_photos" ("property_id");
--> statement-breakpoint
-- Demandes des clients : réservation d'un véhicule pour des dates, ou visite d'un bien.
CREATE TABLE IF NOT EXISTS "listing_requests" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"kind" varchar(10) NOT NULL,
	"vehicle_id" uuid REFERENCES "rental_vehicles"("id") ON DELETE CASCADE,
	"property_id" uuid REFERENCES "properties"("id") ON DELETE CASCADE,
	"pro_id" uuid NOT NULL REFERENCES "pro_profiles"("id") ON DELETE CASCADE,
	"client_id" uuid NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
	"start_date" date,
	"end_date" date,
	"with_driver" boolean DEFAULT false NOT NULL,
	"visit_at" timestamp with time zone,
	"message" text,
	"total_minor" bigint,
	"currency_code" char(3) REFERENCES "currencies"("code"),
	"status" varchar(10) DEFAULT 'pending' NOT NULL,
	"decline_reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"decided_at" timestamp with time zone,
	CONSTRAINT "listing_requests_kind_ck" CHECK (("kind" = 'vehicle' AND "vehicle_id" IS NOT NULL AND "start_date" IS NOT NULL AND "end_date" >= "start_date")
		OR ("kind" = 'property' AND "property_id" IS NOT NULL)),
	CONSTRAINT "listing_requests_status_ck" CHECK ("status" IN ('pending', 'accepted', 'declined', 'cancelled'))
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "listing_requests_pro_idx" ON "listing_requests" ("pro_id", "status");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "listing_requests_client_idx" ON "listing_requests" ("client_id");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "restaurant_settings" (
	"pro_id" uuid PRIMARY KEY NOT NULL REFERENCES "pro_profiles"("id") ON DELETE CASCADE,
	"cuisine" varchar(80),
	"is_open" boolean DEFAULT false NOT NULL,
	"delivery" boolean DEFAULT true NOT NULL,
	"takeaway" boolean DEFAULT true NOT NULL,
	"prep_minutes" smallint DEFAULT 25 NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "restaurant_settings_mode_ck" CHECK ("delivery" OR "takeaway"),
	CONSTRAINT "restaurant_settings_prep_ck" CHECK ("prep_minutes" BETWEEN 5 AND 180)
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "restaurant_dishes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"pro_id" uuid NOT NULL REFERENCES "pro_profiles"("id") ON DELETE CASCADE,
	"category" varchar(40) DEFAULT 'Plats' NOT NULL,
	"name" varchar(120) NOT NULL,
	"description" text,
	"price_minor" bigint NOT NULL,
	"currency_code" char(3) NOT NULL REFERENCES "currencies"("code"),
	"options" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"available" boolean DEFAULT true NOT NULL,
	"delivery" boolean DEFAULT true NOT NULL,
	"photo_key" text,
	"sort_order" integer DEFAULT 100 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "restaurant_dishes_price_ck" CHECK ("price_minor" > 0)
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "restaurant_dishes_pro_idx" ON "restaurant_dishes" ("pro_id");
--> statement-breakpoint
-- Commandes de repas. En livraison, une course NOHIVO DELIVERY part du restaurant quand la commande est prête.
-- Payée par portefeuille, la somme reste chez NOHIVO jusqu'à la remise au client, puis va au restaurant.
CREATE TABLE IF NOT EXISTS "food_orders" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"number" bigint GENERATED ALWAYS AS IDENTITY (START WITH 1001) NOT NULL,
	"pro_id" uuid NOT NULL REFERENCES "pro_profiles"("id"),
	"client_id" uuid NOT NULL REFERENCES "users"("id"),
	"mode" varchar(10) NOT NULL,
	"items" jsonb NOT NULL,
	"subtotal_minor" bigint NOT NULL,
	"delivery_minor" bigint DEFAULT 0 NOT NULL,
	"total_minor" bigint NOT NULL,
	"currency_code" char(3) NOT NULL REFERENCES "currencies"("code"),
	"payment_method" varchar(8) NOT NULL,
	"payment_state" varchar(10) DEFAULT 'unpaid' NOT NULL,
	-- Paid with the wallet: true while NOHIVO still holds the delivery price too (it moves to the NOHIVO DELIVERY run when the rider is called).
	"delivery_held" boolean DEFAULT false NOT NULL,
	"city_id" uuid REFERENCES "cities"("id"),
	"dropoff_address" varchar(255),
	"dropoff_lat" numeric(9, 6),
	"dropoff_lng" numeric(9, 6),
	"recipient_phone" varchar(20),
	"note" text,
	"status" varchar(12) DEFAULT 'pending' NOT NULL,
	"prep_minutes" smallint,
	"ride_id" uuid REFERENCES "rides"("id"),
	"refuse_reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"accepted_at" timestamp with time zone,
	"ready_at" timestamp with time zone,
	"completed_at" timestamp with time zone,
	"cancelled_at" timestamp with time zone,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "food_orders_number_unique" UNIQUE ("number"),
	CONSTRAINT "food_orders_mode_ck" CHECK ("mode" IN ('delivery', 'takeaway')),
	CONSTRAINT "food_orders_payment_ck" CHECK ("payment_method" IN ('wallet', 'cash')),
	CONSTRAINT "food_orders_payment_state_ck" CHECK ("payment_state" IN ('unpaid', 'held', 'released', 'refunded')),
	CONSTRAINT "food_orders_status_ck" CHECK ("status" IN ('pending', 'accepted', 'ready', 'picked_up', 'completed', 'refused', 'cancelled')),
	CONSTRAINT "food_orders_amounts_ck" CHECK ("subtotal_minor" > 0 AND "delivery_minor" >= 0 AND "total_minor" = "subtotal_minor" + "delivery_minor"),
	CONSTRAINT "food_orders_delivery_ck" CHECK ("mode" = 'takeaway' OR ("dropoff_address" IS NOT NULL AND "dropoff_lat" IS NOT NULL AND "city_id" IS NOT NULL))
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "food_orders_pro_idx" ON "food_orders" ("pro_id", "status");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "food_orders_client_idx" ON "food_orders" ("client_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "food_orders_ride_idx" ON "food_orders" ("ride_id");
