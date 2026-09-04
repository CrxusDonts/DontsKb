CREATE TABLE "documents" (
  "id" uuid PRIMARY KEY NOT NULL,
  "workspace_id" uuid NOT NULL,
  "title" text NOT NULL,
  "parent_id" uuid,
  "sort_order" text DEFAULT 'a0' NOT NULL,
  "content" jsonb NOT NULL,
  "content_schema_version" integer DEFAULT 1 NOT NULL,
  "revision" integer NOT NULL,
  "status" text DEFAULT 'active' NOT NULL,
  "created_at" timestamp with time zone NOT NULL,
  "updated_at" timestamp with time zone NOT NULL
);
