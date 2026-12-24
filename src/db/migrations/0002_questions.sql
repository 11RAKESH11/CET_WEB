CREATE TYPE "public"."level" AS ENUM('I PU', 'II PU');--> statement-breakpoint
CREATE TYPE "public"."difficulty" AS ENUM('easy', 'medium', 'hard');--> statement-breakpoint
CREATE TYPE "public"."question_type" AS ENUM('single', 'multiple', 'numerical');--> statement-breakpoint
CREATE TYPE "public"."source_type" AS ENUM('original', 'commissioned', 'open_licence', 'official_paper', 'other');--> statement-breakpoint
CREATE TYPE "public"."version_status" AS ENUM('draft', 'in_review', 'changes_requested', 'approved');--> statement-breakpoint
CREATE TABLE "chapters" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"subject_id" text NOT NULL,
	"level" "level" NOT NULL,
	"name" text NOT NULL,
	"position" integer NOT NULL,
	CONSTRAINT "chapters_name" UNIQUE("subject_id","level","name"),
	CONSTRAINT "chapters_id_subject" UNIQUE("id","subject_id")
);
--> statement-breakpoint
CREATE TABLE "exam_chapters" (
	"exam_id" text NOT NULL,
	"chapter_id" uuid NOT NULL,
	CONSTRAINT "exam_chapters_exam_id_chapter_id_pk" PRIMARY KEY("exam_id","chapter_id")
);
--> statement-breakpoint
CREATE TABLE "exams" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "topics" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"chapter_id" uuid NOT NULL,
	"name" text NOT NULL,
	"position" integer NOT NULL,
	CONSTRAINT "topics_name" UNIQUE("chapter_id","name"),
	CONSTRAINT "topics_id_chapter" UNIQUE("id","chapter_id")
);
--> statement-breakpoint
CREATE TABLE "answer_keys" (
	"version_id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid,
	"correct_options" jsonb NOT NULL,
	"numeric_answer" double precision,
	"tolerance" double precision DEFAULT 0 NOT NULL,
	"explanation" jsonb DEFAULT '{}'::jsonb NOT NULL
);
--> statement-breakpoint
CREATE TABLE "media" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid,
	"content_type" text NOT NULL,
	"bytes" "bytea" NOT NULL,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "question_texts" (
	"version_id" uuid NOT NULL,
	"lang" text DEFAULT 'en' NOT NULL,
	"tenant_id" uuid,
	"stem" text NOT NULL,
	"options" jsonb NOT NULL,
	CONSTRAINT "question_texts_version_id_lang_pk" PRIMARY KEY("version_id","lang")
);
--> statement-breakpoint
CREATE TABLE "question_versions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid,
	"question_id" uuid NOT NULL,
	"number" integer NOT NULL,
	"revision" integer DEFAULT 1 NOT NULL,
	"type" "question_type" NOT NULL,
	"status" "version_status" NOT NULL,
	"author_id" uuid NOT NULL,
	"author_name" text NOT NULL,
	"reviewer_name" text,
	"review_note" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "question_versions_tenant_id" UNIQUE("tenant_id","id"),
	CONSTRAINT "question_versions_number" UNIQUE("question_id","number")
);
--> statement-breakpoint
CREATE TABLE "questions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid,
	"subject_id" text NOT NULL,
	"chapter_id" uuid NOT NULL,
	"topic_id" uuid,
	"difficulty" "difficulty" NOT NULL,
	"source_type" "source_type" NOT NULL,
	"source_detail" text DEFAULT '' NOT NULL,
	"rights_confirmed_by" text,
	"latest_version_id" uuid,
	"live_version_id" uuid,
	"fingerprint" text NOT NULL,
	"archived" boolean DEFAULT false NOT NULL,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "questions_tenant_id" UNIQUE("tenant_id","id")
);
--> statement-breakpoint
ALTER TABLE "plans" ADD COLUMN "shared_bank" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "chapters" ADD CONSTRAINT "chapters_subject_id_subjects_id_fk" FOREIGN KEY ("subject_id") REFERENCES "public"."subjects"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "exam_chapters" ADD CONSTRAINT "exam_chapters_exam_id_exams_id_fk" FOREIGN KEY ("exam_id") REFERENCES "public"."exams"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "exam_chapters" ADD CONSTRAINT "exam_chapters_chapter_id_chapters_id_fk" FOREIGN KEY ("chapter_id") REFERENCES "public"."chapters"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "topics" ADD CONSTRAINT "topics_chapter_id_chapters_id_fk" FOREIGN KEY ("chapter_id") REFERENCES "public"."chapters"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "answer_keys" ADD CONSTRAINT "answer_keys_version_fk" FOREIGN KEY ("version_id") REFERENCES "public"."question_versions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "answer_keys" ADD CONSTRAINT "answer_keys_tenant_fk" FOREIGN KEY ("tenant_id","version_id") REFERENCES "public"."question_versions"("tenant_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "media" ADD CONSTRAINT "media_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "question_texts" ADD CONSTRAINT "question_texts_version_fk" FOREIGN KEY ("version_id") REFERENCES "public"."question_versions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "question_texts" ADD CONSTRAINT "question_texts_tenant_fk" FOREIGN KEY ("tenant_id","version_id") REFERENCES "public"."question_versions"("tenant_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "question_versions" ADD CONSTRAINT "question_versions_question_fk" FOREIGN KEY ("question_id") REFERENCES "public"."questions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "question_versions" ADD CONSTRAINT "question_versions_tenant_fk" FOREIGN KEY ("tenant_id","question_id") REFERENCES "public"."questions"("tenant_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "questions" ADD CONSTRAINT "questions_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "questions" ADD CONSTRAINT "questions_subject_id_subjects_id_fk" FOREIGN KEY ("subject_id") REFERENCES "public"."subjects"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "questions" ADD CONSTRAINT "questions_chapter_fk" FOREIGN KEY ("chapter_id","subject_id") REFERENCES "public"."chapters"("id","subject_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "questions" ADD CONSTRAINT "questions_topic_fk" FOREIGN KEY ("topic_id","chapter_id") REFERENCES "public"."topics"("id","chapter_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "question_versions_status" ON "question_versions" USING btree ("tenant_id","status");--> statement-breakpoint
CREATE INDEX "questions_tenant_chapter" ON "questions" USING btree ("tenant_id","chapter_id");--> statement-breakpoint
CREATE INDEX "questions_fingerprint" ON "questions" USING btree ("tenant_id","fingerprint");