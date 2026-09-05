CREATE TABLE "document_links" (
  "workspace_id" uuid NOT NULL,
  "source_document_id" uuid NOT NULL REFERENCES "documents"("id") ON DELETE CASCADE,
  "source_block_id" text NOT NULL,
  "target_document_id" uuid NOT NULL,
  "target_block_id" text,
  "created_at" timestamptz NOT NULL,
  CONSTRAINT "document_links_unique_source_target_block"
    UNIQUE NULLS NOT DISTINCT
    ("source_document_id", "source_block_id", "target_document_id", "target_block_id")
);
--> statement-breakpoint
CREATE INDEX "document_links_workspace_target_idx"
  ON "document_links" ("workspace_id", "target_document_id");
