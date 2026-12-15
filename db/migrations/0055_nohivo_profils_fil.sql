-- NOHIVO : profils publics (@identifiant, bio), abonnements entre profils et fil d'actualité (texte ou photo,
-- J'aime, commentaires, signalements). Ajouts seulement : rien n'est modifié ni supprimé.
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "handle" varchar(30);
--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "bio" varchar(160);
--> statement-breakpoint
-- Interdiction de publier et de commenter dans le fil, décidée par un administrateur (le reste du compte reste ouvert).
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "social_suspended_until" timestamp with time zone;
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "users_handle_lower_key" ON "users" (lower("handle")) WHERE "handle" IS NOT NULL;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "social_follows" (
  "follower_id" uuid NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "followee_id" uuid NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  PRIMARY KEY ("follower_id", "followee_id"),
  CHECK ("follower_id" <> "followee_id")
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "social_follows_followee_idx" ON "social_follows" ("followee_id", "created_at" DESC);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "social_posts" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "author_id" uuid NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "body" varchar(2000),
  "image_key" text,
  "audience" varchar(12) DEFAULT 'public' NOT NULL CHECK ("audience" IN ('public', 'followers')),
  "like_count" integer DEFAULT 0 NOT NULL,
  "comment_count" integer DEFAULT 0 NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "deleted_at" timestamp with time zone,
  "deleted_by" uuid REFERENCES "users"("id"),
  "deleted_reason" varchar(300),
  "reviewed_at" timestamp with time zone,
  "reviewed_by" uuid REFERENCES "users"("id"),
  CHECK ("body" IS NOT NULL OR "image_key" IS NOT NULL)
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "social_posts_recent_idx" ON "social_posts" ("created_at" DESC) WHERE "deleted_at" IS NULL;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "social_posts_author_idx" ON "social_posts" ("author_id", "created_at" DESC);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "social_likes" (
  "post_id" uuid NOT NULL REFERENCES "social_posts"("id") ON DELETE CASCADE,
  "user_id" uuid NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  PRIMARY KEY ("post_id", "user_id")
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "social_comments" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "post_id" uuid NOT NULL REFERENCES "social_posts"("id") ON DELETE CASCADE,
  "author_id" uuid NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "body" varchar(500) NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "deleted_at" timestamp with time zone
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "social_comments_post_idx" ON "social_comments" ("post_id", "created_at");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "social_reports" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "post_id" uuid NOT NULL REFERENCES "social_posts"("id") ON DELETE CASCADE,
  "reporter_id" uuid NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "reason" varchar(30) NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  UNIQUE ("post_id", "reporter_id")
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "social_reports_post_idx" ON "social_reports" ("post_id");
