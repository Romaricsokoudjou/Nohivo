-- REJOINDRE NOHIVO (Romaric, 2026-12-22, étape 2 de son plan) : demandes « Devenir partenaire » des entreprises.
-- Un partenaire est une entreprise ou une organisation qui collabore avec NOHIVO ; ce n'est ni un chauffeur, ni un
-- livreur, ni un professionnel WORKERS ou HOME SERVICES, ni un parrain.
-- Ajouts seulement : aucune donnée existante modifiée ni supprimée.
CREATE TABLE IF NOT EXISTS "partner_requests" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "company_name" varchar(160) NOT NULL,
  "sector" varchar(120) NOT NULL,
  "country_code" char(2) NOT NULL,
  "city" varchar(120) NOT NULL,
  "contact_name" varchar(120) NOT NULL,
  "email" varchar(200) NOT NULL,
  "phone" varchar(40) NOT NULL,
  "website" varchar(300),
  "message" text NOT NULL,
  "user_id" uuid REFERENCES "users"("id") ON DELETE SET NULL,
  "status" varchar(16) NOT NULL DEFAULT 'new' CHECK ("status" IN ('new', 'in_progress', 'accepted', 'declined')),
  "admin_note" text,
  "handled_by" uuid REFERENCES "users"("id") ON DELETE SET NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "updated_at" timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "partner_requests_status_idx" ON "partner_requests" ("status", "created_at" DESC);
