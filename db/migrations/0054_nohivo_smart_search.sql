-- NOHIVO SMART SEARCH, étape 1 (recherche client de la boutique). Ajouts seulement : aucune table existante n'est modifiée.
CREATE EXTENSION IF NOT EXISTS vector;--> statement-breakpoint

-- Texte indexé et vecteur (768 dimensions, @cf/google/embeddinggemma-2) de chaque élément cherchable, par volet.
-- La base reste la source de vérité : ce tableau ne sert qu'à trouver les identifiants, jamais à afficher prix ou stock.
CREATE TABLE IF NOT EXISTS "search_documents" (
	"domain" varchar(12) NOT NULL,
	"ref_id" uuid NOT NULL,
	"content" text NOT NULL,
	"content_hash" varchar(64) NOT NULL,
	"embedding" vector(768),
	"model" varchar(60),
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	PRIMARY KEY ("domain", "ref_id")
);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "search_documents_embedding_idx" ON "search_documents" USING hnsw ("embedding" vector_cosine_ops);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "search_documents_content_trgm_idx" ON "search_documents" USING gin ("content" gin_trgm_ops);--> statement-breakpoint

-- Synonymes et expressions locales (français, anglais, camfranglais), modifiables plus tard depuis l'administration.
CREATE TABLE IF NOT EXISTS "search_synonyms" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"domain" varchar(12) NOT NULL,
	"term" varchar(80) NOT NULL,
	"expands_to" varchar(120) NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "search_synonyms_term_idx" ON "search_synonyms" ("domain", "term", "expands_to");--> statement-breakpoint

-- Phrases déjà comprises par l'IA : la même phrase n'est jamais analysée deux fois.
CREATE TABLE IF NOT EXISTS "search_cache" (
	"domain" varchar(12) NOT NULL,
	"normalized" varchar(200) NOT NULL,
	"criteria" jsonb NOT NULL,
	"hits" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_used_at" timestamp with time zone DEFAULT now() NOT NULL,
	PRIMARY KEY ("domain", "normalized")
);--> statement-breakpoint

-- Journal des recherches (sans donnée personnelle hors l'identifiant du compte connecté) et des clics sur les résultats.
CREATE TABLE IF NOT EXISTS "search_logs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"domain" varchar(12) NOT NULL,
	"query" varchar(200) NOT NULL,
	"normalized" varchar(200) NOT NULL,
	"criteria" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"understood_by" varchar(10) NOT NULL,
	"ai_neurons" numeric(10, 2) DEFAULT 0 NOT NULL,
	"result_count" integer DEFAULT 0 NOT NULL,
	"alternative_count" integer DEFAULT 0 NOT NULL,
	"duration_ms" integer DEFAULT 0 NOT NULL,
	"user_id" uuid REFERENCES "users"("id") ON DELETE SET NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "search_logs_domain_created_idx" ON "search_logs" ("domain", "created_at");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "search_logs_normalized_idx" ON "search_logs" ("domain", "normalized");--> statement-breakpoint

CREATE TABLE IF NOT EXISTS "search_clicks" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"log_id" uuid NOT NULL REFERENCES "search_logs"("id") ON DELETE CASCADE,
	"ref_id" uuid NOT NULL,
	"position" integer NOT NULL,
	"alternative" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "search_clicks_log_idx" ON "search_clicks" ("log_id");--> statement-breakpoint

-- Premiers synonymes de la boutique.
INSERT INTO "search_synonyms" ("domain", "term", "expands_to") VALUES
	('shop', 'tel', 'telephone'), ('shop', 'tél', 'telephone'), ('shop', 'phone', 'telephone'),
	('shop', 'smartphone', 'telephone'), ('shop', 'android', 'telephone'),
	('shop', 'ordi', 'ordinateur'), ('shop', 'pc', 'ordinateur'), ('shop', 'laptop', 'ordinateur portable'), ('shop', 'computer', 'ordinateur'),
	('shop', 'mac', 'macbook'), ('shop', 'tab', 'tablette'), ('shop', 'tablet', 'tablette'),
	('shop', 'ecouteur', 'ecouteurs'), ('shop', 'earphones', 'ecouteurs'), ('shop', 'earbuds', 'ecouteurs'), ('shop', 'airpod', 'airpods'),
	('shop', 'kit', 'ecouteurs'), ('shop', 'casque', 'casque audio'), ('shop', 'headphones', 'casque audio'),
	('shop', 'baffle', 'enceinte'), ('shop', 'speaker', 'enceinte'), ('shop', 'enceinte bluetooth', 'enceinte'),
	('shop', 'montre', 'montre connectee'), ('shop', 'watch', 'montre connectee'), ('shop', 'smartwatch', 'montre connectee'),
	('shop', 'chargeur', 'chargeur'), ('shop', 'charger', 'chargeur'), ('shop', 'powerbank', 'batterie externe'), ('shop', 'power bank', 'batterie externe'),
	('shop', 'coque', 'coque'), ('shop', 'case', 'coque'), ('shop', 'pochette', 'coque'),
	('shop', 'cle usb', 'cle usb'), ('shop', 'flash', 'cle usb'), ('shop', 'disque', 'disque dur'), ('shop', 'ssd', 'disque dur'),
	('shop', 'souris', 'souris'), ('shop', 'mouse', 'souris'), ('shop', 'clavier', 'clavier'), ('shop', 'keyboard', 'clavier'),
	('shop', 'imprimante', 'imprimante'), ('shop', 'printer', 'imprimante'), ('shop', 'ecran', 'ecran'), ('shop', 'monitor', 'ecran'),
	('shop', 'samsung', 'galaxy'), ('shop', 'galaxy', 'samsung'), ('shop', 'pro max', 'pro max'), ('shop', 'promax', 'pro max')
ON CONFLICT DO NOTHING;
