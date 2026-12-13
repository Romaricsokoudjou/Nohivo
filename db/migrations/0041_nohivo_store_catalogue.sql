-- NOHIVO STORE, lot 2 : catalogue (catégories, marques, produits, variantes, photos), stocks et numéros de série.
-- Ajouts seulement. L'ancienne « Boutique » de NOHIVO PRO (tables shop_*, vides) reste en base, sans être supprimée.

-- Catégories principales (parent_code NULL) et sous-catégories. "kind" donne la fiche technique demandée :
-- phone, tablet, computer ou accessory.
CREATE TABLE IF NOT EXISTS "store_categories" (
	"code" varchar(40) PRIMARY KEY NOT NULL,
	"parent_code" varchar(40) REFERENCES "store_categories"("code"),
	"kind" varchar(12) NOT NULL,
	"name_fr" varchar(80) NOT NULL,
	"name_en" varchar(80) NOT NULL,
	"photo" varchar(80),
	"sort_order" integer DEFAULT 100 NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	CONSTRAINT "store_categories_kind_ck" CHECK ("kind" IN ('phone', 'tablet', 'computer', 'accessory'))
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "store_brands" (
	"code" varchar(40) PRIMARY KEY NOT NULL,
	"name" varchar(80) NOT NULL,
	"sort_order" integer DEFAULT 100 NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE SEQUENCE IF NOT EXISTS "store_product_code_seq" START 1;
--> statement-breakpoint
-- Produits. Statuts : draft (brouillon), pending (contrôle de conformité), approved (en vente), rejected (refusé),
-- hidden (masqué par l'administration), suspended (suspendu : produit suspect), archived (retiré par le vendeur).
CREATE TABLE IF NOT EXISTS "store_products" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"code" varchar(12) DEFAULT ('SP' || lpad(nextval('store_product_code_seq')::text, 6, '0')) NOT NULL,
	"shop_id" uuid NOT NULL REFERENCES "store_shops"("id"),
	"category_code" varchar(40) NOT NULL REFERENCES "store_categories"("code"),
	"subcategory_code" varchar(40) REFERENCES "store_categories"("code"),
	"brand_code" varchar(40) NOT NULL REFERENCES "store_brands"("code"),
	"name" varchar(160) NOT NULL,
	"model" varchar(120) NOT NULL,
	"description" text NOT NULL,
	"specs" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"box_contents" text,
	"currency_code" char(3) NOT NULL REFERENCES "currencies"("code"),
	"warranty_months" smallint NOT NULL,
	"warranty_type" varchar(12) NOT NULL,
	"warranty_provider" varchar(160) NOT NULL,
	"warranty_terms" text NOT NULL,
	"warranty_exclusions" text,
	"return_days" smallint DEFAULT 7 NOT NULL,
	"return_policy" text NOT NULL,
	"delivery_days_min" smallint DEFAULT 1 NOT NULL,
	"delivery_days_max" smallint DEFAULT 3 NOT NULL,
	"new_confirmed" boolean DEFAULT false NOT NULL,
	"status" varchar(10) DEFAULT 'draft' NOT NULL,
	"review_note" text,
	"submitted_at" timestamp with time zone,
	"reviewed_by" uuid REFERENCES "users"("id"),
	"reviewed_at" timestamp with time zone,
	"published_at" timestamp with time zone,
	"views" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "store_products_status_ck" CHECK ("status" IN ('draft', 'pending', 'approved', 'rejected', 'hidden', 'suspended', 'archived')),
	CONSTRAINT "store_products_warranty_ck" CHECK ("warranty_months" BETWEEN 12 AND 120),
	CONSTRAINT "store_products_warranty_type_ck" CHECK ("warranty_type" IN ('manufacturer', 'commercial')),
	CONSTRAINT "store_products_return_ck" CHECK ("return_days" BETWEEN 0 AND 60),
	CONSTRAINT "store_products_delivery_ck" CHECK ("delivery_days_min" BETWEEN 0 AND 60 AND "delivery_days_max" BETWEEN "delivery_days_min" AND 90)
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "store_products_code_uq" ON "store_products" ("code");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "store_products_shop_idx" ON "store_products" ("shop_id", "status");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "store_products_status_idx" ON "store_products" ("status", "category_code");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "store_products_search_idx" ON "store_products" USING gin ((lower("name" || ' ' || "model")) gin_trgm_ops);--> statement-breakpoint
-- Variantes vendables (couleur, stockage, mémoire, taille, configuration), chacune avec son prix et son stock.
-- stock_on_hand : unités en boutique ; stock_reserved : unités bloquées par des commandes en cours.
CREATE TABLE IF NOT EXISTS "store_product_variants" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"product_id" uuid NOT NULL REFERENCES "store_products"("id") ON DELETE CASCADE,
	"sku" varchar(60),
	"color" varchar(40),
	"storage" varchar(12),
	"ram" varchar(12),
	"size" varchar(20),
	"config" varchar(120),
	"price_minor" bigint NOT NULL,
	"stock_on_hand" integer DEFAULT 0 NOT NULL,
	"stock_reserved" integer DEFAULT 0 NOT NULL,
	"low_stock_threshold" integer DEFAULT 2 NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "store_variants_price_ck" CHECK ("price_minor" > 0),
	CONSTRAINT "store_variants_stock_ck" CHECK ("stock_on_hand" >= 0 AND "stock_reserved" >= 0 AND "stock_reserved" <= "stock_on_hand")
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "store_product_variants_product_idx" ON "store_product_variants" ("product_id");--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "store_product_photos" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"product_id" uuid NOT NULL REFERENCES "store_products"("id") ON DELETE CASCADE,
	"object_key" text NOT NULL,
	"width" integer,
	"height" integer,
	"sort_order" integer DEFAULT 100 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "store_product_photos_product_idx" ON "store_product_photos" ("product_id", "sort_order");--> statement-breakpoint
-- Mouvements de stock : entrée, sortie, ajustement, réservation, libération, vente, retour. Historique complet.
CREATE TABLE IF NOT EXISTS "store_stock_movements" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"variant_id" uuid NOT NULL REFERENCES "store_product_variants"("id") ON DELETE CASCADE,
	"kind" varchar(10) NOT NULL,
	"quantity" integer NOT NULL,
	"on_hand_after" integer NOT NULL,
	"reserved_after" integer NOT NULL,
	"reason" varchar(255),
	"order_id" uuid,
	"actor_id" uuid REFERENCES "users"("id"),
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "store_stock_movements_kind_ck" CHECK ("kind" IN ('in', 'out', 'adjust', 'reserve', 'release', 'sale', 'return'))
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "store_stock_movements_variant_idx" ON "store_stock_movements" ("variant_id", "created_at");--> statement-breakpoint
-- Numéros de série et IMEI déclarés par le vendeur, visibles du vendeur et de l'administration seulement.
CREATE TABLE IF NOT EXISTS "store_serials" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"variant_id" uuid NOT NULL REFERENCES "store_product_variants"("id") ON DELETE CASCADE,
	"kind" varchar(8) NOT NULL,
	"value" varchar(80) NOT NULL,
	"status" varchar(10) DEFAULT 'available' NOT NULL,
	"order_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "store_serials_kind_ck" CHECK ("kind" IN ('imei', 'serial')),
	CONSTRAINT "store_serials_status_ck" CHECK ("status" IN ('available', 'reserved', 'sold', 'returned', 'blocked'))
);
--> statement-breakpoint
-- Un même IMEI ou numéro de série ne peut être déclaré qu'une fois sur toute la plateforme.
CREATE UNIQUE INDEX IF NOT EXISTS "store_serials_value_uq" ON "store_serials" ("kind", upper("value"));--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "store_serials_variant_idx" ON "store_serials" ("variant_id", "status");--> statement-breakpoint
-- Historique des décisions de conformité sur les produits.
CREATE TABLE IF NOT EXISTS "store_product_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"product_id" uuid NOT NULL REFERENCES "store_products"("id") ON DELETE CASCADE,
	"from_status" varchar(10),
	"to_status" varchar(10) NOT NULL,
	"actor_id" uuid REFERENCES "users"("id"),
	"note" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "store_product_events_product_idx" ON "store_product_events" ("product_id", "created_at");--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "store_wishlist" (
	"user_id" uuid NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
	"product_id" uuid NOT NULL REFERENCES "store_products"("id") ON DELETE CASCADE,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	PRIMARY KEY ("user_id", "product_id")
);
--> statement-breakpoint
-- Derniers produits consultés par un client connecté (pour « Récemment consultés » et les suggestions).
CREATE TABLE IF NOT EXISTS "store_recent_views" (
	"user_id" uuid NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
	"product_id" uuid NOT NULL REFERENCES "store_products"("id") ON DELETE CASCADE,
	"viewed_at" timestamp with time zone DEFAULT now() NOT NULL,
	PRIMARY KEY ("user_id", "product_id")
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "store_recent_views_user_idx" ON "store_recent_views" ("user_id", "viewed_at");--> statement-breakpoint
INSERT INTO "store_categories" ("code", "parent_code", "kind", "name_fr", "name_en", "photo", "sort_order") VALUES
('iphone', NULL, 'phone', 'iPhone', 'iPhone', 'photo-1726587912121-ea21fcc57ff8', 1),
('samsung', NULL, 'phone', 'Samsung', 'Samsung', 'photo-1597762470488-3877b1f538c6', 2),
('smartphones', NULL, 'phone', 'Smartphones autres marques', 'Other smartphones', 'photo-1583573636246-18cb2246697f', 3),
('laptops', NULL, 'computer', 'Ordinateurs portables', 'Laptops', 'photo-1600861195091-690c92f1d2cc', 4),
('macbook', NULL, 'computer', 'MacBook', 'MacBook', 'photo-1569770218135-bea267ed7e84', 5),
('desktops', NULL, 'computer', 'Ordinateurs de bureau', 'Desktop computers', 'photo-1763905180930-892ee8d37ea6', 6),
('ipad', NULL, 'tablet', 'iPad', 'iPad', 'photo-1630331528526-7d04c6eb463f', 7),
('samsung-tablets', NULL, 'tablet', 'Tablettes Samsung', 'Samsung tablets', 'photo-1597762470488-3877b1f538c6', 8),
('tablets', NULL, 'tablet', 'Autres tablettes', 'Other tablets', 'photo-1685062428479-e310b7851de5', 9),
('phone-accessories', NULL, 'accessory', 'Accessoires smartphones', 'Smartphone accessories', 'photo-1593259037198-c720f4420d7f', 10),
('computer-accessories', NULL, 'accessory', 'Accessoires informatiques', 'Computer accessories', 'photo-1577375729152-4c8b5fcda381', 11),
('audio', NULL, 'accessory', 'Audio et écouteurs', 'Audio and earphones', 'photo-1638803782506-d975a6809f43', 12),
('watches', NULL, 'accessory', 'Montres connectées', 'Smartwatches', 'photo-1575311373937-040b8e1fd5b6', 13),
('storage', NULL, 'accessory', 'Stockage et périphériques', 'Storage and peripherals', 'photo-1653179767378-98bb414f9bfd', 14)
ON CONFLICT ("code") DO NOTHING;
--> statement-breakpoint
INSERT INTO "store_categories" ("code", "parent_code", "kind", "name_fr", "name_en", "sort_order") VALUES
('iphone-pro', 'iphone', 'phone', 'iPhone Pro et Pro Max', 'iPhone Pro and Pro Max', 1),
('iphone-standard', 'iphone', 'phone', 'iPhone et iPhone Plus', 'iPhone and iPhone Plus', 2),
('iphone-se', 'iphone', 'phone', 'iPhone SE et compacts', 'iPhone SE and compact', 3),
('samsung-s', 'samsung', 'phone', 'Galaxy S', 'Galaxy S', 1),
('samsung-z', 'samsung', 'phone', 'Galaxy Z (pliables)', 'Galaxy Z (foldables)', 2),
('samsung-a', 'samsung', 'phone', 'Galaxy A et M', 'Galaxy A and M', 3),
('smartphones-premium', 'smartphones', 'phone', 'Haut de gamme', 'Premium', 1),
('smartphones-mid', 'smartphones', 'phone', 'Milieu de gamme', 'Mid-range', 2),
('smartphones-entry', 'smartphones', 'phone', 'Entrée de gamme', 'Entry level', 3),
('laptops-office', 'laptops', 'computer', 'Bureautique', 'Office', 1),
('laptops-pro', 'laptops', 'computer', 'Professionnels et ultraportables', 'Business and ultrabooks', 2),
('laptops-gaming', 'laptops', 'computer', 'Gaming', 'Gaming', 3),
('macbook-air', 'macbook', 'computer', 'MacBook Air', 'MacBook Air', 1),
('macbook-pro', 'macbook', 'computer', 'MacBook Pro', 'MacBook Pro', 2),
('desktops-tower', 'desktops', 'computer', 'Tours', 'Towers', 1),
('desktops-aio', 'desktops', 'computer', 'Tout-en-un et iMac', 'All-in-one and iMac', 2),
('desktops-mini', 'desktops', 'computer', 'Mini PC et Mac mini', 'Mini PC and Mac mini', 3),
('ipad-pro', 'ipad', 'tablet', 'iPad Pro', 'iPad Pro', 1),
('ipad-air', 'ipad', 'tablet', 'iPad Air', 'iPad Air', 2),
('ipad-standard', 'ipad', 'tablet', 'iPad et iPad mini', 'iPad and iPad mini', 3),
('samsung-tab-s', 'samsung-tablets', 'tablet', 'Galaxy Tab S', 'Galaxy Tab S', 1),
('samsung-tab-a', 'samsung-tablets', 'tablet', 'Galaxy Tab A', 'Galaxy Tab A', 2),
('tablets-android', 'tablets', 'tablet', 'Tablettes Android', 'Android tablets', 1),
('tablets-windows', 'tablets', 'tablet', 'Tablettes Windows', 'Windows tablets', 2),
('chargers', 'phone-accessories', 'accessory', 'Chargeurs', 'Chargers', 1),
('cables', 'phone-accessories', 'accessory', 'Câbles et adaptateurs', 'Cables and adapters', 2),
('cases', 'phone-accessories', 'accessory', 'Coques et étuis', 'Cases and covers', 3),
('screen-protectors', 'phone-accessories', 'accessory', 'Protections d''écran', 'Screen protectors', 4),
('power-banks', 'phone-accessories', 'accessory', 'Batteries externes', 'Power banks', 5),
('keyboards-mice', 'computer-accessories', 'accessory', 'Claviers et souris', 'Keyboards and mice', 1),
('monitors', 'computer-accessories', 'accessory', 'Écrans', 'Monitors', 2),
('hubs', 'computer-accessories', 'accessory', 'Hubs et stations d''accueil', 'Hubs and docks', 3),
('bags', 'computer-accessories', 'accessory', 'Sacoches et housses', 'Bags and sleeves', 4),
('earbuds', 'audio', 'accessory', 'Écouteurs sans fil', 'Wireless earbuds', 1),
('headphones', 'audio', 'accessory', 'Casques', 'Headphones', 2),
('speakers', 'audio', 'accessory', 'Enceintes', 'Speakers', 3),
('watches-apple', 'watches', 'accessory', 'Apple Watch', 'Apple Watch', 1),
('watches-galaxy', 'watches', 'accessory', 'Galaxy Watch', 'Galaxy Watch', 2),
('watches-other', 'watches', 'accessory', 'Autres montres et bracelets', 'Other watches and bands', 3),
('drives', 'storage', 'accessory', 'Disques durs et SSD', 'Hard drives and SSD', 1),
('usb-cards', 'storage', 'accessory', 'Clés USB et cartes mémoire', 'USB drives and memory cards', 2),
('printers', 'storage', 'accessory', 'Imprimantes et scanners', 'Printers and scanners', 3)
ON CONFLICT ("code") DO NOTHING;
--> statement-breakpoint
INSERT INTO "store_brands" ("code", "name", "sort_order") VALUES
('apple', 'Apple', 1), ('samsung', 'Samsung', 2), ('xiaomi', 'Xiaomi', 3), ('tecno', 'Tecno', 4), ('infinix', 'Infinix', 5),
('itel', 'itel', 6), ('huawei', 'Huawei', 7), ('google', 'Google', 8), ('oneplus', 'OnePlus', 9), ('oppo', 'OPPO', 10),
('vivo', 'vivo', 11), ('realme', 'realme', 12), ('nokia', 'Nokia', 13), ('motorola', 'Motorola', 14), ('honor', 'HONOR', 15),
('hp', 'HP', 20), ('dell', 'Dell', 21), ('lenovo', 'Lenovo', 22), ('asus', 'ASUS', 23), ('acer', 'Acer', 24),
('microsoft', 'Microsoft', 25), ('msi', 'MSI', 26), ('jbl', 'JBL', 30), ('sony', 'Sony', 31), ('bose', 'Bose', 32),
('beats', 'Beats', 33), ('anker', 'Anker', 34), ('oraimo', 'oraimo', 35), ('logitech', 'Logitech', 36), ('belkin', 'Belkin', 37),
('sandisk', 'SanDisk', 38), ('seagate', 'Seagate', 39), ('wd', 'Western Digital', 40), ('canon', 'Canon', 41), ('epson', 'Epson', 42),
('other', 'Autre marque', 99)
ON CONFLICT ("code") DO NOTHING;
