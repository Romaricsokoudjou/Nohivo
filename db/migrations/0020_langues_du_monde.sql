-- Langues de l'interface : espagnol, allemand, portugais et arabe en plus du français et de l'anglais.
-- Les contenus gardés en français et en anglais (métiers, catégories, pays) s'affichent en anglais pour ces langues.
INSERT INTO languages (code, name, native_name) VALUES
  ('es', 'Spanish', 'Español'),
  ('de', 'German', 'Deutsch'),
  ('pt', 'Portuguese', 'Português'),
  ('ar', 'Arabic', 'العربية')
ON CONFLICT (code) DO NOTHING;
