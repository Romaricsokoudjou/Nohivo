-- NOHIVO WORKERS, fin de mission (Romaric, 2026-12-22) : « Devis à refaire » (nouveau prix proposé par le Workers,
-- appliqué seulement quand le client l'accepte) et pourboire facultatif du client, versé entièrement au Workers.
-- Ajouts seulement : aucune donnée existante modifiée ni supprimée.
ALTER TABLE "bookings" ADD COLUMN IF NOT EXISTS "proposed_price_minor" bigint CHECK ("proposed_price_minor" IS NULL OR "proposed_price_minor" > 0);
--> statement-breakpoint
ALTER TABLE "bookings" ADD COLUMN IF NOT EXISTS "proposed_note" text;
--> statement-breakpoint
ALTER TABLE "bookings" ADD COLUMN IF NOT EXISTS "proposed_at" timestamptz;
--> statement-breakpoint
ALTER TABLE "bookings" ADD COLUMN IF NOT EXISTS "tip_minor" bigint CHECK ("tip_minor" IS NULL OR "tip_minor" >= 0);
