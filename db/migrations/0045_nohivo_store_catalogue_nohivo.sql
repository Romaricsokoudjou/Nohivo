-- Catalogue NOHIVO STORE publié par NOHIVO : boutique NOHIVO et premiers produits.
-- Prix alignés sur les prix affichés par glotelho.cm le 13 décembre 2026 (FCFA). Photos : Unsplash (photos de la gamme).
-- Ajouts seulement. La boutique NOHIVO appartient au premier super administrateur ; rien n'est ajouté s'il n'y en a pas.
INSERT INTO "store_shops" ("owner_id", "status", "trade_name", "company_name", "slug", "city", "country_code", "commission_bp", "is_house", "activated_at", "description")
SELECT u.id, 'active', 'NOHIVO', 'NOHIVO', 'nohivo', 'Douala', 'CM', 1000, true, now(), 'Produits neufs publiés par NOHIVO, livrés par NOHIVO.'
FROM users u WHERE u.admin_role_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM store_shops WHERE is_house)
ORDER BY u.created_at LIMIT 1;
--> statement-breakpoint
WITH h AS (SELECT id FROM store_shops WHERE is_house LIMIT 1),
p AS (INSERT INTO "store_products" ("shop_id", "category_code", "subcategory_code", "brand_code", "name", "model", "description", "currency_code",
  "warranty_months", "warranty_type", "warranty_provider", "warranty_terms", "return_days", "return_policy", "delivery_days_min", "delivery_days_max",
  "new_confirmed", "status", "submitted_at", "reviewed_at", "published_at")
  SELECT h.id, 'iphone', 'iphone-pro', 'apple', 'iPhone 18 Pro Max', 'iPhone 18 Pro Max', 'Écran 6,9 pouces, puce Apple A20 Pro, 12 Go de RAM, triple caméra 48 MP, batterie 5391 mAh. Nano-SIM et eSIM.', 'XAF', 12, 'manufacturer', 'Apple', 'Garantie constructeur Apple de 12 mois à compter de la livraison. Produit neuf, scellé.', 0,
    'Produit neuf livré scellé. Le client vérifie le produit à la remise ; la garantie constructeur s''applique ensuite.', 0, 1, true, 'approved', now(), now(), now()
  FROM h WHERE NOT EXISTS (SELECT 1 FROM store_products x WHERE x.shop_id = h.id AND x.name = 'iPhone 18 Pro Max') RETURNING id),
v AS (INSERT INTO "store_product_variants" ("product_id", "storage", "ram", "config", "price_minor", "stock_on_hand")
  SELECT p.id, t.storage, t.ram, t.config, t.price, 999 FROM p, (VALUES ('256GB', '12GB', NULL, 1150000), ('512GB', '12GB', NULL, 1299500), ('1TB', '12GB', NULL, 1675000)) AS t(storage, ram, config, price) RETURNING id)
INSERT INTO "store_product_photos" ("product_id", "object_key", "sort_order")
SELECT p.id, t.k, t.o FROM p, (VALUES ('unsplash:photo-1764746218363-6cb017fcd926', 0), ('unsplash:photo-1758327059164-396c3602b8f5', 1)) AS t(k, o);
--> statement-breakpoint
WITH h AS (SELECT id FROM store_shops WHERE is_house LIMIT 1),
p AS (INSERT INTO "store_products" ("shop_id", "category_code", "subcategory_code", "brand_code", "name", "model", "description", "currency_code",
  "warranty_months", "warranty_type", "warranty_provider", "warranty_terms", "return_days", "return_policy", "delivery_days_min", "delivery_days_max",
  "new_confirmed", "status", "submitted_at", "reviewed_at", "published_at")
  SELECT h.id, 'iphone', 'iphone-pro', 'apple', 'iPhone 18 Pro', 'iPhone 18 Pro', 'Écran 6,3 pouces, puce Apple A20 Pro, 12 Go de RAM, triple caméra 48 MP, batterie 4056 mAh. Nano-SIM et eSIM.', 'XAF', 12, 'manufacturer', 'Apple', 'Garantie constructeur Apple de 12 mois à compter de la livraison. Produit neuf, scellé.', 0,
    'Produit neuf livré scellé. Le client vérifie le produit à la remise ; la garantie constructeur s''applique ensuite.', 0, 1, true, 'approved', now(), now(), now()
  FROM h WHERE NOT EXISTS (SELECT 1 FROM store_products x WHERE x.shop_id = h.id AND x.name = 'iPhone 18 Pro') RETURNING id),
v AS (INSERT INTO "store_product_variants" ("product_id", "storage", "ram", "config", "price_minor", "stock_on_hand")
  SELECT p.id, t.storage, t.ram, t.config, t.price, 999 FROM p, (VALUES ('256GB', '12GB', NULL, 1100000), ('512GB', '12GB', NULL, 1199500), ('1TB', '12GB', NULL, 1550000)) AS t(storage, ram, config, price) RETURNING id)
INSERT INTO "store_product_photos" ("product_id", "object_key", "sort_order")
SELECT p.id, t.k, t.o FROM p, (VALUES ('unsplash:photo-1758327059164-396c3602b8f5', 0), ('unsplash:photo-1764746218363-6cb017fcd926', 1)) AS t(k, o);
--> statement-breakpoint
WITH h AS (SELECT id FROM store_shops WHERE is_house LIMIT 1),
p AS (INSERT INTO "store_products" ("shop_id", "category_code", "subcategory_code", "brand_code", "name", "model", "description", "currency_code",
  "warranty_months", "warranty_type", "warranty_provider", "warranty_terms", "return_days", "return_policy", "delivery_days_min", "delivery_days_max",
  "new_confirmed", "status", "submitted_at", "reviewed_at", "published_at")
  SELECT h.id, 'iphone', 'iphone-pro', 'apple', 'iPhone 17 Pro Max', 'iPhone 17 Pro Max', 'Écran 6,9 pouces, puce Apple A19 Pro, 12 Go de RAM, triple caméra 48 MP. 1 SIM physique et eSIM.', 'XAF', 12, 'manufacturer', 'Apple', 'Garantie constructeur Apple de 12 mois à compter de la livraison. Produit neuf, scellé.', 0,
    'Produit neuf livré scellé. Le client vérifie le produit à la remise ; la garantie constructeur s''applique ensuite.', 0, 1, true, 'approved', now(), now(), now()
  FROM h WHERE NOT EXISTS (SELECT 1 FROM store_products x WHERE x.shop_id = h.id AND x.name = 'iPhone 17 Pro Max') RETURNING id),
v AS (INSERT INTO "store_product_variants" ("product_id", "storage", "ram", "config", "price_minor", "stock_on_hand")
  SELECT p.id, t.storage, t.ram, t.config, t.price, 999 FROM p, (VALUES ('256GB', '12GB', NULL, 1050000), ('512GB', '12GB', NULL, 1135000), ('1TB', '12GB', NULL, 1295000)) AS t(storage, ram, config, price) RETURNING id)
INSERT INTO "store_product_photos" ("product_id", "object_key", "sort_order")
SELECT p.id, t.k, t.o FROM p, (VALUES ('unsplash:photo-1764746218363-6cb017fcd926', 0), ('unsplash:photo-1758327059164-396c3602b8f5', 1)) AS t(k, o);
--> statement-breakpoint
WITH h AS (SELECT id FROM store_shops WHERE is_house LIMIT 1),
p AS (INSERT INTO "store_products" ("shop_id", "category_code", "subcategory_code", "brand_code", "name", "model", "description", "currency_code",
  "warranty_months", "warranty_type", "warranty_provider", "warranty_terms", "return_days", "return_policy", "delivery_days_min", "delivery_days_max",
  "new_confirmed", "status", "submitted_at", "reviewed_at", "published_at")
  SELECT h.id, 'iphone', 'iphone-pro', 'apple', 'iPhone 17 Pro', 'iPhone 17 Pro', 'Écran 6,3 pouces, puce Apple A19 Pro, 12 Go de RAM, triple caméra 48 MP, batterie 4252 mAh.', 'XAF', 12, 'manufacturer', 'Apple', 'Garantie constructeur Apple de 12 mois à compter de la livraison. Produit neuf, scellé.', 0,
    'Produit neuf livré scellé. Le client vérifie le produit à la remise ; la garantie constructeur s''applique ensuite.', 0, 1, true, 'approved', now(), now(), now()
  FROM h WHERE NOT EXISTS (SELECT 1 FROM store_products x WHERE x.shop_id = h.id AND x.name = 'iPhone 17 Pro') RETURNING id),
v AS (INSERT INTO "store_product_variants" ("product_id", "storage", "ram", "config", "price_minor", "stock_on_hand")
  SELECT p.id, t.storage, t.ram, t.config, t.price, 999 FROM p, (VALUES ('256GB', '12GB', NULL, 925000)) AS t(storage, ram, config, price) RETURNING id)
INSERT INTO "store_product_photos" ("product_id", "object_key", "sort_order")
SELECT p.id, t.k, t.o FROM p, (VALUES ('unsplash:photo-1758327059164-396c3602b8f5', 0), ('unsplash:photo-1764746218363-6cb017fcd926', 1)) AS t(k, o);
--> statement-breakpoint
WITH h AS (SELECT id FROM store_shops WHERE is_house LIMIT 1),
p AS (INSERT INTO "store_products" ("shop_id", "category_code", "subcategory_code", "brand_code", "name", "model", "description", "currency_code",
  "warranty_months", "warranty_type", "warranty_provider", "warranty_terms", "return_days", "return_policy", "delivery_days_min", "delivery_days_max",
  "new_confirmed", "status", "submitted_at", "reviewed_at", "published_at")
  SELECT h.id, 'iphone', 'iphone-standard', 'apple', 'iPhone Air', 'iPhone Air', 'Écran 6,5 pouces, puce Apple A19 Pro, 12 Go de RAM, caméra 48 MP, double eSIM. Le plus fin des iPhone.', 'XAF', 12, 'manufacturer', 'Apple', 'Garantie constructeur Apple de 12 mois à compter de la livraison. Produit neuf, scellé.', 0,
    'Produit neuf livré scellé. Le client vérifie le produit à la remise ; la garantie constructeur s''applique ensuite.', 0, 1, true, 'approved', now(), now(), now()
  FROM h WHERE NOT EXISTS (SELECT 1 FROM store_products x WHERE x.shop_id = h.id AND x.name = 'iPhone Air') RETURNING id),
v AS (INSERT INTO "store_product_variants" ("product_id", "storage", "ram", "config", "price_minor", "stock_on_hand")
  SELECT p.id, t.storage, t.ram, t.config, t.price, 999 FROM p, (VALUES ('256GB', '12GB', NULL, 800000), ('1TB', '12GB', NULL, 1040000)) AS t(storage, ram, config, price) RETURNING id)
INSERT INTO "store_product_photos" ("product_id", "object_key", "sort_order")
SELECT p.id, t.k, t.o FROM p, (VALUES ('unsplash:photo-1759588073186-1d4ac7e33623', 0)) AS t(k, o);
--> statement-breakpoint
WITH h AS (SELECT id FROM store_shops WHERE is_house LIMIT 1),
p AS (INSERT INTO "store_products" ("shop_id", "category_code", "subcategory_code", "brand_code", "name", "model", "description", "currency_code",
  "warranty_months", "warranty_type", "warranty_provider", "warranty_terms", "return_days", "return_policy", "delivery_days_min", "delivery_days_max",
  "new_confirmed", "status", "submitted_at", "reviewed_at", "published_at")
  SELECT h.id, 'iphone', 'iphone-standard', 'apple', 'iPhone 17', 'iPhone 17', 'Écran 6,3 pouces, 8 Go de RAM, double caméra 48 MP, batterie 3692 mAh. Nano-SIM et eSIM.', 'XAF', 12, 'manufacturer', 'Apple', 'Garantie constructeur Apple de 12 mois à compter de la livraison. Produit neuf, scellé.', 0,
    'Produit neuf livré scellé. Le client vérifie le produit à la remise ; la garantie constructeur s''applique ensuite.', 0, 1, true, 'approved', now(), now(), now()
  FROM h WHERE NOT EXISTS (SELECT 1 FROM store_products x WHERE x.shop_id = h.id AND x.name = 'iPhone 17') RETURNING id),
