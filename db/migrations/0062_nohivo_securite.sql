-- NOHIVO : sécurité des comptes et de l'administration (Romaric, 19 décembre 2026, « PROMPT GLOBAL – SÉCURISATION ET
-- OPTIMISATION DE L'INFRASTRUCTURE NOHIVO », étape 1). Double vérification (application d'authentification, codes de secours),
-- sessions en attente du deuxième facteur, journal des événements de sécurité, blocages temporaires, limites réglables.
-- Ajouts seulement : rien n'est modifié ni supprimé.
ALTER TABLE "sessions" ADD COLUMN IF NOT EXISTS "mfa_pending" boolean DEFAULT false NOT NULL;
--> statement-breakpoint
ALTER TABLE "sessions" ADD COLUMN IF NOT EXISTS "mfa_verified_at" timestamp with time zone;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "user_totp" (
	"user_id" uuid PRIMARY KEY NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
	"secret" varchar(64) NOT NULL,
	"enabled_at" timestamp with time zone,
	"last_step" bigint DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "user_recovery_codes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
	"code_hash" char(64) NOT NULL,
	"used_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "user_recovery_codes_user_idx" ON "user_recovery_codes" ("user_id");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "security_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"kind" varchar(40) NOT NULL,
	"user_id" uuid REFERENCES "users"("id") ON DELETE SET NULL,
	"ip" varchar(64),
	"user_agent" varchar(400),
	"details" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "security_events_created_idx" ON "security_events" ("created_at" DESC);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "security_events_kind_idx" ON "security_events" ("kind", "created_at" DESC);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "security_events_user_idx" ON "security_events" ("user_id", "created_at" DESC);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "security_blocks" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"subject" varchar(120) NOT NULL,
	"reason" varchar(200) NOT NULL,
	"until" timestamp with time zone NOT NULL,
	"created_by" uuid REFERENCES "users"("id"),
	"lifted_at" timestamp with time zone,
	"lifted_by" uuid REFERENCES "users"("id"),
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "security_blocks_subject_idx" ON "security_blocks" ("subject", "until" DESC);
--> statement-breakpoint
-- Limites de requêtes par minute (valeurs de départ de son cahier, réglables dans ADMIN › Sécurité).
INSERT INTO "platform_settings" ("key", "value") VALUES
('security_rate_limits', '{"user": 60, "driver": 120, "admin": 120, "anonymous": 300, "search": 30, "login": 5, "otp": 5, "payment": 10, "gps": 30}'::jsonb),
('admin_session_hours', '12'::jsonb)
ON CONFLICT ("key") DO NOTHING;
--> statement-breakpoint
INSERT INTO "admin_permissions" ("key", "description") VALUES
('security.read', 'Sécurité : voir les requêtes, les connexions échouées, les blocages et le journal de sécurité'),
('security.manage', 'Sécurité : régler les limites, bloquer ou débloquer, fermer des sessions')
ON CONFLICT ("key") DO UPDATE SET "description" = EXCLUDED."description";
--> statement-breakpoint
INSERT INTO "admin_role_permissions" ("role_id", "permission")
SELECT r.id, v.perm FROM (VALUES ('security.read'), ('security.manage')) AS v(perm)
JOIN "admin_roles" r ON r.key = 'super_admin'
ON CONFLICT DO NOTHING;
