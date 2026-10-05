CREATE TABLE "document_creation_operations" (
	"workspace_id" uuid NOT NULL,
	"actor_id" uuid NOT NULL,
	"operation_id" uuid NOT NULL,
	"document_id" uuid NOT NULL,
	"request_hash" text NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	CONSTRAINT "document_creation_operations_workspace_id_actor_id_operation_id_pk" PRIMARY KEY("workspace_id","actor_id","operation_id")
);
--> statement-breakpoint
ALTER TABLE "document_creation_operations" ADD CONSTRAINT "document_creation_operations_actor_id_user_id_fk" FOREIGN KEY ("actor_id") REFERENCES "public"."user"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "document_creation_operations" ADD CONSTRAINT "document_creation_operations_document_workspace_fk" FOREIGN KEY ("workspace_id","document_id") REFERENCES "public"."documents"("workspace_id","id") ON DELETE cascade ON UPDATE no action;