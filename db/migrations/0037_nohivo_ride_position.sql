-- NOHIVO RIDE lot 3 : « Je suis arrivé » (NOHIVO GO) et position du chauffeur en temps réel.
-- Uniquement des ajouts.

-- Le chauffeur est arrivé au point de prise en charge (avant le début de la course).
ALTER TABLE "rides" ADD COLUMN IF NOT EXISTS "arrived_at" timestamp with time zone;
--> statement-breakpoint
-- Dernière position du chauffeur pendant la mission, montrée au client.
ALTER TABLE "rides" ADD COLUMN IF NOT EXISTS "courier_lat" double precision;
--> statement-breakpoint
ALTER TABLE "rides" ADD COLUMN IF NOT EXISTS "courier_lng" double precision;
--> statement-breakpoint
ALTER TABLE "rides" ADD COLUMN IF NOT EXISTS "courier_located_at" timestamp with time zone;
--> statement-breakpoint
-- Dernière position connue d'un chauffeur en ligne (tableau de bord, et plus tard carte en direct de l'administration).
ALTER TABLE "couriers" ADD COLUMN IF NOT EXISTS "last_lat" double precision;
--> statement-breakpoint
ALTER TABLE "couriers" ADD COLUMN IF NOT EXISTS "last_lng" double precision;
--> statement-breakpoint
ALTER TABLE "couriers" ADD COLUMN IF NOT EXISTS "last_located_at" timestamp with time zone;
