CREATE TABLE "document_changes" (
	"workspace_id" uuid NOT NULL,
	"document_id" uuid NOT NULL,
	"actor_id" uuid NOT NULL,
	"idempotency_key" uuid NOT NULL,
	"request_hash" text NOT NULL,
	"source" text NOT NULL,
	"base_revision" integer NOT NULL,
	"resulting_revision" integer NOT NULL,
	"response" jsonb NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	CONSTRAINT "document_changes_workspace_id_document_id_actor_id_idempotency_key_pk" PRIMARY KEY("workspace_id","document_id","actor_id","idempotency_key"),
	CONSTRAINT "document_changes_source_check" CHECK ("document_changes"."source" = 'api'),
	CONSTRAINT "document_changes_revision_check" CHECK ("document_changes"."base_revision" > 0 AND "document_changes"."resulting_revision" = "document_changes"."base_revision" + 1)
);
--> statement-breakpoint
ALTER TABLE "document_versions" DROP CONSTRAINT "document_versions_source_check";--> statement-breakpoint
ALTER TABLE "document_versions" DROP CONSTRAINT "document_versions_reason_check";--> statement-breakpoint
ALTER TABLE "document_changes" ADD CONSTRAINT "document_changes_actor_id_user_id_fk" FOREIGN KEY ("actor_id") REFERENCES "public"."user"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "document_changes" ADD CONSTRAINT "document_changes_document_workspace_fk" FOREIGN KEY ("workspace_id","document_id") REFERENCES "public"."documents"("workspace_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "document_versions" ADD CONSTRAINT "document_versions_source_check" CHECK ("document_versions"."source" in ('web', 'api'));--> statement-breakpoint
ALTER TABLE "document_versions" ADD CONSTRAINT "document_versions_reason_check" CHECK ("document_versions"."reason" in ('initial', 'interval', 'checkpoint', 'before-restore', 'restore', 'before-change', 'change'));