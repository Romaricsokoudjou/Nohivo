-- NOHIVO CARE : recrutement, vérification, formation et placement de personnel à domicile.
-- Un candidat n'est visible des clients qu'au statut 'validated', après toutes les étapes obligatoires.
INSERT INTO "admin_permissions" ("key", "description") VALUES ('care.manage', 'Gérer NOHIVO CARE : candidats, documents, formations, placements et incidents') ON CONFLICT ("key") DO NOTHING;
--> statement-breakpoint
INSERT INTO "admin_role_permissions" ("role_id", "permission") SELECT "id", 'care.manage' FROM "admin_roles" WHERE "key" IN ('super_admin', 'moderator') ON CONFLICT DO NOTHING;
--> statement-breakpoint
CREATE TABLE "care_trades" (
	"slug" varchar(60) PRIMARY KEY NOT NULL,
	"name_fr" varchar(120) NOT NULL,
	"name_en" varchar(120) NOT NULL,
	"description_fr" text,
	"description_en" text,
	-- Métier de garde d'enfants : contrôles renforcés obligatoires.
	"child_care" boolean DEFAULT false NOT NULL,
	"sort_order" integer DEFAULT 100 NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
INSERT INTO "care_trades" ("slug", "name_fr", "name_en", "description_fr", "description_en", "child_care", "sort_order") VALUES
	('menage', 'Ménagère et aide ménagère', 'Housekeeper', 'Ménage, linge, repassage, rangement.', 'Cleaning, laundry, ironing, tidying.', false, 10),
	('garde-enfants', 'Baby-sitter et garde d''enfants', 'Babysitter and childminder', 'Garde, repas, sorties d''école, aide aux devoirs.', 'Childcare, meals, school runs, homework help.', true, 20),
	('aide-domicile', 'Aide à domicile', 'Home help', 'Accompagnement des personnes âgées ou dépendantes au quotidien.', 'Day-to-day support for elderly or dependent people.', false, 30),
	('entretien', 'Agent d''entretien', 'Maintenance and cleaning agent', 'Entretien des locaux, cours, jardins et parties communes.', 'Upkeep of premises, yards, gardens and shared areas.', false, 40),
	('demenagement', 'Déménageur', 'Mover', 'Emballage, port de charges, chargement et installation.', 'Packing, carrying, loading and setting up.', false, 50),
	('polyvalent', 'Personnel polyvalent', 'All-round domestic staff', 'Tâches domestiques variées selon les besoins du foyer.', 'Various household tasks as needed.', false, 60)
ON CONFLICT ("slug") DO NOTHING;
--> statement-breakpoint
CREATE TABLE "care_candidates" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL UNIQUE REFERENCES "users"("id") ON DELETE CASCADE,
	"status" varchar(24) DEFAULT 'candidate' NOT NULL,
	"city_id" uuid NOT NULL REFERENCES "cities"("id"),
	"district" varchar(120),
	"headline" varchar(160),
	"bio" text,
	"experience_years" integer DEFAULT 0 NOT NULL,
	"skills" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"languages" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"availability" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"photo_key" text,
	"status_reason" text,
	"submitted_at" timestamp with time zone,
	"validated_at" timestamp with time zone,
	"validated_by" uuid REFERENCES "users"("id"),
	"suspended_at" timestamp with time zone,
	"suspended_by" uuid REFERENCES "users"("id"),
	"rating_avg" numeric(3, 2) DEFAULT 0 NOT NULL,
	"rating_count" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "care_candidates_status_ck" CHECK ("status" IN ('candidate', 'verifying', 'training', 'awaiting_validation', 'validated', 'rejected', 'suspended')),
	CONSTRAINT "care_candidates_experience_ck" CHECK ("experience_years" BETWEEN 0 AND 60)
);
--> statement-breakpoint
CREATE INDEX "care_candidates_status_idx" ON "care_candidates" ("status", "city_id");
--> statement-breakpoint
CREATE TABLE "care_candidate_trades" (
	"candidate_id" uuid NOT NULL REFERENCES "care_candidates"("id") ON DELETE CASCADE,
	"trade_slug" varchar(60) NOT NULL REFERENCES "care_trades"("slug"),
	PRIMARY KEY ("candidate_id", "trade_slug")
);
--> statement-breakpoint
-- Pièces justificatives : stockées sous private/care/, visibles seulement par l'équipe (chaque ouverture est journalisée).
CREATE TABLE "care_documents" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"candidate_id" uuid NOT NULL REFERENCES "care_candidates"("id") ON DELETE CASCADE,
	"kind" varchar(30) NOT NULL,
	"object_key" text NOT NULL,
	"file_name" varchar(200) NOT NULL,
	"status" varchar(12) DEFAULT 'pending' NOT NULL,
	"review_note" text,
	"reviewed_by" uuid REFERENCES "users"("id"),
	"reviewed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "care_documents_kind_ck" CHECK ("kind" IN ('identity', 'proof_of_address', 'criminal_record', 'diploma', 'certificate', 'medical', 'reference_letter', 'other')),
	CONSTRAINT "care_documents_status_ck" CHECK ("status" IN ('pending', 'approved', 'rejected'))
);
--> statement-breakpoint
CREATE TABLE "care_references" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"candidate_id" uuid NOT NULL REFERENCES "care_candidates"("id") ON DELETE CASCADE,
	"kind" varchar(14) NOT NULL,
	"name" varchar(160) NOT NULL,
	"phone" varchar(30) NOT NULL,
	"relation" varchar(160) NOT NULL,
	"child_care" boolean DEFAULT false NOT NULL,
	"status" varchar(14) DEFAULT 'pending' NOT NULL,
	"notes" text,
	"checked_by" uuid REFERENCES "users"("id"),
	"checked_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "care_references_kind_ck" CHECK ("kind" IN ('personal', 'professional')),
	CONSTRAINT "care_references_status_ck" CHECK ("status" IN ('pending', 'confirmed', 'unreachable', 'negative'))
);
--> statement-breakpoint
CREATE TABLE "care_interviews" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"candidate_id" uuid NOT NULL REFERENCES "care_candidates"("id") ON DELETE CASCADE,
	"scheduled_at" timestamp with time zone NOT NULL,
	"mode" varchar(12) DEFAULT 'in_person' NOT NULL,
	"place" varchar(255),
	"interviewer_id" uuid REFERENCES "users"("id"),
	"status" varchar(12) DEFAULT 'scheduled' NOT NULL,
	"outcome" varchar(8),
	"notes" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "care_interviews_mode_ck" CHECK ("mode" IN ('in_person', 'video', 'phone')),
	CONSTRAINT "care_interviews_status_ck" CHECK ("status" IN ('scheduled', 'done', 'missed', 'cancelled')),
	CONSTRAINT "care_interviews_outcome_ck" CHECK ("outcome" IS NULL OR "outcome" IN ('passed', 'failed'))
);
--> statement-breakpoint
-- Résultat de chaque étape de vérification (une ligne par étape, la dernière décision fait foi).
CREATE TABLE "care_checks" (
	"candidate_id" uuid NOT NULL REFERENCES "care_candidates"("id") ON DELETE CASCADE,
	"step" varchar(30) NOT NULL,
	"result" varchar(8) NOT NULL,
	"note" text,
	"checked_by" uuid REFERENCES "users"("id"),
	"checked_at" timestamp with time zone DEFAULT now() NOT NULL,
	PRIMARY KEY ("candidate_id", "step"),
	CONSTRAINT "care_checks_step_ck" CHECK ("step" IN ('identity', 'documents', 'references', 'interview', 'behaviour', 'skills', 'training', 'final', 'criminal_record', 'child_references', 'child_safety_training')),
	CONSTRAINT "care_checks_result_ck" CHECK ("result" IN ('passed', 'failed'))
);
--> statement-breakpoint
CREATE TABLE "care_trainings" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"candidate_id" uuid NOT NULL REFERENCES "care_candidates"("id") ON DELETE CASCADE,
	"module" varchar(160) NOT NULL,
	"starts_on" date,
	"ends_on" date,
	"status" varchar(12) DEFAULT 'planned' NOT NULL,
	"notes" text,
	"recorded_by" uuid REFERENCES "users"("id"),
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "care_trainings_status_ck" CHECK ("status" IN ('planned', 'in_progress', 'passed', 'failed'))
);
--> statement-breakpoint
-- Demande d'un client à NOHIVO (agence) : NOHIVO propose ensuite un ou plusieurs professionnels validés.
CREATE TABLE "care_requests" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"client_id" uuid NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
	"trade_slug" varchar(60) NOT NULL REFERENCES "care_trades"("slug"),
	"city_id" uuid NOT NULL REFERENCES "cities"("id"),
	"district" varchar(120),
	"address" text,
	"preferred_candidate_id" uuid REFERENCES "care_candidates"("id") ON DELETE SET NULL,
	"schedule" varchar(14) NOT NULL,
	"start_date" date,
	"tasks" text NOT NULL,
	"details" text,
	"children_count" integer,
	"children_ages" varchar(120),
	"status" varchar(12) DEFAULT 'new' NOT NULL,
	"admin_note" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "care_requests_schedule_ck" CHECK ("schedule" IN ('full_time', 'part_time', 'occasional', 'live_in')),
	CONSTRAINT "care_requests_status_ck" CHECK ("status" IN ('new', 'in_review', 'proposed', 'placed', 'closed', 'cancelled'))
);
--> statement-breakpoint
CREATE INDEX "care_requests_client_idx" ON "care_requests" ("client_id", "created_at");
--> statement-breakpoint
CREATE TABLE "care_placements" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"request_id" uuid NOT NULL REFERENCES "care_requests"("id") ON DELETE CASCADE,
	"candidate_id" uuid NOT NULL REFERENCES "care_candidates"("id"),
	"status" varchar(12) DEFAULT 'proposed' NOT NULL,
	"starts_on" date,
	"ends_on" date,
	"terms" text,
	"created_by" uuid REFERENCES "users"("id"),
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "care_placements_status_ck" CHECK ("status" IN ('proposed', 'trial', 'active', 'ended', 'interrupted', 'declined'))
);
--> statement-breakpoint
CREATE INDEX "care_placements_candidate_idx" ON "care_placements" ("candidate_id", "status");
--> statement-breakpoint
-- Réclamations, incidents et signalements. Un signalement de sécurité suspend aussitôt le professionnel concerné.
CREATE TABLE "care_incidents" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"candidate_id" uuid REFERENCES "care_candidates"("id") ON DELETE SET NULL,
	"placement_id" uuid REFERENCES "care_placements"("id") ON DELETE SET NULL,
	"request_id" uuid REFERENCES "care_requests"("id") ON DELETE SET NULL,
	"reported_by" uuid REFERENCES "users"("id"),
	"source" varchar(10) NOT NULL,
	"kind" varchar(12) NOT NULL,
	"severity" varchar(10) DEFAULT 'medium' NOT NULL,
	"description" text NOT NULL,
	"status" varchar(14) DEFAULT 'open' NOT NULL,
	"resolution" text,
	"handled_by" uuid REFERENCES "users"("id"),
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"resolved_at" timestamp with time zone,
	CONSTRAINT "care_incidents_source_ck" CHECK ("source" IN ('client', 'candidate', 'admin')),
	CONSTRAINT "care_incidents_kind_ck" CHECK ("kind" IN ('complaint', 'incident', 'safety', 'quality')),
	CONSTRAINT "care_incidents_severity_ck" CHECK ("severity" IN ('low', 'medium', 'high', 'critical')),
	CONSTRAINT "care_incidents_status_ck" CHECK ("status" IN ('open', 'investigating', 'resolved', 'dismissed'))
);
--> statement-breakpoint
CREATE INDEX "care_incidents_status_idx" ON "care_incidents" ("status", "created_at");
--> statement-breakpoint
CREATE TABLE "care_reviews" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"placement_id" uuid NOT NULL UNIQUE REFERENCES "care_placements"("id") ON DELETE CASCADE,
	"client_id" uuid NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
	"rating" integer NOT NULL,
	"comment" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "care_reviews_rating_ck" CHECK ("rating" BETWEEN 1 AND 5)
);
--> statement-breakpoint
-- Conditions tarifaires et conditions de service par pays, modifiables dans l'administration.
CREATE TABLE "care_terms" (
	"country_code" char(2) PRIMARY KEY NOT NULL REFERENCES "countries"("code"),
	"pricing_fr" text,
	"pricing_en" text,
	"contract_fr" text,
	"contract_en" text,
	"updated_by" uuid REFERENCES "users"("id"),
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
INSERT INTO "care_terms" ("country_code", "pricing_fr", "pricing_en", "contract_fr", "contract_en")
SELECT 'CM',
	'Les tarifs de NOHIVO CARE vous sont communiqués par notre équipe après l''étude de votre demande, selon le métier, les horaires et la durée du placement.',
	'NOHIVO CARE prices are given by our team once your request has been reviewed, depending on the trade, the hours and the length of the placement.',
	E'BROUILLON - À FAIRE RELIRE PAR UN JURISTE AVANT PUBLICATION\n\n1. Rôle de NOHIVO. NOHIVO sélectionne, vérifie et forme les professionnels avant de les présenter. [À préciser : étendue exacte de la responsabilité de NOHIVO.]\n2. Engagements du client. [À compléter.]\n3. Engagements du professionnel. [À compléter.]\n4. Période d''essai et remplacement. [À compléter.]\n5. Incidents et réclamations. Tout incident se signale dans l''application. Un signalement grave entraîne la suspension immédiate du professionnel pendant l''enquête. [À compléter.]\n6. Données personnelles. Les pièces des professionnels ne sont jamais publiées. [À compléter.]',
	E'DRAFT - TO BE REVIEWED BY A LAWYER BEFORE PUBLICATION\n\n1. NOHIVO''s role. NOHIVO selects, checks and trains professionals before presenting them. [To specify: exact extent of NOHIVO''s liability.]\n2. Client commitments. [To complete.]\n3. Professional commitments. [To complete.]\n4. Trial period and replacement. [To complete.]\n5. Incidents and complaints. Any incident is reported in the app. A serious report suspends the professional immediately during the investigation. [To complete.]\n6. Personal data. Professionals'' documents are never published. [To complete.]'
WHERE EXISTS (SELECT 1 FROM "countries" WHERE "code" = 'CM')
ON CONFLICT ("country_code") DO NOTHING;
