CREATE TYPE "public"."mobility_service" AS ENUM('flash', 'go');--> statement-breakpoint
CREATE TYPE "public"."ride_status" AS ENUM('requested', 'accepted', 'in_progress', 'completed', 'cancelled');--> statement-breakpoint
CREATE TYPE "public"."vehicle_type" AS ENUM('moto', 'car', 'tricycle', 'van');--> statement-breakpoint
CREATE TABLE "courier_documents" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"courier_id" uuid NOT NULL,
	"kind" varchar(40) NOT NULL,
	"object_key" text NOT NULL,
	"file_name" varchar(200) NOT NULL,
	"status" "document_status" DEFAULT 'pending' NOT NULL,
	"review_note" text,
	"reviewed_by" uuid,
	"reviewed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "couriers" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"city_id" uuid NOT NULL,
	"vehicle_type" "vehicle_type" NOT NULL,
	"vehicle_label" varchar(120) NOT NULL,
	"plate" varchar(20) NOT NULL,
	"offers_flash" boolean DEFAULT true NOT NULL,
	"offers_go" boolean DEFAULT false NOT NULL,
	"verification_status" "verification_status" DEFAULT 'draft' NOT NULL,
	"rejection_reason" text,
	"verified_at" timestamp with time zone,
	"verified_by" uuid,
	"available" boolean DEFAULT false NOT NULL,
	"rating_avg" numeric(3, 2) DEFAULT '0' NOT NULL,
	"rating_count" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "couriers_user_id_unique" UNIQUE("user_id")
);
--> statement-breakpoint
CREATE TABLE "mobility_tariffs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"country_code" char(2) NOT NULL,
	"city_id" uuid,
	"service" "mobility_service" NOT NULL,
	"vehicle_type" "vehicle_type" NOT NULL,
	"base_minor" bigint DEFAULT 0 NOT NULL,
	"per_km_minor" bigint DEFAULT 0 NOT NULL,
	"min_minor" bigint DEFAULT 0 NOT NULL,
	"fee_bp" integer DEFAULT 0 NOT NULL,
	"currency_code" char(3) NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "rides" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"service" "mobility_service" NOT NULL,
	"client_id" uuid NOT NULL,
	"courier_id" uuid,
	"city_id" uuid NOT NULL,
	"vehicle_type" "vehicle_type" NOT NULL,
	"pickup_address" varchar(255) NOT NULL,
	"pickup_lat" numeric(9, 6) NOT NULL,
	"pickup_lng" numeric(9, 6) NOT NULL,
	"dropoff_address" varchar(255) NOT NULL,
	"dropoff_lat" numeric(9, 6) NOT NULL,
	"dropoff_lng" numeric(9, 6) NOT NULL,
	"distance_m" integer NOT NULL,
	"tariff_id" uuid,
	"price_minor" bigint NOT NULL,
	"fee_minor" bigint DEFAULT 0 NOT NULL,
	"currency_code" char(3) NOT NULL,
	"scheduled_at" timestamp with time zone,
	"passengers" smallint,
	"package_description" varchar(255),
	"recipient_name" varchar(120),
	"recipient_phone" varchar(20),
	"delivery_code" varchar(6),
	"note" varchar(500),
	"status" "ride_status" DEFAULT 'requested' NOT NULL,
	"fee_status" "commission_status",
	"fee_paid_at" timestamp with time zone,
	"accepted_at" timestamp with time zone,
	"started_at" timestamp with time zone,
	"completed_at" timestamp with time zone,
	"cancelled_at" timestamp with time zone,
	"cancelled_by" uuid,
	"cancel_reason" varchar(500),
	"rating" smallint,
	"rating_comment" varchar(1000),
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "courier_documents" ADD CONSTRAINT "courier_documents_courier_id_couriers_id_fk" FOREIGN KEY ("courier_id") REFERENCES "public"."couriers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "courier_documents" ADD CONSTRAINT "courier_documents_reviewed_by_users_id_fk" FOREIGN KEY ("reviewed_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "couriers" ADD CONSTRAINT "couriers_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "couriers" ADD CONSTRAINT "couriers_city_id_cities_id_fk" FOREIGN KEY ("city_id") REFERENCES "public"."cities"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "couriers" ADD CONSTRAINT "couriers_verified_by_users_id_fk" FOREIGN KEY ("verified_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mobility_tariffs" ADD CONSTRAINT "mobility_tariffs_country_code_countries_code_fk" FOREIGN KEY ("country_code") REFERENCES "public"."countries"("code") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mobility_tariffs" ADD CONSTRAINT "mobility_tariffs_city_id_cities_id_fk" FOREIGN KEY ("city_id") REFERENCES "public"."cities"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mobility_tariffs" ADD CONSTRAINT "mobility_tariffs_currency_code_currencies_code_fk" FOREIGN KEY ("currency_code") REFERENCES "public"."currencies"("code") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rides" ADD CONSTRAINT "rides_client_id_users_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rides" ADD CONSTRAINT "rides_courier_id_couriers_id_fk" FOREIGN KEY ("courier_id") REFERENCES "public"."couriers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rides" ADD CONSTRAINT "rides_city_id_cities_id_fk" FOREIGN KEY ("city_id") REFERENCES "public"."cities"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rides" ADD CONSTRAINT "rides_tariff_id_mobility_tariffs_id_fk" FOREIGN KEY ("tariff_id") REFERENCES "public"."mobility_tariffs"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rides" ADD CONSTRAINT "rides_currency_code_currencies_code_fk" FOREIGN KEY ("currency_code") REFERENCES "public"."currencies"("code") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rides" ADD CONSTRAINT "rides_cancelled_by_users_id_fk" FOREIGN KEY ("cancelled_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "couriers_city_idx" ON "couriers" USING btree ("city_id","verification_status","available");--> statement-breakpoint
CREATE INDEX "mobility_tariffs_country_idx" ON "mobility_tariffs" USING btree ("country_code","service");--> statement-breakpoint
CREATE INDEX "rides_client_idx" ON "rides" USING btree ("client_id","created_at");--> statement-breakpoint
CREATE INDEX "rides_courier_idx" ON "rides" USING btree ("courier_id","status");--> statement-breakpoint
CREATE INDEX "rides_open_idx" ON "rides" USING btree ("city_id","status","service");--> statement-breakpoint
INSERT INTO "mobility_tariffs" ("country_code", "service", "vehicle_type", "base_minor", "per_km_minor", "min_minor", "fee_bp", "currency_code")
SELECT 'CM', v.service::mobility_service, v.vehicle::vehicle_type, v.base, v.km, v.min, v.fee, 'XAF'
FROM (VALUES ('flash', 'moto', 500, 150, 1000, 1000), ('flash', 'tricycle', 1000, 200, 2000, 1000), ('flash', 'car', 1500, 250, 2500, 1000),
             ('flash', 'van', 5000, 500, 10000, 1000), ('go', 'moto', 200, 100, 300, 1000), ('go', 'car', 1000, 250, 1500, 1000)) v(service, vehicle, base, km, min, fee)
WHERE EXISTS (SELECT 1 FROM countries WHERE code = 'CM') AND EXISTS (SELECT 1 FROM currencies WHERE code = 'XAF');
