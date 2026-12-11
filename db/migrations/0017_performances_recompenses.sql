-- Performances des professionnels (passagers transportés, courses, satisfaction), classements et récompenses mensuelles
-- définies par l'administration (critères et montants réglables, aucun montant fixé dans le code).
ALTER TYPE "public"."wallet_tx_kind" ADD VALUE IF NOT EXISTS 'performance_reward';
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "reward_programs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" varchar(120) NOT NULL,
	"country_code" char(2) REFERENCES "countries"("code"),
	"criteria" jsonb NOT NULL,
	"winners" smallint DEFAULT 3 NOT NULL,
	"reward_label" varchar(255),
	"reward_minor" bigint,
	"currency_code" char(3) REFERENCES "currencies"("code"),
	"active" boolean DEFAULT true NOT NULL,
	"created_by" uuid REFERENCES "users"("id"),
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "reward_programs_winners_check" CHECK ("winners" BETWEEN 1 AND 100),
	CONSTRAINT "reward_programs_amount_check" CHECK ("reward_minor" IS NULL OR ("reward_minor" > 0 AND "currency_code" IS NOT NULL))
);
--> statement-breakpoint
-- Récompenses attribuées : une par programme, mois et professionnel.
CREATE TABLE IF NOT EXISTS "reward_awards" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"program_id" uuid NOT NULL REFERENCES "reward_programs"("id"),
	"period_start" date NOT NULL,
	"courier_id" uuid NOT NULL REFERENCES "couriers"("id"),
	"rank" smallint NOT NULL,
	"metrics" jsonb NOT NULL,
	"amount_minor" bigint,
	"currency_code" char(3) REFERENCES "currencies"("code"),
	"paid" boolean DEFAULT false NOT NULL,
	"note" varchar(500),
	"awarded_by" uuid NOT NULL REFERENCES "users"("id"),
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "reward_awards_once" UNIQUE ("program_id", "period_start", "courier_id")
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "rides_courier_completed_idx" ON "rides" ("courier_id", "completed_at") WHERE "status" = 'completed';
--> statement-breakpoint
INSERT INTO "platform_settings" ("key", "value") VALUES ('performance', '{"dailyPassengerGoal": 10}'::jsonb)
ON CONFLICT ("key") DO NOTHING;
