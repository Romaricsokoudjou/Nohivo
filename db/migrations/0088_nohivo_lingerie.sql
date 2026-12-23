-- NOHIVO LINGERIE, étape 1 (Romaric, 2026-12-23 : « NOHIVO LINGERIE homme et femme … Je te laisse la créativité », puis
-- « Construis » sur le plan et la maquette). Les fournisseurs ont leur appli NOHIVO LINGERIE (/lingerie) ; les clients
-- achètent dans NOHIVO, dans l'espace « Intime » réservé aux adultes, absent de la Boutique, de la recherche et de l'accueil.
-- Ajouts seulement : la contrainte des genres de catégories est élargie, rien n'est changé ni supprimé.
ALTER TABLE "store_categories" DROP CONSTRAINT IF EXISTS "store_categories_kind_ck";
--> statement-breakpoint
ALTER TABLE "store_categories" ADD CONSTRAINT "store_categories_kind_ck" CHECK ("kind" IN ('phone', 'tablet', 'computer', 'accessory', 'fashion', 'intimate'));
--> statement-breakpoint
-- Rayon Lingerie de la Boutique (Romaric, 16:43 : « tu ajoutes lingerie dans store, et tu classes la lingerie par catégorie,
-- tous les accessoires doivent être par catégorie, pas de mélange »). "adult" : catégorie réservée aux 18 ans et plus (jeux,
-- sex toys, gourmandises), montrée seulement après la porte de l'âge et dans les pays où l'administrateur l'a ouverte.
-- "app" : l'appli des fournisseurs qui gère la catégorie (store ou lingerie). Les fournisseurs LINGERIE peuvent ajouter des
-- sous-catégories sous ces familles.
ALTER TABLE "store_categories" ADD COLUMN IF NOT EXISTS "adult" boolean DEFAULT false NOT NULL;
--> statement-breakpoint
ALTER TABLE "store_categories" ADD COLUMN IF NOT EXISTS "app" varchar(12) DEFAULT 'store' NOT NULL;
--> statement-breakpoint
ALTER TABLE "store_categories" ADD COLUMN IF NOT EXISTS "created_by" uuid REFERENCES "users"("id") ON DELETE SET NULL;
--> statement-breakpoint
INSERT INTO "store_categories" ("code", "parent_code", "kind", "name_fr", "name_en", "photo", "sort_order", "adult", "app") VALUES
('lingerie', NULL, 'intimate', 'Lingerie', 'Lingerie', NULL, 20, false, 'lingerie')
ON CONFLICT ("code") DO NOTHING;
--> statement-breakpoint
INSERT INTO "store_categories" ("code", "parent_code", "kind", "name_fr", "name_en", "photo", "sort_order", "adult", "app") VALUES
('lingerie-femme', 'lingerie', 'intimate', 'Lingerie femme', 'Women''s lingerie', NULL, 1, false, 'lingerie'),
('lingerie-homme', 'lingerie', 'intimate', 'Lingerie homme', 'Men''s underwear', NULL, 2, false, 'lingerie'),
('lingerie-nuit', 'lingerie', 'intimate', 'Nuisettes et pyjamas', 'Nightwear', NULL, 3, false, 'lingerie'),
('lingerie-bien-etre', 'lingerie', 'intimate', 'Lubrifiants et huiles', 'Lubricants and oils', NULL, 4, false, 'lingerie'),
('lingerie-jeux', 'lingerie', 'intimate', 'Jeux coquins', 'Adult games', NULL, 5, true, 'lingerie'),
('lingerie-sextoys', 'lingerie', 'intimate', 'Sex toys', 'Sex toys', NULL, 6, true, 'lingerie'),
('lingerie-gourmandises', 'lingerie', 'intimate', 'Cafés et bonbons', 'Coffees and sweets', NULL, 7, true, 'lingerie')
ON CONFLICT ("code") DO NOTHING;
--> statement-breakpoint
-- Un produit de la maison NOHIVO publié par un fournisseur LINGERIE : qui l'a mis en ligne (l'administration peut le retirer).
ALTER TABLE "store_products" ADD COLUMN IF NOT EXISTS "published_by" uuid REFERENCES "users"("id") ON DELETE SET NULL;
--> statement-breakpoint
-- Numéro d'autorisation sanitaire (visa, NPN…) d'un produit qui se mange : sans lui, un café ou un bonbon n'est pas montré.
ALTER TABLE "store_products" ADD COLUMN IF NOT EXISTS "authorization_number" varchar(80);
--> statement-breakpoint
-- Secteurs des fournisseurs : chaque secteur appartient à une appli. Lingerie et sex toys passent de STORE à NOHIVO LINGERIE.
ALTER TABLE "store_sectors" ADD COLUMN IF NOT EXISTS "app" varchar(12) DEFAULT 'store' NOT NULL;
--> statement-breakpoint
UPDATE "store_sectors" SET "app" = 'lingerie' WHERE "code" IN ('lingerie', 'adult');
--> statement-breakpoint
INSERT INTO "store_sectors" ("code", "name_fr", "name_en", "adult", "restaurant", "sort_order", "app") VALUES
('intimate-wellness', 'Bien-être intime (gels, huiles de massage)', 'Intimate wellness (gels, massage oils)', true, false, 30, 'lingerie'),
('intimate-treats', 'Gourmandises adultes (avec autorisation)', 'Adult treats (with authorization)', true, false, 31, 'lingerie')
ON CONFLICT ("code") DO NOTHING;
--> statement-breakpoint
-- Côté client : l'âge confirmé (18 ans ou plus, une seule fois ; la date de naissance n'est pas gardée) et la discrétion.
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "intimate_adult_at" timestamp with time zone;
--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "intimate_hidden" boolean DEFAULT false NOT NULL;
--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "intimate_hide_names" boolean DEFAULT true NOT NULL;
--> statement-breakpoint
-- Catégories adultes (jeux, sex toys, cafés et bonbons) par pays, réglées dans ADMIN › Lingerie : "adult" ouvre le pays,
-- "closed" ferme une catégorie précise. Sans ligne pour un pays : fermé. Au départ : ouvert au Cameroun, au Canada et en RD Congo.
INSERT INTO "platform_settings" ("key", "value", "updated_at") VALUES
('intimate_rules', '{"CM":{"adult":true,"closed":[]},"CA":{"adult":true,"closed":[]},"CD":{"adult":true,"closed":[]}}'::jsonb, now())
ON CONFLICT ("key") DO NOTHING;
--> statement-breakpoint
-- Marque par défaut des articles publiés sans marque par un fournisseur LINGERIE.
INSERT INTO "store_brands" ("code", "name", "sort_order") VALUES ('sans-marque', 'Sans marque', 999)
ON CONFLICT ("code") DO NOTHING;
--> statement-breakpoint
-- Promotions (Romaric, 16:43) : « l'administrateur … écrit le nom d'un produit et clique sur promo, choisit un nombre de jours,
-- automatiquement tu dois faire circuler le produit dans cette zone » ; « chaque vendredi … un Black friday … 15 % sur tous
-- les articles qui n'ont pas été vraiment vendus durant la semaine ». "kind" : shop (boutique), admin (outil promo ADMIN),
-- black_friday (automatique). "zone" : pays ou villes où la bannière Promotions montre le produit ; vide = partout.
ALTER TABLE "store_promotions" ADD COLUMN IF NOT EXISTS "kind" varchar(14) DEFAULT 'shop' NOT NULL;
--> statement-breakpoint
ALTER TABLE "store_promotions" ADD COLUMN IF NOT EXISTS "zone" jsonb;
--> statement-breakpoint
-- Black Friday : réglage (actif, remise, ventes maximum de la semaine pour être concerné).
INSERT INTO "platform_settings" ("key", "value", "updated_at") VALUES
('black_friday', '{"enabled":true,"percentBp":1500,"maxSold":1}'::jsonb, now())
ON CONFLICT ("key") DO NOTHING;
