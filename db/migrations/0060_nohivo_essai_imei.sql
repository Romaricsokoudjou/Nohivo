-- NOHIVO RIDE et WORKERS (Romaric, 16 décembre 2026) : 10 jours d'essai gratuit pour chaque chauffeur et livreur, puis hors
-- service automatique jusqu'au paiement de l'abonnement mensuel (l'essai est une période d'abonnement à 0, méthode « trial »,
-- donnée une seule fois à la validation du dossier ; le nombre de jours se règle dans ADMIN). Et l'IMEI et le numéro de série
-- du téléphone qui porte l'application RIDE ou WORKERS, demandés à l'inscription.
-- Ajouts seulement : rien n'est modifié ni supprimé.
ALTER TABLE "couriers" ADD COLUMN IF NOT EXISTS "device_imei" varchar(15);
--> statement-breakpoint
ALTER TABLE "couriers" ADD COLUMN IF NOT EXISTS "device_serial" varchar(40);
--> statement-breakpoint
ALTER TABLE "pro_profiles" ADD COLUMN IF NOT EXISTS "device_imei" varchar(15);
--> statement-breakpoint
ALTER TABLE "pro_profiles" ADD COLUMN IF NOT EXISTS "device_serial" varchar(40);
