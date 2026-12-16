-- NOHIVO ADS : régie publicitaire (Romaric, 2026-12-16, maquette validée « Oui, code comme ça »).
-- Accord des clients pour les pubs selon leurs centres d'intérêt, centres d'intérêt calculés chaque nuit,
-- campagnes payées d'avance au portefeuille, tarifs par pays réglés dans ADMIN. Ajouts seulement : rien n'est modifié ni supprimé.

-- Accord : NULL tant que la question n'a pas été posée, puis oui ou non. ads_sources : les sources que la personne a coupées.
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "ads_consent" boolean;
--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "ads_consent_at" timestamp with time zone;
--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "ads_sources" jsonb DEFAULT '{}'::jsonb NOT NULL;
--> statement-breakpoint
ALTER TYPE "public"."wallet_tx_kind" ADD VALUE IF NOT EXISTS 'ad_payment';
--> statement-breakpoint
ALTER TYPE "public"."wallet_tx_kind" ADD VALUE IF NOT EXISTS 'ad_refund';
--> statement-breakpoint
-- Centres d'intérêt d'une personne (seulement si elle a dit oui). blocked : retiré par elle, jamais remis par le calcul.
CREATE TABLE IF NOT EXISTS "ad_user_interests" (
  "user_id" uuid NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "interest" varchar(40) NOT NULL,
  "score" real DEFAULT 0 NOT NULL,
  "blocked" boolean DEFAULT false NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  PRIMARY KEY ("user_id", "interest")
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "ad_user_interests_interest_idx" ON "ad_user_interests" ("interest") WHERE NOT "blocked";
--> statement-breakpoint
-- Prix par pays, dans la monnaie du pays (unités mineures) : clic, 1 000 affichages, bannière d'accueil par jour et par ville.
CREATE TABLE IF NOT EXISTS "ad_rates" (
  "country_code" char(2) PRIMARY KEY NOT NULL REFERENCES "countries"("code"),
  "click_minor" bigint NOT NULL CHECK ("click_minor" > 0),
  "views_minor" bigint NOT NULL CHECK ("views_minor" > 0),
  "home_day_minor" bigint NOT NULL CHECK ("home_day_minor" > 0),
  "active" boolean DEFAULT true NOT NULL,
  "updated_by" uuid REFERENCES "users"("id") ON DELETE SET NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
-- Prix proposés au départ pour les pays en FCFA (réglables dans ADMIN) : 50 le clic, 500 les 1 000 affichages, 5 000 le jour par ville.
INSERT INTO "ad_rates" ("country_code", "click_minor", "views_minor", "home_day_minor")
SELECT "code", 50, 500, 5000 FROM "countries" WHERE "currency_code" IN ('XAF', 'XOF')
ON CONFLICT ("country_code") DO NOTHING;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "ad_campaigns" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "advertiser_id" uuid NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "placement" varchar(8) NOT NULL CHECK ("placement" IN ('home', 'feed', 'search')),
  "pricing" varchar(6) NOT NULL CHECK ("pricing" IN ('day', 'views', 'click')),
  "status" varchar(10) DEFAULT 'pending' NOT NULL CHECK ("status" IN ('pending', 'active', 'paused', 'rejected', 'ended')),
  "title" varchar(70) NOT NULL,
  "body" varchar(160),
  "image_key" text,
  "link" varchar(300) NOT NULL,
  "country_code" char(2) NOT NULL REFERENCES "countries"("code"),
  "city_ids" uuid[] DEFAULT '{}' NOT NULL,
  "interests" text[] DEFAULT '{}' NOT NULL,
  "keywords" text[] DEFAULT '{}' NOT NULL,
  "currency_code" char(3) NOT NULL,
  "unit_price_minor" bigint NOT NULL,
  "daily_budget_minor" bigint NOT NULL,
  "days" integer NOT NULL CHECK ("days" BETWEEN 1 AND 90),
  "reserved_minor" bigint NOT NULL,
  "spent_minor" numeric(16, 3) DEFAULT 0 NOT NULL,
  "refunded_minor" bigint DEFAULT 0 NOT NULL,
  "impressions" integer DEFAULT 0 NOT NULL,
  "clicks" integer DEFAULT 0 NOT NULL,
  "starts_at" timestamp with time zone,
  "ends_at" timestamp with time zone,
  "reviewed_by" uuid REFERENCES "users"("id") ON DELETE SET NULL,
  "reviewed_at" timestamp with time zone,
  "reject_reason" varchar(300),
  "ended_at" timestamp with time zone,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "ad_campaigns_serve_idx" ON "ad_campaigns" ("placement", "country_code") WHERE "status" = 'active';
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "ad_campaigns_advertiser_idx" ON "ad_campaigns" ("advertiser_id", "created_at" DESC);
--> statement-breakpoint
-- Chiffres de chaque jour (date du pays de la campagne).
CREATE TABLE IF NOT EXISTS "ad_daily_stats" (
  "campaign_id" uuid NOT NULL REFERENCES "ad_campaigns"("id") ON DELETE CASCADE,
  "day" date NOT NULL,
  "impressions" integer DEFAULT 0 NOT NULL,
  "clicks" integer DEFAULT 0 NOT NULL,
  "spent_minor" numeric(16, 3) DEFAULT 0 NOT NULL,
  PRIMARY KEY ("campaign_id", "day")
);
--> statement-breakpoint
-- Un affichage ou un clic n'est compté et payé qu'une fois par personne, par pub et par jour.
-- viewer : le compte, ou pour un visiteur non connecté une empreinte de son adresse (jamais l'adresse elle-même).
CREATE TABLE IF NOT EXISTS "ad_events" (
  "campaign_id" uuid NOT NULL REFERENCES "ad_campaigns"("id") ON DELETE CASCADE,
  "viewer" varchar(64) NOT NULL,
  "day" date NOT NULL,
  "kind" varchar(5) NOT NULL CHECK ("kind" IN ('view', 'click')),
  PRIMARY KEY ("campaign_id", "viewer", "day", "kind")
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "ad_events_day_idx" ON "ad_events" ("day");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "ad_hidden" (
  "user_id" uuid NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "campaign_id" uuid NOT NULL REFERENCES "ad_campaigns"("id") ON DELETE CASCADE,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  PRIMARY KEY ("user_id", "campaign_id")
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "ad_reports" (
  "campaign_id" uuid NOT NULL REFERENCES "ad_campaigns"("id") ON DELETE CASCADE,
  "user_id" uuid NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "reason" varchar(20) NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  PRIMARY KEY ("campaign_id", "user_id")
);
--> statement-breakpoint
INSERT INTO "admin_permissions" ("key", "description") VALUES
('ads.manage', 'NOHIVO ADS : valider ou refuser les publicités, régler les tarifs par pays, suivre les revenus publicitaires')
ON CONFLICT ("key") DO UPDATE SET "description" = EXCLUDED."description";
--> statement-breakpoint
INSERT INTO "admin_role_permissions" ("role_id", "permission")
SELECT r.id, 'ads.manage' FROM "admin_roles" r WHERE r.key = 'super_admin'
ON CONFLICT DO NOTHING;
