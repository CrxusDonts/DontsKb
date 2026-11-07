-- 原生编辑器正文使用独立 v4 分支；保留已应用 v1..3 的解释和历史快照。
ALTER TABLE knowledge_documents
    DROP CONSTRAINT knowledge_documents_content_check;

ALTER TABLE knowledge_documents
    ADD CONSTRAINT knowledge_documents_content_check
    CHECK (COALESCE((
        (content->>'schemaVersion' IN ('1', '2', '3')
            AND content ? 'root' AND jsonb_typeof(content->'root') = 'object'
            AND (NOT content ? 'editor' OR content->'editor' = 'null'::jsonb))
        OR
        (content->>'schemaVersion' = '4'
            AND content ? 'editor' AND jsonb_typeof(content->'editor') = 'object'
            AND (NOT content ? 'root' OR content->'root' = 'null'::jsonb))
    ), false));
