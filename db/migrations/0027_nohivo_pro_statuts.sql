-- NOHIVO PRO : statuts du compte professionnel.
-- Nouveau statut « Vérification en cours » (un administrateur a ouvert le dossier),
-- date d'envoi du dossier et demande de documents supplémentaires avec motif.
-- Rien n'est supprimé : les valeurs et colonnes existantes restent valables.
ALTER TYPE "verification_status" ADD VALUE IF NOT EXISTS 'in_review' AFTER 'pending';
--> statement-breakpoint
ALTER TABLE "pro_profiles" ADD COLUMN IF NOT EXISTS "submitted_at" timestamp with time zone;
--> statement-breakpoint
ALTER TABLE "pro_profiles" ADD COLUMN IF NOT EXISTS "review_started_at" timestamp with time zone;
--> statement-breakpoint
ALTER TABLE "pro_profiles" ADD COLUMN IF NOT EXISTS "review_started_by" uuid REFERENCES "users"("id");
--> statement-breakpoint
-- Message de l'administrateur quand il demande des documents ou informations supplémentaires.
ALTER TABLE "pro_profiles" ADD COLUMN IF NOT EXISTS "info_request" text;
--> statement-breakpoint
ALTER TABLE "pro_profiles" ADD COLUMN IF NOT EXISTS "info_requested_at" timestamp with time zone;
--> statement-breakpoint
-- Types de documents demandés (identity, certificate, ...), pour les signaler au professionnel.
ALTER TABLE "pro_profiles" ADD COLUMN IF NOT EXISTS "info_request_documents" text[];
--> statement-breakpoint
-- Dossiers déjà envoyés : la date d'envoi est la dernière mise à jour connue.
UPDATE "pro_profiles" SET "submitted_at" = "updated_at" WHERE "submitted_at" IS NULL AND "verification_status" IN ('pending', 'approved', 'rejected');
