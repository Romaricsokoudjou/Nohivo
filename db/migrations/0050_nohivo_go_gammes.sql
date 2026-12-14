-- NOHIVO GO : trois gammes de voitures et la course « à la durée » active, avec des prix standards au Cameroun.
-- Classique = voiture (sans clim), VIP = berline climatisée, VIP PLUS = grande voiture de luxe (catégories car, sedan, suv).
-- L'administrateur change ces prix dans ADMIN > Tarifs. Ajouts seulement, sauf le prix par heure du tarif GO voiture
-- (Classique) déjà en place, rempli seulement s'il est vide.
INSERT INTO "mobility_tariffs" ("country_code", "city_id", "service", "vehicle_type", "base_minor", "per_km_minor", "min_minor",
                                "per_hour_minor", "min_distance_m", "fee_bp", "currency_code")
SELECT 'CM', NULL, 'go', v.vehicle::vehicle_type, v.base, v.per_km, v.min, v.per_hour, 0, 0, 'XAF'
FROM (VALUES ('sedan', 1500, 350, 2000, 4500), ('suv', 2500, 600, 4000, 8000)) AS v(vehicle, base, per_km, min, per_hour)
WHERE EXISTS (SELECT 1 FROM countries WHERE code = 'CM')
  AND NOT EXISTS (SELECT 1 FROM mobility_tariffs t WHERE t.country_code = 'CM' AND t.city_id IS NULL AND t.service = 'go'
                  AND t.vehicle_type = v.vehicle::vehicle_type AND t.active);
--> statement-breakpoint
UPDATE "mobility_tariffs" SET "per_hour_minor" = 3000
WHERE "country_code" = 'CM' AND "city_id" IS NULL AND "service" = 'go' AND "vehicle_type" = 'car' AND "active" AND "per_hour_minor" IS NULL;
