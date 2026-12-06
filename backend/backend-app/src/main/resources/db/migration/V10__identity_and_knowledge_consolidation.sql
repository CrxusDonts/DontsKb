-- Batch 6 (V10): Non-Agent within-module schema consolidation (identity -1, knowledge -4; net -5 tables).
-- Drops 6 legacy tables (settings_preferences, knowledge_document_navigation_state,
-- knowledge_document_checkpoints, knowledge_document_creations, knowledge_content_edits,
-- exchange_import_operations) and creates 1 unified table (knowledge_operations).
-- Preserves asset_ephemeral_expirations, knowledge_document_navigation (with DEFERRABLE sibling
-- ordering constraint), and all workspace views.

-- 1. identity (-1): fold settings_preferences into identity_accounts.preferences jsonb
ALTER TABLE public.identity_accounts
    ADD COLUMN preferences jsonb NOT NULL DEFAULT '{}'::jsonb;

ALTER TABLE public.identity_accounts
    ADD CONSTRAINT identity_accounts_preferences_check CHECK (
        jsonb_typeof(preferences) = 'object'::text
        AND (NOT (preferences ? 'theme'::text)
             OR COALESCE(preferences ->> 'theme'::text, '') = ANY (ARRAY['system'::text, 'light'::text, 'dark'::text]))
        AND (NOT (preferences ? 'documentFont'::text)
             OR COALESCE(preferences ->> 'documentFont'::text, '') = ANY (ARRAY['sans'::text, 'serif'::text]))
        AND (NOT (preferences ? 'documentWidth'::text)
             OR COALESCE(preferences ->> 'documentWidth'::text, '') = ANY (ARRAY['standard'::text, 'wide'::text]))
    );

UPDATE public.identity_accounts a
SET preferences = jsonb_build_object(
    'theme', p.theme,
    'documentFont', p.document_font,
    'documentWidth', p.document_width
)
FROM public.settings_preferences p
WHERE p.owner_id = a.id;

DROP TABLE public.settings_preferences;

-- 2. knowledge (-1): fold knowledge_document_navigation_state into knowledge_document_navigation
-- Keep knowledge_document_navigation and its DEFERRABLE INITIALLY DEFERRED sibling ordering
-- uniqueness. Unplaced rows (trashed documents or detached children that still retain
-- favorited_at / visited_at) store parent_id = NULL and "position" = NULL; generated column
-- sibling_parent_key maps placed roots (parent_id IS NULL, "position" IS NOT NULL) to '' so
-- placed roots stay uniquely ordered while multiple unplaced rows per owner (sibling_parent_key
-- IS NULL, "position" IS NULL) coexist without violating the deferred unique constraint.
ALTER TABLE public.knowledge_document_navigation
    ALTER COLUMN "position" DROP NOT NULL,
    ADD COLUMN favorited_at timestamp with time zone,
    ADD COLUMN visited_at timestamp with time zone,
    ADD COLUMN sibling_parent_key character varying(36)
        GENERATED ALWAYS AS (
            CASE
                WHEN "position" IS NULL THEN NULL::character varying
                ELSE COALESCE(parent_id, ''::character varying)
            END
        ) STORED;

ALTER TABLE public.knowledge_document_navigation
    DROP CONSTRAINT knowledge_document_navigation_position_check,
    ADD CONSTRAINT knowledge_document_navigation_position_check CHECK (
        ("position" IS NULL AND parent_id IS NULL)
        OR ("position" IS NOT NULL AND "position" >= 0)
    ),
    DROP CONSTRAINT knowledge_document_navigation_sibling_position,
    ADD CONSTRAINT knowledge_document_navigation_sibling_position
        UNIQUE (owner_id, sibling_parent_key, "position") DEFERRABLE INITIALLY DEFERRED;

INSERT INTO public.knowledge_document_navigation (
    document_id, owner_id, parent_id, "position", favorited_at, visited_at
)
SELECT s.document_id, s.owner_id, NULL, NULL, s.favorited_at, s.visited_at
FROM public.knowledge_document_navigation_state s
ON CONFLICT (document_id, owner_id) DO UPDATE
SET favorited_at = EXCLUDED.favorited_at,
    visited_at = EXCLUDED.visited_at;

CREATE INDEX knowledge_document_navigation_favorites_idx
    ON public.knowledge_document_navigation USING btree (owner_id, favorited_at DESC, document_id DESC)
    WHERE (favorited_at IS NOT NULL);

CREATE INDEX knowledge_document_navigation_recent_idx
    ON public.knowledge_document_navigation USING btree (owner_id, visited_at DESC, document_id DESC)
    WHERE (visited_at IS NOT NULL);

DROP TABLE public.knowledge_document_navigation_state;

-- 3. knowledge (-1): fold knowledge_document_checkpoints into knowledge_document_versions
ALTER TABLE public.knowledge_document_versions
    ADD COLUMN checkpoint_summary text,
    ADD COLUMN checkpoint_created_at timestamp with time zone,
    ADD CONSTRAINT knowledge_document_versions_checkpoint_pair_check CHECK (
        (checkpoint_summary IS NULL) = (checkpoint_created_at IS NULL)
    ),
    ADD CONSTRAINT knowledge_document_versions_checkpoint_summary_length_check CHECK (
        checkpoint_summary IS NULL OR char_length(checkpoint_summary) <= 4000
    );

