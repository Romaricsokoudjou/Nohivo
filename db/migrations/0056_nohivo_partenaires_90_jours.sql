-- NOHIVO : partenariat des utilisateurs (Romaric, 2026-12-16). Un utilisateur devient partenaire à sa première commande :
-- son partenariat dure 90 jours, et chaque commande payée (course GO, livraison, achat en boutique, prestation WORKERS,
-- séjour PLACE) ajoute 30 jours, avec une notification. Partenariat terminé : ses 3,5 % vont à NOHIVO, il garde son
-- équipe, et une nouvelle commande le relance. Les comptes qui travaillent sur NOHIVO (chauffeurs, livreurs, pros,
-- personnel HOME SERVICES, fournisseurs STORE) et l'équipe NOHIVO ne sont pas concernés.
-- Ajouts seulement : rien n'est modifié ni supprimé, sauf la date de fin donnée aux partenaires déjà actifs.
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "partner_until" timestamp with time zone;
--> statement-breakpoint
-- Date de fin pour laquelle le rappel « 7 jours » et l'avis de fin ont déjà été envoyés (un seul envoi par date).
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "partner_reminded_for" timestamp with time zone;
--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "partner_ended_for" timestamp with time zone;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "users_partner_until_idx" ON "users" ("partner_until") WHERE "partner_until" IS NOT NULL;
--> statement-breakpoint
-- Vrai pour un compte qui travaille sur NOHIVO ou de l'équipe : son partenariat n'expire pas.
CREATE OR REPLACE FUNCTION "nohivo_partner_exempt"(uid uuid) RETURNS boolean LANGUAGE sql STABLE AS $f$
  SELECT EXISTS (SELECT 1 FROM users WHERE id = uid AND admin_role_id IS NOT NULL)
    OR EXISTS (SELECT 1 FROM couriers WHERE user_id = uid)
    OR EXISTS (SELECT 1 FROM pro_profiles WHERE user_id = uid)
    OR EXISTS (SELECT 1 FROM care_candidates WHERE user_id = uid)
    OR EXISTS (SELECT 1 FROM store_shops WHERE owner_id = uid)
$f$;
--> statement-breakpoint
-- Une commande arrivée à son terme (TG_ARGV[0] = statut final) : 90 jours au premier coup, puis 30 jours de plus.
-- Les jours se règlent dans ADMIN par le réglage « partner_days » ({"startDays":90,"addDays":30}).
CREATE OR REPLACE FUNCTION "nohivo_partner_days"() RETURNS trigger LANGUAGE plpgsql AS $f$
DECLARE
  uid uuid := NEW.client_id;
  cur timestamptz;
  ustatus text;
  lang text;
  start_days int;
  add_days int;
  until_at timestamptz;
  ended boolean;
