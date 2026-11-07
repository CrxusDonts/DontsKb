CREATE TABLE capture_document_previews (
    owner_id varchar(36) NOT NULL REFERENCES identity_accounts(id),
    operation_id varchar(36) NOT NULL,
    request_hash varchar(64) NOT NULL CHECK (request_hash ~ '^[0-9a-f]{64}$'),
    payload jsonb NOT NULL,
    expires_at timestamptz NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (owner_id, operation_id)
);

CREATE TABLE capture_workflow_receipts (
    owner_id varchar(36) NOT NULL REFERENCES identity_accounts(id),
    operation_id varchar(36) NOT NULL,
    kind varchar(16) NOT NULL CHECK (kind IN ('document', 'batch')),
    request_hash varchar(64) NOT NULL CHECK (request_hash ~ '^[0-9a-f]{64}$'),
    document_id varchar(36),
    result jsonb NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (owner_id, operation_id, kind),
    FOREIGN KEY (document_id, owner_id) REFERENCES knowledge_documents(id, owner_id),
    CHECK ((kind = 'document') = (document_id IS NOT NULL))
);