UPDATE public.knowledge_document_versions v
SET checkpoint_summary = c.summary,
    checkpoint_created_at = c.created_at
FROM public.knowledge_document_checkpoints c
WHERE c.document_id = v.document_id
  AND c.revision = v.revision
  AND c.owner_id = v.owner_id;

DROP TABLE public.knowledge_document_checkpoints;

-- 4. knowledge (-2): consolidate knowledge_document_creations, knowledge_content_edits,
--    and exchange_import_operations into public.knowledge_operations
CREATE TABLE public.knowledge_operations (
    owner_id     character varying(36) NOT NULL,
    scope        character varying(32) NOT NULL,
    scope_key    character varying(64) NOT NULL DEFAULT ''::character varying,
    operation_id character varying(36) NOT NULL,
    request_hash character varying(64),
    digest       character varying(64),
    document_id  character varying(36),
    receipt      jsonb NOT NULL,
    created_at   timestamp with time zone NOT NULL DEFAULT clock_timestamp(),
    CONSTRAINT knowledge_operations_pkey PRIMARY KEY (owner_id, scope, scope_key, operation_id),
    CONSTRAINT knowledge_operations_owner_id_fkey
        FOREIGN KEY (owner_id) REFERENCES public.identity_accounts(id),
    CONSTRAINT knowledge_operations_document_id_owner_id_fkey
        FOREIGN KEY (document_id, owner_id) REFERENCES public.knowledge_documents(id, owner_id),
    CONSTRAINT knowledge_operations_scope_check CHECK (
        (scope)::text = ANY (ARRAY['document_create'::text, 'content_edit'::text, 'exchange_import'::text])
    ),
    CONSTRAINT knowledge_operations_request_hash_check CHECK (
        request_hash IS NULL OR (request_hash)::text ~ '^[a-f0-9]{64}$'::text
    ),
    CONSTRAINT knowledge_operations_digest_check CHECK (
        digest IS NULL OR (digest)::text ~ '^[a-f0-9]{64}$'::text
    ),
    CONSTRAINT knowledge_operations_receipt_check CHECK (
        jsonb_typeof(receipt) = 'object'::text
    ),
    CONSTRAINT knowledge_operations_scope_columns_check CHECK (
        CASE (scope)::text
            WHEN 'document_create'::text THEN
                (scope_key)::text = ''::text
                AND request_hash IS NOT NULL
                AND document_id IS NOT NULL
            WHEN 'content_edit'::text THEN
                document_id IS NOT NULL
                AND (scope_key)::text = (document_id)::text
                AND request_hash IS NOT NULL
                AND digest IS NOT NULL
                AND octet_length((receipt)::text) <= 262144
            WHEN 'exchange_import'::text THEN
                (scope_key)::text = ''::text
                AND document_id IS NULL
                AND COALESCE(receipt ->> 'state'::text, '') = ANY (ARRAY['uploading'::text, 'failed'::text, 'completed'::text])
            ELSE false
        END
    )
);

COMMENT ON TABLE public.knowledge_operations IS '知识库与离线交换的统一幂等操作回执表（document_create / content_edit / exchange_import）';

CREATE UNIQUE INDEX knowledge_operations_document_create_doc_idx
    ON public.knowledge_operations USING btree (document_id)
    WHERE ((scope)::text = 'document_create'::text AND document_id IS NOT NULL);

CREATE INDEX knowledge_operations_created_at_idx
    ON public.knowledge_operations USING btree (created_at, scope);

INSERT INTO public.knowledge_operations (
    owner_id, scope, scope_key, operation_id, request_hash, digest, document_id, receipt, created_at
)
SELECT c.owner_id,
       'document_create',
       '',
       c.operation_id,
       btrim(c.request_hash),
       NULL,
       c.document_id,
       c.receipt_json,
       clock_timestamp()
FROM public.knowledge_document_creations c;

INSERT INTO public.knowledge_operations (
    owner_id, scope, scope_key, operation_id, request_hash, digest, document_id, receipt, created_at
)
SELECT e.owner_id,
       'content_edit',
       e.document_id,
       e.operation_id,
       btrim(e.request_hash),
       btrim(e.digest),
       e.document_id,
       e.result_json,
       e.created_at
FROM public.knowledge_content_edits e;

INSERT INTO public.knowledge_operations (
    owner_id, scope, scope_key, operation_id, request_hash, digest, document_id, receipt, created_at
)
SELECT i.owner_id,
       'exchange_import',
       '',
       i.operation_id,
       NULL,
       NULL,
       NULL,
       i.payload,
       clock_timestamp()
FROM public.exchange_import_operations i;

DROP TABLE public.knowledge_document_creations;
DROP TABLE public.knowledge_content_edits;
DROP TABLE public.exchange_import_operations;
