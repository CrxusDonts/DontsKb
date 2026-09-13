CREATE TABLE "capture_document_previews" (
	"client_operation_id" uuid PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"actor_id" uuid NOT NULL,
	"capture_id" uuid NOT NULL,
	"digest" text NOT NULL,
	"payload" jsonb NOT NULL,
	"asset_ids" jsonb NOT NULL,
	"request_hash" text,
	"receipt" jsonb,
	"created_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
ALTER TABLE "capture_document_previews" ADD CONSTRAINT "capture_document_previews_actor_id_user_id_fk" FOREIGN KEY ("actor_id") REFERENCES "public"."user"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "capture_document_previews" ADD CONSTRAINT "capture_document_previews_capture_workspace_fk" FOREIGN KEY ("workspace_id","capture_id") REFERENCES "public"."captures"("workspace_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "capture_document_previews_capture_idx" ON "capture_document_previews" USING btree ("workspace_id","capture_id");