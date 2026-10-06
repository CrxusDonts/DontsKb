CREATE TABLE "blog_asset_references" (
	"id" uuid PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"asset_id" uuid NOT NULL,
	"preview_id" uuid,
	"version_id" uuid,
	"resource_key" uuid,
	"role" text NOT NULL,
	"metadata" jsonb NOT NULL,
	CONSTRAINT "blog_asset_references_version_key_unique" UNIQUE("version_id","resource_key"),
	CONSTRAINT "blog_asset_references_owner_check" CHECK (num_nonnulls("blog_asset_references"."preview_id", "blog_asset_references"."version_id") = 1),
	CONSTRAINT "blog_asset_references_role_check" CHECK ("blog_asset_references"."role" IN ('retained', 'image', 'download', 'cover', 'avatar')),
	CONSTRAINT "blog_asset_references_key_check" CHECK (("blog_asset_references"."role" = 'retained' AND "blog_asset_references"."resource_key" IS NULL) OR ("blog_asset_references"."role" <> 'retained' AND "blog_asset_references"."resource_key" IS NOT NULL))
);
--> statement-breakpoint
CREATE TABLE "blog_publication_operations" (
	"workspace_id" uuid NOT NULL,
	"actor_id" uuid NOT NULL,
	"operation_id" uuid NOT NULL,
	"request_hash" text NOT NULL,
	"receipt" jsonb NOT NULL,
	CONSTRAINT "blog_publication_operations_workspace_id_actor_id_operation_id_pk" PRIMARY KEY("workspace_id","actor_id","operation_id")
);
--> statement-breakpoint
CREATE TABLE "blog_post_search" (
	"post_id" uuid PRIMARY KEY NOT NULL,
	"version_id" uuid NOT NULL,
	"title" text NOT NULL,
	"summary" text NOT NULL,
	"body" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "blog_posts" (
	"id" uuid PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"source_document_id" uuid,
	"source_identity" uuid NOT NULL,
	"slug" text,
	"status" text NOT NULL,
	"current_version" integer DEFAULT 0 NOT NULL,
	"payload" jsonb NOT NULL,
	CONSTRAINT "blog_posts_workspace_id_id_unique" UNIQUE("workspace_id","id"),
	CONSTRAINT "blog_posts_source_unique" UNIQUE("workspace_id","source_identity"),
	CONSTRAINT "blog_posts_slug_unique" UNIQUE("slug"),
	CONSTRAINT "blog_posts_status_check" CHECK ("blog_posts"."status" IN ('unpublished', 'published', 'withdrawn')),
	CONSTRAINT "blog_posts_current_version_check" CHECK ("blog_posts"."current_version" >= 0)
);
--> statement-breakpoint
CREATE TABLE "blog_publication_previews" (
	"id" uuid PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"actor_id" uuid NOT NULL,
	"post_id" uuid,
	"site_id" uuid,
	"payload" jsonb NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	CONSTRAINT "blog_previews_workspace_id_id_unique" UNIQUE("workspace_id","id"),
	CONSTRAINT "blog_previews_owner_check" CHECK (num_nonnulls("blog_publication_previews"."post_id", "blog_publication_previews"."site_id") = 1)
);
--> statement-breakpoint
CREATE TABLE "blog_sites" (
	"id" uuid PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"public_slot" text DEFAULT 'primary' NOT NULL,
	"payload" jsonb NOT NULL,
	CONSTRAINT "blog_sites_workspace_id_unique" UNIQUE("workspace_id"),
	CONSTRAINT "blog_sites_public_slot_unique" UNIQUE("public_slot"),
	CONSTRAINT "blog_sites_workspace_id_id_unique" UNIQUE("workspace_id","id")
);
--> statement-breakpoint
CREATE TABLE "blog_post_versions" (
	"id" uuid PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"owner_id" uuid NOT NULL,
	"post_id" uuid,
	"site_id" uuid,
	"number" integer NOT NULL,
	"payload" jsonb NOT NULL,
	CONSTRAINT "blog_versions_workspace_id_id_unique" UNIQUE("workspace_id","id"),
	CONSTRAINT "blog_versions_owner_number_unique" UNIQUE("owner_id","number"),
	CONSTRAINT "blog_versions_owner_check" CHECK (num_nonnulls("blog_post_versions"."post_id", "blog_post_versions"."site_id") = 1 AND "blog_post_versions"."owner_id" = COALESCE("blog_post_versions"."post_id", "blog_post_versions"."site_id")),
	CONSTRAINT "blog_versions_number_check" CHECK ("blog_post_versions"."number" > 0)
);
--> statement-breakpoint
ALTER TABLE "blog_asset_references" ADD CONSTRAINT "blog_asset_references_workspace_id_asset_id_assets_workspace_id_id_fk" FOREIGN KEY ("workspace_id","asset_id") REFERENCES "public"."assets"("workspace_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "blog_asset_references" ADD CONSTRAINT "blog_asset_references_workspace_id_preview_id_blog_publication_previews_workspace_id_id_fk" FOREIGN KEY ("workspace_id","preview_id") REFERENCES "public"."blog_publication_previews"("workspace_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "blog_asset_references" ADD CONSTRAINT "blog_asset_references_workspace_id_version_id_blog_post_versions_workspace_id_id_fk" FOREIGN KEY ("workspace_id","version_id") REFERENCES "public"."blog_post_versions"("workspace_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "blog_publication_operations" ADD CONSTRAINT "blog_publication_operations_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "blog_publication_operations" ADD CONSTRAINT "blog_publication_operations_actor_id_user_id_fk" FOREIGN KEY ("actor_id") REFERENCES "public"."user"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "blog_post_search" ADD CONSTRAINT "blog_post_search_post_id_blog_posts_id_fk" FOREIGN KEY ("post_id") REFERENCES "public"."blog_posts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "blog_post_search" ADD CONSTRAINT "blog_post_search_version_id_blog_post_versions_id_fk" FOREIGN KEY ("version_id") REFERENCES "public"."blog_post_versions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "blog_posts" ADD CONSTRAINT "blog_posts_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "blog_posts" ADD CONSTRAINT "blog_posts_source_document_id_documents_id_fk" FOREIGN KEY ("source_document_id") REFERENCES "public"."documents"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "blog_publication_previews" ADD CONSTRAINT "blog_publication_previews_actor_id_user_id_fk" FOREIGN KEY ("actor_id") REFERENCES "public"."user"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "blog_publication_previews" ADD CONSTRAINT "blog_publication_previews_workspace_id_post_id_blog_posts_workspace_id_id_fk" FOREIGN KEY ("workspace_id","post_id") REFERENCES "public"."blog_posts"("workspace_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "blog_publication_previews" ADD CONSTRAINT "blog_publication_previews_workspace_id_site_id_blog_sites_workspace_id_id_fk" FOREIGN KEY ("workspace_id","site_id") REFERENCES "public"."blog_sites"("workspace_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "blog_sites" ADD CONSTRAINT "blog_sites_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "blog_post_versions" ADD CONSTRAINT "blog_post_versions_workspace_id_post_id_blog_posts_workspace_id_id_fk" FOREIGN KEY ("workspace_id","post_id") REFERENCES "public"."blog_posts"("workspace_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "blog_post_versions" ADD CONSTRAINT "blog_post_versions_workspace_id_site_id_blog_sites_workspace_id_id_fk" FOREIGN KEY ("workspace_id","site_id") REFERENCES "public"."blog_sites"("workspace_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "blog_asset_references_workspace_asset_idx" ON "blog_asset_references" USING btree ("workspace_id","asset_id");--> statement-breakpoint
CREATE INDEX "blog_posts_workspace_idx" ON "blog_posts" USING btree ("workspace_id");--> statement-breakpoint
CREATE INDEX "blog_previews_expiry_idx" ON "blog_publication_previews" USING btree ("expires_at");