-- NOHIVO RIDE : plusieurs véhicules par chauffeur ou livreur, en 9 catégories, chacun validé par l'administration.
-- Rien n'est supprimé : les colonnes véhicule de "couriers" restent et reprennent le véhicule utilisé en ce moment,
-- si bien que la recherche de chauffeurs et les abonnements existants continuent de fonctionner.

-- Nouvelles catégories. Les valeurs existantes gardent leur sens : car = voiture, van = camionnette.
ALTER TYPE "public"."vehicle_type" ADD VALUE IF NOT EXISTS 'sedan';
--> statement-breakpoint
ALTER TYPE "public"."vehicle_type" ADD VALUE IF NOT EXISTS 'suv';
--> statement-breakpoint
ALTER TYPE "public"."vehicle_type" ADD VALUE IF NOT EXISTS 'minibus';
--> statement-breakpoint
ALTER TYPE "public"."vehicle_type" ADD VALUE IF NOT EXISTS 'panel_van';
--> statement-breakpoint
ALTER TYPE "public"."vehicle_type" ADD VALUE IF NOT EXISTS 'truck';
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "courier_vehicles" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"courier_id" uuid NOT NULL REFERENCES "couriers"("id") ON DELETE CASCADE,
	"category" "vehicle_type" NOT NULL,
	"brand" varchar(60),
	"model" varchar(60),
	"color" varchar(40),
	"year" smallint,
	-- Texte montré au client (marque, modèle, couleur).
	"label" varchar(120) NOT NULL,
	"plate" varchar(20) NOT NULL,
	-- Places passagers (transport) et charge utile (livraison), déclarées par le chauffeur.
	"seats" smallint,
	"capacity_kg" integer,
	-- draft : documents à envoyer ; pending : à contrôler ; approved : validé ; rejected : refusé ; withdrawn : retiré.
	"status" varchar(10) DEFAULT 'draft' NOT NULL,
	"review_note" text,
	"submitted_at" timestamp with time zone,
	"reviewed_at" timestamp with time zone,
	"reviewed_by" uuid REFERENCES "users"("id"),
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "courier_vehicles_status_check" CHECK ("status" IN ('draft', 'pending', 'approved', 'rejected', 'withdrawn'))
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "courier_vehicles_courier_idx" ON "courier_vehicles" ("courier_id", "status");
--> statement-breakpoint
-- Une plaque ne peut être enregistrée qu'une fois par chauffeur (hors véhicules retirés).
CREATE UNIQUE INDEX IF NOT EXISTS "courier_vehicles_plate_uq" ON "courier_vehicles" ("courier_id", "plate") WHERE "status" <> 'withdrawn';
--> statement-breakpoint
-- Véhicule utilisé en ce moment ; ses informations sont recopiées dans couriers.vehicle_type, vehicle_label et plate.
ALTER TABLE "couriers" ADD COLUMN IF NOT EXISTS "active_vehicle_id" uuid REFERENCES "courier_vehicles"("id");
--> statement-breakpoint
-- Documents propres à un véhicule (carte grise, assurance, visite technique, photo du véhicule).
ALTER TABLE "courier_documents" ADD COLUMN IF NOT EXISTS "vehicle_id" uuid REFERENCES "courier_vehicles"("id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "courier_documents_vehicle_idx" ON "courier_documents" ("vehicle_id") WHERE "vehicle_id" IS NOT NULL;
--> statement-breakpoint
-- Chaque chauffeur existant reçoit son véhicule actuel comme premier véhicule, avec le statut de son dossier.
INSERT INTO "courier_vehicles" ("courier_id", "category", "label", "plate", "status", "submitted_at", "reviewed_at", "reviewed_by", "created_at")
SELECT co."id", co."vehicle_type", co."vehicle_label", co."plate",
       CASE co."verification_status" WHEN 'approved' THEN 'approved' WHEN 'pending' THEN 'pending' WHEN 'in_review' THEN 'pending'
                                     WHEN 'rejected' THEN 'rejected' ELSE 'draft' END,
       co."submitted_at", co."verified_at", co."verified_by", co."created_at"
FROM "couriers" co
WHERE NOT EXISTS (SELECT 1 FROM "courier_vehicles" v WHERE v."courier_id" = co."id");
--> statement-breakpoint
UPDATE "couriers" co SET "active_vehicle_id" = v."id"
FROM "courier_vehicles" v
WHERE v."courier_id" = co."id" AND co."active_vehicle_id" IS NULL;
--> statement-breakpoint
UPDATE "courier_documents" d SET "vehicle_id" = co."active_vehicle_id"
FROM "couriers" co
WHERE co."id" = d."courier_id" AND d."vehicle_id" IS NULL
  AND d."kind" IN ('vehicle_registration', 'insurance', 'technical_inspection', 'vehicle_photo');