BEGIN
  IF NEW.status::text IS DISTINCT FROM TG_ARGV[0] OR OLD.status::text IS NOT DISTINCT FROM TG_ARGV[0] THEN
    RETURN NEW;
  END IF;
  SELECT u.partner_until, u.status::text, u.language INTO cur, ustatus, lang FROM users u WHERE u.id = uid FOR UPDATE;
  IF NOT FOUND OR ustatus <> 'active' OR nohivo_partner_exempt(uid) THEN
    RETURN NEW;
  END IF;
  UPDATE users SET activated_at = now() WHERE id = uid AND activated_at IS NULL;
  SELECT coalesce((value->>'startDays')::int, 90), coalesce((value->>'addDays')::int, 30)
    INTO start_days, add_days FROM platform_settings WHERE key = 'partner_days';
  start_days := coalesce(start_days, 90);
  add_days := coalesce(add_days, 30);
  IF cur IS NULL THEN
    until_at := now() + make_interval(days => start_days);
    UPDATE users SET partner_until = until_at WHERE id = uid;
    INSERT INTO notifications (user_id, type, title, body, link) VALUES (uid, 'partner.started',
      CASE WHEN lang = 'en' THEN 'You are a NOHIVO partner' ELSE 'Vous êtes partenaire NOHIVO' END,
      CASE WHEN lang = 'en'
        THEN 'Your partnership runs for ' || start_days || ' days, until ' || to_char(until_at, 'DD/MM/YYYY') || '. Each order adds ' || add_days || ' days.'
        ELSE 'Votre partenariat dure ' || start_days || ' jours, jusqu''au ' || to_char(until_at, 'DD/MM/YYYY') || '. Chaque commande ajoute ' || add_days || ' jours.' END,
      '/compte');
  ELSE
    ended := cur <= now();
    until_at := greatest(cur, now()) + make_interval(days => add_days);
    UPDATE users SET partner_until = until_at WHERE id = uid;
    INSERT INTO notifications (user_id, type, title, body, link) VALUES (uid, 'partner.extended',
      CASE WHEN ended
        THEN CASE WHEN lang = 'en' THEN 'Your partnership is back on' ELSE 'Votre partenariat est relancé' END
        ELSE CASE WHEN lang = 'en' THEN '+' || add_days || ' days of partnership' ELSE '+' || add_days || ' jours de partenariat' END END,
      CASE WHEN lang = 'en'
        THEN 'Thanks to your order, your NOHIVO partnership runs until ' || to_char(until_at, 'DD/MM/YYYY') || '.'
        ELSE 'Grâce à votre commande, votre partenariat NOHIVO court jusqu''au ' || to_char(until_at, 'DD/MM/YYYY') || '.' END,
      '/compte');
  END IF;
  RETURN NEW;
END
$f$;
--> statement-breakpoint
-- Noms en « zz_ » : ces déclencheurs passent après ceux qui activent le compte à la première commande.
DROP TRIGGER IF EXISTS "rides_zz_partner_days" ON "rides";
--> statement-breakpoint
CREATE TRIGGER "rides_zz_partner_days" AFTER UPDATE OF "status" ON "rides"
  FOR EACH ROW EXECUTE FUNCTION "nohivo_partner_days"('completed');
--> statement-breakpoint
DROP TRIGGER IF EXISTS "bookings_zz_partner_days" ON "bookings";
--> statement-breakpoint
CREATE TRIGGER "bookings_zz_partner_days" AFTER UPDATE OF "status" ON "bookings"
  FOR EACH ROW EXECUTE FUNCTION "nohivo_partner_days"('confirmed');
--> statement-breakpoint
DROP TRIGGER IF EXISTS "shop_orders_zz_partner_days" ON "shop_orders";
--> statement-breakpoint
CREATE TRIGGER "shop_orders_zz_partner_days" AFTER UPDATE OF "status" ON "shop_orders"
  FOR EACH ROW EXECUTE FUNCTION "nohivo_partner_days"('received');
--> statement-breakpoint
DROP TRIGGER IF EXISTS "store_orders_zz_partner_days" ON "store_orders";
--> statement-breakpoint
CREATE TRIGGER "store_orders_zz_partner_days" AFTER UPDATE OF "status" ON "store_orders"
  FOR EACH ROW EXECUTE FUNCTION "nohivo_partner_days"('received');
--> statement-breakpoint
DROP TRIGGER IF EXISTS "lodging_bookings_zz_partner_days" ON "lodging_bookings";
--> statement-breakpoint
CREATE TRIGGER "lodging_bookings_zz_partner_days" AFTER UPDATE OF "status" ON "lodging_bookings"
  FOR EACH ROW EXECUTE FUNCTION "nohivo_partner_days"('completed');
--> statement-breakpoint
-- Partenaires déjà actifs (compte activé, pas un compte qui travaille sur NOHIVO) : 90 jours à partir d'aujourd'hui.
UPDATE "users" u SET "partner_until" = now() + interval '90 days'
WHERE u."partner_until" IS NULL AND u."activated_at" IS NOT NULL AND NOT nohivo_partner_exempt(u."id");