v AS (INSERT INTO "store_product_variants" ("product_id", "storage", "ram", "config", "price_minor", "stock_on_hand")
  SELECT p.id, t.storage, t.ram, t.config, t.price, 999 FROM p, (VALUES ('256GB', '8GB', NULL, 715000)) AS t(storage, ram, config, price) RETURNING id)
INSERT INTO "store_product_photos" ("product_id", "object_key", "sort_order")
SELECT p.id, t.k, t.o FROM p, (VALUES ('unsplash:photo-1758186473516-c78525d63ceb', 0)) AS t(k, o);
--> statement-breakpoint
WITH h AS (SELECT id FROM store_shops WHERE is_house LIMIT 1),
p AS (INSERT INTO "store_products" ("shop_id", "category_code", "subcategory_code", "brand_code", "name", "model", "description", "currency_code",
  "warranty_months", "warranty_type", "warranty_provider", "warranty_terms", "return_days", "return_policy", "delivery_days_min", "delivery_days_max",
  "new_confirmed", "status", "submitted_at", "reviewed_at", "published_at")
  SELECT h.id, 'iphone', 'iphone-pro', 'apple', 'iPhone 16 Pro Max', 'iPhone 16 Pro Max', 'Écran 6,9 pouces, puce Apple A18 Pro, 8 Go de RAM, triple caméra 48 MP, batterie 5200 mAh.', 'XAF', 12, 'manufacturer', 'Apple', 'Garantie constructeur Apple de 12 mois à compter de la livraison. Produit neuf, scellé.', 0,
    'Produit neuf livré scellé. Le client vérifie le produit à la remise ; la garantie constructeur s''applique ensuite.', 0, 1, true, 'approved', now(), now(), now()
  FROM h WHERE NOT EXISTS (SELECT 1 FROM store_products x WHERE x.shop_id = h.id AND x.name = 'iPhone 16 Pro Max') RETURNING id),
v AS (INSERT INTO "store_product_variants" ("product_id", "storage", "ram", "config", "price_minor", "stock_on_hand")
  SELECT p.id, t.storage, t.ram, t.config, t.price, 999 FROM p, (VALUES ('256GB', '8GB', NULL, 915000)) AS t(storage, ram, config, price) RETURNING id)
INSERT INTO "store_product_photos" ("product_id", "object_key", "sort_order")
SELECT p.id, t.k, t.o FROM p, (VALUES ('unsplash:photo-1726587912121-ea21fcc57ff8', 0)) AS t(k, o);
--> statement-breakpoint
WITH h AS (SELECT id FROM store_shops WHERE is_house LIMIT 1),
p AS (INSERT INTO "store_products" ("shop_id", "category_code", "subcategory_code", "brand_code", "name", "model", "description", "currency_code",
  "warranty_months", "warranty_type", "warranty_provider", "warranty_terms", "return_days", "return_policy", "delivery_days_min", "delivery_days_max",
  "new_confirmed", "status", "submitted_at", "reviewed_at", "published_at")
  SELECT h.id, 'iphone', 'iphone-pro', 'apple', 'iPhone 16 Pro', 'iPhone 16 Pro', 'Écran 6,3 pouces, puce Apple A18 Pro, 8 Go de RAM, triple caméra 48 MP.', 'XAF', 12, 'manufacturer', 'Apple', 'Garantie constructeur Apple de 12 mois à compter de la livraison. Produit neuf, scellé.', 0,
    'Produit neuf livré scellé. Le client vérifie le produit à la remise ; la garantie constructeur s''applique ensuite.', 0, 1, true, 'approved', now(), now(), now()
  FROM h WHERE NOT EXISTS (SELECT 1 FROM store_products x WHERE x.shop_id = h.id AND x.name = 'iPhone 16 Pro') RETURNING id),
v AS (INSERT INTO "store_product_variants" ("product_id", "storage", "ram", "config", "price_minor", "stock_on_hand")
  SELECT p.id, t.storage, t.ram, t.config, t.price, 999 FROM p, (VALUES ('128GB', '8GB', NULL, 745000)) AS t(storage, ram, config, price) RETURNING id)
INSERT INTO "store_product_photos" ("product_id", "object_key", "sort_order")
SELECT p.id, t.k, t.o FROM p, (VALUES ('unsplash:photo-1726587912121-ea21fcc57ff8', 0)) AS t(k, o);
--> statement-breakpoint
WITH h AS (SELECT id FROM store_shops WHERE is_house LIMIT 1),
p AS (INSERT INTO "store_products" ("shop_id", "category_code", "subcategory_code", "brand_code", "name", "model", "description", "currency_code",
  "warranty_months", "warranty_type", "warranty_provider", "warranty_terms", "return_days", "return_policy", "delivery_days_min", "delivery_days_max",
  "new_confirmed", "status", "submitted_at", "reviewed_at", "published_at")
  SELECT h.id, 'iphone', 'iphone-standard', 'apple', 'iPhone 16 Plus', 'iPhone 16 Plus', 'Écran 6,7 pouces, puce Apple A18, 8 Go de RAM, double caméra 48 MP, batterie 4674 mAh.', 'XAF', 12, 'manufacturer', 'Apple', 'Garantie constructeur Apple de 12 mois à compter de la livraison. Produit neuf, scellé.', 0,
    'Produit neuf livré scellé. Le client vérifie le produit à la remise ; la garantie constructeur s''applique ensuite.', 0, 1, true, 'approved', now(), now(), now()
  FROM h WHERE NOT EXISTS (SELECT 1 FROM store_products x WHERE x.shop_id = h.id AND x.name = 'iPhone 16 Plus') RETURNING id),
v AS (INSERT INTO "store_product_variants" ("product_id", "storage", "ram", "config", "price_minor", "stock_on_hand")
  SELECT p.id, t.storage, t.ram, t.config, t.price, 999 FROM p, (VALUES ('128GB', '8GB', NULL, 610000), ('256GB', '8GB', NULL, 685000)) AS t(storage, ram, config, price) RETURNING id)
INSERT INTO "store_product_photos" ("product_id", "object_key", "sort_order")
SELECT p.id, t.k, t.o FROM p, (VALUES ('unsplash:photo-1726587912121-ea21fcc57ff8', 0)) AS t(k, o);
--> statement-breakpoint
WITH h AS (SELECT id FROM store_shops WHERE is_house LIMIT 1),
p AS (INSERT INTO "store_products" ("shop_id", "category_code", "subcategory_code", "brand_code", "name", "model", "description", "currency_code",
  "warranty_months", "warranty_type", "warranty_provider", "warranty_terms", "return_days", "return_policy", "delivery_days_min", "delivery_days_max",
  "new_confirmed", "status", "submitted_at", "reviewed_at", "published_at")
  SELECT h.id, 'iphone', 'iphone-standard', 'apple', 'iPhone 16', 'iPhone 16', 'Écran 6,1 pouces, puce Apple A18, 8 Go de RAM, double caméra 48 MP.', 'XAF', 12, 'manufacturer', 'Apple', 'Garantie constructeur Apple de 12 mois à compter de la livraison. Produit neuf, scellé.', 0,
    'Produit neuf livré scellé. Le client vérifie le produit à la remise ; la garantie constructeur s''applique ensuite.', 0, 1, true, 'approved', now(), now(), now()
  FROM h WHERE NOT EXISTS (SELECT 1 FROM store_products x WHERE x.shop_id = h.id AND x.name = 'iPhone 16') RETURNING id),
v AS (INSERT INTO "store_product_variants" ("product_id", "storage", "ram", "config", "price_minor", "stock_on_hand")
  SELECT p.id, t.storage, t.ram, t.config, t.price, 999 FROM p, (VALUES ('128GB', '8GB', NULL, 590000)) AS t(storage, ram, config, price) RETURNING id)
INSERT INTO "store_product_photos" ("product_id", "object_key", "sort_order")
SELECT p.id, t.k, t.o FROM p, (VALUES ('unsplash:photo-1726587912121-ea21fcc57ff8', 0)) AS t(k, o);
--> statement-breakpoint
WITH h AS (SELECT id FROM store_shops WHERE is_house LIMIT 1),
p AS (INSERT INTO "store_products" ("shop_id", "category_code", "subcategory_code", "brand_code", "name", "model", "description", "currency_code",
  "warranty_months", "warranty_type", "warranty_provider", "warranty_terms", "return_days", "return_policy", "delivery_days_min", "delivery_days_max",
  "new_confirmed", "status", "submitted_at", "reviewed_at", "published_at")
  SELECT h.id, 'iphone', 'iphone-se', 'apple', 'iPhone 16e', 'iPhone 16e', 'Écran 6,1 pouces OLED, puce Apple A18, 8 Go de RAM, caméra 48 MP, 5G, batterie 4005 mAh.', 'XAF', 12, 'manufacturer', 'Apple', 'Garantie constructeur Apple de 12 mois à compter de la livraison. Produit neuf, scellé.', 0,
    'Produit neuf livré scellé. Le client vérifie le produit à la remise ; la garantie constructeur s''applique ensuite.', 0, 1, true, 'approved', now(), now(), now()
  FROM h WHERE NOT EXISTS (SELECT 1 FROM store_products x WHERE x.shop_id = h.id AND x.name = 'iPhone 16e') RETURNING id),
v AS (INSERT INTO "store_product_variants" ("product_id", "storage", "ram", "config", "price_minor", "stock_on_hand")
  SELECT p.id, t.storage, t.ram, t.config, t.price, 999 FROM p, (VALUES ('128GB', '8GB', NULL, 429990)) AS t(storage, ram, config, price) RETURNING id)
INSERT INTO "store_product_photos" ("product_id", "object_key", "sort_order")
SELECT p.id, t.k, t.o FROM p, (VALUES ('unsplash:photo-1726587912121-ea21fcc57ff8', 0)) AS t(k, o);
--> statement-breakpoint
WITH h AS (SELECT id FROM store_shops WHERE is_house LIMIT 1),
p AS (INSERT INTO "store_products" ("shop_id", "category_code", "subcategory_code", "brand_code", "name", "model", "description", "currency_code",
  "warranty_months", "warranty_type", "warranty_provider", "warranty_terms", "return_days", "return_policy", "delivery_days_min", "delivery_days_max",
  "new_confirmed", "status", "submitted_at", "reviewed_at", "published_at")
  SELECT h.id, 'samsung', 'samsung-s', 'samsung', 'Samsung Galaxy S26 Ultra', 'Galaxy S26 Ultra', 'Le plus haut de gamme des Galaxy S : grand écran, S Pen intégré, caméra 200 MP, Galaxy AI.', 'XAF', 12, 'manufacturer', 'Samsung', 'Garantie constructeur Samsung de 12 mois à compter de la livraison. Produit neuf, scellé.', 0,
    'Produit neuf livré scellé. Le client vérifie le produit à la remise ; la garantie constructeur s''applique ensuite.', 0, 1, true, 'approved', now(), now(), now()
  FROM h WHERE NOT EXISTS (SELECT 1 FROM store_products x WHERE x.shop_id = h.id AND x.name = 'Samsung Galaxy S26 Ultra') RETURNING id),
v AS (INSERT INTO "store_product_variants" ("product_id", "storage", "ram", "config", "price_minor", "stock_on_hand")
  SELECT p.id, t.storage, t.ram, t.config, t.price, 999 FROM p, (VALUES ('256GB', NULL, NULL, 795000), ('512GB', NULL, NULL, 899990), ('1TB', NULL, NULL, 1145000)) AS t(storage, ram, config, price) RETURNING id)
INSERT INTO "store_product_photos" ("product_id", "object_key", "sort_order")
SELECT p.id, t.k, t.o FROM p, (VALUES ('unsplash:photo-1778577528649-7fa38128332a', 0), ('unsplash:photo-1738830234395-a351829a1c7b', 1)) AS t(k, o);
--> statement-breakpoint
WITH h AS (SELECT id FROM store_shops WHERE is_house LIMIT 1),
p AS (INSERT INTO "store_products" ("shop_id", "category_code", "subcategory_code", "brand_code", "name", "model", "description", "currency_code",
  "warranty_months", "warranty_type", "warranty_provider", "warranty_terms", "return_days", "return_policy", "delivery_days_min", "delivery_days_max",
  "new_confirmed", "status", "submitted_at", "reviewed_at", "published_at")
  SELECT h.id, 'samsung', 'samsung-s', 'samsung', 'Samsung Galaxy S26+', 'Galaxy S26+', 'Grand écran, 12 Go de RAM, triple caméra, charge rapide.', 'XAF', 12, 'manufacturer', 'Samsung', 'Garantie constructeur Samsung de 12 mois à compter de la livraison. Produit neuf, scellé.', 0,
    'Produit neuf livré scellé. Le client vérifie le produit à la remise ; la garantie constructeur s''applique ensuite.', 0, 1, true, 'approved', now(), now(), now()
  FROM h WHERE NOT EXISTS (SELECT 1 FROM store_products x WHERE x.shop_id = h.id AND x.name = 'Samsung Galaxy S26+') RETURNING id),
