CREATE TABLE "tags" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "workspace_id" uuid NOT NULL REFERENCES "workspaces"("id") ON DELETE CASCADE,
  "name" text NOT NULL,
  "normalized_name" text NOT NULL,
  "created_at" timestamptz NOT NULL,
  CONSTRAINT "tags_workspace_id_normalized_name_unique"
    UNIQUE ("workspace_id", "normalized_name")
);
--> statement-breakpoint
CREATE TABLE "document_tags" (
  "document_id" uuid NOT NULL REFERENCES "documents"("id") ON DELETE CASCADE,
  "tag_id" uuid NOT NULL REFERENCES "tags"("id") ON DELETE CASCADE,
  PRIMARY KEY ("document_id", "tag_id")
);
--> statement-breakpoint
CREATE INDEX "document_tags_tag_id_idx" ON "document_tags" ("tag_id");
