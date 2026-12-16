-- NOHIVO : système central de remboursement (Romaric, 16 décembre 2026, son cahier des charges « SYSTÈME DE REMBOURSEMENT
-- NOHIVO » et sa maquette validée). Le client demande un remboursement sur une course, une livraison, un rendez-vous WORKERS,
-- une réservation PLACE, une commande STORE ou un repas ; l'administration décide (intégral, partiel, refus, informations),
-- puis confirme l'exécution : crédit du portefeuille NOHIVO, ou envoi Mobile Money / autre moyen fait à la main avec sa référence.
-- Historique non modifiable. Ajouts seulement : rien n'est modifié ni supprimé.
ALTER TYPE "wallet_tx_kind" ADD VALUE IF NOT EXISTS 'claim_refund';
--> statement-breakpoint
CREATE SEQUENCE IF NOT EXISTS "refund_request_number_seq";
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "refund_requests" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"number" varchar(12) NOT NULL DEFAULT ('RB-' || lpad(nextval('refund_request_number_seq')::text, 6, '0')),
	"user_id" uuid NOT NULL REFERENCES "users"("id"),
	"source_type" varchar(12) NOT NULL,
	"source_id" uuid NOT NULL,
	"service" varchar(20) NOT NULL,
	"source_ref" varchar(40) NOT NULL,
	"currency_code" char(3) NOT NULL REFERENCES "currencies"("code"),
	"paid_minor" bigint NOT NULL,
	"requested_minor" bigint NOT NULL,
	"approved_minor" bigint,
	"refunded_minor" bigint DEFAULT 0 NOT NULL,
	"reason" varchar(40) NOT NULL,
	"description" text NOT NULL,
	"status" varchar(20) DEFAULT 'pending' NOT NULL,
	"method" varchar(16),
	"payout_account" varchar(64),
	"payout_name" varchar(120),
	"provider_reference" varchar(120),
	"executed_via" varchar(8),
	"execution_key" uuid,
	"last_error" text,
	"auto_rule" varchar(30),
	"decided_by" uuid REFERENCES "users"("id"),
	"decided_at" timestamp with time zone,
	"executed_by" uuid REFERENCES "users"("id"),
	"executed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "refund_requests_source_ck" CHECK ("source_type" IN ('ride', 'booking', 'lodging', 'store', 'food')),
	CONSTRAINT "refund_requests_status_ck" CHECK ("status" IN ('pending', 'reviewing', 'info_requested', 'approved', 'rejected', 'processing', 'refunded', 'cancelled')),
	CONSTRAINT "refund_requests_via_ck" CHECK ("executed_via" IS NULL OR "executed_via" IN ('service', 'nohivo')),
	CONSTRAINT "refund_requests_method_ck" CHECK ("method" IS NULL OR "method" IN ('wallet', 'mobile_money', 'other')),
	CONSTRAINT "refund_requests_amounts_ck" CHECK ("paid_minor" > 0 AND "requested_minor" > 0 AND "requested_minor" <= "paid_minor"
		AND ("approved_minor" IS NULL OR ("approved_minor" > 0 AND "approved_minor" <= "paid_minor"))
		AND "refunded_minor" >= 0 AND "refunded_minor" <= "paid_minor")
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "refund_requests_number_uq" ON "refund_requests" ("number");
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "refund_requests_open_source_uq" ON "refund_requests" ("source_type", "source_id")
	WHERE "status" IN ('pending', 'reviewing', 'info_requested', 'approved', 'processing');
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "refund_requests_user_idx" ON "refund_requests" ("user_id", "created_at");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "refund_requests_status_idx" ON "refund_requests" ("status", "created_at");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "refund_request_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"request_id" uuid NOT NULL REFERENCES "refund_requests"("id"),
	"actor_id" uuid REFERENCES "users"("id"),
	"actor_role" varchar(8) NOT NULL,
	"action" varchar(30) NOT NULL,
	"from_status" varchar(20),
	"to_status" varchar(20),
	"amount_minor" bigint,
	"method" varchar(16),
	"reference" varchar(120),
	"note" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "refund_request_events_role_ck" CHECK ("actor_role" IN ('client', 'admin', 'system'))
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "refund_request_events_request_idx" ON "refund_request_events" ("request_id", "created_at");
--> statement-breakpoint
DROP TRIGGER IF EXISTS "refund_request_events_append_only" ON "refund_request_events";
--> statement-breakpoint
CREATE TRIGGER "refund_request_events_append_only" BEFORE UPDATE OR DELETE ON "refund_request_events"
  FOR EACH ROW EXECUTE FUNCTION "nohivo_append_only"();
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "refund_request_files" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"request_id" uuid NOT NULL REFERENCES "refund_requests"("id"),
	"object_key" text NOT NULL,
	"content_type" varchar(100) NOT NULL,
	"size" integer NOT NULL,
	"uploaded_by" uuid NOT NULL REFERENCES "users"("id"),
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "refund_request_files_request_idx" ON "refund_request_files" ("request_id");
--> statement-breakpoint
INSERT INTO "platform_settings" ("key", "value") VALUES ('refund_auto_rules', '{"cancelledUnrefunded":true,"smallAmount":false,"smallAmountUsdCents":500}'::jsonb) ON CONFLICT ("key") DO NOTHING;
