-- NOHIVO STORE, lot 3 : commandes, paiement par le portefeuille NOHIVO, commission par boutique, factures, livraison.
-- Ajouts seulement (nouvelles tables, nouvelles valeurs du type des mouvements de portefeuille, réglages).

ALTER TYPE "wallet_tx_kind" ADD VALUE IF NOT EXISTS 'store_payment';
--> statement-breakpoint
ALTER TYPE "wallet_tx_kind" ADD VALUE IF NOT EXISTS 'store_refund';
--> statement-breakpoint
ALTER TYPE "wallet_tx_kind" ADD VALUE IF NOT EXISTS 'store_earning';
--> statement-breakpoint
ALTER TYPE "wallet_tx_kind" ADD VALUE IF NOT EXISTS 'store_commission';
--> statement-breakpoint
CREATE SEQUENCE IF NOT EXISTS "store_order_number_seq" START 1;
--> statement-breakpoint
CREATE SEQUENCE IF NOT EXISTS "store_invoice_number_seq" START 1;
--> statement-breakpoint
-- Une commande = une variante d'un produit, en une ou plusieurs unités, livrée par NOHIVO.
-- Statuts : paid (payée, en attente du vendeur), confirmed (disponibilité confirmée), prepared (préparée, facture vendeur envoyée),
-- invoiced (facture contrôlée par NOHIVO, facture client émise), shipping (livraison en cours), delivered (remise avec le code),
-- received (réception confirmée), closed (clôturée, vendeur payé), cancelled (annulée et remboursée).
CREATE TABLE IF NOT EXISTS "store_orders" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"number" varchar(16) DEFAULT ('SO' || lpad(nextval('store_order_number_seq')::text, 7, '0')) NOT NULL,
	"client_id" uuid NOT NULL REFERENCES "users"("id"),
	"shop_id" uuid NOT NULL REFERENCES "store_shops"("id"),
	"product_id" uuid NOT NULL REFERENCES "store_products"("id"),
	"variant_id" uuid NOT NULL REFERENCES "store_product_variants"("id"),
	"product_name" varchar(160) NOT NULL,
	"product_model" varchar(120) NOT NULL,
	"brand_name" varchar(80) NOT NULL,
	"variant_label" varchar(200) NOT NULL,
	"quantity" smallint NOT NULL,
	"unit_price_minor" bigint NOT NULL,
	"items_minor" bigint NOT NULL,
	"delivery_minor" bigint NOT NULL,
	"total_minor" bigint NOT NULL,
	"currency_code" char(3) NOT NULL REFERENCES "currencies"("code"),
	-- Commission de la boutique au moment de la commande : un changement de taux ne touche pas les commandes passées.
	"commission_bp" integer NOT NULL,
	"commission_minor" bigint NOT NULL,
	"seller_minor" bigint NOT NULL,
	"tax_bp" integer DEFAULT 0 NOT NULL,
	"warranty_months" smallint NOT NULL,
	"return_days" smallint NOT NULL,
	"status" varchar(12) DEFAULT 'paid' NOT NULL,
	"payment_method" varchar(12) DEFAULT 'wallet' NOT NULL,
	"payment_ref" varchar(80),
	"delivery_name" varchar(160) NOT NULL,
	"delivery_phone" varchar(30) NOT NULL,
	"delivery_country" char(2) NOT NULL REFERENCES "countries"("code"),
	"delivery_city" varchar(120) NOT NULL,
	"delivery_address" varchar(255) NOT NULL,
	"delivery_lat" double precision,
	"delivery_lng" double precision,
	"delivery_note" varchar(500),
	-- Code de remise à 6 chiffres, montré au client seulement : le livreur le demande à la remise de l'appareil.
	"handover_code" varchar(8),
	"carrier_kind" varchar(12),
	"carrier_name" varchar(160),
	"carrier_phone" varchar(30),
	"tracking_ref" varchar(80),
	"delivery_proof" varchar(255),
	"serial_ids" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"seller_invoice_key" text,
	"seller_invoice_number" varchar(60),
	"seller_invoice_date" date,
	"seller_invoice_amount_minor" bigint,
	"invoice_number" varchar(24),
	"invoiced_at" timestamp with time zone,
	"refusal_reason" text,
	"cancel_reason" text,
	"cancelled_by" uuid REFERENCES "users"("id"),
	"paid_at" timestamp with time zone DEFAULT now() NOT NULL,
	"confirmed_at" timestamp with time zone,
	"prepared_at" timestamp with time zone,
	"shipped_at" timestamp with time zone,
	"delivered_at" timestamp with time zone,
	"received_at" timestamp with time zone,
	"payout_due_at" timestamp with time zone,
	"closed_at" timestamp with time zone,
	"cancelled_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "store_orders_status_ck" CHECK ("status" IN ('paid', 'confirmed', 'prepared', 'invoiced', 'shipping', 'delivered', 'received', 'closed', 'cancelled')),
	CONSTRAINT "store_orders_quantity_ck" CHECK ("quantity" BETWEEN 1 AND 10),
	CONSTRAINT "store_orders_amounts_ck" CHECK ("items_minor" > 0 AND "delivery_minor" >= 0 AND "total_minor" = "items_minor" + "delivery_minor"
		AND "commission_minor" + "seller_minor" = "items_minor"),
	CONSTRAINT "store_orders_carrier_ck" CHECK ("carrier_kind" IS NULL OR "carrier_kind" IN ('nohivo', 'carrier', 'seller'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "store_orders_number_uq" ON "store_orders" ("number");--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "store_orders_invoice_uq" ON "store_orders" ("invoice_number") WHERE "invoice_number" IS NOT NULL;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "store_orders_client_idx" ON "store_orders" ("client_id", "created_at");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "store_orders_shop_idx" ON "store_orders" ("shop_id", "status");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "store_orders_status_idx" ON "store_orders" ("status", "created_at");--> statement-breakpoint
-- Chaque étape de la commande, avec son auteur.
CREATE TABLE IF NOT EXISTS "store_order_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"order_id" uuid NOT NULL REFERENCES "store_orders"("id") ON DELETE CASCADE,
	"from_status" varchar(12),
	"to_status" varchar(12) NOT NULL,
	"actor_id" uuid REFERENCES "users"("id"),
	"note" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "store_order_events_order_idx" ON "store_order_events" ("order_id", "created_at");--> statement-breakpoint
-- Journal financier de chaque commande : paiement, commission, montant vendeur, versement, remboursement, correction.
CREATE TABLE IF NOT EXISTS "store_finance_entries" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"order_id" uuid NOT NULL REFERENCES "store_orders"("id"),
	"shop_id" uuid NOT NULL REFERENCES "store_shops"("id"),
	"kind" varchar(20) NOT NULL,
	"amount_minor" bigint NOT NULL,
	"currency_code" char(3) NOT NULL,
	"note" text,
	"actor_id" uuid REFERENCES "users"("id"),
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "store_finance_entries_kind_ck" CHECK ("kind" IN ('payment_received', 'commission', 'seller_due', 'seller_paid', 'delivery_fee',
		'refund', 'cancellation', 'correction'))
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "store_finance_entries_order_idx" ON "store_finance_entries" ("order_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "store_finance_entries_shop_idx" ON "store_finance_entries" ("shop_id", "created_at");--> statement-breakpoint
-- Frais de livraison NOHIVO STORE par pays, et par ville quand une ville a son propre tarif. Saisis par l'administration.
CREATE TABLE IF NOT EXISTS "store_delivery_zones" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"country_code" char(2) NOT NULL REFERENCES "countries"("code"),
	"city" varchar(120),
	"fee_minor" bigint NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"updated_by" uuid REFERENCES "users"("id"),
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "store_delivery_zones_fee_ck" CHECK ("fee_minor" >= 0)
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "store_delivery_zones_uq" ON "store_delivery_zones" ("country_code", lower(coalesce("city", '')));--> statement-breakpoint
-- Garantie de chaque appareil livré, liée à sa commande (et à son numéro de série quand il y en a un).
CREATE TABLE IF NOT EXISTS "store_warranties" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"order_id" uuid NOT NULL REFERENCES "store_orders"("id"),
	"client_id" uuid NOT NULL REFERENCES "users"("id"),
	"serial_id" uuid REFERENCES "store_serials"("id"),
	"starts_on" date NOT NULL,
	"ends_on" date NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "store_warranties_client_idx" ON "store_warranties" ("client_id", "ends_on");--> statement-breakpoint
-- Réglages : mode de facturation (agent : NOHIVO facture au nom et pour le compte du vendeur ; reseller : NOHIVO revend),
-- identité de NOHIVO sur les factures, taux de taxe par pays (points de base, 0 tant que non saisi).
INSERT INTO "platform_settings" ("key", "value") VALUES
('store_invoice_mode', '"agent"'::jsonb),
('store_invoice_identity', '{"name": "NOHIVO", "address": "", "taxId": "", "email": "no-reply@nohivo.space"}'::jsonb),
('store_tax_rates', '{}'::jsonb)
ON CONFLICT ("key") DO NOTHING;
