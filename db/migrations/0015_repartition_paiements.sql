-- Répartition des paiements par portefeuille (client 3,5 %, parrain du professionnel 3,5 %, NOHIVO 13 %, professionnel 80 %),
-- après confirmation du paiement par le client ; portefeuille NOHIVO ; litiges de paiement ; minimums de retrait.
ALTER TYPE "public"."wallet_tx_kind" ADD VALUE IF NOT EXISTS 'platform_share';
--> statement-breakpoint
-- Portefeuille de la plateforme : un par devise, sans utilisateur.
ALTER TABLE "wallets" ALTER COLUMN "user_id" DROP NOT NULL;
--> statement-breakpoint
ALTER TABLE "wallets" ADD COLUMN IF NOT EXISTS "owner" varchar(10) DEFAULT 'user' NOT NULL;
--> statement-breakpoint
ALTER TABLE "wallets" ADD CONSTRAINT "wallets_owner_check" CHECK (("owner" = 'user' AND "user_id" IS NOT NULL) OR ("owner" = 'platform' AND "user_id" IS NULL));
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "wallets_platform_currency_uq" ON "wallets" ("currency_code") WHERE "owner" = 'platform';
--> statement-breakpoint
-- Demande de paiement au client à la fin d'une course payée par portefeuille, et sa réponse.
ALTER TABLE "rides" ADD COLUMN IF NOT EXISTS "payment_requested_at" timestamp with time zone;
--> statement-breakpoint
ALTER TABLE "rides" ADD COLUMN IF NOT EXISTS "payment_request_count" integer DEFAULT 0 NOT NULL;
--> statement-breakpoint
ALTER TABLE "rides" ADD COLUMN IF NOT EXISTS "payment_declined_at" timestamp with time zone;
--> statement-breakpoint
ALTER TABLE "rides" ADD COLUMN IF NOT EXISTS "payment_decline_reason" varchar(255);
--> statement-breakpoint
ALTER TABLE "rides" ADD COLUMN IF NOT EXISTS "payment_confirmed_at" timestamp with time zone;
--> statement-breakpoint
CREATE SEQUENCE IF NOT EXISTS "ride_settlement_seq";
--> statement-breakpoint
-- Une répartition par course, jamais deux : référence unique, taux appliqués et montants en unités entières.
CREATE TABLE IF NOT EXISTS "ride_settlements" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"reference" varchar(20) DEFAULT ('REP' || lpad(nextval('ride_settlement_seq')::text, 8, '0')) NOT NULL,
	"ride_id" uuid NOT NULL REFERENCES "rides"("id"),
	"currency_code" char(3) NOT NULL REFERENCES "currencies"("code"),
	"total_minor" bigint NOT NULL,
	"client_bp" integer NOT NULL,
	"referrer_bp" integer NOT NULL,
	"platform_bp" integer NOT NULL,
	"pro_bp" integer NOT NULL,
	"client_minor" bigint NOT NULL,
	"referrer_minor" bigint NOT NULL,
	"platform_minor" bigint NOT NULL,
	"pro_minor" bigint NOT NULL,
	"client_id" uuid NOT NULL REFERENCES "users"("id"),
	"pro_id" uuid NOT NULL REFERENCES "users"("id"),
	"referrer_id" uuid REFERENCES "users"("id"),
	"referrer_rule" varchar(12) NOT NULL,
	"confirmed_by" uuid REFERENCES "users"("id"),
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "ride_settlements_ride_unique" UNIQUE ("ride_id"),
	CONSTRAINT "ride_settlements_reference_unique" UNIQUE ("reference"),
	CONSTRAINT "ride_settlements_total_check" CHECK ("client_minor" + "referrer_minor" + "platform_minor" + "pro_minor" = "total_minor"),
	CONSTRAINT "ride_settlements_rates_check" CHECK ("client_bp" + "referrer_bp" + "platform_bp" + "pro_bp" = 10000),
	CONSTRAINT "ride_settlements_rule_check" CHECK ("referrer_rule" IN ('referrer', 'platform', 'pro'))
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "ride_settlements_created_idx" ON "ride_settlements" ("created_at");
--> statement-breakpoint
DROP TRIGGER IF EXISTS "ride_settlements_append_only" ON "ride_settlements";
--> statement-breakpoint
CREATE TRIGGER "ride_settlements_append_only" BEFORE UPDATE OR DELETE ON "ride_settlements"
  FOR EACH ROW EXECUTE FUNCTION "nohivo_append_only"();
--> statement-breakpoint
CREATE SEQUENCE IF NOT EXISTS "ride_dispute_seq";
--> statement-breakpoint
-- Litiges de paiement : un client dit avoir payé, le professionnel le conteste (ou l'inverse).
CREATE TABLE IF NOT EXISTS "ride_disputes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"reference" varchar(20) DEFAULT ('LIT' || lpad(nextval('ride_dispute_seq')::text, 6, '0')) NOT NULL,
	"ride_id" uuid NOT NULL REFERENCES "rides"("id"),
	"opened_by" uuid NOT NULL REFERENCES "users"("id"),
	"opener_role" varchar(10) NOT NULL,
	"reason" text NOT NULL,
	"status" varchar(12) DEFAULT 'open' NOT NULL,
	"resolution" varchar(12),
	"decision_note" text,
	"resolved_by" uuid REFERENCES "users"("id"),
	"resolved_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "ride_disputes_reference_unique" UNIQUE ("reference"),
	CONSTRAINT "ride_disputes_role_check" CHECK ("opener_role" IN ('client', 'courier')),
	CONSTRAINT "ride_disputes_status_check" CHECK ("status" IN ('open', 'resolved')),
	CONSTRAINT "ride_disputes_resolution_check" CHECK ("resolution" IS NULL OR "resolution" IN ('release', 'refund', 'cash_paid', 'cash_unpaid', 'dismissed'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "ride_disputes_one_open" ON "ride_disputes" ("ride_id") WHERE "status" = 'open';
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "ride_disputes_status_idx" ON "ride_disputes" ("status", "created_at");
--> statement-breakpoint
-- Pièces jointes des litiges (photos, captures, reçus), stockage privé.
CREATE TABLE IF NOT EXISTS "ride_dispute_files" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"dispute_id" uuid NOT NULL REFERENCES "ride_disputes"("id") ON DELETE CASCADE,
	"object_key" varchar(255) NOT NULL,
	"file_name" varchar(200) NOT NULL,
	"uploaded_by" uuid NOT NULL REFERENCES "users"("id"),
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
INSERT INTO "platform_settings" ("key", "value") VALUES
  ('payment_split', '{"clientBp": 350, "referrerBp": 350, "platformBp": 1300, "proBp": 8000, "noReferrer": "platform"}'::jsonb),
  ('withdrawal_minimums', '{"earnings": {"amountMinor": 1000, "currency": "USD"}, "commission": {"amountMinor": 3000, "currency": "USD"}}'::jsonb)
ON CONFLICT ("key") DO NOTHING;
