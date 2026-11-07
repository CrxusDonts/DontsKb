ALTER TABLE assets ADD CONSTRAINT assets_id_owner_unique UNIQUE (id, owner_id);

CREATE TABLE knowledge_document_attachments (
    owner_id varchar(36) NOT NULL,
    document_id varchar(36) NOT NULL,
    asset_id varchar(36) NOT NULL,
    created_at timestamptz NOT NULL,
    PRIMARY KEY (document_id, asset_id),
    FOREIGN KEY (document_id, owner_id) REFERENCES knowledge_documents(id, owner_id),
    FOREIGN KEY (asset_id, owner_id) REFERENCES assets(id, owner_id)
);

CREATE INDEX knowledge_document_attachments_order_idx
    ON knowledge_document_attachments(owner_id, document_id, created_at, asset_id);
