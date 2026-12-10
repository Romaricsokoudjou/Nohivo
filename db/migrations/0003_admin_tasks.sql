-- Tableau de bord general : taches confiees entre comptes administrateurs.
CREATE TYPE "public"."admin_task_status" AS ENUM('todo', 'in_progress', 'done', 'cancelled');--> statement-breakpoint
CREATE TYPE "public"."admin_task_priority" AS ENUM('low', 'normal', 'high', 'urgent');--> statement-breakpoint
CREATE TABLE "admin_tasks" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"title" varchar(160) NOT NULL,
	"description" text,
	"category" varchar(30) DEFAULT 'other' NOT NULL,
	"priority" "admin_task_priority" DEFAULT 'normal' NOT NULL,
	"status" "admin_task_status" DEFAULT 'todo' NOT NULL,
	"assignee_id" uuid NOT NULL REFERENCES "users"("id"),
	"created_by" uuid NOT NULL REFERENCES "users"("id"),
	"due_at" timestamp with time zone,
	"link" varchar(255),
	"completed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint
CREATE INDEX "admin_tasks_assignee_idx" ON "admin_tasks" USING btree ("assignee_id","status");--> statement-breakpoint
CREATE INDEX "admin_tasks_status_idx" ON "admin_tasks" USING btree ("status","due_at");--> statement-breakpoint
CREATE TABLE "admin_task_notes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"task_id" uuid NOT NULL REFERENCES "admin_tasks"("id") ON DELETE CASCADE,
	"author_id" uuid NOT NULL REFERENCES "users"("id"),
	"body" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint
CREATE INDEX "admin_task_notes_task_idx" ON "admin_task_notes" USING btree ("task_id","created_at");--> statement-breakpoint
INSERT INTO "admin_permissions" ("key", "description") VALUES ('tasks.assign', 'Confier des tâches à d''autres comptes administrateurs et suivre celles de l''équipe') ON CONFLICT ("key") DO NOTHING;--> statement-breakpoint
INSERT INTO "admin_role_permissions" ("role_id", "permission") SELECT "id", 'tasks.assign' FROM "admin_roles" WHERE "key" = 'super_admin' ON CONFLICT DO NOTHING;
