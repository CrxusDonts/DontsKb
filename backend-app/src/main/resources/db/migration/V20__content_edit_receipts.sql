-- 有界成功回执与正文/投影/历史同事务提交；不复制整篇正文，不重写历史基线。
CREATE TABLE knowledge_content_edits (
    owner_id varchar(36) NOT NULL,
    document_id varchar(36) NOT NULL,
    operation_id varchar(36) NOT NULL,
    request_hash char(64) NOT NULL CHECK (request_hash ~ '^[a-f0-9]{64}$'),
    digest char(64) NOT NULL CHECK (digest ~ '^[a-f0-9]{64}$'),
    result_json jsonb NOT NULL CHECK (jsonb_typeof(result_json) = 'object' AND octet_length(result_json::text) <= 262144),
    created_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (owner_id, document_id, operation_id),
    FOREIGN KEY (document_id, owner_id) REFERENCES knowledge_documents(id, owner_id)
);
