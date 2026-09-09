CREATE TABLE "agent_asset_references" (
	"conversation_id" uuid NOT NULL,
	"workspace_id" uuid NOT NULL,
	"asset_id" uuid NOT NULL,
	CONSTRAINT "agent_asset_references_conversation_id_asset_id_pk" PRIMARY KEY("conversation_id","asset_id")
);
--> statement-breakpoint
CREATE TABLE "agent_checkpoint_entries" (
	"id" uuid PRIMARY KEY NOT NULL,
	"conversation_id" uuid NOT NULL,
	"parent_id" uuid,
	"depth" integer NOT NULL,
	"message_hash" text NOT NULL,
	"message" jsonb NOT NULL,
	CONSTRAINT "agent_checkpoint_entries_conversation_id_unique" UNIQUE("conversation_id","id")
);
--> statement-breakpoint
CREATE TABLE "agent_checkpoints" (
	"conversation_id" uuid NOT NULL,
	"run_id" uuid PRIMARY KEY NOT NULL,
	"leaf_id" uuid
);
--> statement-breakpoint
CREATE TABLE "agent_conversations" (
	"id" uuid PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"title" text NOT NULL,
	"archived" boolean DEFAULT false NOT NULL,
	"sequence" integer DEFAULT 0 NOT NULL,
	"message_sequence" integer DEFAULT 0 NOT NULL,
	"run_sequence" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	"updated_at" timestamp with time zone NOT NULL,
	CONSTRAINT "agent_conversations_workspace_id_unique" UNIQUE("workspace_id","id")
);
--> statement-breakpoint
CREATE TABLE "agent_events" (
	"conversation_id" uuid NOT NULL,
	"sequence" integer NOT NULL,
	"run_id" uuid,
	"type" text NOT NULL,
	"payload" jsonb NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	CONSTRAINT "agent_events_conversation_id_sequence_pk" PRIMARY KEY("conversation_id","sequence")
);
--> statement-breakpoint
CREATE TABLE "agent_message_contexts" (
	"conversation_id" uuid NOT NULL,
	"message_id" uuid NOT NULL,
	"sequence" integer NOT NULL,
	"payload" jsonb NOT NULL,
	CONSTRAINT "agent_message_contexts_message_id_sequence_pk" PRIMARY KEY("message_id","sequence")
);
--> statement-breakpoint
CREATE TABLE "agent_messages" (
	"id" uuid PRIMARY KEY NOT NULL,
	"conversation_id" uuid NOT NULL,
	"run_id" uuid NOT NULL,
	"sequence" integer NOT NULL,
	"role" text NOT NULL,
	"text" text NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	CONSTRAINT "agent_messages_conversation_id_unique" UNIQUE("conversation_id","id"),
	CONSTRAINT "agent_messages_sequence_unique" UNIQUE("conversation_id","sequence")
);
--> statement-breakpoint
CREATE TABLE "agent_operations" (
	"workspace_id" uuid NOT NULL,
	"actor_id" uuid NOT NULL,
	"operation_key" uuid NOT NULL,
	"request_hash" text NOT NULL,
	"response" jsonb NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	CONSTRAINT "agent_operations_workspace_id_actor_id_operation_key_pk" PRIMARY KEY("workspace_id","actor_id","operation_key")
);
--> statement-breakpoint
CREATE TABLE "agent_proposals" (
	"id" uuid PRIMARY KEY NOT NULL,
	"conversation_id" uuid NOT NULL,
	"run_id" uuid NOT NULL,
	"sequence" integer NOT NULL,
	"action" text,
	"document_id" uuid NOT NULL,
	"base_revision" integer NOT NULL,
	"digest" text NOT NULL,
	"summary" text NOT NULL,
	"request" jsonb NOT NULL,
	"preview" jsonb NOT NULL,
	"status" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"receipt" jsonb
);
--> statement-breakpoint
CREATE TABLE "agent_run_steps" (
	"conversation_id" uuid NOT NULL,
	"run_id" uuid NOT NULL,
	"span_id" text NOT NULL,
	"sequence" integer NOT NULL,
	"payload" jsonb NOT NULL,
	CONSTRAINT "agent_run_steps_run_id_span_id_pk" PRIMARY KEY("run_id","span_id")
);
--> statement-breakpoint
CREATE TABLE "agent_runs" (
	"id" uuid PRIMARY KEY NOT NULL,
	"conversation_id" uuid NOT NULL,
	"sequence" integer NOT NULL,
	"client_operation_id" uuid NOT NULL,
	"session_id" uuid NOT NULL,
	"status" text NOT NULL,
	"model_id" text NOT NULL,
	"model_binding" jsonb,
	"network_enabled" boolean NOT NULL,
	"trace_id" text NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	"error_code" text,
	"lease_owner" text NOT NULL,
	"lease_expires_at" timestamp with time zone NOT NULL,
	"fencing_token" integer NOT NULL,
	"resumed_from" uuid,
	"usage" jsonb,
	CONSTRAINT "agent_runs_conversation_id_unique" UNIQUE("conversation_id","id"),
	CONSTRAINT "agent_runs_operation_unique" UNIQUE("conversation_id","client_operation_id"),
	CONSTRAINT "agent_runs_sequence_unique" UNIQUE("conversation_id","sequence")
);
--> statement-breakpoint
CREATE TABLE "workspace_settings" (
	"workspace_id" uuid PRIMARY KEY NOT NULL,
	"value" jsonb NOT NULL,
	"updated_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
ALTER TABLE "agent_asset_references" ADD CONSTRAINT "agent_asset_references_conversation_id_agent_conversations_id_fk" FOREIGN KEY ("conversation_id") REFERENCES "public"."agent_conversations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agent_asset_references" ADD CONSTRAINT "agent_asset_references_asset_workspace_fk" FOREIGN KEY ("workspace_id","asset_id") REFERENCES "public"."assets"("workspace_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agent_asset_references" ADD CONSTRAINT "agent_asset_references_workspace_id_conversation_id_agent_conversations_workspace_id_id_fk" FOREIGN KEY ("workspace_id","conversation_id") REFERENCES "public"."agent_conversations"("workspace_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agent_checkpoint_entries" ADD CONSTRAINT "agent_checkpoint_entries_conversation_id_agent_conversations_id_fk" FOREIGN KEY ("conversation_id") REFERENCES "public"."agent_conversations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agent_checkpoint_entries" ADD CONSTRAINT "agent_checkpoint_entries_parent_fk" FOREIGN KEY ("conversation_id","parent_id") REFERENCES "public"."agent_checkpoint_entries"("conversation_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agent_checkpoints" ADD CONSTRAINT "agent_checkpoints_conversation_id_run_id_agent_runs_conversation_id_id_fk" FOREIGN KEY ("conversation_id","run_id") REFERENCES "public"."agent_runs"("conversation_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agent_checkpoints" ADD CONSTRAINT "agent_checkpoints_conversation_id_leaf_id_agent_checkpoint_entries_conversation_id_id_fk" FOREIGN KEY ("conversation_id","leaf_id") REFERENCES "public"."agent_checkpoint_entries"("conversation_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agent_conversations" ADD CONSTRAINT "agent_conversations_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agent_conversations" ADD CONSTRAINT "agent_conversations_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agent_conversations" ADD CONSTRAINT "agent_conversations_workspace_id_user_id_workspace_members_workspace_id_user_id_fk" FOREIGN KEY ("workspace_id","user_id") REFERENCES "public"."workspace_members"("workspace_id","user_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agent_events" ADD CONSTRAINT "agent_events_conversation_id_agent_conversations_id_fk" FOREIGN KEY ("conversation_id") REFERENCES "public"."agent_conversations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agent_events" ADD CONSTRAINT "agent_events_conversation_id_run_id_agent_runs_conversation_id_id_fk" FOREIGN KEY ("conversation_id","run_id") REFERENCES "public"."agent_runs"("conversation_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agent_message_contexts" ADD CONSTRAINT "agent_message_contexts_conversation_id_message_id_agent_messages_conversation_id_id_fk" FOREIGN KEY ("conversation_id","message_id") REFERENCES "public"."agent_messages"("conversation_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agent_messages" ADD CONSTRAINT "agent_messages_conversation_id_agent_conversations_id_fk" FOREIGN KEY ("conversation_id") REFERENCES "public"."agent_conversations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agent_messages" ADD CONSTRAINT "agent_messages_conversation_id_run_id_agent_runs_conversation_id_id_fk" FOREIGN KEY ("conversation_id","run_id") REFERENCES "public"."agent_runs"("conversation_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agent_operations" ADD CONSTRAINT "agent_operations_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agent_operations" ADD CONSTRAINT "agent_operations_actor_id_user_id_fk" FOREIGN KEY ("actor_id") REFERENCES "public"."user"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agent_proposals" ADD CONSTRAINT "agent_proposals_conversation_id_run_id_agent_runs_conversation_id_id_fk" FOREIGN KEY ("conversation_id","run_id") REFERENCES "public"."agent_runs"("conversation_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agent_run_steps" ADD CONSTRAINT "agent_run_steps_conversation_id_run_id_agent_runs_conversation_id_id_fk" FOREIGN KEY ("conversation_id","run_id") REFERENCES "public"."agent_runs"("conversation_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agent_runs" ADD CONSTRAINT "agent_runs_conversation_id_agent_conversations_id_fk" FOREIGN KEY ("conversation_id") REFERENCES "public"."agent_conversations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agent_runs" ADD CONSTRAINT "agent_runs_resumed_from_fk" FOREIGN KEY ("conversation_id","resumed_from") REFERENCES "public"."agent_runs"("conversation_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workspace_settings" ADD CONSTRAINT "workspace_settings_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "agent_asset_references_workspace_asset_idx" ON "agent_asset_references" USING btree ("workspace_id","asset_id");--> statement-breakpoint
CREATE INDEX "agent_checkpoint_entries_parent_idx" ON "agent_checkpoint_entries" USING btree ("conversation_id","parent_id");--> statement-breakpoint
CREATE INDEX "agent_checkpoints_conversation_idx" ON "agent_checkpoints" USING btree ("conversation_id");--> statement-breakpoint
CREATE INDEX "agent_conversations_owner_updated_idx" ON "agent_conversations" USING btree ("workspace_id","user_id","updated_at" DESC NULLS LAST,"id");--> statement-breakpoint
CREATE INDEX "agent_events_created_idx" ON "agent_events" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "agent_message_contexts_conversation_idx" ON "agent_message_contexts" USING btree ("conversation_id");--> statement-breakpoint
CREATE INDEX "agent_messages_run_idx" ON "agent_messages" USING btree ("conversation_id","run_id");--> statement-breakpoint
CREATE INDEX "agent_proposals_conversation_idx" ON "agent_proposals" USING btree ("conversation_id","sequence");--> statement-breakpoint
CREATE INDEX "agent_proposals_run_idx" ON "agent_proposals" USING btree ("conversation_id","run_id");--> statement-breakpoint
CREATE INDEX "agent_run_steps_order_idx" ON "agent_run_steps" USING btree ("conversation_id","run_id","sequence");--> statement-breakpoint
CREATE INDEX "agent_runs_status_lease_idx" ON "agent_runs" USING btree ("status","lease_expires_at");