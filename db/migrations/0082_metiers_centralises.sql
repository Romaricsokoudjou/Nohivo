-- Une seule liste de métiers pour WORKERS et HOME SERVICES (Romaric, 22 décembre 2026, « PROMPT – RÉORGANISATION DES MODULES WORKERS,
-- HOME SERVICES… » : « Créer une base de données centralisée des métiers et des catégories »). Ajouts seulement, sauf :
-- 4 métiers rangés dans une nouvelle sous-catégorie (cuisinier à domicile ; jardinier, paysagiste, nettoyage de piscines), et les
-- métiers HOME SERVICES qui passent de la table care_trades à la table trades (les deux tables liées étaient vides ; la migration
-- s'arrête sinon). care_trades est gardée telle quelle.
ALTER TABLE "categories" ADD COLUMN IF NOT EXISTS "module" varchar(12) DEFAULT 'workers' NOT NULL;
--> statement-breakpoint
ALTER TABLE "categories" ADD COLUMN IF NOT EXISTS "parent_id" uuid REFERENCES "categories"("id");
--> statement-breakpoint
DO $$ BEGIN
  ALTER TABLE "categories" ADD CONSTRAINT "categories_module_ck" CHECK ("module" IN ('workers', 'home'));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
--> statement-breakpoint
ALTER TABLE "trades" ADD COLUMN IF NOT EXISTS "child_care" boolean DEFAULT false NOT NULL;
--> statement-breakpoint
-- Compétences proposées au pro pour ce métier, séparées par des virgules.
ALTER TABLE "trades" ADD COLUMN IF NOT EXISTS "skills" text;
--> statement-breakpoint
-- Documents demandés en plus pour ce métier : certificate, insurance, business_registration.
ALTER TABLE "trades" ADD COLUMN IF NOT EXISTS "required_documents" jsonb DEFAULT '[]'::jsonb NOT NULL;
--> statement-breakpoint
-- Familles de métiers (catégories parentes) et deux sous-catégories HOME SERVICES.
INSERT INTO "categories" ("slug", "icon", "sort_order", "active", "module") VALUES
  ('famille-batiment', 'building', 101, true, 'workers'),
  ('famille-informatique', 'laptop', 102, true, 'workers'),
  ('famille-maintenance', 'tools', 103, true, 'workers'),
  ('famille-services-pro', 'grid', 104, true, 'workers'),
  ('famille-sante', 'health', 105, true, 'workers'),
  ('famille-entretien-domestique', 'home', 201, true, 'home'),
  ('famille-assistance-familiale', 'home', 202, true, 'home'),
  ('famille-cuisine', 'home', 203, true, 'home'),
  ('famille-exterieur', 'home', 204, true, 'home'),
  ('famille-beaute-domicile', 'scissors', 205, true, 'home'),
  ('cuisine-domicile', 'home', 21, true, 'home'),
  ('jardins-piscines', 'home', 22, true, 'home')
ON CONFLICT ("slug") DO NOTHING;
--> statement-breakpoint
INSERT INTO "category_translations" ("category_id", "language", "name")
SELECT k.id, v.language, v.name FROM categories k JOIN (VALUES
  ('famille-batiment', 'fr', 'Bâtiment et construction'), ('famille-batiment', 'en', 'Building and construction'),
  ('famille-informatique', 'fr', 'Informatique et technologie'), ('famille-informatique', 'en', 'IT and technology'),
  ('famille-maintenance', 'fr', 'Maintenance et réparation'), ('famille-maintenance', 'en', 'Maintenance and repair'),
  ('famille-services-pro', 'fr', 'Services professionnels'), ('famille-services-pro', 'en', 'Professional services'),
  ('famille-sante', 'fr', 'Santé'), ('famille-sante', 'en', 'Health'),
  ('famille-entretien-domestique', 'fr', 'Entretien domestique'), ('famille-entretien-domestique', 'en', 'Housekeeping'),
  ('famille-assistance-familiale', 'fr', 'Assistance familiale'), ('famille-assistance-familiale', 'en', 'Family support'),
  ('famille-cuisine', 'fr', 'Cuisine et alimentation'), ('famille-cuisine', 'en', 'Cooking and meals'),
  ('famille-exterieur', 'fr', 'Entretien extérieur'), ('famille-exterieur', 'en', 'Outdoor upkeep'),
  ('famille-beaute-domicile', 'fr', 'Bien-être et beauté à domicile'), ('famille-beaute-domicile', 'en', 'Wellbeing and beauty at home'),
  ('cuisine-domicile', 'fr', 'Cuisine à domicile'), ('cuisine-domicile', 'en', 'Home cooking'),
  ('jardins-piscines', 'fr', 'Jardins et piscines'), ('jardins-piscines', 'en', 'Gardens and pools')) AS v(slug, language, name)
  ON v.slug = k.slug
ON CONFLICT DO NOTHING;
--> statement-breakpoint
-- Chaque catégorie rangée dans sa famille, avec le module de la famille.
UPDATE "categories" c SET "parent_id" = f.id, "module" = f.module
FROM (VALUES
  ('batiment-construction', 'famille-batiment'), ('plomberie-sanitaires', 'famille-batiment'), ('electricite-energie', 'famille-batiment'),
  ('securite-surveillance', 'famille-batiment'),
  ('informatique-technologies', 'famille-informatique'), ('telephonie-electronique', 'famille-informatique'),
  ('climatisation-refrigeration', 'famille-maintenance'), ('automobile-transport', 'famille-maintenance'), ('electromenager-equipements', 'famille-maintenance'),
  ('graphisme-communication', 'famille-services-pro'), ('evenements-photo-video', 'famille-services-pro'), ('cours-traduction', 'famille-services-pro'),
  ('autres-services', 'famille-services-pro'), ('couture-artisanat', 'famille-services-pro'), ('pressing-textile', 'famille-services-pro'),
  ('formation-langues', 'famille-services-pro'),
  ('sante-domicile', 'famille-sante'),
  ('maison-entretien', 'famille-entretien-domestique'),
  ('aide-domicile-enfants', 'famille-assistance-familiale'),
  ('cuisine-domicile', 'famille-cuisine'),
  ('jardins-piscines', 'famille-exterieur'),
  ('beaute-soins', 'famille-beaute-domicile')) AS v(child, family)
JOIN "categories" f ON f.slug = v.family
WHERE c.slug = v.child AND c.parent_id IS NULL;
--> statement-breakpoint
-- Quatre métiers rangés dans les nouvelles sous-catégories HOME SERVICES (leurs pros gardent leur métier).
UPDATE "trades" t SET "category_id" = k.id
FROM (VALUES ('cuisinier-a-domicile', 'cuisine-domicile'), ('jardinier', 'jardins-piscines'), ('paysagiste', 'jardins-piscines'),
  ('nettoyage-piscines', 'jardins-piscines')) AS v(trade, cat)
JOIN "categories" k ON k.slug = v.cat
WHERE t.slug = v.trade;
--> statement-breakpoint
UPDATE "trades" SET "child_care" = true WHERE "slug" IN ('nounou', 'baby-sitter', 'garde-enfants');
--> statement-breakpoint
-- Métiers de son cahier des charges déjà présents sous un autre nom : on garde le métier existant (« Agent d'entretien » =
-- nettoyage-professionnel ; « Agent de repassage » = repassage, rangé dans HOME SERVICES ; « Pédicure » réactivé).
UPDATE "trades" t SET "category_id" = k.id FROM "categories" k WHERE k.slug = 'maison-entretien' AND t.slug = 'repassage';
--> statement-breakpoint
UPDATE "trades" SET "active" = true WHERE "slug" = 'pedicure';
--> statement-breakpoint
-- Métiers de son cahier des charges absents de la liste.
INSERT INTO "trades" ("category_id", "slug", "sort_order", "active")
SELECT k.id, v.slug, v.sort_order, true FROM categories k JOIN (VALUES
  ('batiment-construction', 'plaquiste', 200), ('electricite-energie', 'technicien-industriel', 200),
  ('autres-services', 'comptable', 200), ('autres-services', 'consultant', 201), ('autres-services', 'formateur', 202),
  ('graphisme-communication', 'designer', 200),
  ('maison-entretien', 'nettoyeur-vitres', 201), ('maison-entretien', 'nettoyeur-tapis-canapes', 202),
  ('maison-entretien', 'personnel-polyvalent', 204),
  ('aide-domicile-enfants', 'auxiliaire-de-vie', 200), ('aide-domicile-enfants', 'accompagnateur-domicile', 201),
  ('cuisine-domicile', 'chef-prive', 200), ('cuisine-domicile', 'preparateur-repas', 201), ('cuisine-domicile', 'aide-cuisinier', 202),
  ('jardins-piscines', 'agent-entretien-exterieur', 200)) AS v(cat, slug, sort_order)
  ON v.cat = k.slug
ON CONFLICT ("slug") DO NOTHING;
--> statement-breakpoint
INSERT INTO "trade_translations" ("trade_id", "language", "name", "keywords")
SELECT t.id, v.language, v.name, v.keywords FROM trades t JOIN (VALUES
  ('plaquiste', 'fr', 'Plaquiste', 'placo plâtre plaque faux plafond cloison'), ('plaquiste', 'en', 'Drywall installer', 'drywall plasterboard ceiling partition'),
  ('technicien-industriel', 'fr', 'Technicien industriel', 'usine machine maintenance industrielle'), ('technicien-industriel', 'en', 'Industrial technician', 'factory machine industrial maintenance'),
  ('comptable', 'fr', 'Comptable', 'comptabilité bilan fiscalité impôts'), ('comptable', 'en', 'Accountant', 'accounting tax bookkeeping'),
  ('consultant', 'fr', 'Consultant', 'conseil stratégie entreprise'), ('consultant', 'en', 'Consultant', 'advice strategy business'),
  ('formateur', 'fr', 'Formateur', 'formation cours atelier'), ('formateur', 'en', 'Trainer', 'training course workshop'),
  ('designer', 'fr', 'Designer', 'design maquette interface logo'), ('designer', 'en', 'Designer', 'design mockup interface logo'),
  ('nettoyeur-vitres', 'fr', 'Nettoyeur de vitres', 'vitres fenêtres carreaux'), ('nettoyeur-vitres', 'en', 'Window cleaner', 'windows glass'),
  ('nettoyeur-tapis-canapes', 'fr', 'Nettoyeur de tapis et canapés', 'tapis canapé moquette fauteuil'), ('nettoyeur-tapis-canapes', 'en', 'Carpet and sofa cleaner', 'carpet sofa rug upholstery'),
  ('personnel-polyvalent', 'fr', 'Personnel de maison polyvalent', 'maison ménage cuisine linge'), ('personnel-polyvalent', 'en', 'All-round domestic staff', 'house cleaning cooking laundry'),
  ('auxiliaire-de-vie', 'fr', 'Auxiliaire de vie', 'personne âgée handicap dépendance'), ('auxiliaire-de-vie', 'en', 'Care assistant', 'elderly disability dependent'),
  ('accompagnateur-domicile', 'fr', 'Accompagnateur à domicile', 'accompagnement courses rendez-vous'), ('accompagnateur-domicile', 'en', 'Home companion', 'companion errands appointments'),
  ('chef-prive', 'fr', 'Chef privé', 'chef cuisine repas réception'), ('chef-prive', 'en', 'Private chef', 'chef cooking meals dinner party'),
  ('preparateur-repas', 'fr', 'Préparateur de repas', 'repas semaine plats préparés'), ('preparateur-repas', 'en', 'Meal prep cook', 'meals week prepared dishes'),
  ('aide-cuisinier', 'fr', 'Aide-cuisinier', 'cuisine aide commis'), ('aide-cuisinier', 'en', 'Kitchen assistant', 'kitchen helper'),
  ('agent-entretien-exterieur', 'fr', 'Agent d''entretien extérieur', 'cour jardin extérieur balayage'), ('agent-entretien-exterieur', 'en', 'Outdoor maintenance', 'yard garden outdoor sweeping')
  ) AS v(slug, language, name, keywords)
  ON v.slug = t.slug
ON CONFLICT DO NOTHING;
--> statement-breakpoint
-- HOME SERVICES lit désormais ses métiers dans trades : les deux tables liées pointent vers trades(slug). Arrêt si elles ont des lignes.
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM "care_candidate_trades") OR EXISTS (SELECT 1 FROM "care_requests") THEN
    RAISE EXCEPTION 'care_candidate_trades or care_requests has rows: stop and ask Romaric';
  END IF;