v AS (INSERT INTO "store_product_variants" ("product_id", "storage", "ram", "config", "price_minor", "stock_on_hand")
  SELECT p.id, t.storage, t.ram, t.config, t.price, 999 FROM p, (VALUES ('256GB', NULL, NULL, 650000), ('512GB', NULL, NULL, 775000)) AS t(storage, ram, config, price) RETURNING id)
INSERT INTO "store_product_photos" ("product_id", "object_key", "sort_order")
SELECT p.id, t.k, t.o FROM p, (VALUES ('unsplash:photo-1778577528649-7fa38128332a', 0)) AS t(k, o);
--> statement-breakpoint
WITH h AS (SELECT id FROM store_shops WHERE is_house LIMIT 1),
p AS (INSERT INTO "store_products" ("shop_id", "category_code", "subcategory_code", "brand_code", "name", "model", "description", "currency_code",
  "warranty_months", "warranty_type", "warranty_provider", "warranty_terms", "return_days", "return_policy", "delivery_days_min", "delivery_days_max",
  "new_confirmed", "status", "submitted_at", "reviewed_at", "published_at")
  SELECT h.id, 'samsung', 'samsung-s', 'samsung', 'Samsung Galaxy S26', 'Galaxy S26', 'Format compact, 12 Go de RAM, triple caméra, Galaxy AI.', 'XAF', 12, 'manufacturer', 'Samsung', 'Garantie constructeur Samsung de 12 mois à compter de la livraison. Produit neuf, scellé.', 0,
    'Produit neuf livré scellé. Le client vérifie le produit à la remise ; la garantie constructeur s''applique ensuite.', 0, 1, true, 'approved', now(), now(), now()
  FROM h WHERE NOT EXISTS (SELECT 1 FROM store_products x WHERE x.shop_id = h.id AND x.name = 'Samsung Galaxy S26') RETURNING id),
v AS (INSERT INTO "store_product_variants" ("product_id", "storage", "ram", "config", "price_minor", "stock_on_hand")
  SELECT p.id, t.storage, t.ram, t.config, t.price, 999 FROM p, (VALUES ('256GB', NULL, NULL, 555000)) AS t(storage, ram, config, price) RETURNING id)
INSERT INTO "store_product_photos" ("product_id", "object_key", "sort_order")
SELECT p.id, t.k, t.o FROM p, (VALUES ('unsplash:photo-1778577528649-7fa38128332a', 0)) AS t(k, o);
--> statement-breakpoint
WITH h AS (SELECT id FROM store_shops WHERE is_house LIMIT 1),
p AS (INSERT INTO "store_products" ("shop_id", "category_code", "subcategory_code", "brand_code", "name", "model", "description", "currency_code",
  "warranty_months", "warranty_type", "warranty_provider", "warranty_terms", "return_days", "return_policy", "delivery_days_min", "delivery_days_max",
  "new_confirmed", "status", "submitted_at", "reviewed_at", "published_at")
  SELECT h.id, 'samsung', 'samsung-s', 'samsung', 'Samsung Galaxy S25 Ultra', 'Galaxy S25 Ultra', 'Écran 6,9 pouces, 12 Go de RAM, caméra 200 MP + 50 MP + 50 MP + 10 MP, batterie 5000 mAh, S Pen.', 'XAF', 12, 'manufacturer', 'Samsung', 'Garantie constructeur Samsung de 12 mois à compter de la livraison. Produit neuf, scellé.', 0,
    'Produit neuf livré scellé. Le client vérifie le produit à la remise ; la garantie constructeur s''applique ensuite.', 0, 1, true, 'approved', now(), now(), now()
  FROM h WHERE NOT EXISTS (SELECT 1 FROM store_products x WHERE x.shop_id = h.id AND x.name = 'Samsung Galaxy S25 Ultra') RETURNING id),
v AS (INSERT INTO "store_product_variants" ("product_id", "storage", "ram", "config", "price_minor", "stock_on_hand")
  SELECT p.id, t.storage, t.ram, t.config, t.price, 999 FROM p, (VALUES ('256GB', '12GB', NULL, 695000), ('512GB', '12GB', NULL, 769990)) AS t(storage, ram, config, price) RETURNING id)
INSERT INTO "store_product_photos" ("product_id", "object_key", "sort_order")
SELECT p.id, t.k, t.o FROM p, (VALUES ('unsplash:photo-1738830234395-a351829a1c7b', 0), ('unsplash:photo-1777013211447-c71925661450', 1)) AS t(k, o);
--> statement-breakpoint
WITH h AS (SELECT id FROM store_shops WHERE is_house LIMIT 1),
p AS (INSERT INTO "store_products" ("shop_id", "category_code", "subcategory_code", "brand_code", "name", "model", "description", "currency_code",
  "warranty_months", "warranty_type", "warranty_provider", "warranty_terms", "return_days", "return_policy", "delivery_days_min", "delivery_days_max",
  "new_confirmed", "status", "submitted_at", "reviewed_at", "published_at")
  SELECT h.id, 'samsung', 'samsung-s', 'samsung', 'Samsung Galaxy S25 Edge', 'Galaxy S25 Edge', 'Écran 6,7 pouces, 12 Go de RAM, caméra 200 MP, très fin. 2 nano-SIM et eSIM.', 'XAF', 12, 'manufacturer', 'Samsung', 'Garantie constructeur Samsung de 12 mois à compter de la livraison. Produit neuf, scellé.', 0,
    'Produit neuf livré scellé. Le client vérifie le produit à la remise ; la garantie constructeur s''applique ensuite.', 0, 1, true, 'approved', now(), now(), now()
  FROM h WHERE NOT EXISTS (SELECT 1 FROM store_products x WHERE x.shop_id = h.id AND x.name = 'Samsung Galaxy S25 Edge') RETURNING id),
v AS (INSERT INTO "store_product_variants" ("product_id", "storage", "ram", "config", "price_minor", "stock_on_hand")
  SELECT p.id, t.storage, t.ram, t.config, t.price, 999 FROM p, (VALUES ('256GB', '12GB', NULL, 599500)) AS t(storage, ram, config, price) RETURNING id)
INSERT INTO "store_product_photos" ("product_id", "object_key", "sort_order")
SELECT p.id, t.k, t.o FROM p, (VALUES ('unsplash:photo-1738830251513-a7bfef4b53c6', 0)) AS t(k, o);
--> statement-breakpoint
WITH h AS (SELECT id FROM store_shops WHERE is_house LIMIT 1),
p AS (INSERT INTO "store_products" ("shop_id", "category_code", "subcategory_code", "brand_code", "name", "model", "description", "currency_code",
  "warranty_months", "warranty_type", "warranty_provider", "warranty_terms", "return_days", "return_policy", "delivery_days_min", "delivery_days_max",
  "new_confirmed", "status", "submitted_at", "reviewed_at", "published_at")
  SELECT h.id, 'samsung', 'samsung-s', 'samsung', 'Samsung Galaxy S25 FE', 'Galaxy S25 FE', 'Galaxy S au meilleur prix : grand écran, triple caméra, Galaxy AI.', 'XAF', 12, 'manufacturer', 'Samsung', 'Garantie constructeur Samsung de 12 mois à compter de la livraison. Produit neuf, scellé.', 0,
    'Produit neuf livré scellé. Le client vérifie le produit à la remise ; la garantie constructeur s''applique ensuite.', 0, 1, true, 'approved', now(), now(), now()
  FROM h WHERE NOT EXISTS (SELECT 1 FROM store_products x WHERE x.shop_id = h.id AND x.name = 'Samsung Galaxy S25 FE') RETURNING id),
v AS (INSERT INTO "store_product_variants" ("product_id", "storage", "ram", "config", "price_minor", "stock_on_hand")
  SELECT p.id, t.storage, t.ram, t.config, t.price, 999 FROM p, (VALUES ('256GB', NULL, NULL, 475000)) AS t(storage, ram, config, price) RETURNING id)
INSERT INTO "store_product_photos" ("product_id", "object_key", "sort_order")
SELECT p.id, t.k, t.o FROM p, (VALUES ('unsplash:photo-1738830251513-a7bfef4b53c6', 0)) AS t(k, o);
--> statement-breakpoint
WITH h AS (SELECT id FROM store_shops WHERE is_house LIMIT 1),
p AS (INSERT INTO "store_products" ("shop_id", "category_code", "subcategory_code", "brand_code", "name", "model", "description", "currency_code",
  "warranty_months", "warranty_type", "warranty_provider", "warranty_terms", "return_days", "return_policy", "delivery_days_min", "delivery_days_max",
  "new_confirmed", "status", "submitted_at", "reviewed_at", "published_at")
  SELECT h.id, 'samsung', 'samsung-z', 'samsung', 'Samsung Galaxy Z Fold8 Ultra', 'Galaxy Z Fold8 Ultra', 'Écran pliable 8 pouces 120 Hz, caméra 200 MP + 50 MP + 10 MP, batterie 5000 mAh.', 'XAF', 12, 'manufacturer', 'Samsung', 'Garantie constructeur Samsung de 12 mois à compter de la livraison. Produit neuf, scellé.', 0,
    'Produit neuf livré scellé. Le client vérifie le produit à la remise ; la garantie constructeur s''applique ensuite.', 0, 1, true, 'approved', now(), now(), now()
  FROM h WHERE NOT EXISTS (SELECT 1 FROM store_products x WHERE x.shop_id = h.id AND x.name = 'Samsung Galaxy Z Fold8 Ultra') RETURNING id),
v AS (INSERT INTO "store_product_variants" ("product_id", "storage", "ram", "config", "price_minor", "stock_on_hand")
  SELECT p.id, t.storage, t.ram, t.config, t.price, 999 FROM p, (VALUES ('256GB', '12GB', NULL, 1245000), ('512GB', '12GB', NULL, 1350000), ('1TB', '16GB', NULL, 1560000)) AS t(storage, ram, config, price) RETURNING id)
INSERT INTO "store_product_photos" ("product_id", "object_key", "sort_order")
SELECT p.id, t.k, t.o FROM p, (VALUES ('unsplash:photo-1724323184361-539f7d8b3b01', 0), ('unsplash:photo-1724323192353-f80f38e91b9d', 1)) AS t(k, o);
--> statement-breakpoint
WITH h AS (SELECT id FROM store_shops WHERE is_house LIMIT 1),
p AS (INSERT INTO "store_products" ("shop_id", "category_code", "subcategory_code", "brand_code", "name", "model", "description", "currency_code",
  "warranty_months", "warranty_type", "warranty_provider", "warranty_terms", "return_days", "return_policy", "delivery_days_min", "delivery_days_max",
  "new_confirmed", "status", "submitted_at", "reviewed_at", "published_at")
  SELECT h.id, 'samsung', 'samsung-z', 'samsung', 'Samsung Galaxy Z Fold8', 'Galaxy Z Fold8', 'Écran pliable 7,6 pouces 120 Hz, triple caméra 50 MP, batterie 4600 mAh.', 'XAF', 12, 'manufacturer', 'Samsung', 'Garantie constructeur Samsung de 12 mois à compter de la livraison. Produit neuf, scellé.', 0,
    'Produit neuf livré scellé. Le client vérifie le produit à la remise ; la garantie constructeur s''applique ensuite.', 0, 1, true, 'approved', now(), now(), now()
  FROM h WHERE NOT EXISTS (SELECT 1 FROM store_products x WHERE x.shop_id = h.id AND x.name = 'Samsung Galaxy Z Fold8') RETURNING id),
