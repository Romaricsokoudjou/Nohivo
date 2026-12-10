-- Messagerie : photos, fichiers, messages vocaux et appels audio/video dans l'application.
ALTER TABLE "messages" ADD COLUMN IF NOT EXISTS "kind" varchar(12) DEFAULT 'text' NOT NULL;--> statement-breakpoint
ALTER TABLE "messages" ADD COLUMN IF NOT EXISTS "attachment_name" varchar(200);--> statement-breakpoint
ALTER TABLE "messages" ADD COLUMN IF NOT EXISTS "attachment_type" varchar(100);--> statement-breakpoint
ALTER TABLE "messages" ADD COLUMN IF NOT EXISTS "attachment_size" integer;--> statement-breakpoint
ALTER TABLE "messages" ADD COLUMN IF NOT EXISTS "duration_sec" integer;--> statement-breakpoint
ALTER TABLE "messages" ADD COLUMN IF NOT EXISTS "call_id" uuid;--> statement-breakpoint
UPDATE "messages" SET "kind" = 'image' WHERE "attachment_key" IS NOT NULL AND "kind" = 'text';--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "calls" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"conversation_id" uuid NOT NULL REFERENCES "conversations"("id") ON DELETE cascade,
	"caller_id" uuid NOT NULL REFERENCES "users"("id"),
	"callee_id" uuid NOT NULL REFERENCES "users"("id"),
	"video" boolean DEFAULT false NOT NULL,
	"status" varchar(12) DEFAULT 'ringing' NOT NULL,
	"offer" text,
	"answer" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"answered_at" timestamp with time zone,
	"ended_at" timestamp with time zone
);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "calls_callee_status_idx" ON "calls" ("callee_id", "status", "created_at");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "calls_conversation_idx" ON "calls" ("conversation_id", "created_at");
