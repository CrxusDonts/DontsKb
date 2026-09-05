CREATE EXTENSION IF NOT EXISTS pg_trgm;
--> statement-breakpoint
CREATE TABLE "document_search" (
  "document_id" uuid PRIMARY KEY REFERENCES "documents"("id") ON DELETE CASCADE,
  "workspace_id" uuid NOT NULL,
  "title" text NOT NULL,
  "body_text" text NOT NULL,
  "blocks" jsonb NOT NULL DEFAULT '[]'::jsonb,
  "search_vector" tsvector GENERATED ALWAYS AS
    (setweight(to_tsvector('simple', coalesce("title", '')), 'A') ||
     setweight(to_tsvector('simple', coalesce("body_text", '')), 'B')) STORED,
  "updated_at" timestamptz NOT NULL
);
--> statement-breakpoint
CREATE INDEX "document_search_vector_idx"
  ON "document_search" USING gin ("search_vector");
--> statement-breakpoint
CREATE INDEX "document_search_title_trgm_idx"
  ON "document_search" USING gin ("title" gin_trgm_ops);
--> statement-breakpoint
CREATE INDEX "document_search_body_trgm_idx"
  ON "document_search" USING gin ("body_text" gin_trgm_ops);
--> statement-breakpoint
INSERT INTO "document_search" (
  "document_id",
  "workspace_id",
  "title",
  "body_text",
  "blocks",
  "updated_at"
)
SELECT
  "documents"."id",
  "documents"."workspace_id",
  "documents"."title",
  coalesce((
    SELECT string_agg("search_text"."value" #>> '{}', E'\n')
    FROM jsonb_path_query("documents"."content", 'strict $.**.text') AS "search_text"("value")
  ), ''),
  '[]'::jsonb,
  "documents"."updated_at"
FROM "documents"
WHERE "documents"."status" = 'active';
