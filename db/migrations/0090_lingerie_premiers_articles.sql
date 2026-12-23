-- NOHIVO LINGERIE : premiers articles publiés par NOHIVO (Romaric, 2026-12-23 : « ajoute des images reel et des produits les
-- plus recherchés … des prix compétitifs »). Photos libres de droits Unsplash, prises à plat ou sur cintre, sans personne.
-- Prix de départ en FCFA, relevés le 23 décembre 2026 sur jumia.ci (soutiens-gorge 990 à 3 550 FCFA, lots de boxers 2 200 à
-- 4 600 FCFA, articles d'entrée de gamme importés) : « Standard » proche de ces prix, « Premium » pour une meilleure qualité.
-- L'administrateur et les fournisseurs les changent dans ADMIN › NOHIVO LINGERIE · Articles. Ajouts seulement.
--> statement-breakpoint
WITH h AS (SELECT id FROM store_shops WHERE is_house LIMIT 1),
p AS (INSERT INTO "store_products" ("shop_id", "category_code", "subcategory_code", "brand_code", "name", "model", "description", "currency_code",
  "warranty_months", "warranty_type", "warranty_provider", "warranty_terms", "return_days", "return_policy", "delivery_days_min", "delivery_days_max",
  "new_confirmed", "status", "submitted_at", "reviewed_at", "published_at", "audience")
  SELECT h.id, 'lingerie', 'lf-soutiens-gorge', 'sans-marque', 'Soutien-gorge en dentelle noir', 'Soutien-gorge en dentelle noir', 'Soutien-gorge en dentelle, bonnets légèrement rembourrés, bretelles réglables, fermeture à 3 crochets.', 'XAF', 12, 'commercial', 'NOHIVO',
    'Article neuf, livré dans un emballage neutre. Vérifiez-le à la remise.', 0,
    'Pour l''hygiène, pas de retour une fois l''emballage ouvert, sauf article défectueux.', 0, 1, true, 'approved', now(), now(), now(), 'femme'
  FROM h WHERE NOT EXISTS (SELECT 1 FROM store_products x WHERE x.shop_id = h.id AND x.name = 'Soutien-gorge en dentelle noir') RETURNING id),
v AS (INSERT INTO "store_product_variants" ("product_id", "config", "color", "size", "price_minor", "stock_on_hand")
  SELECT p.id, t.config, t.color, t.size, t.price, 999 FROM p, (VALUES ('Standard', 'Noir', '85B', 4500), ('Standard', 'Noir', '90B', 4500), ('Standard', 'Noir', '90C', 4500), ('Standard', 'Noir', '95C', 4500), ('Standard', 'Noir', '100C', 4500), ('Premium', 'Noir', '85B', 7500), ('Premium', 'Noir', '90B', 7500), ('Premium', 'Noir', '90C', 7500), ('Premium', 'Noir', '95C', 7500), ('Premium', 'Noir', '100C', 7500)) AS t(config, color, size, price) RETURNING id)
INSERT INTO "store_product_photos" ("product_id", "object_key", "sort_order")
SELECT p.id, t.k, t.o FROM p, (VALUES ('unsplash:photo-1584061554353-f8c337f5dbb9', 0), ('unsplash:photo-1599839770015-53df36f312a8', 1)) AS t(k, o);
--> statement-breakpoint
WITH h AS (SELECT id FROM store_shops WHERE is_house LIMIT 1),
p AS (INSERT INTO "store_products" ("shop_id", "category_code", "subcategory_code", "brand_code", "name", "model", "description", "currency_code",
  "warranty_months", "warranty_type", "warranty_provider", "warranty_terms", "return_days", "return_policy", "delivery_days_min", "delivery_days_max",
  "new_confirmed", "status", "submitted_at", "reviewed_at", "published_at", "audience")
  SELECT h.id, 'lingerie', 'lf-soutiens-gorge', 'sans-marque', 'Soutien-gorge blanc sans armature', 'Soutien-gorge blanc sans armature', 'Soutien-gorge doux sans armature, coton et dentelle, confortable pour tous les jours.', 'XAF', 12, 'commercial', 'NOHIVO',
    'Article neuf, livré dans un emballage neutre. Vérifiez-le à la remise.', 0,
    'Pour l''hygiène, pas de retour une fois l''emballage ouvert, sauf article défectueux.', 0, 1, true, 'approved', now(), now(), now(), 'femme'
  FROM h WHERE NOT EXISTS (SELECT 1 FROM store_products x WHERE x.shop_id = h.id AND x.name = 'Soutien-gorge blanc sans armature') RETURNING id),
v AS (INSERT INTO "store_product_variants" ("product_id", "config", "color", "size", "price_minor", "stock_on_hand")
  SELECT p.id, t.config, t.color, t.size, t.price, 999 FROM p, (VALUES ('Standard', 'Blanc', '85B', 3500), ('Standard', 'Blanc', '90B', 3500), ('Standard', 'Blanc', '90C', 3500), ('Standard', 'Blanc', '95C', 3500), ('Premium', 'Blanc', '85B', 6000), ('Premium', 'Blanc', '90B', 6000), ('Premium', 'Blanc', '90C', 6000), ('Premium', 'Blanc', '95C', 6000)) AS t(config, color, size, price) RETURNING id)
INSERT INTO "store_product_photos" ("product_id", "object_key", "sort_order")
SELECT p.id, t.k, t.o FROM p, (VALUES ('unsplash:photo-1587631550085-2d4bed859ea9', 0), ('unsplash:photo-1594631775771-890a902ae42d', 1)) AS t(k, o);
--> statement-breakpoint
WITH h AS (SELECT id FROM store_shops WHERE is_house LIMIT 1),
p AS (INSERT INTO "store_products" ("shop_id", "category_code", "subcategory_code", "brand_code", "name", "model", "description", "currency_code",
  "warranty_months", "warranty_type", "warranty_provider", "warranty_terms", "return_days", "return_policy", "delivery_days_min", "delivery_days_max",
  "new_confirmed", "status", "submitted_at", "reviewed_at", "published_at", "audience")
  SELECT h.id, 'lingerie', 'lf-soutiens-gorge', 'sans-marque', 'Soutien-gorge rembourré classique', 'Soutien-gorge rembourré classique', 'Soutien-gorge rembourré à armatures, forme invisible sous les vêtements.', 'XAF', 12, 'commercial', 'NOHIVO',
    'Article neuf, livré dans un emballage neutre. Vérifiez-le à la remise.', 0,
    'Pour l''hygiène, pas de retour une fois l''emballage ouvert, sauf article défectueux.', 0, 1, true, 'approved', now(), now(), now(), 'femme'
  FROM h WHERE NOT EXISTS (SELECT 1 FROM store_products x WHERE x.shop_id = h.id AND x.name = 'Soutien-gorge rembourré classique') RETURNING id),
v AS (INSERT INTO "store_product_variants" ("product_id", "config", "color", "size", "price_minor", "stock_on_hand")
  SELECT p.id, t.config, t.color, t.size, t.price, 999 FROM p, (VALUES ('Standard', 'Noir', '85B', 4000), ('Standard', 'Noir', '90B', 4000), ('Standard', 'Noir', '90C', 4000), ('Standard', 'Noir', '95C', 4000), ('Standard', 'Noir', '100D', 4000), ('Standard', 'Chair', '85B', 4000), ('Standard', 'Chair', '90B', 4000), ('Standard', 'Chair', '90C', 4000), ('Standard', 'Chair', '95C', 4000), ('Standard', 'Chair', '100D', 4000), ('Premium', 'Noir', '85B', 6500), ('Premium', 'Noir', '90B', 6500), ('Premium', 'Noir', '90C', 6500), ('Premium', 'Noir', '95C', 6500), ('Premium', 'Noir', '100D', 6500), ('Premium', 'Chair', '85B', 6500), ('Premium', 'Chair', '90B', 6500), ('Premium', 'Chair', '90C', 6500), ('Premium', 'Chair', '95C', 6500), ('Premium', 'Chair', '100D', 6500)) AS t(config, color, size, price) RETURNING id)
INSERT INTO "store_product_photos" ("product_id", "object_key", "sort_order")
SELECT p.id, t.k, t.o FROM p, (VALUES ('unsplash:photo-1572358764342-612d02e2d2d2', 0)) AS t(k, o);
--> statement-breakpoint
WITH h AS (SELECT id FROM store_shops WHERE is_house LIMIT 1),
p AS (INSERT INTO "store_products" ("shop_id", "category_code", "subcategory_code", "brand_code", "name", "model", "description", "currency_code",
  "warranty_months", "warranty_type", "warranty_provider", "warranty_terms", "return_days", "return_policy", "delivery_days_min", "delivery_days_max",
  "new_confirmed", "status", "submitted_at", "reviewed_at", "published_at", "audience")
  SELECT h.id, 'lingerie', 'lf-brassieres', 'sans-marque', 'Bralette en dentelle bordeaux', 'Bralette en dentelle bordeaux', 'Bralette sans armature en dentelle, bordure élastique, se porte aussi sous un top ouvert.', 'XAF', 12, 'commercial', 'NOHIVO',
    'Article neuf, livré dans un emballage neutre. Vérifiez-le à la remise.', 0,
    'Pour l''hygiène, pas de retour une fois l''emballage ouvert, sauf article défectueux.', 0, 1, true, 'approved', now(), now(), now(), 'femme'
  FROM h WHERE NOT EXISTS (SELECT 1 FROM store_products x WHERE x.shop_id = h.id AND x.name = 'Bralette en dentelle bordeaux') RETURNING id),
v AS (INSERT INTO "store_product_variants" ("product_id", "config", "color", "size", "price_minor", "stock_on_hand")
  SELECT p.id, t.config, t.color, t.size, t.price, 999 FROM p, (VALUES ('Standard', 'Bordeaux', 'S', 3000), ('Standard', 'Bordeaux', 'M', 3000), ('Standard', 'Bordeaux', 'L', 3000), ('Standard', 'Bordeaux', 'XL', 3000), ('Premium', 'Bordeaux', 'S', 5000), ('Premium', 'Bordeaux', 'M', 5000), ('Premium', 'Bordeaux', 'L', 5000), ('Premium', 'Bordeaux', 'XL', 5000)) AS t(config, color, size, price) RETURNING id)
INSERT INTO "store_product_photos" ("product_id", "object_key", "sort_order")
SELECT p.id, t.k, t.o FROM p, (VALUES ('unsplash:photo-1572109754335-3807540beef2', 0)) AS t(k, o);
--> statement-breakpoint
WITH h AS (SELECT id FROM store_shops WHERE is_house LIMIT 1),
p AS (INSERT INTO "store_products" ("shop_id", "category_code", "subcategory_code", "brand_code", "name", "model", "description", "currency_code",
  "warranty_months", "warranty_type", "warranty_provider", "warranty_terms", "return_days", "return_policy", "delivery_days_min", "delivery_days_max",
  "new_confirmed", "status", "submitted_at", "reviewed_at", "published_at", "audience")
  SELECT h.id, 'lingerie', 'lf-ensembles-de-lingerie', 'sans-marque', 'Ensemble soutien-gorge et culotte', 'Ensemble soutien-gorge et culotte', 'Ensemble assorti : soutien-gorge et culotte, plusieurs couleurs.', 'XAF', 12, 'commercial', 'NOHIVO',
    'Article neuf, livré dans un emballage neutre. Vérifiez-le à la remise.', 0,
    'Pour l''hygiène, pas de retour une fois l''emballage ouvert, sauf article défectueux.', 0, 1, true, 'approved', now(), now(), now(), 'femme'
  FROM h WHERE NOT EXISTS (SELECT 1 FROM store_products x WHERE x.shop_id = h.id AND x.name = 'Ensemble soutien-gorge et culotte') RETURNING id),
v AS (INSERT INTO "store_product_variants" ("product_id", "config", "color", "size", "price_minor", "stock_on_hand")
  SELECT p.id, t.config, t.color, t.size, t.price, 999 FROM p, (VALUES ('Standard', 'Noir', 'S', 6000), ('Standard', 'Noir', 'M', 6000), ('Standard', 'Noir', 'L', 6000), ('Standard', 'Noir', 'XL', 6000), ('Standard', 'Rose', 'S', 6000), ('Standard', 'Rose', 'M', 6000), ('Standard', 'Rose', 'L', 6000), ('Standard', 'Rose', 'XL', 6000), ('Standard', 'Blanc', 'S', 6000), ('Standard', 'Blanc', 'M', 6000), ('Standard', 'Blanc', 'L', 6000), ('Standard', 'Blanc', 'XL', 6000), ('Premium', 'Noir', 'S', 9500), ('Premium', 'Noir', 'M', 9500), ('Premium', 'Noir', 'L', 9500), ('Premium', 'Noir', 'XL', 9500), ('Premium', 'Rose', 'S', 9500), ('Premium', 'Rose', 'M', 9500), ('Premium', 'Rose', 'L', 9500), ('Premium', 'Rose', 'XL', 9500), ('Premium', 'Blanc', 'S', 9500), ('Premium', 'Blanc', 'M', 9500), ('Premium', 'Blanc', 'L', 9500), ('Premium', 'Blanc', 'XL', 9500)) AS t(config, color, size, price) RETURNING id)
INSERT INTO "store_product_photos" ("product_id", "object_key", "sort_order")
SELECT p.id, t.k, t.o FROM p, (VALUES ('unsplash:photo-1568441556126-f36ae0900180', 0)) AS t(k, o);
--> statement-breakpoint
WITH h AS (SELECT id FROM store_shops WHERE is_house LIMIT 1),
p AS (INSERT INTO "store_products" ("shop_id", "category_code", "subcategory_code", "brand_code", "name", "model", "description", "currency_code",
  "warranty_months", "warranty_type", "warranty_provider", "warranty_terms", "return_days", "return_policy", "delivery_days_min", "delivery_days_max",
  "new_confirmed", "status", "submitted_at", "reviewed_at", "published_at", "audience")
  SELECT h.id, 'lingerie', 'lf-lingerie-en-dentelle', 'sans-marque', 'Soutien-gorge dentelle et fleurs', 'Soutien-gorge dentelle et fleurs', 'Dentelle fine à motif floral, bretelles fines réglables.', 'XAF', 12, 'commercial', 'NOHIVO',
    'Article neuf, livré dans un emballage neutre. Vérifiez-le à la remise.', 0,
    'Pour l''hygiène, pas de retour une fois l''emballage ouvert, sauf article défectueux.', 0, 1, true, 'approved', now(), now(), now(), 'femme'
  FROM h WHERE NOT EXISTS (SELECT 1 FROM store_products x WHERE x.shop_id = h.id AND x.name = 'Soutien-gorge dentelle et fleurs') RETURNING id),
v AS (INSERT INTO "store_product_variants" ("product_id", "config", "color", "size", "price_minor", "stock_on_hand")
  SELECT p.id, t.config, t.color, t.size, t.price, 999 FROM p, (VALUES ('Standard', 'Noir', '85B', 5000), ('Standard', 'Noir', '90B', 5000), ('Standard', 'Noir', '90C', 5000), ('Standard', 'Noir', '95C', 5000), ('Premium', 'Noir', '85B', 8500), ('Premium', 'Noir', '90B', 8500), ('Premium', 'Noir', '90C', 8500), ('Premium', 'Noir', '95C', 8500)) AS t(config, color, size, price) RETURNING id)
INSERT INTO "store_product_photos" ("product_id", "object_key", "sort_order")
SELECT p.id, t.k, t.o FROM p, (VALUES ('unsplash:photo-1599836641623-a596a2c44abc', 0)) AS t(k, o);
--> statement-breakpoint
WITH h AS (SELECT id FROM store_shops WHERE is_house LIMIT 1),
p AS (INSERT INTO "store_products" ("shop_id", "category_code", "subcategory_code", "brand_code", "name", "model", "description", "currency_code",
  "warranty_months", "warranty_type", "warranty_provider", "warranty_terms", "return_days", "return_policy", "delivery_days_min", "delivery_days_max",
  "new_confirmed", "status", "submitted_at", "reviewed_at", "published_at", "audience")
  SELECT h.id, 'lingerie', 'lf-pyjamas-femme', 'sans-marque', 'Pyjama femme bleu ciel', 'Pyjama femme bleu ciel', 'Pyjama chemise et pantalon, liseré blanc, tissu léger pour la chaleur.', 'XAF', 12, 'commercial', 'NOHIVO',
    'Article neuf, livré dans un emballage neutre. Vérifiez-le à la remise.', 0,
    'Pour l''hygiène, pas de retour une fois l''emballage ouvert, sauf article défectueux.', 0, 1, true, 'approved', now(), now(), now(), 'femme'
  FROM h WHERE NOT EXISTS (SELECT 1 FROM store_products x WHERE x.shop_id = h.id AND x.name = 'Pyjama femme bleu ciel') RETURNING id),
v AS (INSERT INTO "store_product_variants" ("product_id", "config", "color", "size", "price_minor", "stock_on_hand")
  SELECT p.id, t.config, t.color, t.size, t.price, 999 FROM p, (VALUES ('Coton', 'Bleu ciel', 'S', 7500), ('Coton', 'Bleu ciel', 'M', 7500), ('Coton', 'Bleu ciel', 'L', 7500), ('Coton', 'Bleu ciel', 'XL', 7500), ('Coton', 'Bleu ciel', 'XXL', 7500), ('Satin', 'Bleu ciel', 'S', 12000), ('Satin', 'Bleu ciel', 'M', 12000), ('Satin', 'Bleu ciel', 'L', 12000), ('Satin', 'Bleu ciel', 'XL', 12000), ('Satin', 'Bleu ciel', 'XXL', 12000)) AS t(config, color, size, price) RETURNING id)
INSERT INTO "store_product_photos" ("product_id", "object_key", "sort_order")
SELECT p.id, t.k, t.o FROM p, (VALUES ('unsplash:photo-1768696082915-bdc6774f94c7', 0)) AS t(k, o);
--> statement-breakpoint
WITH h AS (SELECT id FROM store_shops WHERE is_house LIMIT 1),
p AS (INSERT INTO "store_products" ("shop_id", "category_code", "subcategory_code", "brand_code", "name", "model", "description", "currency_code",
  "warranty_months", "warranty_type", "warranty_provider", "warranty_terms", "return_days", "return_policy", "delivery_days_min", "delivery_days_max",
  "new_confirmed", "status", "submitted_at", "reviewed_at", "published_at", "audience")
  SELECT h.id, 'lingerie', 'lf-peignoirs', 'sans-marque', 'Peignoir femme', 'Peignoir femme', 'Peignoir long avec ceinture, doux et léger.', 'XAF', 12, 'commercial', 'NOHIVO',
    'Article neuf, livré dans un emballage neutre. Vérifiez-le à la remise.', 0,
    'Pour l''hygiène, pas de retour une fois l''emballage ouvert, sauf article défectueux.', 0, 1, true, 'approved', now(), now(), now(), 'femme'
  FROM h WHERE NOT EXISTS (SELECT 1 FROM store_products x WHERE x.shop_id = h.id AND x.name = 'Peignoir femme') RETURNING id),
v AS (INSERT INTO "store_product_variants" ("product_id", "config", "color", "size", "price_minor", "stock_on_hand")
  SELECT p.id, t.config, t.color, t.size, t.price, 999 FROM p, (VALUES ('Standard', 'Blanc', 'S/M', 9000), ('Standard', 'Blanc', 'L/XL', 9000), ('Standard', 'Rose', 'S/M', 9000), ('Standard', 'Rose', 'L/XL', 9000), ('Premium', 'Blanc', 'S/M', 15000), ('Premium', 'Blanc', 'L/XL', 15000), ('Premium', 'Rose', 'S/M', 15000), ('Premium', 'Rose', 'L/XL', 15000)) AS t(config, color, size, price) RETURNING id)
INSERT INTO "store_product_photos" ("product_id", "object_key", "sort_order")
SELECT p.id, t.k, t.o FROM p, (VALUES ('unsplash:photo-1736697421338-c361795c7191', 0)) AS t(k, o);
--> statement-breakpoint
WITH h AS (SELECT id FROM store_shops WHERE is_house LIMIT 1),
p AS (INSERT INTO "store_products" ("shop_id", "category_code", "subcategory_code", "brand_code", "name", "model", "description", "currency_code",
  "warranty_months", "warranty_type", "warranty_provider", "warranty_terms", "return_days", "return_policy", "delivery_days_min", "delivery_days_max",
  "new_confirmed", "status", "submitted_at", "reviewed_at", "published_at", "audience")
  SELECT h.id, 'lingerie', 'lh-boxers', 'sans-marque', 'Lot de 4 boxers en coton', 'Lot de 4 boxers en coton', '4 boxers en coton respirant, ceinture élastique douce.', 'XAF', 12, 'commercial', 'NOHIVO',
    'Article neuf, livré dans un emballage neutre. Vérifiez-le à la remise.', 0,
    'Pour l''hygiène, pas de retour une fois l''emballage ouvert, sauf article défectueux.', 0, 1, true, 'approved', now(), now(), now(), 'homme'
  FROM h WHERE NOT EXISTS (SELECT 1 FROM store_products x WHERE x.shop_id = h.id AND x.name = 'Lot de 4 boxers en coton') RETURNING id),
v AS (INSERT INTO "store_product_variants" ("product_id", "config", "color", "size", "price_minor", "stock_on_hand")
  SELECT p.id, t.config, t.color, t.size, t.price, 999 FROM p, (VALUES ('Standard', 'Assortis', 'M', 4000), ('Standard', 'Assortis', 'L', 4000), ('Standard', 'Assortis', 'XL', 4000), ('Standard', 'Assortis', 'XXL', 4000), ('Premium', 'Assortis', 'M', 6500), ('Premium', 'Assortis', 'L', 6500), ('Premium', 'Assortis', 'XL', 6500), ('Premium', 'Assortis', 'XXL', 6500)) AS t(config, color, size, price) RETURNING id)
INSERT INTO "store_product_photos" ("product_id", "object_key", "sort_order")
SELECT p.id, t.k, t.o FROM p, (VALUES ('unsplash:photo-1640765937555-6f413ed1d936', 0)) AS t(k, o);
--> statement-breakpoint
WITH h AS (SELECT id FROM store_shops WHERE is_house LIMIT 1),
p AS (INSERT INTO "store_products" ("shop_id", "category_code", "subcategory_code", "brand_code", "name", "model", "description", "currency_code",
  "warranty_months", "warranty_type", "warranty_provider", "warranty_terms", "return_days", "return_policy", "delivery_days_min", "delivery_days_max",
  "new_confirmed", "status", "submitted_at", "reviewed_at", "published_at", "audience")
  SELECT h.id, 'lingerie', 'lh-boxers', 'sans-marque', 'Lot de 2 boxers noir et blanc', 'Lot de 2 boxers noir et blanc', '2 boxers longs, coton extensible, coutures plates.', 'XAF', 12, 'commercial', 'NOHIVO',
    'Article neuf, livré dans un emballage neutre. Vérifiez-le à la remise.', 0,
    'Pour l''hygiène, pas de retour une fois l''emballage ouvert, sauf article défectueux.', 0, 1, true, 'approved', now(), now(), now(), 'homme'
  FROM h WHERE NOT EXISTS (SELECT 1 FROM store_products x WHERE x.shop_id = h.id AND x.name = 'Lot de 2 boxers noir et blanc') RETURNING id),
v AS (INSERT INTO "store_product_variants" ("product_id", "config", "color", "size", "price_minor", "stock_on_hand")
  SELECT p.id, t.config, t.color, t.size, t.price, 999 FROM p, (VALUES ('Standard', 'Noir et blanc', 'M', 3000), ('Standard', 'Noir et blanc', 'L', 3000), ('Standard', 'Noir et blanc', 'XL', 3000), ('Standard', 'Noir et blanc', 'XXL', 3000), ('Premium', 'Noir et blanc', 'M', 5000), ('Premium', 'Noir et blanc', 'L', 5000), ('Premium', 'Noir et blanc', 'XL', 5000), ('Premium', 'Noir et blanc', 'XXL', 5000)) AS t(config, color, size, price) RETURNING id)
INSERT INTO "store_product_photos" ("product_id", "object_key", "sort_order")
SELECT p.id, t.k, t.o FROM p, (VALUES ('unsplash:photo-1601393709771-3938c63d41a6', 0), ('unsplash:photo-1601393710008-984348f7447b', 1)) AS t(k, o);
--> statement-breakpoint
WITH h AS (SELECT id FROM store_shops WHERE is_house LIMIT 1),
p AS (INSERT INTO "store_products" ("shop_id", "category_code", "subcategory_code", "brand_code", "name", "model", "description", "currency_code",
  "warranty_months", "warranty_type", "warranty_provider", "warranty_terms", "return_days", "return_policy", "delivery_days_min", "delivery_days_max",
  "new_confirmed", "status", "submitted_at", "reviewed_at", "published_at", "audience")
  SELECT h.id, 'lingerie', 'lh-pyjamas-homme', 'sans-marque', 'Pantalon de pyjama homme à carreaux', 'Pantalon de pyjama homme à carreaux', 'Pantalon de pyjama à carreaux, taille élastique avec cordon.', 'XAF', 12, 'commercial', 'NOHIVO',
    'Article neuf, livré dans un emballage neutre. Vérifiez-le à la remise.', 0,
    'Pour l''hygiène, pas de retour une fois l''emballage ouvert, sauf article défectueux.', 0, 1, true, 'approved', now(), now(), now(), 'homme'
  FROM h WHERE NOT EXISTS (SELECT 1 FROM store_products x WHERE x.shop_id = h.id AND x.name = 'Pantalon de pyjama homme à carreaux') RETURNING id),
v AS (INSERT INTO "store_product_variants" ("product_id", "config", "color", "size", "price_minor", "stock_on_hand")
  SELECT p.id, t.config, t.color, t.size, t.price, 999 FROM p, (VALUES ('Coton', 'Noir et blanc', 'M', 6000), ('Coton', 'Noir et blanc', 'L', 6000), ('Coton', 'Noir et blanc', 'XL', 6000), ('Coton', 'Noir et blanc', 'XXL', 6000), ('Flanelle', 'Noir et blanc', 'M', 9000), ('Flanelle', 'Noir et blanc', 'L', 9000), ('Flanelle', 'Noir et blanc', 'XL', 9000), ('Flanelle', 'Noir et blanc', 'XXL', 9000)) AS t(config, color, size, price) RETURNING id)
INSERT INTO "store_product_photos" ("product_id", "object_key", "sort_order")
SELECT p.id, t.k, t.o FROM p, (VALUES ('unsplash:photo-1641745921163-f37a8b734c90', 0)) AS t(k, o);
--> statement-breakpoint
WITH h AS (SELECT id FROM store_shops WHERE is_house LIMIT 1),
p AS (INSERT INTO "store_products" ("shop_id", "category_code", "subcategory_code", "brand_code", "name", "model", "description", "currency_code",
  "warranty_months", "warranty_type", "warranty_provider", "warranty_terms", "return_days", "return_policy", "delivery_days_min", "delivery_days_max",
  "new_confirmed", "status", "submitted_at", "reviewed_at", "published_at", "audience")
  SELECT h.id, 'lingerie', 'lh-robes-de-chambre', 'sans-marque', 'Robe de chambre homme', 'Robe de chambre homme', 'Robe de chambre longue avec ceinture et poches.', 'XAF', 12, 'commercial', 'NOHIVO',
    'Article neuf, livré dans un emballage neutre. Vérifiez-le à la remise.', 0,
    'Pour l''hygiène, pas de retour une fois l''emballage ouvert, sauf article défectueux.', 0, 1, true, 'approved', now(), now(), now(), 'homme'
  FROM h WHERE NOT EXISTS (SELECT 1 FROM store_products x WHERE x.shop_id = h.id AND x.name = 'Robe de chambre homme') RETURNING id),
v AS (INSERT INTO "store_product_variants" ("product_id", "config", "color", "size", "price_minor", "stock_on_hand")
  SELECT p.id, t.config, t.color, t.size, t.price, 999 FROM p, (VALUES ('Standard', 'Bleu nuit', 'M/L', 12000), ('Standard', 'Bleu nuit', 'XL/XXL', 12000), ('Premium', 'Bleu nuit', 'M/L', 18000), ('Premium', 'Bleu nuit', 'XL/XXL', 18000)) AS t(config, color, size, price) RETURNING id)
INSERT INTO "store_product_photos" ("product_id", "object_key", "sort_order")
SELECT p.id, t.k, t.o FROM p, (VALUES ('unsplash:photo-1755427116601-0a0d318aba39', 0)) AS t(k, o);
