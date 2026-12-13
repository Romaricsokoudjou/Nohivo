-- NOHIVO STORE, lot 4 : service après-vente (retours, garantie, réclamations), avis clients, promotions autorisées par l'administration.
-- Ajouts seulement : nouvelles tables, deux colonnes ajoutées aux commandes, un statut de commande ajouté (returned), deux fonctions de calcul.

ALTER TABLE "store_orders" DROP CONSTRAINT IF EXISTS "store_orders_status_ck";
--> statement-breakpoint
ALTER TABLE "store_orders" ADD CONSTRAINT "store_orders_status_ck"
	CHECK ("status" IN ('paid', 'confirmed', 'prepared', 'invoiced', 'shipping', 'delivered', 'received', 'closed', 'cancelled', 'returned'));
--> statement-breakpoint
ALTER TABLE "store_orders" ADD COLUMN IF NOT EXISTS "refunded_minor" bigint DEFAULT 0 NOT NULL;
--> statement-breakpoint
ALTER TABLE "store_orders" ADD COLUMN IF NOT EXISTS "returned_at" timestamp with time zone;
--> statement-breakpoint
CREATE SEQUENCE IF NOT EXISTS "store_claim_number_seq" START 1;
--> statement-breakpoint
-- Demande de SAV : retour dans le délai, panne sous garantie, problème de livraison, autre réclamation.
-- Statuts : open (envoyée au vendeur), answered (le vendeur a répondu), escalated (NOHIVO est saisi), accepted (acceptée, remboursée ou prise en charge),
-- refused (refusée), resolved (réglée).
CREATE TABLE IF NOT EXISTS "store_claims" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"number" varchar(12) DEFAULT ('SC' || lpad(nextval('store_claim_number_seq')::text, 6, '0')) NOT NULL UNIQUE,
	"order_id" uuid NOT NULL REFERENCES "store_orders"("id"),
	"client_id" uuid NOT NULL REFERENCES "users"("id"),
	"shop_id" uuid NOT NULL REFERENCES "store_shops"("id"),
	"kind" varchar(12) NOT NULL,
	"reason" text NOT NULL,
	"status" varchar(12) DEFAULT 'open' NOT NULL,
	"resolution" text,
	"refund_minor" bigint DEFAULT 0 NOT NULL,
	"decided_by" uuid REFERENCES "users"("id"),
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"closed_at" timestamp with time zone,
	CONSTRAINT "store_claims_kind_ck" CHECK ("kind" IN ('return', 'warranty', 'delivery', 'other')),
	CONSTRAINT "store_claims_status_ck" CHECK ("status" IN ('open', 'answered', 'escalated', 'accepted', 'refused', 'resolved')),
	CONSTRAINT "store_claims_refund_ck" CHECK ("refund_minor" >= 0)
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "store_claims_order_idx" ON "store_claims" ("order_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "store_claims_shop_idx" ON "store_claims" ("shop_id", "status");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "store_claims_status_idx" ON "store_claims" ("status", "updated_at");--> statement-breakpoint
-- Une seule demande ouverte à la fois par commande.
CREATE UNIQUE INDEX IF NOT EXISTS "store_claims_one_open_uq" ON "store_claims" ("order_id") WHERE "status" IN ('open', 'answered', 'escalated');--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "store_claim_messages" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"claim_id" uuid NOT NULL REFERENCES "store_claims"("id") ON DELETE CASCADE,
	"author_id" uuid REFERENCES "users"("id"),
	"author_role" varchar(8) NOT NULL,
	"body" text NOT NULL,
	"attachment_key" varchar(255),
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "store_claim_messages_role_ck" CHECK ("author_role" IN ('client', 'seller', 'admin'))
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "store_claim_messages_claim_idx" ON "store_claim_messages" ("claim_id", "created_at");--> statement-breakpoint
-- Avis : un par commande reçue, note du produit et de la boutique ; masqué par l'administration si besoin ; réponse du vendeur.
CREATE TABLE IF NOT EXISTS "store_reviews" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"order_id" uuid NOT NULL UNIQUE REFERENCES "store_orders"("id"),
	"product_id" uuid NOT NULL REFERENCES "store_products"("id"),
	"shop_id" uuid NOT NULL REFERENCES "store_shops"("id"),
	"client_id" uuid NOT NULL REFERENCES "users"("id"),
	"rating" smallint NOT NULL,
	"shop_rating" smallint NOT NULL,
	"comment" text,
	"status" varchar(8) DEFAULT 'visible' NOT NULL,
	"hidden_reason" text,
	"seller_reply" text,
	"seller_replied_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "store_reviews_rating_ck" CHECK ("rating" BETWEEN 1 AND 5 AND "shop_rating" BETWEEN 1 AND 5),
	CONSTRAINT "store_reviews_status_ck" CHECK ("status" IN ('visible', 'hidden'))
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "store_reviews_product_idx" ON "store_reviews" ("product_id", "created_at");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "store_reviews_shop_idx" ON "store_reviews" ("shop_id");--> statement-breakpoint
-- Promotion demandée par une boutique (sur un produit, ou sur toute la boutique si product_id est vide), visible seulement une fois approuvée.
CREATE TABLE IF NOT EXISTS "store_promotions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"shop_id" uuid NOT NULL REFERENCES "store_shops"("id"),
	"product_id" uuid REFERENCES "store_products"("id"),
	"title" varchar(120) NOT NULL,
	"percent_bp" integer NOT NULL,
	"starts_at" timestamp with time zone NOT NULL,
	"ends_at" timestamp with time zone NOT NULL,
	"status" varchar(10) DEFAULT 'pending' NOT NULL,
	"review_note" text,
	"reviewed_by" uuid REFERENCES "users"("id"),
	"reviewed_at" timestamp with time zone,
	"created_by" uuid REFERENCES "users"("id"),
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "store_promotions_percent_ck" CHECK ("percent_bp" BETWEEN 100 AND 7000),
	CONSTRAINT "store_promotions_dates_ck" CHECK ("ends_at" > "starts_at"),
	CONSTRAINT "store_promotions_status_ck" CHECK ("status" IN ('pending', 'approved', 'rejected', 'stopped'))
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "store_promotions_live_idx" ON "store_promotions" ("status", "starts_at", "ends_at");--> statement-breakpoint
-- Remise en cours d'un produit (points de base) : la plus forte promotion approuvée et en cours, du produit ou de sa boutique.
CREATE OR REPLACE FUNCTION "store_promo_bp"(pid uuid) RETURNS integer LANGUAGE sql STABLE AS $$
	SELECT coalesce(max(pr.percent_bp), 0)::int FROM store_promotions pr JOIN store_products p ON p.id = pid
	WHERE pr.status = 'approved' AND pr.starts_at <= now() AND pr.ends_at > now()
		AND pr.shop_id = p.shop_id AND (pr.product_id IS NULL OR pr.product_id = pid)
$$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION "store_promo_price"(price bigint, bp integer) RETURNS bigint LANGUAGE sql IMMUTABLE AS $$
	SELECT price - floor(price * bp / 10000.0)::bigint
$$;
