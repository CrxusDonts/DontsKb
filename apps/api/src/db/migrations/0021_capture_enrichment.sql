ALTER TABLE "agent_runs" ADD COLUMN "tool_scope" text;
--> statement-breakpoint
CREATE TABLE "capture_enrichments" (
	"capture_id" uuid PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"operation_id" uuid NOT NULL,
	"session_id" uuid NOT NULL,
	"status" text NOT NULL,
	"body" jsonb,
	"result" jsonb,
	"conversation_id" uuid,
	"run_id" uuid,
	"task_id" uuid,
	"error_code" text,
	"available_at" timestamp with time zone NOT NULL,
	"lease_owner" uuid,
	"lease_expires_at" timestamp with time zone,
	"created_at" timestamp with time zone NOT NULL,
	"updated_at" timestamp with time zone NOT NULL,
	CONSTRAINT "capture_enrichments_status_check" CHECK ("capture_enrichments"."status" IN ('pending', 'extracting', 'summarizing', 'ready', 'unavailable', 'skipped'))
);
--> statement-breakpoint
ALTER TABLE "capture_enrichments" ADD CONSTRAINT "capture_enrichments_capture_workspace_fk" FOREIGN KEY ("workspace_id","capture_id") REFERENCES "public"."captures"("workspace_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "capture_enrichments_available_idx" ON "capture_enrichments" USING btree ("status","available_at");