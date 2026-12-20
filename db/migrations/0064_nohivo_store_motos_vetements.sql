-- NOHIVO STORE: four more supplier categories, and the brands a supplier must list for some of them
-- (electric motorbikes: each brand added one by one). Additive only.
ALTER TABLE "store_sectors" ADD COLUMN IF NOT EXISTS "needs_brands" boolean DEFAULT false NOT NULL;
--> statement-breakpoint
INSERT INTO "store_sectors" ("code", "name_fr", "name_en", "adult", "restaurant", "needs_brands", "sort_order") VALUES
('e-motorbikes', 'Motos électriques et accessoires', 'Electric motorbikes and accessories', false, false, true, 22),
('clothes-men', 'Vêtements homme', 'Men''s clothing', false, false, false, 23),
('clothes-women', 'Vêtements femme', 'Women''s clothing', false, false, false, 24),
('clothes-kids', 'Vêtements enfant', 'Kids'' clothing', false, false, false, 25)
ON CONFLICT ("code") DO NOTHING;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "store_shop_brands" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"shop_id" uuid NOT NULL REFERENCES "store_shops"("id") ON DELETE CASCADE,
	"sector_code" varchar(40) NOT NULL REFERENCES "store_sectors"("code"),
	"name" varchar(80) NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "store_shop_brands_uq" ON "store_shop_brands" ("shop_id", "sector_code", lower("name"));
