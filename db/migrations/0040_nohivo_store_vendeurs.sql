-- NOHIVO STORE, lot 1 : boutiques des vendeurs, dossiers, validation, contrat électronique et commission par boutique.
-- Ajouts seulement : aucune table existante n'est modifiée ni vidée. L'ancienne « Boutique » (tables shop_*) reste en place.

-- Numéro lisible de chaque boutique : ST00001, ST00002...
CREATE SEQUENCE IF NOT EXISTS "store_shop_code_seq" START 1;
--> statement-breakpoint
-- Une boutique par dossier vendeur. Le compte NOHIVO du responsable (owner_id) sert à se connecter à NOHIVO STORE.
-- Statuts : draft (brouillon), submitted (dossier soumis), pending_review (en attente de vérification),
-- incomplete (documents incomplets), under_review (vérification en cours), accepted (accepté), refused (refusé),
-- suspended (suspendu), contract_pending (contrat à signer), contract_signed (contrat signé), active (boutique activée).
CREATE TABLE IF NOT EXISTS "store_shops" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"code" varchar(12) DEFAULT ('ST' || lpad(nextval('store_shop_code_seq')::text, 5, '0')) NOT NULL,
	"owner_id" uuid NOT NULL REFERENCES "users"("id"),
	"status" varchar(20) DEFAULT 'draft' NOT NULL,
	"seller_type" varchar(24),
	"first_name" varchar(80),
	"last_name" varchar(80),
	"phone" varchar(30),
	"email" varchar(254),
	"country_code" char(2) REFERENCES "countries"("code"),
	"city" varchar(120),
	"address" varchar(255),
	"company_name" varchar(160),
	"trade_name" varchar(120),
	"slug" varchar(140),
	"rccm" varchar(80),
	"tax_id" varchar(80),
	"shop_address" varchar(255),
	"description" text,
	"logo_key" text,
	-- Où le vendeur est payé : mobile_money ou bank. Les numéros restent visibles du vendeur et des responsables financiers seulement.
	"payout_method" varchar(16),
	"payout_details" jsonb DEFAULT '{}'::jsonb NOT NULL,
	-- Commission NOHIVO de cette boutique en points de base (1 500 = 15 %). Ne change que par l'administration, avec journal.
	"commission_bp" integer NOT NULL,
	"review_note" text,
	"requested_documents" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"submitted_at" timestamp with time zone,
	"reviewed_by" uuid REFERENCES "users"("id"),
	"reviewed_at" timestamp with time zone,
	"activated_at" timestamp with time zone,
	"suspended_at" timestamp with time zone,
	"suspension_reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "store_shops_status_ck" CHECK ("status" IN ('draft', 'submitted', 'pending_review', 'incomplete', 'under_review', 'accepted',
		'refused', 'suspended', 'contract_pending', 'contract_signed', 'active')),
	CONSTRAINT "store_shops_seller_type_ck" CHECK ("seller_type" IS NULL OR "seller_type" IN ('physical_shop', 'authorized_distributor', 'importer', 'wholesaler', 'company')),
	CONSTRAINT "store_shops_payout_ck" CHECK ("payout_method" IS NULL OR "payout_method" IN ('mobile_money', 'bank')),
	CONSTRAINT "store_shops_commission_ck" CHECK ("commission_bp" BETWEEN 0 AND 10000)
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "store_shops_code_uq" ON "store_shops" ("code");--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "store_shops_slug_uq" ON "store_shops" ("slug") WHERE "slug" IS NOT NULL;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "store_shops_owner_idx" ON "store_shops" ("owner_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "store_shops_status_idx" ON "store_shops" ("status", "submitted_at");--> statement-breakpoint
-- Pièces du dossier, en stockage privé : vues seulement par le vendeur et par les responsables des vendeurs.
CREATE TABLE IF NOT EXISTS "store_shop_documents" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"shop_id" uuid NOT NULL REFERENCES "store_shops"("id") ON DELETE CASCADE,
	"kind" varchar(20) NOT NULL,
	"object_key" text NOT NULL,
	"file_name" varchar(200) NOT NULL,
	"content_type" varchar(100) NOT NULL,
	"size_bytes" integer NOT NULL,
	"status" varchar(10) DEFAULT 'pending' NOT NULL,
	"review_note" text,
	"reviewed_by" uuid REFERENCES "users"("id"),
	"reviewed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "store_shop_documents_kind_ck" CHECK ("kind" IN ('identity', 'rccm', 'tax', 'activity_proof', 'shop_photo', 'provenance', 'other')),
	CONSTRAINT "store_shop_documents_status_ck" CHECK ("status" IN ('pending', 'approved', 'rejected'))
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "store_shop_documents_shop_idx" ON "store_shop_documents" ("shop_id");--> statement-breakpoint
-- Historique de chaque changement de statut (qui, quand, pourquoi).
CREATE TABLE IF NOT EXISTS "store_shop_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"shop_id" uuid NOT NULL REFERENCES "store_shops"("id") ON DELETE CASCADE,
	"from_status" varchar(20),
	"to_status" varchar(20) NOT NULL,
	"actor_id" uuid REFERENCES "users"("id"),
	"note" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "store_shop_events_shop_idx" ON "store_shop_events" ("shop_id", "created_at");--> statement-breakpoint
-- Journal des commissions : chaque taux fixé ou modifié par l'administration, avec l'ancien taux, le nouveau et la raison.
CREATE TABLE IF NOT EXISTS "store_commission_changes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"shop_id" uuid NOT NULL REFERENCES "store_shops"("id") ON DELETE CASCADE,
	"old_bp" integer,
	"new_bp" integer NOT NULL,
	"reason" text NOT NULL,
	"actor_id" uuid REFERENCES "users"("id"),
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "store_commission_changes_bp_ck" CHECK ("new_bp" BETWEEN 0 AND 10000)
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "store_commission_changes_shop_idx" ON "store_commission_changes" ("shop_id", "created_at");--> statement-breakpoint
-- Modèles du contrat commercial. Une seule version active à la fois ; les contrats signés gardent leur propre copie.
CREATE TABLE IF NOT EXISTS "store_contract_versions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"version" integer NOT NULL,
	"title" varchar(200) NOT NULL,
	"body" text NOT NULL,
	"active" boolean DEFAULT false NOT NULL,
	"created_by" uuid REFERENCES "users"("id"),
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "store_contract_versions_version_uq" ON "store_contract_versions" ("version");--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "store_contract_versions_active_uq" ON "store_contract_versions" ("active") WHERE "active";--> statement-breakpoint
-- Contrat envoyé à une boutique : texte complet figé au moment de l'envoi (identités, commission), empreinte SHA-256,
-- puis signature électronique du vendeur (nom saisi, date, adresse IP, navigateur).
CREATE TABLE IF NOT EXISTS "store_contracts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"shop_id" uuid NOT NULL REFERENCES "store_shops"("id") ON DELETE CASCADE,
	"version_id" uuid NOT NULL REFERENCES "store_contract_versions"("id"),
	"body" text NOT NULL,
	"body_sha256" char(64) NOT NULL,
	"commission_bp" integer NOT NULL,
	"status" varchar(10) DEFAULT 'sent' NOT NULL,
	"sent_by" uuid REFERENCES "users"("id"),
	"sent_at" timestamp with time zone DEFAULT now() NOT NULL,
	"signed_at" timestamp with time zone,
	"signer_name" varchar(160),
	"signer_ip" varchar(64),
	"signer_user_agent" text,
	"voided_at" timestamp with time zone,
	CONSTRAINT "store_contracts_status_ck" CHECK ("status" IN ('sent', 'signed', 'void'))
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "store_contracts_shop_idx" ON "store_contracts" ("shop_id", "sent_at");--> statement-breakpoint
-- Commission par défaut des nouvelles boutiques : 15 %. Modifiable dans NOHIVO ADMIN.
INSERT INTO "platform_settings" ("key", "value") VALUES ('store_default_commission_bp', '1500'::jsonb) ON CONFLICT ("key") DO NOTHING;
--> statement-breakpoint
-- Droits NOHIVO STORE dans NOHIVO ADMIN.
INSERT INTO "admin_permissions" ("key", "description") VALUES
('store.read', 'NOHIVO STORE : consulter les boutiques, produits, commandes et rapports'),
('store.sellers', 'NOHIVO STORE : traiter les dossiers vendeurs, contrats, suspensions'),
('store.products', 'NOHIVO STORE : contrôler, masquer ou suspendre les produits'),
('store.orders', 'NOHIVO STORE : suivre les commandes, factures et litiges'),
('store.finance', 'NOHIVO STORE : commissions, revenus et paiements des vendeurs'),
('store.logistics', 'NOHIVO STORE : organiser les livraisons'),
('store.support', 'NOHIVO STORE : service client, garanties, retours et remboursements')
ON CONFLICT ("key") DO UPDATE SET "description" = EXCLUDED."description";
--> statement-breakpoint
INSERT INTO "admin_roles" ("key", "name", "description") VALUES
('store_commercial', 'STORE · Administrateur commercial', 'NOHIVO STORE : vendeurs, produits et commandes'),
('store_sellers', 'STORE · Responsable des vendeurs', 'NOHIVO STORE : dossiers vendeurs et contrats'),
('store_products', 'STORE · Responsable des produits', 'NOHIVO STORE : contrôle des produits'),
('store_finance', 'STORE · Responsable financier', 'NOHIVO STORE : commissions et paiements des vendeurs'),
('store_logistics', 'STORE · Responsable logistique', 'NOHIVO STORE : livraisons'),
('store_support', 'STORE · Service client', 'NOHIVO STORE : garanties, retours et réclamations'),
('store_auditor', 'STORE · Auditeur', 'NOHIVO STORE : consultation seule')
ON CONFLICT ("key") DO NOTHING;
--> statement-breakpoint
INSERT INTO "admin_role_permissions" ("role_id", "permission")
SELECT r.id, v.perm FROM (VALUES
('super_admin', 'store.read'), ('super_admin', 'store.sellers'), ('super_admin', 'store.products'), ('super_admin', 'store.orders'),
('super_admin', 'store.finance'), ('super_admin', 'store.logistics'), ('super_admin', 'store.support'),
('store_commercial', 'store.read'), ('store_commercial', 'store.sellers'), ('store_commercial', 'store.products'), ('store_commercial', 'store.orders'),
('store_sellers', 'store.read'), ('store_sellers', 'store.sellers'),
('store_products', 'store.read'), ('store_products', 'store.products'),
('store_finance', 'store.read'), ('store_finance', 'store.finance'),
('store_logistics', 'store.read'), ('store_logistics', 'store.logistics'),
('store_support', 'store.read'), ('store_support', 'store.support'),
('store_auditor', 'store.read'), ('store_auditor', 'audit.read')
) AS v(role_key, perm) JOIN "admin_roles" r ON r.key = v.role_key JOIN "admin_permissions" ap ON ap.key = v.perm
ON CONFLICT DO NOTHING;
