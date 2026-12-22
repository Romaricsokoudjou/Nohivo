-- Offres d'emploi NOHIVO (Romaric, 2026-12-22, étape 3 de son plan REJOINDRE NOHIVO) : postes au sein de NOHIVO,
-- publiés, suspendus ou fermés par l'administrateur, et candidatures avec CV. Seules les offres publiées sont visibles.
-- Ajouts seulement : aucune donnée existante modifiée ni supprimée.
CREATE TABLE IF NOT EXISTS "job_offers" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "title" varchar(160) NOT NULL,
  "description" text NOT NULL,
  "missions" text NOT NULL,
  "skills" text NOT NULL,
  "place" varchar(160) NOT NULL,
  "country_code" char(2),
  "contract_type" varchar(16) NOT NULL CHECK ("contract_type" IN ('cdi', 'cdd', 'stage', 'freelance', 'part_time')),
  "conditions" text,
  "how_to_apply" text,
  "closes_on" date,
  "status" varchar(12) NOT NULL DEFAULT 'draft' CHECK ("status" IN ('draft', 'published', 'suspended', 'closed')),
  "published_at" timestamptz,
  "created_by" uuid REFERENCES "users"("id") ON DELETE SET NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "updated_at" timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "job_offers_status_idx" ON "job_offers" ("status", "published_at" DESC);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "job_applications" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "offer_id" uuid NOT NULL REFERENCES "job_offers"("id") ON DELETE RESTRICT,
  "user_id" uuid REFERENCES "users"("id") ON DELETE SET NULL,
  "full_name" varchar(120) NOT NULL,
  "email" varchar(200) NOT NULL,
  "phone" varchar(40) NOT NULL,
  "message" text,
  "cv_key" varchar(300) NOT NULL,
  "cv_name" varchar(200) NOT NULL,
  "status" varchar(12) NOT NULL DEFAULT 'new' CHECK ("status" IN ('new', 'reviewed', 'interview', 'rejected', 'hired')),
  "admin_note" text,
  "handled_by" uuid REFERENCES "users"("id") ON DELETE SET NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "updated_at" timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "job_applications_offer_idx" ON "job_applications" ("offer_id", "created_at" DESC);
