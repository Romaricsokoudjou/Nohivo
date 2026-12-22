-- NOHIVO WORKERS : missions envoyées aux Workers les plus proches (Romaric, 2026-12-22 : « quand il clique sur un
-- Service, il doit devoir choisir, à domicile ou à l'atelier.. il dois voir le montant inclus le déplacement du Workers,
-- et les Workers les plus proche peu importe leurs distance doivent recevoir un appel, le premier qui accepte la
-- mission »), prix de départ par service et par pays (son « Oui » à 5 000 FCFA de départ), frais de déplacement, et
-- services proposés par les Workers (« ajouter votre service », validé ou rejeté par l'administrateur).
-- Ajouts seulement : aucune donnée existante modifiée ni supprimée.

-- Une mission est une demande sans professionnel choisi : le premier Workers alerté qui l'accepte la prend.
ALTER TABLE "service_requests" ADD COLUMN IF NOT EXISTS "dispatch" boolean NOT NULL DEFAULT false;
--> statement-breakpoint
ALTER TABLE "service_requests" ADD COLUMN IF NOT EXISTS "base_minor" bigint;
--> statement-breakpoint
ALTER TABLE "service_requests" ADD COLUMN IF NOT EXISTS "travel_minor" bigint;
--> statement-breakpoint
ALTER TABLE "service_requests" ADD COLUMN IF NOT EXISTS "travel_km" numeric(8,1);
--> statement-breakpoint
ALTER TABLE "service_requests" ADD COLUMN IF NOT EXISTS "price_minor" bigint;
--> statement-breakpoint
ALTER TABLE "service_requests" ADD COLUMN IF NOT EXISTS "currency_code" char(3) REFERENCES "currencies"("code");
--> statement-breakpoint
ALTER TABLE "service_requests" ADD COLUMN IF NOT EXISTS "wave" smallint NOT NULL DEFAULT 0;
--> statement-breakpoint
ALTER TABLE "service_requests" ADD COLUMN IF NOT EXISTS "next_wave_at" timestamptz;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "service_requests_dispatch_idx" ON "service_requests" ("status", "next_wave_at") WHERE "dispatch";
--> statement-breakpoint

-- Les Workers qui ont reçu l'appel d'une mission, vague par vague (5 de plus toutes les 30 secondes).
CREATE TABLE IF NOT EXISTS "mission_alerts" (
  "request_id" uuid NOT NULL REFERENCES "service_requests"("id") ON DELETE CASCADE,
  "pro_id" uuid NOT NULL REFERENCES "pro_profiles"("id") ON DELETE CASCADE,
  "wave" smallint NOT NULL,
  "distance_km" numeric(8,1),
  "alerted_at" timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY ("request_id", "pro_id")
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "mission_alerts_pro_idx" ON "mission_alerts" ("pro_id", "alerted_at" DESC);
--> statement-breakpoint

-- Prix de départ d'un service dans un pays, fixé dans ADMIN (sinon le prix de départ du pays s'applique).
CREATE TABLE IF NOT EXISTS "trade_base_prices" (
  "trade_id" uuid NOT NULL REFERENCES "trades"("id") ON DELETE CASCADE,
  "country_code" char(2) NOT NULL REFERENCES "countries"("code"),
  "amount_minor" bigint NOT NULL CHECK ("amount_minor" > 0),
  "updated_by" uuid REFERENCES "users"("id"),
  "updated_at" timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY ("trade_id", "country_code")
);
--> statement-breakpoint

-- Par pays : prix de départ commun à tous les services, prix du déplacement au kilomètre et son plafond.
CREATE TABLE IF NOT EXISTS "workers_country_rates" (
  "country_code" char(2) PRIMARY KEY REFERENCES "countries"("code"),
  "base_minor" bigint CHECK ("base_minor" IS NULL OR "base_minor" > 0),
  "per_km_minor" bigint NOT NULL DEFAULT 0 CHECK ("per_km_minor" >= 0),
  "travel_cap_minor" bigint NOT NULL DEFAULT 0 CHECK ("travel_cap_minor" >= 0),
  "updated_by" uuid REFERENCES "users"("id"),
  "updated_at" timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
-- Pays en FCFA : 5 000 FCFA de départ, déplacement 150 FCFA le km, 2 000 FCFA au plus. Les autres pays : à fixer dans ADMIN.
INSERT INTO "workers_country_rates" ("country_code", "base_minor", "per_km_minor", "travel_cap_minor")
SELECT code, 5000, 150, 2000 FROM "countries" WHERE "currency_code" IN ('XAF', 'XOF')
ON CONFLICT ("country_code") DO NOTHING;
--> statement-breakpoint

-- Services proposés par les Workers qui ne trouvent pas le leur ; l'administrateur valide (le service est créé) ou rejette.
CREATE TABLE IF NOT EXISTS "trade_proposals" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "pro_id" uuid NOT NULL REFERENCES "pro_profiles"("id") ON DELETE CASCADE,
  "name" varchar(120) NOT NULL,
  "description" text NOT NULL,
  "amount_minor" bigint NOT NULL CHECK ("amount_minor" > 0),
  "currency_code" char(3) NOT NULL REFERENCES "currencies"("code"),
  "country_code" char(2) NOT NULL REFERENCES "countries"("code"),
  "status" varchar(12) NOT NULL DEFAULT 'pending',
  "reason" text,
  "trade_id" uuid REFERENCES "trades"("id"),
  "decided_by" uuid REFERENCES "users"("id"),
  "decided_at" timestamptz,
  "created_at" timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "trade_proposals_pro_idx" ON "trade_proposals" ("pro_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "trade_proposals_status_idx" ON "trade_proposals" ("status", "created_at");