v AS (INSERT INTO "store_product_variants" ("product_id", "storage", "ram", "config", "price_minor", "stock_on_hand")
  SELECT p.id, t.storage, t.ram, t.config, t.price, 999 FROM p, (VALUES ('256GB', '12GB', NULL, 1135000), ('512GB', '12GB', NULL, 1240000), ('1TB', '16GB', NULL, 1350000)) AS t(storage, ram, config, price) RETURNING id)
INSERT INTO "store_product_photos" ("product_id", "object_key", "sort_order")
SELECT p.id, t.k, t.o FROM p, (VALUES ('unsplash:photo-1724323192353-f80f38e91b9d', 0), ('unsplash:photo-1724323184361-539f7d8b3b01', 1)) AS t(k, o);
--> statement-breakpoint
WITH h AS (SELECT id FROM store_shops WHERE is_house LIMIT 1),
p AS (INSERT INTO "store_products" ("shop_id", "category_code", "subcategory_code", "brand_code", "name", "model", "description", "currency_code",
  "warranty_months", "warranty_type", "warranty_provider", "warranty_terms", "return_days", "return_policy", "delivery_days_min", "delivery_days_max",
  "new_confirmed", "status", "submitted_at", "reviewed_at", "published_at")
  SELECT h.id, 'samsung', 'samsung-z', 'samsung', 'Samsung Galaxy Z Fold7', 'Galaxy Z Fold7', 'Écran pliable 8 pouces et écran extérieur 6,5 pouces, caméra 200 MP, batterie 4400 mAh.', 'XAF', 12, 'manufacturer', 'Samsung', 'Garantie constructeur Samsung de 12 mois à compter de la livraison. Produit neuf, scellé.', 0,
    'Produit neuf livré scellé. Le client vérifie le produit à la remise ; la garantie constructeur s''applique ensuite.', 0, 1, true, 'approved', now(), now(), now()
  FROM h WHERE NOT EXISTS (SELECT 1 FROM store_products x WHERE x.shop_id = h.id AND x.name = 'Samsung Galaxy Z Fold7') RETURNING id),
v AS (INSERT INTO "store_product_variants" ("product_id", "storage", "ram", "config", "price_minor", "stock_on_hand")
  SELECT p.id, t.storage, t.ram, t.config, t.price, 999 FROM p, (VALUES ('256GB', '12GB', NULL, 975000), ('512GB', '12GB', NULL, 999500), ('1TB', NULL, NULL, 1330000)) AS t(storage, ram, config, price) RETURNING id)
INSERT INTO "store_product_photos" ("product_id", "object_key", "sort_order")
SELECT p.id, t.k, t.o FROM p, (VALUES ('unsplash:photo-1724323184361-539f7d8b3b01', 0), ('unsplash:photo-1724323192353-f80f38e91b9d', 1)) AS t(k, o);
--> statement-breakpoint
WITH h AS (SELECT id FROM store_shops WHERE is_house LIMIT 1),
p AS (INSERT INTO "store_products" ("shop_id", "category_code", "subcategory_code", "brand_code", "name", "model", "description", "currency_code",
  "warranty_months", "warranty_type", "warranty_provider", "warranty_terms", "return_days", "return_policy", "delivery_days_min", "delivery_days_max",
  "new_confirmed", "status", "submitted_at", "reviewed_at", "published_at")
  SELECT h.id, 'samsung', 'samsung-z', 'samsung', 'Samsung Galaxy Z Flip7', 'Galaxy Z Flip7', 'Smartphone à clapet pliable, grand écran extérieur, Galaxy AI.', 'XAF', 12, 'manufacturer', 'Samsung', 'Garantie constructeur Samsung de 12 mois à compter de la livraison. Produit neuf, scellé.', 0,
    'Produit neuf livré scellé. Le client vérifie le produit à la remise ; la garantie constructeur s''applique ensuite.', 0, 1, true, 'approved', now(), now(), now()
  FROM h WHERE NOT EXISTS (SELECT 1 FROM store_products x WHERE x.shop_id = h.id AND x.name = 'Samsung Galaxy Z Flip7') RETURNING id),
v AS (INSERT INTO "store_product_variants" ("product_id", "storage", "ram", "config", "price_minor", "stock_on_hand")
  SELECT p.id, t.storage, t.ram, t.config, t.price, 999 FROM p, (VALUES ('256GB', NULL, NULL, 740000), ('512GB', NULL, NULL, 815000)) AS t(storage, ram, config, price) RETURNING id)
INSERT INTO "store_product_photos" ("product_id", "object_key", "sort_order")
SELECT p.id, t.k, t.o FROM p, (VALUES ('unsplash:photo-1721864428881-dbabb9ea0017', 0)) AS t(k, o);
--> statement-breakpoint
WITH h AS (SELECT id FROM store_shops WHERE is_house LIMIT 1),
p AS (INSERT INTO "store_products" ("shop_id", "category_code", "subcategory_code", "brand_code", "name", "model", "description", "currency_code",
  "warranty_months", "warranty_type", "warranty_provider", "warranty_terms", "return_days", "return_policy", "delivery_days_min", "delivery_days_max",
  "new_confirmed", "status", "submitted_at", "reviewed_at", "published_at")
  SELECT h.id, 'samsung', 'samsung-a', 'samsung', 'Samsung Galaxy A57 5G', 'Galaxy A57 5G', 'Écran 6,7 pouces, 5G, triple caméra 50 MP, batterie 5000 mAh.', 'XAF', 12, 'manufacturer', 'Samsung', 'Garantie constructeur Samsung de 12 mois à compter de la livraison. Produit neuf, scellé.', 0,
    'Produit neuf livré scellé. Le client vérifie le produit à la remise ; la garantie constructeur s''applique ensuite.', 0, 1, true, 'approved', now(), now(), now()
  FROM h WHERE NOT EXISTS (SELECT 1 FROM store_products x WHERE x.shop_id = h.id AND x.name = 'Samsung Galaxy A57 5G') RETURNING id),
v AS (INSERT INTO "store_product_variants" ("product_id", "storage", "ram", "config", "price_minor", "stock_on_hand")
  SELECT p.id, t.storage, t.ram, t.config, t.price, 999 FROM p, (VALUES ('128GB', NULL, NULL, 270000), ('256GB', NULL, NULL, 299999)) AS t(storage, ram, config, price) RETURNING id)
INSERT INTO "store_product_photos" ("product_id", "object_key", "sort_order")
SELECT p.id, t.k, t.o FROM p, (VALUES ('unsplash:photo-1709744722656-9b850470293f', 0)) AS t(k, o);
--> statement-breakpoint
WITH h AS (SELECT id FROM store_shops WHERE is_house LIMIT 1),
p AS (INSERT INTO "store_products" ("shop_id", "category_code", "subcategory_code", "brand_code", "name", "model", "description", "currency_code",
  "warranty_months", "warranty_type", "warranty_provider", "warranty_terms", "return_days", "return_policy", "delivery_days_min", "delivery_days_max",
  "new_confirmed", "status", "submitted_at", "reviewed_at", "published_at")
  SELECT h.id, 'samsung', 'samsung-a', 'samsung', 'Samsung Galaxy A37 5G', 'Galaxy A37 5G', 'Écran 6,7 pouces, 5G, 8 Go de RAM, caméra 50 MP, batterie 5000 mAh.', 'XAF', 12, 'manufacturer', 'Samsung', 'Garantie constructeur Samsung de 12 mois à compter de la livraison. Produit neuf, scellé.', 0,
    'Produit neuf livré scellé. Le client vérifie le produit à la remise ; la garantie constructeur s''applique ensuite.', 0, 1, true, 'approved', now(), now(), now()
  FROM h WHERE NOT EXISTS (SELECT 1 FROM store_products x WHERE x.shop_id = h.id AND x.name = 'Samsung Galaxy A37 5G') RETURNING id),
v AS (INSERT INTO "store_product_variants" ("product_id", "storage", "ram", "config", "price_minor", "stock_on_hand")
  SELECT p.id, t.storage, t.ram, t.config, t.price, 999 FROM p, (VALUES ('128GB', '8GB', NULL, 219999), ('256GB', '8GB', NULL, 259999)) AS t(storage, ram, config, price) RETURNING id)
INSERT INTO "store_product_photos" ("product_id", "object_key", "sort_order")
SELECT p.id, t.k, t.o FROM p, (VALUES ('unsplash:photo-1709744722656-9b850470293f', 0)) AS t(k, o);
--> statement-breakpoint
WITH h AS (SELECT id FROM store_shops WHERE is_house LIMIT 1),
p AS (INSERT INTO "store_products" ("shop_id", "category_code", "subcategory_code", "brand_code", "name", "model", "description", "currency_code",
  "warranty_months", "warranty_type", "warranty_provider", "warranty_terms", "return_days", "return_policy", "delivery_days_min", "delivery_days_max",
  "new_confirmed", "status", "submitted_at", "reviewed_at", "published_at")
  SELECT h.id, 'samsung', 'samsung-a', 'samsung', 'Samsung Galaxy A27 5G', 'Galaxy A27 5G', 'Écran 6,7 pouces, 5G, 6 Go de RAM, caméra 50 MP, batterie 5000 mAh.', 'XAF', 12, 'manufacturer', 'Samsung', 'Garantie constructeur Samsung de 12 mois à compter de la livraison. Produit neuf, scellé.', 0,
    'Produit neuf livré scellé. Le client vérifie le produit à la remise ; la garantie constructeur s''applique ensuite.', 0, 1, true, 'approved', now(), now(), now()
  FROM h WHERE NOT EXISTS (SELECT 1 FROM store_products x WHERE x.shop_id = h.id AND x.name = 'Samsung Galaxy A27 5G') RETURNING id),
v AS (INSERT INTO "store_product_variants" ("product_id", "storage", "ram", "config", "price_minor", "stock_on_hand")
  SELECT p.id, t.storage, t.ram, t.config, t.price, 999 FROM p, (VALUES ('128GB', '6GB', NULL, 175000)) AS t(storage, ram, config, price) RETURNING id)
INSERT INTO "store_product_photos" ("product_id", "object_key", "sort_order")
SELECT p.id, t.k, t.o FROM p, (VALUES ('unsplash:photo-1709744722656-9b850470293f', 0)) AS t(k, o);
--> statement-breakpoint
WITH h AS (SELECT id FROM store_shops WHERE is_house LIMIT 1),
p AS (INSERT INTO "store_products" ("shop_id", "category_code", "subcategory_code", "brand_code", "name", "model", "description", "currency_code",
  "warranty_months", "warranty_type", "warranty_provider", "warranty_terms", "return_days", "return_policy", "delivery_days_min", "delivery_days_max",
  "new_confirmed", "status", "submitted_at", "reviewed_at", "published_at")
  SELECT h.id, 'samsung', 'samsung-a', 'samsung', 'Samsung Galaxy A17 5G', 'Galaxy A17 5G', 'Écran 6,7 pouces, 5G, caméra 50 MP, batterie 5000 mAh.', 'XAF', 12, 'manufacturer', 'Samsung', 'Garantie constructeur Samsung de 12 mois à compter de la livraison. Produit neuf, scellé.', 0,
    'Produit neuf livré scellé. Le client vérifie le produit à la remise ; la garantie constructeur s''applique ensuite.', 0, 1, true, 'approved', now(), now(), now()
  FROM h WHERE NOT EXISTS (SELECT 1 FROM store_products x WHERE x.shop_id = h.id AND x.name = 'Samsung Galaxy A17 5G') RETURNING id),
v AS (INSERT INTO "store_product_variants" ("product_id", "storage", "ram", "config", "price_minor", "stock_on_hand")
  SELECT p.id, t.storage, t.ram, t.config, t.price, 999 FROM p, (VALUES ('256GB', NULL, NULL, 185000)) AS t(storage, ram, config, price) RETURNING id)
