ALTER TABLE "documents" ADD COLUMN "trashed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "documents" ADD COLUMN "trash_batch_id" uuid;--> statement-breakpoint
UPDATE "documents" SET "trashed_at" = "updated_at", "trash_batch_id" = pg_catalog.gen_random_uuid() WHERE "status" = 'trashed';--> statement-breakpoint
CREATE INDEX "documents_workspace_trashed_at_idx" ON "documents" USING btree ("workspace_id","trashed_at" DESC NULLS LAST,"id") WHERE "documents"."status" = 'trashed';--> statement-breakpoint
ALTER TABLE "documents" ADD CONSTRAINT "documents_lifecycle_check" CHECK ((
    ("documents"."status" = 'active' AND "documents"."trashed_at" IS NULL AND "documents"."trash_batch_id" IS NULL)
    OR ("documents"."status" = 'trashed' AND "documents"."trashed_at" IS NOT NULL AND "documents"."trash_batch_id" IS NOT NULL)
  ));
