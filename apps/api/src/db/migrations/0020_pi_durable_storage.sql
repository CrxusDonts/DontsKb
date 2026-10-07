-- Retired Pi operations cannot resume in the new durable runtime. Keep business
-- tasks, materials, proposals, and waiting-confirmation runs intact.
UPDATE "agent_tasks" SET "status" = 'blocked', "updated_at" = now()
WHERE "status" = 'active' AND "run_id" IN (
  SELECT "id" FROM "agent_runs" WHERE "status" IN ('running', 'queued')
);
--> statement-breakpoint
UPDATE "agent_runs" SET "status" = 'interrupted', "error_code" = 'worker_interrupted',
  "fencing_token" = "fencing_token" + 1, "lease_expires_at" = now()
WHERE "status" IN ('running', 'queued');
--> statement-breakpoint
CREATE TABLE "agent_pi_durable_commits" (
	"conversation_id" uuid NOT NULL,
	"seq" integer NOT NULL,
	"writes" text NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	CONSTRAINT "agent_pi_durable_commits_conversation_id_seq_pk" PRIMARY KEY("conversation_id","seq")
);
--> statement-breakpoint
CREATE TABLE "agent_pi_durable_sessions" (
	"conversation_id" uuid PRIMARY KEY NOT NULL,
	"pi_version" text NOT NULL,
	"storage_version" integer NOT NULL,
	"last_commit_seq" integer DEFAULT 0 NOT NULL,
	"next_id" bigint DEFAULT 2 NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	"updated_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
DROP TABLE "agent_pi_entries" CASCADE;--> statement-breakpoint
DROP TABLE "agent_pi_list_elements" CASCADE;--> statement-breakpoint
DROP TABLE "agent_pi_sessions" CASCADE;--> statement-breakpoint
DROP TABLE "agent_pi_usage" CASCADE;--> statement-breakpoint
DROP TABLE "agent_pi_values" CASCADE;--> statement-breakpoint
ALTER TABLE "agent_pi_durable_commits" ADD CONSTRAINT "agent_pi_durable_commits_conversation_id_agent_pi_durable_sessions_conversation_id_fk" FOREIGN KEY ("conversation_id") REFERENCES "public"."agent_pi_durable_sessions"("conversation_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agent_pi_durable_sessions" ADD CONSTRAINT "agent_pi_durable_sessions_conversation_id_agent_conversations_id_fk" FOREIGN KEY ("conversation_id") REFERENCES "public"."agent_conversations"("id") ON DELETE cascade ON UPDATE no action;
