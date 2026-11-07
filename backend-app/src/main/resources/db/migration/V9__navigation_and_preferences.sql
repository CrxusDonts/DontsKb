CREATE TABLE knowledge_document_navigation_state (
    owner_id varchar(36) NOT NULL REFERENCES identity_accounts(id),
    document_id varchar(36) NOT NULL,
    favorited_at timestamptz,
    visited_at timestamptz,
    PRIMARY KEY (owner_id, document_id),
    FOREIGN KEY (document_id, owner_id) REFERENCES knowledge_documents(id, owner_id)
);

CREATE INDEX knowledge_navigation_state_favorites_idx
    ON knowledge_document_navigation_state (owner_id, favorited_at DESC, document_id DESC)
    WHERE favorited_at IS NOT NULL;

CREATE INDEX knowledge_navigation_state_recent_idx
    ON knowledge_document_navigation_state (owner_id, visited_at DESC, document_id DESC)
    WHERE visited_at IS NOT NULL;

CREATE TABLE settings_preferences (
    owner_id varchar(36) PRIMARY KEY REFERENCES identity_accounts(id),
    theme varchar(16) NOT NULL DEFAULT 'system' CHECK (theme IN ('system', 'light', 'dark')),
    document_font varchar(16) NOT NULL DEFAULT 'sans' CHECK (document_font IN ('sans', 'serif')),
    document_width varchar(16) NOT NULL DEFAULT 'standard' CHECK (document_width IN ('standard', 'wide'))
);
