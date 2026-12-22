-- STORE (Romaric, 2026-12-22) : la personne qui gère STORE a « le contrôle total de la gestion des produits » : images ajoutées
-- et supprimées, « plusieurs couleurs par exposition ». Chaque photo peut être celle d'une couleur. Additive only.
ALTER TABLE "store_product_photos" ADD COLUMN IF NOT EXISTS "color" varchar(40);
