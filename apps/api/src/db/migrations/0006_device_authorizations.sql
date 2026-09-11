CREATE TABLE "auth_device_authorizations" (
	"id" uuid PRIMARY KEY NOT NULL,
	"device_code_digest" text NOT NULL,
	"user_code_digest" text NOT NULL,
	"display_name" text NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"user_id" uuid,
	"workspace_id" uuid,
	"created_at" timestamp with time zone NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"decided_at" timestamp with time zone,
	"consumed_at" timestamp with time zone,
	"last_polled_at" timestamp with time zone,
	"poll_interval_ms" integer DEFAULT 5000 NOT NULL,
	CONSTRAINT "auth_device_authorizations_device_code_digest_unique" UNIQUE("device_code_digest"),
	CONSTRAINT "auth_device_authorizations_user_code_digest_unique" UNIQUE("user_code_digest")
);
--> statement-breakpoint
ALTER TABLE "auth_sessions" ADD COLUMN "client_kind" text DEFAULT 'web' NOT NULL;--> statement-breakpoint
ALTER TABLE "auth_sessions" ADD COLUMN "client_name" text;--> statement-breakpoint
ALTER TABLE "auth_device_authorizations" ADD CONSTRAINT "auth_device_authorizations_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "auth_device_authorizations_expires_at_idx" ON "auth_device_authorizations" USING btree ("expires_at");