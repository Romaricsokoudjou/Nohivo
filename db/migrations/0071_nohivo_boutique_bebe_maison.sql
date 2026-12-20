-- Boutique et STORE : layette, literie, peluches (Romaric, 2026-12-20 : « Ajoute aussi la layette, literie, Peluche dans les
-- bannières », « Ajoute peluche dans l'inscription de store »). Ajouts seulement.
INSERT INTO "store_sectors" ("code", "name_fr", "name_en", "adult", "restaurant", "sort_order") VALUES
('plush', 'Peluches', 'Plush toys', false, false, 26)
ON CONFLICT ("code") DO NOTHING;
--> statement-breakpoint
INSERT INTO "store_categories" ("code", "parent_code", "kind", "name_fr", "name_en", "photo", "sort_order") VALUES
('layette', NULL, 'fashion', 'Layette', 'Baby clothes', 'photo-1560506840-ec148e82a604', 17),
('bedding', NULL, 'fashion', 'Literie', 'Bedding', 'photo-1560185128-e173042f79dd', 18),
('plush', NULL, 'fashion', 'Peluches', 'Plush toys', 'photo-1556012018-50c5c0da73bf', 19)
ON CONFLICT ("code") DO NOTHING;
