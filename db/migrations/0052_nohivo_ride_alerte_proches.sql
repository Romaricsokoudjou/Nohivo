-- NOHIVO RIDE : dernière position d'un chauffeur ou livreur en ligne, pour alerter les plus proches d'une nouvelle commande.
-- Ajouts seulement.
ALTER TABLE "couriers" ADD COLUMN IF NOT EXISTS "last_lat" double precision;
--> statement-breakpoint
ALTER TABLE "couriers" ADD COLUMN IF NOT EXISTS "last_lng" double precision;
--> statement-breakpoint
ALTER TABLE "couriers" ADD COLUMN IF NOT EXISTS "located_at" timestamp with time zone;
