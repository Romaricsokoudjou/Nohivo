-- Salles de conférence dans NOHIVO PLACE (Romaric, 2026-12-21 : « C'est l'hôtel la même les salles de conférence, ça sera
-- présenté au même endroit que les chambres et suite »). Une salle se réserve à la journée, à côté des chambres et suites.
-- La liste des types autorisés gagne « conference » ; aucune donnée existante modifiée ni supprimée.
ALTER TABLE "lodging_units" DROP CONSTRAINT IF EXISTS "lodging_units_kind_ck";
ALTER TABLE "lodging_units" ADD CONSTRAINT "lodging_units_kind_ck"
  CHECK ("kind" IN ('room', 'suite', 'apartment', 'studio', 'villa', 'house', 'dorm', 'conference', 'other'));
