-- NOHIVO ADMIN (Romaric, 2026-12-20): « beaucoup de rôles que je pourrais attribuer » pour déléguer, une équipe par pays,
-- un 2e administrateur pour les gros retraits et remboursements ; STORE : prix de livraison fixé par l'administrateur
-- quand le produit part d'un autre pays. Additive only: no existing row is changed or deleted.

INSERT INTO admin_permissions (key, description) VALUES
  ('cash.manage', 'Valider les recharges et envoyer les retraits'),
  ('refunds.manage', 'Décider et payer les remboursements'),
  ('rates.manage', 'Changer les tarifs, commissions et prix de livraison'),
  ('ride.manage', 'Gérer les chauffeurs et livreurs'),
  ('lingo.manage', 'Gérer les professeurs NOHIVO LINGO')
ON CONFLICT (key) DO NOTHING;

INSERT INTO admin_role_permissions (role_id, permission)
SELECT r.id, p FROM admin_roles r, unnest(ARRAY['cash.manage', 'refunds.manage', 'rates.manage', 'ride.manage', 'lingo.manage']) AS p
WHERE r.key = 'super_admin'
ON CONFLICT DO NOTHING;

-- Roles made by the super administrator by ticking boxes; the ready-made ones stay as they are.
ALTER TABLE admin_roles ADD COLUMN IF NOT EXISTS custom boolean NOT NULL DEFAULT false;
-- An administrator may work for one country only (null = every country).
ALTER TABLE users ADD COLUMN IF NOT EXISTS admin_country_code char(2) REFERENCES countries(code);

INSERT INTO admin_roles (key, name, description) VALUES
  ('pros_verifier', 'Vérification des pros', 'Dossiers et documents WORKERS, HOME SERVICES, annonces'),
  ('ride_manager', 'Responsable RIDE', 'Chauffeurs et livreurs, dossiers, véhicules, courses'),
  ('cashier', 'Caisse : retraits et recharges', 'Valide les recharges et envoie les retraits'),
  ('refunds_manager', 'Remboursements', 'Étudie, décide et paie les remboursements'),
  ('rates_manager', 'Tarifs et commissions', 'Prix, pourcentages et prix de livraison'),
  ('lingo_manager', 'NOHIVO LINGO', 'Professeurs, offres et vidéos'),
  ('ads_manager', 'NOHIVO ADS', 'Publicités'),
  ('content_manager', 'Contenu de l''accueil', 'Catégories, métiers, villes et produits affichés'),
  ('auditor', 'Auditeur général', 'Lecture seule : journal, finances, statistiques')
ON CONFLICT (key) DO NOTHING;

INSERT INTO admin_role_permissions (role_id, permission)
SELECT r.id, x.p FROM (VALUES
  ('pros_verifier', 'pros.verify'), ('pros_verifier', 'users.read'), ('pros_verifier', 'stats.read'),
  ('ride_manager', 'ride.manage'), ('ride_manager', 'bookings.read'), ('ride_manager', 'users.read'), ('ride_manager', 'stats.read'),
  ('cashier', 'cash.manage'), ('cashier', 'finance.read'), ('cashier', 'users.read'),
  ('refunds_manager', 'refunds.manage'), ('refunds_manager', 'finance.read'), ('refunds_manager', 'bookings.read'), ('refunds_manager', 'users.read'),
  ('rates_manager', 'rates.manage'), ('rates_manager', 'finance.read'), ('rates_manager', 'store.read'),
  ('lingo_manager', 'lingo.manage'), ('lingo_manager', 'users.read'),
  ('ads_manager', 'ads.manage'),
  ('content_manager', 'catalog.manage'), ('content_manager', 'geo.manage'), ('content_manager', 'store.products'), ('content_manager', 'store.read'),
  ('auditor', 'audit.read'), ('auditor', 'finance.read'), ('auditor', 'stats.read'), ('auditor', 'users.read'), ('auditor', 'bookings.read'),
  ('auditor', 'security.read'), ('auditor', 'store.read'), ('auditor', 'place.read')
) AS x(k, p) JOIN admin_roles r ON r.key = x.k JOIN admin_permissions ap ON ap.key = x.p
ON CONFLICT DO NOTHING;

-- Large withdrawals: one administrator confirms, another one sends.
ALTER TABLE withdrawals ADD COLUMN IF NOT EXISTS approved_by uuid REFERENCES users(id);
ALTER TABLE withdrawals ADD COLUMN IF NOT EXISTS approved_at timestamptz;

-- STORE: delivery from another country, priced by the administration after looking at the order.
CREATE TABLE IF NOT EXISTS store_delivery_quotes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id uuid NOT NULL REFERENCES users(id),
  variant_id uuid NOT NULL REFERENCES store_product_variants(id),
  quantity integer NOT NULL CHECK (quantity BETWEEN 1 AND 10),
  delivery jsonb NOT NULL,
  currency_code char(3) NOT NULL REFERENCES currencies(code),
  status varchar(12) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'quoted', 'ordered', 'cancelled', 'expired')),
  fee_minor bigint CHECK (fee_minor >= 0),
  admin_note varchar(500),
  quoted_by uuid REFERENCES users(id),
  quoted_at timestamptz,
  expires_at timestamptz,
  order_id uuid REFERENCES store_orders(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS store_delivery_quotes_status_idx ON store_delivery_quotes (status, created_at);
CREATE INDEX IF NOT EXISTS store_delivery_quotes_client_idx ON store_delivery_quotes (client_id, created_at);
