CREATE TABLE "capture_workflow_operations" (
	"client_operation_id" uuid PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"actor_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"digest" text NOT NULL,
	"payload" jsonb NOT NULL,
	"receipt" jsonb,
	"created_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
ALTER TABLE "capture_document_links" ADD COLUMN "generated" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "captures" ADD COLUMN "organization_state" text DEFAULT 'pending' NOT NULL;--> statement-breakpoint
ALTER TABLE "captures" ADD COLUMN "archived_from" text;--> statement-breakpoint
ALTER TABLE "capture_workflow_operations" ADD CONSTRAINT "capture_workflow_operations_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "capture_workflow_operations" ADD CONSTRAINT "capture_workflow_operations_actor_id_user_id_fk" FOREIGN KEY ("actor_id") REFERENCES "public"."user"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "capture_workflow_operations_owner_idx" ON "capture_workflow_operations" USING btree ("workspace_id","actor_id","created_at");--> statement-breakpoint
CREATE INDEX "captures_organization_listing_idx" ON "captures" USING btree ("workspace_id","actor_id","organization_state","created_at" DESC NULLS LAST,"id" DESC NULLS LAST);--> statement-breakpoint
ALTER TABLE "captures" ADD CONSTRAINT "captures_organization_state_check" CHECK ("captures"."organization_state" IN ('pending', 'organized', 'archived'));--> statement-breakpoint
ALTER TABLE "captures" ADD CONSTRAINT "captures_archived_from_check" CHECK (("captures"."organization_state" = 'archived' AND "captures"."archived_from" IS NOT NULL AND "captures"."archived_from" IN ('pending', 'organized')) OR ("captures"."organization_state" <> 'archived' AND "captures"."archived_from" IS NULL));
--> statement-breakpoint
UPDATE capture_document_links AS l SET generated = true WHERE EXISTS (SELECT 1 FROM capture_document_previews AS p WHERE p.workspace_id = l.workspace_id AND p.capture_id = l.capture_id AND p.receipt->>'documentId' = l.document_id::text AND p.receipt->>'captureId' = l.capture_id::text);
--> statement-breakpoint
UPDATE captures AS c SET organization_state = 'organized' WHERE EXISTS (SELECT 1 FROM capture_document_links AS l JOIN documents AS d ON d.workspace_id = l.workspace_id AND d.id = l.document_id WHERE l.workspace_id = c.workspace_id AND l.capture_id = c.id AND d.status = 'active');
