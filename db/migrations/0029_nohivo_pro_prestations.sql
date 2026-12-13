-- NOHIVO PRO : prestations et tarifs.
-- Deux nouvelles façons de facturer (prix journalier, prix par intervention), une description et des conditions
-- par prestation, et le masquage d'une prestation non conforme par l'administration. Ajouts seulement.
ALTER TYPE "price_unit" ADD VALUE IF NOT EXISTS 'daily';
--> statement-breakpoint
ALTER TYPE "price_unit" ADD VALUE IF NOT EXISTS 'per_job';
--> statement-breakpoint
ALTER TABLE "pro_prices" ADD COLUMN IF NOT EXISTS "description" text;
--> statement-breakpoint
ALTER TABLE "pro_prices" ADD COLUMN IF NOT EXISTS "conditions" text;
--> statement-breakpoint
ALTER TABLE "pro_prices" ADD COLUMN IF NOT EXISTS "sort_order" integer DEFAULT 0 NOT NULL;
--> statement-breakpoint
ALTER TABLE "pro_prices" ADD COLUMN IF NOT EXISTS "updated_at" timestamp with time zone DEFAULT now() NOT NULL;
--> statement-breakpoint
-- Masquée par l'administration : invisible des clients, avec le motif montré au professionnel.
ALTER TABLE "pro_prices" ADD COLUMN IF NOT EXISTS "hidden_at" timestamp with time zone;
--> statement-breakpoint
ALTER TABLE "pro_prices" ADD COLUMN IF NOT EXISTS "hidden_by" uuid REFERENCES "users"("id");
--> statement-breakpoint
ALTER TABLE "pro_prices" ADD COLUMN IF NOT EXISTS "hidden_reason" text;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "pro_prices_pro_idx" ON "pro_prices" ("pro_id", "sort_order");
