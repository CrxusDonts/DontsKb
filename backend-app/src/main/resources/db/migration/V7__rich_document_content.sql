-- 正文v2为当前系统新增的结构版本；保留已有v1快照，不改写任何内容或历史。
ALTER TABLE knowledge_documents
    DROP CONSTRAINT knowledge_documents_content_check;

ALTER TABLE knowledge_documents
    ADD CONSTRAINT knowledge_documents_content_check
    CHECK (content->>'schemaVersion' IN ('1', '2'));