INSERT INTO "store_product_photos" ("product_id", "object_key", "sort_order")
SELECT p.id, t.k, t.o FROM p, (VALUES ('unsplash:photo-1709744722656-9b850470293f', 0)) AS t(k, o);
--> statement-breakpoint
WITH h AS (SELECT id FROM store_shops WHERE is_house LIMIT 1),
p AS (INSERT INTO "store_products" ("shop_id", "category_code", "subcategory_code", "brand_code", "name", "model", "description", "currency_code",
  "warranty_months", "warranty_type", "warranty_provider", "warranty_terms", "return_days", "return_policy", "delivery_days_min", "delivery_days_max",
  "new_confirmed", "status", "submitted_at", "reviewed_at", "published_at")
  SELECT h.id, 'samsung', 'samsung-a', 'samsung', 'Samsung Galaxy A07', 'Galaxy A07', 'Écran 6,7 pouces, caméra 50 MP, batterie 5000 mAh. Le Galaxy le plus accessible.', 'XAF', 12, 'manufacturer', 'Samsung', 'Garantie constructeur Samsung de 12 mois à compter de la livraison. Produit neuf, scellé.', 0,
    'Produit neuf livré scellé. Le client vérifie le produit à la remise ; la garantie constructeur s''applique ensuite.', 0, 1, true, 'approved', now(), now(), now()
  FROM h WHERE NOT EXISTS (SELECT 1 FROM store_products x WHERE x.shop_id = h.id AND x.name = 'Samsung Galaxy A07') RETURNING id),
v AS (INSERT INTO "store_product_variants" ("product_id", "storage", "ram", "config", "price_minor", "stock_on_hand")
  SELECT p.id, t.storage, t.ram, t.config, t.price, 999 FROM p, (VALUES ('64GB', NULL, NULL, 78500), ('128GB', '4GB', NULL, 92000)) AS t(storage, ram, config, price) RETURNING id)
INSERT INTO "store_product_photos" ("product_id", "object_key", "sort_order")
SELECT p.id, t.k, t.o FROM p, (VALUES ('unsplash:photo-1709744722656-9b850470293f', 0)) AS t(k, o);
--> statement-breakpoint
WITH h AS (SELECT id FROM store_shops WHERE is_house LIMIT 1),
p AS (INSERT INTO "store_products" ("shop_id", "category_code", "subcategory_code", "brand_code", "name", "model", "description", "currency_code",
  "warranty_months", "warranty_type", "warranty_provider", "warranty_terms", "return_days", "return_policy", "delivery_days_min", "delivery_days_max",
  "new_confirmed", "status", "submitted_at", "reviewed_at", "published_at")
  SELECT h.id, 'ipad', 'ipad-pro', 'apple', 'iPad Pro 13 pouces M5 (Wi-Fi + 5G)', 'iPad Pro 13 M5', 'Écran 13 pouces, puce Apple M5, 12 Go de RAM, Wi-Fi et cellulaire 5G.', 'XAF', 12, 'manufacturer', 'Apple', 'Garantie constructeur Apple de 12 mois à compter de la livraison. Produit neuf, scellé.', 0,
    'Produit neuf livré scellé. Le client vérifie le produit à la remise ; la garantie constructeur s''applique ensuite.', 0, 1, true, 'approved', now(), now(), now()
  FROM h WHERE NOT EXISTS (SELECT 1 FROM store_products x WHERE x.shop_id = h.id AND x.name = 'iPad Pro 13 pouces M5 (Wi-Fi + 5G)') RETURNING id),
v AS (INSERT INTO "store_product_variants" ("product_id", "storage", "ram", "config", "price_minor", "stock_on_hand")
  SELECT p.id, t.storage, t.ram, t.config, t.price, 999 FROM p, (VALUES ('256GB', '12GB', NULL, 1050000), ('512GB', '12GB', NULL, 1155000)) AS t(storage, ram, config, price) RETURNING id)
INSERT INTO "store_product_photos" ("product_id", "object_key", "sort_order")
SELECT p.id, t.k, t.o FROM p, (VALUES ('unsplash:photo-1561154464-82e9adf32764', 0), ('unsplash:photo-1662893170097-d6563d0093d3', 1)) AS t(k, o);
--> statement-breakpoint
WITH h AS (SELECT id FROM store_shops WHERE is_house LIMIT 1),
p AS (INSERT INTO "store_products" ("shop_id", "category_code", "subcategory_code", "brand_code", "name", "model", "description", "currency_code",
  "warranty_months", "warranty_type", "warranty_provider", "warranty_terms", "return_days", "return_policy", "delivery_days_min", "delivery_days_max",
  "new_confirmed", "status", "submitted_at", "reviewed_at", "published_at")
  SELECT h.id, 'ipad', 'ipad-pro', 'apple', 'iPad Pro 11 pouces M5 (Wi-Fi + 5G)', 'iPad Pro 11 M5', 'Écran 11 pouces, puce Apple M5, 12 Go de RAM, Wi-Fi et cellulaire 5G.', 'XAF', 12, 'manufacturer', 'Apple', 'Garantie constructeur Apple de 12 mois à compter de la livraison. Produit neuf, scellé.', 0,
    'Produit neuf livré scellé. Le client vérifie le produit à la remise ; la garantie constructeur s''applique ensuite.', 0, 1, true, 'approved', now(), now(), now()
  FROM h WHERE NOT EXISTS (SELECT 1 FROM store_products x WHERE x.shop_id = h.id AND x.name = 'iPad Pro 11 pouces M5 (Wi-Fi + 5G)') RETURNING id),
v AS (INSERT INTO "store_product_variants" ("product_id", "storage", "ram", "config", "price_minor", "stock_on_hand")
  SELECT p.id, t.storage, t.ram, t.config, t.price, 999 FROM p, (VALUES ('256GB', '12GB', NULL, 1025000)) AS t(storage, ram, config, price) RETURNING id)
INSERT INTO "store_product_photos" ("product_id", "object_key", "sort_order")
SELECT p.id, t.k, t.o FROM p, (VALUES ('unsplash:photo-1561154464-82e9adf32764', 0), ('unsplash:photo-1662893170097-d6563d0093d3', 1)) AS t(k, o);
--> statement-breakpoint
WITH h AS (SELECT id FROM store_shops WHERE is_house LIMIT 1),
p AS (INSERT INTO "store_products" ("shop_id", "category_code", "subcategory_code", "brand_code", "name", "model", "description", "currency_code",
  "warranty_months", "warranty_type", "warranty_provider", "warranty_terms", "return_days", "return_policy", "delivery_days_min", "delivery_days_max",
  "new_confirmed", "status", "submitted_at", "reviewed_at", "published_at")
  SELECT h.id, 'ipad', 'ipad-air', 'apple', 'iPad Air 13 pouces M4 (Wi-Fi + 5G)', 'iPad Air 13 M4', 'Écran 13 pouces, puce Apple M4, 12 Go de RAM, Wi-Fi 7 et cellulaire.', 'XAF', 12, 'manufacturer', 'Apple', 'Garantie constructeur Apple de 12 mois à compter de la livraison. Produit neuf, scellé.', 0,
    'Produit neuf livré scellé. Le client vérifie le produit à la remise ; la garantie constructeur s''applique ensuite.', 0, 1, true, 'approved', now(), now(), now()
  FROM h WHERE NOT EXISTS (SELECT 1 FROM store_products x WHERE x.shop_id = h.id AND x.name = 'iPad Air 13 pouces M4 (Wi-Fi + 5G)') RETURNING id),
v AS (INSERT INTO "store_product_variants" ("product_id", "storage", "ram", "config", "price_minor", "stock_on_hand")
  SELECT p.id, t.storage, t.ram, t.config, t.price, 999 FROM p, (VALUES ('256GB', '12GB', NULL, 1050000)) AS t(storage, ram, config, price) RETURNING id)
INSERT INTO "store_product_photos" ("product_id", "object_key", "sort_order")
SELECT p.id, t.k, t.o FROM p, (VALUES ('unsplash:photo-1662893170097-d6563d0093d3', 0), ('unsplash:photo-1561154464-82e9adf32764', 1)) AS t(k, o);
--> statement-breakpoint
WITH h AS (SELECT id FROM store_shops WHERE is_house LIMIT 1),
p AS (INSERT INTO "store_products" ("shop_id", "category_code", "subcategory_code", "brand_code", "name", "model", "description", "currency_code",
  "warranty_months", "warranty_type", "warranty_provider", "warranty_terms", "return_days", "return_policy", "delivery_days_min", "delivery_days_max",
  "new_confirmed", "status", "submitted_at", "reviewed_at", "published_at")
  SELECT h.id, 'ipad', 'ipad-standard', 'apple', 'iPad 11 A16 (Wi-Fi + 5G)', 'iPad 11 A16', 'Écran 10,9 pouces, puce A16, 6 Go de RAM, Wi-Fi et cellulaire.', 'XAF', 12, 'manufacturer', 'Apple', 'Garantie constructeur Apple de 12 mois à compter de la livraison. Produit neuf, scellé.', 0,
    'Produit neuf livré scellé. Le client vérifie le produit à la remise ; la garantie constructeur s''applique ensuite.', 0, 1, true, 'approved', now(), now(), now()
  FROM h WHERE NOT EXISTS (SELECT 1 FROM store_products x WHERE x.shop_id = h.id AND x.name = 'iPad 11 A16 (Wi-Fi + 5G)') RETURNING id),
v AS (INSERT INTO "store_product_variants" ("product_id", "storage", "ram", "config", "price_minor", "stock_on_hand")
  SELECT p.id, t.storage, t.ram, t.config, t.price, 999 FROM p, (VALUES ('256GB', '6GB', NULL, 650000)) AS t(storage, ram, config, price) RETURNING id)
INSERT INTO "store_product_photos" ("product_id", "object_key", "sort_order")
SELECT p.id, t.k, t.o FROM p, (VALUES ('unsplash:photo-1561154464-82e9adf32764', 0)) AS t(k, o);
--> statement-breakpoint
WITH h AS (SELECT id FROM store_shops WHERE is_house LIMIT 1),
p AS (INSERT INTO "store_products" ("shop_id", "category_code", "subcategory_code", "brand_code", "name", "model", "description", "currency_code",
  "warranty_months", "warranty_type", "warranty_provider", "warranty_terms", "return_days", "return_policy", "delivery_days_min", "delivery_days_max",
  "new_confirmed", "status", "submitted_at", "reviewed_at", "published_at")
  SELECT h.id, 'samsung-tablets', 'samsung-tab-s', 'samsung', 'Samsung Galaxy Tab S11 Ultra 5G', 'Galaxy Tab S11 Ultra', 'Très grand écran, S Pen inclus, 5G.', 'XAF', 12, 'manufacturer', 'Samsung', 'Garantie constructeur Samsung de 12 mois à compter de la livraison. Produit neuf, scellé.', 0,
    'Produit neuf livré scellé. Le client vérifie le produit à la remise ; la garantie constructeur s''applique ensuite.', 0, 1, true, 'approved', now(), now(), now()
  FROM h WHERE NOT EXISTS (SELECT 1 FROM store_products x WHERE x.shop_id = h.id AND x.name = 'Samsung Galaxy Tab S11 Ultra 5G') RETURNING id),
v AS (INSERT INTO "store_product_variants" ("product_id", "storage", "ram", "config", "price_minor", "stock_on_hand")
  SELECT p.id, t.storage, t.ram, t.config, t.price, 999 FROM p, (VALUES ('256GB', NULL, NULL, 850000), ('512GB', NULL, NULL, 999990)) AS t(storage, ram, config, price) RETURNING id)
INSERT INTO "store_product_photos" ("product_id", "object_key", "sort_order")
SELECT p.id, t.k, t.o FROM p, (VALUES ('unsplash:photo-1654852360714-3899af1f5be7', 0)) AS t(k, o);
--> statement-breakpoint
WITH h AS (SELECT id FROM store_shops WHERE is_house LIMIT 1),
p AS (INSERT INTO "store_products" ("shop_id", "category_code", "subcategory_code", "brand_code", "name", "model", "description", "currency_code",
  "warranty_months", "warranty_type", "warranty_provider", "warranty_terms", "return_days", "return_policy", "delivery_days_min", "delivery_days_max",
  "new_confirmed", "status", "submitted_at", "reviewed_at", "published_at")
  SELECT h.id, 'samsung-tablets', 'samsung-tab-s', 'samsung', 'Samsung Galaxy Tab S11 5G', 'Galaxy Tab S11', 'Tablette haut de gamme, S Pen inclus, 5G.', 'XAF', 12, 'manufacturer', 'Samsung', 'Garantie constructeur Samsung de 12 mois à compter de la livraison. Produit neuf, scellé.', 0,
    'Produit neuf livré scellé. Le client vérifie le produit à la remise ; la garantie constructeur s''applique ensuite.', 0, 1, true, 'approved', now(), now(), now()
  FROM h WHERE NOT EXISTS (SELECT 1 FROM store_products x WHERE x.shop_id = h.id AND x.name = 'Samsung Galaxy Tab S11 5G') RETURNING id),
