-- Dette au portefeuille (Romaric, 2026-12-21 : « Il sera débiter automatiquement sur le porte feuille a la prochaine recharge
-- il marque ex -600 ou -300 »). Une recharge faite pour payer un achat précis (Mobile Money au moment de payer) ne règle pas
-- la dette : seule une vraie recharge du portefeuille la règle. Ajout seulement.
ALTER TABLE "wallet_topups" ADD COLUMN IF NOT EXISTS "pays_order" boolean DEFAULT false NOT NULL;
