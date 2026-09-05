ALTER TABLE "documents"
  ADD CONSTRAINT "documents_workspace_id_id_unique" UNIQUE ("workspace_id", "id");
--> statement-breakpoint
ALTER TABLE "documents"
  ADD CONSTRAINT "documents_parent_workspace_fk"
  FOREIGN KEY ("workspace_id", "parent_id")
  REFERENCES "documents" ("workspace_id", "id")
  ON DELETE RESTRICT;
--> statement-breakpoint
CREATE INDEX "documents_workspace_parent_sort_idx"
  ON "documents" ("workspace_id", "parent_id", "sort_order")
  WHERE "status" = 'active';
