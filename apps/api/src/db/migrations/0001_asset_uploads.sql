CREATE TABLE "asset_uploads" (
	"id" uuid PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"uploaded_by" uuid NOT NULL,
	"storage_key" text NOT NULL,
	"filename" text NOT NULL,
	"mime_type" text NOT NULL,
	"expected_size" integer NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	CONSTRAINT "asset_uploads_storage_key_unique" UNIQUE("storage_key"),
	CONSTRAINT "asset_uploads_size_check" CHECK ("asset_uploads"."expected_size" > 0 AND "asset_uploads"."expected_size" <= 20971520),
	CONSTRAINT "asset_uploads_status_check" CHECK ("asset_uploads"."status" IN ('pending', 'completed'))
);
--> statement-breakpoint
ALTER TABLE "asset_uploads" ADD CONSTRAINT "asset_uploads_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "asset_uploads" ADD CONSTRAINT "asset_uploads_uploaded_by_user_id_fk" FOREIGN KEY ("uploaded_by") REFERENCES "public"."user"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "asset_uploads_pending_expiry_idx" ON "asset_uploads" USING btree ("expires_at") WHERE "asset_uploads"."status" = 'pending';