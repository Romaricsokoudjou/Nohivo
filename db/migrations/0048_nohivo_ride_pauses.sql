-- NOHIVO GO : pauses payantes pendant une course (ajouts seulement).
-- Prix d'une minute de pause, réglé par l'administrateur pour chaque tarif (pays ou ville, véhicule).
-- Vide : 200 par minute pour un tarif en FCFA d'Afrique centrale (XAF), pas de pause ailleurs tant qu'il n'est pas réglé.
ALTER TABLE "mobility_tariffs" ADD COLUMN IF NOT EXISTS "pause_per_minute_minor" bigint;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "ride_pauses" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "ride_id" uuid NOT NULL REFERENCES "rides"("id") ON DELETE CASCADE,
  "minutes" integer NOT NULL,
  "rate_minor" bigint NOT NULL,
  "amount_minor" bigint NOT NULL,
  "currency_code" char(3) NOT NULL REFERENCES "currencies"("code"),
  "starts_at" timestamp with time zone NOT NULL,
  "ends_at" timestamp with time zone NOT NULL,
  "created_by" uuid NOT NULL REFERENCES "users"("id"),
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "ride_pauses_ride_idx" ON "ride_pauses" ("ride_id");
