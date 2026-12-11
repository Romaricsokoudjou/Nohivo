-- Suppression d'un compte par l'administration : le compte est désactivé et vidé de ses données personnelles
-- (nom, e-mail, téléphone, WhatsApp, photo, mot de passe). L'historique (paiements, courses, avis) reste, sans nom.
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "deleted_at" timestamp with time zone;
--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "deleted_by" uuid REFERENCES "users"("id") ON DELETE SET NULL;
