-- Prix au kilo des pressings (Romaric, 2026-12-21 : « Pour les pressing, fix les prix du kg et l'administrateur dois
-- pouvoir modifier »). Un prix par pays, dans sa monnaie, pour trois services ; vide = pas encore fixé. Montants en
-- unités mineures de la monnaie (FCFA sans décimale, les autres en centimes). Valeurs de départ proposées d'après des
-- grilles publiques trouvées le 21/12/2026 (nohivo/pressings/prix-au-kilo.json), modifiables dans ADMIN.
-- Ajouts seulement : aucune donnée existante modifiée ni supprimée.
CREATE TABLE IF NOT EXISTS "pressing_kg_rates" (
  "country_code" char(2) PRIMARY KEY REFERENCES "countries"("code"),
  "currency_code" char(3) NOT NULL REFERENCES "currencies"("code"),
  "wash_fold_minor" bigint CHECK ("wash_fold_minor" IS NULL OR "wash_fold_minor" > 0),
  "wash_iron_minor" bigint CHECK ("wash_iron_minor" IS NULL OR "wash_iron_minor" > 0),
  "iron_only_minor" bigint CHECK ("iron_only_minor" IS NULL OR "iron_only_minor" > 0),
  "updated_by" uuid REFERENCES "users"("id"),
  "updated_at" timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
INSERT INTO "pressing_kg_rates" ("country_code", "currency_code", "wash_fold_minor", "wash_iron_minor", "iron_only_minor")
SELECT c.code, c.currency_code, v.wash_fold, v.wash_iron, v.iron_only
FROM (VALUES
  -- Afrique centrale (FCFA BEAC) : grilles de Yaoundé (500–1 000 / 750–1 500 / 500 FCFA le kg).
  ('CM', 600, 1000, 500), ('GA', 600, 1000, 500),
  -- Afrique de l'Ouest (FCFA BCEAO) : Dakar (400–600 / 750–800) et Cotonou (700 / 1 000).
  ('SN', 600, 1000, 500), ('CI', 600, 1000, 500), ('BJ', 600, 1000, 500), ('TG', 600, 1000, 500),
  -- Autres pays : seulement là où une grille publique a été trouvée ; le reste est à fixer dans ADMIN.
  ('KE', 20000, 35000, NULL), ('ZA', 3500, 5000, 3500), ('MA', 4500, NULL, NULL), ('NG', 120000, NULL, NULL)
) AS v(code, wash_fold, wash_iron, iron_only)
JOIN "countries" c ON c.code = v.code
ON CONFLICT ("country_code") DO NOTHING;
