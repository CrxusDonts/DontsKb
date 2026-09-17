CREATE TABLE "document_change_asset_references" (
	"workspace_id" uuid NOT NULL,
	"document_id" uuid NOT NULL,
	"actor_id" uuid NOT NULL,
	"idempotency_key" uuid NOT NULL,
	"asset_id" uuid NOT NULL,
	CONSTRAINT "document_change_asset_references_workspace_id_document_id_actor_id_idempotency_key_asset_id_pk" PRIMARY KEY("workspace_id","document_id","actor_id","idempotency_key","asset_id")
);
--> statement-breakpoint
CREATE TABLE "document_version_asset_references" (
	"workspace_id" uuid NOT NULL,
	"version_id" uuid NOT NULL,
	"asset_id" uuid NOT NULL,
	CONSTRAINT "document_version_asset_references_version_id_asset_id_pk" PRIMARY KEY("version_id","asset_id")
);
--> statement-breakpoint
ALTER TABLE "document_changes" ADD COLUMN "asset_references_projected" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "document_versions" ADD COLUMN "asset_references_projected" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "documents" ADD COLUMN "asset_references_projected" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "document_versions" ADD CONSTRAINT "document_versions_workspace_id_id_unique" UNIQUE("workspace_id","id");--> statement-breakpoint
ALTER TABLE "document_change_asset_references" ADD CONSTRAINT "change_asset_refs_receipt_fk" FOREIGN KEY ("workspace_id","document_id","actor_id","idempotency_key") REFERENCES "public"."document_changes"("workspace_id","document_id","actor_id","idempotency_key") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "document_change_asset_references" ADD CONSTRAINT "change_asset_refs_asset_workspace_fk" FOREIGN KEY ("workspace_id","asset_id") REFERENCES "public"."assets"("workspace_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "document_version_asset_references" ADD CONSTRAINT "version_asset_refs_version_workspace_fk" FOREIGN KEY ("workspace_id","version_id") REFERENCES "public"."document_versions"("workspace_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "document_version_asset_references" ADD CONSTRAINT "version_asset_refs_asset_workspace_fk" FOREIGN KEY ("workspace_id","asset_id") REFERENCES "public"."assets"("workspace_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "change_asset_refs_workspace_asset_idx" ON "document_change_asset_references" USING btree ("workspace_id","asset_id");--> statement-breakpoint
CREATE INDEX "version_asset_refs_workspace_asset_idx" ON "document_version_asset_references" USING btree ("workspace_id","asset_id");--> statement-breakpoint
CREATE INDEX "document_changes_unprojected_assets_idx" ON "document_changes" USING btree ("workspace_id") WHERE "document_changes"."asset_references_projected" = false;--> statement-breakpoint
CREATE INDEX "document_versions_unprojected_assets_idx" ON "document_versions" USING btree ("workspace_id") WHERE "document_versions"."asset_references_projected" = false;--> statement-breakpoint
CREATE INDEX "documents_unprojected_assets_idx" ON "documents" USING btree ("workspace_id") WHERE "documents"."asset_references_projected" = false;--> statement-breakpoint
-- Only this migration walks legacy JSON. Unknown shape/version leaves the default
-- false marker, conservatively blocking workspace cleanup until repaired.
CREATE FUNCTION pg_temp.snapshot_asset_refs(body jsonb, version integer) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE
  node jsonb;
  attribute text;
  asset_id text;
  refs jsonb := '[]'::jsonb;
BEGIN
  IF version IS NULL OR version NOT BETWEEN 1 AND 7 OR body->>'type' IS DISTINCT FROM 'doc'
    OR jsonb_typeof(body->'content') IS DISTINCT FROM 'array' THEN RETURN NULL; END IF;
  FOR node IN
    WITH RECURSIVE tree(value) AS (
      SELECT body
      UNION ALL
      SELECT child FROM tree CROSS JOIN LATERAL jsonb_array_elements(
        CASE WHEN jsonb_typeof(value->'content') = 'array' THEN value->'content' ELSE '[]'::jsonb END
      ) child
    ) SELECT value FROM tree
  LOOP
    IF jsonb_typeof(node) IS DISTINCT FROM 'object' OR node->>'type' IS NULL
      OR node->>'type' NOT IN ('doc','text','hardBreak','internalLink','paragraph','heading','codeBlock',
        'detailsSummary','bulletList','orderedList','taskList','listItem','taskItem','blockquote','horizontalRule',
        'callout','columns','column','details','detailsContent','table','tableRow','tableCell','tableHeader',
        'assetImage','attachment','diagram')
      OR (node ? 'content' AND jsonb_typeof(node->'content') IS DISTINCT FROM 'array')
      OR (node ? 'attrs' AND jsonb_typeof(node->'attrs') IS DISTINCT FROM 'object')
      OR (node ? 'marks' AND jsonb_typeof(node->'marks') IS DISTINCT FROM 'array')
      OR (node->>'type' = 'text' AND jsonb_typeof(node->'text') IS DISTINCT FROM 'string')
    THEN RETURN NULL; END IF;
    FOREACH attribute IN ARRAY ARRAY['assetId','sourceAssetId','previewAssetId'] LOOP
      -- Collect all named asset attributes, even unexpected ones: over-retention
      -- is safe. Missing mandatory media attributes cannot be marked complete.
      IF node->>'type' = 'diagram' AND attribute IN ('sourceAssetId','previewAssetId')
        AND node->'attrs'->'sourceAssetId' = 'null'::jsonb
        AND node->'attrs'->'previewAssetId' = 'null'::jsonb THEN CONTINUE; END IF;
      IF (node->'attrs' ? attribute)
        OR (node->>'type' IN ('assetImage','attachment') AND attribute = 'assetId')
        OR (node->>'type' = 'diagram' AND attribute IN ('sourceAssetId','previewAssetId')) THEN
        asset_id := node->'attrs'->>attribute;
        IF asset_id IS NULL OR asset_id !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
          OR jsonb_typeof(node->'attrs'->'blockId') IS DISTINCT FROM 'string'
          OR length(node->'attrs'->>'blockId') = 0 THEN RETURN NULL; END IF;
        refs := refs || jsonb_build_array(jsonb_build_object('assetId',asset_id,'blockId',node->'attrs'->>'blockId'));
      END IF;
    END LOOP;
  END LOOP;
  RETURN refs;
END $$;
--> statement-breakpoint
DO $$
DECLARE snapshot record; refs jsonb; complete boolean;
BEGIN
  FOR snapshot IN SELECT id, workspace_id, content, content_schema_version FROM documents LOOP
    refs := pg_temp.snapshot_asset_refs(snapshot.content, snapshot.content_schema_version);
    IF refs IS NULL THEN CONTINUE; END IF;
    SELECT NOT EXISTS (
      SELECT 1 FROM jsonb_array_elements(refs) ref
      WHERE NOT EXISTS (SELECT 1 FROM assets a WHERE a.workspace_id = snapshot.workspace_id AND a.id = (ref->>'assetId')::uuid)
    ) INTO complete;
    INSERT INTO document_asset_references (workspace_id,document_id,block_id,asset_id,created_at)
      SELECT DISTINCT snapshot.workspace_id,snapshot.id,ref->>'blockId',a.id,now()
      FROM jsonb_array_elements(refs) ref JOIN assets a ON a.workspace_id = snapshot.workspace_id AND a.id = (ref->>'assetId')::uuid
      ON CONFLICT DO NOTHING;
    UPDATE documents SET asset_references_projected = complete WHERE id = snapshot.id;
  END LOOP;
  FOR snapshot IN SELECT id, workspace_id, content, content_schema_version FROM document_versions LOOP
    refs := pg_temp.snapshot_asset_refs(snapshot.content, snapshot.content_schema_version);
    IF refs IS NULL THEN CONTINUE; END IF;
    SELECT NOT EXISTS (
      SELECT 1 FROM jsonb_array_elements(refs) ref
      WHERE NOT EXISTS (SELECT 1 FROM assets a WHERE a.workspace_id = snapshot.workspace_id AND a.id = (ref->>'assetId')::uuid)
    ) INTO complete;
    INSERT INTO document_version_asset_references (workspace_id,version_id,asset_id)
      SELECT DISTINCT snapshot.workspace_id,snapshot.id,a.id
      FROM jsonb_array_elements(refs) ref JOIN assets a ON a.workspace_id = snapshot.workspace_id AND a.id = (ref->>'assetId')::uuid;
    UPDATE document_versions SET asset_references_projected = complete WHERE id = snapshot.id;
  END LOOP;
  FOR snapshot IN SELECT workspace_id,document_id,actor_id,idempotency_key,response FROM document_changes LOOP
    IF jsonb_typeof(snapshot.response->'document'->'contentSchemaVersion') IS DISTINCT FROM 'number'
      OR snapshot.response->'document'->>'contentSchemaVersion' !~ '^[1-7]$' THEN CONTINUE; END IF;
    refs := pg_temp.snapshot_asset_refs(snapshot.response->'document'->'content', (snapshot.response->'document'->>'contentSchemaVersion')::integer);
    IF refs IS NULL THEN CONTINUE; END IF;
    SELECT NOT EXISTS (
      SELECT 1 FROM jsonb_array_elements(refs) ref
      WHERE NOT EXISTS (SELECT 1 FROM assets a WHERE a.workspace_id = snapshot.workspace_id AND a.id = (ref->>'assetId')::uuid)
    ) INTO complete;
    INSERT INTO document_change_asset_references (workspace_id,document_id,actor_id,idempotency_key,asset_id)
      SELECT DISTINCT snapshot.workspace_id,snapshot.document_id,snapshot.actor_id,snapshot.idempotency_key,a.id
      FROM jsonb_array_elements(refs) ref JOIN assets a ON a.workspace_id = snapshot.workspace_id AND a.id = (ref->>'assetId')::uuid;
    UPDATE document_changes SET asset_references_projected = complete WHERE workspace_id = snapshot.workspace_id
      AND document_id = snapshot.document_id AND actor_id = snapshot.actor_id AND idempotency_key = snapshot.idempotency_key;
  END LOOP;
END $$;
--> statement-breakpoint
DROP FUNCTION pg_temp.snapshot_asset_refs(jsonb, integer);
--> statement-breakpoint
-- Older writers or direct body updates must never retain a stale completion marker.
CREATE FUNCTION invalidate_document_asset_projection() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN NEW.asset_references_projected := false; RETURN NEW; END $$;
--> statement-breakpoint
CREATE TRIGGER documents_invalidate_asset_projection BEFORE UPDATE OF content, content_schema_version ON documents
FOR EACH ROW WHEN (OLD.content IS DISTINCT FROM NEW.content OR OLD.content_schema_version IS DISTINCT FROM NEW.content_schema_version)
EXECUTE FUNCTION invalidate_document_asset_projection();
--> statement-breakpoint
CREATE TRIGGER document_versions_invalidate_asset_projection BEFORE UPDATE OF content, content_schema_version ON document_versions
FOR EACH ROW WHEN (OLD.content IS DISTINCT FROM NEW.content OR OLD.content_schema_version IS DISTINCT FROM NEW.content_schema_version)
EXECUTE FUNCTION invalidate_document_asset_projection();
--> statement-breakpoint
CREATE TRIGGER document_changes_invalidate_asset_projection BEFORE UPDATE OF response ON document_changes
FOR EACH ROW WHEN (OLD.response IS DISTINCT FROM NEW.response)
EXECUTE FUNCTION invalidate_document_asset_projection();
