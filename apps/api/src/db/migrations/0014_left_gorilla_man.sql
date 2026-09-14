CREATE TABLE "agent_pi_entries" (
	"conversation_id" uuid NOT NULL,
	"id" text NOT NULL,
	"parent_id" text,
	"seq" integer NOT NULL,
	"timestamp" bigint NOT NULL,
	"type" text NOT NULL,
	"custom_type" text,
	"payload" jsonb NOT NULL,
	CONSTRAINT "agent_pi_entries_conversation_id_id_pk" PRIMARY KEY("conversation_id","id"),
	CONSTRAINT "agent_pi_entries_sequence_unique" UNIQUE("conversation_id","seq")
);
--> statement-breakpoint
CREATE TABLE "agent_pi_list_elements" (
	"conversation_id" uuid NOT NULL,
	"namespace" text NOT NULL,
	"key" text NOT NULL,
	"seq" integer NOT NULL,
	"value" jsonb,
	CONSTRAINT "agent_pi_list_elements_conversation_id_namespace_key_seq_pk" PRIMARY KEY("conversation_id","namespace","key","seq")
);
--> statement-breakpoint
CREATE TABLE "agent_pi_sessions" (
	"conversation_id" uuid PRIMARY KEY NOT NULL,
	"pi_version" text NOT NULL,
	"storage_version" integer NOT NULL,
	"next_seq" integer DEFAULT 1 NOT NULL,
	"stats" jsonb NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	"updated_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "agent_pi_usage" (
	"conversation_id" uuid NOT NULL,
	"id" text NOT NULL,
	"seq" integer NOT NULL,
	"usage" jsonb NOT NULL,
	"entry_id" text,
	"adjustment" boolean NOT NULL,
	"details" jsonb,
	CONSTRAINT "agent_pi_usage_conversation_id_id_pk" PRIMARY KEY("conversation_id","id"),
	CONSTRAINT "agent_pi_usage_sequence_unique" UNIQUE("conversation_id","seq")
);
--> statement-breakpoint
CREATE TABLE "agent_pi_values" (
	"conversation_id" uuid NOT NULL,
	"namespace" text NOT NULL,
	"key" text NOT NULL,
	"seq" integer NOT NULL,
	"value" jsonb,
	CONSTRAINT "agent_pi_values_conversation_id_namespace_key_pk" PRIMARY KEY("conversation_id","namespace","key")
);
--> statement-breakpoint
CREATE TABLE "agent_task_artifacts" (
	"id" uuid NOT NULL,
	"task_id" uuid NOT NULL,
	"revision" integer NOT NULL,
	"kind" text NOT NULL,
	"title" text NOT NULL,
	"content" text NOT NULL,
	"source" jsonb,
	"created_at" timestamp with time zone NOT NULL,
	CONSTRAINT "agent_task_artifacts_task_id_id_revision_pk" PRIMARY KEY("task_id","id","revision")
);
--> statement-breakpoint
CREATE TABLE "agent_tasks" (
	"id" uuid PRIMARY KEY NOT NULL,
	"conversation_id" uuid NOT NULL,
	"run_id" uuid NOT NULL,
	"request_message_id" uuid NOT NULL,
	"goal" text NOT NULL,
	"goal_revision" integer NOT NULL,
	"delivery" text NOT NULL,
	"structured" boolean NOT NULL,
	"criteria" jsonb NOT NULL,
	"progress" jsonb NOT NULL,
	"status" text NOT NULL,
	"result" jsonb,
	"check" jsonb,
	"model_requests" integer NOT NULL,
	"tool_calls" integer NOT NULL,
	"repair_count" integer NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	"updated_at" timestamp with time zone NOT NULL,
	CONSTRAINT "agent_tasks_conversation_run_unique" UNIQUE("conversation_id","run_id")
);
--> statement-breakpoint
-- Existing runs remain readable history, without importing their checkpoints into Pi.
-- Populate the new metadata before enforcing constraints on a non-empty database.
ALTER TABLE "agent_runs" ADD COLUMN "task_id" uuid;--> statement-breakpoint
ALTER TABLE "agent_runs" ADD COLUMN "model_requests" integer;--> statement-breakpoint
ALTER TABLE "agent_runs" ADD COLUMN "tool_calls" integer;--> statement-breakpoint
UPDATE "agent_runs" SET "task_id" = "id", "model_requests" = 0, "tool_calls" = 0;--> statement-breakpoint
ALTER TABLE "agent_runs" ALTER COLUMN "task_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "agent_runs" ALTER COLUMN "model_requests" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "agent_runs" ALTER COLUMN "tool_calls" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "agent_pi_entries" ADD CONSTRAINT "agent_pi_entries_conversation_id_agent_pi_sessions_conversation_id_fk" FOREIGN KEY ("conversation_id") REFERENCES "public"."agent_pi_sessions"("conversation_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agent_pi_list_elements" ADD CONSTRAINT "agent_pi_list_elements_conversation_id_agent_pi_sessions_conversation_id_fk" FOREIGN KEY ("conversation_id") REFERENCES "public"."agent_pi_sessions"("conversation_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agent_pi_sessions" ADD CONSTRAINT "agent_pi_sessions_conversation_id_agent_conversations_id_fk" FOREIGN KEY ("conversation_id") REFERENCES "public"."agent_conversations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agent_pi_usage" ADD CONSTRAINT "agent_pi_usage_conversation_id_agent_pi_sessions_conversation_id_fk" FOREIGN KEY ("conversation_id") REFERENCES "public"."agent_pi_sessions"("conversation_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agent_pi_values" ADD CONSTRAINT "agent_pi_values_conversation_id_agent_pi_sessions_conversation_id_fk" FOREIGN KEY ("conversation_id") REFERENCES "public"."agent_pi_sessions"("conversation_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agent_task_artifacts" ADD CONSTRAINT "agent_task_artifacts_task_id_agent_tasks_id_fk" FOREIGN KEY ("task_id") REFERENCES "public"."agent_tasks"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agent_tasks" ADD CONSTRAINT "agent_tasks_conversation_id_run_id_agent_runs_conversation_id_id_fk" FOREIGN KEY ("conversation_id","run_id") REFERENCES "public"."agent_runs"("conversation_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agent_tasks" ADD CONSTRAINT "agent_tasks_conversation_id_request_message_id_agent_messages_conversation_id_id_fk" FOREIGN KEY ("conversation_id","request_message_id") REFERENCES "public"."agent_messages"("conversation_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "agent_pi_entries_parent_idx" ON "agent_pi_entries" USING btree ("conversation_id","parent_id");--> statement-breakpoint
CREATE INDEX "agent_pi_entries_type_sequence_idx" ON "agent_pi_entries" USING btree ("conversation_id","type","custom_type","seq");--> statement-breakpoint
CREATE INDEX "agent_pi_list_elements_read_idx" ON "agent_pi_list_elements" USING btree ("conversation_id","namespace","key","seq");--> statement-breakpoint
CREATE INDEX "agent_pi_values_prefix_idx" ON "agent_pi_values" USING btree ("conversation_id","namespace","key");--> statement-breakpoint
CREATE INDEX "agent_task_artifacts_task_idx" ON "agent_task_artifacts" USING btree ("task_id","created_at");--> statement-breakpoint
CREATE INDEX "agent_tasks_status_idx" ON "agent_tasks" USING btree ("conversation_id","status");
