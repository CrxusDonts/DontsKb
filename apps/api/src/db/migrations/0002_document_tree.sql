-- Phase 1 defaulted every page to a0. Repair only sibling groups containing
-- collisions, preserving native key order and using UUID order to break ties.
-- The nonzero suffix keeps the fractional part valid for later insertions.
WITH duplicate_groups AS (
  SELECT "workspace_id", "parent_id"
  FROM "documents"
  GROUP BY "workspace_id", "parent_id"
  HAVING count(*) > count(DISTINCT "sort_order")
), ranked AS (
  SELECT d."id", row_number() OVER (
    PARTITION BY d."workspace_id", d."parent_id"
    ORDER BY d."sort_order" COLLATE "C", d."id"
  ) AS position
  FROM "documents" d
  JOIN duplicate_groups g ON d."workspace_id" = g."workspace_id"
    AND d."parent_id" IS NOT DISTINCT FROM g."parent_id"
)
UPDATE "documents" d
SET "sort_order" = 'a0' || lpad(to_hex(r.position), 16, '0') || 'V',
    "revision" = d."revision" + 1
FROM ranked r
WHERE d."id" = r."id";
--> statement-breakpoint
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
