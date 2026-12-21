-- Messagerie limitée (Romaric, 2026-12-21 : « aucun client ne doit discuter directement par la Messagerie avec un
-- professionnel, sauf avec un Chaufeur, ou un Livreur… Uniquement workers, Chaufeur, livreur… Sauf quand il a déjà pris la
-- course, soit la livraison, soit un professionnel a déjà accepté »). Une discussion peut maintenant être liée à une course
-- ou une livraison et à son chauffeur ou livreur. Ajouts seulement : aucune donnée modifiée ni supprimée.
ALTER TABLE "conversations" ALTER COLUMN "pro_id" DROP NOT NULL;
--> statement-breakpoint
ALTER TABLE "conversations" ADD COLUMN IF NOT EXISTS "ride_id" uuid REFERENCES "rides"("id");
--> statement-breakpoint
ALTER TABLE "conversations" ADD COLUMN IF NOT EXISTS "partner_user_id" uuid REFERENCES "users"("id");
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "conversations_ride_uq" ON "conversations" ("ride_id", "partner_user_id") WHERE "ride_id" IS NOT NULL;
