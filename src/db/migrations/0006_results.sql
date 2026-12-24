CREATE TABLE "key_changes" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"test_id" uuid NOT NULL,
	"question_id" uuid NOT NULL,
	"action" text NOT NULL,
	"correct" jsonb NOT NULL,
	"answer" double precision,
	"tolerance" double precision DEFAULT 0 NOT NULL,
	"reason" text NOT NULL,
	"person_name" text NOT NULL,
	"at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "attempts" ADD COLUMN "breakdown" jsonb;--> statement-breakpoint
ALTER TABLE "attempts" ADD COLUMN "extra_minutes" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "attempts" ADD COLUMN "last_seen_at" timestamp with time zone DEFAULT now() NOT NULL;--> statement-breakpoint
ALTER TABLE "key_changes" ADD CONSTRAINT "key_changes_test_fk" FOREIGN KEY ("tenant_id","test_id") REFERENCES "public"."tests"("tenant_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "key_changes" ADD CONSTRAINT "key_changes_question_fk" FOREIGN KEY ("tenant_id","question_id") REFERENCES "public"."test_questions"("tenant_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "key_changes_test" ON "key_changes" USING btree ("tenant_id","test_id");