v AS (INSERT INTO "store_product_variants" ("product_id", "storage", "ram", "config", "price_minor", "stock_on_hand")
  SELECT p.id, t.storage, t.ram, t.config, t.price, 999 FROM p, (VALUES ('128GB', NULL, NULL, 599500)) AS t(storage, ram, config, price) RETURNING id)
INSERT INTO "store_product_photos" ("product_id", "object_key", "sort_order")
SELECT p.id, t.k, t.o FROM p, (VALUES ('unsplash:photo-1654852360714-3899af1f5be7', 0)) AS t(k, o);
--> statement-breakpoint
WITH h AS (SELECT id FROM store_shops WHERE is_house LIMIT 1),
p AS (INSERT INTO "store_products" ("shop_id", "category_code", "subcategory_code", "brand_code", "name", "model", "description", "currency_code",
  "warranty_months", "warranty_type", "warranty_provider", "warranty_terms", "return_days", "return_policy", "delivery_days_min", "delivery_days_max",
  "new_confirmed", "status", "submitted_at", "reviewed_at", "published_at")
  SELECT h.id, 'samsung-tablets', 'samsung-tab-s', 'samsung', 'Samsung Galaxy Tab S10 FE 5G', 'Galaxy Tab S10 FE', 'Grand écran, S Pen inclus, 5G.', 'XAF', 12, 'manufacturer', 'Samsung', 'Garantie constructeur Samsung de 12 mois à compter de la livraison. Produit neuf, scellé.', 0,
    'Produit neuf livré scellé. Le client vérifie le produit à la remise ; la garantie constructeur s''applique ensuite.', 0, 1, true, 'approved', now(), now(), now()
  FROM h WHERE NOT EXISTS (SELECT 1 FROM store_products x WHERE x.shop_id = h.id AND x.name = 'Samsung Galaxy Tab S10 FE 5G') RETURNING id),
v AS (INSERT INTO "store_product_variants" ("product_id", "storage", "ram", "config", "price_minor", "stock_on_hand")
  SELECT p.id, t.storage, t.ram, t.config, t.price, 999 FROM p, (VALUES ('256GB', NULL, NULL, 550000)) AS t(storage, ram, config, price) RETURNING id)
INSERT INTO "store_product_photos" ("product_id", "object_key", "sort_order")
SELECT p.id, t.k, t.o FROM p, (VALUES ('unsplash:photo-1654852360714-3899af1f5be7', 0)) AS t(k, o);
--> statement-breakpoint
WITH h AS (SELECT id FROM store_shops WHERE is_house LIMIT 1),
p AS (INSERT INTO "store_products" ("shop_id", "category_code", "subcategory_code", "brand_code", "name", "model", "description", "currency_code",
  "warranty_months", "warranty_type", "warranty_provider", "warranty_terms", "return_days", "return_policy", "delivery_days_min", "delivery_days_max",
  "new_confirmed", "status", "submitted_at", "reviewed_at", "published_at")
  SELECT h.id, 'samsung-tablets', 'samsung-tab-a', 'samsung', 'Samsung Galaxy Tab A11+ 5G', 'Galaxy Tab A11+', 'Écran 11 pouces, 5G, idéale pour la famille et l''école.', 'XAF', 12, 'manufacturer', 'Samsung', 'Garantie constructeur Samsung de 12 mois à compter de la livraison. Produit neuf, scellé.', 0,
    'Produit neuf livré scellé. Le client vérifie le produit à la remise ; la garantie constructeur s''applique ensuite.', 0, 1, true, 'approved', now(), now(), now()
  FROM h WHERE NOT EXISTS (SELECT 1 FROM store_products x WHERE x.shop_id = h.id AND x.name = 'Samsung Galaxy Tab A11+ 5G') RETURNING id),
v AS (INSERT INTO "store_product_variants" ("product_id", "storage", "ram", "config", "price_minor", "stock_on_hand")
  SELECT p.id, t.storage, t.ram, t.config, t.price, 999 FROM p, (VALUES ('256GB', NULL, NULL, 270000)) AS t(storage, ram, config, price) RETURNING id)
INSERT INTO "store_product_photos" ("product_id", "object_key", "sort_order")
SELECT p.id, t.k, t.o FROM p, (VALUES ('unsplash:photo-1654852360714-3899af1f5be7', 0)) AS t(k, o);
--> statement-breakpoint
WITH h AS (SELECT id FROM store_shops WHERE is_house LIMIT 1),
p AS (INSERT INTO "store_products" ("shop_id", "category_code", "subcategory_code", "brand_code", "name", "model", "description", "currency_code",
  "warranty_months", "warranty_type", "warranty_provider", "warranty_terms", "return_days", "return_policy", "delivery_days_min", "delivery_days_max",
  "new_confirmed", "status", "submitted_at", "reviewed_at", "published_at")
  SELECT h.id, 'samsung-tablets', 'samsung-tab-a', 'samsung', 'Samsung Galaxy Tab A11', 'Galaxy Tab A11', 'Tablette compacte et accessible.', 'XAF', 12, 'manufacturer', 'Samsung', 'Garantie constructeur Samsung de 12 mois à compter de la livraison. Produit neuf, scellé.', 0,
    'Produit neuf livré scellé. Le client vérifie le produit à la remise ; la garantie constructeur s''applique ensuite.', 0, 1, true, 'approved', now(), now(), now()
  FROM h WHERE NOT EXISTS (SELECT 1 FROM store_products x WHERE x.shop_id = h.id AND x.name = 'Samsung Galaxy Tab A11') RETURNING id),
v AS (INSERT INTO "store_product_variants" ("product_id", "storage", "ram", "config", "price_minor", "stock_on_hand")
  SELECT p.id, t.storage, t.ram, t.config, t.price, 999 FROM p, (VALUES ('64GB', NULL, NULL, 87500), ('128GB', NULL, NULL, 145000)) AS t(storage, ram, config, price) RETURNING id)
INSERT INTO "store_product_photos" ("product_id", "object_key", "sort_order")
SELECT p.id, t.k, t.o FROM p, (VALUES ('unsplash:photo-1654852360714-3899af1f5be7', 0)) AS t(k, o);
--> statement-breakpoint
WITH h AS (SELECT id FROM store_shops WHERE is_house LIMIT 1),
p AS (INSERT INTO "store_products" ("shop_id", "category_code", "subcategory_code", "brand_code", "name", "model", "description", "currency_code",
  "warranty_months", "warranty_type", "warranty_provider", "warranty_terms", "return_days", "return_policy", "delivery_days_min", "delivery_days_max",
  "new_confirmed", "status", "submitted_at", "reviewed_at", "published_at")
  SELECT h.id, 'macbook', 'macbook-pro', 'apple', 'MacBook Pro 14 pouces M5', 'MacBook Pro 14 M5', 'Puce Apple M5 (CPU 10 cœurs, GPU 10 cœurs), 16 Go de RAM, SSD 512 Go, écran Liquid Retina XDR. Clavier QWERTY.', 'XAF', 12, 'manufacturer', 'Apple', 'Garantie constructeur Apple de 12 mois à compter de la livraison. Produit neuf, scellé.', 0,
    'Produit neuf livré scellé. Le client vérifie le produit à la remise ; la garantie constructeur s''applique ensuite.', 0, 1, true, 'approved', now(), now(), now()
  FROM h WHERE NOT EXISTS (SELECT 1 FROM store_products x WHERE x.shop_id = h.id AND x.name = 'MacBook Pro 14 pouces M5') RETURNING id),
v AS (INSERT INTO "store_product_variants" ("product_id", "storage", "ram", "config", "price_minor", "stock_on_hand")
  SELECT p.id, t.storage, t.ram, t.config, t.price, 999 FROM p, (VALUES ('512GB', '16GB', NULL, 1570000)) AS t(storage, ram, config, price) RETURNING id)
INSERT INTO "store_product_photos" ("product_id", "object_key", "sort_order")
SELECT p.id, t.k, t.o FROM p, (VALUES ('unsplash:photo-1611186871348-b1ce696e52c9', 0), ('unsplash:photo-1651241680016-cc9e407e7dc3', 1)) AS t(k, o);
--> statement-breakpoint
WITH h AS (SELECT id FROM store_shops WHERE is_house LIMIT 1),
p AS (INSERT INTO "store_products" ("shop_id", "category_code", "subcategory_code", "brand_code", "name", "model", "description", "currency_code",
  "warranty_months", "warranty_type", "warranty_provider", "warranty_terms", "return_days", "return_policy", "delivery_days_min", "delivery_days_max",
  "new_confirmed", "status", "submitted_at", "reviewed_at", "published_at")
  SELECT h.id, 'macbook', 'macbook-air', 'apple', 'MacBook Air 13,6 pouces M5', 'MacBook Air M5', 'Puce Apple M5, 16 Go de RAM, SSD 1 To, caméra 12 MP Center Stage, Wi-Fi 7, Touch ID.', 'XAF', 12, 'manufacturer', 'Apple', 'Garantie constructeur Apple de 12 mois à compter de la livraison. Produit neuf, scellé.', 0,
    'Produit neuf livré scellé. Le client vérifie le produit à la remise ; la garantie constructeur s''applique ensuite.', 0, 1, true, 'approved', now(), now(), now()
  FROM h WHERE NOT EXISTS (SELECT 1 FROM store_products x WHERE x.shop_id = h.id AND x.name = 'MacBook Air 13,6 pouces M5') RETURNING id),
v AS (INSERT INTO "store_product_variants" ("product_id", "storage", "ram", "config", "price_minor", "stock_on_hand")
  SELECT p.id, t.storage, t.ram, t.config, t.price, 999 FROM p, (VALUES ('1TB', '16GB', NULL, 1181250)) AS t(storage, ram, config, price) RETURNING id)
INSERT INTO "store_product_photos" ("product_id", "object_key", "sort_order")
SELECT p.id, t.k, t.o FROM p, (VALUES ('unsplash:photo-1651241680016-cc9e407e7dc3', 0), ('unsplash:photo-1611186871348-b1ce696e52c9', 1)) AS t(k, o);
--> statement-breakpoint
WITH h AS (SELECT id FROM store_shops WHERE is_house LIMIT 1),
p AS (INSERT INTO "store_products" ("shop_id", "category_code", "subcategory_code", "brand_code", "name", "model", "description", "currency_code",
  "warranty_months", "warranty_type", "warranty_provider", "warranty_terms", "return_days", "return_policy", "delivery_days_min", "delivery_days_max",
  "new_confirmed", "status", "submitted_at", "reviewed_at", "published_at")
  SELECT h.id, 'macbook', 'macbook-air', 'apple', 'MacBook Air 13 pouces M4', 'MacBook Air M4', 'Puce Apple M4 10 cœurs, 16 Go de RAM, SSD 512 Go, Touch ID, clavier AZERTY.', 'XAF', 12, 'manufacturer', 'Apple', 'Garantie constructeur Apple de 12 mois à compter de la livraison. Produit neuf, scellé.', 0,
    'Produit neuf livré scellé. Le client vérifie le produit à la remise ; la garantie constructeur s''applique ensuite.', 0, 1, true, 'approved', now(), now(), now()
  FROM h WHERE NOT EXISTS (SELECT 1 FROM store_products x WHERE x.shop_id = h.id AND x.name = 'MacBook Air 13 pouces M4') RETURNING id),
v AS (INSERT INTO "store_product_variants" ("product_id", "storage", "ram", "config", "price_minor", "stock_on_hand")
  SELECT p.id, t.storage, t.ram, t.config, t.price, 999 FROM p, (VALUES ('512GB', '16GB', NULL, 1050000)) AS t(storage, ram, config, price) RETURNING id)
