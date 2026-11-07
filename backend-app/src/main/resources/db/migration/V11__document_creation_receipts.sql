-- 文档创建、父子排序和确认回执在同一事务提交；账号锁串行化网络重试。
CREATE TABLE knowledge_document_creations (
    owner_id varchar(36) NOT NULL,
    operation_id varchar(36) NOT NULL,
    request_hash char(64) NOT NULL CHECK (request_hash ~ '^[a-f0-9]{64}$'),
    document_id varchar(36) NOT NULL,
    receipt_json jsonb NOT NULL CHECK (jsonb_typeof(receipt_json) = 'object'),
    PRIMARY KEY (owner_id, operation_id),
    UNIQUE (document_id),
    FOREIGN KEY (document_id, owner_id) REFERENCES knowledge_documents(id, owner_id)
);
