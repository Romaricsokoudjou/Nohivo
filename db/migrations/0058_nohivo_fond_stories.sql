-- NOHIVO : image de fond du profil et stories (Romaric, 2026-12-16). Ajouts seulement : rien n'est modifié ni supprimé.
-- Image de fond derrière le nom, sur le profil de chaque compte.
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "cover_key" text;
--> statement-breakpoint
-- Une story : une photo, un texte court en option, visible 24 heures par tout le monde ou par les abonnés.
CREATE TABLE IF NOT EXISTS "social_stories" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "author_id" uuid NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "image_key" text NOT NULL,
  "caption" varchar(100),
  "audience" varchar(12) DEFAULT 'public' NOT NULL CHECK ("audience" IN ('public', 'followers')),
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "expires_at" timestamp with time zone DEFAULT (now() + interval '24 hours') NOT NULL,
  "deleted_at" timestamp with time zone,
  "deleted_by" uuid REFERENCES "users"("id"),
  "deleted_reason" varchar(300),
  "reviewed_at" timestamp with time zone,
  "reviewed_by" uuid REFERENCES "users"("id")
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "social_stories_author_idx" ON "social_stories" ("author_id", "created_at");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "social_stories_live_idx" ON "social_stories" ("expires_at") WHERE "deleted_at" IS NULL;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "social_story_views" (
  "story_id" uuid NOT NULL REFERENCES "social_stories"("id") ON DELETE CASCADE,
  "viewer_id" uuid NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "viewed_at" timestamp with time zone DEFAULT now() NOT NULL,
  PRIMARY KEY ("story_id", "viewer_id")
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "social_story_reports" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "story_id" uuid NOT NULL REFERENCES "social_stories"("id") ON DELETE CASCADE,
  "reporter_id" uuid NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "reason" varchar(30) NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  UNIQUE ("story_id", "reporter_id")
);
