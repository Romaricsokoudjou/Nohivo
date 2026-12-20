-- NOHIVO STORE: the categories a supplier works in, chosen at sign-up (one or more).
-- Additive only: a new table, three new columns on store_shops (empty for existing shops).
CREATE TABLE IF NOT EXISTS "store_sectors" (
	"code" varchar(40) PRIMARY KEY NOT NULL,
	"name_fr" varchar(120) NOT NULL,
	"name_en" varchar(120) NOT NULL,
	"adult" boolean DEFAULT false NOT NULL,
	"restaurant" boolean DEFAULT false NOT NULL,
	"sort_order" smallint DEFAULT 0 NOT NULL,
	"active" boolean DEFAULT true NOT NULL
);
--> statement-breakpoint
INSERT INTO "store_sectors" ("code", "name_fr", "name_en", "adult", "restaurant", "sort_order") VALUES
('phones', 'Téléphones & Accessoires', 'Phones & Accessories', false, false, 1),
('computers', 'Ordinateurs & Accessoires', 'Computers & Accessories', false, false, 2),
('bags-women', 'Sacs à main et à dos pour femme', 'Women''s handbags and backpacks', false, false, 3),
('bags-men', 'Sacs à main et à dos pour homme', 'Men''s handbags and backpacks', false, false, 4),
('shoes-men', 'Chaussures homme', 'Men''s shoes', false, false, 5),
('shoes-women', 'Chaussures femme', 'Women''s shoes', false, false, 6),
('shoes-kids', 'Chaussures enfants', 'Kids'' shoes', false, false, 7),
('baby', 'Layette', 'Baby clothes', false, false, 8),
('bedding', 'Literie', 'Bedding', false, false, 9),
('lingerie', 'Lingerie', 'Lingerie', false, false, 10),
('adult', 'Sex toys (adultes)', 'Sex toys (adults)', true, false, 11),
('living-room', 'Salon', 'Living room', false, false, 12),
('appliances', 'Électroménager', 'Home appliances', false, false, 13),
('supplements', 'Compléments alimentaires', 'Food supplements', false, false, 14),
('cosmetics', 'Cosmétique', 'Cosmetics', false, false, 15),
('bakery', 'Boulangerie', 'Bakery', false, false, 16),
('pastry', 'Pâtisserie et équipements', 'Pastry and equipment', false, false, 17),
('kitchen', 'Équipements de cuisine et art de la table', 'Kitchen equipment and tableware', false, false, 18),
('networking', 'Réseaux et connectivité', 'Networking and connectivity', false, false, 19),
('hardware', 'Quincaillerie et bricolage', 'Hardware and DIY', false, false, 20),
('restaurant', 'Restaurant', 'Restaurant', false, true, 21)
ON CONFLICT ("code") DO NOTHING;
--> statement-breakpoint
ALTER TABLE "store_shops" ADD COLUMN IF NOT EXISTS "sectors" text[] DEFAULT '{}' NOT NULL;
--> statement-breakpoint
ALTER TABLE "store_shops" ADD COLUMN IF NOT EXISTS "restaurant_name" varchar(160);
--> statement-breakpoint
ALTER TABLE "store_shops" ADD COLUMN IF NOT EXISTS "restaurant_pro_id" uuid REFERENCES "pro_profiles"("id") ON DELETE SET NULL;
