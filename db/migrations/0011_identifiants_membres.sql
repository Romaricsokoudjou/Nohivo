-- Identifiants de membre (AD00001, PR00001, UL00001), intermédiaire obligatoire à l'inscription,
-- et activation du compte au paiement de la première commande personnelle.

-- Un compteur par catégorie : AD (administrateur), PR (professionnel), UL (utilisateur).
CREATE TABLE IF NOT EXISTS "member_id_counters" (
	"prefix" char(2) PRIMARY KEY NOT NULL,
	"last_value" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "member_id_counters_prefix_ck" CHECK ("prefix" IN ('AD', 'PR', 'UL'))
);
--> statement-breakpoint
INSERT INTO "member_id_counters" ("prefix") VALUES ('AD'), ('PR'), ('UL') ON CONFLICT DO NOTHING;
--> statement-breakpoint
-- Prochain identifiant d'une catégorie. Le compteur est verrouillé jusqu'à la fin de la transaction :
-- deux inscriptions simultanées ne peuvent pas recevoir le même numéro, et une inscription annulée ne consomme pas de numéro.
-- Au-delà de 99999, le numéro continue sur plus de chiffres (PR100000).
CREATE OR REPLACE FUNCTION "nohivo_next_member_id"(p text) RETURNS text LANGUAGE plpgsql AS $f$
DECLARE v integer;
BEGIN
  UPDATE member_id_counters SET last_value = last_value + 1 WHERE prefix = p RETURNING last_value INTO v;
  IF v IS NULL THEN
    RAISE EXCEPTION 'member_id_prefix_unknown: %', p;
  END IF;
  RETURN p || lpad(v::text, greatest(5, length(v::text)), '0');
END
$f$;
--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "member_id" varchar(12);
--> statement-breakpoint
-- Vide tant que le compte est « En attente d'activation ».
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "activated_at" timestamp with time zone;
--> statement-breakpoint
-- Comptes existants : l'administrateur principal (super administrateur le plus ancien) reçoit AD00001,
-- puis les autres administrateurs, les professionnels et les utilisateurs, chacun dans l'ordre de création.
DO $m$
DECLARE u record;
BEGIN
  FOR u IN
    SELECT us.id FROM users us LEFT JOIN admin_roles ar ON ar.id = us.admin_role_id
    WHERE us.member_id IS NULL AND us.admin_role_id IS NOT NULL
    ORDER BY (ar.key = 'super_admin') DESC, us.created_at, us.id
  LOOP
    UPDATE users SET member_id = nohivo_next_member_id('AD') WHERE id = u.id;
  END LOOP;
  FOR u IN
    SELECT us.id FROM users us
    WHERE us.member_id IS NULL AND EXISTS (SELECT 1 FROM user_roles r WHERE r.user_id = us.id AND r.role = 'pro')
    ORDER BY us.created_at, us.id
  LOOP
    UPDATE users SET member_id = nohivo_next_member_id('PR') WHERE id = u.id;
  END LOOP;
  FOR u IN SELECT us.id FROM users us WHERE us.member_id IS NULL ORDER BY us.created_at, us.id LOOP
    UPDATE users SET member_id = nohivo_next_member_id('UL') WHERE id = u.id;
  END LOOP;
END
$m$;
--> statement-breakpoint
-- Les administrateurs sont actifs d'office. Les autres comptes existants sont actifs s'ils ont déjà une commande payée.
UPDATE "users" u SET "activated_at" = now()
WHERE u."activated_at" IS NULL AND (
  u."admin_role_id" IS NOT NULL
  OR EXISTS (SELECT 1 FROM rides r WHERE r.client_id = u.id AND r.status = 'completed')
  OR EXISTS (SELECT 1 FROM shop_orders o WHERE o.client_id = u.id AND o.status = 'received')
  OR EXISTS (SELECT 1 FROM bookings b WHERE b.client_id = u.id AND b.status = 'confirmed')
);
--> statement-breakpoint
ALTER TABLE "users" ALTER COLUMN "member_id" SET NOT NULL;
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "users_member_id_uq" ON "users" ("member_id");
--> statement-breakpoint
-- L'identifiant de membre sert aussi de code de parrainage : un seul code par personne.
UPDATE "users" SET "referral_code" = "member_id" WHERE "referral_code" IS DISTINCT FROM "member_id";
--> statement-breakpoint
-- Tout compte créé sans identifiant (script administrateur, outils) en reçoit un : AD pour un administrateur, UL sinon.
-- Un administrateur est actif dès sa création.
CREATE OR REPLACE FUNCTION "nohivo_users_member_id"() RETURNS trigger LANGUAGE plpgsql AS $f$
BEGIN
  IF NEW.member_id IS NULL THEN
    NEW.member_id := nohivo_next_member_id(CASE WHEN NEW.admin_role_id IS NOT NULL THEN 'AD' ELSE 'UL' END);
  END IF;
  IF NEW.referral_code IS NULL THEN
    NEW.referral_code := NEW.member_id;
  END IF;
  IF NEW.admin_role_id IS NOT NULL AND NEW.activated_at IS NULL THEN
    NEW.activated_at := now();
  END IF;
  RETURN NEW;
END
$f$;
--> statement-breakpoint
DROP TRIGGER IF EXISTS "users_member_id" ON "users";
--> statement-breakpoint
CREATE TRIGGER "users_member_id" BEFORE INSERT ON "users" FOR EACH ROW EXECUTE FUNCTION "nohivo_users_member_id"();
--> statement-breakpoint
-- Activation à la première commande personnelle payée : course ou livraison terminée, achat en boutique reçu,
-- prestation (service ou cours) confirmée par le client.
CREATE OR REPLACE FUNCTION "nohivo_activate_client"() RETURNS trigger LANGUAGE plpgsql AS $f$
BEGIN
  IF NEW.status::text = TG_ARGV[0] AND OLD.status::text IS DISTINCT FROM TG_ARGV[0] THEN
    UPDATE users SET activated_at = now() WHERE id = NEW.client_id AND activated_at IS NULL;
  END IF;
  RETURN NEW;
END
$f$;
--> statement-breakpoint
DROP TRIGGER IF EXISTS "rides_activate_client" ON "rides";
--> statement-breakpoint
CREATE TRIGGER "rides_activate_client" AFTER UPDATE OF "status" ON "rides"
  FOR EACH ROW EXECUTE FUNCTION "nohivo_activate_client"('completed');
--> statement-breakpoint
DROP TRIGGER IF EXISTS "shop_orders_activate_client" ON "shop_orders";
--> statement-breakpoint
CREATE TRIGGER "shop_orders_activate_client" AFTER UPDATE OF "status" ON "shop_orders"
  FOR EACH ROW EXECUTE FUNCTION "nohivo_activate_client"('received');
--> statement-breakpoint
DROP TRIGGER IF EXISTS "bookings_activate_client" ON "bookings";
--> statement-breakpoint
CREATE TRIGGER "bookings_activate_client" AFTER UPDATE OF "status" ON "bookings"
  FOR EACH ROW EXECUTE FUNCTION "nohivo_activate_client"('confirmed');
--> statement-breakpoint
-- Recherche du nom d'un intermédiaire : essais limités par adresse réseau.
CREATE TABLE IF NOT EXISTS "member_lookups" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"ip" varchar(64) NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "member_lookups_ip_idx" ON "member_lookups" ("ip", "created_at");
