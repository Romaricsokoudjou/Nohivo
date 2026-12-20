-- NOHIVO STORE (Romaric, 2026-12-20) : le client choisit sa zone (tout, son pays, un rayon de 10, 25 ou 50 km) ;
-- seuls les fournisseurs de cette zone qui ont validé le prix du produit sont appelés. Ajouts seulement.
ALTER TABLE "store_suppliers" ADD COLUMN IF NOT EXISTS "lat" double precision;
--> statement-breakpoint
ALTER TABLE "store_suppliers" ADD COLUMN IF NOT EXISTS "lng" double precision;
--> statement-breakpoint
ALTER TABLE "store_suppliers" ADD COLUMN IF NOT EXISTS "country_code" varchar(2);
--> statement-breakpoint
ALTER TABLE "store_suppliers" ADD COLUMN IF NOT EXISTS "city" varchar(120);
--> statement-breakpoint
ALTER TABLE "store_suppliers" ADD COLUMN IF NOT EXISTS "located_at" timestamp with time zone;
--> statement-breakpoint
ALTER TABLE "store_orders" ADD COLUMN IF NOT EXISTS "zone_country" varchar(2);
--> statement-breakpoint
ALTER TABLE "store_orders" ADD COLUMN IF NOT EXISTS "zone_km" integer;
--> statement-breakpoint
ALTER TABLE "store_orders" ADD COLUMN IF NOT EXISTS "zone_lat" double precision;
--> statement-breakpoint
ALTER TABLE "store_orders" ADD COLUMN IF NOT EXISTS "zone_lng" double precision;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "store_order_calls" (
	"order_id" uuid NOT NULL REFERENCES "store_orders"("id") ON DELETE CASCADE,
	"supplier_id" uuid NOT NULL REFERENCES "store_suppliers"("user_id") ON DELETE CASCADE,
	"called_at" timestamp with time zone DEFAULT now() NOT NULL,
	PRIMARY KEY ("order_id", "supplier_id")
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "store_order_calls_supplier_idx" ON "store_order_calls" ("supplier_id", "called_at");
