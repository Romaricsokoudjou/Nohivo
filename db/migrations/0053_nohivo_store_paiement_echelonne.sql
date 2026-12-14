-- NOHIVO STORE : paiement échelonné des iPhone neufs (garantie 1 ou 2 ans), avec un garant vérifié par NOHIVO.
-- Ajouts seulement : 3 nouvelles tables, 1 séquence, 1 colonne facultative sur les commandes.
CREATE SEQUENCE IF NOT EXISTS "store_installment_number_seq" START 1;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "store_installment_plans" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"number" varchar(16) DEFAULT ('ECH' || lpad(nextval('store_installment_number_seq')::text, 6, '0')) NOT NULL,
	"client_id" uuid NOT NULL REFERENCES "users"("id"),
	"variant_id" uuid NOT NULL REFERENCES "store_product_variants"("id"),
	"product_id" uuid NOT NULL REFERENCES "store_products"("id"),
	"product_name" varchar(200) NOT NULL,
	"variant_label" varchar(200) NOT NULL,
	"price_minor" bigint NOT NULL,
	"currency_code" char(3) NOT NULL,
	"installments_count" smallint NOT NULL,
	"first_minor" bigint NOT NULL,
	"interval_days" smallint NOT NULL,
	"status" varchar(20) DEFAULT 'pending_review' NOT NULL,
	"guarantor_type" varchar(10) NOT NULL,
	"guarantor_name" varchar(160) NOT NULL,
	"guarantor_phone" varchar(30) NOT NULL,
	"guarantor_email" varchar(160),
	"guarantor_company" varchar(200),
	"guarantor_rccm" varchar(80),
	"guarantor_tax_id" varchar(80),
	"guarantor_employer" varchar(200),
	"guarantor_position" varchar(160),
	"guarantor_salary_deduction" boolean DEFAULT false NOT NULL,
	"delivery" jsonb NOT NULL,
	"review_note" text,
	"reviewed_by" uuid REFERENCES "users"("id"),
	"reviewed_at" timestamp with time zone,
	"approved_until" timestamp with time zone,
	"order_id" uuid REFERENCES "store_orders"("id"),
	"started_at" timestamp with time zone,
	"completed_at" timestamp with time zone,
	"cancelled_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "store_installment_plans_status_ck" CHECK ("status" IN ('pending_review', 'approved', 'rejected', 'active', 'late', 'completed', 'cancelled')),
	CONSTRAINT "store_installment_plans_guarantor_ck" CHECK ("guarantor_type" IN ('company', 'employee')),
	CONSTRAINT "store_installment_plans_count_ck" CHECK ("installments_count" BETWEEN 2 AND 24),
	CONSTRAINT "store_installment_plans_first_ck" CHECK ("first_minor" * 4 >= "price_minor" AND "first_minor" < "price_minor")
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "store_installment_plans_number_uq" ON "store_installment_plans" ("number");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "store_installment_plans_client_idx" ON "store_installment_plans" ("client_id", "created_at");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "store_installment_plans_status_idx" ON "store_installment_plans" ("status", "created_at");
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "store_installment_plans_order_uq" ON "store_installment_plans" ("order_id") WHERE "order_id" IS NOT NULL;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "store_installment_documents" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"plan_id" uuid NOT NULL REFERENCES "store_installment_plans"("id"),
	"kind" varchar(30) NOT NULL,
	"object_key" text NOT NULL,
	"file_name" varchar(255) NOT NULL,
	"content_type" varchar(100) NOT NULL,
	"size" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "store_installment_documents_kind_ck" CHECK ("kind" IN ('client_id', 'guarantor_id', 'guarantee_signed', 'employment_proof', 'payslip', 'rccm', 'other'))
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "store_installment_documents_plan_idx" ON "store_installment_documents" ("plan_id");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "store_installment_payments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"plan_id" uuid NOT NULL REFERENCES "store_installment_plans"("id"),
	"seq" smallint NOT NULL,
	"due_on" date NOT NULL,
	"amount_minor" bigint NOT NULL,
	"paid_at" timestamp with time zone,
	"reminded_at" timestamp with time zone,
	"late_notified_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "store_installment_payments_amount_ck" CHECK ("amount_minor" > 0)
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "store_installment_payments_seq_uq" ON "store_installment_payments" ("plan_id", "seq");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "store_installment_payments_due_idx" ON "store_installment_payments" ("due_on") WHERE "paid_at" IS NULL;
--> statement-breakpoint
ALTER TABLE "store_orders" ADD COLUMN IF NOT EXISTS "installment_plan_id" uuid REFERENCES "store_installment_plans"("id");
