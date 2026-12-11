-- NOHIVO GO : course « à la durée » (mise à disposition d'un chauffeur pour un nombre d'heures choisi à la commande).
-- Prix = heures x prix par heure du tarif. Sans prix par heure, la course à la durée n'est pas proposée pour ce véhicule.
ALTER TABLE "mobility_tariffs" ADD COLUMN IF NOT EXISTS "per_hour_minor" bigint;
--> statement-breakpoint
ALTER TABLE "rides" ADD COLUMN IF NOT EXISTS "billing" varchar(10) DEFAULT 'distance' NOT NULL;
--> statement-breakpoint
ALTER TABLE "rides" ADD COLUMN IF NOT EXISTS "hours" smallint;
--> statement-breakpoint
DO $$ BEGIN
  ALTER TABLE "rides" ADD CONSTRAINT "rides_billing_check" CHECK ("billing" IN ('distance', 'duration'));
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
