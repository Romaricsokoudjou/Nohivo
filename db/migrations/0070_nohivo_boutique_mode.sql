-- Boutique: handbags and shoes (Romaric, 2026-12-20 : « sac à main femme, homme, enfant », « chaussures homme et femme »).
-- A new kind of technical sheet, "fashion" (material; colour and size are chosen per variant), and six categories.
-- The kind check is widened only: every existing row keeps its kind. No data is changed or removed.
ALTER TABLE "store_categories" DROP CONSTRAINT IF EXISTS "store_categories_kind_ck";
--> statement-breakpoint
ALTER TABLE "store_categories" ADD CONSTRAINT "store_categories_kind_ck" CHECK ("kind" IN ('phone', 'tablet', 'computer', 'accessory', 'fashion'));
--> statement-breakpoint
INSERT INTO "store_categories" ("code", "parent_code", "kind", "name_fr", "name_en", "photo", "sort_order") VALUES
('handbags', NULL, 'fashion', 'Sacs à main', 'Handbags', 'photo-1605733513597-a8f8341084e6', 15),
('shoes', NULL, 'fashion', 'Chaussures', 'Shoes', 'photo-1614253429340-98120bd6d753', 16)
ON CONFLICT ("code") DO NOTHING;
--> statement-breakpoint
INSERT INTO "store_categories" ("code", "parent_code", "kind", "name_fr", "name_en", "photo", "sort_order") VALUES
('handbags-women', 'handbags', 'fashion', 'Sacs à main femme', 'Women''s handbags', 'photo-1681747685985-a401c271156c', 1),
('handbags-men', 'handbags', 'fashion', 'Sacs homme', 'Men''s bags', 'photo-1473188588951-666fce8e7c68', 2),
('handbags-kids', 'handbags', 'fashion', 'Sacs enfant', 'Kids'' bags', 'photo-1774977867285-3c55012e1a56', 3),
('shoes-women', 'shoes', 'fashion', 'Chaussures femme', 'Women''s shoes', 'photo-1535043934128-cf0b28d52f95', 1),
('shoes-men', 'shoes', 'fashion', 'Chaussures homme', 'Men''s shoes', 'photo-1616406432452-07bc5938759d', 2),
('shoes-kids', 'shoes', 'fashion', 'Chaussures enfant', 'Kids'' shoes', 'photo-1584564515943-b54cbb61836b', 3)
ON CONFLICT ("code") DO NOTHING;
