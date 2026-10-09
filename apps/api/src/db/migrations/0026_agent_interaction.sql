ALTER TABLE "agent_runs" ADD COLUMN "interaction" jsonb;
--> statement-breakpoint
ALTER TABLE "agent_tasks" ADD COLUMN "question" jsonb;
