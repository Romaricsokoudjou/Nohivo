-- ADMIN délégués, étape 3 (Romaric, 2026-12-22) : « Un administrateur délégué peut envoyer une notification, comme un lien de
-- conférence, à sa ville, ou à son pays, ou aux villes ou pays sur lesquels il a le pouvoir. »
-- Additive only: a new permission, a new table; nothing changed or deleted.
INSERT INTO "admin_permissions" ("key", "description") VALUES
  ('zone.notify', 'Envoyer une notification, avec un lien si besoin, aux personnes de ses villes ou pays')
ON CONFLICT ("key") DO NOTHING;
--> statement-breakpoint
INSERT INTO admin_role_permissions (role_id, permission)
SELECT r.id, 'zone.notify' FROM admin_roles r WHERE r.key IN ('super_admin', 'delegate_admin')
ON CONFLICT DO NOTHING;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "admin_zone_messages" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "sent_by" uuid NOT NULL REFERENCES "users"("id"),
  "title" varchar(120) NOT NULL,
  "message" varchar(1000) NOT NULL,
  "link" varchar(255),
  "targets" jsonb NOT NULL,
  "recipients" integer NOT NULL DEFAULT 0,
  "created_at" timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "admin_zone_messages_sender_idx" ON "admin_zone_messages" ("sent_by", "created_at");
