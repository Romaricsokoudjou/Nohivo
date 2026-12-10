-- Parrainage (chauffeurs 5 %, utilisateurs 3 %), bonus de 5 % sur les courses et livraisons payées avec le portefeuille,
-- portefeuille à compartiments (recharges, bonus, commissions) et historique financier infalsifiable.
ALTER TYPE "public"."wallet_tx_kind" ADD VALUE IF NOT EXISTS 'ride_payment';
--> statement-breakpoint
ALTER TYPE "public"."wallet_tx_kind" ADD VALUE IF NOT EXISTS 'delivery_payment';
--> statement-breakpoint
ALTER TYPE "public"."wallet_tx_kind" ADD VALUE IF NOT EXISTS 'expedition_payment';
--> statement-breakpoint
ALTER TYPE "public"."wallet_tx_kind" ADD VALUE IF NOT EXISTS 'ride_refund';
--> statement-breakpoint
ALTER TYPE "public"."wallet_tx_kind" ADD VALUE IF NOT EXISTS 'ride_earning';
--> statement-breakpoint
ALTER TYPE "public"."wallet_tx_kind" ADD VALUE IF NOT EXISTS 'ride_bonus';
--> statement-breakpoint
ALTER TYPE "public"."wallet_tx_kind" ADD VALUE IF NOT EXISTS 'delivery_bonus';
--> statement-breakpoint
ALTER TYPE "public"."wallet_tx_kind" ADD VALUE IF NOT EXISTS 'driver_referral';
--> statement-breakpoint
ALTER TYPE "public"."wallet_tx_kind" ADD VALUE IF NOT EXISTS 'user_referral';
--> statement-breakpoint
ALTER TYPE "public"."wallet_tx_kind" ADD VALUE IF NOT EXISTS 'reward_reversal';
--> statement-breakpoint
-- Trois compartiments par portefeuille : recharges et gains (balance_minor), bonus non retirables, commissions de parrainage retirables.
ALTER TABLE "wallets" ADD COLUMN IF NOT EXISTS "bonus_minor" bigint DEFAULT 0 NOT NULL;
--> statement-breakpoint
ALTER TABLE "wallets" ADD COLUMN IF NOT EXISTS "commission_minor" bigint DEFAULT 0 NOT NULL;
--> statement-breakpoint
ALTER TABLE "wallets" ADD CONSTRAINT "wallets_bonus_positive" CHECK ("bonus_minor" >= 0);
--> statement-breakpoint
ALTER TABLE "wallets" ADD CONSTRAINT "wallets_commission_positive" CHECK ("commission_minor" >= 0);
--> statement-breakpoint
-- Chaque ligne du journal : compartiment, solde avant et après, contrepartie, course ou prime d'origine.
ALTER TABLE "wallet_transactions" ADD COLUMN IF NOT EXISTS "bucket" varchar(12) DEFAULT 'main' NOT NULL;
--> statement-breakpoint
ALTER TABLE "wallet_transactions" ADD COLUMN IF NOT EXISTS "balance_before_minor" bigint;
--> statement-breakpoint
ALTER TABLE "wallet_transactions" ADD COLUMN IF NOT EXISTS "ride_id" uuid REFERENCES "rides"("id");
--> statement-breakpoint
ALTER TABLE "wallet_transactions" ADD COLUMN IF NOT EXISTS "reward_id" uuid;
--> statement-breakpoint
ALTER TABLE "wallet_transactions" ADD COLUMN IF NOT EXISTS "counterparty_id" uuid REFERENCES "users"("id");
--> statement-breakpoint
UPDATE "wallet_transactions" SET "balance_before_minor" = "balance_after_minor" - "amount_minor" WHERE "balance_before_minor" IS NULL;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "wallet_transactions_created_idx" ON "wallet_transactions" ("created_at");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "wallet_transactions_ride_idx" ON "wallet_transactions" ("ride_id");
--> statement-breakpoint
-- Journal financier et journal d'audit en ajout seul : aucune ligne ne peut être modifiée ni supprimée.
CREATE OR REPLACE FUNCTION "nohivo_append_only"() RETURNS trigger LANGUAGE plpgsql AS $f$
BEGIN
  RAISE EXCEPTION 'append_only: % ne peut pas être modifié ni supprimé', TG_TABLE_NAME;
END
$f$;
--> statement-breakpoint
DROP TRIGGER IF EXISTS "wallet_transactions_append_only" ON "wallet_transactions";
--> statement-breakpoint
CREATE TRIGGER "wallet_transactions_append_only" BEFORE UPDATE OR DELETE ON "wallet_transactions"
  FOR EACH ROW EXECUTE FUNCTION "nohivo_append_only"();
--> statement-breakpoint
DROP TRIGGER IF EXISTS "audit_logs_append_only" ON "audit_logs";
--> statement-breakpoint
CREATE TRIGGER "audit_logs_append_only" BEFORE UPDATE OR DELETE ON "audit_logs"
  FOR EACH ROW EXECUTE FUNCTION "nohivo_append_only"();
--> statement-breakpoint
-- Code de parrainage personnel, unique.
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "referral_code" varchar(12);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "users_referral_code_uq" ON "users" ("referral_code");
--> statement-breakpoint
DO $m$
DECLARE u record; c text;
BEGIN
  FOR u IN SELECT id FROM users WHERE referral_code IS NULL LOOP
    LOOP
      c := 'NV' || translate(upper(substr(md5(u.id::text || clock_timestamp()::text || random()::text), 1, 6)), '01', 'XY');
      BEGIN
        UPDATE users SET referral_code = c WHERE id = u.id;
        EXIT;
      EXCEPTION WHEN unique_violation THEN
        -- Code déjà pris : on en tire un autre.
      END;
    END LOOP;
  END LOOP;