INSERT INTO "store_product_photos" ("product_id", "object_key", "sort_order")
SELECT p.id, t.k, t.o FROM p, (VALUES ('unsplash:photo-1611186871348-b1ce696e52c9', 0), ('unsplash:photo-1651241680016-cc9e407e7dc3', 1)) AS t(k, o);
--> statement-breakpoint
WITH h AS (SELECT id FROM store_shops WHERE is_house LIMIT 1),
p AS (INSERT INTO "store_products" ("shop_id", "category_code", "subcategory_code", "brand_code", "name", "model", "description", "currency_code",
  "warranty_months", "warranty_type", "warranty_provider", "warranty_terms", "return_days", "return_policy", "delivery_days_min", "delivery_days_max",
  "new_confirmed", "status", "submitted_at", "reviewed_at", "published_at")
  SELECT h.id, 'macbook', 'macbook-air', 'apple', 'MacBook Neo 13 pouces', 'MacBook Neo', 'Écran Liquid Retina 13 pouces, puce A18 Pro, 8 Go de RAM, caméra FaceTime HD 1080p.', 'XAF', 12, 'manufacturer', 'Apple', 'Garantie constructeur Apple de 12 mois à compter de la livraison. Produit neuf, scellé.', 0,
    'Produit neuf livré scellé. Le client vérifie le produit à la remise ; la garantie constructeur s''applique ensuite.', 0, 1, true, 'approved', now(), now(), now()
  FROM h WHERE NOT EXISTS (SELECT 1 FROM store_products x WHERE x.shop_id = h.id AND x.name = 'MacBook Neo 13 pouces') RETURNING id),
v AS (INSERT INTO "store_product_variants" ("product_id", "storage", "ram", "config", "price_minor", "stock_on_hand")
  SELECT p.id, t.storage, t.ram, t.config, t.price, 999 FROM p, (VALUES ('256GB', '8GB', NULL, 560000), ('512GB', '8GB', NULL, 599000)) AS t(storage, ram, config, price) RETURNING id)
INSERT INTO "store_product_photos" ("product_id", "object_key", "sort_order")
SELECT p.id, t.k, t.o FROM p, (VALUES ('unsplash:photo-1651241680016-cc9e407e7dc3', 0), ('unsplash:photo-1611186871348-b1ce696e52c9', 1)) AS t(k, o);
--> statement-breakpoint
WITH h AS (SELECT id FROM store_shops WHERE is_house LIMIT 1),
p AS (INSERT INTO "store_products" ("shop_id", "category_code", "subcategory_code", "brand_code", "name", "model", "description", "currency_code",
  "warranty_months", "warranty_type", "warranty_provider", "warranty_terms", "return_days", "return_policy", "delivery_days_min", "delivery_days_max",
  "new_confirmed", "status", "submitted_at", "reviewed_at", "published_at")
  SELECT h.id, 'phone-accessories', 'cases', 'apple', 'Coque transparente MagSafe pour iPhone', 'Coque transparente MagSafe', 'Coque transparente compatible MagSafe. Choisissez le modèle de votre iPhone.', 'XAF', 12, 'manufacturer', 'Apple', 'Garantie constructeur Apple de 12 mois à compter de la livraison. Produit neuf, scellé.', 0,
    'Produit neuf livré scellé. Le client vérifie le produit à la remise ; la garantie constructeur s''applique ensuite.', 0, 1, true, 'approved', now(), now(), now()
  FROM h WHERE NOT EXISTS (SELECT 1 FROM store_products x WHERE x.shop_id = h.id AND x.name = 'Coque transparente MagSafe pour iPhone') RETURNING id),
v AS (INSERT INTO "store_product_variants" ("product_id", "storage", "ram", "config", "price_minor", "stock_on_hand")
  SELECT p.id, t.storage, t.ram, t.config, t.price, 999 FROM p, (VALUES (NULL, NULL, 'iPhone 17 Pro Max', 12500), (NULL, NULL, 'iPhone 17 Pro', 12500), (NULL, NULL, 'iPhone 17', 12500), (NULL, NULL, 'iPhone Air', 12500), (NULL, NULL, 'iPhone 16 Pro Max', 12500), (NULL, NULL, 'iPhone 16 Pro', 12500), (NULL, NULL, 'iPhone 16', 12500)) AS t(storage, ram, config, price) RETURNING id)
INSERT INTO "store_product_photos" ("product_id", "object_key", "sort_order")
SELECT p.id, t.k, t.o FROM p, (VALUES ('unsplash:photo-1555375771-14b2a63968a9', 0)) AS t(k, o);
--> statement-breakpoint
WITH h AS (SELECT id FROM store_shops WHERE is_house LIMIT 1),
p AS (INSERT INTO "store_products" ("shop_id", "category_code", "subcategory_code", "brand_code", "name", "model", "description", "currency_code",
  "warranty_months", "warranty_type", "warranty_provider", "warranty_terms", "return_days", "return_policy", "delivery_days_min", "delivery_days_max",
  "new_confirmed", "status", "submitted_at", "reviewed_at", "published_at")
  SELECT h.id, 'phone-accessories', 'cases', 'apple', 'Coque en silicone Apple avec MagSafe', 'Coque silicone Apple MagSafe', 'Coque officielle Apple en silicone, compatible MagSafe.', 'XAF', 12, 'manufacturer', 'Apple', 'Garantie constructeur Apple de 12 mois à compter de la livraison. Produit neuf, scellé.', 0,
    'Produit neuf livré scellé. Le client vérifie le produit à la remise ; la garantie constructeur s''applique ensuite.', 0, 1, true, 'approved', now(), now(), now()
  FROM h WHERE NOT EXISTS (SELECT 1 FROM store_products x WHERE x.shop_id = h.id AND x.name = 'Coque en silicone Apple avec MagSafe') RETURNING id),
v AS (INSERT INTO "store_product_variants" ("product_id", "storage", "ram", "config", "price_minor", "stock_on_hand")
  SELECT p.id, t.storage, t.ram, t.config, t.price, 999 FROM p, (VALUES (NULL, NULL, 'iPhone 17 Pro Max', 47500), (NULL, NULL, 'iPhone 17 Pro', 47500), (NULL, NULL, 'iPhone 16 Pro Max', 47500), (NULL, NULL, 'iPhone 16 Pro', 47500)) AS t(storage, ram, config, price) RETURNING id)
INSERT INTO "store_product_photos" ("product_id", "object_key", "sort_order")
SELECT p.id, t.k, t.o FROM p, (VALUES ('unsplash:photo-1620786963525-4a74f1697a46', 0)) AS t(k, o);
--> statement-breakpoint
WITH h AS (SELECT id FROM store_shops WHERE is_house LIMIT 1),
p AS (INSERT INTO "store_products" ("shop_id", "category_code", "subcategory_code", "brand_code", "name", "model", "description", "currency_code",
  "warranty_months", "warranty_type", "warranty_provider", "warranty_terms", "return_days", "return_policy", "delivery_days_min", "delivery_days_max",
  "new_confirmed", "status", "submitted_at", "reviewed_at", "published_at")
  SELECT h.id, 'phone-accessories', 'cases', 'samsung', 'Coque en silicone Samsung officielle', 'Coque silicone Samsung', 'Coque officielle Samsung en silicone.', 'XAF', 12, 'manufacturer', 'Samsung', 'Garantie constructeur Samsung de 12 mois à compter de la livraison. Produit neuf, scellé.', 0,
    'Produit neuf livré scellé. Le client vérifie le produit à la remise ; la garantie constructeur s''applique ensuite.', 0, 1, true, 'approved', now(), now(), now()
  FROM h WHERE NOT EXISTS (SELECT 1 FROM store_products x WHERE x.shop_id = h.id AND x.name = 'Coque en silicone Samsung officielle') RETURNING id),
v AS (INSERT INTO "store_product_variants" ("product_id", "storage", "ram", "config", "price_minor", "stock_on_hand")
  SELECT p.id, t.storage, t.ram, t.config, t.price, 999 FROM p, (VALUES (NULL, NULL, 'Galaxy S26 Ultra', 40000), (NULL, NULL, 'Galaxy S25 Ultra', 40000)) AS t(storage, ram, config, price) RETURNING id)
INSERT INTO "store_product_photos" ("product_id", "object_key", "sort_order")
SELECT p.id, t.k, t.o FROM p, (VALUES ('unsplash:photo-1620786963525-4a74f1697a46', 0)) AS t(k, o);
--> statement-breakpoint
WITH h AS (SELECT id FROM store_shops WHERE is_house LIMIT 1),
p AS (INSERT INTO "store_products" ("shop_id", "category_code", "subcategory_code", "brand_code", "name", "model", "description", "currency_code",
  "warranty_months", "warranty_type", "warranty_provider", "warranty_terms", "return_days", "return_policy", "delivery_days_min", "delivery_days_max",
  "new_confirmed", "status", "submitted_at", "reviewed_at", "published_at")
  SELECT h.id, 'phone-accessories', 'cases', 'samsung', 'Coque transparente pour Samsung Galaxy', 'Coque transparente Galaxy', 'Coque transparente fine. Choisissez le modèle de votre Galaxy.', 'XAF', 12, 'manufacturer', 'Samsung', 'Garantie constructeur Samsung de 12 mois à compter de la livraison. Produit neuf, scellé.', 0,
    'Produit neuf livré scellé. Le client vérifie le produit à la remise ; la garantie constructeur s''applique ensuite.', 0, 1, true, 'approved', now(), now(), now()
  FROM h WHERE NOT EXISTS (SELECT 1 FROM store_products x WHERE x.shop_id = h.id AND x.name = 'Coque transparente pour Samsung Galaxy') RETURNING id),
v AS (INSERT INTO "store_product_variants" ("product_id", "storage", "ram", "config", "price_minor", "stock_on_hand")
  SELECT p.id, t.storage, t.ram, t.config, t.price, 999 FROM p, (VALUES (NULL, NULL, 'Galaxy S26 Ultra', 6000), (NULL, NULL, 'Galaxy S26', 6000), (NULL, NULL, 'Galaxy S25 Ultra', 6000), (NULL, NULL, 'Galaxy S25 Edge', 6000), (NULL, NULL, 'Galaxy A57', 6000), (NULL, NULL, 'Galaxy A37', 6000)) AS t(storage, ram, config, price) RETURNING id)
INSERT INTO "store_product_photos" ("product_id", "object_key", "sort_order")
SELECT p.id, t.k, t.o FROM p, (VALUES ('unsplash:photo-1555375771-14b2a63968a9', 0)) AS t(k, o);
--> statement-breakpoint
WITH h AS (SELECT id FROM store_shops WHERE is_house LIMIT 1),
p AS (INSERT INTO "store_products" ("shop_id", "category_code", "subcategory_code", "brand_code", "name", "model", "description", "currency_code",
  "warranty_months", "warranty_type", "warranty_provider", "warranty_terms", "return_days", "return_policy", "delivery_days_min", "delivery_days_max",
  "new_confirmed", "status", "submitted_at", "reviewed_at", "published_at")
  SELECT h.id, 'phone-accessories', 'chargers', 'apple', 'Chargeur Apple USB-C 20 W', 'Adaptateur secteur USB-C 20 W', 'Chargeur rapide Apple d''origine pour iPhone et iPad.', 'XAF', 12, 'manufacturer', 'Apple', 'Garantie constructeur Apple de 12 mois à compter de la livraison. Produit neuf, scellé.', 0,
    'Produit neuf livré scellé. Le client vérifie le produit à la remise ; la garantie constructeur s''applique ensuite.', 0, 1, true, 'approved', now(), now(), now()
  FROM h WHERE NOT EXISTS (SELECT 1 FROM store_products x WHERE x.shop_id = h.id AND x.name = 'Chargeur Apple USB-C 20 W') RETURNING id),
v AS (INSERT INTO "store_product_variants" ("product_id", "storage", "ram", "config", "price_minor", "stock_on_hand")
  SELECT p.id, t.storage, t.ram, t.config, t.price, 999 FROM p, (VALUES (NULL, NULL, NULL, 16500)) AS t(storage, ram, config, price) RETURNING id)
