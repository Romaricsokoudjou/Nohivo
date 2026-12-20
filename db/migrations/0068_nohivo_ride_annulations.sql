-- NOHIVO RIDE (Romaric, 2026-12-20) : portefeuille obligatoire, annulations et retards.
-- Annulation par le client pendant l'approche = 150 FCFA par km réellement parcouru, versés au chauffeur ;
-- annulation par le chauffeur = rien pour le client et sanctions croissantes ; retard excessif = annulation sans frais
-- et recherche d'un autre chauffeur. Tout est réglable par pays dans ADMIN › Portefeuilles et annulations.
-- Additive only: no existing row is changed or deleted.

ALTER TABLE rides ADD COLUMN IF NOT EXISTS approach_m integer NOT NULL DEFAULT 0;
ALTER TABLE rides ADD COLUMN IF NOT EXISTS approach_eta_s integer;
ALTER TABLE rides ADD COLUMN IF NOT EXISTS approach_last_lat double precision;
ALTER TABLE rides ADD COLUMN IF NOT EXISTS approach_last_lng double precision;
ALTER TABLE rides ADD COLUMN IF NOT EXISTS approach_last_at timestamptz;
ALTER TABLE rides ADD COLUMN IF NOT EXISTS approach_still_lat double precision;
ALTER TABLE rides ADD COLUMN IF NOT EXISTS approach_still_lng double precision;
ALTER TABLE rides ADD COLUMN IF NOT EXISTS approach_still_at timestamptz;
ALTER TABLE rides ADD COLUMN IF NOT EXISTS cancel_fee_minor bigint;

CREATE TABLE IF NOT EXISTS ride_cancellations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ride_id uuid NOT NULL REFERENCES rides(id),
  kind varchar(12) NOT NULL CHECK (kind IN ('client', 'courier', 'late')),
  service varchar(10) NOT NULL,
  country_code char(2) REFERENCES countries(code),
  client_id uuid REFERENCES users(id),
  courier_id uuid REFERENCES couriers(id),
  approach_m integer NOT NULL DEFAULT 0,
  fee_minor bigint NOT NULL DEFAULT 0,
  currency_code char(3),
  sanction varchar(12),
  sanction_until timestamptz,
  reason varchar(500),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ride_cancellations_courier_idx ON ride_cancellations (courier_id, created_at);
CREATE INDEX IF NOT EXISTS ride_cancellations_country_idx ON ride_cancellations (country_code, created_at);

INSERT INTO platform_settings (key, value) VALUES ('ride_cancellation', '{}'::jsonb) ON CONFLICT (key) DO NOTHING;
