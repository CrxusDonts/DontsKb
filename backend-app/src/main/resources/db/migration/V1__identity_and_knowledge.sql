CREATE TABLE identity_accounts (
    id varchar(36) PRIMARY KEY,
    username varchar(64) NOT NULL UNIQUE,
    password_hash varchar(100) NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT account_username_format CHECK (username ~ '^[a-z][a-z0-9_.-]{2,63}$')
);

CREATE TABLE knowledge_documents (
    id varchar(36) PRIMARY KEY,
    owner_id varchar(36) NOT NULL REFERENCES identity_accounts(id),
    title text NOT NULL CHECK (char_length(title) <= 200),
    content jsonb NOT NULL CHECK (content->>'schemaVersion' = '1'),
    search_text text NOT NULL,
    revision bigint NOT NULL CHECK (revision >= 1),
    created_at timestamptz NOT NULL,
    updated_at timestamptz NOT NULL,
    UNIQUE (id, owner_id)
);

CREATE INDEX knowledge_documents_owner_updated_idx
    ON knowledge_documents(owner_id, updated_at DESC, id);

CREATE TABLE knowledge_document_versions (
    document_id varchar(36) NOT NULL,
    owner_id varchar(36) NOT NULL,
    revision bigint NOT NULL CHECK (revision >= 1),
    title text NOT NULL,
    content jsonb NOT NULL,
    saved_at timestamptz NOT NULL,
    PRIMARY KEY (document_id, revision),
    FOREIGN KEY (document_id, owner_id) REFERENCES knowledge_documents(id, owner_id)
);
