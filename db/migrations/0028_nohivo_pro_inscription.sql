-- NOHIVO PRO : inscription complète du professionnel.
-- Date de naissance (sur le compte), quartier et langues parlées (sur le profil professionnel).
-- Ajouts seulement : aucune donnée existante n'est modifiée.
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "birth_date" date;
--> statement-breakpoint
ALTER TABLE "pro_profiles" ADD COLUMN IF NOT EXISTS "neighborhood" varchar(120);
--> statement-breakpoint
-- Codes de langue (fr, en, ewo, dua, pcm...), dans l'ordre choisi par le professionnel.
ALTER TABLE "pro_profiles" ADD COLUMN IF NOT EXISTS "spoken_languages" text[] DEFAULT '{}' NOT NULL;
