-- ADMIN délégués (Romaric, 2026-12-22) : « Le super administrateur détient la gestion totale » ; un administrateur délégué a
-- « le même pouvoir que moi, sauf la gestion des finances » : il peut ordonner un remboursement ou un virement, « je suis le seul
-- qui peut confirmer ou valider par un bouton » ; zones d'une ou plusieurs villes ou pays ; salaires fixés par le super administrateur.
-- Additive only: no existing row is changed or deleted (users.admin_country_code stays, copied into admin_zones).

CREATE TABLE IF NOT EXISTS "admin_zones" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "user_id" uuid NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "country_code" char(2) NOT NULL REFERENCES "countries"("code"),
  "city_id" uuid REFERENCES "cities"("id"),
  "created_at" timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "admin_zones_unique" ON "admin_zones" ("user_id", "country_code", coalesce("city_id", '00000000-0000-0000-0000-000000000000'::uuid));
--> statement-breakpoint
INSERT INTO "admin_zones" ("user_id", "country_code")
SELECT u.id, u.admin_country_code FROM users u
WHERE u.admin_country_code IS NOT NULL AND u.admin_role_id IS NOT NULL
ON CONFLICT DO NOTHING;
--> statement-breakpoint
INSERT INTO admin_roles (key, name, description) VALUES
  ('delegate_admin', 'Administrateur délégué', 'Les mêmes pouvoirs que le super administrateur dans sa zone, sauf les finances : ses remboursements et virements attendent la validation du super administrateur')
ON CONFLICT (key) DO NOTHING;
--> statement-breakpoint
INSERT INTO admin_role_permissions (role_id, permission)
SELECT r.id, ap.key FROM admin_roles r CROSS JOIN admin_permissions ap
WHERE r.key = 'delegate_admin' AND ap.key NOT IN ('admins.manage', 'security.manage')
ON CONFLICT DO NOTHING;
--> statement-breakpoint
-- Money that leaves NOHIVO, asked by anyone but the super administrator: kept here until he validates or refuses it.
CREATE TABLE IF NOT EXISTS "admin_money_requests" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "kind" varchar(40) NOT NULL,
  "label" varchar(200) NOT NULL,
  "method" varchar(8) NOT NULL,
  "path" varchar(300) NOT NULL,
  "body" jsonb NOT NULL DEFAULT '{}'::jsonb,
  "amount_minor" bigint,
  "currency_code" char(3),
  "subject" varchar(300),
  "requested_by" uuid NOT NULL REFERENCES "users"("id"),
  "status" varchar(12) NOT NULL DEFAULT 'pending' CHECK ("status" IN ('pending', 'running', 'done', 'failed', 'refused', 'cancelled')),
  "decided_by" uuid REFERENCES "users"("id"),
  "decided_at" timestamptz,
  "reason" varchar(500),
  "error" varchar(120),
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "updated_at" timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "admin_money_requests_status_idx" ON "admin_money_requests" ("status", "created_at");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "admin_money_requests_path_idx" ON "admin_money_requests" ("path") WHERE "status" IN ('pending', 'running', 'failed');
--> statement-breakpoint
-- Salaries of the administrators, set by the super administrator; each payment is written down.
CREATE TABLE IF NOT EXISTS "admin_salaries" (
  "user_id" uuid PRIMARY KEY REFERENCES "users"("id") ON DELETE CASCADE,
  "amount_minor" bigint NOT NULL CHECK ("amount_minor" >= 0),
  "currency_code" char(3) NOT NULL REFERENCES "currencies"("code"),
  "note" varchar(300),
  "updated_by" uuid REFERENCES "users"("id"),
  "updated_at" timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "admin_salary_payments" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "user_id" uuid NOT NULL REFERENCES "users"("id"),
  "month" char(7) NOT NULL,
  "amount_minor" bigint NOT NULL CHECK ("amount_minor" > 0),
  "currency_code" char(3) NOT NULL REFERENCES "currencies"("code"),
  "method" varchar(20) NOT NULL CHECK ("method" IN ('mobile_money', 'bank_transfer', 'cash', 'other')),
  "reference" varchar(120),
  "paid_by" uuid NOT NULL REFERENCES "users"("id"),
  "created_at" timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "admin_salary_payments_month_idx" ON "admin_salary_payments" ("user_id", "month");
