-- Vidéo de formation et de consignes : dernière étape de l'inscription des professionnels (NOHIVO PRO),
-- des chauffeurs et livreurs (NOHIVO RIDE) et du personnel à domicile (NOHIVO HOME SERVICES).
-- Les liens YouTube sont dans platform_settings (clé training_videos). Ajout seulement : une table.
CREATE TABLE IF NOT EXISTS training_views (
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind varchar(10) NOT NULL,
  video_url text NOT NULL,
  watched_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, kind)
);
