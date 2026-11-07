-- 新增正文版本三，不重写既有正文和历史快照。
ALTER TABLE knowledge_documents
    DROP CONSTRAINT knowledge_documents_content_check;

ALTER TABLE knowledge_documents
    ADD CONSTRAINT knowledge_documents_content_check
    CHECK (content->>'schemaVersion' IN ('1', '2', '3'));

ALTER TABLE knowledge_document_versions
    ADD CONSTRAINT knowledge_document_versions_owner_revision_unique
    UNIQUE (document_id, revision, owner_id);

CREATE TABLE knowledge_document_content_assets (
    owner_id varchar(36) NOT NULL,
    document_id varchar(36) NOT NULL,
    asset_id varchar(36) NOT NULL,
    position smallint NOT NULL CHECK (position BETWEEN 0 AND 99),
    PRIMARY KEY (document_id, asset_id),
    UNIQUE (document_id, position),
    FOREIGN KEY (document_id, owner_id) REFERENCES knowledge_documents(id, owner_id),
    FOREIGN KEY (asset_id, owner_id) REFERENCES assets(id, owner_id)
);

CREATE TABLE knowledge_document_version_assets (
    owner_id varchar(36) NOT NULL,
    document_id varchar(36) NOT NULL,
    revision bigint NOT NULL CHECK (revision >= 1),
    asset_id varchar(36) NOT NULL,
    PRIMARY KEY (document_id, revision, asset_id),
    FOREIGN KEY (document_id, revision, owner_id)
        REFERENCES knowledge_document_versions(document_id, revision, owner_id),
    FOREIGN KEY (asset_id, owner_id) REFERENCES assets(id, owner_id)
);
