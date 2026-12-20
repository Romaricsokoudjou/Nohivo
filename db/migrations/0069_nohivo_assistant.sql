-- Assistant NOHIVO (Romaric, 2026-12-20 : « Il doit agir comme un assistant », « Assistant Nohivo », « expliquer d'A à Z nohivo »).
-- Only counters are kept (messages and words used per person per day), never the conversation. Additive only.
CREATE TABLE IF NOT EXISTS assistant_usage (
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  day date NOT NULL,
  messages integer NOT NULL DEFAULT 0,
  tokens integer NOT NULL DEFAULT 0,
  PRIMARY KEY (user_id, day)
);
CREATE INDEX IF NOT EXISTS assistant_usage_day_idx ON assistant_usage (day);
INSERT INTO platform_settings (key, value) VALUES ('assistant', '{"enabled": true, "dailyPerUser": 40, "dailyTotal": 5000, "model": "gpt-4o-mini"}'::jsonb)
ON CONFLICT (key) DO NOTHING;
