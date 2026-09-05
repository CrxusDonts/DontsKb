CREATE TABLE "document_versions" (
	"id" uuid PRIMARY KEY DEFAULT pg_catalog.gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"document_id" uuid NOT NULL,
	"revision" integer NOT NULL,
	"content_schema_version" integer NOT NULL,
	"title" text NOT NULL,
	"content" jsonb NOT NULL,
	"actor_id" uuid NOT NULL,
	"source" text NOT NULL,
	"reason" text NOT NULL,
	"summary" text NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	CONSTRAINT "document_versions_source_check" CHECK ("document_versions"."source" in ('web')),
	CONSTRAINT "document_versions_reason_check" CHECK ("document_versions"."reason" in ('initial', 'interval', 'checkpoint', 'before-restore', 'restore'))
);
--> statement-breakpoint
ALTER TABLE "document_versions" ADD CONSTRAINT "document_versions_actor_id_user_id_fk" FOREIGN KEY ("actor_id") REFERENCES "public"."user"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "document_versions" ADD CONSTRAINT "document_versions_document_workspace_fk" FOREIGN KEY ("workspace_id","document_id") REFERENCES "public"."documents"("workspace_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "document_versions_workspace_document_created_id_idx" ON "document_versions" USING btree ("workspace_id","document_id","created_at" DESC NULLS LAST,"id" DESC NULLS LAST);