INSERT INTO "store_product_photos" ("product_id", "object_key", "sort_order")
SELECT p.id, t.k, t.o FROM p, (VALUES ('unsplash:photo-1583863788434-e58a36330cf0', 0)) AS t(k, o);
--> statement-breakpoint
WITH h AS (SELECT id FROM store_shops WHERE is_house LIMIT 1),
p AS (INSERT INTO "store_products" ("shop_id", "category_code", "subcategory_code", "brand_code", "name", "model", "description", "currency_code",
  "warranty_months", "warranty_type", "warranty_provider", "warranty_terms", "return_days", "return_policy", "delivery_days_min", "delivery_days_max",
  "new_confirmed", "status", "submitted_at", "reviewed_at", "published_at")
  SELECT h.id, 'phone-accessories', 'chargers', 'apple', 'Chargeur Apple 20 W avec câble USB-C', 'Adaptateur 20 W + câble USB-C', 'Chargeur rapide Apple 20 W et câble USB-C vers USB-C.', 'XAF', 12, 'manufacturer', 'Apple', 'Garantie constructeur Apple de 12 mois à compter de la livraison. Produit neuf, scellé.', 0,
    'Produit neuf livré scellé. Le client vérifie le produit à la remise ; la garantie constructeur s''applique ensuite.', 0, 1, true, 'approved', now(), now(), now()
  FROM h WHERE NOT EXISTS (SELECT 1 FROM store_products x WHERE x.shop_id = h.id AND x.name = 'Chargeur Apple 20 W avec câble USB-C') RETURNING id),
v AS (INSERT INTO "store_product_variants" ("product_id", "storage", "ram", "config", "price_minor", "stock_on_hand")
  SELECT p.id, t.storage, t.ram, t.config, t.price, 999 FROM p, (VALUES (NULL, NULL, NULL, 30000)) AS t(storage, ram, config, price) RETURNING id)
INSERT INTO "store_product_photos" ("product_id", "object_key", "sort_order")
SELECT p.id, t.k, t.o FROM p, (VALUES ('unsplash:photo-1583863788434-e58a36330cf0', 0), ('unsplash:photo-1725304382197-663ae3864750', 1)) AS t(k, o);
--> statement-breakpoint
WITH h AS (SELECT id FROM store_shops WHERE is_house LIMIT 1),
p AS (INSERT INTO "store_products" ("shop_id", "category_code", "subcategory_code", "brand_code", "name", "model", "description", "currency_code",
  "warranty_months", "warranty_type", "warranty_provider", "warranty_terms", "return_days", "return_policy", "delivery_days_min", "delivery_days_max",
  "new_confirmed", "status", "submitted_at", "reviewed_at", "published_at")
  SELECT h.id, 'phone-accessories', 'chargers', 'apple', 'Chargeur MagSafe Apple', 'Chargeur MagSafe', 'Charge sans fil magnétique pour iPhone.', 'XAF', 12, 'manufacturer', 'Apple', 'Garantie constructeur Apple de 12 mois à compter de la livraison. Produit neuf, scellé.', 0,
    'Produit neuf livré scellé. Le client vérifie le produit à la remise ; la garantie constructeur s''applique ensuite.', 0, 1, true, 'approved', now(), now(), now()
  FROM h WHERE NOT EXISTS (SELECT 1 FROM store_products x WHERE x.shop_id = h.id AND x.name = 'Chargeur MagSafe Apple') RETURNING id),
v AS (INSERT INTO "store_product_variants" ("product_id", "storage", "ram", "config", "price_minor", "stock_on_hand")
  SELECT p.id, t.storage, t.ram, t.config, t.price, 999 FROM p, (VALUES (NULL, NULL, NULL, 25000)) AS t(storage, ram, config, price) RETURNING id)
INSERT INTO "store_product_photos" ("product_id", "object_key", "sort_order")
SELECT p.id, t.k, t.o FROM p, (VALUES ('unsplash:photo-1725304382197-663ae3864750', 0)) AS t(k, o);
--> statement-breakpoint
WITH h AS (SELECT id FROM store_shops WHERE is_house LIMIT 1),
p AS (INSERT INTO "store_products" ("shop_id", "category_code", "subcategory_code", "brand_code", "name", "model", "description", "currency_code",
  "warranty_months", "warranty_type", "warranty_provider", "warranty_terms", "return_days", "return_policy", "delivery_days_min", "delivery_days_max",
  "new_confirmed", "status", "submitted_at", "reviewed_at", "published_at")
  SELECT h.id, 'phone-accessories', 'cables', 'apple', 'Câble Apple USB-C vers USB-C', 'Câble USB-C Apple', 'Câble de charge Apple d''origine.', 'XAF', 12, 'manufacturer', 'Apple', 'Garantie constructeur Apple de 12 mois à compter de la livraison. Produit neuf, scellé.', 0,
    'Produit neuf livré scellé. Le client vérifie le produit à la remise ; la garantie constructeur s''applique ensuite.', 0, 1, true, 'approved', now(), now(), now()
  FROM h WHERE NOT EXISTS (SELECT 1 FROM store_products x WHERE x.shop_id = h.id AND x.name = 'Câble Apple USB-C vers USB-C') RETURNING id),
v AS (INSERT INTO "store_product_variants" ("product_id", "storage", "ram", "config", "price_minor", "stock_on_hand")
  SELECT p.id, t.storage, t.ram, t.config, t.price, 999 FROM p, (VALUES (NULL, NULL, '1 m', 11000), (NULL, NULL, '2 m', 16000)) AS t(storage, ram, config, price) RETURNING id)
INSERT INTO "store_product_photos" ("product_id", "object_key", "sort_order")
SELECT p.id, t.k, t.o FROM p, (VALUES ('unsplash:photo-1725304382197-663ae3864750', 0)) AS t(k, o);
--> statement-breakpoint
WITH h AS (SELECT id FROM store_shops WHERE is_house LIMIT 1),
p AS (INSERT INTO "store_products" ("shop_id", "category_code", "subcategory_code", "brand_code", "name", "model", "description", "currency_code",
  "warranty_months", "warranty_type", "warranty_provider", "warranty_terms", "return_days", "return_policy", "delivery_days_min", "delivery_days_max",
  "new_confirmed", "status", "submitted_at", "reviewed_at", "published_at")
  SELECT h.id, 'phone-accessories', 'chargers', 'samsung', 'Chargeur Samsung 25 W USB-C', 'Chargeur 25 W Super Fast Charging', 'Chargeur rapide Samsung d''origine, USB-C.', 'XAF', 12, 'manufacturer', 'Samsung', 'Garantie constructeur Samsung de 12 mois à compter de la livraison. Produit neuf, scellé.', 0,
    'Produit neuf livré scellé. Le client vérifie le produit à la remise ; la garantie constructeur s''applique ensuite.', 0, 1, true, 'approved', now(), now(), now()
  FROM h WHERE NOT EXISTS (SELECT 1 FROM store_products x WHERE x.shop_id = h.id AND x.name = 'Chargeur Samsung 25 W USB-C') RETURNING id),
v AS (INSERT INTO "store_product_variants" ("product_id", "storage", "ram", "config", "price_minor", "stock_on_hand")
  SELECT p.id, t.storage, t.ram, t.config, t.price, 999 FROM p, (VALUES (NULL, NULL, NULL, 12000)) AS t(storage, ram, config, price) RETURNING id)
INSERT INTO "store_product_photos" ("product_id", "object_key", "sort_order")
SELECT p.id, t.k, t.o FROM p, (VALUES ('unsplash:photo-1725304382197-663ae3864750', 0)) AS t(k, o);
--> statement-breakpoint
WITH h AS (SELECT id FROM store_shops WHERE is_house LIMIT 1),
p AS (INSERT INTO "store_products" ("shop_id", "category_code", "subcategory_code", "brand_code", "name", "model", "description", "currency_code",
  "warranty_months", "warranty_type", "warranty_provider", "warranty_terms", "return_days", "return_policy", "delivery_days_min", "delivery_days_max",
  "new_confirmed", "status", "submitted_at", "reviewed_at", "published_at")
  SELECT h.id, 'phone-accessories', 'chargers', 'samsung', 'Chargeur Samsung 45 W avec câble USB-C', 'Chargeur 45 W Super Fast Charging 2.0', 'Chargeur ultra rapide Samsung pour Galaxy S Ultra, avec câble USB-C.', 'XAF', 12, 'manufacturer', 'Samsung', 'Garantie constructeur Samsung de 12 mois à compter de la livraison. Produit neuf, scellé.', 0,
    'Produit neuf livré scellé. Le client vérifie le produit à la remise ; la garantie constructeur s''applique ensuite.', 0, 1, true, 'approved', now(), now(), now()
  FROM h WHERE NOT EXISTS (SELECT 1 FROM store_products x WHERE x.shop_id = h.id AND x.name = 'Chargeur Samsung 45 W avec câble USB-C') RETURNING id),
v AS (INSERT INTO "store_product_variants" ("product_id", "storage", "ram", "config", "price_minor", "stock_on_hand")
  SELECT p.id, t.storage, t.ram, t.config, t.price, 999 FROM p, (VALUES (NULL, NULL, NULL, 15000)) AS t(storage, ram, config, price) RETURNING id)
INSERT INTO "store_product_photos" ("product_id", "object_key", "sort_order")
SELECT p.id, t.k, t.o FROM p, (VALUES ('unsplash:photo-1725304382197-663ae3864750', 0)) AS t(k, o);
--> statement-breakpoint
WITH h AS (SELECT id FROM store_shops WHERE is_house LIMIT 1),
p AS (INSERT INTO "store_products" ("shop_id", "category_code", "subcategory_code", "brand_code", "name", "model", "description", "currency_code",
  "warranty_months", "warranty_type", "warranty_provider", "warranty_terms", "return_days", "return_policy", "delivery_days_min", "delivery_days_max",
  "new_confirmed", "status", "submitted_at", "reviewed_at", "published_at")
  SELECT h.id, 'phone-accessories', 'cables', 'samsung', 'Câble Samsung USB-C vers USB-C', 'Câble USB-C Samsung', 'Câble de charge Samsung d''origine.', 'XAF', 12, 'manufacturer', 'Samsung', 'Garantie constructeur Samsung de 12 mois à compter de la livraison. Produit neuf, scellé.', 0,
    'Produit neuf livré scellé. Le client vérifie le produit à la remise ; la garantie constructeur s''applique ensuite.', 0, 1, true, 'approved', now(), now(), now()
  FROM h WHERE NOT EXISTS (SELECT 1 FROM store_products x WHERE x.shop_id = h.id AND x.name = 'Câble Samsung USB-C vers USB-C') RETURNING id),
v AS (INSERT INTO "store_product_variants" ("product_id", "storage", "ram", "config", "price_minor", "stock_on_hand")
  SELECT p.id, t.storage, t.ram, t.config, t.price, 999 FROM p, (VALUES (NULL, NULL, NULL, 5000)) AS t(storage, ram, config, price) RETURNING id)
INSERT INTO "store_product_photos" ("product_id", "object_key", "sort_order")
SELECT p.id, t.k, t.o FROM p, (VALUES ('unsplash:photo-1725304382197-663ae3864750', 0)) AS t(k, o);
--> statement-breakpoint
WITH h AS (SELECT id FROM store_shops WHERE is_house LIMIT 1),
p AS (INSERT INTO "store_products" ("shop_id", "category_code", "subcategory_code", "brand_code", "name", "model", "description", "currency_code",
  "warranty_months", "warranty_type", "warranty_provider", "warranty_terms", "return_days", "return_policy", "delivery_days_min", "delivery_days_max",
  "new_confirmed", "status", "submitted_at", "reviewed_at", "published_at")
  SELECT h.id, 'audio', 'earbuds', 'samsung', 'Samsung Galaxy Buds3', 'Galaxy Buds3', 'Écouteurs sans fil Samsung avec réduction de bruit.', 'XAF', 12, 'manufacturer', 'Samsung', 'Garantie constructeur Samsung de 12 mois à compter de la livraison. Produit neuf, scellé.', 0,
    'Produit neuf livré scellé. Le client vérifie le produit à la remise ; la garantie constructeur s''applique ensuite.', 0, 1, true, 'approved', now(), now(), now()
  FROM h WHERE NOT EXISTS (SELECT 1 FROM store_products x WHERE x.shop_id = h.id AND x.name = 'Samsung Galaxy Buds3') RETURNING id),
v AS (INSERT INTO "store_product_variants" ("product_id", "storage", "ram", "config", "price_minor", "stock_on_hand")
  SELECT p.id, t.storage, t.ram, t.config, t.price, 999 FROM p, (VALUES (NULL, NULL, NULL, 55000)) AS t(storage, ram, config, price) RETURNING id)
INSERT INTO "store_product_photos" ("product_id", "object_key", "sort_order")
SELECT p.id, t.k, t.o FROM p, (VALUES ('unsplash:photo-1598331668826-20cecc596b86', 0)) AS t(k, o);
