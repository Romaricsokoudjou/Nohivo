-- Boutique : téléphones, tablettes, ordinateurs et accessoires neufs vendus par les professionnels.
-- Chaque appareil est vérifié par l'administration avant d'être visible, avec une garantie d'au moins 12 mois.
CREATE TABLE "shop_brands" (
	"code" varchar(40) PRIMARY KEY NOT NULL,
	"name" varchar(80) NOT NULL,
	"sort_order" integer DEFAULT 100 NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
-- Conditions de vente du vendeur, lisibles par les clients sur chaque fiche et sur son profil.
CREATE TABLE "shop_sellers" (
	"pro_id" uuid PRIMARY KEY NOT NULL REFERENCES "pro_profiles"("id") ON DELETE CASCADE,
	"sale_terms" text NOT NULL,
	"return_days" smallint NOT NULL,
	"return_policy" text NOT NULL,
	"warranty_service" text NOT NULL,
	"delivery_info" text,
	"pickup" boolean DEFAULT true NOT NULL,
	"delivery" boolean DEFAULT false NOT NULL,
	"payment_methods" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"charter_accepted_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "shop_sellers_return_days_ck" CHECK ("return_days" BETWEEN 0 AND 60),
	CONSTRAINT "shop_sellers_mode_ck" CHECK ("pickup" OR "delivery")
);
--> statement-breakpoint
CREATE TABLE "shop_products" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"pro_id" uuid NOT NULL REFERENCES "pro_profiles"("id") ON DELETE CASCADE,
	"category" varchar(12) NOT NULL,
	"brand_code" varchar(40) NOT NULL REFERENCES "shop_brands"("code"),
	"model" varchar(120) NOT NULL,
	"specs" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"box_contents" text NOT NULL,
	"description" text NOT NULL,
	"serial_number" varchar(80),
	"warranty_months" smallint NOT NULL,
	"warranty_type" varchar(12) NOT NULL,
	"warranty_terms" text NOT NULL,
	"price_minor" bigint NOT NULL,
	"currency_code" char(3) NOT NULL REFERENCES "currencies"("code"),
	"stock" integer DEFAULT 1 NOT NULL,
	"new_sealed_confirmed" boolean DEFAULT false NOT NULL,
	"status" "verification_status" DEFAULT 'draft' NOT NULL,
	"submitted_at" timestamp with time zone,
	"reviewed_by" uuid REFERENCES "users"("id"),
	"reviewed_at" timestamp with time zone,
	"review_note" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "shop_products_category_ck" CHECK ("category" IN ('phone', 'tablet', 'computer', 'accessory')),
	CONSTRAINT "shop_products_warranty_ck" CHECK ("warranty_months" BETWEEN 12 AND 60),
	CONSTRAINT "shop_products_warranty_type_ck" CHECK ("warranty_type" IN ('manufacturer', 'seller')),
	CONSTRAINT "shop_products_price_ck" CHECK ("price_minor" > 0),
	CONSTRAINT "shop_products_stock_ck" CHECK ("stock" >= 0)
);
--> statement-breakpoint
CREATE INDEX "shop_products_status_idx" ON "shop_products" ("status", "category");--> statement-breakpoint
CREATE INDEX "shop_products_pro_idx" ON "shop_products" ("pro_id");--> statement-breakpoint
-- Photos sur fond blanc. kind : front (face), back (dos), box (emballage), side (profil), detail.
-- white_score : part des bords de l'image mesurée blanche au moment de l'envoi (0 à 100).
CREATE TABLE "shop_product_photos" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"product_id" uuid NOT NULL REFERENCES "shop_products"("id") ON DELETE CASCADE,
	"kind" varchar(10) NOT NULL,
	"object_key" text NOT NULL,
	"white_score" smallint NOT NULL,
	"width" integer NOT NULL,
	"height" integer NOT NULL,
	"sort_order" integer DEFAULT 100 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "shop_product_photos_kind_ck" CHECK ("kind" IN ('front', 'back', 'box', 'side', 'detail'))
);
--> statement-breakpoint
CREATE INDEX "shop_product_photos_product_idx" ON "shop_product_photos" ("product_id");--> statement-breakpoint
-- Commandes. Paiement au vendeur à la remise de l'appareil (retrait ou livraison).
CREATE TABLE "shop_orders" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"product_id" uuid NOT NULL REFERENCES "shop_products"("id"),
	"pro_id" uuid NOT NULL REFERENCES "pro_profiles"("id"),
	"client_id" uuid NOT NULL REFERENCES "users"("id"),
	"quantity" smallint NOT NULL,
	"unit_price_minor" bigint NOT NULL,
	"total_minor" bigint NOT NULL,
	"currency_code" char(3) NOT NULL REFERENCES "currencies"("code"),
	"mode" varchar(10) NOT NULL,
	"city_id" uuid REFERENCES "cities"("id"),
	"address" varchar(255),
	"phone" varchar(30) NOT NULL,
	"note" text,
	"warranty_months" smallint NOT NULL,
	"status" varchar(12) DEFAULT 'pending' NOT NULL,
	"refusal_reason" text,
	"accepted_at" timestamp with time zone,
	"handed_over_at" timestamp with time zone,
	"received_at" timestamp with time zone,
	"cancelled_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "shop_orders_quantity_ck" CHECK ("quantity" BETWEEN 1 AND 20),
	CONSTRAINT "shop_orders_mode_ck" CHECK ("mode" IN ('pickup', 'delivery')),
	CONSTRAINT "shop_orders_status_ck" CHECK ("status" IN ('pending', 'accepted', 'refused', 'handed_over', 'received', 'cancelled'))
);
--> statement-breakpoint
CREATE INDEX "shop_orders_client_idx" ON "shop_orders" ("client_id", "created_at");--> statement-breakpoint
CREATE INDEX "shop_orders_pro_idx" ON "shop_orders" ("pro_id", "status");--> statement-breakpoint
INSERT INTO "shop_brands" ("code", "name", "sort_order") VALUES
('apple', 'Apple', 1),
('samsung', 'Samsung', 2)
ON CONFLICT ("code") DO NOTHING;
--> statement-breakpoint
-- Métier du catalogue pour les vendeurs, ajouté à leur profil à la validation de leur premier appareil.
INSERT INTO "trades" ("category_id", "slug", "sort_order")
SELECT id, 'vente-appareils-neufs', 90 FROM "categories" WHERE slug = 'telephonie-electronique'
ON CONFLICT ("slug") DO NOTHING;--> statement-breakpoint
INSERT INTO "trade_translations" ("trade_id", "language", "name", "keywords")
SELECT t.id, v.lang, v.name, v.kw FROM "trades" t, (VALUES
  ('fr', 'Vente de téléphones et ordinateurs neufs', 'vente boutique iphone samsung mac macbook ipad ordinateur téléphone neuf accessoires garantie'),
  ('en', 'New phones and computers for sale', 'shop store iphone samsung mac macbook ipad computer phone new accessories warranty')) AS v(lang, name, kw)
WHERE t.slug = 'vente-appareils-neufs'
ON CONFLICT DO NOTHING;
