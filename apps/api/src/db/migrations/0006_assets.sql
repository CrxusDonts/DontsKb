CREATE TABLE "assets" (
  "id" uuid PRIMARY KEY DEFAULT pg_catalog.gen_random_uuid() NOT NULL,
  "workspace_id" uuid NOT NULL,
  "uploaded_by" uuid NOT NULL,
  "filename" text NOT NULL,
  "mime_type" text NOT NULL,
  "size" integer NOT NULL,
  "sha256" text NOT NULL,
  "storage_key" text NOT NULL,
  "status" text DEFAULT 'active' NOT NULL,
  "created_at" timestamp with time zone NOT NULL,
  CONSTRAINT "assets_storage_key_unique" UNIQUE("storage_key"),
  CONSTRAINT "assets_workspace_id_id_unique" UNIQUE("workspace_id", "id")
);
--> statement-breakpoint
CREATE TABLE "document_asset_references" (
  "workspace_id" uuid NOT NULL,
  "document_id" uuid NOT NULL,
  "block_id" text NOT NULL,
  "asset_id" uuid NOT NULL,
  "created_at" timestamp with time zone NOT NULL,
  CONSTRAINT "document_asset_references_document_id_block_id_asset_id_pk"
    PRIMARY KEY("document_id", "block_id", "asset_id")
);
--> statement-breakpoint
ALTER TABLE "assets" ADD CONSTRAINT "assets_workspace_id_workspaces_id_fk"
  FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "assets" ADD CONSTRAINT "assets_uploaded_by_user_id_fk"
  FOREIGN KEY ("uploaded_by") REFERENCES "public"."user"("id") ON DELETE restrict ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "document_asset_references" ADD CONSTRAINT "document_asset_references_document_workspace_fk"
  FOREIGN KEY ("workspace_id", "document_id") REFERENCES "public"."documents"("workspace_id", "id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "document_asset_references" ADD CONSTRAINT "document_asset_references_asset_workspace_fk"
  FOREIGN KEY ("workspace_id", "asset_id") REFERENCES "public"."assets"("workspace_id", "id") ON DELETE restrict ON UPDATE no action;
--> statement-breakpoint
CREATE INDEX "assets_workspace_created_at_idx" ON "assets" USING btree ("workspace_id", "created_at");
--> statement-breakpoint
CREATE INDEX "document_asset_references_workspace_asset_idx"
  ON "document_asset_references" USING btree ("workspace_id", "asset_id");
