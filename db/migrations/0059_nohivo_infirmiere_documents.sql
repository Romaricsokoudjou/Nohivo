-- NOHIVO WORKERS (Romaric, 16 décembre 2026) : métiers « Infirmière » et « Médecin pratiquant » (nouvelle catégorie Santé à domicile) et documents de vérification allégés :
-- CNI recto et verso (photographiées avec un papier portant la date du jour et NOHIVO), une photo de la personne tenant sa CNI,
-- le temps d'expérience (déjà demandé), et une preuve ou lettre de recommandation avec un contact joignable
-- (e-mail, WhatsApp ou appel). Ajouts seulement : rien n'est modifié ni supprimé.
ALTER TYPE "document_kind" ADD VALUE IF NOT EXISTS 'identity_back';
--> statement-breakpoint
ALTER TYPE "document_kind" ADD VALUE IF NOT EXISTS 'identity_selfie';
--> statement-breakpoint
ALTER TYPE "document_kind" ADD VALUE IF NOT EXISTS 'recommendation';
--> statement-breakpoint
ALTER TABLE "pro_profiles" ADD COLUMN IF NOT EXISTS "referee_name" varchar(120);
--> statement-breakpoint
ALTER TABLE "pro_profiles" ADD COLUMN IF NOT EXISTS "referee_phone" varchar(30);
--> statement-breakpoint
ALTER TABLE "pro_profiles" ADD COLUMN IF NOT EXISTS "referee_email" varchar(160);
--> statement-breakpoint
INSERT INTO "categories" ("slug", "icon", "sort_order", "active")
VALUES ('sante-domicile', 'health', 20, true)
ON CONFLICT (slug) DO NOTHING;
--> statement-breakpoint
INSERT INTO "category_translations" ("category_id", "language", "name")
SELECT k.id, v.language, v.name FROM categories k CROSS JOIN (VALUES ('fr', 'Santé à domicile'), ('en', 'Home healthcare')) AS v(language, name)
WHERE k.slug = 'sante-domicile'
ON CONFLICT DO NOTHING;
--> statement-breakpoint
INSERT INTO "trades" ("category_id", "slug", "sort_order", "active", "regulated")
SELECT k.id, v.slug, v.sort_order, true, true FROM categories k CROSS JOIN (VALUES ('infirmiere', 91), ('medecin-pratiquant', 92)) AS v(slug, sort_order)
WHERE k.slug = 'sante-domicile'
ON CONFLICT (slug) DO NOTHING;
--> statement-breakpoint
INSERT INTO "trade_translations" ("trade_id", "language", "name", "keywords")
SELECT t.id, v.language, v.name, v.keywords FROM trades t JOIN (VALUES
  ('infirmiere', 'fr', 'Infirmière', 'infirmier infirmiere soins piqûre piqure injection pansement perfusion tension garde-malade'),
  ('infirmiere', 'en', 'Nurse', 'nurse nursing care injection dressing drip blood pressure'),
  ('medecin-pratiquant', 'fr', 'Médecin pratiquant', 'médecin medecin docteur généraliste generaliste consultation visite à domicile malade'),
  ('medecin-pratiquant', 'en', 'Practising doctor', 'doctor physician general practitioner gp consultation home visit')) AS v(slug, language, name, keywords)
  ON v.slug = t.slug
ON CONFLICT DO NOTHING;
