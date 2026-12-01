ALTER TABLE agent_mcp_connections
    ADD COLUMN endpoint varchar(2048),
    ADD COLUMN auth_mode varchar(12) DEFAULT 'none' NOT NULL,
    ADD COLUMN credential_expires_at timestamptz,
    ADD COLUMN refresh_credential text,
    ADD COLUMN oauth_issuer varchar(2048),
    ADD COLUMN oauth_token_endpoint varchar(2048),
    ADD COLUMN oauth_refresh_nonce varchar(36),
    ADD COLUMN oauth_refresh_until timestamptz,
    ADD CONSTRAINT agent_mcp_auth_mode_check CHECK (auth_mode IN ('none','bearer','oauth'));

UPDATE agent_mcp_connections SET auth_mode='bearer' WHERE credential IS NOT NULL;

CREATE TABLE agent_mcp_oauth_states (
    state_hash varchar(64) PRIMARY KEY,
    owner_id varchar(36) NOT NULL,
    connection_id varchar(36) NOT NULL REFERENCES agent_mcp_connections (id) ON DELETE CASCADE,
    session_digest varchar(64) NOT NULL,
    revision bigint NOT NULL,
    issuer varchar(2048) NOT NULL,
    token_endpoint varchar(2048) NOT NULL,
    verifier_ciphertext text NOT NULL,
    expires_at timestamptz NOT NULL,
    consumed_at timestamptz,
    UNIQUE (connection_id)
);
