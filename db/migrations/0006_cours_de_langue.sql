-- Cours de langue : langues enseignées, questionnaire d'aptitude, dossiers des professeurs et réservations à l'heure.
ALTER TYPE "public"."service_location" ADD VALUE IF NOT EXISTS 'online';--> statement-breakpoint
CREATE TABLE "teaching_languages" (
	"code" varchar(12) PRIMARY KEY NOT NULL,
	"name_fr" varchar(80) NOT NULL,
	"name_en" varchar(80) NOT NULL,
	"sort_order" integer DEFAULT 100 NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "teacher_questions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"audience" varchar(12) DEFAULT 'all' NOT NULL,
	"kind" varchar(12) DEFAULT 'long_text' NOT NULL,
	"prompt_fr" text NOT NULL,
	"prompt_en" text NOT NULL,
	"options" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"required" boolean DEFAULT true NOT NULL,
	"public" boolean DEFAULT false NOT NULL,
	"sort_order" integer DEFAULT 100 NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "teacher_questions_audience_ck" CHECK ("audience" IN ('all', 'native', 'non_native')),
	CONSTRAINT "teacher_questions_kind_ck" CHECK ("kind" IN ('text', 'long_text', 'number', 'yes_no', 'choice', 'multi'))
);
--> statement-breakpoint
CREATE TABLE "teacher_offers" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"pro_id" uuid NOT NULL REFERENCES "pro_profiles"("id") ON DELETE CASCADE,
	"language_code" varchar(12) NOT NULL REFERENCES "teaching_languages"("code"),
	"is_native" boolean NOT NULL,
	"level" varchar(8) NOT NULL,
	"hourly_rate_minor" bigint NOT NULL,
	"currency_code" char(3) NOT NULL REFERENCES "currencies"("code"),
	"teaches_online" boolean DEFAULT true NOT NULL,
	"teaches_at_student" boolean DEFAULT false NOT NULL,
	"teaches_at_teacher" boolean DEFAULT false NOT NULL,
	"levels_taught" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"description" text,
	"answers" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"status" "verification_status" DEFAULT 'draft' NOT NULL,
	"submitted_at" timestamp with time zone,
	"reviewed_by" uuid REFERENCES "users"("id"),
	"reviewed_at" timestamp with time zone,
	"review_note" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "teacher_offers_level_ck" CHECK ("level" IN ('native', 'C2', 'C1', 'B2')),
	CONSTRAINT "teacher_offers_rate_ck" CHECK ("hourly_rate_minor" > 0)
);
--> statement-breakpoint
CREATE UNIQUE INDEX "teacher_offers_pro_language_uq" ON "teacher_offers" ("pro_id", "language_code");--> statement-breakpoint
CREATE INDEX "teacher_offers_language_idx" ON "teacher_offers" ("language_code", "status");--> statement-breakpoint
CREATE TABLE "teacher_offer_documents" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"offer_id" uuid NOT NULL REFERENCES "teacher_offers"("id") ON DELETE CASCADE,
	"kind" varchar(30) NOT NULL,
	"object_key" text NOT NULL,
	"file_name" varchar(200) NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "teacher_offer_documents_kind_ck" CHECK ("kind" IN ('identity', 'cv', 'language_certificate', 'diploma', 'teaching_certificate', 'native_proof', 'other'))
);
--> statement-breakpoint
CREATE INDEX "teacher_offer_documents_offer_idx" ON "teacher_offer_documents" ("offer_id");--> statement-breakpoint
CREATE TABLE "lesson_requests" (
	"request_id" uuid PRIMARY KEY NOT NULL REFERENCES "service_requests"("id") ON DELETE CASCADE,
	"offer_id" uuid NOT NULL REFERENCES "teacher_offers"("id"),
	"language_code" varchar(12) NOT NULL REFERENCES "teaching_languages"("code"),
	"format" varchar(12) NOT NULL,
	"hours" smallint NOT NULL,
	"hourly_rate_minor" bigint NOT NULL,
	"total_minor" bigint NOT NULL,
	"currency_code" char(3) NOT NULL REFERENCES "currencies"("code"),
	"learner_level" varchar(20) NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "lesson_requests_format_ck" CHECK ("format" IN ('online', 'at_student', 'at_teacher')),
	CONSTRAINT "lesson_requests_hours_ck" CHECK ("hours" BETWEEN 1 AND 40)
);
--> statement-breakpoint
CREATE INDEX "lesson_requests_offer_idx" ON "lesson_requests" ("offer_id");--> statement-breakpoint

