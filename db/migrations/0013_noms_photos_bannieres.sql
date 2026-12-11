-- Changements de nom limités selon le type de compte, remise à zéro par l'administration,
-- contact WhatsApp, et bannière des professionnels et entreprises.
--
-- Règles (appliquées par l'API, voir src/worker/lib/nameChanges.ts) :
--   * Utilisateur simple : 3 changements de nom au plus sur 30 jours glissants.
--   * Professionnel et entreprise : après la saisie du nom, une correction est permise ;
--     ensuite, un changement au plus tous les 30 jours.
--   * « Réinitialiser » (administration) : les changements passés ne comptent plus.

-- Historique des changements de nom (nom de la personne, nom affiché du professionnel, nom de l'entreprise).
CREATE TABLE IF NOT EXISTS "name_changes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
	"subject" varchar(10) NOT NULL,
	"subject_id" uuid NOT NULL,
	"old_name" varchar(200) NOT NULL,
	"new_name" varchar(200) NOT NULL,
	"changed_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "name_changes_subject_ck" CHECK ("subject" IN ('user', 'pro', 'company'))
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "name_changes_subject_idx" ON "name_changes" ("subject", "subject_id", "changed_at" DESC);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "name_changes_user_idx" ON "name_changes" ("user_id", "changed_at" DESC);
--> statement-breakpoint
-- Date de la dernière remise à zéro par l'administration : les changements d'avant ne comptent plus.
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "name_change_reset_at" timestamp with time zone;
--> statement-breakpoint
-- Contact WhatsApp, demandé à l'inscription (au format international, +237...).
-- Les comptes existants le renseignent depuis leur profil.
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "whatsapp" varchar(20);
--> statement-breakpoint
-- Bannière du profil public (professionnels et entreprises).
ALTER TABLE "pro_profiles" ADD COLUMN IF NOT EXISTS "banner_key" text;
