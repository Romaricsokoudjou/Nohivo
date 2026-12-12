-- Badge bleu : accordé ou retiré par l'administration à n'importe quel compte, vérifié ou non.
-- Affiché en bleu sous le nom, sur le profil public et dans les listes.
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "blue_badge_at" timestamp with time zone;
--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "blue_badge_by" uuid REFERENCES "users"("id") ON DELETE SET NULL;
