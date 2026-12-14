-- NOHIVO GO : nouvelle catégorie « Moto 2 places » (moto_duo). Ajout seulement.
-- Seule dans son fichier : une nouvelle valeur d'énumération ne peut servir qu'une fois cette étape validée.
ALTER TYPE "vehicle_type" ADD VALUE IF NOT EXISTS 'moto_duo';
