-- 检查点标记与正文快照分开持久化，不能通过同内容保存伪造新修订。
CREATE TABLE knowledge_document_checkpoints (
    owner_id varchar(36) NOT NULL,
    document_id varchar(36) NOT NULL,
    revision bigint NOT NULL CHECK (revision >= 1),
    summary varchar(4000) NOT NULL,
    created_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (document_id, revision),
    FOREIGN KEY (document_id, revision, owner_id)
      REFERENCES knowledge_document_versions(document_id, revision, owner_id)
);

-- 正文关联属于源页面；允许尚不存在或不可见的目标，读取时始终验证双端归属与活动状态。
CREATE TABLE knowledge_document_links (
    owner_id varchar(36) NOT NULL,
    source_document_id varchar(36) NOT NULL,
    source_block_id varchar(64) NOT NULL,
    target_document_id varchar(36) NOT NULL,
    target_block_id varchar(64),
    source_excerpt varchar(400) NOT NULL,
    position integer NOT NULL CHECK (position >= 0),
    PRIMARY KEY (source_document_id, position),
    FOREIGN KEY (source_document_id, owner_id) REFERENCES knowledge_documents(id, owner_id)
);
CREATE INDEX knowledge_document_links_target ON knowledge_document_links(owner_id, target_document_id);

CREATE TABLE knowledge_document_blocks (
    owner_id varchar(36) NOT NULL,
    document_id varchar(36) NOT NULL,
    block_id varchar(64) NOT NULL,
    text text NOT NULL,
    position integer NOT NULL CHECK (position >= 0),
    PRIMARY KEY (document_id, block_id),
    UNIQUE (document_id, position),
    FOREIGN KEY (document_id, owner_id) REFERENCES knowledge_documents(id, owner_id)
);
