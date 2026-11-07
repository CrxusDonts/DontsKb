CREATE TABLE knowledge_document_navigation (
    document_id varchar(36) NOT NULL,
    owner_id varchar(36) NOT NULL,
    parent_id varchar(36),
    position integer NOT NULL CHECK (position >= 0),
    PRIMARY KEY (document_id, owner_id),
    FOREIGN KEY (document_id, owner_id) REFERENCES knowledge_documents(id, owner_id),
    FOREIGN KEY (parent_id, owner_id) REFERENCES knowledge_documents(id, owner_id),
    CONSTRAINT knowledge_document_navigation_not_self CHECK (parent_id IS NULL OR parent_id <> document_id),
    CONSTRAINT knowledge_document_navigation_sibling_position
        UNIQUE NULLS NOT DISTINCT (owner_id, parent_id, position)
        DEFERRABLE INITIALLY DEFERRED
);
