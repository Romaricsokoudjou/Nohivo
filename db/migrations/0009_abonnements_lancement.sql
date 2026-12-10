-- Abonnements de 30 jours des livreurs et chauffeurs (NOHIVO FLASH et GO), qui remplacent la part prélevée sur chaque course,
-- et lancement commercial ville par ville.
CREATE TYPE "public"."partner_plan" AS ENUM('driver_car', 'driver_moto', 'delivery');
--> statement-breakpoint
ALTER TYPE "public"."wallet_tx_kind" ADD VALUE IF NOT EXISTS 'subscription';
--> statement-breakpoint
-- Prix de l'abonnement par pays : chauffeur de voiture, chauffeur de moto, livreur.
CREATE TABLE IF NOT EXISTS "partner_plan_prices" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"country_code" char(2) NOT NULL REFERENCES "countries"("code"),
	"plan" "partner_plan" NOT NULL,
	"price_minor" bigint NOT NULL,
	"currency_code" char(3) NOT NULL REFERENCES "currencies"("code"),
	"duration_days" smallint DEFAULT 30 NOT NULL,
	"updated_by" uuid REFERENCES "users"("id"),
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "partner_plan_prices_country_plan_unique" UNIQUE ("country_code", "plan")
);
--> statement-breakpoint
-- Chaque abonnement payé : la période couverte et la façon dont il a été réglé.
CREATE TABLE IF NOT EXISTS "courier_subscriptions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"courier_id" uuid NOT NULL REFERENCES "couriers"("id") ON DELETE CASCADE,
	"plan" "partner_plan" NOT NULL,
	"price_minor" bigint NOT NULL,
	"currency_code" char(3) NOT NULL REFERENCES "currencies"("code"),
	"starts_at" timestamp with time zone NOT NULL,
	"ends_at" timestamp with time zone NOT NULL,
	"method" varchar(20) NOT NULL,
	"recorded_by" uuid REFERENCES "users"("id"),
	"note" varchar(255),
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "courier_subscriptions_courier_idx" ON "courier_subscriptions" ("courier_id", "ends_at");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "courier_subscriptions_created_idx" ON "courier_subscriptions" ("created_at");
--> statement-breakpoint
-- Grille du Cameroun : 10 000 F (voiture), 5 000 F (moto), 2 500 F (livreur) pour 30 jours.
INSERT INTO "partner_plan_prices" ("country_code", "plan", "price_minor", "currency_code")
SELECT 'CM', v.plan::partner_plan, v.price, 'XAF'
FROM (VALUES ('driver_car', 10000), ('driver_moto', 5000), ('delivery', 2500)) v(plan, price)
WHERE EXISTS (SELECT 1 FROM countries WHERE code = 'CM') AND EXISTS (SELECT 1 FROM currencies WHERE code = 'XAF')
ON CONFLICT ("country_code", "plan") DO NOTHING;
--> statement-breakpoint
-- L'abonnement remplace la part de 10 % prélevée sur chaque course au Cameroun.
UPDATE "mobility_tariffs" SET "fee_bp" = 0 WHERE "country_code" = 'CM' AND "fee_bp" > 0;
--> statement-breakpoint
-- Lancement par ville : seules les villes lancées d'un pays lancé acceptent des commandes.
ALTER TABLE "cities" ADD COLUMN IF NOT EXISTS "launched" boolean DEFAULT false NOT NULL;
--> statement-breakpoint
-- Les villes des pays déjà lancés restent ouvertes, comme avant.
UPDATE "cities" ci SET "launched" = true FROM "countries" co WHERE co."code" = ci."country_code" AND co."launched";
