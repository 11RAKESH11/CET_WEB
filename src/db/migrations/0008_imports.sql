CREATE TYPE "public"."ai_run_status" AS ENUM('running', 'done', 'failed');--> statement-breakpoint
CREATE TYPE "public"."batch_kind" AS ENUM('word', 'pdf', 'ai');--> statement-breakpoint
CREATE TYPE "public"."batch_status" AS ENUM('working', 'ready', 'failed');--> statement-breakpoint
ALTER TYPE "public"."source_type" ADD VALUE 'ai_draft';--> statement-breakpoint
CREATE TABLE "ai_runs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid,
	"person_id" uuid NOT NULL,
	"person_name" text NOT NULL,
	"status" "ai_run_status" DEFAULT 'running' NOT NULL,
	"questions" integer NOT NULL,
	"cost_usd" double precision NOT NULL,
	"at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "question_batches" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid,
	"created_by" uuid NOT NULL,
	"kind" "batch_kind" NOT NULL,
	"status" "batch_status" NOT NULL,
	"title" text NOT NULL,
	"message" text,
	"subject_id" text NOT NULL,
	"source_type" "source_type" NOT NULL,
	"source_detail" text DEFAULT '' NOT NULL,
	"items" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "plans" ADD COLUMN "ai_questions" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "ai_runs" ADD CONSTRAINT "ai_runs_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "question_batches" ADD CONSTRAINT "question_batches_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "question_batches" ADD CONSTRAINT "question_batches_subject_id_subjects_id_fk" FOREIGN KEY ("subject_id") REFERENCES "public"."subjects"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "ai_runs_at" ON "ai_runs" USING btree ("at");--> statement-breakpoint
CREATE INDEX "ai_runs_tenant_at" ON "ai_runs" USING btree ("tenant_id","at");--> statement-breakpoint
CREATE INDEX "question_batches_owner" ON "question_batches" USING btree ("tenant_id","created_by");