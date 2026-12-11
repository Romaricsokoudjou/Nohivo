-- NOHIVO GO : lieux propres à NOHIVO (noms populaires, noms locaux, nouveaux points proposés par les clients).
-- Cherchés en même temps que le fournisseur de cartes. Un lieu proposé n'apparaît qu'après validation par l'équipe.
CREATE TABLE IF NOT EXISTS "places" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "country_code" char(2) NOT NULL REFERENCES "countries"("code"),
  "city_id" uuid REFERENCES "cities"("id"),
  "name" varchar(160) NOT NULL,
  -- Autres noms, séparés par des virgules : noms populaires, abréviations, fautes fréquentes.
  "aliases" varchar(500) DEFAULT '' NOT NULL,
  -- Quartier et arrondissement.
  "district" varchar(120) DEFAULT '' NOT NULL,
  "area" varchar(120) DEFAULT '' NOT NULL,
  "kind" varchar(20) DEFAULT 'autre' NOT NULL,
  "lat" numeric(9, 6) NOT NULL,
  "lng" numeric(9, 6) NOT NULL,
  -- Texte de recherche : nom, autres noms et quartier, en minuscules et sans accents (rempli par l'API).
  "search_text" text DEFAULT '' NOT NULL,
  "status" varchar(10) DEFAULT 'pending' NOT NULL,
  "source" varchar(10) DEFAULT 'team' NOT NULL,
  "proposed_by" uuid REFERENCES "users"("id"),
  "reviewed_by" uuid REFERENCES "users"("id"),
  "reviewed_at" timestamp with time zone,
  "uses" integer DEFAULT 0 NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "places_status_check" CHECK ("status" IN ('pending', 'approved', 'rejected')),
  CONSTRAINT "places_source_check" CHECK ("source" IN ('team', 'client', 'ride'))
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "places_search_trgm_idx" ON "places" USING gin ("search_text" gin_trgm_ops);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "places_country_status_idx" ON "places" ("country_code", "status");
