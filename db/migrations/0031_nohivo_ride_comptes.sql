-- NOHIVO RIDE : statuts du compte chauffeur / livreur, documents avec date d'expiration,
-- personne qui a recommandé le chauffeur, demande de documents par l'administration.
-- Rien n'est supprimé : les colonnes et valeurs existantes restent valables.

-- Suspension ou désactivation de l'activité chauffeur seule : le compte NOHIVO (client, portefeuille) reste ouvert.
ALTER TABLE "couriers" ADD COLUMN IF NOT EXISTS "ride_status" varchar(10) DEFAULT 'active' NOT NULL;
--> statement-breakpoint
ALTER TABLE "couriers" DROP CONSTRAINT IF EXISTS "couriers_ride_status_check";
--> statement-breakpoint
ALTER TABLE "couriers" ADD CONSTRAINT "couriers_ride_status_check" CHECK ("ride_status" IN ('active', 'suspended', 'disabled'));
--> statement-breakpoint
ALTER TABLE "couriers" ADD COLUMN IF NOT EXISTS "status_reason" text;
--> statement-breakpoint
ALTER TABLE "couriers" ADD COLUMN IF NOT EXISTS "status_changed_at" timestamp with time zone;
--> statement-breakpoint
ALTER TABLE "couriers" ADD COLUMN IF NOT EXISTS "status_changed_by" uuid REFERENCES "users"("id");
--> statement-breakpoint
-- Date d'envoi du dossier.
ALTER TABLE "couriers" ADD COLUMN IF NOT EXISTS "submitted_at" timestamp with time zone;
--> statement-breakpoint
-- « Documents incomplets » : message de l'administration et types de documents demandés.
ALTER TABLE "couriers" ADD COLUMN IF NOT EXISTS "info_request" text;
--> statement-breakpoint
ALTER TABLE "couriers" ADD COLUMN IF NOT EXISTS "info_requested_at" timestamp with time zone;
--> statement-breakpoint
ALTER TABLE "couriers" ADD COLUMN IF NOT EXISTS "info_request_documents" text[];
--> statement-breakpoint
-- Adresse ou zone de résidence déclarée.
ALTER TABLE "couriers" ADD COLUMN IF NOT EXISTS "residence_area" varchar(160);
--> statement-breakpoint
-- Membre actif qui a recommandé le chauffeur (identifiant AD, PR ou UL) ; le parrainage chauffeur reste dans "referrals".
ALTER TABLE "couriers" ADD COLUMN IF NOT EXISTS "recommended_by" uuid REFERENCES "users"("id");
--> statement-breakpoint
ALTER TABLE "courier_documents" ADD COLUMN IF NOT EXISTS "expires_at" date;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "courier_documents_expiry_idx" ON "courier_documents" ("expires_at") WHERE "expires_at" IS NOT NULL;
--> statement-breakpoint
-- Dossiers déjà envoyés : la date d'envoi est la dernière mise à jour connue.
UPDATE "couriers" SET "submitted_at" = "updated_at" WHERE "submitted_at" IS NULL AND "verification_status" IN ('pending', 'in_review', 'approved', 'rejected');
