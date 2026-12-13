-- NOHIVO STORE : NOHIVO publie lui-même les produits, les vendeurs se proposent comme fournisseurs.
-- Ajouts seulement : une colonne sur les boutiques (boutique NOHIVO), deux tables (fournisseurs, produits proposés),
-- trois colonnes sur les commandes (fournisseur retenu). Aucune donnée existante n'est modifiée.

ALTER TABLE "store_shops" ADD COLUMN IF NOT EXISTS "is_house" boolean DEFAULT false NOT NULL;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "store_suppliers" (
	"user_id" uuid PRIMARY KEY NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
	"nif" varchar(40) NOT NULL,
	"status" varchar(10) DEFAULT 'active' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "store_suppliers_status_ck" CHECK ("status" IN ('active', 'suspended'))
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "store_supplier_offers" (
	"supplier_id" uuid NOT NULL REFERENCES "store_suppliers"("user_id") ON DELETE CASCADE,
	"product_id" uuid NOT NULL REFERENCES "store_products"("id") ON DELETE CASCADE,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	PRIMARY KEY ("supplier_id", "product_id")
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "store_supplier_offers_product_idx" ON "store_supplier_offers" ("product_id");
--> statement-breakpoint
ALTER TABLE "store_orders" ADD COLUMN IF NOT EXISTS "supplier_id" uuid REFERENCES "users"("id");
--> statement-breakpoint
ALTER TABLE "store_orders" ADD COLUMN IF NOT EXISTS "supplier_accepted_at" timestamp with time zone;
--> statement-breakpoint
ALTER TABLE "store_orders" ADD COLUMN IF NOT EXISTS "supplier_deadline_at" timestamp with time zone;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "store_orders_supplier_idx" ON "store_orders" ("supplier_id", "created_at");
