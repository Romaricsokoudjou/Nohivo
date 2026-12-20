-- NOHIVO LINGO, étape 1 (ajouts seulement : aucune donnée existante n'est modifiée ni supprimée).
-- Professeur : langue maternelle, langues parlées avec leur niveau, langues dans lesquelles il explique ses cours.
CREATE TABLE IF NOT EXISTS "lingo_teachers" (
	"pro_id" uuid PRIMARY KEY NOT NULL REFERENCES "pro_profiles"("id") ON DELETE CASCADE,
	"mother_tongue" varchar(12) REFERENCES "teaching_languages"("code"),
	"spoken" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"explains_in" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"pro_created" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
-- Élève : langue maternelle, langue à apprendre, niveau CECRL actuel et visé, objectif, heures par semaine.
CREATE TABLE IF NOT EXISTS "lingo_learners" (
	"user_id" uuid PRIMARY KEY NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
	"mother_tongue" varchar(12) REFERENCES "teaching_languages"("code"),
	"target_language" varchar(12) REFERENCES "teaching_languages"("code"),
	"level" varchar(2),
	"goal_level" varchar(2),
	"goal" varchar(20),
	"hours_per_week" smallint,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "lingo_learners_level_ck" CHECK ("level" IS NULL OR "level" IN ('A1', 'A2', 'B1', 'B2', 'C1', 'C2')),
	CONSTRAINT "lingo_learners_goal_level_ck" CHECK ("goal_level" IS NULL OR "goal_level" IN ('A1', 'A2', 'B1', 'B2', 'C1', 'C2')),
	CONSTRAINT "lingo_learners_hours_ck" CHECK ("hours_per_week" IS NULL OR "hours_per_week" BETWEEN 1 AND 40)
);
--> statement-breakpoint
-- Scénario de la vidéo de 5 minutes, préparé une fois par langue enseignée.
CREATE TABLE IF NOT EXISTS "lingo_scripts" (
	"language_code" varchar(12) PRIMARY KEY NOT NULL REFERENCES "teaching_languages"("code") ON DELETE CASCADE,
	"body" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
-- Vidéo de présentation (validée à part par l'administration) et spécialités de chaque offre de cours.
ALTER TABLE "teacher_offers" ADD COLUMN IF NOT EXISTS "video_key" text;--> statement-breakpoint
ALTER TABLE "teacher_offers" ADD COLUMN IF NOT EXISTS "video_upload_id" text;--> statement-breakpoint
ALTER TABLE "teacher_offers" ADD COLUMN IF NOT EXISTS "video_size" bigint;--> statement-breakpoint
ALTER TABLE "teacher_offers" ADD COLUMN IF NOT EXISTS "video_seconds" integer;--> statement-breakpoint
ALTER TABLE "teacher_offers" ADD COLUMN IF NOT EXISTS "video_status" varchar(10) DEFAULT 'none' NOT NULL;--> statement-breakpoint
ALTER TABLE "teacher_offers" ADD COLUMN IF NOT EXISTS "video_note" text;--> statement-breakpoint
ALTER TABLE "teacher_offers" ADD COLUMN IF NOT EXISTS "video_uploaded_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "teacher_offers" ADD COLUMN IF NOT EXISTS "video_reviewed_by" uuid REFERENCES "users"("id");--> statement-breakpoint
ALTER TABLE "teacher_offers" ADD COLUMN IF NOT EXISTS "video_reviewed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "teacher_offers" ADD COLUMN IF NOT EXISTS "specialties" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
DO $$ BEGIN
	ALTER TABLE "teacher_offers" ADD CONSTRAINT "teacher_offers_video_status_ck" CHECK ("video_status" IN ('none', 'uploading', 'pending', 'approved', 'rejected'));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "teacher_offers_video_status_idx" ON "teacher_offers" ("video_status");--> statement-breakpoint

-- Langues ajoutées au lancement de NOHIVO LINGO (d'autres peuvent être ajoutées dans l'administration).
INSERT INTO "teaching_languages" ("code", "name_fr", "name_en", "sort_order") VALUES
('sw', 'Swahili', 'Swahili', 15),
('sg', 'Sango', 'Sango', 16),
('ln', 'Lingala', 'Lingala', 17),
('ha', 'Haoussa', 'Hausa', 18),
('yo', 'Yoruba', 'Yoruba', 19),
('wo', 'Wolof', 'Wolof', 20),
('ff', 'Peul (fulfulde)', 'Fula (Fulfulde)', 21),
('ig', 'Igbo', 'Igbo', 22),
('am', 'Amharique', 'Amharic', 23)
ON CONFLICT ("code") DO NOTHING;
