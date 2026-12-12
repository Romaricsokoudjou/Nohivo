-- Courses DELIVERY et GO : distance minimale d'une course « à la distance », réglée par tarif dans l'admin.
-- 0 = pas de minimum (seul le garde-fou de 100 m entre départ et arrivée reste).
ALTER TABLE "mobility_tariffs" ADD COLUMN IF NOT EXISTS "min_distance_m" integer DEFAULT 0 NOT NULL;