-- Langues proposées au lancement (modifiables dans l'administration).
INSERT INTO "teaching_languages" ("code", "name_fr", "name_en", "sort_order") VALUES
('en', 'Anglais', 'English', 1),
('fr', 'Français', 'French', 2),
('es', 'Espagnol', 'Spanish', 3),
('de', 'Allemand', 'German', 4),
('zh', 'Chinois (mandarin)', 'Chinese (Mandarin)', 5),
('ar', 'Arabe', 'Arabic', 6),
('pt', 'Portugais', 'Portuguese', 7),
('it', 'Italien', 'Italian', 8),
('ru', 'Russe', 'Russian', 9),
('ja', 'Japonais', 'Japanese', 10),
('ko', 'Coréen', 'Korean', 11),
('tr', 'Turc', 'Turkish', 12),
('nl', 'Néerlandais', 'Dutch', 13),
('hi', 'Hindi', 'Hindi', 14),
('sw', 'Swahili', 'Swahili', 20),
('ln', 'Lingala', 'Lingala', 21),
('wo', 'Wolof', 'Wolof', 22),
('yo', 'Yoruba', 'Yoruba', 23),
('ha', 'Haoussa', 'Hausa', 24),
('ig', 'Igbo', 'Igbo', 25),
('ff', 'Peul (fulfulde)', 'Fula (Fulfulde)', 26),
('ak', 'Akan (twi)', 'Akan (Twi)', 27),
('am', 'Amharique', 'Amharic', 28),
('zu', 'Zoulou', 'Zulu', 29),
('kg', 'Kikongo', 'Kikongo', 30),
('mg', 'Malgache', 'Malagasy', 31),
('dua', 'Douala', 'Duala', 40),
('ewo', 'Ewondo', 'Ewondo', 41),
('bas', 'Bassa', 'Basaa', 42),
('bum', 'Boulou', 'Bulu', 43),
('bbj', 'Ghomala''', 'Ghomala''', 44),
('ybb', 'Yemba', 'Yemba', 45),
('wes', 'Pidgin camerounais', 'Cameroonian Pidgin', 46),
('pl', 'Polonais', 'Polish', 60),
('el', 'Grec', 'Greek', 61),
('sv', 'Suédois', 'Swedish', 62),
('uk', 'Ukrainien', 'Ukrainian', 63),
('he', 'Hébreu', 'Hebrew', 64),
('fa', 'Persan', 'Persian', 65),
('vi', 'Vietnamien', 'Vietnamese', 66),
('th', 'Thaï', 'Thai', 67),
('id', 'Indonésien', 'Indonesian', 68),
('la', 'Latin', 'Latin', 69),
('fsl', 'Langue des signes française', 'French Sign Language', 80),
('ase', 'Langue des signes américaine', 'American Sign Language', 81)
ON CONFLICT ("code") DO NOTHING;--> statement-breakpoint

-- Questionnaire d'aptitude. audience : all (tous), native (langue maternelle), non_native (langue apprise).
-- public = la réponse est affichée sur le profil du professeur une fois le dossier validé.
INSERT INTO "teacher_questions" ("audience", "kind", "prompt_fr", "prompt_en", "options", "required", "public", "sort_order") VALUES
('all', 'number', 'Depuis combien d''années enseignez-vous cette langue ?', 'For how many years have you been teaching this language?', '[]', true, true, 10),
('all', 'yes_no', 'Avez-vous déjà donné des cours de cette langue contre rémunération ?', 'Have you already been paid to teach this language?', '[]', true, false, 20),
('all', 'multi', 'À quels publics enseignez-vous ?', 'Who do you teach?', '[{"value":"children","fr":"Enfants","en":"Children"},{"value":"teens","fr":"Adolescents","en":"Teenagers"},{"value":"adults","fr":"Adultes","en":"Adults"},{"value":"professionals","fr":"Professionnels et entreprises","en":"Professionals and companies"}]', true, true, 30),
('all', 'long_text', 'Décrivez votre méthode d''enseignement.', 'Describe your teaching method.', '[]', true, false, 40),
('all', 'long_text', 'Présentez le déroulé d''une leçon type d''une heure.', 'Outline a typical one-hour lesson.', '[]', true, false, 50),
('all', 'long_text', 'Comment évaluez-vous les progrès d''un élève ?', 'How do you assess a learner''s progress?', '[]', true, false, 60),
('all', 'long_text', 'Comment adaptez-vous votre cours à un élève en difficulté ?', 'How do you adapt your lesson for a learner who struggles?', '[]', true, false, 70),
('all', 'multi', 'Quels supports utilisez-vous ?', 'Which materials do you use?', '[{"value":"books","fr":"Manuels","en":"Textbooks"},{"value":"worksheets","fr":"Fiches d''exercices","en":"Worksheets"},{"value":"audio_video","fr":"Audio et vidéo","en":"Audio and video"},{"value":"apps","fr":"Applications","en":"Apps"},{"value":"conversation","fr":"Conversation libre","en":"Free conversation"}]', true, false, 80),
('all', 'text', 'Pouvez-vous préparer à un examen officiel ? Lequel ?', 'Can you prepare learners for an official exam? Which one?', '[]', false, true, 90),
('all', 'text', 'Dans quelles autres langues pouvez-vous donner vos explications ?', 'In which other languages can you explain?', '[]', true, true, 100),
('all', 'yes_no', 'Disposez-vous d''une connexion internet stable et d''une caméra pour les cours en ligne ?', 'Do you have a stable internet connection and a camera for online lessons?', '[]', true, false, 110),
('native', 'text', 'Dans quel pays ou quelle région avez-vous grandi en parlant cette langue ?', 'In which country or region did you grow up speaking this language?', '[]', true, true, 200),
('native', 'yes_no', 'Parlez-vous cette langue au quotidien en famille ?', 'Do you speak this language every day with your family?', '[]', true, false, 210),
('native', 'choice', 'Quel est votre niveau à l''écrit dans cette langue ?', 'How well do you write this language?', '[{"value":"excellent","fr":"Excellent (orthographe et rédaction)","en":"Excellent (spelling and writing)"},{"value":"good","fr":"Correct","en":"Good"},{"value":"oral","fr":"Je maîtrise surtout l''oral","en":"Mostly spoken"}]', true, true, 220),
('native', 'long_text', 'Expliquez une règle de grammaire de cette langue comme vous le feriez à un débutant.', 'Explain a grammar rule of this language as you would to a beginner.', '[]', true, false, 230),
('non_native', 'choice', 'Comment avez-vous appris cette langue ?', 'How did you learn this language?', '[{"value":"university","fr":"Études universitaires","en":"University studies"},{"value":"school","fr":"À l''école","en":"At school"},{"value":"immersion","fr":"Séjour ou vie dans un pays où elle est parlée","en":"Living in a country where it is spoken"},{"value":"self","fr":"En autodidacte","en":"Self-taught"},{"value":"other","fr":"Autre","en":"Other"}]', true, false, 300),
('non_native', 'text', 'Quel diplôme ou certificat atteste votre niveau (DELF, DALF, TOEFL, IELTS, Goethe, DELE, HSK, licence...) ?', 'Which diploma or certificate proves your level (DELF, DALF, TOEFL, IELTS, Goethe, DELE, HSK, degree...)?', '[]', true, true, 310),
('non_native', 'choice', 'Combien de temps avez-vous vécu dans un pays où cette langue est parlée ?', 'How long have you lived in a country where this language is spoken?', '[{"value":"never","fr":"Jamais","en":"Never"},{"value":"lt6m","fr":"Moins de 6 mois","en":"Less than 6 months"},{"value":"6m2y","fr":"De 6 mois à 2 ans","en":"6 months to 2 years"},{"value":"gt2y","fr":"Plus de 2 ans","en":"More than 2 years"}]', true, true, 320),
('non_native', 'long_text', 'Quelles difficultés rencontrent le plus souvent vos élèves et comment les aidez-vous ?', 'Which difficulties do your learners meet most often and how do you help them?', '[]', true, false, 330);--> statement-breakpoint

-- Catégorie et métier du catalogue, pour la recherche générale et les commissions.
INSERT INTO "languages" ("code", "name", "native_name") VALUES ('fr', 'French', 'Français'), ('en', 'English', 'English') ON CONFLICT ("code") DO NOTHING;--> statement-breakpoint
INSERT INTO "categories" ("slug", "icon", "sort_order") VALUES ('formation-langues', 'languages', 14) ON CONFLICT ("slug") DO NOTHING;--> statement-breakpoint
UPDATE "categories" SET "sort_order" = 15 WHERE "slug" = 'autres-services';--> statement-breakpoint
INSERT INTO "category_translations" ("category_id", "language", "name")
SELECT c.id, v.lang, v.name FROM "categories" c, (VALUES ('fr', 'Formation et langues'), ('en', 'Training and languages')) AS v(lang, name)
WHERE c.slug = 'formation-langues'
ON CONFLICT DO NOTHING;--> statement-breakpoint
INSERT INTO "trades" ("category_id", "slug", "sort_order")
SELECT id, 'cours-de-langue', 1 FROM "categories" WHERE slug = 'formation-langues'
ON CONFLICT ("slug") DO NOTHING;--> statement-breakpoint
INSERT INTO "trade_translations" ("trade_id", "language", "name", "keywords")
SELECT t.id, v.lang, v.name, v.kw FROM "trades" t, (VALUES
  ('fr', 'Cours de langue', 'professeur langue anglais français espagnol allemand chinois arabe cours particulier'),
  ('en', 'Language lessons', 'language teacher tutor english french spanish german chinese arabic')) AS v(lang, name, kw)
WHERE t.slug = 'cours-de-langue'
ON CONFLICT DO NOTHING;
