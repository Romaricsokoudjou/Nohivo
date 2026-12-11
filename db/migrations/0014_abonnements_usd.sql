-- Abonnements des professionnels du transport et de la livraison : prix de base en dollars (réglables),
-- convertis dans la monnaie de chaque pays au taux du jour ou au taux fixé par l'administration,
-- rappels avant l'échéance et réglages de la plateforme.

-- Prix de base de chaque abonnement, dans une monnaie de référence (USD).
CREATE TABLE IF NOT EXISTS "plan_base_prices" (
	"plan" "partner_plan" PRIMARY KEY NOT NULL,
	"price_minor" bigint NOT NULL,
	"currency_code" char(3) NOT NULL REFERENCES "currencies"("code"),
	"duration_days" smallint DEFAULT 30 NOT NULL,
	"updated_by" uuid REFERENCES "users"("id"),
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "plan_base_prices_price_check" CHECK ("price_minor" >= 0),
	CONSTRAINT "plan_base_prices_duration_check" CHECK ("duration_days" BETWEEN 1 AND 366)
);
--> statement-breakpoint
-- Voiture 25 USD, moto 15 USD, livraison 25 USD, pour 30 jours.
INSERT INTO "plan_base_prices" ("plan", "price_minor", "currency_code")
SELECT v.plan::partner_plan, v.price, 'USD'
FROM (VALUES ('driver_car', 2500), ('driver_moto', 1500), ('delivery', 2500)) v(plan, price)
WHERE EXISTS (SELECT 1 FROM currencies WHERE code = 'USD')
ON CONFLICT ("plan") DO NOTHING;
--> statement-breakpoint
-- Les prix par pays deviennent des exceptions : sans exception, le prix de base converti s'applique.
-- Les prix posés automatiquement au lancement (jamais modifiés par un administrateur) laissent place au prix de base.
DELETE FROM "partner_plan_prices" WHERE "updated_by" IS NULL;
--> statement-breakpoint
-- Taux fixé à la main : la mise à jour quotidienne ne le remplace pas.
ALTER TABLE "exchange_rates" ADD COLUMN IF NOT EXISTS "manual" boolean DEFAULT false NOT NULL;
--> statement-breakpoint
ALTER TABLE "exchange_rates" ADD COLUMN IF NOT EXISTS "set_by" uuid REFERENCES "users"("id");
--> statement-breakpoint
-- Chaque abonnement garde le prix de base et le taux utilisés pour son prix local.
ALTER TABLE "courier_subscriptions" ADD COLUMN IF NOT EXISTS "base_price_minor" bigint;
--> statement-breakpoint
ALTER TABLE "courier_subscriptions" ADD COLUMN IF NOT EXISTS "base_currency" char(3);
--> statement-breakpoint
ALTER TABLE "courier_subscriptions" ADD COLUMN IF NOT EXISTS "exchange_rate" numeric(24, 10);
--> statement-breakpoint
-- Rappels envoyés : un seul par échéance et par type (48 h, 24 h, expiré).
CREATE TABLE IF NOT EXISTS "subscription_notices" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"courier_id" uuid NOT NULL REFERENCES "couriers"("id") ON DELETE CASCADE,
	"period_end" timestamp with time zone NOT NULL,
	"kind" varchar(12) NOT NULL,
	"sent_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "subscription_notices_once" UNIQUE ("courier_id", "period_end", "kind")
);
--> statement-breakpoint
-- Réglages de la plateforme modifiables sans code (chaque modification est inscrite au journal d'audit).
CREATE TABLE IF NOT EXISTS "platform_settings" (
	"key" varchar(60) PRIMARY KEY NOT NULL,
	"value" jsonb NOT NULL,
	"updated_by" uuid REFERENCES "users"("id"),
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
INSERT INTO "platform_settings" ("key", "value") VALUES ('subscription_reminder_hours', '[48, 24]'::jsonb)
ON CONFLICT ("key") DO NOTHING;
