-- Plaintes contre un professionnel du transport ou de la livraison, avec justificatifs, suivi et historique des décisions.
CREATE SEQUENCE IF NOT EXISTS "pro_complaint_seq";
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "pro_complaints" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"reference" varchar(20) DEFAULT ('PL' || lpad(nextval('pro_complaint_seq')::text, 6, '0')) NOT NULL,
	"ride_id" uuid NOT NULL REFERENCES "rides"("id"),
	"client_id" uuid NOT NULL REFERENCES "users"("id"),
	"courier_id" uuid NOT NULL REFERENCES "couriers"("id"),
	"reason" varchar(20) NOT NULL,
	"description" text NOT NULL,
	"status" varchar(12) DEFAULT 'received' NOT NULL,
	"response" text,
	"measures" text,
	"handled_by" uuid REFERENCES "users"("id"),
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "pro_complaints_reference_unique" UNIQUE ("reference"),
	CONSTRAINT "pro_complaints_one_per_ride" UNIQUE ("ride_id", "client_id"),
	CONSTRAINT "pro_complaints_reason_check" CHECK ("reason" IN ('behaviour', 'fraud', 'price', 'driving', 'harassment', 'safety', 'refusal', 'other')),
	CONSTRAINT "pro_complaints_status_check" CHECK ("status" IN ('received', 'in_review', 'resolved', 'unfounded'))
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "pro_complaints_status_idx" ON "pro_complaints" ("status", "created_at");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "pro_complaints_courier_idx" ON "pro_complaints" ("courier_id", "status");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "pro_complaint_files" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"complaint_id" uuid NOT NULL REFERENCES "pro_complaints"("id") ON DELETE CASCADE,
	"object_key" varchar(255) NOT NULL,
	"file_name" varchar(200) NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
-- Historique des décisions : chaque changement de statut, réponse ou mesure, jamais modifié ni supprimé.
CREATE TABLE IF NOT EXISTS "pro_complaint_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"complaint_id" uuid NOT NULL REFERENCES "pro_complaints"("id") ON DELETE CASCADE,
	"actor_id" uuid REFERENCES "users"("id"),
	"status" varchar(12) NOT NULL,
	"note" text,
	"measures" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
DROP TRIGGER IF EXISTS "pro_complaint_events_append_only" ON "pro_complaint_events";
--> statement-breakpoint
CREATE TRIGGER "pro_complaint_events_append_only" BEFORE UPDATE OR DELETE ON "pro_complaint_events"
  FOR EACH ROW EXECUTE FUNCTION "nohivo_append_only"();
