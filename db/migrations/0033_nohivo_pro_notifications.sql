-- NOHIVO PRO, lot 7 : relais des notifications importantes par e-mail et SMS.
-- Ajouts seulement : une colonne facultative, un index partiel et un journal des envois.
ALTER TABLE notifications ADD COLUMN IF NOT EXISTS relay_state varchar(12);
--> statement-breakpoint
-- Les notifications déjà existantes ne sont jamais relayées après coup.
UPDATE notifications SET relay_state = 'old' WHERE relay_state IS NULL AND created_at > now() - interval '1 day';
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS notifications_relay_idx ON notifications (created_at) WHERE relay_state IS NULL;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS notification_deliveries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  notification_id uuid NOT NULL REFERENCES notifications(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  channel notification_channel NOT NULL,
  status varchar(12) NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS notification_deliveries_user_idx ON notification_deliveries (user_id, created_at);
