ALTER TABLE "asset_uploads" DROP CONSTRAINT "asset_uploads_status_check";--> statement-breakpoint
ALTER TABLE "asset_uploads" ADD COLUMN "claim_token" uuid;--> statement-breakpoint
ALTER TABLE "asset_uploads" ADD COLUMN "claim_expires_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "asset_uploads" ADD COLUMN "next_cleanup_at" timestamp with time zone;--> statement-breakpoint
CREATE INDEX "asset_uploads_claim_expiry_idx" ON "asset_uploads" USING btree ("claim_expires_at") WHERE "asset_uploads"."status" = 'completing';--> statement-breakpoint
CREATE INDEX "asset_uploads_cleanup_due_idx" ON "asset_uploads" USING btree ("next_cleanup_at") WHERE "asset_uploads"."status" = 'cleaning';--> statement-breakpoint
ALTER TABLE "asset_uploads" ADD CONSTRAINT "asset_uploads_claim_check" CHECK (("asset_uploads"."claim_token" IS NULL) = ("asset_uploads"."claim_expires_at" IS NULL) AND ("asset_uploads"."status" NOT IN ('pending', 'completed') OR "asset_uploads"."claim_token" IS NULL) AND ("asset_uploads"."status" <> 'completing' OR "asset_uploads"."claim_token" IS NOT NULL));--> statement-breakpoint
ALTER TABLE "asset_uploads" ADD CONSTRAINT "asset_uploads_status_check" CHECK ("asset_uploads"."status" IN ('pending', 'completing', 'cleaning', 'completed'));