END $$;
--> statement-breakpoint
ALTER TABLE "care_candidate_trades" DROP CONSTRAINT IF EXISTS "care_candidate_trades_trade_slug_care_trades_slug_fk";
--> statement-breakpoint
ALTER TABLE "care_candidate_trades" DROP CONSTRAINT IF EXISTS "care_candidate_trades_trade_slug_fkey";
--> statement-breakpoint
ALTER TABLE "care_candidate_trades" DROP CONSTRAINT IF EXISTS "care_candidate_trades_trade_slug_trades_fk";
--> statement-breakpoint
ALTER TABLE "care_candidate_trades" ADD CONSTRAINT "care_candidate_trades_trade_slug_trades_fk" FOREIGN KEY ("trade_slug") REFERENCES "trades"("slug");
--> statement-breakpoint
ALTER TABLE "care_requests" DROP CONSTRAINT IF EXISTS "care_requests_trade_slug_care_trades_slug_fk";
--> statement-breakpoint
ALTER TABLE "care_requests" DROP CONSTRAINT IF EXISTS "care_requests_trade_slug_fkey";
--> statement-breakpoint
ALTER TABLE "care_requests" DROP CONSTRAINT IF EXISTS "care_requests_trade_slug_trades_fk";
--> statement-breakpoint
ALTER TABLE "care_requests" ADD CONSTRAINT "care_requests_trade_slug_trades_fk" FOREIGN KEY ("trade_slug") REFERENCES "trades"("slug");
