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
-- Rayons sous les sous-catégories : "family" = la catégorie de 2e niveau dont ils dépendent (c'est elle que l'administrateur
-- ferme par pays) ; "audience" = femme ou homme : la catégorie ne se montre que de ce côté et ses articles en sont (vide : les
-- deux côtés ont la catégorie, chaque article est pour l'un ou pour l'autre).
ALTER TABLE "store_categories" ADD COLUMN IF NOT EXISTS "family" varchar(40) REFERENCES "store_categories"("code");
--> statement-breakpoint
ALTER TABLE "store_categories" ADD COLUMN IF NOT EXISTS "audience" varchar(6);
--> statement-breakpoint
INSERT INTO "store_categories" ("code", "parent_code", "kind", "name_fr", "name_en", "photo", "sort_order", "adult", "app") VALUES
('lingerie', NULL, 'intimate', 'Lingerie', 'Lingerie', NULL, 20, false, 'lingerie')
ON CONFLICT ("code") DO NOTHING;
--> statement-breakpoint
INSERT INTO "store_categories" ("code", "parent_code", "kind", "name_fr", "name_en", "photo", "sort_order", "adult", "app") VALUES
('lingerie-femme', 'lingerie', 'intimate', 'Lingerie femme', 'Women''s lingerie', NULL, 1, false, 'lingerie'),
('lingerie-homme', 'lingerie', 'intimate', 'Lingerie homme', 'Men''s lingerie', NULL, 2, false, 'lingerie'),
('lingerie-accessoires', 'lingerie', 'intimate', 'Accessoires de lingerie', 'Lingerie accessories', NULL, 3, false, 'lingerie'),
('lingerie-bien-etre', 'lingerie', 'intimate', 'Lubrifiants et huiles', 'Lubricants and oils', NULL, 4, false, 'lingerie'),
('lingerie-jeux', 'lingerie', 'intimate', 'Jeux coquins', 'Adult games', NULL, 5, true, 'lingerie'),
('lingerie-gourmandises', 'lingerie', 'intimate', 'Cafés et bonbons', 'Coffees and sweets', NULL, 7, true, 'lingerie')
ON CONFLICT ("code") DO NOTHING;
--> statement-breakpoint
-- « Jouets & accessoires +18 » (Romaric, 16:22, sa liste telle quelle) : 7 sous-catégories et leurs rayons, tous réservés
-- aux 18 ans et plus. Un même nom dans deux sous-catégories (« Stimulateurs connectés », « Stimulateurs prostatiques ») a
-- un rayon dans chacune.
INSERT INTO "store_categories" ("code", "parent_code", "kind", "name_fr", "name_en", "photo", "sort_order", "adult", "app", "family", "audience") VALUES
('lingerie-jouets', 'lingerie', 'intimate', 'Jouets & accessoires +18', 'Toys & accessories 18+', NULL, 6, true, 'lingerie', NULL, NULL),
('lj-femmes', 'lingerie-jouets', 'intimate', 'Sextoys pour femmes', 'Sex toys for women', NULL, 1, true, 'lingerie', 'lingerie-jouets', 'femme'),
('lj-femmes-vibromasseurs-classiques', 'lj-femmes', 'intimate', 'Vibromasseurs classiques', 'Vibromasseurs classiques', NULL, 1, true, 'lingerie', 'lingerie-jouets', 'femme'),
('lj-femmes-vibromasseurs-rabbit', 'lj-femmes', 'intimate', 'Vibromasseurs rabbit', 'Vibromasseurs rabbit', NULL, 2, true, 'lingerie', 'lingerie-jouets', 'femme'),
('lj-femmes-stimulateurs-clitoridiens', 'lj-femmes', 'intimate', 'Stimulateurs clitoridiens', 'Stimulateurs clitoridiens', NULL, 3, true, 'lingerie', 'lingerie-jouets', 'femme'),
('lj-femmes-stimulateurs-a-aspiration', 'lj-femmes', 'intimate', 'Stimulateurs à aspiration', 'Stimulateurs à aspiration', NULL, 4, true, 'lingerie', 'lingerie-jouets', 'femme'),
('lj-femmes-vibromasseurs-point-g', 'lj-femmes', 'intimate', 'Vibromasseurs point G', 'Vibromasseurs point G', NULL, 5, true, 'lingerie', 'lingerie-jouets', 'femme'),
('lj-femmes-vibromasseurs-doubles', 'lj-femmes', 'intimate', 'Vibromasseurs doubles', 'Vibromasseurs doubles', NULL, 6, true, 'lingerie', 'lingerie-jouets', 'femme'),
('lj-femmes-vibromasseurs-miniatures', 'lj-femmes', 'intimate', 'Vibromasseurs miniatures', 'Vibromasseurs miniatures', NULL, 7, true, 'lingerie', 'lingerie-jouets', 'femme'),
('lj-femmes-vibromasseurs-waterproof', 'lj-femmes', 'intimate', 'Vibromasseurs waterproof', 'Vibromasseurs waterproof', NULL, 8, true, 'lingerie', 'lingerie-jouets', 'femme'),
('lj-femmes-dildos-godemiches', 'lj-femmes', 'intimate', 'Dildos (godemichés)', 'Dildos (godemichés)', NULL, 9, true, 'lingerie', 'lingerie-jouets', 'femme'),
('lj-femmes-dildos-realistes', 'lj-femmes', 'intimate', 'Dildos réalistes', 'Dildos réalistes', NULL, 10, true, 'lingerie', 'lingerie-jouets', 'femme'),
('lj-femmes-dildos-en-silicone', 'lj-femmes', 'intimate', 'Dildos en silicone', 'Dildos en silicone', NULL, 11, true, 'lingerie', 'lingerie-jouets', 'femme'),
('lj-femmes-dildos-ventouse', 'lj-femmes', 'intimate', 'Dildos ventouse', 'Dildos ventouse', NULL, 12, true, 'lingerie', 'lingerie-jouets', 'femme'),
('lj-femmes-boules-de-geisha', 'lj-femmes', 'intimate', 'Boules de geisha', 'Boules de geisha', NULL, 13, true, 'lingerie', 'lingerie-jouets', 'femme'),
('lj-femmes-oeufs-vibrants', 'lj-femmes', 'intimate', 'Œufs vibrants', 'Œufs vibrants', NULL, 14, true, 'lingerie', 'lingerie-jouets', 'femme'),
('lj-femmes-stimulateurs-connectes', 'lj-femmes', 'intimate', 'Stimulateurs connectés', 'Stimulateurs connectés', NULL, 15, true, 'lingerie', 'lingerie-jouets', 'femme'),
('lj-hommes', 'lingerie-jouets', 'intimate', 'Sextoys pour hommes', 'Sex toys for men', NULL, 2, true, 'lingerie', 'lingerie-jouets', 'homme'),
('lj-hommes-masturbateurs-masculins', 'lj-hommes', 'intimate', 'Masturbateurs masculins', 'Masturbateurs masculins', NULL, 1, true, 'lingerie', 'lingerie-jouets', 'homme'),
('lj-hommes-gaines-masturbatrices', 'lj-hommes', 'intimate', 'Gaines masturbatrices', 'Gaines masturbatrices', NULL, 2, true, 'lingerie', 'lingerie-jouets', 'homme'),
('lj-hommes-masturbateurs-automatiques', 'lj-hommes', 'intimate', 'Masturbateurs automatiques', 'Masturbateurs automatiques', NULL, 3, true, 'lingerie', 'lingerie-jouets', 'homme'),
('lj-hommes-masturbateurs-vibrants', 'lj-hommes', 'intimate', 'Masturbateurs vibrants', 'Masturbateurs vibrants', NULL, 4, true, 'lingerie', 'lingerie-jouets', 'homme'),
('lj-hommes-masturbateurs-realistes', 'lj-hommes', 'intimate', 'Masturbateurs réalistes', 'Masturbateurs réalistes', NULL, 5, true, 'lingerie', 'lingerie-jouets', 'homme'),
('lj-hommes-manchons-peniens', 'lj-hommes', 'intimate', 'Manchons péniens', 'Manchons péniens', NULL, 6, true, 'lingerie', 'lingerie-jouets', 'homme'),
('lj-hommes-anneaux-peniens-vibrants', 'lj-hommes', 'intimate', 'Anneaux péniens vibrants', 'Anneaux péniens vibrants', NULL, 7, true, 'lingerie', 'lingerie-jouets', 'homme'),
('lj-hommes-pompes-a-penis', 'lj-hommes', 'intimate', 'Pompes à pénis', 'Pompes à pénis', NULL, 8, true, 'lingerie', 'lingerie-jouets', 'homme'),
('lj-hommes-stimulateurs-prostatiques', 'lj-hommes', 'intimate', 'Stimulateurs prostatiques', 'Stimulateurs prostatiques', NULL, 9, true, 'lingerie', 'lingerie-jouets', 'homme'),
('lj-hommes-masseurs-prostatiques', 'lj-hommes', 'intimate', 'Masseurs prostatiques', 'Masseurs prostatiques', NULL, 10, true, 'lingerie', 'lingerie-jouets', 'homme'),
('lj-couples', 'lingerie-jouets', 'intimate', 'Sextoys pour couples', 'Sex toys for couples', NULL, 3, true, 'lingerie', 'lingerie-jouets', NULL),
('lj-couples-vibromasseurs-pour-couples', 'lj-couples', 'intimate', 'Vibromasseurs pour couples', 'Vibromasseurs pour couples', NULL, 1, true, 'lingerie', 'lingerie-jouets', NULL),
('lj-couples-anneaux-vibrants', 'lj-couples', 'intimate', 'Anneaux vibrants', 'Anneaux vibrants', NULL, 2, true, 'lingerie', 'lingerie-jouets', NULL),
('lj-couples-stimulateurs-connectes', 'lj-couples', 'intimate', 'Stimulateurs connectés', 'Stimulateurs connectés', NULL, 3, true, 'lingerie', 'lingerie-jouets', NULL),
('lj-couples-vibromasseurs-telecommandes', 'lj-couples', 'intimate', 'Vibromasseurs télécommandés', 'Vibromasseurs télécommandés', NULL, 4, true, 'lingerie', 'lingerie-jouets', NULL),
('lj-couples-sextoys-synchronises', 'lj-couples', 'intimate', 'Sextoys synchronisés', 'Sextoys synchronisés', NULL, 5, true, 'lingerie', 'lingerie-jouets', NULL),
('lj-couples-jeux-de-stimulation-a-deux', 'lj-couples', 'intimate', 'Jeux de stimulation à deux', 'Jeux de stimulation à deux', NULL, 6, true, 'lingerie', 'lingerie-jouets', NULL),
('lj-couples-accessoires-de-massage-pour-c', 'lj-couples', 'intimate', 'Accessoires de massage pour couples', 'Accessoires de massage pour couples', NULL, 7, true, 'lingerie', 'lingerie-jouets', NULL),
('lj-anaux', 'lingerie-jouets', 'intimate', 'Sextoys anaux', 'Anal toys', NULL, 4, true, 'lingerie', 'lingerie-jouets', NULL),
('lj-anaux-plugs-anaux', 'lj-anaux', 'intimate', 'Plugs anaux', 'Plugs anaux', NULL, 1, true, 'lingerie', 'lingerie-jouets', NULL),
('lj-anaux-plugs-anaux-vibrants', 'lj-anaux', 'intimate', 'Plugs anaux vibrants', 'Plugs anaux vibrants', NULL, 2, true, 'lingerie', 'lingerie-jouets', NULL),
('lj-anaux-perles-anales', 'lj-anaux', 'intimate', 'Perles anales', 'Perles anales', NULL, 3, true, 'lingerie', 'lingerie-jouets', NULL),
('lj-anaux-stimulateurs-prostatiques', 'lj-anaux', 'intimate', 'Stimulateurs prostatiques', 'Stimulateurs prostatiques', NULL, 4, true, 'lingerie', 'lingerie-jouets', NULL),
('lj-anaux-masseurs-anaux', 'lj-anaux', 'intimate', 'Masseurs anaux', 'Masseurs anaux', NULL, 5, true, 'lingerie', 'lingerie-jouets', NULL),
('lj-anaux-kits-de-decouverte-anale', 'lj-anaux', 'intimate', 'Kits de découverte anale', 'Kits de découverte anale', NULL, 6, true, 'lingerie', 'lingerie-jouets', NULL),
('lj-connectes', 'lingerie-jouets', 'intimate', 'Sextoys télécommandés et connectés', 'Remote-controlled and connected toys', NULL, 5, true, 'lingerie', 'lingerie-jouets', NULL),
('lj-connectes-vibromasseurs-avec-telecomm', 'lj-connectes', 'intimate', 'Vibromasseurs avec télécommande', 'Vibromasseurs avec télécommande', NULL, 1, true, 'lingerie', 'lingerie-jouets', NULL),
('lj-connectes-sextoys-bluetooth', 'lj-connectes', 'intimate', 'Sextoys Bluetooth', 'Sextoys Bluetooth', NULL, 2, true, 'lingerie', 'lingerie-jouets', NULL),
('lj-connectes-sextoys-controles-par-appli', 'lj-connectes', 'intimate', 'Sextoys contrôlés par application', 'Sextoys contrôlés par application', NULL, 3, true, 'lingerie', 'lingerie-jouets', NULL),
('lj-connectes-sextoys-connectes-a-distanc', 'lj-connectes', 'intimate', 'Sextoys connectés à distance', 'Sextoys connectés à distance', NULL, 4, true, 'lingerie', 'lingerie-jouets', NULL),
('lj-connectes-sextoys-rechargeables-usb', 'lj-connectes', 'intimate', 'Sextoys rechargeables USB', 'Sextoys rechargeables USB', NULL, 5, true, 'lingerie', 'lingerie-jouets', NULL),
('lj-connectes-sextoys-intelligents', 'lj-connectes', 'intimate', 'Sextoys intelligents', 'Sextoys intelligents', NULL, 6, true, 'lingerie', 'lingerie-jouets', NULL),
('lj-specialises', 'lingerie-jouets', 'intimate', 'Sextoys spécialisés', 'Specialised toys', NULL, 6, true, 'lingerie', 'lingerie-jouets', NULL),
('lj-specialises-vibromasseurs-silencieux', 'lj-specialises', 'intimate', 'Vibromasseurs silencieux', 'Vibromasseurs silencieux', NULL, 1, true, 'lingerie', 'lingerie-jouets', NULL),
('lj-specialises-sextoys-waterproof', 'lj-specialises', 'intimate', 'Sextoys waterproof', 'Sextoys waterproof', NULL, 2, true, 'lingerie', 'lingerie-jouets', NULL),
('lj-specialises-sextoys-en-silicone-medic', 'lj-specialises', 'intimate', 'Sextoys en silicone médical', 'Sextoys en silicone médical', NULL, 3, true, 'lingerie', 'lingerie-jouets', NULL),
('lj-specialises-sextoys-multifonctions', 'lj-specialises', 'intimate', 'Sextoys multifonctions', 'Sextoys multifonctions', NULL, 4, true, 'lingerie', 'lingerie-jouets', NULL),
('lj-specialises-sextoys-ergonomiques', 'lj-specialises', 'intimate', 'Sextoys ergonomiques', 'Sextoys ergonomiques', NULL, 5, true, 'lingerie', 'lingerie-jouets', NULL),
('lj-specialises-sextoys-de-voyage', 'lj-specialises', 'intimate', 'Sextoys de voyage', 'Sextoys de voyage', NULL, 6, true, 'lingerie', 'lingerie-jouets', NULL),
('lj-specialises-sextoys-pour-debutants', 'lj-specialises', 'intimate', 'Sextoys pour débutants', 'Sextoys pour débutants', NULL, 7, true, 'lingerie', 'lingerie-jouets', NULL),
('lj-accessoires', 'lingerie-jouets', 'intimate', 'Accessoires complémentaires', 'Accessories', NULL, 7, true, 'lingerie', 'lingerie-jouets', NULL),
('lj-accessoires-nettoyants-pour-sextoys', 'lj-accessoires', 'intimate', 'Nettoyants pour sextoys', 'Nettoyants pour sextoys', NULL, 1, true, 'lingerie', 'lingerie-jouets', NULL),
('lj-accessoires-desinfectants-adaptes', 'lj-accessoires', 'intimate', 'Désinfectants adaptés', 'Désinfectants adaptés', NULL, 2, true, 'lingerie', 'lingerie-jouets', NULL),
('lj-accessoires-housses-de-rangement', 'lj-accessoires', 'intimate', 'Housses de rangement', 'Housses de rangement', NULL, 3, true, 'lingerie', 'lingerie-jouets', NULL),
('lj-accessoires-lubrifiants-compatibles', 'lj-accessoires', 'intimate', 'Lubrifiants compatibles', 'Lubrifiants compatibles', NULL, 4, true, 'lingerie', 'lingerie-jouets', NULL),
('lj-accessoires-etuis-de-protection', 'lj-accessoires', 'intimate', 'Étuis de protection', 'Étuis de protection', NULL, 5, true, 'lingerie', 'lingerie-jouets', NULL),
('lj-accessoires-chargeurs-et-cables', 'lj-accessoires', 'intimate', 'Chargeurs et câbles', 'Chargeurs et câbles', NULL, 6, true, 'lingerie', 'lingerie-jouets', NULL),
('lj-accessoires-accessoires-de-fixation', 'lj-accessoires', 'intimate', 'Accessoires de fixation', 'Accessoires de fixation', NULL, 7, true, 'lingerie', 'lingerie-jouets', NULL)
ON CONFLICT ("code") DO NOTHING;
--> statement-breakpoint
-- Rayons de Lingerie femme, Lingerie homme et Accessoires de lingerie (Romaric, 16:23, sa liste telle quelle). Sa partie
-- « Lingerie enfant » n'entre pas dans NOHIVO LINGERIE : aucun article pour enfants ici.
UPDATE "store_categories" SET "audience" = 'femme' WHERE "code" = 'lingerie-femme';
--> statement-breakpoint
UPDATE "store_categories" SET "audience" = 'homme' WHERE "code" = 'lingerie-homme';
--> statement-breakpoint
INSERT INTO "store_categories" ("code", "parent_code", "kind", "name_fr", "name_en", "photo", "sort_order", "adult", "app", "family", "audience") VALUES
('lf-soutiens-gorge', 'lingerie-femme', 'intimate', 'Soutiens-gorge', 'Soutiens-gorge', NULL, 1, false, 'lingerie', 'lingerie-femme', 'femme'),
('lf-culottes', 'lingerie-femme', 'intimate', 'Culottes', 'Culottes', NULL, 2, false, 'lingerie', 'lingerie-femme', 'femme'),
('lf-strings-et-tangas', 'lingerie-femme', 'intimate', 'Strings et tangas', 'Strings et tangas', NULL, 3, false, 'lingerie', 'lingerie-femme', 'femme'),
('lf-shortys', 'lingerie-femme', 'intimate', 'Shortys', 'Shortys', NULL, 4, false, 'lingerie', 'lingerie-femme', 'femme'),
('lf-boxers-feminins', 'lingerie-femme', 'intimate', 'Boxers féminins', 'Boxers féminins', NULL, 5, false, 'lingerie', 'lingerie-femme', 'femme'),
('lf-ensembles-de-lingerie', 'lingerie-femme', 'intimate', 'Ensembles de lingerie', 'Ensembles de lingerie', NULL, 6, false, 'lingerie', 'lingerie-femme', 'femme'),
('lf-brassieres', 'lingerie-femme', 'intimate', 'Brassières', 'Brassières', NULL, 7, false, 'lingerie', 'lingerie-femme', 'femme'),
('lf-bodys', 'lingerie-femme', 'intimate', 'Bodys', 'Bodys', NULL, 8, false, 'lingerie', 'lingerie-femme', 'femme'),
('lf-corsets', 'lingerie-femme', 'intimate', 'Corsets', 'Corsets', NULL, 9, false, 'lingerie', 'lingerie-femme', 'femme'),
('lf-bustiers', 'lingerie-femme', 'intimate', 'Bustiers', 'Bustiers', NULL, 10, false, 'lingerie', 'lingerie-femme', 'femme'),
('lf-nuisettes', 'lingerie-femme', 'intimate', 'Nuisettes', 'Nuisettes', NULL, 11, false, 'lingerie', 'lingerie-femme', 'femme'),
('lf-chemises-de-nuit', 'lingerie-femme', 'intimate', 'Chemises de nuit', 'Chemises de nuit', NULL, 12, false, 'lingerie', 'lingerie-femme', 'femme'),
('lf-pyjamas-femme', 'lingerie-femme', 'intimate', 'Pyjamas femme', 'Pyjamas femme', NULL, 13, false, 'lingerie', 'lingerie-femme', 'femme'),
('lf-deshabilles', 'lingerie-femme', 'intimate', 'Déshabillés', 'Déshabillés', NULL, 14, false, 'lingerie', 'lingerie-femme', 'femme'),
('lf-peignoirs', 'lingerie-femme', 'intimate', 'Peignoirs', 'Peignoirs', NULL, 15, false, 'lingerie', 'lingerie-femme', 'femme'),
('lf-lingerie-transparente', 'lingerie-femme', 'intimate', 'Lingerie transparente', 'Lingerie transparente', NULL, 16, false, 'lingerie', 'lingerie-femme', 'femme'),
('lf-lingerie-en-dentelle', 'lingerie-femme', 'intimate', 'Lingerie en dentelle', 'Lingerie en dentelle', NULL, 17, false, 'lingerie', 'lingerie-femme', 'femme'),
('lf-lingerie-sexy', 'lingerie-femme', 'intimate', 'Lingerie sexy', 'Lingerie sexy', NULL, 18, false, 'lingerie', 'lingerie-femme', 'femme'),
('lf-lingerie-grande-taille', 'lingerie-femme', 'intimate', 'Lingerie grande taille', 'Lingerie grande taille', NULL, 19, false, 'lingerie', 'lingerie-femme', 'femme'),
('lf-lingerie-sculptante-et-gainante', 'lingerie-femme', 'intimate', 'Lingerie sculptante et gainante', 'Lingerie sculptante et gainante', NULL, 20, false, 'lingerie', 'lingerie-femme', 'femme'),
('lf-culottes-menstruelles', 'lingerie-femme', 'intimate', 'Culottes menstruelles', 'Culottes menstruelles', NULL, 21, false, 'lingerie', 'lingerie-femme', 'femme'),
('lf-lingerie-de-maternite', 'lingerie-femme', 'intimate', 'Lingerie de maternité', 'Lingerie de maternité', NULL, 22, false, 'lingerie', 'lingerie-femme', 'femme'),
('lf-lingerie-d-allaitement', 'lingerie-femme', 'intimate', 'Lingerie d''allaitement', 'Lingerie d''allaitement', NULL, 23, false, 'lingerie', 'lingerie-femme', 'femme'),
('lf-bas-et-collants', 'lingerie-femme', 'intimate', 'Bas et collants', 'Bas et collants', NULL, 24, false, 'lingerie', 'lingerie-femme', 'femme'),
('lf-porte-jarretelles', 'lingerie-femme', 'intimate', 'Porte-jarretelles', 'Porte-jarretelles', NULL, 25, false, 'lingerie', 'lingerie-femme', 'femme'),
('lh-boxers', 'lingerie-homme', 'intimate', 'Boxers', 'Boxers', NULL, 1, false, 'lingerie', 'lingerie-homme', 'homme'),
('lh-slips', 'lingerie-homme', 'intimate', 'Slips', 'Slips', NULL, 2, false, 'lingerie', 'lingerie-homme', 'homme'),
('lh-calecons', 'lingerie-homme', 'intimate', 'Caleçons', 'Caleçons', NULL, 3, false, 'lingerie', 'lingerie-homme', 'homme'),
('lh-strings-masculins', 'lingerie-homme', 'intimate', 'Strings masculins', 'Strings masculins', NULL, 4, false, 'lingerie', 'lingerie-homme', 'homme'),
('lh-jockstraps', 'lingerie-homme', 'intimate', 'Jockstraps', 'Jockstraps', NULL, 5, false, 'lingerie', 'lingerie-homme', 'homme'),
('lh-sous-vetements-sans-couture', 'lingerie-homme', 'intimate', 'Sous-vêtements sans couture', 'Sous-vêtements sans couture', NULL, 6, false, 'lingerie', 'lingerie-homme', 'homme'),
('lh-ensembles-de-sous-vetements', 'lingerie-homme', 'intimate', 'Ensembles de sous-vêtements', 'Ensembles de sous-vêtements', NULL, 7, false, 'lingerie', 'lingerie-homme', 'homme'),
('lh-debardeurs', 'lingerie-homme', 'intimate', 'Débardeurs', 'Débardeurs', NULL, 8, false, 'lingerie', 'lingerie-homme', 'homme'),
('lh-t-shirts-de-corps', 'lingerie-homme', 'intimate', 'T-shirts de corps', 'T-shirts de corps', NULL, 9, false, 'lingerie', 'lingerie-homme', 'homme'),
('lh-sous-vetements-de-sport', 'lingerie-homme', 'intimate', 'Sous-vêtements de sport', 'Sous-vêtements de sport', NULL, 10, false, 'lingerie', 'lingerie-homme', 'homme'),
('lh-sous-vetements-thermiques', 'lingerie-homme', 'intimate', 'Sous-vêtements thermiques', 'Sous-vêtements thermiques', NULL, 11, false, 'lingerie', 'lingerie-homme', 'homme'),
('lh-pyjamas-homme', 'lingerie-homme', 'intimate', 'Pyjamas homme', 'Pyjamas homme', NULL, 12, false, 'lingerie', 'lingerie-homme', 'homme'),
('lh-shorts-de-nuit', 'lingerie-homme', 'intimate', 'Shorts de nuit', 'Shorts de nuit', NULL, 13, false, 'lingerie', 'lingerie-homme', 'homme'),
('lh-peignoirs', 'lingerie-homme', 'intimate', 'Peignoirs', 'Peignoirs', NULL, 14, false, 'lingerie', 'lingerie-homme', 'homme'),
('lh-robes-de-chambre', 'lingerie-homme', 'intimate', 'Robes de chambre', 'Robes de chambre', NULL, 15, false, 'lingerie', 'lingerie-homme', 'homme'),
('lh-lingerie-masculine-sexy', 'lingerie-homme', 'intimate', 'Lingerie masculine sexy', 'Lingerie masculine sexy', NULL, 16, false, 'lingerie', 'lingerie-homme', 'homme'),
('lh-sous-vetements-grande-taille', 'lingerie-homme', 'intimate', 'Sous-vêtements grande taille', 'Sous-vêtements grande taille', NULL, 17, false, 'lingerie', 'lingerie-homme', 'homme'),
('la-bretelles-de-soutien-gorge', 'lingerie-accessoires', 'intimate', 'Bretelles de soutien-gorge', 'Bretelles de soutien-gorge', NULL, 1, false, 'lingerie', 'lingerie-accessoires', NULL),
('la-coussinets-de-soutien-gorge', 'lingerie-accessoires', 'intimate', 'Coussinets de soutien-gorge', 'Coussinets de soutien-gorge', NULL, 2, false, 'lingerie', 'lingerie-accessoires', NULL),
('la-extensions-de-soutien-gorge', 'lingerie-accessoires', 'intimate', 'Extensions de soutien-gorge', 'Extensions de soutien-gorge', NULL, 3, false, 'lingerie', 'lingerie-accessoires', NULL),
('la-cache-tetons', 'lingerie-accessoires', 'intimate', 'Cache-tétons', 'Cache-tétons', NULL, 4, false, 'lingerie', 'lingerie-accessoires', NULL),
('la-adhesifs-pour-poitrine', 'lingerie-accessoires', 'intimate', 'Adhésifs pour poitrine', 'Adhésifs pour poitrine', NULL, 5, false, 'lingerie', 'lingerie-accessoires', NULL),
('la-housses-de-rangement-lingerie', 'lingerie-accessoires', 'intimate', 'Housses de rangement lingerie', 'Housses de rangement lingerie', NULL, 6, false, 'lingerie', 'lingerie-accessoires', NULL),
('la-organisateurs-de-lingerie', 'lingerie-accessoires', 'intimate', 'Organisateurs de lingerie', 'Organisateurs de lingerie', NULL, 7, false, 'lingerie', 'lingerie-accessoires', NULL),
('la-bas', 'lingerie-accessoires', 'intimate', 'Bas', 'Bas', NULL, 8, false, 'lingerie', 'lingerie-accessoires', NULL),
('la-collants', 'lingerie-accessoires', 'intimate', 'Collants', 'Collants', NULL, 9, false, 'lingerie', 'lingerie-accessoires', NULL),
('la-porte-jarretelles', 'lingerie-accessoires', 'intimate', 'Porte-jarretelles', 'Porte-jarretelles', NULL, 10, false, 'lingerie', 'lingerie-accessoires', NULL)
ON CONFLICT ("code") DO NOTHING;
--> statement-breakpoint
-- Les 2 entrées principales (Romaric, 16:17 : « Il doit avoir de base 2 catégories principales … Lingerie homme, lingerie
-- femme » ; 16:23 : « En aucun cas, on va trouver pour les femmes par les hommes ») : chaque article de la Lingerie est pour
-- femme ou pour homme, jamais les deux. Jamais d'article pour enfants dans la Lingerie (refusé par le serveur).
ALTER TABLE "store_products" ADD COLUMN IF NOT EXISTS "audience" varchar(6);
--> statement-breakpoint
ALTER TABLE "store_products" DROP CONSTRAINT IF EXISTS "store_products_audience_ck";
--> statement-breakpoint
ALTER TABLE "store_products" ADD CONSTRAINT "store_products_audience_ck" CHECK ("audience" IS NULL OR "audience" IN ('femme', 'homme'));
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
