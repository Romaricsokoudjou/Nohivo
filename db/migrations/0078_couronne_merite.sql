-- Couronne en or de mérite (Romaric, 2026-12-21 : « Je peux l'attribuer une couronne en or de mérite … Ainsi que pour
-- tous les pros »). Donnée ou retirée par l'administration, comme le badge bleu, et affichée près du nom.
-- Ajouts seulement : aucune donnée existante modifiée ni supprimée.
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "merit_crown_at" timestamptz;
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "merit_crown_by" uuid;
