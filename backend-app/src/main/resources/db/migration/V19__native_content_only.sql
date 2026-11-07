-- 当前正文只接受原生编辑器协议；不转换或删除原型正文，约束校验失败时整次迁移回滚。
ALTER TABLE knowledge_documents
    DROP CONSTRAINT knowledge_documents_content_check;

ALTER TABLE knowledge_documents
    ADD CONSTRAINT knowledge_documents_content_check
    CHECK (COALESCE(
        jsonb_typeof(content) = 'object'
        AND content->'schemaVersion' = '4'::jsonb
        AND jsonb_typeof(content->'editor') = 'object'
        AND content->'editor'->>'type' = 'doc'
        AND (content - 'schemaVersion' - 'editor') = '{}'::jsonb,
        false));

ALTER TABLE knowledge_document_versions
    ADD CONSTRAINT knowledge_document_versions_native_content_check
    CHECK (COALESCE(
        jsonb_typeof(content) = 'object'
        AND content->'schemaVersion' = '4'::jsonb
        AND jsonb_typeof(content->'editor') = 'object'
        AND content->'editor'->>'type' = 'doc'
        AND (content - 'schemaVersion' - 'editor') = '{}'::jsonb,
        false));
