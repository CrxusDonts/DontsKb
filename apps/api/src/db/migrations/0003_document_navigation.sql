CREATE TABLE "document_navigation" (
	"workspace_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"document_id" uuid NOT NULL,
	"favorited_at" timestamp with time zone,
	"visited_at" timestamp with time zone,
	CONSTRAINT "document_navigation_workspace_id_user_id_document_id_pk" PRIMARY KEY("workspace_id","user_id","document_id")
);
--> statement-breakpoint
ALTER TABLE "document_navigation" ADD CONSTRAINT "document_navigation_workspace_id_user_id_workspace_members_workspace_id_user_id_fk" FOREIGN KEY ("workspace_id","user_id") REFERENCES "public"."workspace_members"("workspace_id","user_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "document_navigation" ADD CONSTRAINT "document_navigation_workspace_id_document_id_documents_workspace_id_id_fk" FOREIGN KEY ("workspace_id","document_id") REFERENCES "public"."documents"("workspace_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "document_navigation_recent_idx" ON "document_navigation" USING btree ("workspace_id","user_id","visited_at" DESC NULLS LAST);