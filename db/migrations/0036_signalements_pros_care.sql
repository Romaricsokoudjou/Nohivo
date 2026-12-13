-- Signalements et primes pour les professionnels (NOHIVO PRO) et le personnel de maison (NOHIVO HOME SERVICES).
-- Ajouts seulement : aucune donnée existante n'est modifiée.
ALTER TABLE pro_profiles ADD COLUMN IF NOT EXISTS complaints_counted_from timestamptz, ADD COLUMN IF NOT EXISTS suspended_until timestamptz,
  ADD COLUMN IF NOT EXISTS case_reason text, ADD COLUMN IF NOT EXISTS explanation_request text, ADD COLUMN IF NOT EXISTS explanation_requested_at timestamptz,
  ADD COLUMN IF NOT EXISTS explanation_reply text, ADD COLUMN IF NOT EXISTS explanation_replied_at timestamptz;
--> statement-breakpoint
ALTER TABLE care_candidates ADD COLUMN IF NOT EXISTS complaints_counted_from timestamptz, ADD COLUMN IF NOT EXISTS suspended_until timestamptz,
  ADD COLUMN IF NOT EXISTS explanation_request text, ADD COLUMN IF NOT EXISTS explanation_requested_at timestamptz,
  ADD COLUMN IF NOT EXISTS explanation_reply text, ADD COLUMN IF NOT EXISTS explanation_replied_at timestamptz;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS partner_monthly_bonuses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  subject varchar(10) NOT NULL CHECK (subject IN ('pro', 'care')),
  subject_id uuid NOT NULL,
  month date NOT NULL,
  positive_ratings integer NOT NULL,
  amount_minor bigint NOT NULL,
  currency_code char(3) NOT NULL REFERENCES currencies(code),
  awarded_by uuid REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT partner_monthly_bonuses_one_per_month UNIQUE (subject, subject_id, month)
);