END
$m$;
--> statement-breakpoint
-- Lien parrain-filleul. Un filleul n'a qu'un parrain par programme ; un seul niveau (pas de filleuls de filleuls).
CREATE TABLE IF NOT EXISTS "referrals" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"program" varchar(10) NOT NULL,
	"referrer_id" uuid NOT NULL REFERENCES "users"("id"),
	"referee_id" uuid NOT NULL REFERENCES "users"("id"),
	"code" varchar(12) NOT NULL,
	"signup_ip" varchar(64),
	"flags" text[] DEFAULT '{}'::text[] NOT NULL,
	"status" varchar(10) DEFAULT 'active' NOT NULL,
	"blocked_reason" varchar(255),
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "referrals_program_check" CHECK ("program" IN ('driver', 'user')),
	CONSTRAINT "referrals_status_check" CHECK ("status" IN ('active', 'blocked')),
	CONSTRAINT "referrals_not_self" CHECK ("referrer_id" <> "referee_id"),
	CONSTRAINT "referrals_program_referee_unique" UNIQUE ("program", "referee_id")
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "referrals_referrer_idx" ON "referrals" ("referrer_id", "program", "created_at");
--> statement-breakpoint
-- Bonus et commissions : une seule prime par type et par paiement d'origine.
CREATE TABLE IF NOT EXISTS "referral_rewards" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"kind" varchar(20) NOT NULL,
	"beneficiary_id" uuid NOT NULL REFERENCES "users"("id"),
	"referral_id" uuid REFERENCES "referrals"("id"),
	"source_type" varchar(20) NOT NULL,
	"source_id" uuid NOT NULL,
	"source_user_id" uuid NOT NULL REFERENCES "users"("id"),
	"base_minor" bigint NOT NULL,
	"rate_bp" integer NOT NULL,
	"amount_minor" bigint NOT NULL,
	"currency_code" char(3) NOT NULL REFERENCES "currencies"("code"),
	"status" varchar(12) DEFAULT 'pending' NOT NULL,
	"flags" text[] DEFAULT '{}'::text[] NOT NULL,
	"available_at" timestamp with time zone NOT NULL,
	"credited_at" timestamp with time zone,
	"cancelled_at" timestamp with time zone,
	"cancel_reason" varchar(255),
	"reviewed_by" uuid REFERENCES "users"("id"),
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "referral_rewards_kind_check" CHECK ("kind" IN ('ride_bonus', 'delivery_bonus', 'driver_referral', 'user_referral')),
	CONSTRAINT "referral_rewards_status_check" CHECK ("status" IN ('pending', 'review', 'available', 'cancelled', 'reversed')),
	CONSTRAINT "referral_rewards_amount_positive" CHECK ("amount_minor" > 0),
	CONSTRAINT "referral_rewards_once" UNIQUE ("kind", "source_type", "source_id")
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "referral_rewards_beneficiary_idx" ON "referral_rewards" ("beneficiary_id", "created_at");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "referral_rewards_due_idx" ON "referral_rewards" ("status", "available_at");
--> statement-breakpoint
-- Paiement des courses et livraisons : espèces (comme avant) ou portefeuille, avec la part prise sur les bonus.
ALTER TABLE "rides" ADD COLUMN IF NOT EXISTS "payment_method" varchar(10) DEFAULT 'cash' NOT NULL;
--> statement-breakpoint
ALTER TABLE "rides" ADD COLUMN IF NOT EXISTS "payment_state" varchar(10) DEFAULT 'unpaid' NOT NULL;
--> statement-breakpoint
ALTER TABLE "rides" ADD COLUMN IF NOT EXISTS "paid_minor" bigint DEFAULT 0 NOT NULL;
--> statement-breakpoint
ALTER TABLE "rides" ADD COLUMN IF NOT EXISTS "bonus_used_minor" bigint DEFAULT 0 NOT NULL;
--> statement-breakpoint
-- Retraits : origine (gains ou commissions de parrainage), frais et montant net.
ALTER TABLE "withdrawals" ADD COLUMN IF NOT EXISTS "source" varchar(12) DEFAULT 'earnings' NOT NULL;
--> statement-breakpoint
ALTER TABLE "withdrawals" ADD COLUMN IF NOT EXISTS "fee_minor" bigint DEFAULT 0 NOT NULL;
--> statement-breakpoint
ALTER TABLE "withdrawals" ADD COLUMN IF NOT EXISTS "net_minor" bigint;
--> statement-breakpoint
UPDATE "withdrawals" SET "net_minor" = "amount_minor" WHERE "net_minor" IS NULL;
--> statement-breakpoint
-- Frais de retrait par pays (pourcentage en points de base + montant fixe), zéro par défaut.
ALTER TABLE "countries" ADD COLUMN IF NOT EXISTS "withdrawal_fee_bp" integer DEFAULT 0 NOT NULL;
--> statement-breakpoint
ALTER TABLE "countries" ADD COLUMN IF NOT EXISTS "withdrawal_fee_fixed_minor" bigint DEFAULT 0 NOT NULL;
