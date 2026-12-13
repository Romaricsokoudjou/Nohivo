-- Signalements NOHIVO RIDE : catégorie et motif détaillés, niveau d'urgence, signalement anonyme, demande de contact.
-- Deux signalements retenus : suspension de 30 jours et demande d'explication. Prime surprise du mois.
-- Ajouts seulement : colonnes facultatives ou avec valeur par défaut, et une table.
ALTER TABLE pro_complaints
  ADD COLUMN IF NOT EXISTS category varchar(30),
  ADD COLUMN IF NOT EXISTS motif varchar(60),
  ADD COLUMN IF NOT EXISTS urgency varchar(10) NOT NULL DEFAULT 'normal',
  ADD COLUMN IF NOT EXISTS anonymous boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS contact_requested boolean NOT NULL DEFAULT false;
--> statement-breakpoint
ALTER TABLE couriers
  ADD COLUMN IF NOT EXISTS suspended_until timestamptz,
  ADD COLUMN IF NOT EXISTS complaints_counted_from timestamptz,
  ADD COLUMN IF NOT EXISTS explanation_request text,
  ADD COLUMN IF NOT EXISTS explanation_requested_at timestamptz,
  ADD COLUMN IF NOT EXISTS explanation_reply text,
  ADD COLUMN IF NOT EXISTS explanation_replied_at timestamptz;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS courier_monthly_bonuses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  courier_id uuid NOT NULL REFERENCES couriers(id),
  month date NOT NULL,
  positive_ratings integer NOT NULL,
  amount_minor bigint NOT NULL,
  currency_code char(3) NOT NULL REFERENCES currencies(code),
  awarded_by uuid REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT courier_monthly_bonuses_one_per_month UNIQUE (courier_id, month)
);
