-- Prix normal par nuit des grands hôtels connus (Romaric, 2026-12-21 : « Fix des prix normal et l'administrateur dois
-- pouvoir modifier »). Un prix par catégorie et par monnaie (réglage known_hotel_prices, modifiable dans ADMIN) ;
-- un prix propre à un hôtel le remplace. Chiffres de NOHIVO, pas ceux des hôtels. Ajouts seulement.
ALTER TABLE "known_businesses" ADD COLUMN IF NOT EXISTS "normal_price_minor" bigint;
--> statement-breakpoint
INSERT INTO "platform_settings" ("key", "value", "updated_at")
VALUES ('known_hotel_prices', '{"XAF":{"luxe":100000,"affaires":60000,"resort":45000,"standard":30000},"XOF":{"luxe":100000,"affaires":60000,"resort":45000,"standard":30000}}'::jsonb, now())
ON CONFLICT ("key") DO NOTHING;
