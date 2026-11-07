CREATE TABLE knowledge_tags (
    id varchar(36) PRIMARY KEY,
    owner_id varchar(36) NOT NULL REFERENCES identity_accounts(id),
    name varchar(50) NOT NULL CHECK (char_length(name) BETWEEN 1 AND 50),
    created_at timestamptz NOT NULL,
    UNIQUE (id, owner_id)
);

CREATE UNIQUE INDEX knowledge_tags_owner_name_idx ON knowledge_tags(owner_id, lower(name));

CREATE TABLE knowledge_document_tags (
    document_id varchar(36) NOT NULL,
    tag_id varchar(36) NOT NULL,
    owner_id varchar(36) NOT NULL,
    PRIMARY KEY (document_id, tag_id),
    FOREIGN KEY (document_id, owner_id) REFERENCES knowledge_documents(id, owner_id),
    FOREIGN KEY (tag_id, owner_id) REFERENCES knowledge_tags(id, owner_id) ON DELETE CASCADE
);

CREATE INDEX knowledge_document_tags_owner_tag_idx
    ON knowledge_document_tags(owner_id, tag_id, document_id);
