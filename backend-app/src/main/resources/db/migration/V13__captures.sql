CREATE TABLE captures (
    id varchar(36) PRIMARY KEY,
    owner_id varchar(36) NOT NULL REFERENCES identity_accounts(id),
    kind varchar(16) NOT NULL CHECK (kind IN ('note', 'link', 'quote', 'image')),
    source varchar(16) NOT NULL CHECK (source IN ('web', 'cli', 'extension')),
    raw_text text NOT NULL CHECK (char_length(raw_text) <= 20000),
    source_url text CHECK (char_length(source_url) <= 4096),
    source_hostname text,
    user_title text CHECK (char_length(user_title) <= 300),
    note text CHECK (char_length(note) <= 10000),
    organization_state varchar(16) NOT NULL CHECK (organization_state IN ('pending', 'organized', 'archived')),
    archived_from varchar(16) CHECK (archived_from IN ('pending', 'organized')),
    revision bigint NOT NULL CHECK (revision >= 1),
    trashed_at timestamptz,
    created_at timestamptz NOT NULL,
    updated_at timestamptz NOT NULL,
    UNIQUE (id, owner_id),
    CHECK ((organization_state = 'archived') = (archived_from IS NOT NULL))
);

CREATE INDEX captures_owner_created_idx ON captures (owner_id, created_at DESC, id DESC);
CREATE INDEX captures_owner_state_idx ON captures (owner_id, organization_state, created_at DESC, id DESC);

CREATE TABLE capture_assets (
    owner_id varchar(36) NOT NULL,
    capture_id varchar(36) NOT NULL,
    asset_id varchar(36) NOT NULL,
    position smallint NOT NULL CHECK (position >= 0 AND position < 20),
    PRIMARY KEY (capture_id, asset_id),
    UNIQUE (capture_id, position),
    FOREIGN KEY (capture_id, owner_id) REFERENCES captures(id, owner_id),
    FOREIGN KEY (asset_id, owner_id) REFERENCES assets(id, owner_id)
);

CREATE TABLE capture_document_links (
    owner_id varchar(36) NOT NULL,
    capture_id varchar(36) NOT NULL,
    document_id varchar(36) NOT NULL,
    PRIMARY KEY (capture_id, document_id),
    FOREIGN KEY (capture_id, owner_id) REFERENCES captures(id, owner_id),
    FOREIGN KEY (document_id, owner_id) REFERENCES knowledge_documents(id, owner_id)
);

CREATE TABLE capture_creation_receipts (
    owner_id varchar(36) NOT NULL REFERENCES identity_accounts(id),
    operation_id varchar(36) NOT NULL,
    capture_id varchar(36) NOT NULL,
    request_hash varchar(64) NOT NULL CHECK (request_hash ~ '^[0-9a-f]{64}$'),
    snapshot jsonb NOT NULL,
    PRIMARY KEY (owner_id, operation_id),
    FOREIGN KEY (capture_id, owner_id) REFERENCES captures(id, owner_id)
);
