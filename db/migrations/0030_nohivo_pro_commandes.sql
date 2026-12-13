-- NOHIVO PRO, lot 4 : suivi des commandes (en route, arrivé sur place), refus motivé, position du client.
-- Ajouts seulement : deux valeurs d'énumération et des colonnes facultatives.
ALTER TYPE booking_status ADD VALUE IF NOT EXISTS 'on_the_way' AFTER 'accepted';
--> statement-breakpoint
ALTER TYPE booking_status ADD VALUE IF NOT EXISTS 'arrived' AFTER 'on_the_way';
--> statement-breakpoint
ALTER TABLE bookings
  ADD COLUMN IF NOT EXISTS eta_minutes smallint,
  ADD COLUMN IF NOT EXISTS on_the_way_at timestamptz,
  ADD COLUMN IF NOT EXISTS arrived_at timestamptz;
--> statement-breakpoint
ALTER TABLE service_requests
  ADD COLUMN IF NOT EXISTS decline_reason text,
  ADD COLUMN IF NOT EXISTS declined_at timestamptz,
  ADD COLUMN IF NOT EXISTS client_lat double precision,
  ADD COLUMN IF NOT EXISTS client_lng double precision;
