CREATE TABLE "capture_asset_references" (
	"capture_id" uuid NOT NULL,
	"workspace_id" uuid NOT NULL,
	"asset_id" uuid NOT NULL,
	"role" text NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	CONSTRAINT "capture_asset_references_capture_id_asset_id_role_pk" PRIMARY KEY("capture_id","asset_id","role"),
	CONSTRAINT "capture_asset_references_role_check" CHECK ("capture_asset_references"."role" IN ('content', 'preview'))
);
--> statement-breakpoint
CREATE TABLE "capture_document_links" (
	"capture_id" uuid NOT NULL,
	"workspace_id" uuid NOT NULL,
	"document_id" uuid NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	CONSTRAINT "capture_document_links_capture_id_document_id_pk" PRIMARY KEY("capture_id","document_id")
);
--> statement-breakpoint
CREATE TABLE "capture_preview_jobs" (
	"capture_id" uuid NOT NULL,
	"workspace_id" uuid NOT NULL,
	"source_revision" integer NOT NULL,
	"status" text NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"available_at" timestamp with time zone NOT NULL,
	"lease_owner" uuid,
	"lease_expires_at" timestamp with time zone,
	"last_error_code" text,
	"created_at" timestamp with time zone NOT NULL,
	"updated_at" timestamp with time zone NOT NULL,
	CONSTRAINT "capture_preview_jobs_capture_id_source_revision_pk" PRIMARY KEY("capture_id","source_revision"),
	CONSTRAINT "capture_preview_jobs_status_check" CHECK ("capture_preview_jobs"."status" IN ('pending', 'processing', 'completed', 'failed')),
	CONSTRAINT "capture_preview_jobs_attempts_check" CHECK ("capture_preview_jobs"."attempts" >= 0)
);
--> statement-breakpoint
CREATE TABLE "captures" (
	"id" uuid PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"actor_id" uuid NOT NULL,
	"client_operation_id" uuid NOT NULL,
	"request_hash" text NOT NULL,
	"create_response" jsonb NOT NULL,
	"kind" text NOT NULL,
	"source" text NOT NULL,
	"raw_text" text NOT NULL,
	"source_url" text,
	"user_title" text,
	"note" text,
	"preview_title" text,
	"preview_description" text,
	"preview_site_name" text,
	"preview_image_asset_id" uuid,
	"preview_status" text NOT NULL,
	"preview_source_revision" integer,
	"revision" integer NOT NULL,
	"trashed_at" timestamp with time zone,
	"created_at" timestamp with time zone NOT NULL,
	"updated_at" timestamp with time zone NOT NULL,
	CONSTRAINT "captures_workspace_id_id_unique" UNIQUE("workspace_id","id"),
	CONSTRAINT "captures_workspace_actor_client_operation_id_unique" UNIQUE("workspace_id","actor_id","client_operation_id"),
	CONSTRAINT "captures_kind_check" CHECK ("captures"."kind" IN ('note', 'link', 'quote', 'image')),
	CONSTRAINT "captures_source_check" CHECK ("captures"."source" IN ('web', 'cli', 'extension')),
	CONSTRAINT "captures_preview_status_check" CHECK ("captures"."preview_status" IN ('pending', 'ready', 'unavailable')),
	CONSTRAINT "captures_revision_check" CHECK ("captures"."revision" > 0)
);
--> statement-breakpoint
ALTER TABLE "capture_asset_references" ADD CONSTRAINT "capture_asset_references_capture_workspace_fk" FOREIGN KEY ("workspace_id","capture_id") REFERENCES "public"."captures"("workspace_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "capture_asset_references" ADD CONSTRAINT "capture_asset_references_asset_workspace_fk" FOREIGN KEY ("workspace_id","asset_id") REFERENCES "public"."assets"("workspace_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "capture_document_links" ADD CONSTRAINT "capture_document_links_capture_workspace_fk" FOREIGN KEY ("workspace_id","capture_id") REFERENCES "public"."captures"("workspace_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "capture_document_links" ADD CONSTRAINT "capture_document_links_document_workspace_fk" FOREIGN KEY ("workspace_id","document_id") REFERENCES "public"."documents"("workspace_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "capture_preview_jobs" ADD CONSTRAINT "capture_preview_jobs_capture_workspace_fk" FOREIGN KEY ("workspace_id","capture_id") REFERENCES "public"."captures"("workspace_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "captures" ADD CONSTRAINT "captures_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "captures" ADD CONSTRAINT "captures_actor_id_user_id_fk" FOREIGN KEY ("actor_id") REFERENCES "public"."user"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "captures" ADD CONSTRAINT "captures_preview_image_asset_workspace_fk" FOREIGN KEY ("workspace_id","preview_image_asset_id") REFERENCES "public"."assets"("workspace_id","id") ON DELETE set null ("preview_image_asset_id") ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "capture_asset_references_workspace_asset_idx" ON "capture_asset_references" USING btree ("workspace_id","asset_id");--> statement-breakpoint
CREATE INDEX "capture_document_links_workspace_document_idx" ON "capture_document_links" USING btree ("workspace_id","document_id");--> statement-breakpoint
CREATE INDEX "capture_preview_jobs_status_available_at_idx" ON "capture_preview_jobs" USING btree ("status","available_at");--> statement-breakpoint
CREATE INDEX "captures_workspace_actor_trashed_created_id_idx" ON "captures" USING btree ("workspace_id","actor_id","trashed_at","created_at" DESC NULLS LAST,"id" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "captures_workspace_normalized_source_url_idx" ON "captures" USING btree ("workspace_id",lower("source_url")) WHERE "captures"."source_url" IS NOT NULL;
