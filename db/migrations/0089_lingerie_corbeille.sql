-- NOHIVO LINGERIE : la corbeille, la livraison gratuite dès 150 000 FCFA et le rappel 5 minutes après un achat non payé
-- (Romaric, 2026-12-23 : « Le client dois mettre a la corbeille et puis valider », « Les achats de plus de 150 000 FCFA
-- seront livrés gratuitement », « Nohivo entrera en contact avec le client après la commande validée pour discuter les
-- frais de livraison si l'achat est moins de 150 000 FCFA », « quand le client clique sans payer, l'application lui envoie
-- une notification après 5 min » ; pour la Lingerie seulement).

CREATE TABLE IF NOT EXISTS "store_cart_items" (
	"user_id" uuid NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
	"variant_id" uuid NOT NULL REFERENCES "store_product_variants"("id") ON DELETE CASCADE,
	"quantity" integer NOT NULL DEFAULT 1,
	"added_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "store_cart_items_pk" PRIMARY KEY ("user_id", "variant_id"),
	CONSTRAINT "store_cart_items_qty_ck" CHECK ("quantity" BETWEEN 1 AND 10)
);
--> statement-breakpoint
-- Dernier geste sur la corbeille (ajout, ouverture de la page de paiement) : un rappel part 5 minutes après, une seule fois.
CREATE TABLE IF NOT EXISTS "store_cart_nudges" (
	"user_id" uuid PRIMARY KEY REFERENCES "users"("id") ON DELETE CASCADE,
	"touched_at" timestamp with time zone DEFAULT now() NOT NULL,
	"reminded_at" timestamp with time zone
);
--> statement-breakpoint
-- Une corbeille validée : une commande par article, réunies ici pour les frais de livraison.
CREATE TABLE IF NOT EXISTS "store_baskets" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"number" varchar(20) NOT NULL UNIQUE,
	"client_id" uuid NOT NULL REFERENCES "users"("id"),
	"currency_code" varchar(3) NOT NULL,
	"items_minor" bigint NOT NULL,
	"free_from_minor" bigint,
	-- free : livrée gratuitement ; discuss : NOHIVO appelle le client ; due : frais convenus à payer ; paid : frais payés.
	"delivery_state" varchar(10) NOT NULL,
	"delivery_fee_minor" bigint,
	"delivery_note" varchar(300),
	"fee_set_by" uuid REFERENCES "users"("id"),
	"fee_set_at" timestamp with time zone,
	"fee_paid_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "store_baskets_state_ck" CHECK ("delivery_state" IN ('free', 'discuss', 'due', 'paid'))
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "store_baskets_state_idx" ON "store_baskets" ("delivery_state", "created_at");--> statement-breakpoint
CREATE SEQUENCE IF NOT EXISTS "store_basket_number_seq";--> statement-breakpoint
ALTER TABLE "store_orders" ADD COLUMN IF NOT EXISTS "basket_id" uuid REFERENCES "store_baskets"("id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "store_orders_basket_idx" ON "store_orders" ("basket_id");--> statement-breakpoint
INSERT INTO "platform_settings" ("key", "value", "updated_at") VALUES ('lingerie_basket', '{"freeFrom":{"XAF":150000,"XOF":150000},"reminderMinutes":5}'::jsonb, now())
ON CONFLICT ("key") DO NOTHING;
